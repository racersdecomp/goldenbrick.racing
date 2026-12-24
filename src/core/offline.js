// The service worker (src-sw/sw.js: pages and programs without a connection) and "play offline" (the game files too).
import { get } from 'svelte/store';
import { offline, updateReady, game } from '../stores.js';
import { programFor, VERSIONS } from './programs.js';
import { forgetAll, gameList, keepAll, missing } from './files.js';

export const offlinePossible = import.meta.env.PROD && 'serviceWorker' in navigator && 'caches' in window;

let registration = null;
let replaced = false; // another tab has loaded a newer site since
let asked = false; // this page wants the new version; another tab may be in a race

export async function startServiceWorker() {
    if (!offlinePossible) return;
    let had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (asked) location.reload();
        replaced ||= had;
        had = true;
    });
    try {
        registration = await navigator.serviceWorker.register('/sw.js');
    } catch (error) {
        return console.warn('service worker: ' + error);
    }
    // An update takes over only when the player says so: a page and its programs belong together.
    const look = () => {
        if (registration.waiting && navigator.serviceWorker.controller) updateReady.set(true);
    };
    look();
    registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange', look));
}

// Asks the server now. -> whether there is a newer site than this page
export async function newerSite() {
    if (!registration) return false;
    await registration.update().catch(() => {}); // no connection
    const coming = registration.installing;
    if (coming) {
        await new Promise((done) => {
            coming.addEventListener('statechange', () => coming.state !== 'installing' && done());
            if (coming.state !== 'installing') done();
        });
    }
    return replaced || !!registration.waiting;
}

export function takeUpdate() {
    asked = true;
    if (registration?.waiting) registration.waiting.postMessage('take over');
    else location.reload();
}

const programFiles = () => VERSIONS.flatMap((v) => Object.values(programFor(v)));

export async function checkOffline() {
    if (!offlinePossible || get(offline).busy) return;
    let ready = false;
    try {
        const cache = await caches.open('programs');
        const programs = await Promise.all(programFiles().map((f) => cache.match(f)));
        ready = programs.every(Boolean) && !(await missing(await gameList(), true)).length;
    } catch {
        // no list: never downloaded, and no connection
    }
    offline.update((o) => ({ ...o, ready }));
}

export async function installOffline() {
    offline.set({ busy: true, ready: false, progress: 0, error: '' });
    try {
        await navigator.storage?.persist?.();
        await navigator.serviceWorker.ready;
        const cache = await caches.open('programs');
        for (const file of programFiles()) if (!(await cache.match(file))) await cache.add(file);
        await keepAll(await gameList(), (progress) => offline.update((o) => ({ ...o, progress })));
        offline.set({ busy: false, ready: true, progress: 1, error: '' });
    } catch (error) {
        offline.set({ busy: false, ready: false, progress: 0, error: String(error.message || error) });
    }
}

export async function removeOffline() {
    if (get(game).state !== 'idle') return;
    await forgetAll();
    await caches.delete('programs');
    offline.set({ busy: false, ready: false, progress: 0, error: '' });
}
