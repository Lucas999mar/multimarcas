// Vercel Serverless Proxy para Checkout Integrado da InfinitePay (evita CORS e protege X-Api-Key no trânsito)
export default async function handler(req, res) {
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }
    if (req.method !== 'POST') {
        res.status(405).json({ error: 'Método não permitido' });
        return;
    }

    try {
        const {
            apiKey = '',
            handle = '',
            order_nsu,
            items = [],
            customer = null,
            redirect_url = '',
            webhook_url = ''
        } = req.body || {};

        const cleanHandle = String(handle || '').trim().replace(/^@|^\$/, '');
        const cleanApiKey = String(apiKey || '').trim();

        if (!cleanHandle && !cleanApiKey) {
            res.status(400).json({ error: 'Configure o Handle (InfiniteTag) ou a API Key da InfinitePay nas integrações.' });
            return;
        }

        if (!Array.isArray(items) || items.length === 0) {
            res.status(400).json({ error: 'Lista de itens inválida para gerar link InfinitePay.' });
            return;
        }

        const payload = {
            order_nsu: String(order_nsu || `RPM-${Date.now()}`),
            items: items.map(it => ({
                description: String(it.description || 'Produto RPM Multimarca').slice(0, 120),
                price: Math.max(100, Math.round(Number(it.price || 0))),
                quantity: Math.max(1, parseInt(it.quantity, 10) || 1)
            }))
        };

        if (cleanHandle) payload.handle = cleanHandle;
        if (redirect_url) payload.redirect_url = redirect_url;
        if (webhook_url) payload.webhook_url = webhook_url;
        if (customer && (customer.name || customer.email || customer.phone_number)) {
            payload.customer = customer;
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
            res.status(upstream.status).json({
                error: data?.message || data?.error || `InfinitePay HTTP ${upstream.status}`,
                details: data
            });
            return;
        }

        res.status(200).json({
            ok: true,
            url: data.url || data.link || data.checkout_url || '',
            slug: data.slug || data.invoice_slug || '',
            order_nsu: payload.order_nsu,
            raw: data
        });
    } catch (err) {
        res.status(500).json({ error: err.message || 'Erro interno ao gerar checkout InfinitePay' });
    }
}
