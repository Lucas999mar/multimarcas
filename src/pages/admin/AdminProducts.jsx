import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import db from '../../database/db';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { fetchCompanySettings } from '../../utils/companySettings';
import {
    LABEL_PRESETS,
    generateEan13,
    resolveProductBarcodeValue,
    renderBarcodeDataUrl,
    printBarcodeLabels,
    downloadBarcodeLabelsPdf
} from '../../utils/barcodeLabels';
import {
    uploadProductImageFile,
    loadProductPhotoColorsMap,
    saveProductPhotoColors
} from '../../utils/productMedia';

export default function AdminProducts() {
    const [products, setProducts] = useState([]);
    const [categories, setCategories] = useState([]);
    const [photoColorsMap, setPhotoColorsMap] = useState(new Map());
    const [showForm, setShowForm] = useState(false);
    const [editing, setEditing] = useState(null);
    const [pendingPhotoUrl, setPendingPhotoUrl] = useState('');
    const [search, setSearch] = useState('');
    const [uploading, setUploading] = useState(false);
    const [labelModalProduct, setLabelModalProduct] = useState(null);
    const [labelCopies, setLabelCopies] = useState(1);
    const [labelPresetId, setLabelPresetId] = useState('thermal_40x25');
    const [companyName, setCompanyName] = useState('RPM Multimarca');
    const { user } = useAuth();
    const toast = useToast();

    const emptyProduct = {
        name: '', description: '', category_id: '', brand: '', model: '',
        compatibility: [], colors: [], price: 0, cost: 0, promo_price: null,
        stock: 0, min_stock: 5, warranty: '', barcode: '', internal_code: '',
        active: true, featured: false, delivery_available: true, pickup_available: true,
        images: [], photo_entries: [], sales_count: 0
    };

    useEffect(() => { loadAll(); }, []);

    async function loadAll() {
        const [p, c, pcMap, sett] = await Promise.all([
            db.getAll('products'),
            db.query('categories', cat => cat.active),
            loadProductPhotoColorsMap(),
            fetchCompanySettings()
        ]);
        setProducts(p);
        setCategories(c.sort((a, b) => a.order - b.order));
        setPhotoColorsMap(pcMap);
        setCompanyName(sett?.name || 'RPM Multimarca');
    }

    function openEdit(product) {
        const baseImgs = Array.isArray(product.images) && product.images.length > 0
            ? product.images
            : (product.image_url ? [product.image_url] : []);
        const mappedEntries = photoColorsMap.get(String(product.id)) || [];
        const colorByUrl = new Map(mappedEntries.map(e => [e.url, e.color || '']));
        const photoEntries = baseImgs.map(url => ({
            url,
            color: colorByUrl.get(url) || ''
        }));

        setPendingPhotoUrl('');
        setEditing({
            ...product,
            colors: product.colors || [],
            compatibility: product.compatibility || [],
            images: baseImgs,
            photo_entries: photoEntries
        });
        setShowForm(true);
    }

    function openNew() {
        setPendingPhotoUrl('');
        setEditing({ ...emptyProduct });
        setShowForm(true);
    }

    async function handleImagesUpload(e) {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (files.length === 0) return;

        setUploading(true);
        try {
            const added = [];
            for (const file of files) {
                const url = await uploadProductImageFile(file);
                if (url) added.push({ url, color: '' });
            }
            if (added.length > 0) {
                setEditing(prev => {
                    const nextEntries = [...(prev.photo_entries || []), ...added];
                    return {
                        ...prev,
                        photo_entries: nextEntries,
                        images: nextEntries.map(pe => pe.url)
                    };
                });
                toast.success(`${added.length} foto(s) adicionada(s)!`);
            }
        } catch (error) {
            console.error('Erro geral no upload', error);
            toast.error(error.message || 'Erro ao processar imagem(ns).');
        } finally {
            setUploading(false);
        }
    }

    function addPendingUrlPhoto() {
        const clean = pendingPhotoUrl.trim();
        if (!clean) return;
        setEditing(prev => {
            const nextEntries = [...(prev.photo_entries || []), { url: clean, color: '' }];
            return {
                ...prev,
                photo_entries: nextEntries,
                images: nextEntries.map(pe => pe.url)
            };
        });
        setPendingPhotoUrl('');
    }

    function updatePhotoColor(index, colorVal) {
        setEditing(prev => {
            const nextEntries = (prev.photo_entries || []).map((pe, idx) =>
                idx === index ? { ...pe, color: colorVal } : pe
            );
            return { ...prev, photo_entries: nextEntries };
        });
    }

    function movePhoto(index, delta) {
        setEditing(prev => {
            const nextEntries = [...(prev.photo_entries || [])];
            const target = index + delta;
            if (target < 0 || target >= nextEntries.length) return prev;
            const tmp = nextEntries[index];
            nextEntries[index] = nextEntries[target];
            nextEntries[target] = tmp;
            return {
                ...prev,
                photo_entries: nextEntries,
                images: nextEntries.map(pe => pe.url)
            };
        });
    }

    function removePhoto(index) {
        setEditing(prev => {
            const nextEntries = (prev.photo_entries || []).filter((_, idx) => idx !== index);
            return {
                ...prev,
                photo_entries: nextEntries,
                images: nextEntries.map(pe => pe.url)
            };
        });
    }

    async function handleSave() {
        if (!editing.name) { toast.error('Nome é obrigatório'); return; }

        try {
            const baseSlug = editing.name
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-|-$/g, '') || `prod-${Date.now()}`;
            const slug = editing.id
                ? (editing.slug || baseSlug)
                : (products.some(p => p.slug === baseSlug) ? `${baseSlug}-${Date.now().toString(36)}` : baseSlug);

            let finalEntries = [...(editing.photo_entries || [])];
            if (pendingPhotoUrl.trim()) {
                finalEntries.push({ url: pendingPhotoUrl.trim(), color: '' });
            }
            const finalImages = finalEntries.map(pe => pe.url).filter(Boolean);

            // Mescla cores marcadas nas fotos dentro de colors[] para facilitar filtro/seleção do cliente
            const mergedColors = Array.from(new Set([
                ...(Array.isArray(editing.colors) ? editing.colors : []),
                ...finalEntries.map(pe => (pe.color || '').trim()).filter(Boolean)
            ]));

            const data = {
                ...editing,
                slug,
                images: finalImages,
                colors: mergedColors,
                category_id: editing.category_id || null,
                price: parseFloat(editing.price) || 0,
                cost: parseFloat(editing.cost) || 0,
                stock: parseInt(editing.stock, 10) || 0,
                min_stock: parseInt(editing.min_stock, 10) || 5,
                promo_price: editing.promo_price ? parseFloat(editing.promo_price) : null
            };

            if (!data.id) delete data.id;
            delete data.image_url;
            delete data.photo_entries;

            const payloadString = JSON.stringify(data);
            if (payloadString.length > 4800000) {
                toast.error('As imagens escolhidas ficaram muito pesadas para o banco. Reduza a quantidade ou use URLs.');
                return;
            }

            const savedProduct = await db.put('products', data);
            await saveProductPhotoColors(savedProduct.id, finalEntries).catch(() => {});

            try {
                await db.put('audit_log', {
                    user_id: user?.id || null,
                    action: editing.id ? 'product_updated' : 'product_created',
                    entity_type: 'product',
                    entity_id: String(savedProduct?.id || data.id || 'new'),
                    details: `Produto: ${data.name}`
                });
            } catch { /* ignore audit error */ }

            toast.success(editing.id ? 'Produto atualizado!' : 'Produto criado!');
            setPendingPhotoUrl('');
            setShowForm(false);
            loadAll();
        } catch (error) {
            console.error('Erro ao salvar produto:', error);
            const msg = error.message || error.details || JSON.stringify(error);
            toast.error(`Falha no Banco: ${msg}`);
        }
    }

    async function toggleActive(p) {
        await db.put('products', { ...p, active: !p.active });
        toast.success(p.active ? 'Produto desativado' : 'Produto ativado');
        loadAll();
    }

    async function ensureBarcodeBeforeLabel(prod) {
        if (prod.barcode) return prod;
        const code = generateEan13();
        const updated = await db.put('products', { ...prod, barcode: code });
        setProducts(prev => prev.map(x => x.id === prod.id ? updated : x));
        setLabelModalProduct(updated);
        toast.success(`Código de barras ${code} gerado e salvo!`);
        return updated;
    }

    const filtered = products.filter(p =>
        !search ||
        p.name?.toLowerCase().includes(search.toLowerCase()) ||
        p.brand?.toLowerCase().includes(search.toLowerCase()) ||
        p.barcode?.toLowerCase().includes(search.toLowerCase()) ||
        p.internal_code?.toLowerCase().includes(search.toLowerCase())
    );

    return (
        <div className="animate-fade">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
                <h1 style={{ fontSize: '1.5rem', fontWeight: 800 }}>📦 Produtos ({products.length})</h1>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input type="text" className="form-input" placeholder="Buscar por nome ou código..." value={search} onChange={e => setSearch(e.target.value)} style={{ width: 220 }} />
                    <Link to="/admin/etiquetadora" className="btn btn-secondary">🏷️ Etiquetadora</Link>
                    <button className="btn btn-primary" onClick={openNew}>+ Novo Produto</button>
                </div>
            </div>

            {/* Products Table */}
            <div className="table-wrapper">
                <table className="table">
                    <thead>
                        <tr>
                            <th style={{ width: 70 }}>Imagem</th>
                            <th>Produto</th>
                            <th>Categoria</th>
                            <th>Preço</th>
                            <th>Promoção</th>
                            <th>Estoque</th>
                            <th>Vendas</th>
                            <th>Status</th>
                            <th>Ações</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filtered.map(p => {
                            const cat = categories.find(c => c.id === p.category_id);
                            const thumb = p.images?.[0] || p.image_url || '';
                            const photoCount = p.images?.length || (thumb ? 1 : 0);
                            return (
                                <tr key={p.id}>
                                    <td>
                                        {thumb ? (
                                            <div style={{ position: 'relative', width: 48, height: 48 }}>
                                                <img src={thumb} alt={p.name} style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 8 }} />
                                                {photoCount > 1 && (
                                                    <span style={{ position: 'absolute', bottom: 1, right: 1, background: 'rgba(0,0,0,0.8)', color: '#fff', fontSize: '0.65rem', fontWeight: 700, padding: '1px 4px', borderRadius: 5 }}>
                                                        +{photoCount}
                                                    </span>
                                                )}
                                            </div>
                                        ) : (
                                            <div style={{ width: 48, height: 48, background: 'var(--gray-800)', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem' }}>📦</div>
                                        )}
                                    </td>
                                    <td>
                                        <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{p.name}</div>
                                        <div style={{ fontSize: '0.78rem', color: 'var(--gray-500)' }}>
                                            {p.brand || 'Sem marca'} {p.barcode ? `| EAN: ${p.barcode}` : (p.internal_code ? `| ${p.internal_code}` : '')}
                                        </div>
                                    </td>
                                    <td style={{ fontSize: '0.85rem' }}>{cat?.name || '—'}</td>
                                    <td style={{ fontWeight: 600 }}>R$ {p.price?.toFixed(2)}</td>
                                    <td>{p.promo_price ? <span style={{ color: 'var(--green)', fontWeight: 600 }}>R$ {p.promo_price.toFixed(2)}</span> : '—'}</td>
                                    <td><span style={{ color: p.stock <= (p.min_stock || 5) ? 'var(--red)' : 'var(--green)', fontWeight: 600 }}>{p.stock}</span></td>
                                    <td>{p.sales_count || 0}</td>
                                    <td>
                                        <span className={`badge ${p.active ? 'badge-green' : 'badge-gray'}`}>
                                            {p.active ? 'Ativo' : 'Inativo'}
                                        </span>
                                    </td>
                                    <td>
                                        <div style={{ display: 'flex', gap: 4 }}>
                                            <button className="btn btn-ghost btn-icon-sm" onClick={() => openEdit(p)} title="Editar">✏️</button>
                                            <button
                                                className="btn btn-ghost btn-icon-sm"
                                                onClick={() => {
                                                    setLabelModalProduct(p);
                                                    setLabelCopies(Math.max(1, p.stock || 1));
                                                }}
                                                title="Imprimir / PDF Etiqueta Código de Barras"
                                            >
                                                🏷️
                                            </button>
                                            <button className="btn btn-ghost btn-icon-sm" onClick={() => toggleActive(p)} title={p.active ? 'Desativar' : 'Ativar'}>{p.active ? '🚫' : '✅'}</button>
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {/* Modal Rápido da Etiquetadora ao lado do Produto */}
            {labelModalProduct && (
                <div className="modal-overlay" onClick={() => setLabelModalProduct(null)}>
                    <div className="modal" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3 className="modal-title">🏷️ Etiqueta — {labelModalProduct.name}</h3>
                            <button className="modal-close" onClick={() => setLabelModalProduct(null)}>✕</button>
                        </div>
                        <div className="modal-body">
                            {!labelModalProduct.barcode && (
                                <div style={{ marginBottom: 14, padding: 12, borderRadius: 10, background: 'rgba(234,179,8,0.1)', border: '1px solid rgba(234,179,8,0.35)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                                    <span style={{ fontSize: '0.82rem', color: 'var(--yellow)' }}>Produto sem EAN-13 cadastrado.</span>
                                    <button type="button" className="btn btn-primary btn-sm" onClick={() => ensureBarcodeBeforeLabel(labelModalProduct)}>
                                        ⚡ Gerar & Salvar EAN-13
                                    </button>
                                </div>
                            )}

                            <div className="form-row">
                                <div className="form-group">
                                    <label className="form-label">Modelo da Etiqueta</label>
                                    <select className="form-select" value={labelPresetId} onChange={e => setLabelPresetId(e.target.value)}>
                                        {LABEL_PRESETS.map(pr => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
                                    </select>
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Qtd. Etiquetas</label>
                                    <input type="number" min="1" max="500" className="form-input" value={labelCopies} onChange={e => setLabelCopies(Math.max(1, parseInt(e.target.value, 10) || 1))} />
                                </div>
                            </div>

                            <div style={{ background: '#fff', color: '#000', borderRadius: 10, padding: 12, textAlign: 'center', marginBottom: 16 }}>
                                <div style={{ fontSize: '0.7rem', fontWeight: 800 }}>{companyName.toUpperCase()}</div>
                                <div style={{ fontSize: '0.85rem', fontWeight: 700 }}>{labelModalProduct.name}</div>
                                <img
                                    src={renderBarcodeDataUrl(resolveProductBarcodeValue(labelModalProduct), { barHeight: 42 })}
                                    alt="Barcode"
                                    style={{ maxWidth: '85%', maxHeight: 70, margin: '4px auto', display: 'block' }}
                                />
                                <div style={{ fontSize: '0.95rem', fontWeight: 900 }}>
                                    R$ {Number(labelModalProduct.promo_price || labelModalProduct.price || 0).toFixed(2)}
                                </div>
                            </div>

                            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                                <button
                                    type="button"
                                    className="btn btn-primary"
                                    style={{ flex: 1 }}
                                    onClick={() => {
                                        try {
                                            printBarcodeLabels({
                                                entries: [{ product: labelModalProduct, copies: labelCopies }],
                                                presetId: labelPresetId,
                                                companyName
                                            });
                                        } catch (err) { toast.error(err.message); }
                                    }}
                                >
                                    🖨️ Imprimir na Etiquetadora
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-secondary"
                                    style={{ flex: 1 }}
                                    onClick={() => {
                                        try {
                                            downloadBarcodeLabelsPdf({
                                                entries: [{ product: labelModalProduct, copies: labelCopies }],
                                                presetId: labelPresetId,
                                                companyName
                                            });
                                            toast.success('PDF das etiquetas baixado!');
                                        } catch (err) { toast.error(err.message); }
                                    }}
                                >
                                    📄 Baixar PDF
                                </button>
                            </div>
                        </div>
                        <div className="modal-footer">
                            <Link to={`/admin/etiquetadora?produto=${labelModalProduct.id}`} className="btn btn-ghost btn-sm">
                                Abrir Etiquetadora Completa →
                            </Link>
                            <button type="button" className="btn btn-ghost" onClick={() => setLabelModalProduct(null)}>Fechar</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Form Modal Produto */}
            {showForm && editing && (
                <div className="modal-overlay" onClick={() => setShowForm(false)}>
                    <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3 className="modal-title">{editing.id ? 'Editar Produto' : 'Novo Produto'}</h3>
                            <button className="modal-close" onClick={() => setShowForm(false)}>✕</button>
                        </div>
                        <div className="modal-body">
                            <div className="form-row">
                                <div className="form-group"><label className="form-label">Nome *</label>
                                    <input type="text" className="form-input" value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} />
                                </div>
                                <div className="form-group"><label className="form-label">Marca</label>
                                    <input type="text" className="form-input" value={editing.brand} onChange={e => setEditing({ ...editing, brand: e.target.value })} />
                                </div>
                            </div>

                            {/* Galeria de Múltiplas Fotos por Cor */}
                            <div style={{ border: '1px solid var(--gray-800)', background: 'rgba(255,255,255,0.02)', borderRadius: 12, padding: 14, marginBottom: 16 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                                    <div>
                                        <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>📸 Galeria de Fotos do Produto (Outras Cores e Ângulos)</div>
                                        <div style={{ fontSize: '0.76rem', color: 'var(--gray-400)' }}>
                                            Envie várias fotos do mesmo modelo e vincule a cor de cada foto para o cliente alternar na loja.
                                        </div>
                                    </div>
                                    <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer', whiteSpace: 'nowrap' }}>
                                        {uploading ? '⏳ Enviando...' : '📷 Adicionar Fotos'}
                                        <input type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={handleImagesUpload} disabled={uploading} />
                                    </label>
                                </div>

                                <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                                    <input
                                        type="text"
                                        className="form-input"
                                        placeholder="Ou cole a URL da foto (https://...)"
                                        value={pendingPhotoUrl}
                                        onChange={e => setPendingPhotoUrl(e.target.value)}
                                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addPendingUrlPhoto(); } }}
                                    />
                                    <button type="button" className="btn btn-secondary btn-sm" onClick={addPendingUrlPhoto}>+ Adicionar URL</button>
                                </div>

                                {editing.photo_entries?.length > 0 ? (
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(165px, 1fr))', gap: 10 }}>
                                        {editing.photo_entries.map((entry, idx) => (
                                            <div key={`${idx}-${entry.url.slice(0, 20)}`} style={{ background: 'var(--black-card)', border: '1px solid var(--gray-800)', borderRadius: 10, padding: 8 }}>
                                                <div style={{ position: 'relative', height: 100, borderRadius: 6, overflow: 'hidden', background: '#0a0a0a', marginBottom: 6 }}>
                                                    <img src={entry.url} alt={`Foto ${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                                    {idx === 0 && (
                                                        <span style={{ position: 'absolute', top: 4, left: 4, background: 'rgba(34,197,94,0.9)', color: '#000', fontSize: '0.65rem', fontWeight: 800, padding: '2px 6px', borderRadius: 5 }}>
                                                            ★ Capa
                                                        </span>
                                                    )}
                                                </div>
                                                <input
                                                    type="text"
                                                    className="form-input"
                                                    placeholder="Cor desta foto (ex: Azul)"
                                                    value={entry.color || ''}
                                                    onChange={e => updatePhotoColor(idx, e.target.value)}
                                                    style={{ padding: '4px 8px', fontSize: '0.78rem', marginBottom: 6 }}
                                                />
                                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 4 }}>
                                                    <button type="button" className="btn btn-ghost btn-icon-sm" disabled={idx === 0} onClick={() => movePhoto(idx, -1)} title="Mover p/ esquerda">◀</button>
                                                    <button type="button" className="btn btn-ghost btn-icon-sm" disabled={idx === editing.photo_entries.length - 1} onClick={() => movePhoto(idx, 1)} title="Mover p/ direita">▶</button>
                                                    <button type="button" className="btn btn-ghost btn-icon-sm" style={{ color: 'var(--red)' }} onClick={() => removePhoto(idx)} title="Remover foto">✕</button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p style={{ fontSize: '0.82rem', color: 'var(--gray-500)', textAlign: 'center', margin: '8px 0' }}>
                                        Nenhuma foto adicionada. Você pode enviar várias imagens de cores diferentes.
                                    </p>
                                )}
                            </div>

                            <div className="form-group"><label className="form-label">Descrição</label>
                                <textarea className="form-textarea" value={editing.description} onChange={e => setEditing({ ...editing, description: e.target.value })} />
                            </div>
                            <div className="form-row">
                                <div className="form-group"><label className="form-label">Categoria</label>
                                    <select className="form-select" value={editing.category_id} onChange={e => setEditing({ ...editing, category_id: e.target.value })}>
                                        <option value="">Selecione...</option>
                                        {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                    </select>
                                </div>
                                <div className="form-group"><label className="form-label">Modelo</label>
                                    <input type="text" className="form-input" value={editing.model} onChange={e => setEditing({ ...editing, model: e.target.value })} />
                                </div>
                            </div>
                            <div className="form-row">
                                <div className="form-group"><label className="form-label">Custo (R$)</label>
                                    <input type="number" step="0.01" className="form-input" value={editing.cost} onChange={e => setEditing({ ...editing, cost: e.target.value })} />
                                </div>
                                <div className="form-group"><label className="form-label">Preço (R$) *</label>
                                    <input type="number" step="0.01" className="form-input" value={editing.price} onChange={e => setEditing({ ...editing, price: e.target.value })} />
                                </div>
                                <div className="form-group"><label className="form-label">Preço Promocional</label>
                                    <input type="number" step="0.01" className="form-input" value={editing.promo_price || ''} onChange={e => setEditing({ ...editing, promo_price: e.target.value })} />
                                </div>
                            </div>
                            {editing.cost > 0 && editing.price > 0 && (
                                <p style={{ fontSize: '0.85rem', color: 'var(--green)', marginBottom: 16 }}>
                                    💰 Margem de Lucro: {((1 - editing.cost / editing.price) * 100).toFixed(1)}% | Lucro: R$ {(editing.price - editing.cost).toFixed(2)}
                                </p>
                            )}
                            <div className="form-row">
                                <div className="form-group"><label className="form-label">Estoque</label>
                                    <input type="number" className="form-input" value={editing.stock} onChange={e => setEditing({ ...editing, stock: e.target.value })} />
                                </div>
                                <div className="form-group"><label className="form-label">Estoque Mínimo</label>
                                    <input type="number" className="form-input" value={editing.min_stock} onChange={e => setEditing({ ...editing, min_stock: e.target.value })} />
                                </div>
                                <div className="form-group"><label className="form-label">Garantia</label>
                                    <input type="text" className="form-input" value={editing.warranty} onChange={e => setEditing({ ...editing, warranty: e.target.value })} />
                                </div>
                            </div>
                            <div className="form-row">
                                <div className="form-group"><label className="form-label">Cód. Interno</label>
                                    <input type="text" className="form-input" value={editing.internal_code} onChange={e => setEditing({ ...editing, internal_code: e.target.value })} />
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Cód. Barras (EAN-13)</label>
                                    <div style={{ display: 'flex', gap: 8 }}>
                                        <input type="text" className="form-input" value={editing.barcode} onChange={e => setEditing({ ...editing, barcode: e.target.value })} />
                                        <button type="button" className="btn btn-secondary btn-sm" style={{ whiteSpace: 'nowrap' }} onClick={() => setEditing({ ...editing, barcode: generateEan13() })}>
                                            ⚡ Gerar
                                        </button>
                                    </div>
                                </div>
                            </div>
                            <div className="form-group"><label className="form-label">Cores (separadas por vírgula)</label>
                                <input type="text" className="form-input" value={editing.colors?.join(', ')} onChange={e => setEditing({ ...editing, colors: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })} />
                            </div>
                            <div className="form-group"><label className="form-label">Tamanhos / Compatibilidade (separados por vírgula)</label>
                                <input type="text" className="form-input" value={editing.compatibility?.join(', ')} onChange={e => setEditing({ ...editing, compatibility: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })} />
                            </div>
                            <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                                <label className="form-check"><input type="checkbox" checked={editing.active} onChange={e => setEditing({ ...editing, active: e.target.checked })} /><span>Ativo</span></label>
                                <label className="form-check"><input type="checkbox" checked={editing.featured} onChange={e => setEditing({ ...editing, featured: e.target.checked })} /><span>Destaque</span></label>
                                <label className="form-check"><input type="checkbox" checked={editing.delivery_available} onChange={e => setEditing({ ...editing, delivery_available: e.target.checked })} /><span>Entrega</span></label>
                                <label className="form-check"><input type="checkbox" checked={editing.pickup_available} onChange={e => setEditing({ ...editing, pickup_available: e.target.checked })} /><span>Retirada</span></label>
                            </div>
                        </div>
                        <div className="modal-footer">
                            <button className="btn btn-ghost" onClick={() => setShowForm(false)}>Cancelar</button>
                            <button className="btn btn-primary" onClick={handleSave} disabled={uploading}>Salvar Produto</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
