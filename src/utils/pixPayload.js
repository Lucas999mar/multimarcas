import QRCode from 'qrcode';

function stripAccents(str = '') {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9\s.\-/]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function tlv(id, value) {
    const val = String(value ?? '');
    const len = String(val.length).padStart(2, '0');
    return `${id}${len}${val}`;
}

function crc16Ccitt(payload) {
    let crc = 0xFFFF;
    for (let i = 0; i < payload.length; i += 1) {
        crc ^= payload.charCodeAt(i) << 8;
        for (let bit = 0; bit < 8; bit += 1) {
            if ((crc & 0x8000) !== 0) {
                crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
            } else {
                crc = (crc << 1) & 0xFFFF;
            }
        }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function normalizePixKey(rawKey = '', pixType = 'AUTO') {
    const trimmed = String(rawKey || '').trim();
    if (!trimmed) return '';

    const type = String(pixType || 'AUTO').toUpperCase();
    if (type === 'EMAIL' || trimmed.includes('@')) {
        return trimmed.toLowerCase();
    }
    if (type === 'RANDOM' || type === 'EVP' || /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(trimmed)) {
        return trimmed;
    }
    if (type === 'PHONE' || trimmed.startsWith('+')) {
        const digits = trimmed.replace(/\D/g, '');
        if (!digits) return trimmed;
        return digits.startsWith('55') && digits.length >= 12 ? `+${digits}` : `+55${digits}`;
    }
    if (type === 'CPF' || type === 'CNPJ') {
        return trimmed.replace(/\D/g, '');
    }

    // Auto detection for un-typed formatted CPF/CNPJ
    const digitsOnly = trimmed.replace(/\D/g, '');
    if (/^[\d.\-/]+$/.test(trimmed) && (digitsOnly.length === 11 || digitsOnly.length === 14)) {
        return digitsOnly;
    }
    if (/^\(\d{2}\)\s?\d{4,5}-?\d{4}$/.test(trimmed)) {
        return digitsOnly.startsWith('55') ? `+${digitsOnly}` : `+55${digitsOnly}`;
    }
    return trimmed;
}

export function detectPixType(rawKey = '') {
    const trimmed = String(rawKey || '').trim();
    if (!trimmed) return 'CNPJ';
    if (trimmed.includes('@')) return 'EMAIL';
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(trimmed)) return 'RANDOM';
    if (trimmed.startsWith('+') || /^\(\d{2}\)/.test(trimmed)) return 'PHONE';
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length === 14) return 'CNPJ';
    if (digits.length === 11) return 'CPF';
    return 'RANDOM';
}

export function buildPixBrCode({
    pixKey = '',
    pixType = 'AUTO',
    merchantName = 'RPM MULTIMARCA',
    merchantCity = 'MACAE',
    amount = 0,
    txid = '***'
} = {}) {
    const key = normalizePixKey(pixKey, pixType);
    if (!key) return '';

    const cleanName = (stripAccents(merchantName) || 'RPM MULTIMARCA').toUpperCase().slice(0, 25);
    const cleanCity = (stripAccents(merchantCity) || 'BRASIL').toUpperCase().slice(0, 15);
    const cleanTxid = (String(txid || '***').replace(/[^a-zA-Z0-9]/g, '').slice(0, 25)) || '***';
    const numericAmount = Number(amount);

    const gui = tlv('00', 'br.gov.bcb.pix');
    const keyField = tlv('01', key);
    const merchantAccountInfo = tlv('26', `${gui}${keyField}`);

    const parts = [
        tlv('00', '01'),
        merchantAccountInfo,
        tlv('52', '0000'),
        tlv('53', '986'),
        numericAmount > 0 ? tlv('54', numericAmount.toFixed(2)) : '',
        tlv('58', 'BR'),
        tlv('59', cleanName),
        tlv('60', cleanCity),
        tlv('62', tlv('05', cleanTxid)),
        '6304'
    ];

    const body = parts.join('');
    return `${body}${crc16Ccitt(body)}`;
}

export async function generateQrDataUrl(content, width = 220) {
    if (!content) return '';
    return QRCode.toDataURL(String(content), {
        width,
        margin: 1,
        color: {
            dark: '#000000',
            light: '#ffffff'
        }
    });
}
