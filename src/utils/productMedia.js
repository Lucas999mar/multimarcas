import db, { supabase } from '../database/db.js';

export const PRODUCT_PHOTO_COLORS_ID = 'product_photo_colors';

function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
        reader.readAsDataURL(file);
    });
}

function compressProductImage(file, maxWidth = 1200, quality = 0.8) {
    return new Promise((resolve, reject) => {
        if (file.type === 'image/gif' || file.type === 'image/svg+xml') {
            readFileAsDataUrl(file).then(resolve).catch(reject);
            return;
        }
        const objUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            try {
                const scale = img.width > maxWidth ? maxWidth / img.width : 1;
                const w = Math.max(1, Math.round(img.width * scale));
                const h = Math.max(1, Math.round(img.height * scale));
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, w, h);
                const mime = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
                const out = canvas.toDataURL(mime, quality);
                URL.revokeObjectURL(objUrl);
                resolve(out);
            } catch (err) {
                URL.revokeObjectURL(objUrl);
                reject(err);
            }
        };
        img.onerror = () => {
            URL.revokeObjectURL(objUrl);
            readFileAsDataUrl(file).then(resolve).catch(reject);
        };
        img.src = objUrl;
    });
}

export async function uploadProductImageFile(file) {
    if (!file || !file.type?.startsWith('image/')) {
        throw new Error('Selecione um arquivo de imagem válido.');
    }
    if (file.size > 10 * 1024 * 1024) {
        throw new Error('Cada imagem deve ter no máximo 10 MB.');
    }

    if (supabase) {
        try {
            const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
            const fileName = `prod_${Math.random().toString(36).slice(2, 10)}_${Date.now()}.${ext}`;
            const { error } = await supabase.storage.from('products').upload(fileName, file, { upsert: true });
            if (!error) {
                const { data } = supabase.storage.from('products').getPublicUrl(fileName);
                if (data?.publicUrl) return data.publicUrl;
            }
        } catch {
            // Fallback para DataURL comprimido
        }
    }

    const compressed = await compressProductImage(file, 1200, 0.8);
    if (compressed.length > 900000) {
        return compressProductImage(file, 900, 0.72);
    }
    return compressed;
}

export async function loadProductPhotoColorsMap() {
    try {
        const doc = await db.getById('site_content', PRODUCT_PHOTO_COLORS_ID);
        const list = Array.isArray(doc?.items) ? doc.items : [];
        const map = new Map();
        for (const entry of list) {
            if (entry?.product_id && Array.isArray(entry.items)) {
                map.set(String(entry.product_id), entry.items);
            }
        }
        return map;
    } catch {
        return new Map();
    }
}

export async function saveProductPhotoColors(productId, entries = []) {
    if (!productId) return;
    const clean = (entries || [])
        .filter(e => e?.url)
        .map(e => ({ url: String(e.url), color: String(e.color || '').trim() }));

    const existingDoc = await db.getById('site_content', PRODUCT_PHOTO_COLORS_ID);
    const prev = Array.isArray(existingDoc?.items) ? existingDoc.items : [];
    const next = [
        ...prev.filter(it => String(it.product_id) !== String(productId)),
        { product_id: String(productId), items: clean }
    ];

    await db.put('site_content', {
        id: PRODUCT_PHOTO_COLORS_ID,
        type: PRODUCT_PHOTO_COLORS_ID,
        items: next
    });
}
