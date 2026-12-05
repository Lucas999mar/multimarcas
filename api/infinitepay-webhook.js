import {
    getInfinitePayServerConfig,
    callInfinitePayPaymentCheck,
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
        const body = req.body || {};
        const data = body.data || body;
        const orderNsu = String(data.order_nsu || body.order_nsu || '').trim();
        const slug = String(data.invoice_slug || data.slug || body.invoice_slug || body.slug || '').trim();
        const transactionNsu = String(data.transaction_nsu || body.transaction_nsu || '').trim();

        if (!orderNsu && !slug && !transactionNsu) {
            res.status(400).json({ ok: false, error: 'Payload de webhook sem identificadores de pedido.' });
            return;
        }

        const serverCfg = await getInfinitePayServerConfig();
        let verification = {
            paid: false,
            paid_amount: Number(data.paid_amount || body.paid_amount || 0),
            installments: Number(data.installments || body.installments || 1),
            capture_method: data.capture_method || body.capture_method || '',
            receipt_url: data.receipt_url || body.receipt_url || ''
        };

        try {
            const check = await callInfinitePayPaymentCheck({
                apiKey: serverCfg.apiKey,
                handle: serverCfg.handle,
                order_nsu: orderNsu,
                transaction_nsu: transactionNsu,
                slug
            });
            verification = check;
        } catch (checkErr) {
            console.warn('[InfinitePay Webhook Check Fallback]:', checkErr.message);
            verification.paid = Boolean(data.paid || body.paid || Number(data.paid_amount || 0) > 0);
        }

        let settled = false;
        if (verification.paid) {
            const result = await settleOrderInSupabase({
                orderNsu,
                paymentCheck: {
                    ...verification,
                    transaction_nsu: transactionNsu,
                    slug
                },
                webhookBody: data
            });
            settled = Boolean(result?.settled);
        }

        console.log(`[InfinitePay Webhook] order_nsu=${orderNsu || 'n/a'} slug=${slug || 'n/a'} paid=${verification.paid} settled=${settled}`);
        res.status(200).json({
            ok: true,
            received: true,
            order_nsu: orderNsu,
            paid: verification.paid,
            settled
        });
    } catch (err) {
        console.error('[InfinitePay Webhook Error]:', err);
        res.status(500).json({ ok: false, error: err.message || 'Erro ao processar webhook' });
    }
}
