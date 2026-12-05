import { useState, useEffect } from 'react';
import {
    DEFAULT_COMPANY_SETTINGS,
    fetchCompanySettings,
    buildWhatsAppUrl,
    buildInstagramUrl
} from '../../utils/companySettings';

export default function Contact() {
    const [settings, setSettings] = useState(DEFAULT_COMPANY_SETTINGS);
    useEffect(() => { fetchCompanySettings().then(setSettings); }, []);

    const companyName = settings.name || 'RPM Multimarca';
    const whatsappHref = buildWhatsAppUrl(settings, `Olá! Gostaria de falar com a ${companyName}.`);
    const instagramHref = buildInstagramUrl(settings);

    return (
        <div className="container" style={{ maxWidth: 800, padding: '40px 20px 60px' }}>
            <h1 className="section-title">📞 Contato</h1>
            <p className="section-subtitle">Entre em contato com a {companyName} via WhatsApp e redes sociais</p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 16, marginBottom: 40 }}>
                <a href={whatsappHref || '#'} target={whatsappHref ? '_blank' : undefined} rel={whatsappHref ? 'noopener noreferrer' : undefined} className="card" style={{ textAlign: 'center', padding: 32, borderLeft: '3px solid #25d366', textDecoration: 'none', color: 'inherit' }}>
                    <span style={{ fontSize: '2.5rem', display: 'block', marginBottom: 12 }}>💬</span>
                    <h3 style={{ marginBottom: 8 }}>WhatsApp</h3>
                    <p style={{ color: 'var(--gray-400)' }}>{settings.whatsapp_display || settings.phone || 'Contato a definir'}</p>
                </a>
                <a href={instagramHref || '#'} target={instagramHref ? '_blank' : undefined} rel={instagramHref ? 'noopener noreferrer' : undefined} className="card" style={{ textAlign: 'center', padding: 32, borderLeft: '3px solid #e1306c', textDecoration: 'none', color: 'inherit' }}>
                    <span style={{ fontSize: '2.5rem', display: 'block', marginBottom: 12 }}>📷</span>
                    <h3 style={{ marginBottom: 8 }}>Instagram</h3>
                    <p style={{ color: 'var(--gray-400)' }}>{settings.instagram || '@rpmmultimarca'}</p>
                </a>
                <div className="card" style={{ textAlign: 'center', padding: 32, borderLeft: '3px solid var(--red)' }}>
                    <span style={{ fontSize: '2.5rem', display: 'block', marginBottom: 12 }}>📍</span>
                    <h3 style={{ marginBottom: 8 }}>Endereço</h3>
                    <p style={{ color: 'var(--gray-400)', fontSize: '0.9rem' }}>
                        {settings.address || 'Endereço a definir'}
                        <br />
                        {[settings.neighborhood, settings.city, settings.state].filter(Boolean).join(', ')}
                    </p>
                </div>
            </div>

            <div className="card" style={{ padding: 32 }}>
                <h2 style={{ fontSize: '1.3rem', fontWeight: 700, marginBottom: 16 }}>🕐 Horário de Funcionamento</h2>
                {settings.hours_detail?.length > 0 ? (
                    settings.hours_detail.map((h, i) => (
                        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--gray-800)', fontSize: '0.95rem' }}>
                            <span style={{ fontWeight: 600 }}>{h.day}</span>
                            <span style={{ color: h.time === 'Fechado' ? 'var(--red)' : 'var(--green)' }}>{h.time}</span>
                        </div>
                    ))
                ) : (
                    <p style={{ color: 'var(--gray-400)', fontSize: '0.95rem' }}>{settings.hours || 'Consulte nossos horários pelo WhatsApp.'}</p>
                )}
            </div>
        </div>
    );
}
