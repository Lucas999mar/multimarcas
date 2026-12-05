import { useState, useEffect, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import db from '../../database/db';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
    loadPaymentConfiguration,
    buildConfiguredPaymentOptions,
    calculateConfiguredPaymentAmounts,
    resolveAccountPixDetails,
    createInfinitePayCheckout,
    checkInfinitePayPayment,
    formatPaymentMethodLabel
} from '../../utils/paymentConfig';
import { buildPixBrCode, generateQrDataUrl } from '../../utils/pixPayload';

function playScanBeep() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 1046;
        gain.gain.value = 0.08;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        setTimeout(() => {
            osc.stop();
            ctx.close().catch(() => {});
        }, 90);
    } catch {
        // Ignore audio errors
    }
}

export default function AdminPOS() {
    const [products, setProducts] = useState([]);
    const [search, setSearch] = useState('');
    const [barcodeInput, setBarcodeInput] = useState('');
    const [cart, setCart] = useState([]);
    const [customerName, setCustomerName] = useState('');
    const [customerPhone, setCustomerPhone] = useState('');
    const [paymentMethod, setPaymentMethod] = useState('cash');
    const [installments, setInstallments] = useState(1);
    const [discount, setDiscount] = useState(0);
    const [paymentConfig, setPaymentConfig] = useState(null);
    const [chargeModal, setChargeModal] = useState(null);
    const [generatingCharge, setGeneratingCharge] = useState(false);
    const [checkingCharge, setCheckingCharge] = useState(false);
    const [savingSale, setSavingSale] = useState(false);
    const [scannerOpen, setScannerOpen] = useState(false);
    const [scannerError, setScannerError] = useState('');

    const barcodeInputRef = useRef(null);
    const videoRef = useRef(null);
    const streamRef = useRef(null);
    const scanTimerRef = useRef(null);

    const { user } = useAuth();
    const toast = useToast();

    useEffect(() => {
        loadPosData();
        return () => stopCameraScanner();
    }, []);

    async function loadPosData() {
        const [allProds, pCfg] = await Promise.all([
            db.query('products', p => p.active),
            loadPaymentConfiguration()
        ]);
        setProducts(allProds);
        setPaymentConfig(pCfg);
    }

    const paymentOptions = useMemo(
        () => buildConfiguredPaymentOptions(paymentConfig, { includeCash: true }),
        [paymentConfig]
    );

    const accountPix = useMemo(
        () => resolveAccountPixDetails(paymentConfig),
        [paymentConfig]
    );

    const availableProducts = useMemo(() => {
        const q = search.trim().toLowerCase();
        return products.filter(p =>
            !q ||
            p.name?.toLowerCase().includes(q) ||
            p.barcode?.toLowerCase().includes(q) ||
            p.internal_code?.toLowerCase().includes(q) ||
            p.brand?.toLowerCase().includes(q)
        );
    }, [products, search]);

    const subtotal = cart.reduce((s, i) => s + i.price * i.quantity, 0);
    const baseTotalAfterManualDiscount = Math.max(0, subtotal - (Number(discount) || 0));

    const paymentSummary = useMemo(
        () => calculateConfiguredPaymentAmounts({
            baseTotal: baseTotalAfterManualDiscount,
            paymentMethod,
            installments,
            paymentConfig
        }),
        [baseTotalAfterManualDiscount, paymentMethod, installments, paymentConfig]
    );

    const currentChargeKey = `${paymentMethod}|${paymentSummary.installments}|${paymentSummary.finalTotal}`;
    const activeCharge = chargeModal?.chargeKey === currentChargeKey ? chargeModal : null;

    function addToCart(product) {
        if (!product || (product.stock || 0) <= 0) {
            toast.error(`Produto "${product?.name || ''}" sem estoque disponível`);
            return false;
        }
        let added = true;
        setCart(prev => {
            const existing = prev.find(i => i.product_id === product.id);
            if (existing) {
                if (existing.quantity >= product.stock) {
                    toast.error('Estoque insuficiente');
                    added = false;
                    return prev;
                }
                return prev.map(i => i.product_id === product.id ? { ...i, quantity: i.quantity + 1 } : i);
            }
            return [...prev, {
                product_id: product.id,
                name: product.name,
                barcode: product.barcode || '',
                internal_code: product.internal_code || '',
                price: product.promo_price || product.price,
                cost: product.cost || 0,
                quantity: 1,
                max_stock: product.stock
            }];
        });
        return added;
    }

    function handleBarcodeLookup(rawCode) {
        const code = String(rawCode || '').trim().toLowerCase();
        if (!code) return;

        const exact = products.find(p =>
            String(p.barcode || '').trim().toLowerCase() === code ||
            String(p.internal_code || '').trim().toLowerCase() === code ||
            String(p.id || '').trim().toLowerCase() === code
        );

        if (!exact) {
            toast.error(`Código "${rawCode.trim()}" não encontrado nos produtos`);
            return;
        }

        if ((exact.stock || 0) <= 0) {
            toast.error(`"${exact.name}" encontrado, porém está sem estoque!`);
            setBarcodeInput('');
            return;
        }

        const ok = addToCart(exact);
        if (ok) {
            playScanBeep();
            toast.success(`+1 ${exact.name}`);
            setBarcodeInput('');
        }
    }

    async function startCameraScanner() {
        setScannerError('');
        setScannerOpen(true);

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: 'environment' } },
                audio: false
            });
            streamRef.current = stream;
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                await videoRef.current.play();
            }

            if ('BarcodeDetector' in window) {
                const detector = new window.BarcodeDetector({
                    formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'qr_code']
                });
                scanTimerRef.current = setInterval(async () => {
                    if (!videoRef.current || videoRef.current.readyState < 2) return;
                    try {
                        const codes = await detector.detect(videoRef.current);
                        if (codes && codes.length > 0) {
                            const foundCode = codes[0].rawValue;
                            if (foundCode) {
                                stopCameraScanner();
                                handleBarcodeLookup(foundCode);
                            }
                        }
                    } catch {
                        // Continue scanning frames
                    }
                }, 350);
            } else {
                setScannerError('Leitura automática por câmera não é suportada neste navegador. Use um leitor USB ou digite o código e pressione Enter.');
            }
        } catch (err) {
            setScannerError('Não foi possível acessar a câmera: ' + (err.message || 'permissão negada'));
        }
    }

    function stopCameraScanner() {
        if (scanTimerRef.current) {
            clearInterval(scanTimerRef.current);
            scanTimerRef.current = null;
        }
        if (streamRef.current) {
            streamRef.current.getTracks().forEach(t => t.stop());
            streamRef.current = null;
        }
        setScannerOpen(false);
    }

    async function handleGenerateCharge() {
        if (cart.length === 0) {
            toast.error('Adicione produtos antes de gerar a cobrança');
            return;
        }
        if (paymentSummary.finalTotal <= 0) {
            toast.error('O valor total precisa ser maior que R$ 0,00');
            return;
        }

        const ip = paymentConfig?.infinity_pay;
        const orderNsu = `POS${Date.now().toString(36).toUpperCase()}`;
        setGeneratingCharge(true);

        try {
            let pixBrCode = '';
            let pixQr = '';
            let checkoutUrl = '';
            let checkoutQr = '';
            let checkoutSlug = '';
            let notice = '';

            // 1. Se método usa Pix e chave PIX está configurada na conta, gera BR Code oficial com valor sincronizado
            if ((paymentMethod === 'infinitepay_pix' || paymentMethod === 'pix') && accountPix.configured) {
                pixBrCode = buildPixBrCode({
                    pixKey: accountPix.normalizedKey,
                    pixType: accountPix.pixType,
                    merchantName: accountPix.receiverName,
                    merchantCity: accountPix.receiverCity,
                    amount: paymentSummary.finalTotal,
                    txid: orderNsu
                });
                pixQr = await generateQrDataUrl(pixBrCode, 220);
            }

            // 2. Se método é InfinitePay e conta tem handle ou api_key configurada, gera Link InfinitePay oficial
            if (paymentMethod.startsWith('infinitepay') && ip?.checkout_link_enabled !== false && (ip?.handle || ip?.api_key)) {
                try {
                    const linkRes = await createInfinitePayCheckout({
                        paymentConfig,
                        orderNumber: orderNsu,
                        amount: paymentSummary.finalTotal,
                        items: cart,
                        customer: {
                            name: customerName || 'Consumidor Balcão',
                            phone: customerPhone || ''
                        }
                    });
                    checkoutUrl = linkRes.url || '';
                    checkoutSlug = linkRes.slug || '';
                    if (checkoutUrl) {
                        checkoutQr = await generateQrDataUrl(checkoutUrl, 220);
                    }
                } catch (ipErr) {
                    notice = ipErr.message;
                }
            }

            if (!pixBrCode && !checkoutUrl) {
                toast.error(notice || 'Configure o Handle (InfiniteTag) ou a Chave PIX em Admin → Integrações para gerar a cobrança automática.');
                setGeneratingCharge(false);
                return;
            }

            setChargeModal({
                chargeKey: currentChargeKey,
                orderNsu,
                amount: paymentSummary.finalTotal,
                installments: paymentSummary.installments,
                installmentValue: paymentSummary.installmentValue,
                pixBrCode,
                pixQr,
                checkoutUrl,
                checkoutQr,
                checkoutSlug,
                paidConfirmed: false,
                notice
            });
            toast.success(`Cobrança de R$ ${paymentSummary.finalTotal.toFixed(2)} gerada na conta configurada!`);
        } catch (err) {
            toast.error('Erro ao gerar cobrança: ' + (err.message || ''));
        } finally {
            setGeneratingCharge(false);
        }
    }

    async function handleVerifyInfinitePayCharge() {
        if (!activeCharge?.orderNsu) return;
        setCheckingCharge(true);
        try {
            const check = await checkInfinitePayPayment({
                paymentConfig,
                order_nsu: activeCharge.orderNsu,
                slug: activeCharge.checkoutSlug || ''
            });
            if (check.paid) {
                const confirmed = { ...activeCharge, paidConfirmed: true, receiptUrl: check.receipt_url || '' };
                setChargeModal(confirmed);
                toast.success('Pagamento confirmado na InfinitePay! Finalizando venda...');
                await finalizeSale({ confirmedCharge: confirmed });
            } else {
                toast.info('Pagamento ainda não confirmado na InfinitePay. Caso tenha recebido na maquininha/PIX, clique em Finalizar Venda.');
            }
        } catch (err) {
            toast.error(err.message || 'Erro ao consultar pagamento na InfinitePay');
        } finally {
            setCheckingCharge(false);
        }
    }

    async function syncOpenCashRegister(paidAmount) {
        try {
            const registers = await db.getAll('cash_registers');
            const openReg = registers.find(r => r.status === 'open') || registers[0];
            if (openReg) {
                const current = Number(openReg.current_balance || 0);
                await db.put('cash_registers', {
                    ...openReg,
                    current_balance: Number((current + Number(paidAmount || 0)).toFixed(2))
                });
            }
        } catch {
            // Non-fatal if no cash register row
        }
    }

    async function finalizeSale(opts = {}) {
        if (cart.length === 0) { toast.error('Adicione produtos'); return; }
        const finalCustomerName = customerName.trim() || 'Consumidor Balcão';

        setSavingSale(true);
        try {
            const resolvedCharge = opts?.confirmedCharge || activeCharge;
            const orderNum = resolvedCharge?.orderNsu || `POS${Date.now().toString(36).toUpperCase()}`;
            const chargedTotal = paymentSummary.finalTotal;
            const totalDiscount = Number(((Number(discount) || 0) + paymentSummary.discountAmount).toFixed(2));
            const accountSummary = paymentMethod.startsWith('infinitepay')
                ? `InfinitePay${accountPix.infinitePayHandle ? ` (@${accountPix.infinitePayHandle})` : ''}${paymentSummary.installments > 1 ? ` ${paymentSummary.installments}x` : ''}`
                : formatPaymentMethodLabel(paymentMethod);

            const order = await db.put('orders', {
                number: orderNum,
                customer_name: finalCustomerName,
                customer_phone: customerPhone,
                subtotal,
                discount: totalDiscount,
                shipping_cost: 0,
                total: chargedTotal,
                payment_method: paymentMethod,
                status: 'paid',
                payment_status: 'approved',
                channel: 'pos',
                delivery_type: 'pickup',
                history: [{
                    action: `Venda no balcão (${accountSummary})`,
                    date: new Date().toISOString(),
                    by: user?.name || 'admin',
                    gateway: paymentMethod.startsWith('infinitepay') ? 'infinitepay' : 'store',
                    installments: paymentSummary.installments,
                    charged_total: chargedTotal,
                    infinitepay_handle: accountPix.infinitePayHandle || null,
                    pix_key_used: accountPix.configured ? accountPix.normalizedKey : null,
                    checkout_url: resolvedCharge?.checkoutUrl || null,
                    order_nsu: resolvedCharge?.orderNsu || orderNum
                }]
            });

            for (const item of cart) {
                await db.put('order_items', {
                    order_id: order.id,
                    product_id: item.product_id,
                    name: item.name,
                    price: item.price,
                    quantity: item.quantity
                });
                const prod = await db.getById('products', item.product_id);
                if (prod) {
                    const stockAfter = Math.max(0, prod.stock - item.quantity);
                    await db.put('products', { ...prod, stock: stockAfter, sales_count: (prod.sales_count || 0) + item.quantity });
                    await db.put('inventory_movements', {
                        product_id: item.product_id,
                        product_name: prod.name,
                        type: 'pos_sale',
                        quantity: item.quantity,
                        stock_before: prod.stock,
                        stock_after: stockAfter,
                        reason: `Venda balcão ${orderNum} (${accountSummary})`,
                        order_id: order.id,
                        employee_id: user?.id || null
                    });
                }
            }

            await db.put('revenues', {
                order_id: order.id,
                type: 'pos_sale',
                amount: chargedTotal,
                description: `Venda balcão ${orderNum} — ${accountSummary}`,
                source: paymentMethod.startsWith('infinitepay') ? 'pos_infinitepay' : 'pos'
            });

            await syncOpenCashRegister(chargedTotal);

            try {
                await db.put('audit_log', {
                    user_id: user?.id || null,
                    action: 'pos_sale',
                    entity_type: 'order',
                    entity_id: String(order.id),
                    details: `Venda balcão ${orderNum} (${accountSummary}): R$ ${chargedTotal.toFixed(2)}`
                });
            } catch { /* ignore audit error */ }

            toast.success(`Venda ${orderNum} finalizada e sincronizada! Total pago: R$ ${chargedTotal.toFixed(2)}`);
            setCart([]);
            setCustomerName('');
            setCustomerPhone('');
            setDiscount(0);
            setInstallments(1);
            setChargeModal(null);
            loadPosData();
            barcodeInputRef.current?.focus();
        } catch (err) {
            toast.error('Erro ao finalizar venda: ' + (err.message || ''));
        } finally {
            setSavingSale(false);
        }
    }

    const ipActive = Boolean(paymentConfig?.infinity_pay?.active);
    const maxInst = paymentConfig?.infinity_pay?.max_installments || 12;
    const showsInfinitePayBox = paymentMethod.startsWith('infinitepay') || (paymentMethod === 'pix' && accountPix.configured);

    return (
        <div className="animate-fade">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
                <h1 style={{ fontSize: '1.5rem', fontWeight: 800, margin: 0 }}>💰 Venda no Balcão (PDV)</h1>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', background: 'var(--black-card)', border: '1px solid var(--gray-800)', padding: '8px 14px', borderRadius: 12, fontSize: '0.82rem' }}>
                    {ipActive || accountPix.configured ? (
                        <>
                            <span style={{ color: 'var(--green)', fontWeight: 700 }}>● Conta Sincronizada:</span>
                            <span style={{ color: 'var(--gray-200)' }}>
                                {accountPix.infinitePayHandle ? `@${accountPix.infinitePayHandle}` : accountPix.receiverName}
                                {accountPix.configured ? ` • PIX ${accountPix.pixType}` : ''}
                            </span>
                        </>
                    ) : (
                        <span style={{ color: 'var(--yellow)' }}>⚠️ Conta recebedora ainda não configurada</span>
                    )}
                    <Link to="/admin/pagamentos" style={{ color: '#60a5fa', fontWeight: 600, textDecoration: 'none' }}>
                        Configurar Conta →
                    </Link>
                </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 420px', gap: 20 }} className="cart-layout">
                <div>
                    {/* Barra dedicada de Leitor / Código de Barras */}
                    <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                        <div style={{ flex: 1, minWidth: 220, position: 'relative' }}>
                            <input
                                ref={barcodeInputRef}
                                type="text"
                                className="form-input"
                                placeholder="║▌ Bipar código de barras ou digitar código + Enter..."
                                value={barcodeInput}
                                onChange={e => setBarcodeInput(e.target.value)}
                                onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleBarcodeLookup(barcodeInput);
                                    }
                                }}
                                style={{ borderColor: 'rgba(37, 99, 235, 0.5)' }}
                            />
                        </div>
                        <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => handleBarcodeLookup(barcodeInput)}
                            disabled={!barcodeInput.trim()}
                        >
                            + Adicionar Código
                        </button>
                        <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={startCameraScanner}
                            title="Ler código de barras com a câmera"
                        >
                            📷 Câmera
                        </button>
                    </div>

                    {/* Filtro lateral de produtos */}
                    <input
                        type="text"
                        className="form-input"
                        placeholder="🔍 Filtrar produtos por nome, marca, código interno ou código de barras..."
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        onKeyDown={e => {
                            if (e.key === 'Enter' && search.trim()) {
                                e.preventDefault();
                                const exactMatch = products.find(p =>
                                    String(p.barcode || '').trim().toLowerCase() === search.trim().toLowerCase() ||
                                    String(p.internal_code || '').trim().toLowerCase() === search.trim().toLowerCase()
                                );
                                if (exactMatch) {
                                    if (addToCart(exactMatch)) {
                                        playScanBeep();
                                        toast.success(`+1 ${exactMatch.name}`);
                                        setSearch('');
                                    }
                                } else if (availableProducts.length === 1) {
                                    if (addToCart(availableProducts[0])) {
                                        playScanBeep();
                                        toast.success(`+1 ${availableProducts[0].name}`);
                                        setSearch('');
                                    }
                                }
                            }
                        }}
                        style={{ marginBottom: 16 }}
                    />

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))', gap: 10 }}>
                        {availableProducts.slice(0, 24).map(p => {
                            const outOfStock = (p.stock || 0) <= 0;
                            return (
                                <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => addToCart(p)}
                                    disabled={outOfStock}
                                    className="card"
                                    style={{
                                        textAlign: 'left',
                                        padding: 12,
                                        cursor: outOfStock ? 'not-allowed' : 'pointer',
                                        opacity: outOfStock ? 0.55 : 1,
                                        border: '1px solid var(--gray-800)',
                                        background: 'var(--black-card)'
                                    }}
                                >
                                    <div style={{ fontWeight: 600, fontSize: '0.86rem', marginBottom: 4 }}>{p.name}</div>
                                    {(p.barcode || p.internal_code) && (
                                        <div style={{ fontSize: '0.73rem', color: 'var(--gray-500)', fontFamily: 'monospace', marginBottom: 6 }}>
                                            {p.barcode ? `EAN: ${p.barcode}` : `Cód: ${p.internal_code}`}
                                        </div>
                                    )}
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                                        <span style={{ color: 'var(--green)', fontWeight: 700 }}>R$ {(p.promo_price || p.price).toFixed(2)}</span>
                                        <span style={{ color: p.stock <= (p.min_stock || 5) ? 'var(--red)' : 'var(--gray-400)' }}>
                                            {outOfStock ? 'Sem estoque' : `${p.stock} un.`}
                                        </span>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="card" style={{ position: 'sticky', top: 80, maxHeight: 'calc(100vh - 110px)', overflow: 'auto' }}>
                    <h3 style={{ fontWeight: 700, marginBottom: 14 }}>🧾 Venda Atual</h3>

                    <div className="form-group">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                            <label className="form-label" style={{ marginBottom: 0 }}>Cliente</label>
                            <button
                                type="button"
                                style={{ background: 'none', border: 'none', color: '#60a5fa', fontSize: '0.75rem', cursor: 'pointer' }}
                                onClick={() => setCustomerName('Consumidor Balcão')}
                            >
                                Preencher Balcão
                            </button>
                        </div>
                        <input
                            type="text"
                            className="form-input"
                            value={customerName}
                            onChange={e => setCustomerName(e.target.value)}
                            placeholder="Nome do cliente (ou Consumidor Balcão)"
                        />
                    </div>
                    <div className="form-group">
                        <label className="form-label">Telefone / WhatsApp</label>
                        <input type="tel" className="form-input" value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} />
                    </div>

                    {cart.length === 0 ? (
                        <p style={{ textAlign: 'center', color: 'var(--gray-500)', padding: 18 }}>
                            Bipe um código de barras ou clique em um produto
                        </p>
                    ) : (
                        cart.map(item => (
                            <div key={item.product_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid var(--gray-800)', fontSize: '0.85rem' }}>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontWeight: 600 }}>{item.name}</div>
                                    {item.barcode && (
                                        <div style={{ fontSize: '0.72rem', color: 'var(--gray-500)', fontFamily: 'monospace' }}>{item.barcode}</div>
                                    )}
                                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 }}>
                                        <button type="button" className="btn btn-secondary btn-icon-sm" style={{ width: 24, height: 24, fontSize: '0.75rem' }} onClick={() => setCart(prev => item.quantity <= 1 ? prev.filter(i => i.product_id !== item.product_id) : prev.map(i => i.product_id === item.product_id ? { ...i, quantity: i.quantity - 1 } : i))}>−</button>
                                        <span style={{ fontWeight: 700 }}>{item.quantity}</span>
                                        <button type="button" className="btn btn-secondary btn-icon-sm" style={{ width: 24, height: 24, fontSize: '0.75rem' }} onClick={() => { if (item.quantity < item.max_stock) setCart(prev => prev.map(i => i.product_id === item.product_id ? { ...i, quantity: i.quantity + 1 } : i)); else toast.error('Estoque insuficiente'); }}>+</button>
                                    </div>
                                </div>
                                <div style={{ textAlign: 'right' }}>
                                    <div style={{ fontWeight: 600 }}>R$ {(item.price * item.quantity).toFixed(2)}</div>
                                    <button type="button" style={{ background: 'none', border: 'none', color: 'var(--red)', fontSize: '0.75rem', cursor: 'pointer' }} onClick={() => setCart(prev => prev.filter(i => i.product_id !== item.product_id))}>Remover</button>
                                </div>
                            </div>
                        ))
                    )}

                    <div style={{ marginTop: 14 }}>
                        <div className="form-group">
                            <label className="form-label">Desconto Manual (R$)</label>
                            <input type="number" step="0.01" min="0" className="form-input" value={discount} onChange={e => setDiscount(parseFloat(e.target.value) || 0)} />
                        </div>

                        <div className="form-group">
                            <label className="form-label">Forma de Pagamento</label>
                            <select
                                className="form-select"
                                value={paymentMethod}
                                onChange={e => {
                                    setPaymentMethod(e.target.value);
                                    if (e.target.value !== 'infinitepay_credit') setInstallments(1);
                                }}
                            >
                                {paymentOptions.map(opt => (
                                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                                ))}
                            </select>
                        </div>

                        {paymentMethod === 'infinitepay_credit' && (
                            <div className="form-group">
                                <label className="form-label">Parcelas no Crédito InfinitePay</label>
                                <select
                                    className="form-select"
                                    value={installments}
                                    onChange={e => setInstallments(parseInt(e.target.value, 10) || 1)}
                                >
                                    {Array.from({ length: maxInst }, (_, i) => i + 1).map(n => {
                                        const calc = calculateConfiguredPaymentAmounts({
                                            baseTotal: baseTotalAfterManualDiscount,
                                            paymentMethod: 'infinitepay_credit',
                                            installments: n,
                                            paymentConfig
                                        });
                                        return (
                                            <option key={n} value={n}>
                                                {n}x de R$ {calc.installmentValue.toFixed(2)} {calc.feePercent > 0 ? `(Total R$ ${calc.finalTotal.toFixed(2)})` : 'sem juros'}
                                            </option>
                                        );
                                    })}
                                </select>
                            </div>
                        )}
                    </div>

                    {/* Totais Sincronizados */}
                    <div style={{ borderTop: '1px solid var(--gray-800)', paddingTop: 12, marginTop: 10 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, fontSize: '0.88rem' }}>
                            <span style={{ color: 'var(--gray-400)' }}>Subtotal</span>
                            <span>R$ {subtotal.toFixed(2)}</span>
                        </div>
                        {discount > 0 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, fontSize: '0.88rem' }}>
                                <span style={{ color: 'var(--green)' }}>Desconto manual</span>
                                <span style={{ color: 'var(--green)' }}>-R$ {discount.toFixed(2)}</span>
                            </div>
                        )}
                        {paymentSummary.discountAmount > 0 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, fontSize: '0.88rem' }}>
                                <span style={{ color: 'var(--green)' }}>Desconto Pix ({paymentSummary.discountPercent}%)</span>
                                <span style={{ color: 'var(--green)' }}>-R$ {paymentSummary.discountAmount.toFixed(2)}</span>
                            </div>
                        )}
                        {paymentSummary.feeAmount > 0 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, fontSize: '0.88rem' }}>
                                <span style={{ color: 'var(--yellow)' }}>Taxa Crédito ({paymentSummary.feePercent}%)</span>
                                <span style={{ color: 'var(--yellow)' }}>+R$ {paymentSummary.feeAmount.toFixed(2)}</span>
                            </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '1.28rem', marginTop: 8 }}>
                            <span>Total a Receber</span>
                            <span style={{ color: 'var(--green)' }}>R$ {paymentSummary.finalTotal.toFixed(2)}</span>
                        </div>
                        {paymentMethod === 'infinitepay_credit' && paymentSummary.installments > 1 && (
                            <div style={{ textAlign: 'right', fontSize: '0.8rem', color: 'var(--gray-400)' }}>
                                {paymentSummary.installments}x de R$ {paymentSummary.installmentValue.toFixed(2)}
                            </div>
                        )}
                    </div>

                    {/* Bloco de Cobrança Direta na Conta Configurada (InfinitePay / PIX) */}
                    {showsInfinitePayBox && cart.length > 0 && (
                        <div style={{ marginTop: 14, padding: 12, borderRadius: 12, border: '1px solid rgba(59,130,246,0.35)', background: 'rgba(37,99,235,0.08)' }}>
                            <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: 6, color: '#93c5fd' }}>
                                {paymentMethod.startsWith('infinitepay') ? '⚡ Cobrança InfinitePay na Conta Configurada' : '📱 QR Code PIX da Conta'}
                            </div>
                            {!accountPix.configured && !accountPix.infinitePayHandle && !paymentConfig?.infinity_pay?.api_key ? (
                                <p style={{ fontSize: '0.78rem', color: 'var(--gray-400)', margin: '4px 0 8px' }}>
                                    Cadastre seu Handle InfinitePay ou Chave PIX em <Link to="/admin/pagamentos" style={{ color: '#60a5fa' }}>Integrações</Link> para gerar o QR Code e link automaticamente.
                                </p>
                            ) : (
                                <button
                                    type="button"
                                    className="btn btn-secondary btn-sm btn-full"
                                    onClick={handleGenerateCharge}
                                    disabled={generatingCharge}
                                >
                                    {generatingCharge ? '⏳ Gerando...' : `📲 Gerar QR / Link R$ ${paymentSummary.finalTotal.toFixed(2)}`}
                                </button>
                            )}

                            {activeCharge && (
                                <div style={{ marginTop: 12, textAlign: 'center', background: 'rgba(0,0,0,0.45)', borderRadius: 10, padding: 12 }}>
                                    {activeCharge.pixQr && (
                                        <div style={{ marginBottom: 10 }}>
                                            <div style={{ fontSize: '0.76rem', color: 'var(--green)', fontWeight: 700, marginBottom: 6 }}>
                                                PIX Copia e Cola ({accountPix.receiverName})
                                            </div>
                                            <img src={activeCharge.pixQr} alt="QR Code PIX" style={{ width: 170, height: 170, borderRadius: 8, background: '#fff', padding: 6 }} />
                                            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                                                <input type="text" className="form-input" value={activeCharge.pixBrCode} readOnly style={{ fontSize: '0.72rem' }} />
                                                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { navigator.clipboard.writeText(activeCharge.pixBrCode); toast.success('PIX copiado!'); }}>Copiar</button>
                                            </div>
                                        </div>
                                    )}

                                    {activeCharge.checkoutUrl && (
                                        <div style={{ marginTop: activeCharge.pixQr ? 12 : 0 }}>
                                            {!activeCharge.pixQr && activeCharge.checkoutQr && (
                                                <img src={activeCharge.checkoutQr} alt="QR InfinitePay" style={{ width: 170, height: 170, borderRadius: 8, background: '#fff', padding: 6, marginBottom: 8 }} />
                                            )}
                                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                                                <a href={activeCharge.checkoutUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm">
                                                    ↗️ Abrir InfinitePay
                                                </a>
                                                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { navigator.clipboard.writeText(activeCharge.checkoutUrl); toast.success('Link copiado!'); }}>
                                                    Copiar Link
                                                </button>
                                                <button type="button" className="btn btn-success btn-sm" onClick={handleVerifyInfinitePayCharge} disabled={checkingCharge}>
                                                    {checkingCharge ? '⏳...' : '🔄 Verificar Status'}
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    <button
                        type="button"
                        className="btn btn-primary btn-full btn-lg"
                        style={{ marginTop: 16 }}
                        onClick={() => finalizeSale()}
                        disabled={cart.length === 0 || savingSale}
                    >
                        {savingSale ? '⏳ Salvando venda...' : `✅ Finalizar Venda – R$ ${paymentSummary.finalTotal.toFixed(2)}`}
                    </button>
                </div>
            </div>

            {/* Modal de Scanner de Código de Barras pela Câmera */}
            {scannerOpen && (
                <div className="modal-overlay" onClick={stopCameraScanner}>
                    <div className="modal" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3 className="modal-title">📷 Leitor de Código de Barras</h3>
                            <button className="modal-close" onClick={stopCameraScanner}>✕</button>
                        </div>
                        <div className="modal-body" style={{ textAlign: 'center' }}>
                            <video ref={videoRef} playsInline muted style={{ width: '100%', maxHeight: 320, borderRadius: 12, background: '#000', objectFit: 'cover' }} />
                            {scannerError ? (
                                <p style={{ color: 'var(--red)', fontSize: '0.85rem', marginTop: 12 }}>{scannerError}</p>
                            ) : (
                                <p style={{ color: 'var(--gray-400)', fontSize: '0.85rem', marginTop: 12 }}>
                                    Aponte a câmera para o código de barras do produto.
                                </p>
                            )}
                        </div>
                        <div className="modal-footer">
                            <button type="button" className="btn btn-ghost" onClick={stopCameraScanner}>Fechar</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
