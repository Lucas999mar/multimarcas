import { Link } from 'react-router-dom';
import './Footer.css';

export default function Footer() {
    return (
        <footer className="footer">
            <div className="container">
                <div className="footer-grid">
                    <div className="footer-brand">
                        <Link to="/" className="footer-logo" style={{ textDecoration: 'none' }}>
                            <div style={{ display: 'flex', flexDirection: 'column' }}>
                                <div><span className="logo-hit">Multi</span><span className="logo-cell">marcas</span></div>
                                <span className="footer-logo-sub">Moda Masculina</span>
                            </div>
                        </Link>
                        <p className="footer-desc">
                            Moda masculina com estilo e qualidade. As melhores marcas em um só lugar.
                            Vista-se bem, sinta-se melhor.
                        </p>
                        <div className="footer-social">
                            <a href="#" className="footer-social-link whatsapp">💬 WhatsApp</a>
                            <a href="#" className="footer-social-link instagram" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line></svg>
                                Instagram
                            </a>
                        </div>
                    </div>

                    <div className="footer-col">
                        <h4 className="footer-title">Links Rápidos</h4>
                        <Link to="/" className="footer-link">Início</Link>
                        <Link to="/loja" className="footer-link">Loja</Link>
                        <Link to="/categorias" className="footer-link">Categorias</Link>
                        <Link to="/sobre" className="footer-link">Sobre a Multimarcas</Link>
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
                            <span>Endereço a definir</span>
                        </div>
                        <div className="footer-info">
                            <span>📱</span>
                            <span>Contato a definir</span>
                        </div>
                        <div className="footer-info">
                            <span>🕐</span>
                            <span>Horário a definir</span>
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
                    <p>© {new Date().getFullYear()} Multimarcas — Moda Masculina. Todos os direitos reservados.</p>
                    <p className="footer-privacy">
                        Este site respeita a sua privacidade conforme a <Link to="/pagina/privacidade">LGPD</Link>.
                    </p>
                </div>
            </div>
        </footer>
    );
}
