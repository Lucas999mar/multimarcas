import { useState, useEffect } from 'react';
import db from '../../database/db';
import { useToast } from '../../contexts/ToastContext';
import {
    DEFAULT_INFINITEPAY_CONFIG,
    loadPaymentConfiguration,
    cleanInfinitePayHandle,
    getDefaultWebhookUrl,
    testInfinitePayConnection
} from '../../utils/paymentConfig';
import { detectPixType } from '../../utils/pixPayload';

export default function AdminIntegrations() {
    const [ip, setIp] = useState({ ...DEFAULT_INFINITEPAY_CONFIG });
    const [companyInfo, setCompanyInfo] = useState(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState(null);
    const toast = useToast();

    useEffect(() => { loadOptions(); }, []);

    async function loadOptions() {
        try {
            const cfg = await loadPaymentConfiguration();
            const defaultWebhook = getDefaultWebhookUrl();
            setIp({
                ...cfg.infinity_pay,
                webhook_url: cfg.infinity_pay.webhook_url || defaultWebhook
            });
            setCompanyInfo(cfg.company);
        } catch (error) {
            console.error('Failed to load integrations', error);
        }
        setLoading(false);
    }

    function fillFromCompany() {
        if (!companyInfo) return;
        const suggestedPix = ip.pix_key || companyInfo.whatsapp || companyInfo.email || '';
        setIp(prev => ({
            ...prev,
            receiver_name: companyInfo.name || prev.receiver_name || 'RPM Multimarca',
            receiver_city: companyInfo.city || prev.receiver_city || 'Macaé',
            pix_key: prev.pix_key || suggestedPix,
            pix_key_type: prev.pix_key ? prev.pix_key_type : detectPixType(suggestedPix)
        }));
        toast.success('Dados da empresa preenchidos!');
    }

    async function saveOptions() {
        setSaving(true);
        try {
            const cleanHandle = cleanInfinitePayHandle(ip.handle);
            const cleanPixKey = (ip.pix_key || '').trim();
            const pixType = ip.pix_key_type || detectPixType(cleanPixKey);
            const maxInstallments = Math.min(12, Math.max(1, parseInt(ip.max_installments, 10) || 12));
            const cleanWebhook = (ip.webhook_url || '').trim() || getDefaultWebhookUrl();

            await db.put('integrations', {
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
                    webhook_url: cleanWebhook
                },
                status: ip.active ? 'connected' : 'disconnected'
            });

            // Desativa qualquer gateway antigo para manter apenas InfinitePay ativo
            try {
                const allRows = await db.getAll('integrations');
                for (const row of allRows) {
                    if (row.id !== 'infinity_pay' && row.id !== 'infinitepay' && row.active) {
                        await db.put('integrations', { ...row, active: false, status: 'disconnected' });
                    }
                }
            } catch {
                // ignore
            }

            try {
                const currentSettings = await db.getById('site_settings', 'company');
                if (currentSettings) {
                    const methods = [];
                    if (ip.pix_enabled !== false) methods.push('infinitepay_pix');
                    if (ip.credit_enabled !== false) methods.push('infinitepay_credit');
                    if (ip.debit_enabled !== false) methods.push('infinitepay_debit');
                    methods.push('crediario', 'cash');
                    await db.put('site_settings', {
                        ...currentSettings,
                        id: 'company',
                        payment_methods: methods,
                        max_installments: maxInstallments,
                        updated_at: new Date().toISOString()
                    });
                }
            } catch {
                // Non-fatal
            }

            setIp(prev => ({
                ...prev,
                handle: cleanHandle,
                pix_key: cleanPixKey,
                pix_key_type: pixType,
                max_installments: maxInstallments,
                webhook_url: cleanWebhook
            }));
            toast.success('Configurações da InfinitePay salvas e sincronizadas com Balcão e Site!');
        } catch (error) {
            toast.error('Erro ao salvar configurações: ' + (error.message || ''));
            console.error(error);
        } finally {
            setSaving(false);
        }
    }

    async function handleTestApi() {
        setTesting(true);
        setTestResult(null);
        try {
            const res = await testInfinitePayConnection({
                apiKey: (ip.api_key || '').trim(),
                handle: cleanInfinitePayHandle(ip.handle),
                webhookUrl: (ip.webhook_url || '').trim() || getDefaultWebhookUrl()
            });
            setTestResult({ ok: true, data: res });
            toast.success('Conexão com API da InfinitePay verificada com sucesso!');
        } catch (err) {
            setTestResult({ ok: false, error: err.message });
            toast.error(err.message || 'Falha ao testar API da InfinitePay');
        } finally {
            setTesting(false);
        }
    }

    const handleChange = (field, value) => {
        setIp(prev => ({ ...prev, [field]: value }));
    };

    if (loading) return <div className="page-loader"><div className="loader"></div></div>;

    const webhookDisplay = (ip.webhook_url || '').trim() || getDefaultWebhookUrl();

    return (
        <div className="animate-fade">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
                <div>
                    <h1 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: 4 }}>💳 Pagamentos — InfinitePay</h1>
                    <p style={{ fontSize: '0.85rem', color: 'var(--gray-400)', margin: 0 }}>
                        Gateway oficial único da loja sincronizado com o Checkout do Site, Venda no Balcão (PDV) e confirmação automática via Webhook.
                    </p>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-secondary" onClick={handleTestApi} disabled={testing}>
                        {testing ? '⏳ Testando...' : '🔌 Testar Conexão API'}
                    </button>
                    <button type="button" className="btn btn-primary" onClick={saveOptions} disabled={saving}>
                        {saving ? '⏳ Salvando...' : '💾 Salvar Alterações'}
                    </button>
                </div>
            </div>

            {testResult && (
                <div
                    className="card"
                    style={{
                        marginBottom: 20,
                        borderColor: testResult.ok ? 'rgba(34,197,94,0.45)' : 'rgba(239,68,68,0.45)',
                        background: testResult.ok ? 'rgba(34,197,94,0.08)' : 'rgba(239,68,68,0.08)'
                    }}
                >
                    {testResult.ok ? (
                        <div style={{ fontSize: '0.88rem' }}>
                            <strong style={{ color: 'var(--green)' }}>✅ API InfinitePay Conectada e Autenticada</strong>
                            <div style={{ color: 'var(--gray-300)', marginTop: 4 }}>
                                Modo: <strong>{testResult.data.mode === 'api_key' ? 'API Privada (X-Api-Key inchk_)' : 'Checkout Público (Handle)'}</strong>
                                {testResult.data.handle ? ` • Handle: @${testResult.data.handle}` : ''}
                                {` • Webhook: ${testResult.data.webhookUrl}`}
                            </div>
                        </div>
                    ) : (
                        <div style={{ fontSize: '0.88rem', color: 'var(--red)' }}>
                            <strong>❌ Falha na conexão:</strong> {testResult.error}
                        </div>
                    )}
                </div>
            )}

            <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--gray-800)', paddingBottom: 16, marginBottom: 18 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div style={{ width: 44, height: 44, borderRadius: 10, background: '#111827', border: '1px solid rgba(0,240,255,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#00F0FF', fontWeight: 800 }}>
                            IP
                        </div>
                        <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <h3 style={{ fontWeight: 700, margin: 0 }}>InfinitePay (Gateway Único Oficial)</h3>
                                <span className={`badge ${ip.active ? 'badge-green' : 'badge-gray'}`}>
                                    {ip.active ? 'Ativa e Sincronizada' : 'Desativada'}
                                </span>
                            </div>
                            <p style={{ fontSize: '0.82rem', color: 'var(--gray-400)', margin: 0 }}>
                                Confirmação automática de compras via API + Webhook em tempo real.
                            </p>
                        </div>
                    </div>
                    <label className="switch">
                        <input type="checkbox" checked={ip.active} onChange={e => handleChange('active', e.target.checked)} />
                        <span className="slider"></span>
                    </label>
                </div>

                <div style={{ display: 'grid', gap: 18 }}>
                    {/* Credenciais & Conta */}
                    <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--gray-800)', borderRadius: 12, padding: 16 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
                            <strong style={{ fontSize: '0.92rem' }}>🏦 Credenciais & Conta Recebedora InfinitePay</strong>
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
                                    onChange={e => handleChange('handle', e.target.value)}
                                    placeholder="ex: rpmmultimarca"
                                />
                                <span style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>Sua InfiniteTag cadastrada no app InfinitePay</span>
                            </div>
                            <div className="form-group">
                                <label className="form-label">API Key Checkout Integrado (inchk_...)</label>
                                <input
                                    type="password"
                                    className="form-input"
                                    value={ip.api_key}
                                    onChange={e => handleChange('api_key', e.target.value)}
                                    placeholder="inchk_..."
                                />
                                <span style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>Chave secreta enviada apenas no servidor (/api/infinitepay-*)</span>
                            </div>
                        </div>

                        <div className="form-row">
                            <div className="form-group">
                                <label className="form-label">Chave PIX da Conta</label>
                                <input
                                    type="text"
                                    className="form-input"
                                    value={ip.pix_key}
                                    onChange={e => {
                                        const v = e.target.value;
                                        handleChange('pix_key', v);
                                        handleChange('pix_key_type', detectPixType(v));
                                    }}
                                    placeholder="CNPJ, CPF, E-mail, +55... ou Chave Aleatória"
                                />
                            </div>
                            <div className="form-group">
                                <label className="form-label">Tipo da Chave PIX</label>
                                <select className="form-select" value={ip.pix_key_type} onChange={e => handleChange('pix_key_type', e.target.value)}>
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
                                <label className="form-label">Beneficiário</label>
                                <input
                                    type="text"
                                    className="form-input"
                                    value={ip.receiver_name}
                                    onChange={e => handleChange('receiver_name', e.target.value)}
                                    placeholder="RPM Multimarca"
                                />
                            </div>
                            <div className="form-group" style={{ marginBottom: 0 }}>
                                <label className="form-label">Cidade</label>
                                <input
                                    type="text"
                                    className="form-input"
                                    value={ip.receiver_city}
                                    onChange={e => handleChange('receiver_city', e.target.value)}
                                    placeholder="Macaé"
                                />
                            </div>
                        </div>
                    </div>

                    {/* Opções de Pagamento e Parcelamento */}
                    <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--gray-800)', borderRadius: 12, padding: 16 }}>
                        <strong style={{ fontSize: '0.92rem', display: 'block', marginBottom: 12 }}>⚙️ Modalidades InfinitePay Liberadas no Site & Balcão</strong>

                        <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', marginBottom: 16 }}>
                            <label className="form-check">
                                <input type="checkbox" checked={ip.pix_enabled} onChange={e => handleChange('pix_enabled', e.target.checked)} />
                                <span>⚡ InfinitePay — Pix</span>
                            </label>
                            <label className="form-check">
                                <input type="checkbox" checked={ip.credit_enabled} onChange={e => handleChange('credit_enabled', e.target.checked)} />
                                <span>⚡ InfinitePay — Crédito</span>
                            </label>
                            <label className="form-check">
                                <input type="checkbox" checked={ip.debit_enabled} onChange={e => handleChange('debit_enabled', e.target.checked)} />
                                <span>⚡ InfinitePay — Débito</span>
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
                                    onChange={e => handleChange('pix_discount_percent', e.target.value)}
                                />
                            </div>
                            <div className="form-group">
                                <label className="form-label">Máximo de Parcelas (Crédito)</label>
                                <select className="form-select" value={ip.max_installments} onChange={e => handleChange('max_installments', parseInt(e.target.value, 10))}>
                                    {[1, 2, 3, 4, 5, 6, 8, 10, 12].map(n => (
                                        <option key={n} value={n}>{n}x no cartão</option>
                                    ))}
                                </select>
                            </div>
                            <div className="form-group">
                                <label className="form-label">Repasse de Taxas (Crédito)</label>
                                <select className="form-select" value={ip.credit_fee_mode} onChange={e => handleChange('credit_fee_mode', e.target.value)}>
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
                                        onChange={e => handleChange('credit_fee_percent', e.target.value)}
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
                                        onChange={e => handleChange('credit_installment_fee_percent', e.target.value)}
                                    />
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Webhook Automático */}
                    <div style={{ background: 'rgba(37,99,235,0.06)', border: '1px solid rgba(59,130,246,0.3)', borderRadius: 12, padding: 16 }}>
                        <strong style={{ fontSize: '0.9rem', display: 'block', marginBottom: 6 }}>🔔 Webhook de Confirmação Automática</strong>
                        <p style={{ fontSize: '0.8rem', color: 'var(--gray-400)', marginBottom: 10 }}>
                            Esta URL já é enviada automaticamente em todos os links criados pela loja para baixar o pedido e registrar o recebimento instantaneamente assim que o cliente pagar.
                        </p>
                        <div style={{ display: 'flex', gap: 8 }}>
                            <input
                                type="url"
                                className="form-input"
                                value={webhookDisplay}
                                onChange={e => handleChange('webhook_url', e.target.value)}
                            />
                            <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => {
                                    navigator.clipboard.writeText(webhookDisplay);
                                    toast.success('URL do Webhook copiada!');
                                }}
                            >
                                📋 Copiar
                            </button>
                        </div>
                    </div>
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
