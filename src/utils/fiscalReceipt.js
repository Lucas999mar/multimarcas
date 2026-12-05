import { jsPDF } from 'jspdf';
import db from '../database/db.js';
import { DEFAULT_COMPANY_SETTINGS, fetchCompanySettings } from './companySettings.js';
import { formatPaymentMethodLabel } from './paymentConfig.js';
import { renderBarcodeDataUrl } from './barcodeLabels.js';

export const COMPANY_FISCAL_CONTENT_ID = 'company_fiscal';

export const DEFAULT_FISCAL_SETTINGS = {
    razao_social: 'RPM Multimarca LTDA',
    cnpj: '',
    ie: '',
    im: '',
    paper_width_mm: 80,
    receipt_footer: 'Obrigado pela preferência! Trocas em até 30 dias com este comprovante e etiqueta original.'
};

export async function loadFiscalSettings() {
    try {
        const doc = await db.getById('site_content', COMPANY_FISCAL_CONTENT_ID);
        const entry = Array.isArray(doc?.items) && doc.items[0] ? doc.items[0] : {};
        return { ...DEFAULT_FISCAL_SETTINGS, ...entry };
    } catch {
        return { ...DEFAULT_FISCAL_SETTINGS };
    }
}

export async function saveFiscalSettings(data = {}) {
    const clean = {
        razao_social: String(data.razao_social || DEFAULT_FISCAL_SETTINGS.razao_social).trim(),
        cnpj: String(data.cnpj || '').trim(),
        ie: String(data.ie || '').trim(),
        im: String(data.im || '').trim(),
        paper_width_mm: Number(data.paper_width_mm) === 58 ? 58 : 80,
        receipt_footer: String(data.receipt_footer || DEFAULT_FISCAL_SETTINGS.receipt_footer).trim()
    };

    await db.put('site_content', {
        id: COMPANY_FISCAL_CONTENT_ID,
        type: COMPANY_FISCAL_CONTENT_ID,
        items: [clean]
    });
    return clean;
}

function escapeHtml(str = '') {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export async function printCompanyReceipt({
    order,
    items = [],
    company = null,
    fiscal = null,
    widthMm = null
}) {
    if (!order) throw new Error('Pedido não encontrado para emissão do cupom.');
    const [comp, fisc] = await Promise.all([
        company || fetchCompanySettings(),
        fiscal || loadFiscalSettings()
    ]);

    const paperW = Number(widthMm || fisc.paper_width_mm || 80) === 58 ? 58 : 80;
    const companyName = comp?.name || DEFAULT_COMPANY_SETTINGS.name;
    const addressLine = [comp?.address, comp?.neighborhood, comp?.city, comp?.state].filter(Boolean).join(' - ');
    const phoneLine = comp?.whatsapp_display || comp?.phone || '';
    const dateStr = order.created_at ? new Date(order.created_at).toLocaleString('pt-BR') : new Date().toLocaleString('pt-BR');
    const barcodeUrl = renderBarcodeDataUrl(order.number || 'RPM', { barHeight: 34, fontSize: 11, barWidth: 1.5 });

    const itemsRows = (items || []).map(it => {
        const qty = Number(it.quantity || 1);
        const unit = Number(it.price || 0);
        const total = qty * unit;
        return `
          <tr>
            <td colspan="2" class="item-name">${escapeHtml(it.name)} ${it.variation ? `(${escapeHtml(it.variation)})` : ''}</td>
          </tr>
          <tr class="item-sub">
            <td>${qty}x R$ ${unit.toFixed(2)}</td>
            <td style="text-align:right;font-weight:700;">R$ ${total.toFixed(2)}</td>
          </tr>
        `;
    }).join('');

    const html = `
      <!doctype html>
      <html>
      <head>
        <meta charset="utf-8" />
        <title>Cupom ${escapeHtml(order.number)}</title>
        <style>
          @page { size: ${paperW}mm auto; margin: 2mm; }
          body {
            width: ${paperW - 4}mm;
            margin: 0 auto;
            font-family: 'Courier New', Courier, monospace;
            font-size: ${paperW === 58 ? '9.5px' : '11px'};
            color: #000;
            background: #fff;
            line-height: 1.3;
          }
          .center { text-align: center; }
          .divider { border-top: 1px dashed #000; margin: 6px 0; }
          table { width: 100%; border-collapse: collapse; }
          .item-name { padding-top: 3px; font-weight: 700; }
          .item-sub td { padding-bottom: 3px; }
          .row { display: flex; justify-content: space-between; margin: 2px 0; }
          .total { font-size: ${paperW === 58 ? '12px' : '14px'}; font-weight: 900; margin-top: 4px; }
        </style>
      </head>
      <body>
        <div class="center">
          <div style="font-size:13px;font-weight:900;">${escapeHtml(companyName)}</div>
          ${fisc.razao_social ? `<div>${escapeHtml(fisc.razao_social)}</div>` : ''}
          ${fisc.cnpj ? `<div>CNPJ: ${escapeHtml(fisc.cnpj)}</div>` : ''}
          ${fisc.ie ? `<div>IE: ${escapeHtml(fisc.ie)}</div>` : ''}
          ${addressLine ? `<div>${escapeHtml(addressLine)}</div>` : ''}
          ${phoneLine ? `<div>Tel/WhatsApp: ${escapeHtml(phoneLine)}</div>` : ''}
        </div>
        <div class="divider"></div>
        <div class="center" style="font-weight:700;">CUPOM NÃO FISCAL / COMPROVANTE DE VENDA</div>
        <div class="divider"></div>
        <div><strong>Pedido:</strong> ${escapeHtml(order.number)}</div>
        <div><strong>Data:</strong> ${escapeHtml(dateStr)}</div>
        <div><strong>Canal:</strong> ${order.channel === 'pos' ? 'Venda Balcão (PDV)' : 'Loja Online'}</div>
        <div><strong>Cliente:</strong> ${escapeHtml(order.customer_name || 'Consumidor Balcão')}</div>
        ${order.customer_phone ? `<div><strong>Tel:</strong> ${escapeHtml(order.customer_phone)}</div>` : ''}
        <div class="divider"></div>
        <table>${itemsRows || '<tr><td>Itens do pedido</td></tr>'}</table>
        <div class="divider"></div>
        <div class="row"><span>Subtotal:</span><span>R$ ${Number(order.subtotal || order.total || 0).toFixed(2)}</span></div>
        ${Number(order.discount || 0) > 0 ? `<div class="row"><span>Desconto:</span><span>-R$ ${Number(order.discount).toFixed(2)}</span></div>` : ''}
        ${Number(order.shipping_cost || 0) > 0 ? `<div class="row"><span>Frete:</span><span>R$ ${Number(order.shipping_cost).toFixed(2)}</span></div>` : ''}
        <div class="row total"><span>TOTAL PAGO:</span><span>R$ ${Number(order.total || 0).toFixed(2)}</span></div>
        <div class="divider"></div>
        <div><strong>Pagamento:</strong> ${escapeHtml(formatPaymentMethodLabel(order.payment_method))}</div>
        <div><strong>Status:</strong> ${order.payment_status === 'approved' || order.status === 'paid' ? 'APROVADO / PAGO' : escapeHtml(String(order.status || 'PENDENTE').toUpperCase())}</div>
        ${barcodeUrl ? `<div class="center" style="margin-top:8px;"><img src="${barcodeUrl}" alt="${escapeHtml(order.number)}" style="max-width:95%;" /></div>` : ''}
        <div class="divider"></div>
        <div class="center" style="font-size:9px;">${escapeHtml(fisc.receipt_footer || DEFAULT_FISCAL_SETTINGS.receipt_footer)}</div>
        <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };</script>
      </body>
      </html>
    `;

    const win = window.open('', '_blank', 'width=440,height=700');
    if (!win) throw new Error('Permita pop-ups para imprimir o cupom.');
    win.document.write(html);
    win.document.close();
}

export async function downloadCompanyReceiptPdf({
    order,
    items = [],
    company = null,
    fiscal = null,
    widthMm = null
}) {
    if (!order) throw new Error('Pedido não encontrado para gerar PDF do cupom.');
    const [comp, fisc] = await Promise.all([
        company || fetchCompanySettings(),
        fiscal || loadFiscalSettings()
    ]);

    const paperW = Number(widthMm || fisc.paper_width_mm || 80) === 58 ? 58 : 80;
    const estHeight = Math.max(130, 82 + (items?.length || 1) * 11);
    const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: [paperW, estHeight]
    });

    const centerX = paperW / 2;
    const companyName = comp?.name || DEFAULT_COMPANY_SETTINGS.name;
    let y = 6;

    doc.setFont('courier', 'bold');
    doc.setFontSize(10);
    doc.text(String(companyName).slice(0, 32), centerX, y, { align: 'center' });
    y += 4;

    doc.setFont('courier', 'normal');
    doc.setFontSize(7);
    if (fisc.razao_social) {
        doc.text(String(fisc.razao_social).slice(0, 38), centerX, y, { align: 'center' });
        y += 3.2;
    }
    if (fisc.cnpj) {
        doc.text(`CNPJ: ${fisc.cnpj}`, centerX, y, { align: 'center' });
        y += 3.2;
    }
    if (comp?.address) {
        const addrLines = doc.splitTextToSize(String(comp.address), paperW - 6).slice(0, 2);
        doc.text(addrLines, centerX, y, { align: 'center' });
        y += addrLines.length * 3;
    }

    doc.line(3, y, paperW - 3, y);
    y += 3.5;

    doc.setFont('courier', 'bold');
    doc.setFontSize(7.5);
    doc.text('COMPROVANTE DE VENDA / CUPOM', centerX, y, { align: 'center' });
    y += 3.5;
    doc.line(3, y, paperW - 3, y);
    y += 4;

    doc.setFont('courier', 'normal');
    doc.setFontSize(7);
    doc.text(`Pedido: ${order.number}`, 3, y); y += 3.3;
    doc.text(`Data: ${new Date(order.created_at || Date.now()).toLocaleString('pt-BR')}`, 3, y); y += 3.3;
    doc.text(`Cliente: ${String(order.customer_name || 'Consumidor Balcão').slice(0, 28)}`, 3, y); y += 4;

    doc.line(3, y, paperW - 3, y);
    y += 3.5;

    for (const it of (items || [])) {
        const qty = Number(it.quantity || 1);
        const unit = Number(it.price || 0);
        doc.setFont('courier', 'bold');
        doc.text(String(it.name || '').slice(0, 34), 3, y);
        y += 3.2;
        doc.setFont('courier', 'normal');
        doc.text(`${qty}x R$ ${unit.toFixed(2)}`, 3, y);
        doc.text(`R$ ${(qty * unit).toFixed(2)}`, paperW - 3, y, { align: 'right' });
        y += 3.8;
    }

    doc.line(3, y, paperW - 3, y);
    y += 4;

    doc.setFont('courier', 'normal');
    doc.text('Subtotal:', 3, y);
    doc.text(`R$ ${Number(order.subtotal || order.total || 0).toFixed(2)}`, paperW - 3, y, { align: 'right' });
    y += 3.5;

    if (Number(order.discount || 0) > 0) {
        doc.text('Desconto:', 3, y);
        doc.text(`-R$ ${Number(order.discount).toFixed(2)}`, paperW - 3, y, { align: 'right' });
        y += 3.5;
    }

    doc.setFont('courier', 'bold');
    doc.setFontSize(9);
    doc.text('TOTAL:', 3, y);
    doc.text(`R$ ${Number(order.total || 0).toFixed(2)}`, paperW - 3, y, { align: 'right' });
    y += 4.5;

    doc.setFont('courier', 'normal');
    doc.setFontSize(7);
    doc.text(`Pag: ${formatPaymentMethodLabel(order.payment_method)}`, 3, y);
    y += 4;

    const barcodeUrl = renderBarcodeDataUrl(order.number || 'RPM', { barHeight: 34, fontSize: 11, barWidth: 1.5 });
    if (barcodeUrl) {
        doc.addImage(barcodeUrl, 'PNG', 8, y, paperW - 16, 12);
        y += 14;
    }

    const footerLines = doc.splitTextToSize(String(fisc.receipt_footer || DEFAULT_FISCAL_SETTINGS.receipt_footer), paperW - 6).slice(0, 3);
    doc.setFontSize(6.5);
    doc.text(footerLines, centerX, y, { align: 'center' });

    doc.save(`cupom-${order.number || Date.now()}.pdf`);
}
