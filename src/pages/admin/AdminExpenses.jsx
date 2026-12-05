import { useState, useEffect, useMemo } from 'react';
import db from '../../database/db';
import { useToast } from '../../contexts/ToastContext';

const EXPENSE_CATEGORIES = [
    { id: 'aluguel', label: 'Aluguel' },
    { id: 'fornecedor', label: 'Fornecedor / Mercadoria' },
    { id: 'salarios', label: 'Salários / Comissões' },
    { id: 'marketing', label: 'Marketing / Anúncios' },
    { id: 'utilidades', label: 'Água / Luz / Internet' },
    { id: 'impostos', label: 'Impostos / Taxas' },
    { id: 'manutencao', label: 'Manutenção / Estrutura' },
    { id: 'outros', label: 'Outros' }
];

export default function AdminExpenses() {
    const [expenses, setExpenses] = useState([]);
    const [statusFilter, setStatusFilter] = useState('all'); // all | pending | paid | overdue
    const [categoryFilter, setCategoryFilter] = useState('');
    const [search, setSearch] = useState('');
    const [showForm, setShowForm] = useState(false);
    const [editing, setEditing] = useState(null);
    const [saving, setSaving] = useState(false);
    const toast = useToast();

    useEffect(() => { load(); }, []);

    async function load() {
        const list = await db.getAll('expenses');
        setExpenses((list || []).sort((a, b) => new Date(b.due_date || b.created_at) - new Date(a.due_date || a.created_at)));
    }

    function openNew() {
        setEditing({
            description: '',
            amount: '',
            category: 'outros',
            due_date: new Date().toISOString().slice(0, 10),
            paid: false
        });
        setShowForm(true);
    }

    function openEdit(exp) {
        setEditing({
            ...exp,
            due_date: exp.due_date ? String(exp.due_date).slice(0, 10) : ''
        });
        setShowForm(true);
    }

    async function handleSave() {
        if (!editing?.description?.trim()) { toast.error('Informe a descrição'); return; }
        const amt = parseFloat(editing.amount);
        if (!amt || amt <= 0) { toast.error('Informe um valor válido'); return; }

        setSaving(true);
        try {
            const isPaid = Boolean(editing.paid);
            const payload = {
                description: editing.description.trim(),
                amount: Number(amt.toFixed(2)),
                category: editing.category || 'outros',
                due_date: editing.due_date || null,
                paid: isPaid,
                paid_date: isPaid ? (editing.paid_date || new Date().toISOString()) : null
            };
            if (editing.id) payload.id = editing.id;

            await db.put('expenses', payload);
            toast.success(editing.id ? 'Despesa atualizada!' : 'Despesa registrada!');
            setShowForm(false);
            load();
        } catch (err) {
            toast.error('Erro ao salvar despesa: ' + (err.message || ''));
        } finally {
            setSaving(false);
        }
    }

    async function togglePaid(exp) {
        const nextPaid = !exp.paid;
        try {
            await db.put('expenses', {
                id: exp.id,
                description: exp.description,
                amount: exp.amount,
                category: exp.category || null,
                due_date: exp.due_date || null,
                paid: nextPaid,
                paid_date: nextPaid ? new Date().toISOString() : null
            });
            toast.success(nextPaid ? 'Despesa marcada como Paga!' : 'Despesa reaberta como Pendente');
            load();
        } catch (err) {
            toast.error('Erro ao atualizar despesa: ' + (err.message || ''));
        }
    }

    async function handleDelete(exp) {
        if (!window.confirm(`Excluir a despesa "${exp.description}"?`)) return;
        const ok = await db.delete('expenses', exp.id);
        if (ok) {
            toast.success('Despesa excluída!');
            load();
        } else {
            toast.error('Não foi possível excluir');
        }
    }

    const today = new Date().toISOString().slice(0, 10);

    const kpis = useMemo(() => {
        const total = expenses.reduce((s, e) => s + Number(e.amount || 0), 0);
        const paid = expenses.filter(e => e.paid).reduce((s, e) => s + Number(e.amount || 0), 0);
        const pending = expenses.filter(e => !e.paid).reduce((s, e) => s + Number(e.amount || 0), 0);
        const overdue = expenses.filter(e => !e.paid && e.due_date && String(e.due_date).slice(0, 10) < today)
            .reduce((s, e) => s + Number(e.amount || 0), 0);
        return { total, paid, pending, overdue };
    }, [expenses, today]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return expenses.filter(e => {
            const dueStr = e.due_date ? String(e.due_date).slice(0, 10) : '';
            const isOverdue = !e.paid && dueStr && dueStr < today;
            if (statusFilter === 'paid' && !e.paid) return false;
            if (statusFilter === 'pending' && e.paid) return false;
            if (statusFilter === 'overdue' && !isOverdue) return false;
            if (categoryFilter && e.category !== categoryFilter) return false;
            if (q && !e.description?.toLowerCase().includes(q)) return false;
            return true;
        });
    }, [expenses, statusFilter, categoryFilter, search, today]);

    return (
        <div className="animate-fade">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
                <div>
                    <h1 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: 4 }}>💸 Controle de Despesas</h1>
                    <p style={{ fontSize: '0.85rem', color: 'var(--gray-400)', margin: 0 }}>
                        Cadastre contas a pagar, fornecedores, aluguel e controle despesas pagas, pendentes e vencidas.
                    </p>
                </div>
                <button className="btn btn-primary" onClick={openNew}>+ Nova Despesa</button>
            </div>

            {/* KPIs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 20 }}>
                <div className="stat-card" style={{ padding: 16 }}>
                    <div className="stat-value" style={{ fontSize: '1.35rem' }}>R$ {kpis.total.toFixed(2)}</div>
                    <div className="stat-label">Total Lançado</div>
                </div>
                <div className="stat-card" style={{ padding: 16 }}>
                    <div className="stat-value" style={{ fontSize: '1.35rem', color: 'var(--green)' }}>R$ {kpis.paid.toFixed(2)}</div>
                    <div className="stat-label">Despesas Pagas</div>
                </div>
                <div className="stat-card" style={{ padding: 16 }}>
                    <div className="stat-value" style={{ fontSize: '1.35rem', color: 'var(--yellow)' }}>R$ {kpis.pending.toFixed(2)}</div>
                    <div className="stat-label">A Pagar (Pendentes)</div>
                </div>
                <div className="stat-card" style={{ padding: 16 }}>
                    <div className="stat-value" style={{ fontSize: '1.35rem', color: 'var(--red)' }}>R$ {kpis.overdue.toFixed(2)}</div>
                    <div className="stat-label">Vencidas</div>
                </div>
            </div>

            {/* Filtros */}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
                <input
                    type="text"
                    className="form-input"
                    placeholder="🔍 Buscar descrição..."
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    style={{ flex: 1, minWidth: 200 }}
                />
                <select className="form-select" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} style={{ width: 200 }}>
                    <option value="">Todas categorias</option>
                    {EXPENSE_CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
                <div className="tabs" style={{ margin: 0 }}>
                    <button className={`tab ${statusFilter === 'all' ? 'active' : ''}`} onClick={() => setStatusFilter('all')}>Todas</button>
                    <button className={`tab ${statusFilter === 'pending' ? 'active' : ''}`} onClick={() => setStatusFilter('pending')}>Pendentes</button>
                    <button className={`tab ${statusFilter === 'overdue' ? 'active' : ''}`} onClick={() => setStatusFilter('overdue')}>Vencidas</button>
                    <button className={`tab ${statusFilter === 'paid' ? 'active' : ''}`} onClick={() => setStatusFilter('paid')}>Pagas</button>
                </div>
            </div>

            <div className="table-wrapper">
                <table className="table">
                    <thead>
                        <tr>
                            <th>Descrição</th>
                            <th>Categoria</th>
                            <th>Vencimento</th>
                            <th>Valor</th>
                            <th>Status</th>
                            <th>Ações</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filtered.length === 0 ? (
                            <tr>
                                <td colSpan="6" style={{ textAlign: 'center', color: 'var(--gray-500)', padding: 28 }}>
                                    Nenhuma despesa registrada neste filtro.
                                </td>
                            </tr>
                        ) : (
                            filtered.map(exp => {
                                const dueStr = exp.due_date ? String(exp.due_date).slice(0, 10) : '';
                                const isOverdue = !exp.paid && dueStr && dueStr < today;
                                const catLabel = EXPENSE_CATEGORIES.find(c => c.id === exp.category)?.label || exp.category || 'Outros';
                                return (
                                    <tr key={exp.id}>
                                        <td style={{ fontWeight: 600 }}>{exp.description}</td>
                                        <td><span className="badge badge-gray">{catLabel}</span></td>
                                        <td>{dueStr ? new Date(`${dueStr}T12:00:00`).toLocaleDateString('pt-BR') : '—'}</td>
                                        <td style={{ fontWeight: 700, color: 'var(--red)' }}>R$ {Number(exp.amount || 0).toFixed(2)}</td>
                                        <td>
                                            <span className={`badge ${exp.paid ? 'badge-green' : isOverdue ? 'badge-red' : 'badge-yellow'}`}>
                                                {exp.paid ? 'Paga' : isOverdue ? 'Vencida' : 'Pendente'}
                                            </span>
                                        </td>
                                        <td>
                                            <div style={{ display: 'flex', gap: 4 }}>
                                                <button className="btn btn-ghost btn-icon-sm" onClick={() => togglePaid(exp)} title={exp.paid ? 'Reabrir como pendente' : 'Marcar como Paga'}>
                                                    {exp.paid ? '↩️' : '✅'}
                                                </button>
                                                <button className="btn btn-ghost btn-icon-sm" onClick={() => openEdit(exp)} title="Editar">✏️</button>
                                                <button className="btn btn-ghost btn-icon-sm" onClick={() => handleDelete(exp)} title="Excluir">🗑️</button>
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
                    <div className="modal" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3 className="modal-title">{editing.id ? 'Editar Despesa' : 'Nova Despesa'}</h3>
                            <button className="modal-close" onClick={() => setShowForm(false)}>✕</button>
                        </div>
                        <div className="modal-body">
                            <div className="form-group">
                                <label className="form-label">Descrição *</label>
                                <input type="text" className="form-input" value={editing.description} onChange={e => setEditing({ ...editing, description: e.target.value })} placeholder="Ex: Aluguel Loja, Conta de Luz, Compra Fornecedor" />
                            </div>
                            <div className="form-row">
                                <div className="form-group">
                                    <label className="form-label">Valor (R$) *</label>
                                    <input type="number" step="0.01" className="form-input" value={editing.amount} onChange={e => setEditing({ ...editing, amount: e.target.value })} />
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Categoria</label>
                                    <select className="form-select" value={editing.category || 'outros'} onChange={e => setEditing({ ...editing, category: e.target.value })}>
                                        {EXPENSE_CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                                    </select>
                                </div>
                            </div>
                            <div className="form-group">
                                <label className="form-label">Data de Vencimento</label>
                                <input type="date" className="form-input" value={editing.due_date || ''} onChange={e => setEditing({ ...editing, due_date: e.target.value })} />
                            </div>
                            <label className="form-check">
                                <input type="checkbox" checked={Boolean(editing.paid)} onChange={e => setEditing({ ...editing, paid: e.target.checked })} />
                                <span>Despesa já foi paga</span>
                            </label>
                        </div>
                        <div className="modal-footer">
                            <button className="btn btn-ghost" onClick={() => setShowForm(false)}>Cancelar</button>
                            <button className="btn btn-primary" onClick={handleSave} disabled={saving}>{saving ? 'Salvando...' : 'Salvar Despesa'}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
