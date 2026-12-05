import {
    getInfinitePayServerConfig,
    resolvePublicBaseUrl,
    cleanHandle,
    callInfinitePayCreateLink,
    appendOrderHistoryLink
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
        const {
            apiKey: clientApiKey = '',
            handle: clientHandle = '',
            order_id = '',
            order_nsu = '',
            items = [],
            customer = null,
            redirect_url = '',
            webhook_url = ''
        } = req.body || {};

        if (!Array.isArray(items) || items.length === 0) {
            res.status(400).json({ error: 'Lista de itens inválida para gerar link InfinitePay.' });
            return;
        }

        const serverCfg = await getInfinitePayServerConfig();
        const apiKey = serverCfg.apiKey || String(clientApiKey || '').trim();
        const handle = cleanHandle(serverCfg.handle || clientHandle || '');
        const baseUrl = resolvePublicBaseUrl(req);
        const resolvedWebhookUrl = String(webhook_url || serverCfg.webhookUrl || `${baseUrl}/api/infinitepay-webhook`).trim();
        const resolvedOrderNsu = String(order_nsu || `RPM-${Date.now()}`).trim();
        const resolvedRedirectUrl = String(
            redirect_url || (order_id ? `${baseUrl}/pedido-confirmado/${order_id}` : `${baseUrl}/acompanhar-pedido`)
        ).trim();

        const result = await callInfinitePayCreateLink({
            apiKey,
            handle,
            order_nsu: resolvedOrderNsu,
            items,
            redirect_url: resolvedRedirectUrl,
            webhook_url: resolvedWebhookUrl,
            customer
        });

        await appendOrderHistoryLink({
            orderId: order_id,
            orderNsu: resolvedOrderNsu,
            url: result.url,
            slug: result.slug
        }).catch(() => {});

        res.status(200).json({
            ok: true,
            url: result.url,
            slug: result.slug,
            order_nsu: result.order_nsu,
            webhook_url: resolvedWebhookUrl,
            raw: result.raw
        });
    } catch (err) {
        const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
        res.status(status).json({
            error: err.message || 'Erro interno ao gerar checkout InfinitePay',
            details: err.details || null
        });
    }
}
