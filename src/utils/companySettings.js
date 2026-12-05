import db from '../database/db.js';

export const DEFAULT_COMPANY_SETTINGS = {
    id: 'company',
    name: 'RPM Multimarca',
    tagline: 'Moda Masculina',
    phone: '',
    whatsapp: '',
    whatsapp_display: '',
    email: '',
    instagram: '@rpmmultimarca',
    instagram_url: '',
    address: '',
    neighborhood: '',
    city: '',
    state: '',
    hours: '',
    hours_detail: [],
    pickup_address: '',
    pickup_hours: ''
};

export const SETTINGS_UPDATED_EVENT = 'rpm-settings-updated';

export async function fetchCompanySettings() {
    try {
        const data = await db.getById('site_settings', 'company');
        return data ? { ...DEFAULT_COMPANY_SETTINGS, ...data } : DEFAULT_COMPANY_SETTINGS;
    } catch {
        return DEFAULT_COMPANY_SETTINGS;
    }
}

export function notifySettingsUpdated(nextSettings) {
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(SETTINGS_UPDATED_EVENT, { detail: nextSettings }));
    }
}

export function buildWhatsAppUrl(settings, message = '') {
    const raw = String(settings?.whatsapp || settings?.whatsapp_display || settings?.phone || '').replace(/\D/g, '');
    if (!raw) return null;
    const normalized = raw.length <= 11 ? `55${raw}` : raw;
    const suffix = message ? `?text=${encodeURIComponent(message)}` : '';
    return `https://wa.me/${normalized}${suffix}`;
}

export function buildInstagramUrl(settings) {
    const rawUrl = settings?.instagram_url?.trim();
    if (rawUrl && /^https?:\/\//i.test(rawUrl)) return rawUrl;
    const handle = settings?.instagram?.trim().replace(/^@/, '');
    if (handle) return `https://instagram.com/${handle}`;
    return null;
}
