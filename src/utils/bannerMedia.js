import db, { supabase } from '../database/db.js';

export const BANNERS_MEDIA_CONTENT_ID = 'banners_media';

const STORAGE_BUCKETS = ['banners', 'products', 'public'];
const MAX_VIDEO_BASE64_BYTES = 2.8 * 1024 * 1024; // ~2.8 MB raw (~3.7 MB JSON)

async function tryStorageUpload(file, prefix = 'banner') {
    if (!supabase) return null;
    const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
    const path = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}.${ext}`;

    for (const bucket of STORAGE_BUCKETS) {
        try {
            const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert: true });
            if (!error) {
                const { data } = supabase.storage.from(bucket).getPublicUrl(path);
                if (data?.publicUrl) return data.publicUrl;
            }
        } catch {
            // Try next bucket or fallback
        }
    }
    return null;
}

function readAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Falha ao ler o arquivo selecionado.'));
        reader.readAsDataURL(file);
    });
}

function compressImageToDataUrl(file, maxWidth = 1600, quality = 0.82) {
    return new Promise((resolve, reject) => {
        if (file.type === 'image/gif' || file.type === 'image/svg+xml') {
            readAsDataUrl(file).then(resolve).catch(reject);
            return;
        }
        const objectUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            try {
                const scale = img.width > maxWidth ? maxWidth / img.width : 1;
                const width = Math.max(1, Math.round(img.width * scale));
                const height = Math.max(1, Math.round(img.height * scale));
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                const outputType = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
                const dataUrl = canvas.toDataURL(outputType, quality);
                URL.revokeObjectURL(objectUrl);
                resolve(dataUrl);
            } catch (err) {
                URL.revokeObjectURL(objectUrl);
                reject(err);
            }
        };
        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            readAsDataUrl(file).then(resolve).catch(reject);
        };
        img.src = objectUrl;
    });
}

export async function uploadBannerImageFile(file) {
    if (!file || !file.type?.startsWith('image/')) {
        throw new Error('Selecione um arquivo de imagem válido (JPG, PNG, WebP ou GIF).');
    }
    if (file.size > 12 * 1024 * 1024) {
        throw new Error('Imagem muito grande (máximo 12MB por arquivo).');
    }

    const storageUrl = await tryStorageUpload(file, 'banner_img');
    if (storageUrl) return storageUrl;

    const compressed = await compressImageToDataUrl(file);
    if (compressed.length > 1800000) {
        // Retry with stronger compression if still heavy for JSONB
        return compressImageToDataUrl(file, 1280, 0.7);
    }
    return compressed;
}

export async function uploadBannerVideoFile(file) {
    if (!file || !file.type?.startsWith('video/')) {
        throw new Error('Selecione um arquivo de vídeo válido (MP4, WebM ou MOV).');
    }

    const storageUrl = await tryStorageUpload(file, 'banner_vid');
    if (storageUrl) return storageUrl;

    if (file.size > MAX_VIDEO_BASE64_BYTES) {
        throw new Error(
            'Vídeo local acima de 2,8 MB sem bucket Storage no Supabase. Reduza o vídeo para até 2,8 MB ou cole o link direto (.mp4 / YouTube / Vimeo).'
        );
    }
    return readAsDataUrl(file);
}

export function isVideoUrl(url = '') {
    const clean = String(url || '').trim().toLowerCase();
    if (!clean) return false;
    return (
        clean.startsWith('data:video/') ||
        /\.(mp4|webm|ogg|mov)(\?.*)?$/.test(clean) ||
        clean.includes('youtube.com/') ||
        clean.includes('youtu.be/') ||
        clean.includes('vimeo.com/')
    );
}

export function parseVideoSource(rawUrl = '', opts = {}) {
    const url = String(rawUrl || '').trim();
    if (!url) return null;

    const muted = opts.muted !== false;
    const autoplay = opts.autoplay !== false;
    const loop = opts.loop !== false;

    // YouTube
    const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,15})/);
    if (ytMatch) {
        const vid = ytMatch[1];
        const params = new URLSearchParams({
            autoplay: autoplay ? '1' : '0',
            mute: muted ? '1' : '0',
            loop: loop ? '1' : '0',
            playlist: vid,
            rel: '0',
            playsinline: '1',
            controls: '1'
        });
        return {
            kind: 'iframe',
            src: `https://www.youtube.com/embed/${vid}?${params.toString()}`,
            externalUrl: url
        };
    }

    // Vimeo
    const vmMatch = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (vmMatch) {
        const vid = vmMatch[1];
        const params = new URLSearchParams({
            autoplay: autoplay ? '1' : '0',
            muted: muted ? '1' : '0',
            loop: loop ? '1' : '0'
        });
        return {
            kind: 'iframe',
            src: `https://player.vimeo.com/video/${vid}?${params.toString()}`,
            externalUrl: url
        };
    }

    return { kind: 'native', src: url };
}

export function mergeBannersWithMedia(banners = [], mediaDoc = null) {
    const items = Array.isArray(mediaDoc?.items) ? mediaDoc.items : [];
    const byId = new Map(items.map(entry => [String(entry.banner_id), entry]));

    return (banners || []).map(b => {
        const extra = byId.get(String(b.id)) || {};
        const fallbackImg = b.image_url && !isVideoUrl(b.image_url) ? b.image_url : '';
        const images = Array.isArray(extra.images) && extra.images.length > 0
            ? extra.images.filter(Boolean)
            : (fallbackImg ? [fallbackImg] : []);
        const videoUrl = extra.video_url || (isVideoUrl(b.image_url) ? b.image_url : '');
        const mediaType = extra.media_type
            || (b.type === 'video' || videoUrl ? 'video' : (images.length > 1 ? 'carousel' : 'image'));

        return {
            ...b,
            media_type: mediaType,
            images,
            video_url: videoUrl,
            image_fit: extra.image_fit || 'cover',
            rotation_seconds: Number(extra.rotation_seconds) >= 2 ? Number(extra.rotation_seconds) : 5,
            video_autoplay: extra.video_autoplay !== false,
            video_muted: extra.video_muted !== false,
            video_loop: extra.video_loop !== false
        };
    });
}

export async function loadEnrichedBanners({ activeOnly = false } = {}) {
    const [banners, mediaDoc] = await Promise.all([
        activeOnly ? db.query('banners', b => b.active) : db.getAll('banners'),
        db.getById('site_content', BANNERS_MEDIA_CONTENT_ID)
    ]);
    const merged = mergeBannersWithMedia(banners, mediaDoc);
    return merged.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export async function saveBannerWithMedia(editingBanner) {
    const cleanImages = (Array.isArray(editingBanner.images) ? editingBanner.images : [])
        .map(u => String(u || '').trim())
        .filter(Boolean);
    const cleanVideo = String(editingBanner.video_url || '').trim();
    const mediaType = editingBanner.media_type === 'video' && cleanVideo
        ? 'video'
        : (cleanImages.length > 1 ? 'carousel' : 'image');

    const coverImage = cleanImages[0] || (mediaType === 'video' ? '' : (editingBanner.image_url || '').trim());

    const bannerRow = {
        title: (editingBanner.title || '').trim(),
        subtitle: editingBanner.subtitle || '',
        cta_text: editingBanner.cta_text || '',
        cta_link: editingBanner.cta_link || '',
        bg_color: editingBanner.bg_color || '#1a1a1a',
        text_color: editingBanner.text_color || '#ffffff',
        image_url: coverImage || (mediaType === 'video' && !cleanVideo.startsWith('data:') ? cleanVideo : null),
        order: parseInt(editingBanner.order, 10) || 0,
        active: editingBanner.active !== false,
        type: mediaType === 'video' ? 'video' : (cleanImages.length > 1 ? 'carousel' : 'hero')
    };

    if (editingBanner.id) {
        bannerRow.id = editingBanner.id;
    }

    const savedBanner = await db.put('banners', bannerRow);
    const bannerId = String(savedBanner.id);

    const existingDoc = await db.getById('site_content', BANNERS_MEDIA_CONTENT_ID);
    const prevItems = Array.isArray(existingDoc?.items) ? existingDoc.items : [];
    const nextEntry = {
        banner_id: bannerId,
        media_type: mediaType,
        images: cleanImages,
        video_url: cleanVideo,
        image_fit: editingBanner.image_fit || 'cover',
        rotation_seconds: Math.min(30, Math.max(2, parseInt(editingBanner.rotation_seconds, 10) || 5)),
        video_autoplay: editingBanner.video_autoplay !== false,
        video_muted: editingBanner.video_muted !== false,
        video_loop: editingBanner.video_loop !== false
    };

    const nextItems = [
        ...prevItems.filter(it => String(it.banner_id) !== bannerId),
        nextEntry
    ];

    const payloadBytes = JSON.stringify(nextItems).length;
    if (payloadBytes > 5500000) {
        throw new Error('O tamanho total das imagens/vídeos embutidos nos banners excedeu 5,5 MB. Use menos imagens ou URLs externas.');
    }

    await db.put('site_content', {
        id: BANNERS_MEDIA_CONTENT_ID,
        type: BANNERS_MEDIA_CONTENT_ID,
        items: nextItems
    });

    return { ...savedBanner, ...nextEntry };
}

export async function deleteBannerWithMedia(bannerId) {
    const ok = await db.delete('banners', bannerId);
    if (!ok) return false;
    try {
        const existingDoc = await db.getById('site_content', BANNERS_MEDIA_CONTENT_ID);
        if (Array.isArray(existingDoc?.items)) {
            await db.put('site_content', {
                id: BANNERS_MEDIA_CONTENT_ID,
                type: BANNERS_MEDIA_CONTENT_ID,
                items: existingDoc.items.filter(it => String(it.banner_id) !== String(bannerId))
            });
        }
    } catch {
        // Non-fatal cleanup
    }
    return true;
}

export function expandBannerSlides(enrichedBanners = []) {
    const slides = [];
    for (const banner of enrichedBanners) {
        if (banner.media_type === 'video' && banner.video_url) {
            slides.push({
                ...banner,
                slideKey: `${banner.id}-video`,
                slideKind: 'video',
                slideImage: banner.images?.[0] || '',
                slideVideo: banner.video_url
            });
            continue;
        }

        const imgs = Array.isArray(banner.images) ? banner.images.filter(Boolean) : [];
        if (imgs.length > 1) {
            imgs.forEach((imgUrl, idx) => {
                slides.push({
                    ...banner,
                    slideKey: `${banner.id}-img-${idx}`,
                    slideKind: 'image',
                    slideImage: imgUrl,
                    slideVideo: ''
                });
            });
        } else {
            slides.push({
                ...banner,
                slideKey: `${banner.id}-single`,
                slideKind: 'image',
                slideImage: imgs[0] || banner.image_url || '',
                slideVideo: ''
            });
        }
    }
    return slides;
}
