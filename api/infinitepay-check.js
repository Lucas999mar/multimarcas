// Vercel Serverless Proxy para verificação de status do pagamento na InfinitePay (payment_check)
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
            order_nsu = '',
            transaction_nsu = '',
            slug = ''
        } = req.body || {};

        const cleanHandle = String(handle || '').trim().replace(/^@|^\$/, '');
        const cleanApiKey = String(apiKey || '').trim();

        if (!order_nsu && !slug && !transaction_nsu) {
            res.status(400).json({ error: 'Informe order_nsu ou slug para consultar o pagamento.' });
            return;
        }

        const payload = {};
        if (cleanHandle) payload.handle = cleanHandle;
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
            res.status(upstream.status).json({
                error: data?.message || data?.error || `InfinitePay HTTP ${upstream.status}`,
                details: data
            });
            return;
        }

        res.status(200).json({
            ok: true,
            paid: Boolean(data?.paid || data?.success && data?.paid_amount > 0),
            paid_amount: data?.paid_amount || 0,
            installments: data?.installments || 1,
            capture_method: data?.capture_method || '',
            receipt_url: data?.receipt_url || '',
            raw: data
        });
    } catch (err) {
        res.status(500).json({ error: err.message || 'Erro interno ao consultar InfinitePay' });
    }
}
