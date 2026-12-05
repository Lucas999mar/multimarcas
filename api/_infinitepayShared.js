import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let cachedEnv = null;
function loadServerEnv() {
    if (cachedEnv) return cachedEnv;
    const env = { ...process.env };
    const envPath = path.resolve(__dirname, '..', '.env');
    if (fs.existsSync(envPath)) {
        const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) continue;
            const eq = trimmed.indexOf('=');
            if (eq > 0) {
                const k = trimmed.slice(0, eq).trim();
                const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
                if (!env[k]) env[k] = v;
            }
        }
    }
    cachedEnv = env;
    return env;
}

function getSupabaseCreds() {
    const env = loadServerEnv();
    const url = String(env.VITE_SUPABASE_URL || env.SUPABASE_URL || '').replace(/\/+$/, '');
    const key = String(env.SUPABASE_SERVICE_ROLE_KEY || env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || '').trim();
    if (!url || !key) return null;
    return { url, key };
}

async function sbFetch(restPath, { method = 'GET', body = null, prefer = '' } = {}) {
    const creds = getSupabaseCreds();
    if (!creds) return null;

    const headers = {
        apikey: creds.key,
        Authorization: `Bearer ${creds.key}`,
        'Content-Type': 'application/json'
    };
    if (prefer) headers.Prefer = prefer;

    const res = await fetch(`${creds.url}/rest/v1/${restPath}`, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined
    });

    if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`Supabase REST ${res.status}: ${txt}`);
    }

    const txt = await res.text();
    if (!txt) return null;
    try {
        return JSON.parse(txt);
    } catch {
        return null;
    }
}

export function resolvePublicBaseUrl(req) {
    const proto = String(req?.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim() || 'https';
    const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim();
    if (host && !host.includes('127.0.0.1') && !host.includes('localhost')) {
        return `${proto}://${host}`;
    }
    return 'https://www.rpmultimarca.com.br';
}

export function cleanHandle(raw = '') {
    return String(raw || '').trim().replace(/^@|^\$/, '').replace(/\s+/g, '');
}

export async function getInfinitePayServerConfig() {
    const rows = await sbFetch('integrations?select=*').catch(() => null);
    const ipRow = (Array.isArray(rows) ? rows : []).find(
        r => r.id === 'infinity_pay' || r.id === 'infinitepay' || r.provider === 'infinity_pay' || r.provider === 'infinitepay'
    );
    if (!ipRow) {
        return { active: false, handle: '', apiKey: '', webhookUrl: '', settings: {} };
    }
    const keys = ipRow.keys || {};
    const settings = ipRow.settings || {};
    return {
        active: Boolean(ipRow.active),
        handle: cleanHandle(keys.handle || settings.handle || ''),
        apiKey: String(keys.api_key || '').trim(),
        webhookUrl: String(settings.webhook_url || '').trim(),
        settings
    };
}

export function extractSlugFromUrl(url = '') {
    try {
        const u = new URL(url);
        const slugParam = u.searchParams.get('slug') || u.searchParams.get('invoice_slug');
        if (slugParam) return slugParam;
        const segments = u.pathname.split('/').filter(Boolean);
        return segments.length > 0 ? segments[segments.length - 1] : '';
    } catch {
        return '';
    }
}

export async function callInfinitePayCreateLink({
    apiKey = '',
    handle = '',
    order_nsu,
    items = [],
    redirect_url = '',
    webhook_url = '',
    customer = null
}) {
    const cleanApiKey = String(apiKey || '').trim();
    const cleanedHandle = cleanHandle(handle);
    if (!cleanedHandle && !cleanApiKey) {
        const err = new Error('Configure o Handle (InfiniteTag) ou a API Key da InfinitePay nas integrações.');
        err.statusCode = 400;
        throw err;
    }
    if (!Array.isArray(items) || items.length === 0) {
        const err = new Error('Lista de itens inválida para gerar link InfinitePay.');
        err.statusCode = 400;
        throw err;
    }

    const payload = {
        order_nsu: String(order_nsu || `RPM-${Date.now()}`),
        items: items.map(it => ({
            description: String(it.description || it.name || 'Produto RPM Multimarca').slice(0, 120),
            price: Math.max(100, Math.round(Number(it.price || 0))),
            quantity: Math.max(1, parseInt(it.quantity, 10) || 1)
        }))
    };

    if (cleanedHandle) payload.handle = cleanedHandle;
    if (redirect_url) payload.redirect_url = String(redirect_url);
    if (webhook_url) payload.webhook_url = String(webhook_url);
    if (customer && (customer.name || customer.email || customer.phone_number)) {
        payload.customer = {};
        if (customer.name) payload.customer.name = String(customer.name).slice(0, 100);
        if (customer.email) payload.customer.email = String(customer.email).slice(0, 120);
        if (customer.phone_number) payload.customer.phone_number = String(customer.phone_number).slice(0, 30);
    }

    const usePrivateApi = Boolean(cleanApiKey);
    const endpoint = usePrivateApi
        ? 'https://api.checkout.infinitepay.io/links'
        : 'https://api.infinitepay.io/invoices/public/checkout/links';

    const headers = { 'Content-Type': 'application/json' };
    if (usePrivateApi) {
        headers['X-Api-Key'] = cleanApiKey;
    }

    const upstream = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
    });

    const text = await upstream.text();
    let data = {};
    try {
        data = JSON.parse(text);
    } catch {
        data = { raw: text };
    }

    if (!upstream.ok) {
        const err = new Error(data?.message || data?.error || `InfinitePay HTTP ${upstream.status}`);
        err.statusCode = upstream.status;
        err.details = data;
        throw err;
    }

    const url = data.url || data.link || data.checkout_url || '';
    const slug = data.slug || data.invoice_slug || extractSlugFromUrl(url) || '';

    return {
        ok: true,
        url,
        slug,
        order_nsu: payload.order_nsu,
        raw: data
    };
}

export async function callInfinitePayPaymentCheck({
    apiKey = '',
    handle = '',
    order_nsu = '',
    transaction_nsu = '',
    slug = ''
}) {
    const cleanApiKey = String(apiKey || '').trim();
    const cleanedHandle = cleanHandle(handle);

    const payload = {};
    if (cleanedHandle) payload.handle = cleanedHandle;
    if (order_nsu) payload.order_nsu = String(order_nsu);
    if (transaction_nsu) payload.transaction_nsu = String(transaction_nsu);
    if (slug) payload.slug = String(slug);

    const usePrivateApi = Boolean(cleanApiKey);
    const endpoint = usePrivateApi
        ? 'https://api.checkout.infinitepay.io/payment_check'
        : 'https://api.infinitepay.io/invoices/public/checkout/payment_check';

    const headers = { 'Content-Type': 'application/json' };
    if (usePrivateApi) {
        headers['X-Api-Key'] = cleanApiKey;
    }

    const upstream = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
        const err = new Error(data?.message || data?.error || `InfinitePay HTTP ${upstream.status}`);
        err.statusCode = upstream.status;
        err.details = data;
        throw err;
    }

    const paid = Boolean(data?.paid || (data?.success && Number(data?.paid_amount || 0) > 0));
    return {
        ok: true,
        paid,
        paid_amount: Number(data?.paid_amount || 0),
        amount: Number(data?.amount || 0),
        installments: Number(data?.installments || 1),
        capture_method: data?.capture_method || '',
        receipt_url: data?.receipt_url || '',
        raw: data
    };
}

export async function findOrderInSupabase({ orderId = '', orderNsu = '' }) {
    if (orderId) {
        const rows = await sbFetch(`orders?id=eq.${encodeURIComponent(orderId)}&select=*&limit=1`).catch(() => null);
        if (Array.isArray(rows) && rows[0]) return rows[0];
    }
    if (orderNsu) {
        const rows = await sbFetch(`orders?number=eq.${encodeURIComponent(orderNsu)}&select=*&limit=1`).catch(() => null);
        if (Array.isArray(rows) && rows[0]) return rows[0];
    }
    return null;
}

export async function appendOrderHistoryLink({ orderId = '', orderNsu = '', url = '', slug = '' }) {
    if (!url) return;
    const order = await findOrderInSupabase({ orderId, orderNsu });
    if (!order) return;

    const hist = Array.isArray(order.history) ? order.history : [];
    const alreadySaved = hist.some(h => h?.checkout_url === url && (!slug || h?.slug === slug));
    if (alreadySaved) return;

    const nextHistory = [
        ...hist,
        {
            action: 'Link InfinitePay gerado',
            date: new Date().toISOString(),
            by: 'infinitepay',
            checkout_url: url,
            slug: slug || null,
            order_nsu: order.number
        }
    ];

    await sbFetch(`orders?id=eq.${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        body: { history: nextHistory }
    });
}

function mapCaptureMethodToPaymentMethod(captureMethod = '', fallback = 'infinitepay_pix') {
    const cm = String(captureMethod || '').toLowerCase();
    if (cm === 'pix') return 'infinitepay_pix';
    if (cm === 'credit_card' || cm === 'credit') return 'infinitepay_credit';
    if (cm === 'debit_card' || cm === 'debit') return 'infinitepay_debit';
    return fallback || 'infinitepay_pix';
}

export async function settleOrderInSupabase({
    orderNsu = '',
    orderId = '',
    paymentCheck = {},
    webhookBody = null
}) {
    const order = await findOrderInSupabase({ orderId, orderNsu });
    if (!order) return { settled: false, order: null };

    const hist = Array.isArray(order.history) ? [...order.history] : [];
    const captureMethod = paymentCheck.capture_method || webhookBody?.capture_method || '';
    const resolvedMethod = mapCaptureMethodToPaymentMethod(captureMethod, order.payment_method);
    const txNsu = webhookBody?.transaction_nsu || paymentCheck.transaction_nsu || '';
    const slug = webhookBody?.invoice_slug || webhookBody?.slug || paymentCheck.slug || '';
    const receiptUrl = paymentCheck.receipt_url || webhookBody?.receipt_url || '';
    const paidBrl = paymentCheck.paid_amount
        ? Number((Number(paymentCheck.paid_amount) / 100).toFixed(2))
        : Number(order.total || 0);

    const alreadySettled = order.status === 'paid' && order.payment_status === 'approved';

    if (!alreadySettled) {
        hist.push({
            action: 'Pagamento confirmado automaticamente via InfinitePay',
            date: new Date().toISOString(),
            by: 'infinitepay',
            order_nsu: order.number,
            transaction_nsu: txNsu || null,
            slug: slug || null,
            capture_method: captureMethod || null,
            installments: Number(paymentCheck.installments || 1),
            paid_amount_brl: paidBrl,
            receipt_url: receiptUrl || null
        });

        await sbFetch(`orders?id=eq.${encodeURIComponent(order.id)}`, {
            method: 'PATCH',
            body: {
                status: 'paid',
                payment_status: 'approved',
                payment_method: resolvedMethod,
                history: hist
            }
        });
    }

    const existingRevs = await sbFetch(`revenues?order_id=eq.${encodeURIComponent(order.id)}&select=id,type`).catch(() => []);
    const hasSaleRevenue = (Array.isArray(existingRevs) ? existingRevs : []).some(r => r.type === 'sale' || r.type === 'pos_sale');

    if (!hasSaleRevenue) {
        const revAmount = Number(order.total || paidBrl || 0);
        await sbFetch('revenues', {
            method: 'POST',
            body: [{
                order_id: order.id,
                type: order.channel === 'pos' ? 'pos_sale' : 'sale',
                amount: revAmount,
                description: `Pagamento InfinitePay pedido ${order.number}`,
                source: order.channel === 'pos' ? 'pos_infinitepay' : 'site_infinitepay'
            }]
        });

        const registers = await sbFetch('cash_registers?select=*').catch(() => []);
        const regList = Array.isArray(registers) ? registers : [];
        const openReg = regList.find(r => r.status === 'open') || regList[0];
        if (openReg) {
            const nextBal = Number((Number(openReg.current_balance || 0) + revAmount).toFixed(2));
            await sbFetch(`cash_registers?id=eq.${encodeURIComponent(openReg.id)}`, {
                method: 'PATCH',
                body: { current_balance: nextBal }
            });
        }
    }

    const pendingStockDeduction = hist.some(h => h?.stock_deducted === false) && !hist.some(h => h?.stock_deducted === true);
    if (pendingStockDeduction) {
        const items = await sbFetch(`order_items?order_id=eq.${encodeURIComponent(order.id)}&select=*`).catch(() => []);
        for (const item of (Array.isArray(items) ? items : [])) {
            const prodRows = await sbFetch(`products?id=eq.${encodeURIComponent(item.product_id)}&select=*&limit=1`).catch(() => []);
            const prod = Array.isArray(prodRows) ? prodRows[0] : null;
            if (prod) {
                const stockAfter = Math.max(0, Number(prod.stock || 0) - Number(item.quantity || 1));
                const nextSales = Number(prod.sales_count || 0) + Number(item.quantity || 1);
                await sbFetch(`products?id=eq.${encodeURIComponent(prod.id)}`, {
                    method: 'PATCH',
                    body: { stock: stockAfter, sales_count: nextSales }
                });
                await sbFetch('inventory_movements', {
                    method: 'POST',
                    body: [{
                        product_id: item.product_id,
                        product_name: prod.name,
                        type: order.channel === 'pos' ? 'pos_sale' : 'ecommerce_sale',
                        quantity: item.quantity,
                        stock_before: prod.stock || 0,
                        stock_after: stockAfter,
                        reason: `Venda InfinitePay ${order.number}`,
                        order_id: order.id,
                        employee_id: null
                    }]
                });
            }
        }
        hist.push({
            action: 'Estoque baixado após confirmação InfinitePay',
            date: new Date().toISOString(),
            by: 'sistema',
            stock_deducted: true
        });
        await sbFetch(`orders?id=eq.${encodeURIComponent(order.id)}`, {
            method: 'PATCH',
            body: { history: hist }
        });
    }

    const updatedOrder = await findOrderInSupabase({ orderId: order.id });
    return { settled: true, order: updatedOrder };
}
