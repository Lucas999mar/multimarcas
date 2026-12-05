import { useState, useEffect, useMemo } from 'react';
import db from '../../database/db';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
    loadCrediarioAccounts,
    saveCrediarioAccount,
    deleteCrediarioAccount,
    computeCrediarioStatus,
    buildInstallmentSchedule
} from '../../utils/crediarioStore';
import { fetchCompanySettings } from '../../utils/companySettings';
import { formatPaymentMethodLabel } from '../../utils/paymentConfig';

function nextMonthIso() {
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    return d.toISOString().slice(0, 10);
}

export default function AdminCrediario() {
    const [accounts, setAccounts] = useState([]);
    const [customers, setCustomers] = useState([]);
    const [filter, setFilter] = useState('all'); // all | em_aberto | vencido | quitado
    const [search, setSearch] = useState('');
    const [selected, setSelected] = useState(null);
    const [showCreate, setShowCreate] = useState(false);
    const [receiveMethod, setReceiveMethod] = useState('infinitepay_pix');
    const [saving, setSaving] = useState(false);
    const [companyName, setCompanyName] = useState('RPM Multimarca');
    const [form, setForm] = useState({
        customer_name: '',
        customer_phone: '',
        customer_document: '',
        description: '',
        total_amount: '',
        down_payment: 0,
        installments_count: 3,
        first_due_date: nextMonthIso(),
        notes: ''
    });

    const { user } = useAuth();
    const toast = useToast();

    useEffect(() => { loadAll(); }, []);

    async function loadAll() {
        const [list, custs, sett] = await Promise.all([
            loadCrediarioAccounts(),
            db.query('users', u => u.type === 'customer'),
            fetchCompanySettings()
        ]);
        setAccounts(list);
        setCustomers(custs);
        setCompanyName(sett?.name || 'RPM Multimarca');
    }

    const enriched = useMemo(() => {
        const today = new Date().toISOString().slice(0, 10);
        return accounts.map(acc => {
            const inst = Array.isArray(acc.installments) ? acc.installments : [];
            const paidSum = inst.filter(i => i.status === 'paid').reduce((s, i) => s + Number(i.amount || 0), 0);
            const openSum = inst.filter(i => i.status !== 'paid').reduce((s, i) => s + Number(i.amount || 0), 0);
            const overdueSum = inst.filter(i => i.status !== 'paid' && i.due_date && i.due_date < today).reduce((s, i) => s + Number(i.amount || 0), 0);
            const status = computeCrediarioStatus(acc);
            return {
                ...acc,
                status,
                paid_installments: paidSum,
                open_amount: openSum,
                overdue_amount: overdueSum,
                total_received: Number(acc.down_payment || 0) + paidSum
            };
        });
    }, [accounts]);

    const kpis = useMemo(() => {
        return {
            openTotal: enriched.reduce((s, a) => s + a.open_amount, 0),
            overdueTotal: enriched.reduce((s, a) => s + a.overdue_amount, 0),
            receivedTotal: enriched.reduce((s, a) => s + a.total_received, 0),
            activeCount: enriched.filter(a => a.status !== 'quitado').length
        };
    }, [enriched]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return enriched.filter(a => {
            if (filter !== 'all' && a.status !== filter) return false;
            if (!q) return true;
            return (
                a.customer_name?.toLowerCase().includes(q) ||
                a.customer_phone?.includes(q) ||
                a.customer_document?.includes(q) ||
                a.order_number?.toLowerCase().includes(q) ||
                a.description?.toLowerCase().includes(q)
            );
        });
    }, [enriched, filter, search]);

    async function handleCreateManual() {
        const total = parseFloat(form.total_amount) || 0;
        const down = Math.max(0, parseFloat(form.down_payment) || 0);
        if (!form.customer_name.trim()) { toast.error('Informe o nome do cliente'); return; }
        if (total <= 0) { toast.error('Informe o valor total'); return; }
        if (down >= total) { toast.error('Entrada deve ser menor que o valor total'); return; }

        setSaving(true);
        try {
            const financed = Number((total - down).toFixed(2));
            const installments = buildInstallmentSchedule({
                financedAmount: financed,
                count: form.installments_count,
                firstDueDate: form.first_due_date
            });

            const created = await saveCrediarioAccount({
                order_id: null,
                order_number: `CRED${Date.now().toString(36).toUpperCase()}`,
                customer_name: form.customer_name.trim(),
                customer_phone: form.customer_phone.trim(),
                customer_document: form.customer_document.trim(),
                description: form.description.trim() || 'Crediário Loja',
                total_amount: total,
                down_payment: down,
                financed_amount: financed,
                notes: form.notes.trim(),
                created_by: user?.name || 'admin',
                installments
            });

            if (down > 0) {
                await db.put('revenues', {
                    type: 'sale',
                    amount: down,
                    description: `Entrada crediário ${created.order_number} (${created.customer_name})`,
                    source: 'crediario'
                });
                const regs = await db.getAll('cash_registers');
                const openReg = regs.find(r => r.status === 'open') || regs[0];
                if (openReg) {
                    await db.put('cash_registers', {
                        ...openReg,
                        current_balance: Number((Number(openReg.current_balance || 0) + down).toFixed(2))
                    });
                }
            }

            toast.success('Contrato de crediário criado!');
            setShowCreate(false);
            setForm({
                customer_name: '', customer_phone: '', customer_document: '', description: '',
                total_amount: '', down_payment: 0, installments_count: 3, first_due_date: nextMonthIso(), notes: ''
            });
            loadAll();
        } catch (err) {
            toast.error('Erro ao criar crediário: ' + (err.message || ''));
        } finally {
            setSaving(false);
        }
    }

    async function handleToggleInstallmentPaid(account, instNumber, markAsPaid) {
        try {
            const targetInst = (account.installments || []).find(i => i.number === instNumber);
            if (!targetInst) return;

            const updatedInstallments = account.installments.map(i =>
                i.number === instNumber
                    ? {
                        ...i,
                        status: markAsPaid ? 'paid' : 'pending',
                        paid_at: markAsPaid ? new Date().toISOString() : null,
                        payment_method: markAsPaid ? receiveMethod : null
                    }
                    : i
            );

            const nextAcc = {
                ...account,
                installments: updatedInstallments
            };
            delete nextAcc.status;
            delete nextAcc.paid_installments;
            delete nextAcc.open_amount;
            delete nextAcc.overdue_amount;
            delete nextAcc.total_received;

            const saved = await saveCrediarioAccount(nextAcc);

            const amt = Number(targetInst.amount || 0);
            if (markAsPaid && amt > 0) {
                await db.put('revenues', {
                    order_id: account.order_id || null,
                    type: 'sale',
                    amount: amt,
                    description: `Parcela ${instNumber}/${account.installments.length} Crediário ${account.order_number || ''} — ${account.customer_name}`,
                    source: 'crediario'
                });
                const regs = await db.getAll('cash_registers');
                const openReg = regs.find(r => r.status === 'open') || regs[0];
                if (openReg) {
                    await db.put('cash_registers', {
                        ...openReg,
                        current_balance: Number((Number(openReg.current_balance || 0) + amt).toFixed(2))
                    });
                }

                // Se todas parcelas pagas e houver pedido vinculado, atualiza payment_status para approved
                const allPaid = updatedInstallments.every(i => i.status === 'paid');
                if (allPaid && account.order_id) {
                    const ord = await db.getById('orders', account.order_id);
                    if (ord) {
                        const hist = [...(ord.history || []), { action: 'Crediário 100% quitado', date: new Date().toISOString(), by: user?.name || 'admin' }];
                        await db.put('orders', { ...ord, payment_status: 'approved', status: 'paid', history: hist });
                    }
                }
            }

            toast.success(markAsPaid ? `Parcela ${instNumber} baixada como paga!` : `Baixa da parcela ${instNumber} estornada.`);
            await loadAll();
            setSelected(prev => prev && prev.id === account.id ? { ...saved } : prev);
        } catch (err) {
            toast.error('Erro ao atualizar parcela: ' + (err.message || ''));
        }
    }

    async function handleDelete(account) {
        if (!window.confirm(`Excluir o crediário de "${account.customer_name}"?`)) return;
        await deleteCrediarioAccount(account.id);
        toast.success('Registro de crediário removido.');
        if (selected?.id === account.id) setSelected(null);
        loadAll();
    }

    function buildWhatsAppReminder(account) {
        const digits = String(account.customer_phone || '').replace(/\D/g, '');
        if (!digits) return null;
        const phone = digits.length <= 11 ? `55${digits}` : digits;
        const openInst = (account.installments || []).filter(i => i.status !== 'paid');
        const nextDue = openInst[0];
        const msg = `Olá ${account.customer_name}! Aqui é da ${companyName}. Lembramos sobre o seu crediário (${account.order_number || ''}): saldo em aberto de R$ ${account.open_amount?.toFixed(2)}${nextDue ? `, próxima parcela de R$ ${Number(nextDue.amount).toFixed(2)} com vencimento em ${new Date(nextDue.due_date + 'T12:00:00').toLocaleDateString('pt-BR')}` : ''}.`;
        return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
    }

    function printCarne(account) {
        const win = window.open('', '_blank', 'width=720,height=650');
        if (!win) { toast.error('Permita pop-ups para imprimir'); return; }
        const rows = (account.installments || []).map(i => `
          <tr>
            <td>Parcela ${i.number}/${i.total_installments}</td>
            <td>${i.due_date ? new Date(i.due_date + 'T12:00:00').toLocaleDateString('pt-BR') : '—'}</td>
            <td>R$ ${Number(i.amount).toFixed(2)}</td>
            <td>${i.status === 'paid' ? `PAGO (${new Date(i.paid_at).toLocaleDateString('pt-BR')})` : 'EM ABERTO'}</td>
          </tr>
        `).join('');
        win.document.write(`<!doctype html><html><head><meta charset="utf-8" /><title>Carnê ${account.order_number}</title>
          <style>body{font-family:Arial,sans-serif;padding:24px;color:#111}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #ccc;padding:8px;text-align:left;font-size:13px}th{background:#f3f4f6}</style></head>
          <body><h2>${companyName} — Carnê de Crediário</h2>
          <p><strong>Cliente:</strong> ${account.customer_name} ${account.customer_phone ? `• ${account.customer_phone}` : ''} ${account.customer_document ? `• CPF: ${account.customer_document}` : ''}</p>
          <p><strong>Referência:</strong> ${account.order_number} | <strong>Total:</strong> R$ ${Number(account.total_amount).toFixed(2)} | <strong>Entrada:</strong> R$ ${Number(account.down_payment || 0).toFixed(2)}</p>
          <table><thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Situação</th></tr></thead><tbody>${rows}</tbody></table>
          <script>window.onload=function(){window.print();}</script></body></html>`);
        win.document.close();
    }

    const activeSelected = selected ? (enriched.find(a => a.id === selected.id) || selected) : null;

    return (
        <div className="animate-fade">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
                <div>
                    <h1 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: 4 }}>📒 Controle de Crediário</h1>
                    <p style={{ fontSize: '0.85rem', color: 'var(--gray-400)', margin: 0 }}>
                        Gerencie vendas a prazo, carnês, vencimentos e recebimento de parcelas sincronizado ao caixa.
                    </p>
                </div>
                <button className="btn btn-primary" onClick={() => setShowCreate(true)}>+ Novo Crediário</button>
            </div>

            {/* KPIs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginBottom: 20 }}>
                <div className="stat-card" style={{ padding: 16 }}>
                    <div className="stat-value" style={{ fontSize: '1.35rem', color: 'var(--yellow)' }}>R$ {kpis.openTotal.toFixed(2)}</div>
                    <div className="stat-label">Total a Receber</div>
                </div>
                <div className="stat-card" style={{ padding: 16 }}>
                    <div className="stat-value" style={{ fontSize: '1.35rem', color: 'var(--red)' }}>R$ {kpis.overdueTotal.toFixed(2)}</div>
                    <div className="stat-label">Em Atraso (Vencido)</div>
                </div>
                <div className="stat-card" style={{ padding: 16 }}>
                    <div className="stat-value" style={{ fontSize: '1.35rem', color: 'var(--green)' }}>R$ {kpis.receivedTotal.toFixed(2)}</div>
                    <div className="stat-label">Já Recebido</div>
                </div>
                <div className="stat-card" style={{ padding: 16 }}>
                    <div className="stat-value" style={{ fontSize: '1.35rem' }}>{kpis.activeCount}</div>
                    <div className="stat-label">Contratos em Aberto</div>
                </div>
            </div>

            {/* Filtros */}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
                <input
                    type="text"
                    className="form-input"
                    placeholder="🔍 Buscar cliente, telefone, CPF ou nº pedido..."
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    style={{ flex: 1, minWidth: 240 }}
                />
                <div className="tabs" style={{ margin: 0 }}>
                    <button className={`tab ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>Todos</button>
                    <button className={`tab ${filter === 'em_aberto' ? 'active' : ''}`} onClick={() => setFilter('em_aberto')}>Em Aberto</button>
                    <button className={`tab ${filter === 'vencido' ? 'active' : ''}`} onClick={() => setFilter('vencido')}>Vencidos</button>
                    <button className={`tab ${filter === 'quitado' ? 'active' : ''}`} onClick={() => setFilter('quitado')}>Quitados</button>
                </div>
            </div>

            <div className="table-wrapper">
                <table className="table">
                    <thead>
                        <tr>
                            <th>Cliente</th>
                            <th>Ref. / Descrição</th>
                            <th>Total</th>
                            <th>Em Aberto</th>
                            <th>Parcelas</th>
                            <th>Status</th>
                            <th>Ações</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filtered.length === 0 ? (
                            <tr>
                                <td colSpan="7" style={{ textAlign: 'center', color: 'var(--gray-500)', padding: 28 }}>
                                    Nenhum contrato de crediário encontrado.
                                </td>
                            </tr>
                        ) : (
                            filtered.map(acc => {
                                const totalInst = acc.installments?.length || 0;
                                const paidCount = (acc.installments || []).filter(i => i.status === 'paid').length;
                                const wa = buildWhatsAppReminder(acc);
                                return (
                                    <tr key={acc.id}>
                                        <td>
                                            <div style={{ fontWeight: 700 }}>{acc.customer_name}</div>
                                            <div style={{ fontSize: '0.76rem', color: 'var(--gray-500)' }}>{acc.customer_phone || acc.customer_document || '—'}</div>
                                        </td>
                                        <td>
                                            <div style={{ fontWeight: 600, color: 'var(--red)' }}>{acc.order_number}</div>
                                            <div style={{ fontSize: '0.78rem', color: 'var(--gray-400)' }}>{acc.description}</div>
                                        </td>
                                        <td style={{ fontWeight: 700 }}>R$ {Number(acc.total_amount || 0).toFixed(2)}</td>
                                        <td style={{ fontWeight: 700, color: acc.open_amount > 0 ? 'var(--yellow)' : 'var(--green)' }}>
                                            R$ {acc.open_amount.toFixed(2)}
                                        </td>
                                        <td>{paidCount}/{totalInst} pagas</td>
                                        <td>
                                            <span className={`badge ${acc.status === 'quitado' ? 'badge-green' : acc.status === 'vencido' ? 'badge-red' : 'badge-yellow'}`}>
                                                {acc.status === 'quitado' ? 'Quitado' : acc.status === 'vencido' ? 'Vencido' : 'Em Aberto'}
                                            </span>
                                        </td>
                                        <td>
                                            <div style={{ display: 'flex', gap: 4 }}>
                                                <button className="btn btn-ghost btn-icon-sm" onClick={() => setSelected(acc)} title="Gerenciar Parcelas">👁️</button>
                                                <button className="btn btn-ghost btn-icon-sm" onClick={() => printCarne(acc)} title="Imprimir Carnê">🖨️</button>
                                                {wa && acc.status !== 'quitado' && (
                                                    <a href={wa} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-icon-sm" title="Cobrar via WhatsApp">💬</a>
                                                )}
                                                <button className="btn btn-ghost btn-icon-sm" onClick={() => handleDelete(acc)} title="Excluir">🗑️</button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {/* Modal Gerenciar Parcelas */}
            {activeSelected && (
                <div className="modal-overlay" onClick={() => setSelected(null)}>
                    <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3 className="modal-title">📒 Crediário — {activeSelected.customer_name}</h3>
                            <button className="modal-close" onClick={() => setSelected(null)}>✕</button>
                        </div>
                        <div className="modal-body">
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 16, fontSize: '0.88rem' }}>
                                <div><span style={{ color: 'var(--gray-500)' }}>Referência:</span> <strong>{activeSelected.order_number}</strong></div>
                                <div><span style={{ color: 'var(--gray-500)' }}>Valor Total:</span> <strong>R$ {Number(activeSelected.total_amount).toFixed(2)}</strong></div>
                                <div><span style={{ color: 'var(--gray-500)' }}>Entrada:</span> <strong>R$ {Number(activeSelected.down_payment || 0).toFixed(2)}</strong></div>
                                <div><span style={{ color: 'var(--gray-500)' }}>Em Aberto:</span> <strong style={{ color: 'var(--yellow)' }}>R$ {activeSelected.open_amount?.toFixed(2)}</strong></div>
                            </div>

                            <div className="form-group" style={{ maxWidth: 320 }}>
                                <label className="form-label">Forma de Recebimento da Parcela</label>
                                <select className="form-select" value={receiveMethod} onChange={e => setReceiveMethod(e.target.value)}>
                                    <option value="infinitepay_pix">⚡ InfinitePay — Pix</option>
                                    <option value="infinitepay_credit">⚡ InfinitePay — Crédito</option>
                                    <option value="infinitepay_debit">⚡ InfinitePay — Débito</option>
                                    <option value="cash">💵 Dinheiro</option>
                                </select>
                            </div>

                            <div className="table-wrapper">
                                <table className="table">
                                    <thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Status</th><th>Ação</th></tr></thead>
                                    <tbody>
                                        {(activeSelected.installments || []).map(inst => {
                                            const today = new Date().toISOString().slice(0, 10);
                                            const overdue = inst.status !== 'paid' && inst.due_date < today;
                                            return (
                                                <tr key={inst.number}>
                                                    <td style={{ fontWeight: 700 }}>{inst.number}/{inst.total_installments}</td>
                                                    <td>{inst.due_date ? new Date(`${inst.due_date}T12:00:00`).toLocaleDateString('pt-BR') : '—'}</td>
                                                    <td style={{ fontWeight: 700 }}>R$ {Number(inst.amount || 0).toFixed(2)}</td>
                                                    <td>
                                                        {inst.status === 'paid' ? (
                                                            <span className="badge badge-green">
                                                                Pago ({formatPaymentMethodLabel(inst.payment_method)})
                                                            </span>
                                                        ) : (
                                                            <span className={`badge ${overdue ? 'badge-red' : 'badge-yellow'}`}>
                                                                {overdue ? 'Vencida' : 'Pendente'}
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td>
                                                        {inst.status === 'paid' ? (
                                                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleToggleInstallmentPaid(activeSelected, inst.number, false)}>
                                                                ↩️ Estornar
                                                            </button>
                                                        ) : (
                                                            <button type="button" className="btn btn-primary btn-sm" onClick={() => handleToggleInstallmentPaid(activeSelected, inst.number, true)}>
                                                                💰 Receber
                                                            </button>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                        <div className="modal-footer">
                            <button type="button" className="btn btn-secondary" onClick={() => printCarne(activeSelected)}>🖨️ Imprimir Carnê</button>
                            <button type="button" className="btn btn-ghost" onClick={() => setSelected(null)}>Fechar</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal Novo Crediário Manual */}
            {showCreate && (
                <div className="modal-overlay" onClick={() => setShowCreate(false)}>
                    <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3 className="modal-title">+ Novo Crediário</h3>
                            <button className="modal-close" onClick={() => setShowCreate(false)}>✕</button>
                        </div>
                        <div className="modal-body">
                            {customers.length > 0 && (
                                <div className="form-group">
                                    <label className="form-label">Puxar Cliente Cadastrado (opcional)</label>
                                    <select
                                        className="form-select"
                                        value=""
                                        onChange={e => {
                                            const c = customers.find(x => String(x.id) === e.target.value);
                                            if (c) {
                                                setForm(f => ({
                                                    ...f,
                                                    customer_name: c.name || '',
                                                    customer_phone: c.phone || c.whatsapp || '',
                                                    customer_document: c.document || ''
                                                }));
                                            }
                                        }}
                                    >
                                        <option value="">Selecionar cliente...</option>
                                        {customers.map(c => <option key={c.id} value={c.id}>{c.name} ({c.phone || c.email})</option>)}
                                    </select>
                                </div>
                            )}

                            <div className="form-row">
                                <div className="form-group"><label className="form-label">Cliente *</label><input type="text" className="form-input" value={form.customer_name} onChange={e => setForm({ ...form, customer_name: e.target.value })} /></div>
                                <div className="form-group"><label className="form-label">Telefone / WhatsApp</label><input type="tel" className="form-input" value={form.customer_phone} onChange={e => setForm({ ...form, customer_phone: e.target.value })} /></div>
                                <div className="form-group"><label className="form-label">CPF</label><input type="text" className="form-input" value={form.customer_document} onChange={e => setForm({ ...form, customer_document: e.target.value })} /></div>
                            </div>

                            <div className="form-group"><label className="form-label">Descrição / Itens</label><input type="text" className="form-input" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Ex: 2 Camisas + 1 Calça Jeans" /></div>

                            <div className="form-row">
                                <div className="form-group"><label className="form-label">Valor Total (R$) *</label><input type="number" step="0.01" className="form-input" value={form.total_amount} onChange={e => setForm({ ...form, total_amount: e.target.value })} /></div>
                                <div className="form-group"><label className="form-label">Entrada (R$)</label><input type="number" step="0.01" min="0" className="form-input" value={form.down_payment} onChange={e => setForm({ ...form, down_payment: e.target.value })} /></div>
                                <div className="form-group"><label className="form-label">Parcelas</label><input type="number" min="1" max="24" className="form-input" value={form.installments_count} onChange={e => setForm({ ...form, installments_count: e.target.value })} /></div>
                                <div className="form-group"><label className="form-label">1º Vencimento</label><input type="date" className="form-input" value={form.first_due_date} onChange={e => setForm({ ...form, first_due_date: e.target.value })} /></div>
                            </div>
                        </div>
                        <div className="modal-footer">
                            <button className="btn btn-ghost" onClick={() => setShowCreate(false)}>Cancelar</button>
                            <button className="btn btn-primary" onClick={handleCreateManual} disabled={saving}>{saving ? 'Salvando...' : 'Criar Crediário'}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
