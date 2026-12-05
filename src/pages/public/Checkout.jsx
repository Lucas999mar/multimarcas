import { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import db from '../../database/db';
import { useCart } from '../../contexts/CartContext';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { fetchCompanySettings } from '../../utils/companySettings';
import {
    loadPaymentConfiguration,
    buildConfiguredPaymentOptions,
    calculateConfiguredPaymentAmounts
} from '../../utils/paymentConfig';

export default function Checkout() {
    const { items, subtotal, discount, coupon, total, clearCart } = useCart();
    const { user, isLoggedIn } = useAuth();
    const toast = useToast();
    const navigate = useNavigate();
    const [loading, setLoading] = useState(false);
    const [settings, setSettings] = useState({});
    const [paymentConfig, setPaymentConfig] = useState(null);
    const [installments, setInstallments] = useState(1);
    const [step, setStep] = useState(1);
    const [form, setForm] = useState({
        name: user?.name || '', email: user?.email || '', phone: user?.phone || '',
        document: '', address: '', neighborhood: '', city: 'Macaé', state: 'RJ', zip: '',
        delivery_type: 'pickup', delivery_region: '', payment_method: 'pix',
        terms: false, notes: ''
    });

    useEffect(() => {
        if (items.length === 0) navigate('/carrinho');
        Promise.all([fetchCompanySettings(), loadPaymentConfiguration()]).then(([s, pCfg]) => {
            const sett = { ...(s || {}) };
            // Provide sensible fallback regions if not configured in the admin dashboard yet
            if (!sett.delivery_regions || sett.delivery_regions.length === 0) {
                sett.delivery_regions = [
                    { name: 'Macaé', price: 10, days: 1 },
                    { name: 'Rio das Ostras', price: 20, days: 1 },
                    { name: 'Carapebus', price: 25, days: 2 },
                    { name: 'Conceição de Macabu', price: 30, days: 2 },
                    { name: 'Casimiro de Abreu', price: 35, days: 2 }
                ];
            }
            setSettings(sett);
            setPaymentConfig(pCfg);
            if (pCfg?.infinity_pay?.active) {
                setForm(f => ({
                    ...f,
                    payment_method: pCfg.infinity_pay.pix_enabled
                        ? 'infinitepay_pix'
                        : (pCfg.infinity_pay.credit_enabled ? 'infinitepay_credit' : f.payment_method)
                }));
            }
        });
        if (user) setForm(f => ({ ...f, name: user.name || '', email: user.email || '', phone: user.phone || '' }));
    }, []);

    function updateForm(k, v) { setForm(f => ({ ...f, [k]: v })); }

    async function handleCepBlur() {
        const rawCep = form.zip.replace(/\D/g, '');
        if (rawCep.length === 8) {
            try {
                const res = await fetch(`https://viacep.com.br/ws/${rawCep}/json/`);
                const data = await res.json();
                if (!data.erro) {
                    const fetchedCity = data.localidade;
                    let autoRegion = form.delivery_region;

                    // Search if fetchedCity exists in our delivery regions
                    if (settings.delivery_regions) {
                        const matched = settings.delivery_regions.find(r => r.name.toLowerCase() === fetchedCity.toLowerCase());
                        if (matched) autoRegion = matched.name;
                    }

                    setForm(f => ({
                        ...f,
                        address: data.logradouro || f.address,
                        neighborhood: data.bairro || f.neighborhood,
                        city: fetchedCity || f.city,
                        state: data.uf || f.state,
                        delivery_region: autoRegion
                    }));
                    toast.success('Endereço e Cidade auto-preenchidos!');
                }
            } catch (err) {
                console.error('Erro na consulta do CEP:', err);
            }
        }
    }

    const deliveryFee = form.delivery_type === 'pickup' ? 0 :
        (settings.delivery_regions?.find(r => r.name === form.delivery_region)?.price || 0);
    const baseGrandTotal = total + deliveryFee;

    const paymentOptions = useMemo(
        () => buildConfiguredPaymentOptions(paymentConfig, { includeCash: false }),
        [paymentConfig]
    );

    const paymentSummary = useMemo(
        () => calculateConfiguredPaymentAmounts({
            baseTotal: baseGrandTotal,
            paymentMethod: form.payment_method,
            installments,
            paymentConfig
        }),
        [baseGrandTotal, form.payment_method, installments, paymentConfig]
    );
    const grandTotal = paymentSummary.finalTotal;

    async function handleSubmit(e) {
        e.preventDefault();
        if (!form.name || !form.email || !form.phone) { toast.error('Preencha seus dados'); return; }
        if (form.delivery_type === 'delivery' && (!form.address || !form.neighborhood)) { toast.error('Preencha o endereço de entrega'); return; }
        if (!form.terms) { toast.error('Aceite os termos de compra'); return; }

        setLoading(true);
        try {
            const normalizedEmail = form.email.trim().toLowerCase();

            // Create/update customer inside users table
            let customerId = user?.id || null;
            if (!customerId) {
                const existing = await db.query('users', u => (u.email || '').trim().toLowerCase() === normalizedEmail);
                if (existing.length > 0) {
                    customerId = existing[0].id;
                } else {
                    const newCust = await db.put('users', {
                        name: form.name.trim(),
                        email: normalizedEmail,
                        phone: form.phone,
                        whatsapp: form.phone,
                        document: form.document || null,
                        role_id: null,
                        type: 'customer',
                        privacy_consent: true,
                        active: true
                    });
                    customerId = newCust.id;
                }
            }

            // Create order
            const orderNum = `RPM${Date.now().toString(36).toUpperCase()}`;
            const order = await db.put('orders', {
                number: orderNum,
                customer_id: customerId,
                customer_name: form.name.trim(),
                customer_email: normalizedEmail,
                customer_phone: form.phone,
                subtotal,
                discount: Number(((Number(discount) || 0) + paymentSummary.discountAmount).toFixed(2)),
                shipping_cost: deliveryFee,
                coupon_code: coupon?.code || null,
                delivery_type: form.delivery_type,
                shipping_address: form.delivery_type === 'delivery' ? {
                    street: form.address,
                    neighborhood: form.neighborhood,
                    city: form.city,
                    state: form.state,
                    zip: form.zip,
                    region: form.delivery_region || null,
                    notes: form.notes || null
                } : null,
                total: grandTotal,
                payment_method: form.payment_method,
                status: 'pending_payment',
                payment_status: 'pending',
                channel: 'site',
                history: [{
                    action: 'Pedido criado',
                    date: new Date().toISOString(),
                    by: 'sistema',
                    installments: paymentSummary.installments,
                    gateway: form.payment_method.startsWith('infinitepay') ? 'infinitepay' : 'store'
                }]
            });

            // Save order items & deduct stock cleanly
            for (const item of items) {
                await db.put('order_items', {
                    order_id: order.id,
                    product_id: item.product_id,
                    name: item.name,
                    variation: item.variation || null,
                    price: item.price,
                    quantity: item.quantity
                });

                const prod = await db.getById('products', item.product_id);
                if (prod) {
                    const stockAfter = Math.max(0, (prod.stock || 0) - item.quantity);
                    await db.put('products', { ...prod, stock: stockAfter });
                    try {
                        await db.put('inventory_movements', {
                            product_id: item.product_id,
                            product_name: prod.name,
                            type: 'ecommerce_sale',
                            quantity: item.quantity,
                            stock_before: prod.stock || 0,
                            stock_after: stockAfter,
                            reason: `Reserva para pedido ${orderNum}`,
                            order_id: order.id,
                            employee_id: null
                        });
                    } catch (invErr) {
                        console.warn('Falha ao registrar movimentação de estoque:', invErr);
                    }
                }
            }

            // Update coupon usage
            if (coupon) {
                const c = await db.getById('coupons', coupon.id);
                if (c) await db.put('coupons', { ...c, used: (c.used || 0) + 1 });
            }

            clearCart();
            toast.success('Pedido realizado com sucesso!');
            navigate(`/pedido-confirmado/${order.id}`);
        } catch (err) {
            toast.error('Erro ao processar pedido: ' + err.message);
        }
        setLoading(false);
    }

    return (
        <div className="container" style={{ padding: '30px 20px 60px', maxWidth: 900 }}>
            <h1 className="section-title">Finalizar Compra</h1>

            <form onSubmit={handleSubmit}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 380px', gap: 30 }} className="cart-layout">
                    <div>
                        {/* Step 1: Customer Data */}
                        <div className="card" style={{ marginBottom: 16 }}>
                            <h3 style={{ fontWeight: 700, marginBottom: 20 }}>👤 Dados do Cliente</h3>
                            <div className="form-group">
                                <label className="form-label">Nome *</label>
                                <input type="text" className="form-input" value={form.name} onChange={e => updateForm('name', e.target.value)} required />
                            </div>
                            <div className="form-row">
                                <div className="form-group">
                                    <label className="form-label">E-mail *</label>
                                    <input type="email" className="form-input" value={form.email} onChange={e => updateForm('email', e.target.value)} required />
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Telefone *</label>
                                    <input type="tel" className="form-input" value={form.phone} onChange={e => updateForm('phone', e.target.value)} required />
                                </div>
                            </div>
                            <div className="form-group">
                                <label className="form-label">CPF (opcional)</label>
                                <input type="text" className="form-input" value={form.document} onChange={e => updateForm('document', e.target.value)} />
                            </div>
                        </div>

                        {/* Step 2: Delivery */}
                        <div className="card" style={{ marginBottom: 16 }}>
                            <h3 style={{ fontWeight: 700, marginBottom: 20 }}>🚚 Entrega</h3>
                            <div className="form-group">
                                <label className="form-label">Tipo de entrega</label>
                                <select className="form-select" value={form.delivery_type} onChange={e => updateForm('delivery_type', e.target.value)}>
                                    <option value="pickup">🏪 Retirada na Loja (Grátis)</option>
                                    <option value="delivery">🚚 Entrega a domicílio</option>
                                </select>
                            </div>
                            {form.delivery_type === 'pickup' && (
                                <div style={{ padding: 16, background: 'rgba(34,197,94,0.08)', borderRadius: 'var(--radius-md)', border: '1px solid rgba(34,197,94,0.2)' }}>
                                    <p style={{ fontWeight: 600, marginBottom: 4 }}>📍 Retirada Grátis</p>
                                    <p style={{ fontSize: '0.88rem', color: 'var(--gray-400)' }}>{settings.pickup_address}</p>
                                    <p style={{ fontSize: '0.82rem', color: 'var(--gray-500)', marginTop: 4 }}>{settings.pickup_hours}</p>
                                </div>
                            )}
                            {form.delivery_type === 'delivery' && (
                                <>
                                    <div className="form-row">
                                        <div className="form-group">
                                            <label className="form-label">CEP (Auto-completa tudo)</label>
                                            <input type="text" className="form-input" placeholder="00000-000" value={form.zip} onChange={e => updateForm('zip', e.target.value)} onBlur={handleCepBlur} />
                                        </div>
                                        <div className="form-group">
                                            <label className="form-label">Bairro *</label>
                                            <input type="text" className="form-input" value={form.neighborhood} onChange={e => updateForm('neighborhood', e.target.value)} />
                                        </div>
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">Endereço Completo (Rua e Nº) *</label>
                                        <input type="text" className="form-input" placeholder="Rua das Flores, 123" value={form.address} onChange={e => updateForm('address', e.target.value)} />
                                    </div>
                                    <div className="form-row">
                                        <div className="form-group">
                                            <label className="form-label">Cidade *</label>
                                            <input type="text" className="form-input" value={form.city} onChange={e => updateForm('city', e.target.value)} />
                                        </div>
                                        <div className="form-group">
                                            <label className="form-label">Estado *</label>
                                            <input type="text" className="form-input" value={form.state} onChange={e => updateForm('state', e.target.value)} />
                                        </div>
                                    </div>
                                    <div className="form-group" style={{ marginTop: 16 }}>
                                        <label className="form-label">Cidade de Entrega (Afeta o Frete)</label>
                                        <select className="form-select" value={form.delivery_region} onChange={e => updateForm('delivery_region', e.target.value)}>
                                            <option value="">Selecione a cidade atendida...</option>
                                            {settings.delivery_regions?.map(r => (
                                                <option key={r.name} value={r.name}>{r.name} – {r.price === 0 ? 'Grátis' : `R$ ${r.price.toFixed(2)}`} ({r.days} dia{r.days !== 1 ? 's' : ''})</option>
                                            ))}
                                        </select>
                                        <span style={{ fontSize: '0.82rem', color: 'var(--gray-400)', display: 'block', marginTop: 4 }}>Se a sua cidade não estiver na lista, entre em contato.</span>
                                    </div>
                                </>
                            )}
                        </div>

                        {/* Step 3: Payment */}
                        <div className="card" style={{ marginBottom: 16 }}>
                            <h3 style={{ fontWeight: 700, marginBottom: 20 }}>💳 Pagamento</h3>
                            <div className="form-group">
                                <label className="form-label">Forma de Pagamento</label>
                                <select
                                    className="form-select"
                                    value={form.payment_method}
                                    onChange={e => {
                                        updateForm('payment_method', e.target.value);
                                        if (e.target.value !== 'infinitepay_credit') setInstallments(1);
                                    }}
                                >
                                    {paymentOptions.map(opt => (
                                        <option key={opt.id} value={opt.id}>{opt.label}</option>
                                    ))}
                                </select>
                            </div>
                            {form.payment_method === 'infinitepay_credit' && (
                                <div className="form-group">
                                    <label className="form-label">Parcelamento InfinitePay Crédito</label>
                                    <select className="form-select" value={installments} onChange={e => setInstallments(parseInt(e.target.value, 10) || 1)}>
                                        {Array.from({ length: paymentConfig?.infinity_pay?.max_installments || 12 }, (_, i) => i + 1).map(n => {
                                            const calc = calculateConfiguredPaymentAmounts({
                                                baseTotal: baseGrandTotal,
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
                            {(form.payment_method === 'pix' || form.payment_method === 'infinitepay_pix') && (
                                <div style={{ padding: 16, background: 'rgba(34,197,94,0.08)', borderRadius: 'var(--radius-md)', border: '1px solid rgba(34,197,94,0.2)' }}>
                                    <p style={{ fontSize: '0.88rem', color: 'var(--gray-300)', margin: 0 }}>
                                        O QR Code Pix e link de pagamento sincronizados com a conta da loja serão gerados após a confirmação do pedido.
                                    </p>
                                </div>
                            )}
                            {form.payment_method === 'infinitepay_credit' && (
                                <div style={{ padding: 16, background: 'rgba(37,99,235,0.08)', borderRadius: 'var(--radius-md)', border: '1px solid rgba(59,130,246,0.25)' }}>
                                    <p style={{ fontSize: '0.88rem', color: 'var(--gray-300)', margin: 0 }}>
                                        Após confirmar, você receberá o link seguro InfinitePay para pagar no cartão de crédito em até {paymentConfig?.infinity_pay?.max_installments || 12}x.
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* Terms */}
                        <div className="card">
                            <label className="form-check">
                                <input type="checkbox" checked={form.terms} onChange={e => updateForm('terms', e.target.checked)} />
                                <span style={{ fontSize: '0.88rem', color: 'var(--gray-400)' }}>
                                    Li e concordo com os <Link to="/pagina/termos-compra" style={{ color: 'var(--red)' }}>Termos de Compra</Link> e a <Link to="/pagina/privacidade" style={{ color: 'var(--red)' }}>Política de Privacidade</Link>
                                </span>
                            </label>
                        </div>
                    </div>

                    {/* Order Summary */}
                    <div>
                        <div className="card" style={{ position: 'sticky', top: 'calc(var(--header-height) + 56px)' }}>
                            <h3 style={{ fontWeight: 700, marginBottom: 16 }}>Resumo do Pedido</h3>
                            {items.map(item => (
                                <div key={item.key} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--gray-800)', fontSize: '0.88rem' }}>
                                    <span style={{ color: 'var(--gray-300)' }}>{item.quantity}x {item.name}</span>
                                    <span>R$ {(item.price * item.quantity).toFixed(2)}</span>
                                </div>
                            ))}
                            <div style={{ marginTop: 16 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.9rem' }}><span style={{ color: 'var(--gray-400)' }}>Subtotal</span><span>R$ {subtotal.toFixed(2)}</span></div>
                                {discount > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.9rem' }}><span style={{ color: 'var(--green)' }}>Desconto Cupom</span><span style={{ color: 'var(--green)' }}>-R$ {discount.toFixed(2)}</span></div>}
                                {paymentSummary.discountAmount > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.9rem' }}><span style={{ color: 'var(--green)' }}>Desconto Pix ({paymentSummary.discountPercent}%)</span><span style={{ color: 'var(--green)' }}>-R$ {paymentSummary.discountAmount.toFixed(2)}</span></div>}
                                {paymentSummary.feeAmount > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.9rem' }}><span style={{ color: 'var(--yellow)' }}>Taxa Crédito ({paymentSummary.feePercent}%)</span><span style={{ color: 'var(--yellow)' }}>+R$ {paymentSummary.feeAmount.toFixed(2)}</span></div>}
                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.9rem' }}><span style={{ color: 'var(--gray-400)' }}>Frete</span><span>{deliveryFee === 0 ? <span style={{ color: 'var(--green)' }}>Grátis</span> : `R$ ${deliveryFee.toFixed(2)}`}</span></div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 12, borderTop: '1px solid var(--gray-800)', fontWeight: 800, fontSize: '1.15rem' }}><span>Total</span><span style={{ color: 'var(--green)' }}>R$ {grandTotal.toFixed(2)}</span></div>
                                {form.payment_method === 'infinitepay_credit' && paymentSummary.installments > 1 && (
                                    <div style={{ textAlign: 'right', fontSize: '0.82rem', color: 'var(--gray-400)', marginTop: 4 }}>
                                        {paymentSummary.installments}x de R$ {paymentSummary.installmentValue.toFixed(2)}
                                    </div>
                                )}
                            </div>
                            <button type="submit" className="btn btn-primary btn-full btn-lg" style={{ marginTop: 20 }} disabled={loading}>
                                {loading ? 'Processando...' : `Confirmar Pedido – R$ ${grandTotal.toFixed(2)}`}
                            </button>
                        </div>
                    </div>
                </div>
            </form>
        </div>
    );
}
