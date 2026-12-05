import db from '../database/db.js';

export const CREDIARIO_CONTENT_ID = 'crediario_accounts';

export function buildInstallmentSchedule({
    financedAmount = 0,
    count = 1,
    firstDueDate = ''
}) {
    const cleanCount = Math.max(1, Math.min(24, parseInt(count, 10) || 1));
    const totalCents = Math.max(0, Math.round(Number(financedAmount || 0) * 100));
    const baseCents = Math.floor(totalCents / cleanCount);
    const remainderCents = totalCents - baseCents * cleanCount;

    const start = firstDueDate ? new Date(`${firstDueDate}T12:00:00`) : new Date();
    if (!firstDueDate) start.setMonth(start.getMonth() + 1);

    const installments = [];
    for (let i = 0; i < cleanCount; i += 1) {
        const due = new Date(start.getTime());
        due.setMonth(start.getMonth() + i);
        const cents = baseCents + (i === 0 ? remainderCents : 0);
        installments.push({
            number: i + 1,
            total_installments: cleanCount,
            due_date: due.toISOString().slice(0, 10),
            amount: Number((cents / 100).toFixed(2)),
            status: 'pending',
            paid_at: null,
            payment_method: null
        });
    }
    return installments;
}

export function computeCrediarioStatus(account = {}, refDate = new Date()) {
    const inst = Array.isArray(account.installments) ? account.installments : [];
    const pending = inst.filter(i => i.status !== 'paid');
    if (pending.length === 0) return 'quitado';

    const todayStr = refDate.toISOString().slice(0, 10);
    const hasOverdue = pending.some(i => i.due_date && i.due_date < todayStr);
    return hasOverdue ? 'vencido' : 'em_aberto';
}

export async function loadCrediarioAccounts() {
    try {
        const doc = await db.getById('site_content', CREDIARIO_CONTENT_ID);
        return Array.isArray(doc?.items) ? doc.items : [];
    } catch {
        return [];
    }
}

export async function saveCrediarioAccount(account) {
    const existing = await loadCrediarioAccounts();
    const id = account.id || `cred_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const record = {
        ...account,
        id,
        created_at: account.created_at || new Date().toISOString()
    };
    const next = [record, ...existing.filter(a => String(a.id) !== String(id))];
    await db.put('site_content', {
        id: CREDIARIO_CONTENT_ID,
        type: CREDIARIO_CONTENT_ID,
        items: next
    });
    return record;
}

export async function deleteCrediarioAccount(accountId) {
    const existing = await loadCrediarioAccounts();
    const next = existing.filter(a => String(a.id) !== String(accountId));
    await db.put('site_content', {
        id: CREDIARIO_CONTENT_ID,
        type: CREDIARIO_CONTENT_ID,
        items: next
    });
    return true;
}
