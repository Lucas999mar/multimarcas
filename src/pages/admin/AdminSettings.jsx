import { useState, useEffect } from 'react';
import db from '../../database/db';
import { useToast } from '../../contexts/ToastContext';
import { notifySettingsUpdated } from '../../utils/companySettings';

const SITE_SETTINGS_FIELDS = [
    'name', 'tagline', 'phone', 'whatsapp', 'whatsapp_display', 'email',
    'instagram', 'instagram_url', 'address', 'neighborhood', 'city', 'state', 'zip',
    'hours', 'hours_detail', 'map_lat', 'map_lng', 'allow_guest_checkout',
    'delivery_enabled', 'delivery_regions', 'pickup_address', 'pickup_hours',
    'warranty_policy', 'return_policy', 'privacy_policy', 'service_terms',
    'purchase_terms', 'payment_methods', 'max_installments', 'session_timeout'
];

export default function AdminSettings() {
    const [settings, setSettings] = useState({});
    const [loading, setLoading] = useState(false);
    const toast = useToast();

    useEffect(() => {
        db.getById('site_settings', 'company').then(s => setSettings(s || {}));
    }, []);

    function updateSet(k, v) { setSettings(s => ({ ...s, [k]: v })); }

    async function handleSave() {
        setLoading(true);
        try {
            const payload = { id: 'company' };
            for (const key of SITE_SETTINGS_FIELDS) {
                if (settings[key] !== undefined) {
                    payload[key] = settings[key];
                }
            }
            if (!payload.name) payload.name = 'RPM Multimarca';
            if (payload.whatsapp_display) {
                const digits = String(payload.whatsapp_display).replace(/\D/g, '');
                if (digits) {
                    payload.whatsapp = digits.length <= 11 ? `55${digits}` : digits;
                    payload.phone = payload.whatsapp_display;
                }
            }
            payload.updated_at = new Date().toISOString();

            const saved = await db.put('site_settings', payload);
            setSettings(saved);
            notifySettingsUpdated(saved);
            toast.success('Configurações salvas!');
        } catch (err) {
            console.error('Erro ao salvar configurações:', err);
            toast.error('Erro ao salvar configurações: ' + (err.message || 'verifique os campos'));
        }
        setLoading(false);
    }

    return (
        <div className="animate-fade">
            <h1 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: 24 }}>⚙️ Configurações Gerais</h1>

            <div className="card" style={{ maxWidth: 800 }}>
                <h3 style={{ fontWeight: 700, marginBottom: 16 }}>Empresa</h3>
                <div className="form-row">
                    <div className="form-group"><label className="form-label">Nome da Empresa</label><input type="text" className="form-input" value={settings.name || ''} onChange={e => updateSet('name', e.target.value)} /></div>
                    <div className="form-group"><label className="form-label">Subtítulo / Slogan</label><input type="text" className="form-input" value={settings.tagline || ''} onChange={e => updateSet('tagline', e.target.value)} placeholder="Moda Masculina" /></div>
                </div>

                <h3 style={{ fontWeight: 700, marginTop: 24, marginBottom: 16 }}>Contato & Redes Sociais</h3>
                <div className="form-row">
                    <div className="form-group"><label className="form-label">E-mail Contato</label><input type="email" className="form-input" value={settings.email || ''} onChange={e => updateSet('email', e.target.value)} /></div>
                    <div className="form-group"><label className="form-label">WhatsApp (Display)</label><input type="text" className="form-input" value={settings.whatsapp_display || ''} onChange={e => updateSet('whatsapp_display', e.target.value)} /></div>
                </div>
                <div className="form-row">
                    <div className="form-group"><label className="form-label">Instagram (@usuario)</label><input type="text" className="form-input" value={settings.instagram || ''} onChange={e => updateSet('instagram', e.target.value)} /></div>
                    <div className="form-group"><label className="form-label">Link Instagram</label><input type="text" className="form-input" value={settings.instagram_url || ''} onChange={e => updateSet('instagram_url', e.target.value)} placeholder="https://instagram.com/..." /></div>
                </div>

                <h3 style={{ fontWeight: 700, marginTop: 24, marginBottom: 16 }}>Endereço e Retirada</h3>
                <div className="form-group"><label className="form-label">Endereço Principal</label><input type="text" className="form-input" value={settings.address || ''} onChange={e => updateSet('address', e.target.value)} /></div>
                <div className="form-row">
                    <div className="form-group"><label className="form-label">Bairro</label><input type="text" className="form-input" value={settings.neighborhood || ''} onChange={e => updateSet('neighborhood', e.target.value)} /></div>
                    <div className="form-group"><label className="form-label">Cidade</label><input type="text" className="form-input" value={settings.city || ''} onChange={e => updateSet('city', e.target.value)} /></div>
                    <div className="form-group"><label className="form-label">Estado</label><input type="text" className="form-input" value={settings.state || ''} onChange={e => updateSet('state', e.target.value)} /></div>
                </div>
                <div className="form-group"><label className="form-label">Instruções de Retirada (Pickup)</label><input type="text" className="form-input" value={settings.pickup_address || ''} onChange={e => updateSet('pickup_address', e.target.value)} /></div>
                <div className="form-group"><label className="form-label">Horários de Retirada</label><input type="text" className="form-input" value={settings.pickup_hours || ''} onChange={e => updateSet('pickup_hours', e.target.value)} /></div>

                <h3 style={{ fontWeight: 700, marginTop: 24, marginBottom: 16 }}>Políticas</h3>
                <div className="form-group"><label className="form-label">Política de Garantia Padrão</label><textarea className="form-textarea" value={settings.warranty_policy || ''} onChange={e => updateSet('warranty_policy', e.target.value)} /></div>

                <button className="btn btn-primary btn-lg" style={{ marginTop: 24 }} onClick={handleSave} disabled={loading}>{loading ? 'Salvando...' : 'Salvar Configurações'}</button>
            </div>
        </div>
    );
}
