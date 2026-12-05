import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import db from '../../database/db';
import { useToast } from '../../contexts/ToastContext';
import { DEFAULT_COMPANY_SETTINGS, fetchCompanySettings, buildWhatsAppUrl } from '../../utils/companySettings';
import {
    loadPaymentConfiguration,
    resolveAccountPixDetails,
    createInfinitePayCheckout,
    checkInfinitePayPayment,
    formatPaymentMethodLabel
} from '../../utils/paymentConfig';
import { buildPixBrCode, generateQrDataUrl } from '../../utils/pixPayload';

export default function OrderConfirmed() {
    const { id } = useParams();
    const toast = useToast();
    const [order, setOrder] = useState(null);
    const [settings, setSettings] = useState(DEFAULT_COMPANY_SETTINGS);
    const [paymentConfig, setPaymentConfig] = useState(null);
    const [pixBrCode, setPixBrCode] = useState('');
    const [pixQr, setPixQr] = useState('');
    const [infinitePayUrl, setInfinitePayUrl] = useState('');
    const [infinitePaySlug, setInfinitePaySlug] = useState('');
    const [infinitePayQr, setInfinitePayQr] = useState('');
    const [checking, setChecking] = useState(false);

    useEffect(() => {
        Promise.all([
            db.getById('orders', id),
            fetchCompanySettings(),
            loadPaymentConfiguration()
        ]).then(async ([ord, sett, pCfg]) => {
            setOrder(ord);
            setSettings(sett);
            setPaymentConfig(pCfg);
            if (!ord) return;

            const accPix = resolveAccountPixDetails(pCfg);
            const usesPix = ord.payment_method === 'pix' || ord.payment_method === 'infinitepay_pix';
            const usesInfinitePay = String(ord.payment_method || '').startsWith('infinitepay');

            if (usesPix && accPix.configured) {
                const brcode = buildPixBrCode({
                    pixKey: accPix.normalizedKey,
                    pixType: accPix.pixType,
                    merchantName: accPix.receiverName,
                    merchantCity: accPix.receiverCity,
                    amount: ord.total,
                    txid: ord.number
                });
                setPixBrCode(brcode);
                const qr = await generateQrDataUrl(brcode, 200);
                setPixQr(qr);
            }

            if (usesInfinitePay && (pCfg?.infinity_pay?.handle || pCfg?.infinity_pay?.api_key)) {
                try {
                    const linkRes = await createInfinitePayCheckout({
                        paymentConfig: pCfg,
                        orderNumber: ord.number,
                        amount: ord.total,
                        customer: {
                            name: ord.customer_name,
                            email: ord.customer_email,
                            phone: ord.customer_phone
                        }
                    });
                    if (linkRes?.url) {
                        setInfinitePayUrl(linkRes.url);
                        setInfinitePaySlug(linkRes.slug || '');
                        setInfinitePayQr(await generateQrDataUrl(linkRes.url, 200));
                    }
                } catch {
                    // Fallback gracefully to PIX / WhatsApp
                }
            }
        });
    }, [id]);

    async function handleCheckInfinitePay() {
        if (!order || !paymentConfig) return;
        setChecking(true);
        try {
            const res = await checkInfinitePayPayment({
                paymentConfig,
                order_nsu: order.number,
                slug: infinitePaySlug
            });
            if (res.paid) {
                const updatedHistory = [
                    ...(order.history || []),
                    { action: 'Pagamento confirmado via InfinitePay', date: new Date().toISOString(), by: 'infinitepay' }
                ];
                const updated = await db.put('orders', {
                    ...order,
                    status: 'paid',
                    payment_status: 'approved',
                    history: updatedHistory
                });
                setOrder(updated);
                toast.success('Pagamento confirmado com sucesso!');
            } else {
                toast.info('Pagamento ainda aguardando compensação na InfinitePay.');
            }
        } catch (err) {
            toast.error(err.message || 'Erro ao verificar pagamento');
        } finally {
            setChecking(false);
        }
    }

    if (!order) return <div className="page-loader"><div className="loader"></div></div>;

    const usesPix = order.payment_method === 'pix' || order.payment_method === 'infinitepay_pix';
    const usesInfinitePay = String(order.payment_method || '').startsWith('infinitepay');
    const isPaid = order.payment_status === 'approved' || order.status === 'paid';

    return (
        <div className="container" style={{ maxWidth: 620, padding: '60px 20px', textAlign: 'center' }}>
            <div className="animate-bounce" style={{ fontSize: '4rem', marginBottom: 20 }}>{isPaid ? '💚' : '✅'}</div>
            <h1 style={{ fontSize: '2rem', fontWeight: 800, marginBottom: 8 }}>
                {isPaid ? 'Pedido Pago e Confirmado!' : 'Pedido Confirmado!'}
            </h1>
            <p style={{ color: 'var(--gray-400)', marginBottom: 30 }}>
                Seu pedido foi registrado e sincronizado com a loja.
            </p>

            <div className="card" style={{ textAlign: 'left', marginBottom: 24 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                    <span style={{ color: 'var(--gray-400)' }}>Nº do Pedido</span>
                    <span style={{ fontWeight: 700, color: 'var(--red)' }}>{order.number}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                    <span style={{ color: 'var(--gray-400)' }}>Total</span>
                    <span style={{ fontWeight: 700, color: 'var(--green)' }}>R$ {order.total?.toFixed(2)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                    <span style={{ color: 'var(--gray-400)' }}>Pagamento</span>
                    <span>{formatPaymentMethodLabel(order.payment_method)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--gray-400)' }}>Entrega</span>
                    <span>{order.delivery_type === 'pickup' ? 'Retirada na Loja' : 'Entrega a domicílio'}</span>
                </div>
            </div>

            {usesInfinitePay && !isPaid && infinitePayUrl && (
                <div className="card" style={{ marginBottom: 24, textAlign: 'center', border: '1px solid rgba(59,130,246,0.35)' }}>
                    <h3 style={{ marginBottom: 10, fontWeight: 700 }}>⚡ Pagar com InfinitePay</h3>
                    <p style={{ fontSize: '0.85rem', color: 'var(--gray-400)', marginBottom: 14 }}>
                        Finalize agora pelo link oficial da loja (Pix ou Cartão de Crédito):
                    </p>
                    {infinitePayQr && (
                        <div style={{ background: '#fff', padding: 12, borderRadius: 12, display: 'inline-block', marginBottom: 14 }}>
                            <img src={infinitePayQr} alt="QR Code InfinitePay" style={{ width: 180, height: 180 }} />
                        </div>
                    )}
                    <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                        <a href={infinitePayUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
                            💳 Abrir Checkout InfinitePay
                        </a>
                        <button type="button" className="btn btn-secondary" onClick={handleCheckInfinitePay} disabled={checking}>
                            {checking ? '⏳ Verificando...' : '🔄 Já Paguei — Verificar'}
                        </button>
                    </div>
                </div>
            )}

            {usesPix && !isPaid && (
                <div className="card" style={{ marginBottom: 24, textAlign: 'center' }}>
                    <h3 style={{ marginBottom: 12, fontWeight: 700 }}>📱 Pague com Pix</h3>
                    {pixQr ? (
                        <>
                            <div style={{ background: 'var(--white)', padding: 14, borderRadius: 'var(--radius-md)', marginBottom: 12, display: 'inline-block' }}>
                                <img src={pixQr} alt="QR Code Pix" style={{ width: 190, height: 190 }} />
                            </div>
                            <p style={{ fontSize: '0.85rem', color: 'var(--gray-400)' }}>Copie o código PIX abaixo (R$ {order.total?.toFixed(2)}):</p>
                            <div style={{ display: 'flex', gap: 8, marginTop: 8, justifyContent: 'center' }}>
                                <input type="text" className="form-input" value={pixBrCode} readOnly style={{ maxWidth: 320, fontSize: '0.78rem' }} />
                                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { navigator.clipboard.writeText(pixBrCode); toast.success('Código Pix copiado!'); }}>Copiar</button>
                            </div>
                        </>
                    ) : (
                        <p style={{ fontSize: '0.88rem', color: 'var(--gray-400)' }}>
                            Chave Pix em sincronização com a loja. Entre em contato pelo WhatsApp com o número do pedido <strong>{order.number}</strong> caso precise do código manual.
                        </p>
                    )}
                </div>
            )}

            <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
                <Link to="/loja" className="btn btn-primary">Continuar Comprando</Link>
                {buildWhatsAppUrl(settings, `Olá! Fiz o pedido ${order.number} e gostaria de mais informações.`) && (
                    <a href={buildWhatsAppUrl(settings, `Olá! Fiz o pedido ${order.number} e gostaria de mais informações.`)} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp">
                        💬 WhatsApp
                    </a>
                )}
            </div>

            <p style={{ marginTop: 24, fontSize: '0.85rem', color: 'var(--gray-500)' }}>
                Acompanhe seu pedido em <Link to="/acompanhar-pedido" style={{ color: 'var(--red)' }}>Acompanhar Pedido</Link>
            </p>
        </div>
    );
}
