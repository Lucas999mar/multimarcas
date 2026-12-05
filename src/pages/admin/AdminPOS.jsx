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
import { generateQrDataUrl } from '../../utils/pixPayload';
import { saveCrediarioAccount, buildInstallmentSchedule } from '../../utils/crediarioStore';
import { printCompanyReceipt, downloadCompanyReceiptPdf } from '../../utils/fiscalReceipt';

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

function nextMonthIso() {
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    return d.toISOString().slice(0, 10);
}

export default function AdminPOS() {
    const [products, setProducts] = useState([]);
    const [search, setSearch] = useState('');
    const [barcodeInput, setBarcodeInput] = useState('');
    const [cart, setCart] = useState([]);
    const [customerName, setCustomerName] = useState('');
    const [customerPhone, setCustomerPhone] = useState('');
    const [customerDoc, setCustomerDoc] = useState('');
    const [paymentMethod, setPaymentMethod] = useState('infinitepay_pix');
    const [installments, setInstallments] = useState(1);
    const [discount, setDiscount] = useState(0);

    // Crediário inputs
    const [crediarioDownPayment, setCrediarioDownPayment] = useState(0);
    const [crediarioInstallments, setCrediarioInstallments] = useState(3);
    const [crediarioFirstDue, setCrediarioFirstDue] = useState(nextMonthIso());

    const [paymentConfig, setPaymentConfig] = useState(null);
    const [chargeModal, setChargeModal] = useState(null);
    const [generatingCharge, setGeneratingCharge] = useState(false);
    const [checkingCharge, setCheckingCharge] = useState(false);
    const [savingSale, setSavingSale] = useState(false);
    const [scannerOpen, setScannerOpen] = useState(false);
    const [scannerError, setScannerError] = useState('');
    const [completedReceipt, setCompletedReceipt] = useState(null);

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
        () => buildConfiguredPaymentOptions(paymentConfig, { includeCash: true, includeCrediario: true }),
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

    // Polling automático no PDV enquanto aguarda cliente pagar cobrança InfinitePay gerada
    useEffect(() => {
        if (!activeCharge?.orderId || activeCharge?.paidConfirmed) return;

        const timer = setInterval(async () => {
            try {
                const latest = await db.getById('orders', activeCharge.orderId);
                if (latest && (latest.status === 'paid' || latest.payment_status === 'approved')) {
                    playScanBeep();
                    toast.success(`Pagamento InfinitePay de R$ ${Number(latest.total || 0).toFixed(2)} confirmado automaticamente!`);
                    const itemsSnapshot = [...cart];
                    setCompletedReceipt({ order: latest, items: itemsSnapshot });
                    setCart([]);
                    setCustomerName('');
                    setCustomerPhone('');
                    setCustomerDoc('');
                    setDiscount(0);
                    setInstallments(1);
                    setChargeModal(null);
                    loadPosData();
                    barcodeInputRef.current?.focus();
                }
            } catch {
                // ignore polling error
            }
        }, 3500);

        return () => clearInterval(timer);
    }, [activeCharge?.orderId, activeCharge?.paidConfirmed, cart, toast]);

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

        const orderNsu = `POS${Date.now().toString(36).toUpperCase()}`;
        const finalCustomerName = customerName.trim() || 'Consumidor Balcão';
        const chargedTotal = paymentSummary.finalTotal;
        const totalDiscount = Number(((Number(discount) || 0) + paymentSummary.discountAmount).toFixed(2));
        setGeneratingCharge(true);

        try {
            // 1. Cria pedido pendente no Supabase para que o Webhook da InfinitePay possa baixar na hora
            const pendingOrder = await db.put('orders', {
                number: orderNsu,
                customer_name: finalCustomerName,
                customer_phone: customerPhone,
                subtotal,
                discount: totalDiscount,
                shipping_cost: 0,
                total: chargedTotal,
                payment_method: paymentMethod,
                status: 'pending_payment',
                payment_status: 'pending',
                channel: 'pos',
                delivery_type: 'pickup',
                history: [{
                    action: `Cobrança InfinitePay gerada no balcão (${formatPaymentMethodLabel(paymentMethod)})`,
                    date: new Date().toISOString(),
                    by: user?.name || 'admin',
                    gateway: 'infinitepay',
                    installments: paymentSummary.installments,
                    stock_deducted: false
                }]
            });

            for (const item of cart) {
                await db.put('order_items', {
                    order_id: pendingOrder.id,
                    product_id: item.product_id,
                    name: item.name,
                    price: item.price,
                    quantity: item.quantity
                });
            }

            // 2. Gera Link Oficial da InfinitePay + Webhook
            const linkRes = await createInfinitePayCheckout({
                paymentConfig,
                orderId: pendingOrder.id,
                orderNumber: orderNsu,
                amount: chargedTotal,
                items: cart,
                customer: {
                    name: finalCustomerName,
                    phone: customerPhone || ''
                },
                redirectUrl: `${window.location.origin}/pedido-confirmado/${pendingOrder.id}`
            });

            const checkoutUrl = linkRes.url || '';
            const checkoutSlug = linkRes.slug || '';
            const checkoutQr = checkoutUrl ? await generateQrDataUrl(checkoutUrl, 220) : '';

            setChargeModal({
                chargeKey: currentChargeKey,
                orderId: pendingOrder.id,
                orderNsu,
                amount: chargedTotal,
                installments: paymentSummary.installments,
                installmentValue: paymentSummary.installmentValue,
                checkoutUrl,
                checkoutQr,
                checkoutSlug,
                paidConfirmed: false
            });
            toast.success(`Link de pagamento InfinitePay de R$ ${chargedTotal.toFixed(2)} gerado! Aguardando pagamento...`);
        } catch (err) {
            toast.error('Erro ao gerar cobrança InfinitePay: ' + (err.message || ''));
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
                order_id: activeCharge.orderId,
                order_nsu: activeCharge.orderNsu,
                slug: activeCharge.checkoutSlug || ''
            });
            if (check.paid) {
                playScanBeep();
                toast.success('Pagamento confirmado na InfinitePay e pedido baixado!');
                const itemsSnapshot = [...cart];
                const settledOrder = check.order || await db.getById('orders', activeCharge.orderId);
                setCompletedReceipt({ order: settledOrder, items: itemsSnapshot });
                setCart([]);
                setCustomerName('');
                setCustomerPhone('');
                setCustomerDoc('');
                setDiscount(0);
                setInstallments(1);
                setChargeModal(null);
                loadPosData();
                barcodeInputRef.current?.focus();
            } else {
                toast.info('Pagamento ainda aguardando confirmação na InfinitePay. Caso tenha passado na maquininha presencial, use Finalizar Venda Manual.');
            }
        } catch (err) {
            toast.error(err.message || 'Erro ao consultar pagamento na InfinitePay');
        } finally {
            setCheckingCharge(false);
        }
    }

    async function syncOpenCashRegister(paidAmount) {
        if (!paidAmount || paidAmount <= 0) return;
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
            // Non-fatal
        }
    }

    async function finalizeSale() {
        if (cart.length === 0) { toast.error('Adicione produtos'); return; }
        const finalCustomerName = customerName.trim() || 'Consumidor Balcão';
        const chargedTotal = paymentSummary.finalTotal;
        const totalDiscount = Number(((Number(discount) || 0) + paymentSummary.discountAmount).toFixed(2));
        const itemsSnapshot = [...cart];

        if (paymentMethod === 'crediario') {
            const down = Math.max(0, Number(crediarioDownPayment) || 0);
            if (down >= chargedTotal) {
                toast.error('Para crediário, a entrada deve ser menor que o valor total.');
                return;
            }
        }

        setSavingSale(true);
        try {
            const isCrediario = paymentMethod === 'crediario';
            const downPayment = isCrediario ? Math.max(0, Number(crediarioDownPayment) || 0) : 0;
            const orderNum = activeCharge?.orderNsu || `POS${Date.now().toString(36).toUpperCase()}`;
            const accountSummary = paymentMethod.startsWith('infinitepay')
                ? `InfinitePay${accountPix.infinitePayHandle ? ` (@${accountPix.infinitePayHandle})` : ''}${paymentSummary.installments > 1 ? ` ${paymentSummary.installments}x` : ''}`
                : formatPaymentMethodLabel(paymentMethod);

            let savedOrder = null;
            let needItemsInsert = true;

            if (activeCharge?.orderId) {
                const existingPending = await db.getById('orders', activeCharge.orderId);
                if (existingPending) {
                    needItemsInsert = false;
                    const hist = [...(existingPending.history || []), {
                        action: `Recebimento confirmado no balcão (${accountSummary})`,
                        date: new Date().toISOString(),
                        by: user?.name || 'admin',
                        stock_deducted: true
                    }];
                    savedOrder = await db.put('orders', {
                        ...existingPending,
                        status: 'paid',
                        payment_status: 'approved',
                        history: hist
                    });
                }
            }

            if (!savedOrder) {
                savedOrder = await db.put('orders', {
                    number: orderNum,
                    customer_name: finalCustomerName,
                    customer_phone: customerPhone,
                    subtotal,
                    discount: totalDiscount,
                    shipping_cost: 0,
                    total: chargedTotal,
                    payment_method: paymentMethod,
                    status: isCrediario ? 'delivered' : 'paid',
                    payment_status: isCrediario ? 'pending' : 'approved',
                    channel: 'pos',
                    delivery_type: 'pickup',
                    history: [{
                        action: isCrediario
                            ? `Venda Balcão no Crediário (${crediarioInstallments}x)`
                            : `Venda no balcão (${accountSummary})`,
                        date: new Date().toISOString(),
                        by: user?.name || 'admin',
                        gateway: paymentMethod.startsWith('infinitepay') ? 'infinitepay' : (isCrediario ? 'crediario' : 'store'),
                        installments: isCrediario ? crediarioInstallments : paymentSummary.installments,
                        charged_total: chargedTotal,
                        infinitepay_handle: accountPix.infinitePayHandle || null
                    }]
                });
            }

            for (const item of cart) {
                if (needItemsInsert) {
                    await db.put('order_items', {
                        order_id: savedOrder.id,
                        product_id: item.product_id,
                        name: item.name,
                        price: item.price,
                        quantity: item.quantity
                    });
                }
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
                        order_id: savedOrder.id,
                        employee_id: user?.id || null
                    });
                }
            }

            if (isCrediario) {
                const financed = Number((chargedTotal - downPayment).toFixed(2));
                const schedule = buildInstallmentSchedule({
                    financedAmount: financed,
                    count: crediarioInstallments,
                    firstDueDate: crediarioFirstDue
                });
                await saveCrediarioAccount({
                    order_id: savedOrder.id,
                    order_number: orderNum,
                    customer_name: finalCustomerName,
                    customer_phone: customerPhone,
                    customer_document: customerDoc,
                    description: itemsSnapshot.map(i => `${i.quantity}x ${i.name}`).join(', '),
                    total_amount: chargedTotal,
                    down_payment: downPayment,
                    financed_amount: financed,
                    created_by: user?.name || 'admin',
                    installments: schedule
                });
                if (downPayment > 0) {
                    await db.put('revenues', {
                        order_id: savedOrder.id,
                        type: 'pos_sale',
                        amount: downPayment,
                        description: `Entrada crediário ${orderNum} (${finalCustomerName})`,
                        source: 'crediario'
                    });
                    await syncOpenCashRegister(downPayment);
                }
            } else {
                const existingRevs = await db.query('revenues', r => r.order_id === savedOrder.id && (r.type === 'sale' || r.type === 'pos_sale'));
                if (existingRevs.length === 0) {
                    await db.put('revenues', {
                        order_id: savedOrder.id,
                        type: 'pos_sale',
                        amount: chargedTotal,
                        description: `Venda balcão ${orderNum} — ${accountSummary}`,
                        source: paymentMethod.startsWith('infinitepay') ? 'pos_infinitepay' : 'pos'
                    });
                    await syncOpenCashRegister(chargedTotal);
                }
            }

            try {
                await db.put('audit_log', {
                    user_id: user?.id || null,
                    action: 'pos_sale',
                    entity_type: 'order',
                    entity_id: String(savedOrder.id),
                    details: `Venda balcão ${orderNum} (${accountSummary}): R$ ${chargedTotal.toFixed(2)}`
                });
            } catch { /* ignore audit */ }

            toast.success(`Venda ${orderNum} finalizada! Total: R$ ${chargedTotal.toFixed(2)}`);
            setCompletedReceipt({ order: savedOrder, items: itemsSnapshot });
            setCart([]);
            setCustomerName('');
            setCustomerPhone('');
            setCustomerDoc('');
            setDiscount(0);
            setCrediarioDownPayment(0);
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
    const isInfinitePayMethod = paymentMethod.startsWith('infinitepay');

    return (
        <div className="animate-fade">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
                <h1 style={{ fontSize: '1.5rem', fontWeight: 800, margin: 0 }}>💰 Venda no Balcão (PDV)</h1>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', background: 'var(--black-card)', border: '1px solid var(--gray-800)', padding: '8px 14px', borderRadius: 12, fontSize: '0.82rem' }}>
                    {ipActive || accountPix.infinitePayHandle ? (
                        <>
                            <span style={{ color: 'var(--green)', fontWeight: 700 }}>● InfinitePay Conectada:</span>
                            <span style={{ color: 'var(--gray-200)' }}>
                                {accountPix.infinitePayHandle ? `@${accountPix.infinitePayHandle}` : accountPix.receiverName}
                            </span>
                        </>
                    ) : (
                        <span style={{ color: 'var(--yellow)' }}>⚠️ Configure sua conta InfinitePay</span>
                    )}
                    <Link to="/admin/pagamentos" style={{ color: '#60a5fa', fontWeight: 600, textDecoration: 'none' }}>
                        Configurar →
                    </Link>
                </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 430px', gap: 20 }} className="cart-layout">
                <div>
                    {/* Leitor de Código de Barras sincronizado com Etiquetadora */}
                    <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                        <div style={{ flex: 1, minWidth: 220 }}>
                            <input
                                ref={barcodeInputRef}
                                type="text"
                                className="form-input"
                                placeholder="║▌ Bipar código de barras da etiqueta ou digitar código + Enter..."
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
                        <Link to="/admin/etiquetadora" className="btn btn-secondary" title="Abrir módulo da etiquetadora">
                            🏷️ Etiquetas
                        </Link>
                    </div>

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
                    <div className="form-row">
                        <div className="form-group">
                            <label className="form-label">Telefone / WhatsApp</label>
                            <input type="tel" className="form-input" value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} />
                        </div>
                        {paymentMethod === 'crediario' && (
                            <div className="form-group">
                                <label className="form-label">CPF Cliente</label>
                                <input type="text" className="form-input" value={customerDoc} onChange={e => setCustomerDoc(e.target.value)} />
                            </div>
                        )}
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

                        {paymentMethod === 'crediario' && (
                            <div style={{ padding: 12, borderRadius: 10, border: '1px solid rgba(234,179,8,0.35)', background: 'rgba(234,179,8,0.08)', marginBottom: 12 }}>
                                <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--yellow)', marginBottom: 8 }}>
                                    📒 Condições do Crediário
                                </div>
                                <div className="form-row">
                                    <div className="form-group" style={{ marginBottom: 8 }}>
                                        <label className="form-label">Entrada (R$)</label>
                                        <input type="number" step="0.01" min="0" className="form-input" value={crediarioDownPayment} onChange={e => setCrediarioDownPayment(parseFloat(e.target.value) || 0)} />
                                    </div>
                                    <div className="form-group" style={{ marginBottom: 8 }}>
                                        <label className="form-label">Parcelas</label>
                                        <input type="number" min="1" max="24" className="form-input" value={crediarioInstallments} onChange={e => setCrediarioInstallments(Math.max(1, parseInt(e.target.value, 10) || 1))} />
                                    </div>
                                </div>
                                <div className="form-group" style={{ marginBottom: 0 }}>
                                    <label className="form-label">1º Vencimento</label>
                                    <input type="date" className="form-input" value={crediarioFirstDue} onChange={e => setCrediarioFirstDue(e.target.value)} />
                                </div>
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
                            <span>Total</span>
                            <span style={{ color: 'var(--green)' }}>R$ {paymentSummary.finalTotal.toFixed(2)}</span>
                        </div>
                        {paymentMethod === 'infinitepay_credit' && paymentSummary.installments > 1 && (
                            <div style={{ textAlign: 'right', fontSize: '0.8rem', color: 'var(--gray-400)' }}>
                                {paymentSummary.installments}x de R$ {paymentSummary.installmentValue.toFixed(2)}
                            </div>
                        )}
                    </div>

                    {/* Bloco de Cobrança InfinitePay no Balcão (com confirmação automática via Webhook) */}
                    {isInfinitePayMethod && cart.length > 0 && (
                        <div style={{ marginTop: 14, padding: 12, borderRadius: 12, border: '1px solid rgba(59,130,246,0.35)', background: 'rgba(37,99,235,0.08)' }}>
                            <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: 6, color: '#93c5fd' }}>
                                ⚡ Cobrança InfinitePay ({formatPaymentMethodLabel(paymentMethod)})
                            </div>
                            <button
                                type="button"
                                className="btn btn-secondary btn-sm btn-full"
                                onClick={handleGenerateCharge}
                                disabled={generatingCharge}
                            >
                                {generatingCharge ? '⏳ Gerando link InfinitePay...' : `📲 Gerar QR & Link InfinitePay — R$ ${paymentSummary.finalTotal.toFixed(2)}`}
                            </button>

                            {activeCharge && (
                                <div style={{ marginTop: 12, textAlign: 'center', background: 'rgba(0,0,0,0.45)', borderRadius: 10, padding: 12 }}>
                                    <div style={{ fontSize: '0.76rem', color: 'var(--yellow)', fontWeight: 700, marginBottom: 8 }}>
                                        ⏳ Aguardando confirmação automática (Pedido {activeCharge.orderNsu})
                                    </div>
                                    {activeCharge.checkoutQr && (
                                        <img src={activeCharge.checkoutQr} alt="QR InfinitePay" style={{ width: 170, height: 170, borderRadius: 8, background: '#fff', padding: 6, marginBottom: 8 }} />
                                    )}
                                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                                        <a href={activeCharge.checkoutUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-sm">
                                            ↗️ Abrir Link InfinitePay
                                        </a>
                                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => { navigator.clipboard.writeText(activeCharge.checkoutUrl); toast.success('Link copiado!'); }}>
                                            Copiar Link
                                        </button>
                                        <button type="button" className="btn btn-success btn-sm" onClick={handleVerifyInfinitePayCharge} disabled={checkingCharge}>
                                            {checkingCharge ? '⏳...' : '🔄 Verificar Agora'}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    <button
                        type="button"
                        className="btn btn-primary btn-full btn-lg"
                        style={{ marginTop: 16 }}
                        onClick={finalizeSale}
                        disabled={cart.length === 0 || savingSale}
                    >
                        {savingSale
                            ? '⏳ Salvando venda...'
                            : (isInfinitePayMethod
                                ? `✅ Confirmar Manual (Maquininha) – R$ ${paymentSummary.finalTotal.toFixed(2)}`
                                : `✅ Finalizar Venda – R$ ${paymentSummary.finalTotal.toFixed(2)}`)}
                    </button>
                </div>
            </div>

            {/* Modal Cupom da Empresa após Finalização */}
            {completedReceipt && (
                <div className="modal-overlay" onClick={() => setCompletedReceipt(null)}>
                    <div className="modal" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3 className="modal-title">🧾 Venda Concluída — {completedReceipt.order.number}</h3>
                            <button className="modal-close" onClick={() => setCompletedReceipt(null)}>✕</button>
                        </div>
                        <div className="modal-body" style={{ textAlign: 'center' }}>
                            <div style={{ fontSize: '3rem', marginBottom: 8 }}>✅</div>
                            <p style={{ fontWeight: 700, fontSize: '1.1rem', marginBottom: 4 }}>
                                R$ {Number(completedReceipt.order.total || 0).toFixed(2)} — {formatPaymentMethodLabel(completedReceipt.order.payment_method)}
                            </p>
                            <p style={{ color: 'var(--gray-400)', fontSize: '0.86rem', marginBottom: 20 }}>
                                Venda sincronizada no financeiro e estoque. Deseja emitir o cupom da empresa?
                            </p>
                            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                                <button
                                    type="button"
                                    className="btn btn-primary"
                                    onClick={() => printCompanyReceipt({ order: completedReceipt.order, items: completedReceipt.items, widthMm: 80 }).catch(e => toast.error(e.message))}
                                >
                                    🖨️ Imprimir Cupom (80mm)
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-secondary"
                                    onClick={() => printCompanyReceipt({ order: completedReceipt.order, items: completedReceipt.items, widthMm: 58 }).catch(e => toast.error(e.message))}
                                >
                                    🖨️ Cupom 58mm
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-secondary"
                                    onClick={() => downloadCompanyReceiptPdf({ order: completedReceipt.order, items: completedReceipt.items }).catch(e => toast.error(e.message))}
                                >
                                    📄 Baixar Cupom PDF
                                </button>
                            </div>
                        </div>
                        <div className="modal-footer">
                            <button type="button" className="btn btn-primary" onClick={() => setCompletedReceipt(null)}>Nova Venda</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal Scanner Câmera */}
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
                                    Aponte a câmera para o código de barras impresso na etiqueta.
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
