import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
    DEFAULT_COMPANY_SETTINGS,
    SETTINGS_UPDATED_EVENT,
    fetchCompanySettings,
    buildWhatsAppUrl,
    buildInstagramUrl
} from '../../utils/companySettings';
import './Footer.css';

export default function Footer() {
    const [settings, setSettings] = useState(DEFAULT_COMPANY_SETTINGS);

    useEffect(() => {
        fetchCompanySettings().then(setSettings);
        const onSettingsUpdate = (e) => {
            if (e.detail) setSettings({ ...DEFAULT_COMPANY_SETTINGS, ...e.detail });
            else fetchCompanySettings().then(setSettings);
        };
        window.addEventListener(SETTINGS_UPDATED_EVENT, onSettingsUpdate);
        return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, onSettingsUpdate);
    }, []);

    const companyName = settings.name || 'RPM Multimarca';
    const tagline = settings.tagline || 'Moda Masculina';
    const whatsappHref = buildWhatsAppUrl(settings, `Olá! Gostaria de falar com a ${companyName}.`);
    const instagramHref = buildInstagramUrl(settings);
    const addressLine = [settings.address, settings.neighborhood, [settings.city, settings.state].filter(Boolean).join(' - ')].filter(Boolean).join(', ') || 'Endereço a definir';
    const phoneLine = settings.whatsapp_display || settings.phone || 'Contato a definir';
    const hoursLine = settings.hours || settings.pickup_hours || 'Horário a definir';

    return (
        <footer className="footer">
            <div className="container">
                <div className="footer-grid">
                    <div className="footer-brand">
                        <Link to="/" className="footer-logo" style={{ textDecoration: 'none' }}>
                            <img src="/images/logo-rpm.png" alt={companyName} className="footer-logo-img" />
                            <div style={{ display: 'flex', flexDirection: 'column' }}>
                                <div><span className="logo-hit">RPM</span><span className="logo-cell"> Multimarca</span></div>
                                <span className="footer-logo-sub">{tagline}</span>
                            </div>
                        </Link>
                        <p className="footer-desc">
                            {companyName} — Moda masculina com estilo e qualidade. As melhores marcas em um só lugar.
                            Vista-se bem, sinta-se melhor.
                        </p>
                        <div className="footer-social">
                            <Link
                                to={whatsappHref ? '#' : '/contato'}
                                onClick={(e) => { if (whatsappHref) { e.preventDefault(); window.open(whatsappHref, '_blank', 'noopener,noreferrer'); } }}
                                className="footer-social-link whatsapp"
                            >
                                💬 WhatsApp
                            </Link>
                            <Link
                                to={instagramHref ? '#' : '/contato'}
                                onClick={(e) => { if (instagramHref) { e.preventDefault(); window.open(instagramHref, '_blank', 'noopener,noreferrer'); } }}
                                className="footer-social-link instagram"
                                style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line></svg>
                                {settings.instagram || 'Instagram'}
                            </Link>
                        </div>
                    </div>

                    <div className="footer-col">
                        <h4 className="footer-title">Links Rápidos</h4>
                        <Link to="/" className="footer-link">Início</Link>
                        <Link to="/loja" className="footer-link">Loja</Link>
                        <Link to="/categorias" className="footer-link">Categorias</Link>
                        <Link to="/sobre" className="footer-link">Sobre a {companyName}</Link>
                        <Link to="/contato" className="footer-link">Contato</Link>
                    </div>

                    <div className="footer-col">
                        <h4 className="footer-title">Políticas</h4>
                        <Link to="/pagina/trocas" className="footer-link">Política de Troca e Devolução</Link>
                        <Link to="/pagina/privacidade" className="footer-link">Política de Privacidade</Link>
                        <Link to="/pagina/termos-compra" className="footer-link">Termos de Compra</Link>
                        <Link to="/pagina/medidas" className="footer-link">Guia de Tamanhos</Link>
                    </div>

                    <div className="footer-col">
                        <h4 className="footer-title">Contato</h4>
                        <div className="footer-info">
                            <span>📍</span>
                            <span>{addressLine}</span>
                        </div>
                        <div className="footer-info">
                            <span>📱</span>
                            <span>{phoneLine}</span>
                        </div>
                        <div className="footer-info">
                            <span>🕐</span>
                            <span>{hoursLine}</span>
                        </div>
                        <div className="footer-payments">
                            <h4 className="footer-title" style={{ marginTop: 16 }}>Formas de Pagamento</h4>
                            <div className="footer-payment-icons">
                                <span className="payment-icon">💳 Crédito</span>
                                <span className="payment-icon">💳 Débito</span>
                                <span className="payment-icon">📱 Pix</span>
                                <span className="payment-icon">💵 Dinheiro</span>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="footer-bottom">
                    <p>© {new Date().getFullYear()} {companyName} — {tagline}. Todos os direitos reservados.</p>
                    <p className="footer-privacy">
                        Este site respeita a sua privacidade conforme a <Link to="/pagina/privacidade">LGPD</Link>.
                    </p>
                </div>
            </div>
        </footer>
    );
}
