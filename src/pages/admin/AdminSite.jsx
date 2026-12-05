import { useState, useEffect } from 'react';
import db from '../../database/db';
import { useToast } from '../../contexts/ToastContext';
import {
    loadEnrichedBanners,
    saveBannerWithMedia,
    deleteBannerWithMedia,
    uploadBannerImageFile,
    uploadBannerVideoFile,
    parseVideoSource
} from '../../utils/bannerMedia';

export default function AdminSite() {
    const [tab, setTab] = useState('banners');
    const [banners, setBanners] = useState([]);
    const [pages, setPages] = useState([]);
    const [faqs, setFaqs] = useState([]);
    const [showForm, setShowForm] = useState(false);
    const [formType, setFormType] = useState('');
    const [editing, setEditing] = useState(null);
    const [pendingImageUrl, setPendingImageUrl] = useState('');
    const [uploadingMedia, setUploadingMedia] = useState(false);
    const toast = useToast();

    useEffect(() => { load(); }, []);

    async function load() {
        const [b, p, f] = await Promise.all([
            loadEnrichedBanners(),
            db.getAll('pages'),
            db.getAll('faq')
        ]);
        setBanners(b);
        setPages(p);
        setFaqs(f.sort((a, b2) => (a.order ?? 0) - (b2.order ?? 0)));
    }

    function openNew(type) {
        setFormType(type);
        setPendingImageUrl('');
        if (type === 'banner') {
            setEditing({
                title: '',
                subtitle: '',
                image_url: '',
                images: [],
                media_type: 'image',
                video_url: '',
                image_fit: 'cover',
                rotation_seconds: 5,
                video_autoplay: true,
                video_muted: true,
                video_loop: true,
                bg_color: '#1a1a1a',
                text_color: '#ffffff',
                cta_text: '',
                cta_link: '/loja',
                order: banners.length + 1,
                active: true
            });
        }
        if (type === 'page') setEditing({ title: '', slug: '', content: '', active: true });
        if (type === 'faq') setEditing({ question: '', answer: '', order: faqs.length + 1, active: true });
        setShowForm(true);
    }

    function openEditBanner(banner) {
        setFormType('banner');
        setPendingImageUrl('');
        setEditing({
            ...banner,
            images: Array.isArray(banner.images) ? [...banner.images] : (banner.image_url ? [banner.image_url] : []),
            media_type: banner.media_type || (banner.video_url ? 'video' : 'image'),
            video_url: banner.video_url || '',
            image_fit: banner.image_fit || 'cover',
            rotation_seconds: banner.rotation_seconds || 5,
            video_autoplay: banner.video_autoplay !== false,
            video_muted: banner.video_muted !== false,
            video_loop: banner.video_loop !== false
        });
        setShowForm(true);
    }

    async function handleBannerImagesUpload(e) {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (files.length === 0) return;

        setUploadingMedia(true);
        try {
            const uploaded = [];
            for (const file of files) {
                const url = await uploadBannerImageFile(file);
                if (url) uploaded.push(url);
            }
            if (uploaded.length > 0) {
                setEditing(prev => {
                    const nextImgs = [...(prev.images || []), ...uploaded];
                    return {
                        ...prev,
                        images: nextImgs,
                        image_url: nextImgs[0] || '',
                        media_type: nextImgs.length > 1 ? 'carousel' : (prev.media_type === 'video' ? 'image' : prev.media_type)
                    };
                });
                toast.success(`${uploaded.length} imagem(ns) carregada(s)!`);
            }
        } catch (err) {
            toast.error(err.message || 'Erro ao carregar imagens');
        } finally {
            setUploadingMedia(false);
        }
    }

    async function handleBannerVideoUpload(e) {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;

        setUploadingMedia(true);
        try {
            const url = await uploadBannerVideoFile(file);
            setEditing(prev => ({
                ...prev,
                media_type: 'video',
                video_url: url
            }));
            toast.success('Vídeo carregado com sucesso!');
        } catch (err) {
            toast.error(err.message || 'Erro ao enviar vídeo');
        } finally {
            setUploadingMedia(false);
        }
    }

    function addPendingImageUrl() {
        const clean = pendingImageUrl.trim();
        if (!clean) return;
        setEditing(prev => {
            const nextImgs = [...(prev.images || []), clean];
            return {
                ...prev,
                images: nextImgs,
                image_url: nextImgs[0] || '',
                media_type: nextImgs.length > 1 ? 'carousel' : (prev.media_type === 'video' ? 'image' : prev.media_type)
            };
        });
        setPendingImageUrl('');
    }

    function moveImage(index, delta) {
        setEditing(prev => {
            const imgs = [...(prev.images || [])];
            const target = index + delta;
            if (target < 0 || target >= imgs.length) return prev;
            const temp = imgs[index];
            imgs[index] = imgs[target];
            imgs[target] = temp;
            return { ...prev, images: imgs, image_url: imgs[0] || '' };
        });
    }

    function removeImage(index) {
        setEditing(prev => {
            const imgs = (prev.images || []).filter((_, i) => i !== index);
            return { ...prev, images: imgs, image_url: imgs[0] || '' };
        });
    }

    async function handleSave() {
        const store = formType === 'banner' ? 'banners' : formType === 'page' ? 'pages' : 'faq';
        if (formType === 'faq' && (!editing.question || !editing.answer)) {
            toast.error('Preencha pergunta e resposta');
            return;
        }
        if (formType !== 'faq' && !editing.title) {
            toast.error('Preencha os dados');
            return;
        }

        try {
            if (formType === 'banner') {
                const imgs = [...(editing.images || [])];
                if (pendingImageUrl.trim()) {
                    imgs.push(pendingImageUrl.trim());
                }
                if (editing.media_type === 'video' && !String(editing.video_url || '').trim()) {
                    toast.error('Envie um vídeo ou informe a URL do vídeo');
                    return;
                }
                await saveBannerWithMedia({ ...editing, images: imgs });
                setPendingImageUrl('');
                toast.success('Banner salvo com sucesso!');
                setShowForm(false);
                load();
                return;
            }

            const data = { ...editing };
            if ('order' in data) data.order = parseInt(data.order, 10) || 0;
            if (formType === 'page' && !data.slug) {
                data.slug = data.title
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-|-$/g, '');
            }
            if (!data.id) delete data.id;

            await db.put(store, data);
            toast.success('Salvo com sucesso!');
            setShowForm(false);
            load();
        } catch (err) {
            toast.error('Erro ao salvar: ' + (err.message || ''));
        }
    }

    async function toggleActive(item, store) {
        if (store === 'banners') {
            await saveBannerWithMedia({ ...item, active: !item.active });
        } else {
            await db.put(store, { ...item, active: !item.active });
        }
        toast.success('Status alterado');
        load();
    }

    async function handleDeleteBanner(banner) {
        if (!window.confirm(`Excluir o banner "${banner.title}"?`)) return;
        const ok = await deleteBannerWithMedia(banner.id);
        if (ok) {
            toast.success('Banner excluído');
            load();
        } else {
            toast.error('Não foi possível excluir o banner');
        }
    }

    const previewVideo = editing?.media_type === 'video' && editing?.video_url
        ? parseVideoSource(editing.video_url, {
            autoplay: false,
            muted: true,
            loop: editing.video_loop !== false
        })
        : null;

    return (
        <div className="animate-fade">
            <h1 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: 16 }}>🌐 Gerenciar Site</h1>

            <div className="tabs" style={{ marginBottom: 24 }}>
                <button className={`tab ${tab === 'banners' ? 'active' : ''}`} onClick={() => setTab('banners')}>Banners</button>
                <button className={`tab ${tab === 'pages' ? 'active' : ''}`} onClick={() => setTab('pages')}>Páginas</button>
                <button className={`tab ${tab === 'faq' ? 'active' : ''}`} onClick={() => setTab('faq')}>FAQ</button>
            </div>

            {tab === 'banners' && (
                <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
                        <button className="btn btn-primary" onClick={() => openNew('banner')}>+ Novo Banner</button>
                        <span style={{ fontSize: '0.82rem', color: 'var(--gray-400)' }}>
                            Dica: adicione várias imagens em um banner ou crie múltiplos banners ativos para exibir o carrossel rotativo e vídeo na capa do site.
                        </span>
                    </div>
                    <div className="table-wrapper">
                        <table className="table">
                            <thead><tr><th>Ordem</th><th>Mídia</th><th>Título</th><th>CTA</th><th>Cores</th><th>Status</th><th>Ações</th></tr></thead>
                            <tbody>{banners.map(b => {
                                const imgCount = b.images?.length || 0;
                                const isVid = b.media_type === 'video' && b.video_url;
                                return (
                                    <tr key={b.id}>
                                        <td>{b.order}</td>
                                        <td>
                                            {isVid ? (
                                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderRadius: 8, background: 'rgba(37,99,235,0.15)', border: '1px solid rgba(59,130,246,0.35)', fontSize: '0.78rem', fontWeight: 700, color: '#93c5fd' }}>
                                                    🎬 Vídeo
                                                </div>
                                            ) : imgCount > 0 ? (
                                                <div style={{ position: 'relative', width: 72, height: 42 }}>
                                                    <img
                                                        src={b.images[0]}
                                                        alt={b.title}
                                                        style={{ width: 72, height: 42, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--gray-700)' }}
                                                    />
                                                    {imgCount > 1 && (
                                                        <span style={{ position: 'absolute', bottom: 2, right: 2, background: 'rgba(0,0,0,0.82)', color: '#fff', fontSize: '0.68rem', fontWeight: 700, padding: '1px 5px', borderRadius: 6 }}>
                                                            +{imgCount}
                                                        </span>
                                                    )}
                                                </div>
                                            ) : (
                                                <span style={{ fontSize: '0.78rem', color: 'var(--gray-500)' }}>Sem mídia</span>
                                            )}
                                        </td>
                                        <td>
                                            <div style={{ fontWeight: 600 }}>{b.title}</div>
                                            <div style={{ fontSize: '0.8rem', color: 'var(--gray-400)' }}>{b.subtitle}</div>
                                        </td>
                                        <td>{b.cta_text || '—'}</td>
                                        <td><div style={{ width: 24, height: 24, borderRadius: 4, background: b.bg_color, border: '1px solid var(--gray-700)' }}></div></td>
                                        <td><span className={`badge ${b.active ? 'badge-green' : 'badge-gray'}`}>{b.active ? 'Ativo' : 'Inativo'}</span></td>
                                        <td>
                                            <div style={{ display: 'flex', gap: 4 }}>
                                                <button className="btn btn-ghost btn-icon-sm" title="Editar Banner & Mídia" onClick={() => openEditBanner(b)}>✏️</button>
                                                <button className="btn btn-ghost btn-icon-sm" title={b.active ? 'Desativar' : 'Ativar'} onClick={() => toggleActive(b, 'banners')}>{b.active ? '🚫' : '✅'}</button>
                                                <button className="btn btn-ghost btn-icon-sm" title="Excluir" onClick={() => handleDeleteBanner(b)}>🗑️</button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}</tbody>
                        </table>
                    </div>
                </div>
            )}

            {tab === 'pages' && (
                <div>
                    <button className="btn btn-primary" style={{ marginBottom: 16 }} onClick={() => openNew('page')}>+ Nova Página</button>
                    <div className="table-wrapper">
                        <table className="table">
                            <thead><tr><th>Título</th><th>URL (Slug)</th><th>Status</th><th>Ações</th></tr></thead>
                            <tbody>{pages.map(p => (
                                <tr key={p.id}>
                                    <td style={{ fontWeight: 600 }}>{p.title}</td>
                                    <td style={{ color: 'var(--gray-400)' }}>/pagina/{p.slug}</td>
                                    <td><span className={`badge ${p.active ? 'badge-green' : 'badge-gray'}`}>{p.active ? 'Ativo' : 'Inativo'}</span></td>
                                    <td><div style={{ display: 'flex', gap: 4 }}><button className="btn btn-ghost btn-icon-sm" onClick={() => { setFormType('page'); setEditing(p); setShowForm(true); }}>✏️</button><button className="btn btn-ghost btn-icon-sm" onClick={() => toggleActive(p, 'pages')}>{p.active ? '🚫' : '✅'}</button></div></td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </div>
                </div>
            )}

            {tab === 'faq' && (
                <div>
                    <button className="btn btn-primary" style={{ marginBottom: 16 }} onClick={() => openNew('faq')}>+ Nova Pergunta (FAQ)</button>
                    <div className="table-wrapper">
                        <table className="table">
                            <thead><tr><th>Ordem</th><th>Pergunta</th><th>Status</th><th>Ações</th></tr></thead>
                            <tbody>{faqs.map(f => (
                                <tr key={f.id}>
                                    <td>{f.order}</td>
                                    <td>
                                        <div style={{ fontWeight: 600 }}>{f.question}</div>
                                        <div style={{ fontSize: '0.8rem', color: 'var(--gray-400)' }}>{f.answer}</div>
                                    </td>
                                    <td><span className={`badge ${f.active ? 'badge-green' : 'badge-gray'}`}>{f.active ? 'Ativo' : 'Inativo'}</span></td>
                                    <td><div style={{ display: 'flex', gap: 4 }}><button className="btn btn-ghost btn-icon-sm" onClick={() => { setFormType('faq'); setEditing(f); setShowForm(true); }}>✏️</button><button className="btn btn-ghost btn-icon-sm" onClick={() => toggleActive(f, 'faq')}>{f.active ? '🚫' : '✅'}</button></div></td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </div>
                </div>
            )}

            {showForm && editing && (
                <div className="modal-overlay" onClick={() => setShowForm(false)}>
                    <div className={`modal ${formType === 'banner' ? 'modal-lg' : ''}`} onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3 className="modal-title">
                                {editing.id ? 'Editar' : 'Novo'} {formType === 'banner' ? 'banner' : formType === 'page' ? 'página' : 'FAQ'}
                            </h3>
                            <button className="modal-close" onClick={() => setShowForm(false)}>✕</button>
                        </div>
                        <div className="modal-body">
                            {formType === 'banner' && (
                                <>
                                    <div className="form-group"><label className="form-label">Título *</label><input type="text" className="form-input" value={editing.title} onChange={e => setEditing({ ...editing, title: e.target.value })} /></div>
                                    <div className="form-group"><label className="form-label">Subtítulo</label><input type="text" className="form-input" value={editing.subtitle} onChange={e => setEditing({ ...editing, subtitle: e.target.value })} /></div>

                                    {/* Seção de Mídia: Imagens Rotativas ou Vídeo */}
                                    <div style={{ border: '1px solid var(--gray-800)', background: 'rgba(255,255,255,0.02)', borderRadius: 12, padding: 16, marginBottom: 16 }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
                                            <div>
                                                <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>🎨 Mídia do Banner (Imagens Rotativas ou Vídeo)</div>
                                                <div style={{ fontSize: '0.78rem', color: 'var(--gray-400)' }}>
                                                    As imagens enviadas aparecem automaticamente no banner rotativo da página inicial.
                                                </div>
                                            </div>
                                            <div style={{ display: 'flex', gap: 8 }}>
                                                <button
                                                    type="button"
                                                    className={`btn btn-sm ${editing.media_type !== 'video' ? 'btn-primary' : 'btn-secondary'}`}
                                                    onClick={() => setEditing({ ...editing, media_type: (editing.images?.length || 0) > 1 ? 'carousel' : 'image' })}
                                                >
                                                    🖼️ Imagens
                                                </button>
                                                <button
                                                    type="button"
                                                    className={`btn btn-sm ${editing.media_type === 'video' ? 'btn-primary' : 'btn-secondary'}`}
                                                    onClick={() => setEditing({ ...editing, media_type: 'video' })}
                                                >
                                                    🎬 Vídeo
                                                </button>
                                            </div>
                                        </div>

                                        {editing.media_type !== 'video' ? (
                                            <div>
                                                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                                                    <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer' }}>
                                                        {uploadingMedia ? '⏳ Enviando...' : '📤 Upload de Imagens (1 ou várias)'}
                                                        <input
                                                            type="file"
                                                            accept="image/*"
                                                            multiple
                                                            style={{ display: 'none' }}
                                                            disabled={uploadingMedia}
                                                            onChange={handleBannerImagesUpload}
                                                        />
                                                    </label>
                                                    <div style={{ display: 'flex', gap: 6, flex: 1, minWidth: 220 }}>
                                                        <input
                                                            type="text"
                                                            className="form-input"
                                                            placeholder="Ou cole a URL da imagem (https://...)"
                                                            value={pendingImageUrl}
                                                            onChange={e => setPendingImageUrl(e.target.value)}
                                                            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addPendingImageUrl(); } }}
                                                        />
                                                        <button type="button" className="btn btn-secondary btn-sm" onClick={addPendingImageUrl}>
                                                            + Adicionar
                                                        </button>
                                                    </div>
                                                </div>

                                                {editing.images?.length > 0 ? (
                                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10, marginBottom: 12 }}>
                                                        {editing.images.map((imgUrl, idx) => (
                                                            <div key={`${idx}-${imgUrl.slice(0, 24)}`} style={{ background: 'var(--black-card)', border: '1px solid var(--gray-800)', borderRadius: 10, padding: 8 }}>
                                                                <div style={{ position: 'relative', height: 86, borderRadius: 6, overflow: 'hidden', background: '#0a0a0a', marginBottom: 6 }}>
                                                                    <img src={imgUrl} alt={`Banner ${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: editing.image_fit || 'cover' }} />
                                                                    <span style={{ position: 'absolute', top: 4, left: 4, background: 'rgba(0,0,0,0.78)', color: '#fff', fontSize: '0.68rem', fontWeight: 700, padding: '2px 6px', borderRadius: 6 }}>
                                                                        {idx === 0 ? 'Slide 1 (Capa)' : `Slide ${idx + 1}`}
                                                                    </span>
                                                                </div>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 4 }}>
                                                                    <button type="button" className="btn btn-ghost btn-icon-sm" disabled={idx === 0} onClick={() => moveImage(idx, -1)} title="Mover para esquerda">◀</button>
                                                                    <button type="button" className="btn btn-ghost btn-icon-sm" disabled={idx === editing.images.length - 1} onClick={() => moveImage(idx, 1)} title="Mover para direita">▶</button>
                                                                    <button type="button" className="btn btn-ghost btn-icon-sm" style={{ color: 'var(--red)' }} onClick={() => removeImage(idx)} title="Remover imagem">✕</button>
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div style={{ border: '1px dashed var(--gray-700)', borderRadius: 10, padding: 18, textAlign: 'center', fontSize: '0.82rem', color: 'var(--gray-400)', marginBottom: 12 }}>
                                                        Nenhuma imagem adicionada ainda. Você pode enviar múltiplas fotos para criar um banner rotativo automático.
                                                    </div>
                                                )}

                                                <div className="form-row">
                                                    <div className="form-group" style={{ marginBottom: 0 }}>
                                                        <label className="form-label">Troca automática (segundos)</label>
                                                        <input
                                                            type="number"
                                                            min="2"
                                                            max="30"
                                                            className="form-input"
                                                            value={editing.rotation_seconds || 5}
                                                            onChange={e => setEditing({ ...editing, rotation_seconds: parseInt(e.target.value, 10) || 5 })}
                                                        />
                                                    </div>
                                                    <div className="form-group" style={{ marginBottom: 0 }}>
                                                        <label className="form-label">Ajuste das Imagens</label>
                                                        <select className="form-select" value={editing.image_fit || 'cover'} onChange={e => setEditing({ ...editing, image_fit: e.target.value })}>
                                                            <option value="cover">Preencher área (Cover)</option>
                                                            <option value="contain">Mostrar inteira sem corte (Contain)</option>
                                                        </select>
                                                    </div>
                                                </div>
                                            </div>
                                        ) : (
                                            <div>
                                                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                                                    <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer' }}>
                                                        {uploadingMedia ? '⏳ Enviando...' : '🎬 Upload de Vídeo (MP4/WebM)'}
                                                        <input
                                                            type="file"
                                                            accept="video/mp4,video/webm,video/quicktime,video/*"
                                                            style={{ display: 'none' }}
                                                            disabled={uploadingMedia}
                                                            onChange={handleBannerVideoUpload}
                                                        />
                                                    </label>
                                                    <input
                                                        type="text"
                                                        className="form-input"
                                                        style={{ flex: 1, minWidth: 240 }}
                                                        placeholder="URL do vídeo (.mp4, .webm, YouTube ou Vimeo)"
                                                        value={editing.video_url || ''}
                                                        onChange={e => setEditing({ ...editing, video_url: e.target.value })}
                                                    />
                                                </div>

                                                {previewVideo && (
                                                    <div style={{ marginBottom: 12, borderRadius: 10, overflow: 'hidden', background: '#000', border: '1px solid var(--gray-800)', maxHeight: 220 }}>
                                                        {previewVideo.kind === 'iframe' ? (
                                                            <iframe
                                                                src={previewVideo.src}
                                                                title="Prévia do Vídeo"
                                                                style={{ width: '100%', height: 200, border: 'none' }}
                                                                allow="autoplay; encrypted-media; picture-in-picture"
                                                            />
                                                        ) : (
                                                            <video
                                                                src={previewVideo.src}
                                                                controls
                                                                muted
                                                                playsInline
                                                                style={{ width: '100%', maxHeight: 200, objectFit: 'contain', display: 'block' }}
                                                            />
                                                        )}
                                                    </div>
                                                )}

                                                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.84rem' }}>
                                                    <label className="form-check">
                                                        <input type="checkbox" checked={editing.video_autoplay !== false} onChange={e => setEditing({ ...editing, video_autoplay: e.target.checked })} />
                                                        <span>Autoplay ao exibir</span>
                                                    </label>
                                                    <label className="form-check">
                                                        <input type="checkbox" checked={editing.video_muted !== false} onChange={e => setEditing({ ...editing, video_muted: e.target.checked })} />
                                                        <span>Iniciar mudo</span>
                                                    </label>
                                                    <label className="form-check">
                                                        <input type="checkbox" checked={editing.video_loop !== false} onChange={e => setEditing({ ...editing, video_loop: e.target.checked })} />
                                                        <span>Repetir em loop</span>
                                                    </label>
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    <div className="form-row">
                                        <div className="form-group"><label className="form-label">Texto CTA</label><input type="text" className="form-input" value={editing.cta_text} onChange={e => setEditing({ ...editing, cta_text: e.target.value })} /></div>
                                        <div className="form-group"><label className="form-label">Link CTA</label><input type="text" className="form-input" value={editing.cta_link} onChange={e => setEditing({ ...editing, cta_link: e.target.value })} /></div>
                                    </div>
                                    <div className="form-row">
                                        <div className="form-group"><label className="form-label">Cor Fundo</label><input type="color" className="form-input" value={editing.bg_color || '#1a1a1a'} onChange={e => setEditing({ ...editing, bg_color: e.target.value })} /></div>
                                        <div className="form-group"><label className="form-label">Ordem</label><input type="number" className="form-input" value={editing.order} onChange={e => setEditing({ ...editing, order: e.target.value })} /></div>
                                    </div>
                                    <label className="form-check">
                                        <input type="checkbox" checked={editing.active !== false} onChange={e => setEditing({ ...editing, active: e.target.checked })} />
                                        <span>Banner Ativo no Site</span>
                                    </label>
                                </>
                            )}
                            {formType === 'page' && (
                                <>
                                    <div className="form-group"><label className="form-label">Título *</label><input type="text" className="form-input" value={editing.title} onChange={e => setEditing({ ...editing, title: e.target.value })} /></div>
                                    <div className="form-group"><label className="form-label">URL Slug (vazio = automático)</label><input type="text" className="form-input" value={editing.slug || ''} onChange={e => setEditing({ ...editing, slug: e.target.value })} /></div>
                                    <div className="form-group"><label className="form-label">Conteúdo (Pode usar HTML/Markdown se suportado)</label><textarea className="form-textarea" value={editing.content} onChange={e => setEditing({ ...editing, content: e.target.value })} style={{ minHeight: 200 }} /></div>
                                </>
                            )}
                            {formType === 'faq' && (
                                <>
                                    <div className="form-group"><label className="form-label">Pergunta *</label><input type="text" className="form-input" value={editing.question || ''} onChange={e => setEditing({ ...editing, question: e.target.value })} /></div>
                                    <div className="form-group"><label className="form-label">Resposta *</label><textarea className="form-textarea" value={editing.answer || ''} onChange={e => setEditing({ ...editing, answer: e.target.value })} style={{ minHeight: 140 }} /></div>
                                    <div className="form-group"><label className="form-label">Ordem</label><input type="number" className="form-input" value={editing.order ?? 1} onChange={e => setEditing({ ...editing, order: e.target.value })} /></div>
                                </>
                            )}
                        </div>
                        <div className="modal-footer"><button className="btn btn-ghost" onClick={() => setShowForm(false)}>Cancelar</button><button className="btn btn-primary" onClick={handleSave} disabled={uploadingMedia}>Salvar</button></div>
                    </div>
                </div>
            )}
        </div>
    );
}
