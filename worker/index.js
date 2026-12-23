// goldenbrick.racing's Worker: the game files from R2 (/data/) and the settings that may change without a new build
// (/config.json). Pages and programs are static assets and never come through here.

const ISOLATED = {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Resource-Policy': 'same-origin', // no other site may load the game files from here
    'X-Content-Type-Options': 'nosniff',
};

// What `site.mjs pack` makes: the list, and parts named after their contents, compressed with brotli.
const LIST = 'game.json';
const PART = /^[0-9a-f]{64}\.br$/;

const plain = (status, text) => new Response(text + '\n', { status, headers: { ...ISOLATED, 'Cache-Control': 'no-store' } });

async function data(request, env, key) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return plain(405, 'only GET');
    const part = PART.test(key);
    if (!part && key !== LIST) return plain(404, 'not found');
    const object = request.method === 'HEAD' ? await env.GAME.head(key) : await env.GAME.get(key, { onlyIf: request.headers });
    if (!object) return plain(404, 'not found');

    const headers = new Headers({ ...ISOLATED, ETag: object.httpEtag });
    if (part) {
        headers.set('Content-Type', 'application/octet-stream');
        headers.set('Content-Encoding', 'br');
        // no-transform: as it is, and with its length
        headers.set('Cache-Control', 'public, max-age=31536000, immutable, no-transform');
    } else {
        headers.set('Content-Type', 'application/json');
        headers.set('Cache-Control', 'no-cache');
    }
    if (request.method === 'GET' && !object.body) return new Response(null, { status: 304, headers }); // the browser's copy is this one
    if (part) headers.set('Content-Length', String(object.size));
    return new Response(object.body ?? null, { headers, encodeBody: part ? 'manual' : 'automatic' });
}

export default {
    async fetch(request, env) {
        const path = new URL(request.url).pathname;
        if (path === '/config.json') {
            return Response.json({ rooms: env.ROOMS || '' }, { headers: { ...ISOLATED, 'Cache-Control': 'no-cache' } });
        }
        if (path.startsWith('/data/')) return data(request, env, path.slice(6));
        return env.ASSETS.fetch(request);
    },
};
