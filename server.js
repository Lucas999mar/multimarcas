import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import checkoutHandler from './api/infinitepay-checkout.js';
import checkHandler from './api/infinitepay-check.js';
import webhookHandler from './api/infinitepay-webhook.js';
import testHandler from './api/infinitepay-test.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, 'dist');
const PORT = parseInt(process.env.PORT || '4100', 10);
const HOST = process.env.HOST || '127.0.0.1';
const MAX_BODY_BYTES = 5 * 1024 * 1024;

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.txt': 'text/plain; charset=utf-8'
};

const API_ROUTES = {
    '/api/infinitepay-checkout': checkoutHandler,
    '/api/infinitepay-check': checkHandler,
    '/api/infinitepay-webhook': webhookHandler,
    '/api/infinitepay-test': testHandler
};

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', chunk => {
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
                reject(new Error('Payload too large'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8').trim();
            if (!raw) {
                resolve({});
                return;
            }
            try {
                resolve(JSON.parse(raw));
            } catch {
                resolve({});
            }
        });
        req.on('error', reject);
    });
}

function adaptResponse(rawRes) {
    let statusCode = 200;
    const api = {
        status(code) {
            statusCode = code;
            return api;
        },
        json(payload) {
            if (!rawRes.headersSent) {
                rawRes.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
            }
            rawRes.end(JSON.stringify(payload));
            return api;
        },
        end(body) {
            if (!rawRes.headersSent) {
                rawRes.writeHead(statusCode);
            }
            rawRes.end(body);
            return api;
        }
    };
    return api;
}

function serveFile(filePath, rawRes, isAsset = false, isHead = false) {
    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const stat = fs.statSync(filePath);
    const headers = {
        'Content-Type': mime,
        'Content-Length': stat.size,
        'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache'
    };
    rawRes.writeHead(200, headers);
    if (isHead) {
        rawRes.end();
        return;
    }
    fs.createReadStream(filePath).pipe(rawRes);
}

const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;
    const isHead = req.method === 'HEAD';

    try {
        if (pathname === '/api/health') {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(isHead ? undefined : JSON.stringify({ ok: true, service: 'rpmultimarca', timestamp: new Date().toISOString() }));
            return;
        }

        if (API_ROUTES[pathname]) {
            req.body = await readJsonBody(req);
            const wrappedRes = adaptResponse(res);
            await API_ROUTES[pathname](req, wrappedRes);
            return;
        }

        if (pathname.startsWith('/api/')) {
            res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: 'Endpoint de API não encontrado' }));
            return;
        }

        if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: 'Rota não encontrada' }));
            return;
        }

        let decodedPath = pathname;
        try {
            decodedPath = decodeURIComponent(pathname);
        } catch {
            decodedPath = pathname;
        }
        const safeRelPath = path.normalize(decodedPath).replace(/^([/\\])+/, '');
        const candidate = path.resolve(DIST_DIR, safeRelPath);

        if (
            candidate.startsWith(DIST_DIR + path.sep) &&
            fs.existsSync(candidate) &&
            fs.statSync(candidate).isFile()
        ) {
            serveFile(candidate, res, pathname.startsWith('/assets/'), isHead);
            return;
        }

        const indexHtml = path.join(DIST_DIR, 'index.html');
        if (fs.existsSync(indexHtml)) {
            serveFile(indexHtml, res, false, isHead);
            return;
        }

        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Build não encontrado. Execute npm run build.');
    } catch (err) {
        console.error('[Server Error]:', err);
        if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        }
        res.end(JSON.stringify({ error: 'Erro interno do servidor' }));
    }
});

server.listen(PORT, HOST, () => {
    console.log(`RPM Multimarca server listening on http://${HOST}:${PORT}`);
});
