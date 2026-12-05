import { useState, useEffect } from 'react';
import db from '../../database/db';
import { useToast } from '../../contexts/ToastContext';
import {
    DEFAULT_INFINITEPAY_CONFIG,
    loadPaymentConfiguration,
    cleanInfinitePayHandle
} from '../../utils/paymentConfig';
import { detectPixType } from '../../utils/pixPayload';

export default function AdminIntegrations() {
    const [integrations, setIntegrations] = useState({
        mercado_pago: { active: false, public_key: '', access_token: '', pix_enabled: true, credit_enabled: true },
        infinity_pay: { ...DEFAULT_INFINITEPAY_CONFIG }
    });
    const [companyInfo, setCompanyInfo] = useState(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const toast = useToast();

    useEffect(() => { loadOptions(); }, []);

    async function loadOptions() {
        try {
            const cfg = await loadPaymentConfiguration();
            setIntegrations({
                mercado_pago: cfg.mercado_pago,
                infinity_pay: cfg.infinity_pay
            });
            setCompanyInfo(cfg.company);
        } catch (error) {
            console.error('Failed to load integrations', error);
        }
        setLoading(false);
    }

    function fillFromCompany() {
        if (!companyInfo) return;
        const suggestedPix = integrations.infinity_pay.pix_key || companyInfo.whatsapp || companyInfo.email || '';
        setIntegrations(prev => ({
            ...prev,
            infinity_pay: {
                ...prev.infinity_pay,
                receiver_name: companyInfo.name || prev.infinity_pay.receiver_name || 'RPM Multimarca',
                receiver_city: companyInfo.city || prev.infinity_pay.receiver_city || 'Macaé',
                pix_key: prev.infinity_pay.pix_key || suggestedPix,
                pix_key_type: prev.infinity_pay.pix_key
                    ? prev.infinity_pay.pix_key_type
                    : detectPixType(suggestedPix)
            }
        }));
        toast.success('Dados da empresa preenchidos!');
    }

    async function saveOptions() {
        setSaving(true);
        try {
            const mp = integrations.mercado_pago;
            const ip = integrations.infinity_pay;
            const cleanHandle = cleanInfinitePayHandle(ip.handle);
            const cleanPixKey = (ip.pix_key || '').trim();
            const pixType = ip.pix_key_type || detectPixType(cleanPixKey);
            const maxInstallments = Math.min(12, Math.max(1, parseInt(ip.max_installments, 10) || 12));

            await Promise.all([
                db.put('integrations', {
                    id: 'mercado_pago',
                    name: 'Mercado Pago',
                    provider: 'mercado_pago',
                    active: !!mp.active,
                    sandbox: true,
                    keys: {
                        public_key: mp.public_key || '',
                        access_token: mp.access_token || ''
                    },
                    settings: {
                        pix_enabled: mp.pix_enabled !== false,
                        credit_enabled: mp.credit_enabled !== false
                    },
                    status: mp.active ? 'connected' : 'disconnected'
                }),
                db.put('integrations', {
                    id: 'infinity_pay',
                    name: 'InfinitePay',
                    provider: 'infinity_pay',
                    active: !!ip.active,
                    sandbox: false,
                    keys: {
                        handle: cleanHandle,
                        api_key: (ip.api_key || '').trim(),
                        client_id: (ip.client_id || '').trim(),
                        client_secret: (ip.client_secret || '').trim(),
                        pix_key: cleanPixKey,
                        pix_key_type: pixType
                    },
                    settings: {
                        handle: cleanHandle,
                        receiver_name: (ip.receiver_name || companyInfo?.name || 'RPM Multimarca').trim(),
                        receiver_city: (ip.receiver_city || companyInfo?.city || 'Macaé').trim(),
                        pix_enabled: ip.pix_enabled !== false,
                        credit_enabled: ip.credit_enabled !== false,
                        debit_enabled: ip.debit_enabled !== false,
                        checkout_link_enabled: ip.checkout_link_enabled !== false,
                        infinitetap_enabled: !!ip.infinitetap_enabled,
                        max_installments: maxInstallments,
                        pix_discount_percent: Math.max(0, Math.min(50, Number(ip.pix_discount_percent) || 0)),
                        credit_fee_mode: ip.credit_fee_mode === 'buyer' ? 'buyer' : 'merchant',
                        credit_fee_percent: Math.max(0, Math.min(30, Number(ip.credit_fee_percent) || 0)),
                        credit_installment_fee_percent: Math.max(0, Math.min(40, Number(ip.credit_installment_fee_percent) || 0)),
                        webhook_url: (ip.webhook_url || '').trim()
                    },
                    status: ip.active ? 'connected' : 'disconnected'
                })
            ]);

            // Sincroniza métodos ativos e parcelamento com site_settings para manter Checkout + Balcão alinhados
            try {
                const currentSettings = await db.getById('site_settings', 'company');
                if (currentSettings) {
                    const methods = ['pix', 'credit_card', 'debit_card', 'cash'];
                    if (ip.active) {
                        if (ip.pix_enabled) methods.unshift('infinitepay_pix');
                        if (ip.credit_enabled) methods.unshift('infinitepay_credit');
                        if (ip.debit_enabled) methods.unshift('infinitepay_debit');
                    }
                    if (mp.active) {
                        if (mp.pix_enabled) methods.push('mercadopago_pix');
                        if (mp.credit_enabled) methods.push('mercadopago_credit');
                    }
                    await db.put('site_settings', {
                        ...currentSettings,
                        id: 'company',
                        payment_methods: Array.from(new Set(methods)),
                        max_installments: maxInstallments,
                        updated_at: new Date().toISOString()
                    });
                }
            } catch {
                // Non-fatal settings sync
            }

            setIntegrations(prev => ({
                ...prev,
                infinity_pay: {
                    ...prev.infinity_pay,
                    handle: cleanHandle,
                    pix_key: cleanPixKey,
                    pix_key_type: pixType,
                    max_installments: maxInstallments
                }
            }));
            toast.success('Integrações salvas e sincronizadas com o Balcão e Checkout!');
        } catch (error) {
            toast.error('Erro ao salvar integrações: ' + (error.message || ''));
            console.error(error);
        } finally {
            setSaving(false);
        }
    }

    const handleChange = (provider, field, value) => {
        setIntegrations(prev => ({
            ...prev,
            [provider]: {
                ...prev[provider],
                [field]: value
            }
        }));
    };

    if (loading) return <div className="page-loader"><div className="loader"></div></div>;

    const ip = integrations.infinity_pay;
    const mp = integrations.mercado_pago;

    return (
        <div className="animate-fade">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
                <div>
                    <h1 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: 4 }}>💳 Integrações de Pagamento</h1>
                    <p style={{ fontSize: '0.85rem', color: 'var(--gray-400)', margin: 0 }}>
                        Configure sua conta recebedora para sincronizar automaticamente os valores pagos na Venda Balcão (PDV) e Checkout Online.
                    </p>
                </div>
                <button className="btn btn-primary" onClick={saveOptions} disabled={saving}>
                    {saving ? '⏳ Salvando...' : '💾 Salvar Alterações'}
                </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 20 }}>
                {/* InfinitePay */}
                <div className="card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--gray-800)', paddingBottom: 16, marginBottom: 16 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <div style={{ width: 42, height: 42, borderRadius: 10, background: '#111827', border: '1px solid rgba(0,240,255,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#00F0FF', fontWeight: 800 }}>IP</div>
                            <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <h3 style={{ fontWeight: 700, margin: 0 }}>InfinitePay</h3>
                                    {ip.active && <span className="badge badge-green">Sincronizada</span>}
                                </div>
                                <p style={{ fontSize: '0.82rem', color: 'var(--gray-400)', margin: 0 }}>
                                    Receba via InfinitePay Pix (QR Code / Link), Crédito em até 12x e Débito na conta configurada.
                                </p>
                            </div>
                        </div>
                        <label className="switch">
                            <input type="checkbox" checked={ip.active} onChange={e => handleChange('infinity_pay', 'active', e.target.checked)} />
                            <span className="slider"></span>
                        </label>
                    </div>

                    {ip.active && (
                        <div style={{ display: 'grid', gap: 18 }} className="animate-fade">
                            {/* Dados da Conta Configurada */}
                            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--gray-800)', borderRadius: 12, padding: 16 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                                    <strong style={{ fontSize: '0.9rem' }}>🏦 Conta Recebedora Sincronizada (InfinitePay / Pix)</strong>
                                    <button type="button" className="btn btn-secondary btn-sm" onClick={fillFromCompany}>
                                        📋 Puxar dados da empresa
                                    </button>
                                </div>

                                <div className="form-row">
                                    <div className="form-group">
                                        <label className="form-label">Handle / InfiniteTag (sem $)</label>
                                        <input
                                            type="text"
                                            className="form-input"
                                            value={ip.handle}
                                            onChange={e => handleChange('infinity_pay', 'handle', e.target.value)}
                                            placeholder="ex: rpmmultimarca"
                                        />
                                        <span style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>Usado no Checkout Link InfinitePay (checkout.infinitepay.io/sua-tag)</span>
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">API Key Checkout InfinitePay (opcional)</label>
                                        <input
                                            type="password"
                                            className="form-input"
                                            value={ip.api_key}
                                            onChange={e => handleChange('infinity_pay', 'api_key', e.target.value)}
                                            placeholder="inchk_... ou sk_live_..."
                                        />
                                        <span style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>Chave gerada na conta Web da InfinitePay → Checkout Integrado</span>
                                    </div>
                                </div>

                                <div className="form-row">
                                    <div className="form-group">
                                        <label className="form-label">Chave PIX da Conta Configurada</label>
                                        <input
                                            type="text"
                                            className="form-input"
                                            value={ip.pix_key}
                                            onChange={e => {
                                                const v = e.target.value;
                                                handleChange('infinity_pay', 'pix_key', v);
                                                handleChange('infinity_pay', 'pix_key_type', detectPixType(v));
                                            }}
                                            placeholder="CNPJ, CPF, E-mail, +55... ou Chave Aleatória"
                                        />
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">Tipo da Chave PIX</label>
                                        <select className="form-select" value={ip.pix_key_type} onChange={e => handleChange('infinity_pay', 'pix_key_type', e.target.value)}>
                                            <option value="CNPJ">CNPJ</option>
                                            <option value="CPF">CPF</option>
                                            <option value="PHONE">Celular / Telefone</option>
                                            <option value="EMAIL">E-mail</option>
                                            <option value="RANDOM">Chave Aleatória (EVP)</option>
                                        </select>
                                    </div>
                                </div>

                                <div className="form-row">
                                    <div className="form-group" style={{ marginBottom: 0 }}>
                                        <label className="form-label">Nome do Beneficiário (exibido no PIX)</label>
                                        <input
                                            type="text"
                                            className="form-input"
                                            value={ip.receiver_name}
                                            onChange={e => handleChange('infinity_pay', 'receiver_name', e.target.value)}
                                            placeholder="RPM Multimarca"
                                        />
                                    </div>
                                    <div className="form-group" style={{ marginBottom: 0 }}>
                                        <label className="form-label">Cidade do Recebedor</label>
                                        <input
                                            type="text"
                                            className="form-input"
                                            value={ip.receiver_city}
                                            onChange={e => handleChange('infinity_pay', 'receiver_city', e.target.value)}
                                            placeholder="Macaé"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Opções habilitadas: Pix, Crédito, Débito e Link */}
                            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--gray-800)', borderRadius: 12, padding: 16 }}>
                                <strong style={{ fontSize: '0.9rem', display: 'block', marginBottom: 12 }}>⚙️ Opções da InfinitePay no Balcão & Checkout</strong>

                                <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', marginBottom: 16 }}>
                                    <label className="form-check">
                                        <input type="checkbox" checked={ip.pix_enabled} onChange={e => handleChange('infinity_pay', 'pix_enabled', e.target.checked)} />
                                        <span>⚡ Habilitar InfinitePay Pix</span>
                                    </label>
                                    <label className="form-check">
                                        <input type="checkbox" checked={ip.credit_enabled} onChange={e => handleChange('infinity_pay', 'credit_enabled', e.target.checked)} />
                                        <span>⚡ Habilitar InfinitePay Crédito</span>
                                    </label>
                                    <label className="form-check">
                                        <input type="checkbox" checked={ip.debit_enabled} onChange={e => handleChange('infinity_pay', 'debit_enabled', e.target.checked)} />
                                        <span>💳 Habilitar InfinitePay Débito</span>
                                    </label>
                                    <label className="form-check">
                                        <input type="checkbox" checked={ip.checkout_link_enabled} onChange={e => handleChange('infinity_pay', 'checkout_link_enabled', e.target.checked)} />
                                        <span>🔗 Gerar Link de Pagamento / QR</span>
                                    </label>
                                </div>

                                <div className="form-row">
                                    <div className="form-group">
                                        <label className="form-label">Desconto no InfinitePay Pix (%)</label>
                                        <input
                                            type="number"
                                            step="0.5"
                                            min="0"
                                            max="50"
                                            className="form-input"
                                            value={ip.pix_discount_percent}
                                            onChange={e => handleChange('infinity_pay', 'pix_discount_percent', e.target.value)}
                                        />
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">Máximo de Parcelas (Crédito)</label>
                                        <select className="form-select" value={ip.max_installments} onChange={e => handleChange('infinity_pay', 'max_installments', parseInt(e.target.value, 10))}>
                                            {[1, 2, 3, 4, 5, 6, 8, 10, 12].map(n => (
                                                <option key={n} value={n}>{n}x no cartão</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">Taxa de Cartão Crédito</label>
                                        <select className="form-select" value={ip.credit_fee_mode} onChange={e => handleChange('infinity_pay', 'credit_fee_mode', e.target.value)}>
                                            <option value="merchant">Sem acréscimo (lojista absorve)</option>
                                            <option value="buyer">Repassar taxa configurada ao cliente</option>
                                        </select>
                                    </div>
                                </div>

                                {ip.credit_fee_mode === 'buyer' && (
                                    <div className="form-row">
                                        <div className="form-group">
                                            <label className="form-label">Taxa Crédito à vista 1x (%)</label>
                                            <input
                                                type="number"
                                                step="0.1"
                                                min="0"
                                                max="30"
                                                className="form-input"
                                                value={ip.credit_fee_percent}
                                                onChange={e => handleChange('infinity_pay', 'credit_fee_percent', e.target.value)}
                                            />
                                        </div>
                                        <div className="form-group">
                                            <label className="form-label">Taxa Crédito Parcelado 2x+ (%)</label>
                                            <input
                                                type="number"
                                                step="0.1"
                                                min="0"
                                                max="40"
                                                className="form-input"
                                                value={ip.credit_installment_fee_percent}
                                                onChange={e => handleChange('infinity_pay', 'credit_installment_fee_percent', e.target.value)}
                                            />
                                        </div>
                                    </div>
                                )}

                                <div className="form-group" style={{ marginBottom: 0 }}>
                                    <label className="form-label">Webhook URL InfinitePay (opcional)</label>
                                    <input
                                        type="url"
                                        className="form-input"
                                        value={ip.webhook_url}
                                        onChange={e => handleChange('infinity_pay', 'webhook_url', e.target.value)}
                                        placeholder="https://..."
                                    />
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Mercado Pago */}
                <div className="card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--gray-800)', paddingBottom: 16, marginBottom: 16 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <div style={{ width: 42, height: 42, borderRadius: 10, background: '#009EE3', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 'bold' }}>MP</div>
                            <div>
                                <h3 style={{ fontWeight: 700, margin: 0 }}>Mercado Pago</h3>
                                <p style={{ fontSize: '0.82rem', color: 'var(--gray-400)', margin: 0 }}>Receba pagamentos via Pix, Boleto e Cartão de Crédito.</p>
                            </div>
                        </div>
                        <label className="switch">
                            <input type="checkbox" checked={mp.active} onChange={e => handleChange('mercado_pago', 'active', e.target.checked)} />
                            <span className="slider"></span>
                        </label>
                    </div>
                    {mp.active && (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 12 }} className="animate-fade">
                            <div>
                                <label className="form-label">Public Key</label>
                                <input type="text" className="form-input" value={mp.public_key} onChange={e => handleChange('mercado_pago', 'public_key', e.target.value)} placeholder="APP_USR-..." />
                            </div>
                            <div>
                                <label className="form-label">Access Token</label>
                                <input type="password" className="form-input" value={mp.access_token} onChange={e => handleChange('mercado_pago', 'access_token', e.target.value)} placeholder="APP_USR-..." />
                            </div>
                            <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', marginTop: 4 }}>
                                <label className="form-check">
                                    <input type="checkbox" checked={mp.pix_enabled !== false} onChange={e => handleChange('mercado_pago', 'pix_enabled', e.target.checked)} />
                                    <span>Habilitar Mercado Pago Pix</span>
                                </label>
                                <label className="form-check">
                                    <input type="checkbox" checked={mp.credit_enabled !== false} onChange={e => handleChange('mercado_pago', 'credit_enabled', e.target.checked)} />
                                    <span>Habilitar Mercado Pago Crédito</span>
                                </label>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            <style>{`
            .switch { position: relative; display: inline-block; width: 44px; height: 24px; }
            .switch input { opacity: 0; width: 0; height: 0; }
            .slider { position: absolute; cursor: pointer; top: 0; left: 0; right: 0; bottom: 0; background-color: var(--gray-700); transition: .3s; border-radius: 24px; }
            .slider:before { position: absolute; content: ""; height: 18px; width: 18px; left: 3px; bottom: 3px; background-color: white; transition: .3s; border-radius: 50%; }
            input:checked + .slider { background-color: var(--red); }
            input:checked + .slider:before { transform: translateX(20px); }
            `}</style>
        </div>
    );
}
