// The game files: downloaded once into the browser's cache storage, in parts, and read from there afterwards. The Worker's side is
// worker/index.js, the format tools/pack.mjs's.
const CACHE = 'game-files';
const LIST = '/data/game.json';
// The list of what came from the player's own disc, if that is not the same as the site's. The site never serves this address.
const OWN = '/data/own.json';
const PART = 32 << 20; // as tools/pack.mjs cuts them
const address = (part) => `/data/${part.name}.br`;

// A browser without cache storage (a private window of some) still plays: it downloads every time.
async function openCache() {
    try {
        return await caches.open(CACHE);
    } catch {
        return null;
    }
}

const hex = (buffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');

// The list from the disc, as long as all of it is still here: the site has none of it to give.
async function ownList(cache) {
    const own = await (await cache?.match(OWN))?.json();
    if (!own) return null;
    for (const part of [...own.parts, ...own.movies]) {
        if (!(await cache.match(address(part)))) {
            await cache.delete(OWN);
            return null;
        }
    }
    return own;
}

// -> the list; the disc's, else the newest one, or without a connection the one from last time
export async function gameList() {
    const cache = await openCache();
    return (await ownList(cache)) ?? siteList(cache);
}

async function siteList(cache) {
    try {
        const response = await fetch(LIST, { cache: 'no-cache' });
        if (!response.ok) throw new Error(`the list of game files: ${response.status}`);
        const list = await response.clone().json();
        await cache?.put(LIST, response).catch(() => {});
        return list;
    } catch (error) {
        const old = await cache?.match(LIST);
        if (old) return old.json();
        throw error;
    }
}

async function keep(cache, part, bytes) {
    try {
        await cache?.put(address(part), new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } }));
        return true;
    } catch (error) {
        console.warn('not kept: ' + error); // no room: play goes on, the next visit downloads again
        return false;
    }
}

async function download(part, progress) {
    const response = await fetch(address(part));
    if (!response.ok || !response.body) throw new Error(`game files: ${response.status}`);
    const bytes = new Uint8Array(part.size);
    let done = 0;
    for (const reader = response.body.getReader(); ; ) {
        const { done: over, value } = await reader.read();
        if (over) break;
        if (done + value.length > part.size) throw new Error('game files: longer than they should be');
        bytes.set(value, done);
        done += value.length;
        progress(done / part.size);
    }
    if (done !== part.size || hex(await crypto.subtle.digest('SHA-256', bytes)) !== part.name) {
        throw new Error('game files: arrived damaged');
    }
    return bytes;
}

// -> { bytes, kept }. progress(0..1). A part that breaks off is tried again.
async function fetchPart(cache, part, progress = () => {}) {
    const old = await cache?.match(address(part));
    if (old) {
        const bytes = new Uint8Array(await old.arrayBuffer());
        if (bytes.length === part.size) {
            progress(1);
            return { bytes, kept: true };
        }
    }
    for (let attempt = 1; ; attempt++) {
        try {
            const bytes = await download(part, progress);
            return { bytes, kept: await keep(cache, part, bytes) };
        } catch (error) {
            if (attempt === 3 || !navigator.onLine) throw error;
            await new Promise((r) => setTimeout(r, 1000 * attempt));
        }
    }
}

export async function missing(list, withMovies) {
    const cache = await openCache();
    const have = new Set(cache ? (await cache.keys()).map((r) => new URL(r.url).pathname) : []);
    return [...list.parts, ...(withMovies ? list.movies : [])].filter((p) => !have.has(address(p)));
}

// Parts of an older list go.
async function tidy(cache, list) {
    const wanted = new Set([LIST, OWN, ...list.parts.map(address), ...list.movies.map(address)]);
    for (const request of cache ? await cache.keys() : []) {
        if (!wanted.has(new URL(request.url).pathname)) await cache.delete(request);
    }
}

// Every file but the movies, one after the other: put(path, bytes). progress({ done, total, fresh }): in bytes as downloaded; fresh: not
// all of it was here.
export async function readGame(list, put, progress) {
    const cache = await openCache();
    const absent = await missing(list, false);
    const total = list.parts.reduce((n, p) => n + p.packed, 0);
    let before = 0;
    const files = list.files.map((f) => ({ ...f, bytes: null, filled: 0 }));
    let at = 0;
    for (const part of list.parts) {
        const { bytes } = await fetchPart(cache, part, (share) =>
            progress({ done: before + share * part.packed, total, fresh: absent.length > 0 }));
        before += part.packed;
        for (let from = 0; from < bytes.length; ) {
            const file = files[at];
            file.bytes ??= new Uint8Array(file.size);
            const n = Math.min(bytes.length - from, file.size - file.filled);
            file.bytes.set(bytes.subarray(from, from + n), file.filled);
            file.filled += n;
            from += n;
            if (file.filled === file.size) {
                put(file.path, file.bytes);
                file.bytes = null;
                at++;
            }
        }
        while (at < files.length && !files[at].size) put(files[at++].path, new Uint8Array(0));
    }
    if (at !== files.length) throw new Error('game files: some are missing');
    await tidy(cache, list);
}

// The files at the start, as far as the first part goes and if it is here: path -> bytes. Nothing is downloaded.
export async function firstFiles() {
    const cache = await openCache();
    const list = await ((await cache?.match(OWN)) ?? (await cache?.match(LIST)))?.json();
    const part = list && (await cache.match(address(list.parts[0])));
    if (!part) return null;
    const bytes = new Uint8Array(await part.arrayBuffer()), found = {};
    let at = 0;
    for (const { path, size } of list.files) {
        if (at >= bytes.length) break;
        found[path] = bytes.subarray(at, at + size);
        at += size;
    }
    return found;
}

export async function readMovie(movie, progress) {
    return (await fetchPart(await openCache(), movie, progress)).bytes;
}

// Everything, movies too, for playing without a connection. progress(0..1)
export async function keepAll(list, progress) {
    const cache = await openCache();
    if (!cache) throw new Error('this browser keeps no files (a private window?)');
    const parts = await missing(list, true);
    const total = parts.reduce((n, p) => n + p.packed, 0);
    let before = 0;
    for (const part of parts) {
        const { kept } = await fetchPart(cache, part, (share) => progress((before + share * part.packed) / total));
        if (!kept) throw new Error('not enough room in this browser');
        before += part.packed;
    }
}

// Takes what readDisc (disc.js) found in place of a download. The files are cut into parts as the site's are, so the same files
// give the same names, and then the site's list holds for them. progress(0..1). -> whether all was the same as the site's
export async function keepDisc(disc, progress) {
    const cache = await openCache();
    if (!cache) throw new Error('this browser keeps no files (a private window?)');
    const site = await siteList(cache).catch(() => null);
    const names = (site?.files ?? []).map((f) => f.path.toLowerCase());
    const movie = (key) => key.endsWith('.mpg');
    const rest = [...disc.keys()].filter((k) => !names.includes(k) && !movie(k)).sort();
    // In the site's order and under its names; what only the disc has comes after.
    const files = [...names.map((key, i) => disc.has(key) && { ...disc.get(key), path: site.files[i].path }), ...rest.map((k) => disc.get(k))]
        .filter(Boolean);
    const films = [...disc.keys()].filter(movie).sort().map((key) => ({
        ...disc.get(key), path: site?.movies.find((m) => m.path.toLowerCase() === key)?.path ?? disc.get(key).path,
    }));

    const total = [...files, ...films].reduce((n, f) => n + f.size, 0);
    let done = 0;
    const store = async (bytes) => {
        const part = { name: hex(await crypto.subtle.digest('SHA-256', bytes)), size: bytes.length, packed: bytes.length };
        if (!(await keep(cache, part, bytes))) throw new Error('not enough room in this browser');
        done += bytes.length;
        progress(done / total);
        return part;
    };
    await cache.delete(OWN);
    const own = { version: 1, files: files.map((f) => ({ path: f.path, size: f.size })), parts: [], movies: [] };
    let part = new Uint8Array(Math.min(PART, files.reduce((n, f) => n + f.size, 0))), filled = 0;
    let left = total - films.reduce((n, f) => n + f.size, 0);
    for (const file of files) {
        const bytes = await file.read();
        for (let from = 0; from < bytes.length;) {
            const n = Math.min(bytes.length - from, part.length - filled);
            part.set(bytes.subarray(from, from + n), filled);
            filled += n;
            from += n;
            if (filled === part.length) {
                own.parts.push(await store(part));
                left -= filled;
                part = new Uint8Array(Math.min(PART, left));
                filled = 0;
            }
        }
    }
    for (const film of films) own.movies.push({ path: film.path, ...(await store(await film.read())) });

    const namesOf = (list) => list.map((p) => p.name).join();
    const same = !!site && namesOf(own.parts) === namesOf(site.parts) && namesOf(own.movies) === namesOf(site.movies);
    if (!same) await cache.put(OWN, new Response(JSON.stringify(own), { headers: { 'Content-Type': 'application/json' } }));
    return same;
}

export const forgetAll = () => caches.delete(CACHE);
