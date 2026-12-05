import db from '../database/db.js';
import { DEFAULT_COMPANY_SETTINGS } from './companySettings.js';
import { detectPixType, normalizePixKey } from './pixPayload.js';

export const DEFAULT_INFINITEPAY_CONFIG = {
    active: false,
    handle: '',
    api_key: '',
    client_id: '',
    client_secret: '',
    pix_key: '',
    pix_key_type: 'CNPJ',
    receiver_name: 'RPM Multimarca',
    receiver_city: 'Macaé',
    pix_enabled: true,
    credit_enabled: true,
    debit_enabled: true,
    checkout_link_enabled: true,
    infinitetap_enabled: false,
    max_installments: 12,
    pix_discount_percent: 0,
    credit_fee_mode: 'merchant', // 'merchant' = lojista absorve | 'buyer' = cliente paga acréscimo
    credit_fee_percent: 0,
    credit_installment_fee_percent: 0,
    webhook_url: ''
};

export const PAYMENT_CONFIG_UPDATED_EVENT = 'rpm-payment-config-updated';

export function cleanInfinitePayHandle(raw = '') {
    return String(raw || '').trim().replace(/^@|^\$/, '').replace(/\s+/g, '');
}

export function normalizeIntegrationsData(rows = [], company = {}) {
    const mpRow = rows.find(r => r.id === 'mercado_pago' || r.id === 'mercadopago' || r.provider === 'mercado_pago');
    const ipRow = rows.find(r => r.id === 'infinity_pay' || r.id === 'infinitepay' || r.provider === 'infinity_pay' || r.provider === 'infinitepay');

    const ipKeys = ipRow?.keys || ipRow || {};
    const ipSettings = ipRow?.settings || ipRow || {};

    return {
        mercado_pago: {
            active: Boolean(mpRow?.active),
            public_key: mpRow?.keys?.public_key || mpRow?.public_key || '',
            access_token: mpRow?.keys?.access_token || mpRow?.access_token || '',
            pix_enabled: mpRow?.settings?.pix_enabled !== false,
            credit_enabled: mpRow?.settings?.credit_enabled !== false
        },
        infinity_pay: {
            active: Boolean(ipRow?.active),
            configuredRowExists: Boolean(ipRow),
            handle: cleanInfinitePayHandle(ipKeys.handle || ipSettings.handle || ''),
            api_key: ipKeys.api_key || '',
            client_id: ipKeys.client_id || '',
            client_secret: ipKeys.client_secret || '',
            pix_key: ipKeys.pix_key || '',
            pix_key_type: ipKeys.pix_key_type || detectPixType(ipKeys.pix_key || ''),
            receiver_name: ipSettings.receiver_name || company?.name || DEFAULT_COMPANY_SETTINGS.name,
            receiver_city: ipSettings.receiver_city || company?.city || 'Macaé',
            pix_enabled: ipSettings.pix_enabled !== false,
            credit_enabled: ipSettings.credit_enabled !== false,
            debit_enabled: ipSettings.debit_enabled !== false,
            checkout_link_enabled: ipSettings.checkout_link_enabled !== false,
            infinitetap_enabled: Boolean(ipSettings.infinitetap_enabled),
            max_installments: Math.min(12, Math.max(1, parseInt(ipSettings.max_installments ?? company?.max_installments ?? 12, 10) || 12)),
            pix_discount_percent: Math.max(0, Math.min(50, Number(ipSettings.pix_discount_percent || 0))),
            credit_fee_mode: ipSettings.credit_fee_mode === 'buyer' ? 'buyer' : 'merchant',
            credit_fee_percent: Math.max(0, Math.min(30, Number(ipSettings.credit_fee_percent || 0))),
            credit_installment_fee_percent: Math.max(0, Math.min(40, Number(ipSettings.credit_installment_fee_percent || 0))),
            webhook_url: ipSettings.webhook_url || ''
        },
        company: company ? { ...DEFAULT_COMPANY_SETTINGS, ...company } : DEFAULT_COMPANY_SETTINGS
    };
}

export async function loadPaymentConfiguration() {
    try {
        const [rows, company] = await Promise.all([
            db.getAll('integrations'),
            db.getById('site_settings', 'company')
        ]);
        return normalizeIntegrationsData(rows, company);
    } catch {
        return normalizeIntegrationsData([], DEFAULT_COMPANY_SETTINGS);
    }
}

export function buildConfiguredPaymentOptions(paymentConfig, { includeCash = false } = {}) {
    const ip = paymentConfig?.infinity_pay || DEFAULT_INFINITEPAY_CONFIG;
    const mp = paymentConfig?.mercado_pago || {};
    const options = [];
    const showDefaultInfinitePayInPos = includeCash && !ip.configuredRowExists;

    if (ip.active || showDefaultInfinitePayInPos) {
        if (ip.pix_enabled !== false) {
            const discountTag = ip.active && ip.pix_discount_percent > 0 ? ` (${ip.pix_discount_percent}% desc.)` : '';
            options.push({
                id: 'infinitepay_pix',
                label: `⚡ InfinitePay — Pix${discountTag}`,
                provider: 'infinitepay',
                mode: 'pix'
            });
        }
        if (ip.credit_enabled !== false) {
            const parcelTag = ip.max_installments > 1 ? ` (até ${ip.max_installments}x)` : '';
            options.push({
                id: 'infinitepay_credit',
                label: `⚡ InfinitePay — Crédito${parcelTag}`,
                provider: 'infinitepay',
                mode: 'credit'
            });
        }
        if (ip.active && ip.debit_enabled) {
            options.push({
                id: 'infinitepay_debit',
                label: '⚡ InfinitePay — Débito',
                provider: 'infinitepay',
                mode: 'debit'
            });
        }
    }

    if (mp.active) {
        if (mp.pix_enabled) {
            options.push({ id: 'mercadopago_pix', label: '💠 Mercado Pago — Pix', provider: 'mercadopago', mode: 'pix' });
        }
        if (mp.credit_enabled) {
            options.push({ id: 'mercadopago_credit', label: '💠 Mercado Pago — Crédito', provider: 'mercadopago', mode: 'credit' });
        }
    }

    if (includeCash) {
        options.push({ id: 'cash', label: '💵 Dinheiro', provider: 'store', mode: 'cash' });
    }
    options.push(
        { id: 'pix', label: '📱 Pix', provider: 'store', mode: 'pix' },
        { id: 'credit_card', label: '💳 Cartão de Crédito', provider: 'store', mode: 'credit' },
        { id: 'debit_card', label: '💳 Cartão de Débito', provider: 'store', mode: 'debit' }
    );

    return options;
}

export function calculateConfiguredPaymentAmounts({
    baseTotal = 0,
    paymentMethod = 'pix',
    installments = 1,
    paymentConfig = null
} = {}) {
    const cleanBase = Math.max(0, Number(baseTotal) || 0);
    const ip = paymentConfig?.infinity_pay || DEFAULT_INFINITEPAY_CONFIG;
    const isIpPix = paymentMethod === 'infinitepay_pix';
    const isIpCredit = paymentMethod === 'infinitepay_credit';
    const maxInst = ip.max_installments || 12;
    const clampedInstallments = isIpCredit ? Math.min(maxInst, Math.max(1, parseInt(installments, 10) || 1)) : 1;

    let discountPercent = 0;
    let discountAmount = 0;
    let feePercent = 0;
    let feeAmount = 0;

    if (isIpPix && ip.active && ip.pix_discount_percent > 0) {
        discountPercent = Number(ip.pix_discount_percent) || 0;
        discountAmount = Number(((cleanBase * discountPercent) / 100).toFixed(2));
    }

    if (isIpCredit && ip.active && ip.credit_fee_mode === 'buyer') {
        feePercent = clampedInstallments === 1
            ? Number(ip.credit_fee_percent || 0)
            : Number(ip.credit_installment_fee_percent || ip.credit_fee_percent || 0);
        if (feePercent > 0) {
            feeAmount = Number(((cleanBase * feePercent) / 100).toFixed(2));
        }
    }

    const finalTotal = Math.max(0, Number((cleanBase - discountAmount + feeAmount).toFixed(2)));
    const installmentValue = Number((finalTotal / clampedInstallments).toFixed(2));

    return {
        baseTotal: cleanBase,
        discountPercent,
        discountAmount,
        feePercent,
        feeAmount,
        installments: clampedInstallments,
        installmentValue,
        finalTotal
    };
}

export function formatPaymentMethodLabel(method = '') {
    switch (method) {
        case 'infinitepay_pix': return '⚡ InfinitePay (Pix)';
        case 'infinitepay_credit': return '⚡ InfinitePay (Crédito)';
        case 'infinitepay_debit': return '⚡ InfinitePay (Débito)';
        case 'mercadopago_pix': return '💠 Mercado Pago (Pix)';
        case 'mercadopago_credit': return '💠 Mercado Pago (Crédito)';
        case 'pix': return '📱 Pix';
        case 'credit_card': return '💳 Crédito';
        case 'debit_card': return '💳 Débito';
        case 'cash': return '💵 Dinheiro';
        default: return method || '—';
    }
}

export function resolveAccountPixDetails(paymentConfig) {
    const ip = paymentConfig?.infinity_pay || {};
    const company = paymentConfig?.company || DEFAULT_COMPANY_SETTINGS;
    const rawKey = (ip.pix_key || '').trim();
    const pixType = ip.pix_key_type || detectPixType(rawKey);
    return {
        configured: Boolean(rawKey),
        pixKey: rawKey,
        normalizedKey: normalizePixKey(rawKey, pixType),
        pixType,
        receiverName: (ip.receiver_name || company.name || 'RPM Multimarca').trim(),
        receiverCity: (ip.receiver_city || company.city || 'Macaé').trim(),
        infinitePayHandle: cleanInfinitePayHandle(ip.handle || '')
    };
}

export async function createInfinitePayCheckout({
    paymentConfig,
    orderNumber,
    amount,
    items = [],
    customer = null,
    redirectUrl = ''
}) {
    const ip = paymentConfig?.infinity_pay || {};
    const handle = cleanInfinitePayHandle(ip.handle || '');
    const apiKey = (ip.api_key || '').trim();

    if (!handle && !apiKey) {
        throw new Error('Configure seu Handle (InfiniteTag) ou API Key da InfinitePay em Admin → Integrações.');
    }

    const cleanAmountCents = Math.max(100, Math.round((Number(amount) || 0) * 100));
    const formattedItems = Array.isArray(items) && items.length > 0 && items.reduce((s, i) => s + Math.round((Number(i.price) || 0) * 100) * (Number(i.quantity) || 1), 0) === cleanAmountCents
        ? items.map(it => ({
            description: String(it.name || it.description || 'Produto RPM Multimarca').slice(0, 100),
            price: Math.max(100, Math.round((Number(it.price) || 0) * 100)),
            quantity: Math.max(1, parseInt(it.quantity, 10) || 1)
        }))
        : [{
            description: `Pedido ${orderNumber || 'RPM Multimarca'}`,
            price: cleanAmountCents,
            quantity: 1
        }];

    const payload = {
        apiKey,
        handle,
        order_nsu: orderNumber || `RPM-${Date.now()}`,
        items: formattedItems,
        redirect_url: redirectUrl || (typeof window !== 'undefined' ? window.location.href : ''),
        webhook_url: ip.webhook_url || '',
        customer: customer ? {
            name: customer.name || undefined,
            email: customer.email || undefined,
            phone_number: customer.phone || undefined
        } : undefined
    };

    // 1. Tenta via Vercel Serverless Proxy (/api/infinitepay-checkout)
    try {
        const res = await fetch('/api/infinitepay-checkout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
            const data = await res.json();
            if (res.ok && data?.url) {
                return { ok: true, url: data.url, slug: data.slug || '', order_nsu: data.order_nsu || payload.order_nsu, mode: 'api' };
            }
            if (!res.ok && res.status !== 404) {
                throw new Error(data?.error || `InfinitePay retornou HTTP ${res.status}`);
            }
        }
    } catch (proxyErr) {
        if (proxyErr.message && !proxyErr.message.includes('Failed to fetch') && !proxyErr.message.includes('404')) {
            throw proxyErr;
        }
    }

    // 2. Fallback direto público se rodando fora do Vercel (ex: vite dev local) e handle configurado
    if (handle) {
        try {
            const pubRes = await fetch('https://api.infinitepay.io/invoices/public/checkout/links', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    handle,
                    order_nsu: payload.order_nsu,
                    items: payload.items,
                    redirect_url: payload.redirect_url
                })
            });
            if (pubRes.ok) {
                const pubData = await pubRes.json();
                if (pubData?.url) {
                    return { ok: true, url: pubData.url, slug: pubData.slug || '', order_nsu: payload.order_nsu, mode: 'public_api' };
                }
            }
        } catch {
            // CORS fallback below
        }

        return {
            ok: true,
            url: `https://checkout.infinitepay.io/${handle}?amount=${cleanAmountCents}&order_nsu=${encodeURIComponent(payload.order_nsu)}`,
            slug: '',
            order_nsu: payload.order_nsu,
            mode: 'direct_handle'
        };
    }

    throw new Error('Não foi possível gerar o link na API da InfinitePay. Verifique o Handle / API Key em Integrações.');
}

export async function checkInfinitePayPayment({ paymentConfig, order_nsu, slug = '' }) {
    const ip = paymentConfig?.infinity_pay || {};
    const handle = cleanInfinitePayHandle(ip.handle || '');
    const apiKey = (ip.api_key || '').trim();

    const res = await fetch('/api/infinitepay-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey, handle, order_nsu, slug })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(data?.error || 'Não foi possível verificar o pagamento na InfinitePay.');
    }
    return data;
}
