import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';

export const LABEL_PRESETS = [
    { id: 'thermal_40x25', name: 'Térmica 40x25 mm (Padrão Roupas/Argox/Elgin)', kind: 'thermal', widthMm: 40, heightMm: 25 },
    { id: 'thermal_50x30', name: 'Térmica 50x30 mm (Média)', kind: 'thermal', widthMm: 50, heightMm: 30 },
    { id: 'thermal_60x40', name: 'Térmica 60x40 mm (Grande)', kind: 'thermal', widthMm: 60, heightMm: 40 },
    { id: 'thermal_80x40', name: 'Térmica 80x40 mm (Gôndola)', kind: 'thermal', widthMm: 80, heightMm: 40 },
    { id: 'a4_3x10', name: 'Folha A4 (3 colunas x 10 linhas = 30 etiquetas)', kind: 'a4', widthMm: 63.5, heightMm: 27, cols: 3, rows: 10, marginX: 7, marginY: 12, gapX: 2.5, gapY: 0 }
];

export function isValidEan13(code = '') {
    const clean = String(code || '').trim();
    if (!/^\d{13}$/.test(clean)) return false;
    let sum = 0;
    for (let i = 0; i < 12; i += 1) {
        const digit = parseInt(clean[i], 10);
        sum += i % 2 === 0 ? digit : digit * 3;
    }
    const check = (10 - (sum % 10)) % 10;
    return check === parseInt(clean[12], 10);
}

export function generateEan13(seedNumber = null) {
    const randomNine = String(seedNumber ?? Math.floor(100000000 + Math.random() * 900000000))
        .replace(/\D/g, '')
        .padStart(9, '0')
        .slice(0, 9);
    const base12 = `789${randomNine}`;
    let sum = 0;
    for (let i = 0; i < 12; i += 1) {
        const digit = parseInt(base12[i], 10);
        sum += i % 2 === 0 ? digit : digit * 3;
    }
    const check = (10 - (sum % 10)) % 10;
    return `${base12}${check}`;
}

export function resolveProductBarcodeValue(product = {}) {
    const raw = String(product.barcode || product.internal_code || '').trim();
    if (raw) return raw;
    return String(product.id || 'RPM0001').replace(/[^a-zA-Z0-9]/g, '').slice(0, 14).toUpperCase();
}

export function renderBarcodeDataUrl(code, opts = {}) {
    const value = String(code || '').trim();
    if (!value || typeof document === 'undefined') return '';

    const canvas = document.createElement('canvas');
    const format = isValidEan13(value) ? 'EAN13' : 'CODE128';
    try {
        JsBarcode(canvas, value, {
            format,
            displayValue: opts.displayValue !== false,
            width: opts.barWidth || 2,
            height: opts.barHeight || 42,
            fontSize: opts.fontSize || 13,
            margin: opts.margin ?? 4,
            background: '#ffffff',
            lineColor: '#000000',
            textMargin: 2
        });
        return canvas.toDataURL('image/png');
    } catch {
        // Fallback para CODE128 se EAN13 falhar por dígito inválido
        JsBarcode(canvas, value, {
            format: 'CODE128',
            displayValue: opts.displayValue !== false,
            width: opts.barWidth || 2,
            height: opts.barHeight || 42,
            fontSize: opts.fontSize || 13,
            margin: opts.margin ?? 4,
            background: '#ffffff',
            lineColor: '#000000',
            textMargin: 2
        });
        return canvas.toDataURL('image/png');
    }
}

export function expandLabelQueue(entries = []) {
    const out = [];
    for (const entry of entries) {
        const qty = Math.max(1, Math.min(500, parseInt(entry.copies || 1, 10) || 1));
        for (let i = 0; i < qty; i += 1) {
            out.push(entry);
        }
    }
    return out;
}

function escapeHtml(str = '') {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function printBarcodeLabels({
    entries = [],
    presetId = 'thermal_40x25',
    displayOpts = {},
    companyName = 'RPM Multimarca'
}) {
    const preset = LABEL_PRESETS.find(p => p.id === presetId) || LABEL_PRESETS[0];
    const flatLabels = expandLabelQueue(entries);
    if (flatLabels.length === 0) throw new Error('Adicione pelo menos 1 produto na fila de impressão.');

    const showStore = displayOpts.showStore !== false;
    const showPrice = displayOpts.showPrice !== false;
    const showMeta = displayOpts.showMeta !== false;

    const barcodeCache = new Map();
    const cardsHtml = flatLabels.map(item => {
        const code = resolveProductBarcodeValue(item.product);
        if (!barcodeCache.has(code)) {
            barcodeCache.set(code, renderBarcodeDataUrl(code, { barHeight: preset.heightMm <= 26 ? 34 : 44, fontSize: 12 }));
        }
        const barcodeImg = barcodeCache.get(code);
        const price = Number(item.product.promo_price || item.product.price || 0);
        const metaParts = [
            item.product.brand || '',
            Array.isArray(item.product.colors) && item.product.colors.length ? item.product.colors.join('/') : ''
        ].filter(Boolean).join(' • ');

        return `
          <div class="label-card">
            ${showStore ? `<div class="lbl-store">${escapeHtml(companyName)}</div>` : ''}
            <div class="lbl-name">${escapeHtml(item.product.name)}</div>
            ${showMeta && metaParts ? `<div class="lbl-meta">${escapeHtml(metaParts)}</div>` : ''}
            <div class="lbl-barcode"><img src="${barcodeImg}" alt="${escapeHtml(code)}" /></div>
            ${showPrice ? `<div class="lbl-price">R$ ${price.toFixed(2)}</div>` : ''}
          </div>
        `;
    }).join('');

    const css = preset.kind === 'thermal'
        ? `
          @page { size: ${preset.widthMm}mm ${preset.heightMm}mm; margin: 0; }
          body { margin: 0; padding: 0; font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff; }
          .sheet { display: block; }
          .label-card {
            width: ${preset.widthMm}mm;
            height: ${preset.heightMm}mm;
            box-sizing: border-box;
            padding: 1.5mm 2mm;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: space-between;
            text-align: center;
            page-break-after: always;
            overflow: hidden;
          }
          .label-card:last-child { page-break-after: auto; }
          .lbl-store { font-size: 6.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; }
          .lbl-name { font-size: ${preset.heightMm >= 35 ? '8.5pt' : '7pt'}; font-weight: 700; line-height: 1.1; max-height: 2.2em; overflow: hidden; }
          .lbl-meta { font-size: 6pt; color: #333; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
          .lbl-barcode img { max-width: 96%; max-height: ${preset.heightMm * 0.45}mm; object-fit: contain; display: block; }
          .lbl-price { font-size: ${preset.heightMm >= 35 ? '10pt' : '8.5pt'}; font-weight: 900; }
        `
        : `
          @page { size: A4 portrait; margin: 10mm 7mm; }
          body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff; }
          .sheet { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2mm 2.5mm; }
          .label-card {
            height: 26mm;
            border: 0.2mm dashed #d1d5db;
            box-sizing: border-box;
            padding: 1.5mm 2mm;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: space-between;
            text-align: center;
            overflow: hidden;
            page-break-inside: avoid;
          }
          .lbl-store { font-size: 6.5pt; font-weight: 700; text-transform: uppercase; }
          .lbl-name { font-size: 7.5pt; font-weight: 700; line-height: 1.1; max-height: 2.2em; overflow: hidden; }
          .lbl-meta { font-size: 6pt; color: #444; }
          .lbl-barcode img { max-width: 94%; max-height: 11.5mm; object-fit: contain; display: block; }
          .lbl-price { font-size: 8.5pt; font-weight: 900; }
        `;

    const win = window.open('', '_blank', 'width=820,height=650');
    if (!win) throw new Error('Permita pop-ups para imprimir as etiquetas.');
    win.document.write(`
      <!doctype html>
      <html>
        <head><meta charset="utf-8" /><title>Etiquetas - ${escapeHtml(companyName)}</title><style>${css}</style></head>
        <body><div class="sheet">${cardsHtml}</div>
          <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };</script>
        </body>
      </html>
    `);
    win.document.close();
}

export function downloadBarcodeLabelsPdf({
    entries = [],
    presetId = 'thermal_40x25',
    displayOpts = {},
    companyName = 'RPM Multimarca'
}) {
    const preset = LABEL_PRESETS.find(p => p.id === presetId) || LABEL_PRESETS[0];
    const flatLabels = expandLabelQueue(entries);
    if (flatLabels.length === 0) throw new Error('Adicione pelo menos 1 produto para baixar o PDF.');

    const showStore = displayOpts.showStore !== false;
    const showPrice = displayOpts.showPrice !== false;
    const showMeta = displayOpts.showMeta !== false;

    const barcodeCache = new Map();
    const getImg = (code) => {
        if (!barcodeCache.has(code)) {
            barcodeCache.set(code, renderBarcodeDataUrl(code, { barHeight: 46, fontSize: 13 }));
        }
        return barcodeCache.get(code);
    };

    if (preset.kind === 'thermal') {
        const w = preset.widthMm;
        const h = preset.heightMm;
        const doc = new jsPDF({
            orientation: w >= h ? 'landscape' : 'portrait',
            unit: 'mm',
            format: [w, h]
        });

        flatLabels.forEach((item, idx) => {
            if (idx > 0) doc.addPage([w, h], w >= h ? 'landscape' : 'portrait');
            const code = resolveProductBarcodeValue(item.product);
            const img = getImg(code);
            const price = Number(item.product.promo_price || item.product.price || 0);
            let y = 2.6;

            if (showStore) {
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(5.5);
                doc.text(String(companyName).toUpperCase().slice(0, 28), w / 2, y, { align: 'center' });
                y += 2.6;
            }

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(w >= 60 ? 8 : 6.8);
            const lines = doc.splitTextToSize(String(item.product.name || ''), w - 4).slice(0, 2);
            doc.text(lines, w / 2, y, { align: 'center' });
            y += lines.length * (w >= 60 ? 3.2 : 2.6);

            if (showMeta) {
                const meta = [item.product.brand, item.product.colors?.[0]].filter(Boolean).join(' • ');
                if (meta) {
                    doc.setFont('helvetica', 'normal');
                    doc.setFontSize(5.2);
                    doc.text(meta.slice(0, 32), w / 2, y, { align: 'center' });
                    y += 2.2;
                }
            }

            const barH = Math.max(7.5, h - y - (showPrice ? 4.2 : 1.5));
            const barW = w - 4;
            doc.addImage(img, 'PNG', 2, y, barW, barH);

            if (showPrice) {
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(w >= 60 ? 9.5 : 8);
                doc.text(`R$ ${price.toFixed(2)}`, w / 2, h - 1.4, { align: 'center' });
            }
        });

        doc.save(`etiquetas-${preset.id}-${Date.now()}.pdf`);
        return;
    }

    // Folha A4 (3 x 10 = 30 etiquetas por página)
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const perPage = preset.cols * preset.rows;

    flatLabels.forEach((item, idx) => {
        if (idx > 0 && idx % perPage === 0) doc.addPage('a4', 'portrait');
        const pos = idx % perPage;
        const col = pos % preset.cols;
        const row = Math.floor(pos / preset.cols);

        const x = preset.marginX + col * (preset.widthMm + preset.gapX);
        const y0 = preset.marginY + row * (preset.heightMm + preset.gapY);

        doc.setDrawColor(210);
        doc.rect(x, y0, preset.widthMm, preset.heightMm);

        const code = resolveProductBarcodeValue(item.product);
        const img = getImg(code);
        const price = Number(item.product.promo_price || item.product.price || 0);
        const centerX = x + preset.widthMm / 2;

        let y = y0 + 3;
        if (showStore) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(5.5);
            doc.text(String(companyName).toUpperCase().slice(0, 30), centerX, y, { align: 'center' });
            y += 2.6;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        const nameLines = doc.splitTextToSize(String(item.product.name || ''), preset.widthMm - 4).slice(0, 2);
        doc.text(nameLines, centerX, y, { align: 'center' });
        y += nameLines.length * 2.6;

        doc.addImage(img, 'PNG', x + 3, y, preset.widthMm - 6, 11.5);

        if (showPrice) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.5);
            doc.text(`R$ ${price.toFixed(2)}`, centerX, y0 + preset.heightMm - 1.6, { align: 'center' });
        }
    });

    doc.save(`etiquetas-a4-${Date.now()}.pdf`);
}
