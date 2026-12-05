import { useState, useEffect, useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import db from '../../database/db';
import { useToast } from '../../contexts/ToastContext';
import { fetchCompanySettings, DEFAULT_COMPANY_SETTINGS } from '../../utils/companySettings';
import {
    LABEL_PRESETS,
    generateEan13,
    resolveProductBarcodeValue,
    renderBarcodeDataUrl,
    printBarcodeLabels,
    downloadBarcodeLabelsPdf
} from '../../utils/barcodeLabels';

export default function AdminLabels() {
    const [searchParams] = useSearchParams();
    const [products, setProducts] = useState([]);
    const [search, setSearch] = useState('');
    const [queue, setQueue] = useState([]);
    const [presetId, setPresetId] = useState('thermal_40x25');
    const [showStore, setShowStore] = useState(true);
    const [showPrice, setShowPrice] = useState(true);
    const [showMeta, setShowMeta] = useState(true);
    const [company, setCompany] = useState(DEFAULT_COMPANY_SETTINGS);
    const toast = useToast();

    useEffect(() => {
        loadAll();
    }, []);

    async function loadAll() {
        const [prods, sett] = await Promise.all([
            db.query('products', p => p.active),
            fetchCompanySettings()
        ]);
        const sorted = prods.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
        setProducts(sorted);
        setCompany(sett || DEFAULT_COMPANY_SETTINGS);

        const preId = searchParams.get('produto');
        if (preId) {
            const target = sorted.find(p => String(p.id) === String(preId));
            if (target) {
                setQueue([{ product: target, copies: Math.max(1, target.stock || 1) }]);
            }
        }
    }

    async function ensureProductBarcode(product) {
        const code = generateEan13();
        try {
            const updated = await db.put('products', { ...product, barcode: code });
            setProducts(prev => prev.map(p => p.id === product.id ? updated : p));
            setQueue(prev => prev.map(item => item.product.id === product.id ? { ...item, product: updated } : item));
            toast.success(`Código de barras ${code} salvo em "${product.name}"!`);
        } catch (err) {
            toast.error('Erro ao salvar código de barras: ' + (err.message || ''));
        }
    }

    function addToQueue(product, copies = 1) {
        setQueue(prev => {
            const exists = prev.find(i => i.product.id === product.id);
            if (exists) {
                return prev.map(i => i.product.id === product.id ? { ...i, copies: i.copies + copies } : i);
            }
            return [...prev, { product, copies: Math.max(1, copies) }];
        });
    }

    function updateCopies(productId, copies) {
        const safe = Math.max(1, Math.min(500, parseInt(copies, 10) || 1));
        setQueue(prev => prev.map(i => i.product.id === productId ? { ...i, copies: safe } : i));
    }

    function removeFromQueue(productId) {
        setQueue(prev => prev.filter(i => i.product.id !== productId));
    }

    const filteredProducts = useMemo(() => {
        const q = search.trim().toLowerCase();
        return products.filter(p =>
            !q ||
            p.name?.toLowerCase().includes(q) ||
            p.barcode?.toLowerCase().includes(q) ||
            p.internal_code?.toLowerCase().includes(q) ||
            p.brand?.toLowerCase().includes(q)
        );
    }, [products, search]);

    const previewItem = queue[0]?.product || filteredProducts[0] || null;
    const previewBarcodeValue = previewItem ? resolveProductBarcodeValue(previewItem) : '';
    const previewImg = useMemo(() => {
        if (!previewBarcodeValue) return '';
        return renderBarcodeDataUrl(previewBarcodeValue, { barHeight: 44, fontSize: 13 });
    }, [previewBarcodeValue]);

    const totalLabels = queue.reduce((s, i) => s + (i.copies || 1), 0);

    function handlePrint() {
        try {
            printBarcodeLabels({
                entries: queue,
                presetId,
                displayOpts: { showStore, showPrice, showMeta },
                companyName: company.name || 'RPM Multimarca'
            });
        } catch (err) {
            toast.error(err.message || 'Erro ao abrir janela de impressão');
        }
    }

    function handleDownloadPdf() {
        try {
            downloadBarcodeLabelsPdf({
                entries: queue,
                presetId,
                displayOpts: { showStore, showPrice, showMeta },
                companyName: company.name || 'RPM Multimarca'
            });
            toast.success('PDF das etiquetas gerado com sucesso!');
        } catch (err) {
            toast.error(err.message || 'Erro ao gerar PDF');
        }
    }

    return (
        <div className="animate-fade">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
                <div>
                    <h1 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: 4 }}>🏷️ Etiquetadora & Código de Barras</h1>
                    <p style={{ fontSize: '0.85rem', color: 'var(--gray-400)', margin: 0 }}>
                        Gere códigos de barras EAN-13 sincronizados com a Venda Balcão e imprima na etiquetadora térmica ou em PDF A4.
                    </p>
                </div>
                <Link to="/admin/pos" className="btn btn-secondary btn-sm">💰 Testar no Balcão (PDV)</Link>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 440px', gap: 20 }} className="cart-layout">
                {/* Coluna Esquerda: Produtos */}
                <div>
                    <input
                        type="text"
                        className="form-input"
                        placeholder="🔍 Buscar produto por nome, código de barras ou código interno..."
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        style={{ marginBottom: 16 }}
                    />

                    <div className="table-wrapper">
                        <table className="table">
                            <thead>
                                <tr>
                                    <th>Produto</th>
                                    <th>Cód. Barras</th>
                                    <th>Preço</th>
                                    <th>Estoque</th>
                                    <th>Ações</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredProducts.map(p => (
                                    <tr key={p.id}>
                                        <td>
                                            <div style={{ fontWeight: 600 }}>{p.name}</div>
                                            <div style={{ fontSize: '0.76rem', color: 'var(--gray-500)' }}>{p.brand || '—'} {p.colors?.length ? `• ${p.colors.join(', ')}` : ''}</div>
                                        </td>
                                        <td>
                                            {p.barcode ? (
                                                <span style={{ fontFamily: 'monospace', fontSize: '0.82rem', color: 'var(--green)' }}>{p.barcode}</span>
                                            ) : (
                                                <button type="button" className="btn btn-secondary btn-sm" onClick={() => ensureProductBarcode(p)}>
                                                    ⚡ Gerar EAN-13
                                                </button>
                                            )}
                                        </td>
                                        <td style={{ fontWeight: 700 }}>R$ {Number(p.promo_price || p.price || 0).toFixed(2)}</td>
                                        <td>{p.stock || 0}</td>
                                        <td>
                                            <div style={{ display: 'flex', gap: 6 }}>
                                                <button type="button" className="btn btn-primary btn-sm" onClick={() => addToQueue(p, 1)}>
                                                    +1 Fila
                                                </button>
                                                {(p.stock || 0) > 1 && (
                                                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => addToQueue(p, p.stock)} title="Adicionar quantidade igual ao estoque">
                                                        +{p.stock} (Est.)
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Coluna Direita: Configuração + Fila + Prévia */}
                <div className="card" style={{ position: 'sticky', top: 80, maxHeight: 'calc(100vh - 110px)', overflow: 'auto' }}>
                    <h3 style={{ fontWeight: 700, marginBottom: 14 }}>🖨️ Fila de Impressão ({totalLabels} etiqueta{totalLabels !== 1 ? 's' : ''})</h3>

                    <div className="form-group">
                        <label className="form-label">Tamanho / Modelo da Etiquetadora</label>
                        <select className="form-select" value={presetId} onChange={e => setPresetId(e.target.value)}>
                            {LABEL_PRESETS.map(pr => (
                                <option key={pr.id} value={pr.id}>{pr.name}</option>
                            ))}
                        </select>
                    </div>

                    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 16, fontSize: '0.84rem' }}>
                        <label className="form-check"><input type="checkbox" checked={showStore} onChange={e => setShowStore(e.target.checked)} /><span>Nome da Loja</span></label>
                        <label className="form-check"><input type="checkbox" checked={showPrice} onChange={e => setShowPrice(e.target.checked)} /><span>Preço</span></label>
                        <label className="form-check"><input type="checkbox" checked={showMeta} onChange={e => setShowMeta(e.target.checked)} /><span>Marca/Cor</span></label>
                    </div>

                    {/* Prévia Real da Etiqueta */}
                    {previewItem && previewImg && (
                        <div style={{ marginBottom: 16 }}>
                            <div style={{ fontSize: '0.78rem', color: 'var(--gray-400)', marginBottom: 6 }}>Pré-visualização ({previewItem.name}):</div>
                            <div style={{ background: '#fff', color: '#000', borderRadius: 10, padding: '10px 12px', textAlign: 'center', border: '1px solid #d1d5db' }}>
                                {showStore && <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase' }}>{company.name || 'RPM Multimarca'}</div>}
                                <div style={{ fontSize: '0.82rem', fontWeight: 700, margin: '2px 0' }}>{previewItem.name}</div>
                                {showMeta && (previewItem.brand || previewItem.colors?.length > 0) && (
                                    <div style={{ fontSize: '0.68rem', color: '#4b5563' }}>
                                        {[previewItem.brand, previewItem.colors?.join('/')].filter(Boolean).join(' • ')}
                                    </div>
                                )}
                                <img src={previewImg} alt="Barcode Preview" style={{ maxWidth: '90%', maxHeight: 72, margin: '4px auto', display: 'block' }} />
                                {showPrice && <div style={{ fontSize: '0.95rem', fontWeight: 900 }}>R$ {Number(previewItem.promo_price || previewItem.price || 0).toFixed(2)}</div>}
                            </div>
                        </div>
                    )}

                    {/* Fila Selecionada */}
                    {queue.length === 0 ? (
                        <p style={{ textAlign: 'center', color: 'var(--gray-500)', padding: 16, fontSize: '0.86rem' }}>
                            Adicione produtos à fila para imprimir ou baixar o PDF.
                        </p>
                    ) : (
                        <div style={{ marginBottom: 16 }}>
                            {queue.map(item => (
                                <div key={item.product.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '8px 0', borderBottom: '1px solid var(--gray-800)', fontSize: '0.84rem' }}>
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                        <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.product.name}</div>
                                        <div style={{ fontSize: '0.73rem', color: 'var(--gray-500)', fontFamily: 'monospace' }}>
                                            {resolveProductBarcodeValue(item.product)}
                                        </div>
                                    </div>
                                    <input
                                        type="number"
                                        min="1"
                                        max="500"
                                        className="form-input"
                                        value={item.copies}
                                        onChange={e => updateCopies(item.product.id, e.target.value)}
                                        style={{ width: 68, padding: '4px 8px', textAlign: 'center' }}
                                    />
                                    <button type="button" className="btn btn-ghost btn-icon-sm" style={{ color: 'var(--red)' }} onClick={() => removeFromQueue(item.product.id)}>✕</button>
                                </div>
                            ))}
                        </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        <button type="button" className="btn btn-primary" onClick={handlePrint} disabled={queue.length === 0}>
                            🖨️ Imprimir
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={handleDownloadPdf} disabled={queue.length === 0}>
                            📄 Baixar PDF
                        </button>
                    </div>
                    {queue.length > 0 && (
                        <button type="button" className="btn btn-ghost btn-sm btn-full" style={{ marginTop: 8 }} onClick={() => setQueue([])}>
                            Limpar Fila
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
