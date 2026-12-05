import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import db from '../../database/db';
import {
    DEFAULT_COMPANY_SETTINGS,
    buildWhatsAppUrl,
    buildInstagramUrl
} from '../../utils/companySettings';
import {
    loadEnrichedBanners,
    expandBannerSlides,
    parseVideoSource
} from '../../utils/bannerMedia';
import './Home.css';

export default function Home() {
    const [banners, setBanners] = useState([]);
    const [categories, setCategories] = useState([]);
    const [promoProducts, setPromoProducts] = useState([]);
    const [bestSellers, setBestSellers] = useState([]);
    const [newProducts, setNewProducts] = useState([]);
    const [differentials, setDifferentials] = useState([]);
    const [testimonials, setTestimonials] = useState([]);
    const [faqs, setFaqs] = useState([]);
    const [settings, setSettings] = useState(DEFAULT_COMPANY_SETTINGS);
    const [currentBanner, setCurrentBanner] = useState(0);
    const [heroPaused, setHeroPaused] = useState(false);

    const slides = useMemo(() => expandBannerSlides(banners), [banners]);
    const activeIndex = slides.length > 0 ? currentBanner % slides.length : 0;
    const currentSlide = slides[activeIndex] || null;
    const rotationMs = Math.min(30, Math.max(2, Number(currentSlide?.rotation_seconds) || 5)) * 1000;

    useEffect(() => {
        loadData();
    }, []);

    useEffect(() => {
        if (slides.length <= 1 || heroPaused) return;
        const interval = setInterval(() => {
            setCurrentBanner(prev => (prev + 1) % slides.length);
        }, rotationMs);
        return () => clearInterval(interval);
    }, [slides.length, heroPaused, rotationMs]);

    async function loadData() {
        const [bnrs, cats, prods, diffContent, tests, faqItems, sett] = await Promise.all([
            loadEnrichedBanners({ activeOnly: true }),
            db.query('categories', c => c.active),
            db.query('products', p => p.active),
            db.getById('site_content', 'differentials'),
            db.query('testimonials', t => t.active && t.approved),
            db.query('faq', f => f.active),
            db.getById('site_settings', 'company')
        ]);
        setBanners(bnrs);
        setCurrentBanner(0);
        setCategories(cats.filter(c => c.featured).sort((a, b) => a.order - b.order));
        setPromoProducts(prods.filter(p => p.promo_price && p.stock > 0).slice(0, 8));
        setBestSellers([...prods].sort((a, b) => (b.sales_count || 0) - (a.sales_count || 0)).slice(0, 8));
        setNewProducts([...prods].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 8));
        const defaultDifferentials = [
            { icon: '👔', title: 'Curadoria Premium', description: 'As melhores marcas nacionais e importadas selecionadas para você' },
            { icon: '⚡', title: 'Entrega Ágil', description: 'Envio rápido e retirada prática na loja com total comodidade' },
            { icon: '💳', title: 'Parcelamento Facilitado', description: 'Até 12x no cartão ou desconto especial pagando no Pix' },
            { icon: '🔄', title: 'Troca Garantida', description: 'Primeira troca sem complicação em até 30 dias conforme política' }
        ];
        setDifferentials(diffContent?.items?.length > 0 ? diffContent.items : defaultDifferentials);
        setTestimonials(tests);
        const defaultFaqs = [
            { id: 'f1', question: 'Vocês trabalham com quais marcas?', answer: 'Trabalhamos com as melhores marcas nacionais e importadas. Nossa seleção inclui marcas premium e opções com excelente custo-benefício para todos os estilos.', order: 1 },
            { id: 'f2', question: 'Como funciona a troca de peças?', answer: 'Você tem até 30 dias para trocar. A peça deve estar com etiqueta original, sem uso, e acompanhada da nota fiscal. Trocas por tamanho são gratuitas.', order: 2 },
            { id: 'f3', question: 'Vocês fazem entregas?', answer: 'Sim! Realizamos entregas para toda a região. Consulte prazos e valores no checkout. Compras acima de um valor mínimo têm frete grátis.', order: 3 },
            { id: 'f4', question: 'Onde vocês estão localizados?', answer: 'Nosso endereço será informado em breve. Acompanhe nossas redes sociais para novidades!', order: 4 },
            { id: 'f5', question: 'Quais as formas de pagamento aceitas?', answer: 'Aceitamos Pix, dinheiro, cartões de crédito e débito de todas as bandeiras. Parcelamos em até 12x no cartão de crédito.', order: 5 }
        ];

        setFaqs(faqItems?.length > 0 ? faqItems.sort((a, b) => a.order - b.order) : defaultFaqs);
        setSettings(sett ? { ...DEFAULT_COMPANY_SETTINGS, ...sett } : DEFAULT_COMPANY_SETTINGS);
    }

    const companyName = settings.name || 'RPM Multimarca';
    const whatsappHref = buildWhatsAppUrl(settings, `Olá! Gostaria de falar com a ${companyName}.`);
    const instagramHref = buildInstagramUrl(settings);

    return (
        <div className="home">
            {/* Hero Banner */}
            <section
                className="hero"
                onMouseEnter={() => setHeroPaused(true)}
                onMouseLeave={() => setHeroPaused(false)}
            >
                {slides.map((slide, i) => {
                    const isActive = i === activeIndex;
                    const videoSpec = slide.slideKind === 'video' && slide.slideVideo
                        ? parseVideoSource(slide.slideVideo, {
                            autoplay: slide.video_autoplay !== false,
                            muted: slide.video_muted !== false,
                            loop: slide.video_loop !== false
                        })
                        : null;

                    return (
                        <div
                            key={slide.slideKey || slide.id || i}
                            className={`hero-slide ${isActive ? 'active' : ''}`}
                            aria-hidden={!isActive}
                            style={{ background: slide.bg_color || '#0a0a0a' }}
                        >
                            {slide.slideKind === 'image' && slide.slideImage && (
                                <img
                                    src={slide.slideImage}
                                    alt={slide.title || 'Banner RPM Multimarca'}
                                    className="hero-media-bg"
                                    style={{ objectFit: slide.image_fit || 'cover' }}
                                />
                            )}

                            {videoSpec && isActive && (
                                videoSpec.kind === 'iframe' ? (
                                    <iframe
                                        src={videoSpec.src}
                                        title={slide.title || 'Vídeo em destaque'}
                                        className="hero-media-bg hero-media-iframe"
                                        allow="autoplay; encrypted-media; picture-in-picture"
                                        allowFullScreen
                                    />
                                ) : (
                                    <video
                                        key={videoSpec.src}
                                        src={videoSpec.src}
                                        poster={slide.slideImage || undefined}
                                        autoPlay={slide.video_autoplay !== false}
                                        muted={slide.video_muted !== false}
                                        loop={slide.video_loop !== false}
                                        playsInline
                                        controls={!slide.video_autoplay}
                                        className="hero-media-bg"
                                        style={{ objectFit: slide.image_fit || 'cover' }}
                                    />
                                )
                            )}

                            {(slide.slideImage || videoSpec) && <div className="hero-media-overlay" />}

                            <div className="container hero-content">
                                <div className="hero-text">
                                    <h1 className="hero-title">{slide.title}</h1>
                                    <p className="hero-subtitle">{slide.subtitle}</p>
                                    {slide.cta_text && (
                                        <Link to={slide.cta_link || '/loja'} className="btn btn-primary btn-lg">
                                            {slide.cta_text} →
                                        </Link>
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })}

                {slides.length > 1 && (
                    <>
                        <button
                            type="button"
                            className="hero-arrow hero-arrow-prev"
                            aria-label="Banner anterior"
                            onClick={() => setCurrentBanner(prev => (prev - 1 + slides.length) % slides.length)}
                        >
                            ‹
                        </button>
                        <button
                            type="button"
                            className="hero-arrow hero-arrow-next"
                            aria-label="Próximo banner"
                            onClick={() => setCurrentBanner(prev => (prev + 1) % slides.length)}
                        >
                            ›
                        </button>
                        <div className="hero-dots">
                            {slides.map((_, i) => (
                                <button
                                    key={i}
                                    type="button"
                                    aria-label={`Ir para slide ${i + 1}`}
                                    className={`hero-dot ${i === activeIndex ? 'active' : ''}`}
                                    onClick={() => setCurrentBanner(i)}
                                />
                            ))}
                        </div>
                    </>
                )}
            </section>

            {/* Quick Actions */}
            <section className="section quick-actions">
                <div className="container">
                    <div className="quick-grid">
                        <Link to="/loja" className="quick-card">
                            <div className="quick-icon" style={{ background: 'rgba(37,99,235,0.15)' }}>👔</div>
                            <h3>Camisas</h3>
                            <p>Social, casual e esportiva</p>
                        </Link>
                        <Link to="/loja" className="quick-card">
                            <div className="quick-icon" style={{ background: 'rgba(59,130,246,0.15)' }}>👖</div>
                            <h3>Calças & Bermudas</h3>
                            <p>Jeans, sarja e moletom</p>
                        </Link>
                        <Link to="/loja" className="quick-card">
                            <div className="quick-icon" style={{ background: 'rgba(34,197,94,0.15)' }}>👟</div>
                            <h3>Calçados</h3>
                            <p>Tênis, sapatos e sandálias</p>
                        </Link>
                        <Link to="/loja" className="quick-card">
                            <div className="quick-icon" style={{ background: 'rgba(234,179,8,0.15)' }}>🧢</div>
                            <h3>Acessórios</h3>
                            <p>Bonés, cintos e carteiras</p>
                        </Link>
                    </div>
                </div>
            </section>

            {/* Categories */}
            <section className="section">
                <div className="container">
                    <h2 className="section-title">Categorias em Destaque</h2>
                    <p className="section-subtitle">Encontre seu estilo</p>
                    <div className="categories-grid">
                        {categories.map(cat => (
                            <Link to={`/loja?categoria=${cat.id}`} key={cat.id} className="category-card">
                                <span className="category-icon">{cat.icon}</span>
                                <span className="category-name">{cat.name}</span>
                            </Link>
                        ))}
                    </div>
                </div>
            </section>

            {/* Promo Products */}
            {promoProducts.length > 0 && (
                <section className="section section-promo">
                    <div className="container">
                        <div className="section-header-row">
                            <div>
                                <h2 className="section-title">🔥 Promoções</h2>
                                <p className="section-subtitle">Ofertas imperdíveis por tempo limitado</p>
                            </div>
                            <Link to="/loja?promo=true" className="btn btn-outline btn-sm">Ver Todas →</Link>
                        </div>
                        <div className="products-grid">
                            {promoProducts.map(prod => (
                                <ProductCard key={prod.id} product={prod} />
                            ))}
                        </div>
                    </div>
                </section>
            )}

            {/* Best Sellers */}
            <section className="section">
                <div className="container">
                    <div className="section-header-row">
                        <div>
                            <h2 className="section-title">⭐ Mais Vendidos</h2>
                            <p className="section-subtitle">Os favoritos dos nossos clientes</p>
                        </div>
                        <Link to="/loja?ordem=mais-vendidos" className="btn btn-outline btn-sm">Ver Todos →</Link>
                    </div>
                    <div className="products-grid">
                        {bestSellers.map(prod => (
                            <ProductCard key={prod.id} product={prod} />
                        ))}
                    </div>
                </div>
            </section>

            {/* New Products */}
            <section className="section" style={{ background: 'rgba(255,255,255,0.02)' }}>
                <div className="container">
                    <div className="section-header-row">
                        <div>
                            <h2 className="section-title">✨ Novidades</h2>
                            <p className="section-subtitle">Acabou de chegar na {companyName}</p>
                        </div>
                        <Link to="/loja?ordem=novidades" className="btn btn-outline btn-sm">Ver Todos →</Link>
                    </div>
                    <div className="products-grid">
                        {newProducts.map(prod => (
                            <ProductCard key={prod.id} product={prod} />
                        ))}
                    </div>
                </div>
            </section>

            {/* Differentials */}
            <section className="section section-diff">
                <div className="container">
                    <h2 className="section-title">Por que escolher a {companyName}?</h2>
                    <p className="section-subtitle">Qualidade e estilo em cada peça</p>
                    <div className="diff-grid">
                        {differentials.map((diff, i) => (
                            <div key={i} className="diff-card">
                                <span className="diff-icon">{diff.icon}</span>
                                <h3>{diff.title}</h3>
                                <p>{diff.description}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Testimonials */}
            {testimonials.length > 0 && (
                <section className="section" style={{ background: 'rgba(255,255,255,0.02)' }}>
                    <div className="container">
                        <h2 className="section-title">O que dizem nossos clientes</h2>
                        <p className="section-subtitle">Depoimentos reais de clientes satisfeitos</p>
                        <div className="testimonials-grid">
                            {testimonials.map(t => (
                                <div key={t.id} className="testimonial-card">
                                    <div className="testimonial-stars">{'⭐'.repeat(t.rating)}</div>
                                    <p className="testimonial-text">"{t.text}"</p>
                                    <p className="testimonial-name">{t.name}</p>
                                </div>
                            ))}
                        </div>
                    </div>
                </section>
            )}

            {/* FAQ */}
            <section className="section">
                <div className="container">
                    <h2 className="section-title">Perguntas Frequentes</h2>
                    <p className="section-subtitle">Tire suas dúvidas</p>
                    <div className="faq-list">
                        {faqs.map(faq => (
                            <FaqItem key={faq.id} faq={faq} />
                        ))}
                    </div>
                </div>
            </section>

            {/* Instagram CTA */}
            <section className="section" style={{ textAlign: 'center' }}>
                <div className="container">
                    <h2 className="section-title">Siga a {companyName} no Instagram</h2>
                    <p className="section-subtitle">Fique por dentro dos lançamentos e tendências</p>
                    <a href={instagramHref || '#'} target={instagramHref ? '_blank' : undefined} rel={instagramHref ? 'noopener noreferrer' : undefined} className="btn btn-outline btn-lg" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line></svg>
                        {settings.instagram || '@rpmmultimarca'}
                    </a>
                </div>
            </section>

            {/* WhatsApp CTA */}
            <section className="section whatsapp-cta">
                <div className="container" style={{ textAlign: 'center' }}>
                    <h2 style={{ fontSize: '1.8rem', fontWeight: 800, marginBottom: 12 }}>Precisa de ajuda?</h2>
                    <p style={{ color: 'var(--gray-400)', marginBottom: 24 }}>Fale conosco pelo WhatsApp. Atendimento rápido e personalizado!</p>
                    <Link
                        to={whatsappHref ? '#' : '/contato'}
                        onClick={(e) => { if (whatsappHref) { e.preventDefault(); window.open(whatsappHref, '_blank', 'noopener,noreferrer'); } }}
                        className="btn btn-whatsapp btn-lg"
                    >
                        💬 Falar pelo WhatsApp
                    </Link>
                </div>
            </section>
        </div>
    );
}

function ProductCard({ product }) {
    const discount = product.promo_price
        ? Math.round((1 - product.promo_price / product.price) * 100)
        : 0;
    const price = product.promo_price || product.price;

    return (
        <Link to={`/produto/${product.id}`} className="product-card">
            {discount > 0 && <span className="product-discount-badge">-{discount}%</span>}
            {product.stock === 0 && <span className="product-unavailable-badge">Indisponível</span>}
            <div className="product-image">
                {product.images?.[0] ? (
                    <img src={product.images[0]} alt={product.name} />
                ) : (
                    <div className="product-image-placeholder">👔</div>
                )}
            </div>
            <div className="product-info">
                <p className="product-brand">{product.brand}</p>
                <h3 className="product-name">{product.name}</h3>
                <div className="product-pricing">
                    {product.promo_price && (
                        <span className="product-original-price">R$ {product.price.toFixed(2)}</span>
                    )}
                    <span className="product-price">R$ {price.toFixed(2)}</span>
                    <span className="product-installments">
                        ou {Math.min(12, Math.floor(price / 10))}x de R$ {(price / Math.min(12, Math.floor(price / 10))).toFixed(2)}
                    </span>
                </div>
            </div>
        </Link>
    );
}

function FaqItem({ faq }) {
    const [open, setOpen] = useState(false);
    return (
        <div className={`faq-item ${open ? 'open' : ''}`} onClick={() => setOpen(!open)}>
            <div className="faq-question">
                <span>{faq.question}</span>
                <span className="faq-toggle">{open ? '−' : '+'}</span>
            </div>
            {open && <div className="faq-answer">{faq.answer}</div>}
        </div>
    );
}
