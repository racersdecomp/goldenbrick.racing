// Touch controls: what the fingers hold, for the game. The game calls Module.touch(set) each time it reads its devices: `set` is what it
// needs now, the answer is what is held (racers2-plus, platform/PlatformSDL.cpp PageTouch). lib/TouchControls.svelte draws them.
import { get, writable } from 'svelte/store';

export const SETS = ['', 'menu', 'drive', 'explore', 'builder', 'code', 'name']; // Platform::eTouchSet
export const touch = writable({ shown: false, set: '', wide: false }); // wide: the picture goes to the sides of the window

// The bits of the answer. Race: the game's buttons 0 to 9; menus: 10 and up, then the arrows; the wheel is above them.
const race = (n) => 1 << n, menu = (n) => 1 << (10 + n);
export const HELD = {
    go: race(0), drift: race(1), brake: race(2), fire: race(3), boost: race(4), talk: race(5), look: race(6), target: race(7), pause: race(9) | menu(6),
    ok: menu(0), back: menu(1), before: menu(2), after: menu(3), turnLeft: menu(4), turnRight: menu(5),
    left: 1 << 17, right: 1 << 18, up: 1 << 19, down: 1 << 20,
};
const SHOWN = 1 << 29, COVERS = 1 << 30; // for the game's hints and its map (racers2-plus)
const SHORTEST = 100; // ms: a tap may be over before the game looks, and a race looks 30 times a second

const down = new Map(); // name -> { since, seen (the frame in which the game saw it first), over }
// The game's frames: it looks many times in one, at different places, and a slow one takes longer than a tap. So a tap stays for the whole of
// the frame that saw it first and of the next. A frame begins with the first look after the browser has drawn, which may be more than once.
let frame = 1, drawn = false;
const typed = []; // letters of a room's code or the player's name, { name, seen }: one after the other, each for two frames and then one without, however fast they are typed
let steer = 0, climb = 0;

export function press(name) {
    if (name in HELD) down.set(name, { since: performance.now(), seen: 0, over: false });
    else typed.push({ name, seen: 0 });
    navigator.vibrate?.(8);
}

export function release(name) {
    const d = down.get(name);
    if (d) d.over = true;
}

export const wheel = (value) => (steer = Math.max(-1, Math.min(1, value)));
export const lean = (value) => (climb = value); // the same thumb up, 1, or down, -1: the arrows' bits, which only something that flies minds

export function letGo() {
    down.clear();
    typed.length = 0;
    steer = climb = 0;
}

function answer(number) {
    if (drawn) frame++;
    drawn = false;
    const set = SETS[number] ?? '', now = get(touch);
    if (now.set !== set) {
        letGo(); // the pedal that was held is no "confirm" in the menu that has come
        const canvas = document.getElementById('canvas').getBoundingClientRect();
        touch.set({ ...now, set, wide: canvas.width > innerWidth * 0.9 });
    }
    if (!now.shown) return 0;
    let bits = ((Math.round(steer * 127) & 0xff) << 21) | SHOWN | (matchMedia('(orientation: portrait)').matches ? 0 : COVERS);
    if (climb) bits |= climb > 0 ? HELD.up : HELD.down;
    if (typed.length && frame > (typed[0].seen ||= frame) + 2) typed.shift();
    if (typed.length) { // "confirm" waits for the last letter
        const { name, seen } = typed[0];
        return frame > (typed[0].seen = seen || frame) + 1 ? bits : bits | name.charCodeAt(0); // a letter is itself
    }
    for (const [name, d] of down) {
        bits |= HELD[name];
        d.seen ||= frame;
        if (d.over && frame > d.seen + 1 && performance.now() - d.since > SHORTEST) down.delete(name);
    }
    return bits;
}

// The last thing used decides: a finger shows them, a key, a mouse or a gamepad takes them away.
const phone = matchMedia('(hover: none) and (pointer: coarse)');
export const isPhone = () => phone.matches;

function show(shown) {
    if (get(touch).shown === shown) return;
    letGo();
    touch.update((t) => ({ ...t, shown }));
}

export function watchTouch() {
    const draw = () => (drawn = true, requestAnimationFrame(draw));
    draw();
    touch.set({ shown: isPhone(), set: '', wide: false });
    const on = (name, act) => addEventListener(name, act, { capture: true, passive: true });
    on('pointerdown', (e) => show(e.pointerType === 'touch'));
    on('keydown', (e) => e.isTrusted && show(false));
    setInterval(() => {
        const pads = [...(navigator.getGamepads?.() ?? [])].filter(Boolean);
        if (pads.some((p) => p.buttons.some((b) => b.pressed) || p.axes.slice(0, 4).some((a) => Math.abs(a) > 0.5 && Math.abs(a) <= 1))) show(false);
    }, 100);
    for (const name of ['blur', 'pagehide']) on(name, letGo);
    document.addEventListener('visibilitychange', letGo);
    // Phones start the sound only inside the event of a tap, and stop it for a call
    for (const name of ['pointerup', 'touchend', 'click', 'keydown']) {
        on(name, () => {
            const sound = window.Module?.lr2Sound?.context;
            if (sound && sound.state !== 'running') sound.resume().catch(() => {});
        });
    }
    if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhone: heard with the ring switch off, as other games
    stayAwake();
    document.addEventListener('visibilitychange', stayAwake); // it is taken away with the page
    return answer;
}

async function stayAwake() {
    if (document.visibilityState !== 'visible') return;
    try {
        await navigator.wakeLock?.request('screen');
    } catch {
        // battery saver, or not allowed: the screen goes dark as always
    }
}
