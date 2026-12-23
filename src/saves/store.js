// The player's saves and settings in this browser, for both versions: IndexedDB "goldenbrick-saves".
//   files    key (paths.js) -> { bytes, time }
//   copies   what was there before a change: { id, time, why, always, files: [[key, bytes or null]], moved }
//   notes    'classicSlot': the slot that Classic plays; 'imported': merge.js
// Whoever writes holds the lock "saves": a game for as long as it runs, these pages for the moment.
import { merge, same } from './merge.js';
import { settingKeys, slotKey, SLOTS } from './paths.js';

const NAME = 'goldenbrick-saves';
const COPIES = 60; // of those that make themselves

const answer = (request) => new Promise((ok, no) => {
    request.onsuccess = () => ok(request.result);
    request.onerror = () => no(request.error);
});
const finished = (tx) => new Promise((ok, no) => {
    tx.oncomplete = ok;
    tx.onabort = () => no(tx.error || new Error('The browser did not keep it'));
});

let opening;
function database() {
    return (opening ??= new Promise((ok, no) => {
        const request = indexedDB.open(NAME, 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore('files');
            request.result.createObjectStore('copies', { keyPath: 'id', autoIncrement: true });
            request.result.createObjectStore('notes');
        };
        request.onsuccess = () => {
            const db = request.result;
            db.onversionchange = () => db.close();
            db.onclose = () => (opening = null);
            ok(db);
        };
        request.onerror = () => {
            opening = null;
            no(request.error);
        };
    }));
}

const ALL = ['files', 'copies', 'notes'];

async function filesIn(tx) {
    const store = tx.objectStore('files');
    const [keys, values] = await Promise.all([answer(store.getAllKeys()), answer(store.getAll())]);
    return new Map(keys.map((k, i) => [k, values[i]]));
}

export class Busy extends Error {}

// work() while nobody else writes. seconds: how long to wait for that
export function alone(work, seconds = 2) {
    if (!navigator.locks) return work();
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), seconds * 1000);
    return navigator.locks.request('saves', { signal: stop.signal }, () => {
        clearTimeout(timer);
        return work();
    }).catch((error) => {
        throw error?.name === 'AbortError' ? new Busy('The game is running in another tab') : error;
    });
}

// The version that runs in some tab, or ''
export async function running() {
    const held = (await navigator.locks?.query())?.held.map((l) => l.name) || [];
    return ['plus', 'classic'].find((v) => held.includes('play-' + v)) || '';
}

// Emscripten's IDBFS: a database named after the folder. One that is not there must not come into being.
async function oldFiles(version) {
    const folder = `/saves-${version}`, files = new Map();
    const db = await new Promise((ok, no) => {
        const request = indexedDB.open(folder);
        request.onupgradeneeded = () => request.transaction.abort();
        request.onsuccess = () => ok(request.result);
        request.onerror = () => (request.error?.name === 'AbortError' ? ok(null) : no(request.error));
    });
    if (!db) return files;
    try {
        if (!db.objectStoreNames.contains('FILE_DATA')) return files;
        const store = db.transaction('FILE_DATA').objectStore('FILE_DATA');
        const [paths, entries] = await Promise.all([answer(store.getAllKeys()), answer(store.getAll())]);
        paths.forEach((path, i) => {
            const { contents: c, timestamp } = entries[i];
            if (c) files.set(path.slice(folder.length + 1), { bytes: new Uint8Array(c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength)), time: +timestamp });
        });
        return files;
    } finally {
        db.close();
    }
}

// Inside alone(): brings in what the old databases have. All of it or nothing, however often.
export async function bringOld() {
    const old = { classic: await oldFiles('classic'), plus: await oldFiles('plus') };
    if (!old.classic.size && !old.plus.size) return;
    const tx = (await database()).transaction(ALL, 'readwrite'), over = finished(tx), notes = tx.objectStore('notes');
    const [store, done] = await Promise.all([filesIn(tx), answer(notes.get('imported'))]);
    const { puts, kept, done: next, classicSlot } = merge(store, old, done);
    for (const [key, file] of puts) tx.objectStore('files').put(file, key);
    for (const [key, file] of kept) tx.objectStore('copies').add({ time: file.time, why: 'Before saves were shared', always: true, files: [[key, file.bytes]] });
    if (classicSlot) notes.put(classicSlot, 'classicSlot');
    notes.put(next, 'imported');
    await over;
}

// -> { files: Map, copies: newest first, classicSlot }
export async function read() {
    const tx = (await database()).transaction(ALL);
    const [files, copies, slot] = await Promise.all([filesIn(tx), answer(tx.objectStore('copies').getAll()), answer(tx.objectStore('notes').get('classicSlot'))]);
    return { files, copies: copies.reverse(), classicSlot: slot || 1 };
}

// Old ones go, but for the last and those that are to stay.
async function addCopy(tx, copy) {
    const store = tx.objectStore('copies');
    const id = await answer(store.add(copy));
    const all = (await answer(store.getAll())).filter((c) => !c.always);
    for (const c of all.slice(0, -COPIES)) store.delete(c.id);
    return id;
}

export class Changed extends Error {}

// What says "this slot" goes along when a save moves: Classic's mark, and the slot that Plus loads at its next start (in its plus.cfg).
// only: which of the two may, when a move is undone. -> which did
const PLUS = settingKeys('plus')['plus.cfg'];
async function follow(tx, files, { from, to }, only = { classic: true, plus: true }) {
    const notes = tx.objectStore('notes'), did = { classic: false, plus: false };
    if (only.classic && (await answer(notes.get('classicSlot')) || 1) === from) {
        notes.put(to, 'classicSlot');
        did.classic = true;
    }
    const text = only.plus && files.has(PLUS) ? new TextDecoder().decode(files.get(PLUS).bytes) : '';
    if (Number(/^slot (\d+)\s*$/m.exec(text)?.[1]) === from) {
        tx.objectStore('files').put({ bytes: new TextEncoder().encode(text.replace(/^slot \d+/m, `slot ${to}`)), time: Date.now() }, PLUS);
        did.plus = true;
    }
    return did;
}

// changes: key -> bytes, a file with its time, or null: goes; or what makes this out of the files there. expected: key -> the bytes that must
// still be there (null: nothing). move: { from, to, only } for follow(). All of it or nothing. -> the number of the copy of what was there,
// 0 if nothing changes
export function change(why, changes, expected = new Map(), move = null) {
    return alone(async () => {
        const tx = (await database()).transaction(ALL, 'readwrite'), over = finished(tx);
        const files = await filesIn(tx);
        for (const [key, bytes] of expected) {
            const there = files.get(key)?.bytes;
            if (there ? !bytes || !same(there, bytes) : bytes) {
                tx.abort();
                await over.catch(() => {});
                throw new Changed('This save has changed since');
            }
        }
        const before = [];
        for (const [key, value] of typeof changes === 'function' ? changes(files) : changes) {
            const file = value instanceof Uint8Array ? { bytes: value, time: Date.now() } : value, bytes = file?.bytes || null;
            const there = files.get(key)?.bytes || null;
            if (there && bytes ? same(there, bytes) : there === bytes) continue;
            before.push([key, there]);
            if (bytes) tx.objectStore('files').put(file, key);
            else tx.objectStore('files').delete(key);
        }
        const moved = move && { from: move.from, to: move.to, ...await follow(tx, files, move, move.only) };
        const id = before.length ? await addCopy(tx, { time: Date.now(), why, files: before, ...(moved && { moved }) }) : 0;
        await over;
        return id;
    });
}

export const undo = async (id) => {
    const copy = (await read()).copies.find((c) => c.id === id);
    const m = copy?.moved;
    return copy ? change('Undo', new Map(copy.files), new Map(), m && { from: m.to, to: m.from, only: m }) : 0;
};

// A save to another slot, in the place of what is there. Its backups belong to the slot: they go along when it moves, a copy starts without,
// and those of what is replaced go with that.
export const place = (from, to, moves, expected) => change(moves ? 'Before moving' : 'Before copying', (files) => {
    const changes = new Map();
    for (const suffix of ['', '.bak', '.previous']) {
        const file = files.get(slotKey(from) + suffix) || null;
        changes.set(slotKey(to) + suffix, moves ? file : suffix ? null : file.bytes);
        if (moves) changes.set(slotKey(from) + suffix, null);
    }
    return changes;
}, expected, moves ? { from, to } : null);

export const playInClassic = (slot) => alone(async () => {
    const tx = (await database()).transaction('notes', 'readwrite'), over = finished(tx);
    tx.objectStore('notes').put(slot, 'classicSlot');
    await over;
});

// For a game that holds the lock (keeper.js). Before it starts, the saves are copied, if they are not those of the last time.
export async function copySlots(why) {
    const tx = (await database()).transaction(ALL, 'readwrite'), over = finished(tx);
    const [files, copies] = await Promise.all([filesIn(tx), answer(tx.objectStore('copies').getAll())]);
    const now = Array.from({ length: SLOTS }, (_, i) => slotKey(i + 1)).map((key) => [key, files.get(key)?.bytes || null]);
    const last = copies.filter((c) => c.start).at(-1);
    const equal = last && now.every(([key, bytes], i) => (bytes && last.files[i][1] ? same(bytes, last.files[i][1]) : bytes === last.files[i][1]));
    if (!equal && now.some(([, bytes]) => bytes)) await addCopy(tx, { time: Date.now(), why, start: true, files: now });
    await over;
}

// With the connection open the requests are made at once, so that they are under way when the page goes.
export async function writer() {
    const db = await database();
    return async (changes, classicSlot) => { // key -> { bytes, time } or null; classicSlot: 0 as before
        const tx = db.transaction(['files', 'notes'], 'readwrite'), files = tx.objectStore('files');
        if (classicSlot) tx.objectStore('notes').put(classicSlot, 'classicSlot');
        for (const [key, file] of changes) file ? files.put(file, key) : files.delete(key);
        const over = finished(tx);
        tx.commit?.();
        return over;
    };
}
