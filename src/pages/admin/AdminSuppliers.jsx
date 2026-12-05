import { useState, useEffect, useMemo } from 'react';
import db from '../../database/db';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';

const SUPPLIERS_META_ID = 'suppliers_meta';

const EMPTY_SUPPLIER = {
    name: '',
    contact: '',
    phone: '',
    email: '',
    address: '',
    active: true,
    cnpj: '',
    category: '',
    payment_terms: '',
    notes: ''
};

export default function AdminSuppliers() {
    const [suppliers, setSuppliers] = useState([]);
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [showForm, setShowForm] = useState(false);
    const [editing, setEditing] = useState(null);
    const [saving, setSaving] = useState(false);
    const { user } = useAuth();
    const toast = useToast();

    useEffect(() => { loadAll(); }, []);

    async function loadAll() {
        const [rows, metaDoc] = await Promise.all([
            db.getAll('suppliers'),
            db.getById('site_content', SUPPLIERS_META_ID)
        ]);
        const metaMap = new Map(
            (Array.isArray(metaDoc?.items) ? metaDoc.items : []).map(m => [String(m.supplier_id), m])
        );
        const merged = (rows || []).map(s => {
            const m = metaMap.get(String(s.id)) || {};
            return {
                ...s,
                cnpj: m.cnpj || '',
                category: m.category || '',
                payment_terms: m.payment_terms || '',
                notes: m.notes || ''
            };
        });
        setSuppliers(merged.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))));
    }

    function openNew() {
        setEditing({ ...EMPTY_SUPPLIER });
        setShowForm(true);
    }

    function openEdit(supplier) {
        setEditing({ ...EMPTY_SUPPLIER, ...supplier });
        setShowForm(true);
    }

    async function handleSave() {
        if (!editing?.name?.trim()) {
            toast.error('Informe o nome do fornecedor');
            return;
        }
        setSaving(true);
        try {
            const payload = {
                name: editing.name.trim(),
                contact: (editing.contact || '').trim(),
                phone: (editing.phone || '').trim(),
                email: (editing.email || '').trim(),
                address: (editing.address || '').trim(),
                active: editing.active !== false
            };
            if (editing.id) payload.id = editing.id;

            const saved = await db.put('suppliers', payload);

            // Salva metadados extras em site_content sem alterar schema SQL
            const metaDoc = await db.getById('site_content', SUPPLIERS_META_ID);
            const prevMeta = Array.isArray(metaDoc?.items) ? metaDoc.items : [];
            const nextMeta = [
                ...prevMeta.filter(m => String(m.supplier_id) !== String(saved.id)),
                {
                    supplier_id: String(saved.id),
                    cnpj: (editing.cnpj || '').trim(),
                    category: (editing.category || '').trim(),
                    payment_terms: (editing.payment_terms || '').trim(),
                    notes: (editing.notes || '').trim()
                }
            ];
            await db.put('site_content', {
                id: SUPPLIERS_META_ID,
                type: SUPPLIERS_META_ID,
                items: nextMeta
            });

            try {
                await db.put('audit_log', {
                    user_id: user?.id || null,
                    action: editing.id ? 'supplier_updated' : 'supplier_created',
                    entity_type: 'supplier',
                    entity_id: String(saved.id),
                    details: `Fornecedor: ${saved.name}`
                });
            } catch { /* ignore audit */ }

            toast.success(editing.id ? 'Fornecedor atualizado!' : 'Fornecedor cadastrado!');
            setShowForm(false);
            loadAll();
        } catch (err) {
            toast.error('Erro ao salvar fornecedor: ' + (err.message || ''));
        } finally {
            setSaving(false);
        }
    }

    async function toggleActive(supplier) {
        try {
            await db.put('suppliers', {
                id: supplier.id,
                name: supplier.name,
                contact: supplier.contact || '',
                phone: supplier.phone || '',
                email: supplier.email || '',
                address: supplier.address || '',
                active: !supplier.active
            });
            toast.success(supplier.active ? 'Fornecedor desativado' : 'Fornecedor ativado');
            loadAll();
        } catch (err) {
            toast.error('Erro ao atualizar status: ' + (err.message || ''));
        }
    }

    async function handleDelete(supplier) {
        if (!window.confirm(`Excluir o fornecedor "${supplier.name}"?`)) return;
        const ok = await db.delete('suppliers', supplier.id);
        if (ok) {
            try {
                const metaDoc = await db.getById('site_content', SUPPLIERS_META_ID);
                if (Array.isArray(metaDoc?.items)) {
                    await db.put('site_content', {
                        id: SUPPLIERS_META_ID,
                        type: SUPPLIERS_META_ID,
                        items: metaDoc.items.filter(m => String(m.supplier_id) !== String(supplier.id))
                    });
                }
            } catch { /* ignore */ }
            toast.success('Fornecedor excluído!');
            loadAll();
        } else {
            toast.error('Não foi possível excluir o fornecedor');
        }
    }

    function buildWhatsUrl(phone) {
        const digits = String(phone || '').replace(/\D/g, '');
        if (!digits) return null;
        return `https://wa.me/${digits.length <= 11 ? `55${digits}` : digits}`;
    }

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return suppliers.filter(s => {
            if (statusFilter === 'active' && !s.active) return false;
            if (statusFilter === 'inactive' && s.active) return false;
            if (!q) return true;
            return (
                s.name?.toLowerCase().includes(q) ||
                s.contact?.toLowerCase().includes(q) ||
                s.cnpj?.toLowerCase().includes(q) ||
                s.category?.toLowerCase().includes(q) ||
                s.phone?.includes(q)
            );
        });
    }, [suppliers, search, statusFilter]);

    const activeCount = suppliers.filter(s => s.active).length;

    return (
        <div className="animate-fade">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
                <div>
                    <h1 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: 4 }}>🏭 Fornecedores ({suppliers.length})</h1>
                    <p style={{ fontSize: '0.85rem', color: 'var(--gray-400)', margin: 0 }}>
                        Gerencie fornecedores de roupas, calçados, acessórios e condições comerciais de reposição.
                    </p>
                </div>
                <button className="btn btn-primary" onClick={openNew}>+ Novo Fornecedor</button>
            </div>

            {/* KPIs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 20 }}>
                <div className="stat-card" style={{ padding: 16 }}>
                    <div className="stat-value" style={{ fontSize: '1.4rem' }}>{suppliers.length}</div>
                    <div className="stat-label">Total Cadastrados</div>
                </div>
                <div className="stat-card" style={{ padding: 16 }}>
                    <div className="stat-value" style={{ fontSize: '1.4rem', color: 'var(--green)' }}>{activeCount}</div>
                    <div className="stat-label">Ativos</div>
                </div>
                <div className="stat-card" style={{ padding: 16 }}>
                    <div className="stat-value" style={{ fontSize: '1.4rem', color: 'var(--gray-400)' }}>{suppliers.length - activeCount}</div>
                    <div className="stat-label">Inativos</div>
                </div>
            </div>

            {/* Filtros */}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
                <input
                    type="text"
                    className="form-input"
                    placeholder="🔍 Buscar por nome, representante, CNPJ, categoria ou telefone..."
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    style={{ flex: 1, minWidth: 240 }}
                />
                <div className="tabs" style={{ margin: 0 }}>
                    <button className={`tab ${statusFilter === 'all' ? 'active' : ''}`} onClick={() => setStatusFilter('all')}>Todos</button>
                    <button className={`tab ${statusFilter === 'active' ? 'active' : ''}`} onClick={() => setStatusFilter('active')}>Ativos</button>
                    <button className={`tab ${statusFilter === 'inactive' ? 'active' : ''}`} onClick={() => setStatusFilter('inactive')}>Inativos</button>
                </div>
            </div>

            <div className="table-wrapper">
                <table className="table">
                    <thead>
                        <tr>
                            <th>Fornecedor</th>
                            <th>Categoria / CNPJ</th>
                            <th>Contato</th>
                            <th>Telefone / E-mail</th>
                            <th>Pagamento</th>
                            <th>Status</th>
                            <th>Ações</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filtered.length === 0 ? (
                            <tr>
                                <td colSpan="7" style={{ textAlign: 'center', color: 'var(--gray-500)', padding: 28 }}>
                                    Nenhum fornecedor encontrado. Clique em "+ Novo Fornecedor" para cadastrar.
                                </td>
                            </tr>
                        ) : (
                            filtered.map(s => {
                                const waUrl = buildWhatsUrl(s.phone);
                                return (
                                    <tr key={s.id}>
                                        <td>
                                            <div style={{ fontWeight: 700 }}>{s.name}</div>
                                            {s.address && <div style={{ fontSize: '0.76rem', color: 'var(--gray-500)' }}>{s.address}</div>}
                                        </td>
                                        <td>
                                            <div>{s.category || '—'}</div>
                                            {s.cnpj && <div style={{ fontSize: '0.76rem', color: 'var(--gray-500)', fontFamily: 'monospace' }}>{s.cnpj}</div>}
                                        </td>
                                        <td>{s.contact || '—'}</td>
                                        <td>
                                            <div>{s.phone || '—'}</div>
                                            {s.email && <div style={{ fontSize: '0.76rem', color: 'var(--gray-400)' }}>{s.email}</div>}
                                        </td>
                                        <td style={{ fontSize: '0.84rem' }}>{s.payment_terms || '—'}</td>
                                        <td>
                                            <span className={`badge ${s.active ? 'badge-green' : 'badge-gray'}`}>
                                                {s.active ? 'Ativo' : 'Inativo'}
                                            </span>
                                        </td>
                                        <td>
                                            <div style={{ display: 'flex', gap: 4 }}>
                                                {waUrl && (
                                                    <a href={waUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-icon-sm" title="Chamar no WhatsApp">
                                                        💬
                                                    </a>
                                                )}
                                                <button className="btn btn-ghost btn-icon-sm" onClick={() => openEdit(s)} title="Editar">✏️</button>
                                                <button className="btn btn-ghost btn-icon-sm" onClick={() => toggleActive(s)} title={s.active ? 'Desativar' : 'Ativar'}>{s.active ? '🚫' : '✅'}</button>
                                                <button className="btn btn-ghost btn-icon-sm" onClick={() => handleDelete(s)} title="Excluir">🗑️</button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {showForm && editing && (
                <div className="modal-overlay" onClick={() => setShowForm(false)}>
                    <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3 className="modal-title">{editing.id ? 'Editar Fornecedor' : 'Novo Fornecedor'}</h3>
                            <button className="modal-close" onClick={() => setShowForm(false)}>✕</button>
                        </div>
                        <div className="modal-body">
                            <div className="form-row">
                                <div className="form-group"><label className="form-label">Nome / Razão Social *</label><input type="text" className="form-input" value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} /></div>
                                <div className="form-group"><label className="form-label">CNPJ / CPF</label><input type="text" className="form-input" value={editing.cnpj} onChange={e => setEditing({ ...editing, cnpj: e.target.value })} /></div>
                            </div>
                            <div className="form-row">
                                <div className="form-group"><label className="form-label">Categoria / Segmento</label><input type="text" className="form-input" placeholder="Ex: Camisas, Calçados, Jeans..." value={editing.category} onChange={e => setEditing({ ...editing, category: e.target.value })} /></div>
                                <div className="form-group"><label className="form-label">Contato / Vendedor</label><input type="text" className="form-input" value={editing.contact} onChange={e => setEditing({ ...editing, contact: e.target.value })} /></div>
                            </div>
                            <div className="form-row">
                                <div className="form-group"><label className="form-label">Telefone / WhatsApp</label><input type="tel" className="form-input" value={editing.phone} onChange={e => setEditing({ ...editing, phone: e.target.value })} /></div>
                                <div className="form-group"><label className="form-label">E-mail</label><input type="email" className="form-input" value={editing.email} onChange={e => setEditing({ ...editing, email: e.target.value })} /></div>
                            </div>
                            <div className="form-row">
                                <div className="form-group"><label className="form-label">Endereço / Cidade</label><input type="text" className="form-input" value={editing.address} onChange={e => setEditing({ ...editing, address: e.target.value })} /></div>
                                <div className="form-group"><label className="form-label">Condição de Pagamento</label><input type="text" className="form-input" placeholder="Ex: Pix / 30 dias / Boleto 30-60" value={editing.payment_terms} onChange={e => setEditing({ ...editing, payment_terms: e.target.value })} /></div>
                            </div>
                            <div className="form-group"><label className="form-label">Observações</label><textarea className="form-textarea" value={editing.notes} onChange={e => setEditing({ ...editing, notes: e.target.value })} /></div>
                            <label className="form-check">
                                <input type="checkbox" checked={editing.active !== false} onChange={e => setEditing({ ...editing, active: e.target.checked })} />
                                <span>Fornecedor Ativo</span>
                            </label>
                        </div>
                        <div className="modal-footer">
                            <button className="btn btn-ghost" onClick={() => setShowForm(false)}>Cancelar</button>
                            <button className="btn btn-primary" onClick={handleSave} disabled={saving}>{saving ? 'Salvando...' : 'Salvar Fornecedor'}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
