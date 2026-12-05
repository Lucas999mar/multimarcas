import { useState, useEffect, useRef } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import db from '../../database/db';
import { useToast } from '../../contexts/ToastContext';
import { DEFAULT_COMPANY_SETTINGS, fetchCompanySettings, buildWhatsAppUrl } from '../../utils/companySettings';
import {
    loadPaymentConfiguration,
    createInfinitePayCheckout,
    checkInfinitePayPayment,
    formatPaymentMethodLabel
} from '../../utils/paymentConfig';
import { generateQrDataUrl } from '../../utils/pixPayload';

export default function OrderConfirmed() {
    const { id } = useParams();
    const [searchParams] = useSearchParams();
    const toast = useToast();
    const [order, setOrder] = useState(null);
    const [settings, setSettings] = useState(DEFAULT_COMPANY_SETTINGS);
    const [paymentConfig, setPaymentConfig] = useState(null);
    const [infinitePayUrl, setInfinitePayUrl] = useState('');
    const [infinitePaySlug, setInfinitePaySlug] = useState('');
    const [infinitePayQr, setInfinitePayQr] = useState('');
    const [checkoutError, setCheckoutError] = useState('');
    const [checking, setChecking] = useState(false);
    const initStartedRef = useRef(false);

    useEffect(() => {
        if (initStartedRef.current) return;
        initStartedRef.current = true;

        Promise.all([
            db.getById('orders', id),
            fetchCompanySettings(),
            loadPaymentConfiguration()
        ]).then(async ([ord, sett, pCfg]) => {
            setOrder(ord);
            setSettings(sett);
            setPaymentConfig(pCfg);
            if (!ord) return;

            const isAlreadyPaid = ord.payment_status === 'approved' || ord.status === 'paid';
            const hist = Array.isArray(ord.history) ? ord.history : [];
            const savedLinkEntry = [...hist].reverse().find(h => h?.checkout_url);

            if (savedLinkEntry?.checkout_url) {
                setInfinitePayUrl(savedLinkEntry.checkout_url);
                setInfinitePaySlug(savedLinkEntry.slug || '');
                try {
                    setInfinitePayQr(await generateQrDataUrl(savedLinkEntry.checkout_url, 220));
                } catch {
                    // ignore qr err
                }
            }

            // Se retornou do redirecionamento InfinitePay, verifica imediatamente na API com transaction_nsu/slug
            const qsOrderNsu = searchParams.get('order_nsu') || ord.number;
            const qsTxNsu = searchParams.get('transaction_nsu') || '';
            const qsSlug = searchParams.get('slug') || searchParams.get('invoice_slug') || savedLinkEntry?.slug || '';

            if (!isAlreadyPaid && (qsTxNsu || qsSlug || searchParams.get('order_nsu'))) {
                try {
                    const checkRes = await checkInfinitePayPayment({
                        paymentConfig: pCfg,
                        order_id: ord.id,
                        order_nsu: qsOrderNsu,
                        transaction_nsu: qsTxNsu,
                        slug: qsSlug
                    });
                    if (checkRes?.paid && checkRes?.order) {
                        setOrder(checkRes.order);
                        toast.success('Pagamento confirmado automaticamente pela InfinitePay!');
                        return;
                    }
                } catch {
                    // fallback to generating or displaying link
                }
            }

            // Se ainda não pago e não há link salvo, gera link oficial InfinitePay na hora
            if (!isAlreadyPaid && !savedLinkEntry?.checkout_url) {
                try {
                    const ordItems = await db.query('order_items', i => i.order_id === ord.id);
                    const linkRes = await createInfinitePayCheckout({
                        paymentConfig: pCfg,
                        orderId: ord.id,
                        orderNumber: ord.number,
                        amount: ord.total,
                        items: ordItems,
                        customer: {
                            name: ord.customer_name,
                            email: ord.customer_email,
                            phone: ord.customer_phone
                        },
                        redirectUrl: `${window.location.origin}/pedido-confirmado/${ord.id}`
                    });
                    if (linkRes?.url) {
                        setInfinitePayUrl(linkRes.url);
                        setInfinitePaySlug(linkRes.slug || '');
                        setInfinitePayQr(await generateQrDataUrl(linkRes.url, 220));
                    }
                } catch (err) {
                    setCheckoutError(err.message || 'Erro ao gerar link de pagamento InfinitePay');
                }
            }
        });
    }, [id, searchParams, toast]);

    const isPaid = Boolean(order && (order.payment_status === 'approved' || order.status === 'paid'));

    // Polling automático a cada 3,5s enquanto aguarda confirmação via webhook
    useEffect(() => {
        if (!order || isPaid) return;
        const timer = setInterval(async () => {
            try {
                const latest = await db.getById('orders', order.id);
                if (latest && (latest.status === 'paid' || latest.payment_status === 'approved')) {
                    setOrder(latest);
                    toast.success('Pagamento confirmado e sincronizado no sistema!');
                }
            } catch {
                // ignore transient error
            }
        }, 3500);
        return () => clearInterval(timer);
    }, [order, isPaid, toast]);

    async function handleCheckInfinitePay() {
        if (!order || !paymentConfig) return;
        setChecking(true);
        try {
            const qsTxNsu = searchParams.get('transaction_nsu') || '';
            const qsSlug = searchParams.get('slug') || searchParams.get('invoice_slug') || infinitePaySlug || '';
            const res = await checkInfinitePayPayment({
                paymentConfig,
                order_id: order.id,
                order_nsu: order.number,
                transaction_nsu: qsTxNsu,
                slug: qsSlug
            });
            if (res.paid) {
                if (res.order) {
                    setOrder(res.order);
                } else {
                    const refreshed = await db.getById('orders', order.id);
                    if (refreshed) setOrder(refreshed);
                }
                toast.success('Pagamento confirmado com sucesso!');
            } else {
                toast.info('Pagamento ainda não confirmado na InfinitePay. Caso tenha acabado de pagar, aguarde alguns segundos.');
            }
        } catch (err) {
            toast.error(err.message || 'Erro ao verificar pagamento');
        } finally {
            setChecking(false);
        }
    }

    if (!order) return <div className="page-loader"><div className="loader"></div></div>;

    const paidEntry = Array.isArray(order.history)
        ? [...order.history].reverse().find(h => h?.receipt_url)
        : null;

    return (
        <div className="container" style={{ maxWidth: 620, padding: '60px 20px', textAlign: 'center' }}>
            <div className="animate-bounce" style={{ fontSize: '4rem', marginBottom: 20 }}>{isPaid ? '💚' : '⏳'}</div>
            <h1 style={{ fontSize: '2rem', fontWeight: 800, marginBottom: 8 }}>
                {isPaid ? 'Pagamento Confirmado!' : 'Pedido Registrado — Aguardando Pagamento'}
            </h1>
            <p style={{ color: 'var(--gray-400)', marginBottom: 30 }}>
                {isPaid
                    ? 'Seu pagamento foi aprovado e já consta no sistema da RPM Multimarca.'
                    : 'Conclua o pagamento pelo link/QR oficial da InfinitePay abaixo. Assim que aprovado, o sistema confirma automaticamente.'}
            </p>

            <div className="card" style={{ textAlign: 'left', marginBottom: 24 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                    <span style={{ color: 'var(--gray-400)' }}>Nº do Pedido</span>
                    <span style={{ fontWeight: 700, color: 'var(--red)' }}>{order.number}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                    <span style={{ color: 'var(--gray-400)' }}>Total</span>
                    <span style={{ fontWeight: 700, color: 'var(--green)' }}>R$ {Number(order.total || 0).toFixed(2)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                    <span style={{ color: 'var(--gray-400)' }}>Pagamento</span>
                    <span>{formatPaymentMethodLabel(order.payment_method)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                    <span style={{ color: 'var(--gray-400)' }}>Status</span>
                    <span className={`badge ${isPaid ? 'badge-green' : 'badge-yellow'}`}>
                        {isPaid ? 'Pago / Aprovado' : 'Aguardando Confirmação'}
                    </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--gray-400)' }}>Entrega</span>
                    <span>{order.delivery_type === 'pickup' ? 'Retirada na Loja' : 'Entrega a domicílio'}</span>
                </div>
            </div>

            {!isPaid && (
                <div className="card" style={{ marginBottom: 24, textAlign: 'center', border: '1px solid rgba(59,130,246,0.35)' }}>
                    <h3 style={{ marginBottom: 10, fontWeight: 700 }}>⚡ Pagar com InfinitePay (Pix ou Cartão de Crédito)</h3>

                    {infinitePayUrl ? (
                        <>
                            <p style={{ fontSize: '0.85rem', color: 'var(--gray-400)', marginBottom: 14 }}>
                                Escaneie o QR Code ou clique no botão para pagar diretamente na InfinitePay:
                            </p>
                            {infinitePayQr && (
                                <div style={{ background: '#fff', padding: 12, borderRadius: 12, display: 'inline-block', marginBottom: 14 }}>
                                    <img src={infinitePayQr} alt="QR Code InfinitePay" style={{ width: 190, height: 190 }} />
                                </div>
                            )}
                            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                                <a href={infinitePayUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
                                    💳 Pagar Agora na InfinitePay
                                </a>
                                <button type="button" className="btn btn-secondary" onClick={handleCheckInfinitePay} disabled={checking}>
                                    {checking ? '⏳ Verificando...' : '🔄 Já Paguei — Verificar'}
                                </button>
                            </div>
                        </>
                    ) : (
                        <div style={{ fontSize: '0.88rem', color: 'var(--gray-400)' }}>
                            <p style={{ color: checkoutError ? 'var(--red)' : 'var(--gray-400)' }}>
                                {checkoutError || 'Gerando link de pagamento seguro na InfinitePay...'}
                            </p>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={handleCheckInfinitePay} disabled={checking}>
                                {checking ? '⏳ Verificando...' : '🔄 Verificar Pagamento'}
                            </button>
                        </div>
                    )}
                </div>
            )}

            {isPaid && paidEntry?.receipt_url && (
                <div style={{ marginBottom: 20 }}>
                    <a href={paidEntry.receipt_url} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
                        🧾 Ver Comprovante InfinitePay
                    </a>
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
