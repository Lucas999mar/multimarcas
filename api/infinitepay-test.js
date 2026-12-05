import {
    getInfinitePayServerConfig,
    resolvePublicBaseUrl,
    cleanHandle
} from './_infinitepayShared.js';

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
        const body = req.body || {};
        const serverCfg = await getInfinitePayServerConfig();
        const apiKey = String(body.apiKey || serverCfg.apiKey || '').trim();
        const handle = cleanHandle(body.handle || serverCfg.handle || '');
        const webhookUrl = String(body.webhookUrl || serverCfg.webhookUrl || `${resolvePublicBaseUrl(req)}/api/infinitepay-webhook`).trim();

        if (!apiKey && !handle) {
            res.status(400).json({
                ok: false,
                connected: false,
                error: 'Informe seu Handle (InfiniteTag) ou API Key da InfinitePay e salve antes de testar.'
            });
            return;
        }

        const endpoint = apiKey
            ? 'https://api.checkout.infinitepay.io/payment_check'
            : 'https://api.infinitepay.io/invoices/public/checkout/payment_check';

        const headers = { 'Content-Type': 'application/json' };
        if (apiKey) headers['X-Api-Key'] = apiKey;

        const payload = { order_nsu: 'rpm-ping-verify' };
        if (handle) payload.handle = handle;

        const upstream = await fetch(endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify(payload)
        });

        const data = await upstream.json().catch(() => ({}));

        if (upstream.status === 401 || upstream.status === 403) {
            res.status(401).json({
                ok: false,
                connected: false,
                error: `API Key rejeitada pela InfinitePay (HTTP ${upstream.status}). Gere uma nova chave inchk_ no painel InfinitePay.`
            });
            return;
        }

        if (upstream.status >= 500) {
            res.status(502).json({
                ok: false,
                connected: false,
                error: `Servidor InfinitePay retornou HTTP ${upstream.status}.`
            });
            return;
        }

        res.status(200).json({
            ok: true,
            connected: true,
            mode: apiKey ? 'api_key' : 'public_handle',
            handle,
            hasApiKey: Boolean(apiKey),
            webhookUrl,
            probeStatus: upstream.status,
            probeResponse: data
        });
    } catch (err) {
        res.status(500).json({
            ok: false,
            connected: false,
            error: err.message || 'Falha ao conectar na API da InfinitePay'
        });
    }
}
