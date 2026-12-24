import { writable } from 'svelte/store';

const PAGES = ['configure', 'read-me', 'download', 'licences', 'saves', 'edit-save'];
export const pageForHash = (hash) => (PAGES.includes(hash.slice(1)) ? hash.slice(1) : 'main');

export const currentPage = writable(pageForHash(location.hash));
export const config = writable(null); // core/config.js
export const updateReady = writable(false); // a newer site waits (core/offline.js)
// The code of an invite link (core/invite.js), or ''
export const invite = writable('');
// Two builds met in a room and this page has a newer one: { load, later, leads }, else null (lib/UpdateWindow.svelte)
export const outdated = writable(null);
export const toast = writable('');

// The game: idle, then loading (text and progress 0..1, or null), then running, then crashed (why)
export const game = writable({ state: 'idle' });
// A movie on its way while the game waits: progress 0..1, else null
export const movie = writable(null);
// The window about the hidden address (core/nearby.js): device and step (offer, asking, blocked, once, none), else null
export const nearby = writable(null);
// Offline: busy, progress, ready, text of an error
export const offline = writable({ busy: false, ready: false, progress: 0, error: '' });
