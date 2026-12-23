// What the player chose on this page, and the command line it becomes. Settings inside the game are the game's own and are kept
// with its saves. Both versions share these.
import { get } from 'svelte/store';
import { config } from '../stores.js';

const KEY = 'goldenbrick.config';
const DEFAULT = {
    version: 'classic', // the button used last
    aspect: 'auto', // plus: auto (the window's shape), 16:9, 16:10, 21:9, 4:3
    fill: 'fit', // classic: fit (4:3 with bars) or stretch
    height: 0, // of the picture in pixels; 0: the window's own
    skipMovies: false,
    fullscreen: false,
};

const CHOICES = { version: ['classic', 'plus'], aspect: ['auto', '16:9', '16:10', '21:9', '4:3'], fill: ['fit', 'stretch'], height: [0, 480, 720, 1080, 1440, 2160] };

// One from a backup: is it more than what can be chosen here?
export const invalidConfig = (c) => !c || typeof c !== 'object' || Object.entries(c).some(([key, value]) =>
    !(key in DEFAULT) || !(CHOICES[key] || [true, false]).includes(value));

export function loadConfig() {
    let stored = {};
    try {
        stored = JSON.parse(localStorage.getItem(KEY)) || {};
    } catch {
        // none, or not readable: the defaults
    }
    config.set({ ...DEFAULT, ...stored });
}

export function saveConfig(changes) {
    const all = { ...get(config), ...changes };
    config.set(all);
    try {
        localStorage.setItem(KEY, JSON.stringify(all));
    } catch {
        // a browser that keeps nothing: they hold for this visit
    }
}

// The largest rectangle of a shape inside the window, in the page's units
export function fitted(shape) {
    const width = innerWidth, height = innerHeight;
    return width > height * shape ? { width: height * shape, height } : { width, height: width / shape };
}

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

// -> { args, canvas }. canvas: 'window' (the game follows the window), or the shape of the picture that the page fits into it.
export function plan(c, version) {
    const args = ['/windowed']; // the canvas is the window; a page has no display modes
    if (c.skipMovies) args.push('/skipintro');
    if (version === 'plus' && c.aspect === 'auto' && !c.height) return { args, canvas: 'window' };
    const auto = innerWidth / innerHeight;
    const shape = version === 'classic' ? 4 / 3
        : c.aspect === 'auto' ? Math.max(auto, 4 / 3) // the game's screens are laid out for 4:3 and wider
        : c.aspect.split(':').reduce((a, b) => a / b);
    const height = even(c.height || Math.max(480, fitted(shape).height * devicePixelRatio));
    args.push('/width', even(height * shape), '/height', height);
    return { args: args.map(String), canvas: version === 'classic' && c.fill === 'stretch' ? 'stretch' : shape };
}
