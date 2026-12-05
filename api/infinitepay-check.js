import {
    getInfinitePayServerConfig,
    cleanHandle,
    callInfinitePayPaymentCheck,
    findOrderInSupabase,
    settleOrderInSupabase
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
            transaction_nsu = '',
            slug = ''
        } = req.body || {};

        if (!order_id && !order_nsu && !slug && !transaction_nsu) {
            res.status(400).json({ error: 'Informe order_nsu ou slug para consultar o pagamento.' });
            return;
        }

        // 1. Verifica se o webhook já liquidou o pedido no Supabase
        const existingOrder = await findOrderInSupabase({ orderId: order_id, orderNsu: order_nsu });
        if (existingOrder && existingOrder.status === 'paid' && existingOrder.payment_status === 'approved') {
            res.status(200).json({
                ok: true,
                paid: true,
                settled: true,
                source: 'webhook_db',
                order: existingOrder
            });
            return;
        }

        const serverCfg = await getInfinitePayServerConfig();
        const apiKey = serverCfg.apiKey || String(clientApiKey || '').trim();
        const handle = cleanHandle(serverCfg.handle || clientHandle || '');

        // Tenta reaproveitar slug/transaction_nsu salvo no history caso não tenha vindo no body
        let resolvedSlug = String(slug || '').trim();
        let resolvedTxNsu = String(transaction_nsu || '').trim();
        if (existingOrder && Array.isArray(existingOrder.history)) {
            for (let i = existingOrder.history.length - 1; i >= 0; i -= 1) {
                const h = existingOrder.history[i] || {};
                if (!resolvedSlug && h.slug) resolvedSlug = String(h.slug);
                if (!resolvedTxNsu && h.transaction_nsu) resolvedTxNsu = String(h.transaction_nsu);
            }
        }

        const check = await callInfinitePayPaymentCheck({
            apiKey,
            handle,
            order_nsu: order_nsu || existingOrder?.number || '',
            transaction_nsu: resolvedTxNsu,
            slug: resolvedSlug
        });

        let settledResult = null;
        if (check.paid) {
            settledResult = await settleOrderInSupabase({
                orderNsu: order_nsu || existingOrder?.number || '',
                orderId: order_id || existingOrder?.id || '',
                paymentCheck: {
                    ...check,
                    transaction_nsu: resolvedTxNsu,
                    slug: resolvedSlug
                }
            });
        }

        res.status(200).json({
            ok: true,
            paid: check.paid,
            settled: Boolean(settledResult?.settled),
            paid_amount: check.paid_amount,
            installments: check.installments,
            capture_method: check.capture_method,
            receipt_url: check.receipt_url,
            order: settledResult?.order || existingOrder || null,
            raw: check.raw
        });
    } catch (err) {
        const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
        res.status(status).json({
            error: err.message || 'Erro interno ao consultar InfinitePay',
            details: err.details || null
        });
    }
}
