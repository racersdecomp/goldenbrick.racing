// Pages and programs without a connection. `site.mjs build` puts the lists in. The game files are the page's own business
// (src/core/files.js), and so is asking for all of it ("play offline").
const VERSION = '@VERSION@';
const SHELL = '@SHELL@'; // the pages and what they need
const PROGRAMS = '@PROGRAMS@'; // {"classic-jspi": [addresses], ...}, their names change with their contents

const shell = 'shell-' + VERSION;
const pathOf = (request) => new URL(request.url).pathname;

self.addEventListener('install', (event) => event.waitUntil((async () => {
    const cache = await caches.open(shell);
    await cache.addAll(SHELL.map((file) => new Request(file, { cache: 'no-cache' })));
    // Who has a program here keeps being able to play offline: its new version comes with the new pages.
    if (!(await caches.has('programs'))) return;
    const programs = await caches.open('programs');
    const have = (await programs.keys()).map(pathOf);
    for (const [name, files] of Object.entries(PROGRAMS)) {
        if (have.some((f) => f.startsWith(`/play/${name}.`))) await programs.addAll(files.filter((f) => !have.includes(f)));
    }
})()));

self.addEventListener('activate', (event) => event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('shell-') && name !== shell) await caches.delete(name);
    if (await caches.has('programs')) {
        const programs = await caches.open('programs'), wanted = Object.values(PROGRAMS).flat();
        for (const request of await programs.keys()) if (!wanted.includes(pathOf(request))) await programs.delete(request);
    }
    await self.clients.claim();
})()));

self.addEventListener('message', (event) => event.data === 'take over' && self.skipWaiting());

async function program(request) {
    const cache = await caches.open('programs');
    const old = await cache.match(request);
    if (old) return old;
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone()).catch(() => {});
    return response;
}

// The newest one if it can be had.
async function settings(request) {
    const cache = await caches.open(shell);
    try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
    } catch (error) {
        const old = await cache.match(request);
        if (old) return old;
        throw error;
    }
}

self.addEventListener('fetch', (event) => {
    const { request } = event, url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/data/')) return;
    if (url.pathname === '/config.json') event.respondWith(settings(request));
    else if (url.pathname.startsWith('/play/')) event.respondWith(program(request));
    else event.respondWith(caches.open(shell).then((c) => c.match(request, { ignoreSearch: true })).then((r) => r || fetch(request)));
});
