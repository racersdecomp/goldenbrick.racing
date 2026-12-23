// Two players on one network (racers2-plus, NETWORKING.md "Two players on one network"). A browser shows a page this computer's local address only
// if the page may use the microphone or the camera; else the other player gets a made-up name, which some networks do not find. The game calls
// Module.askForAddress when that is why two do not connect; lib/NearbyWindow.svelte explains and asks. No sound is used: the stream ends at once.
import { get } from 'svelte/store';
import { nearby } from '../stores.js';

export const firefox = 'mozInnerScreenX' in window;
export const safari = !firefox && !('chrome' in window) && /^Apple/.test(navigator.vendor);

let finish = null; // the game's promise, while the window is open
let once = false; // Firefox allowed it, without "Remember": it does not ask again until the page is loaded again
let status = null; // the browser's PermissionStatus, watched while the window is open

const permission = async (device) => {
    try {
        return await navigator.permissions.query({ name: device });
    } catch {
        return null; // this browser does not say
    }
};

// Whether the address is hidden now. "granted" does not tell: Firefox says so too when it was not told to remember, and goes on hiding.
async function hidden() {
    const peer = new RTCPeerConnection();
    try {
        const found = new Promise((done) => {
            peer.onicecandidate = ({ candidate }) => {
                if (!candidate) done(true);
                else if (/ typ host/.test(candidate.candidate) && !candidate.candidate.includes('.local ')) done(false);
            };
            setTimeout(() => done(true), 1500);
        });
        peer.createDataChannel('');
        await peer.setLocalDescription();
        return await found;
    } finally {
        peer.close();
    }
}

function settle(yes) {
    const done = finish;
    finish = null;
    if (status) status.onchange = null;
    status = null;
    nearby.set(null);
    if (!done) return;
    document.getElementById('canvas').focus();
    done(yes);
}

const show = (step) => finish && nearby.update((n) => ({ ...n, step }));

async function start() {
    const mine = finish;
    const kinds = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).map((d) => d.kind);
    const device = kinds.includes('audioinput') || !kinds.includes('videoinput') ? 'microphone' : 'camera';
    const now = await permission(device);
    if (finish !== mine) return;
    status = now;
    // allowed in the browser's settings meanwhile
    if (status) status.onchange = async () => status?.state === 'granted' && !(await hidden()) && finish === mine && settle(true);
    const none = !kinds.includes('audioinput') && !kinds.includes('videoinput');
    nearby.set({ device, step: now?.state === 'denied' ? 'blocked' : none ? 'none' : once ? 'once' : 'offer' });
}

// The game's question. -> true: the address can be seen now
export function askForAddress() {
    if (!navigator.mediaDevices?.getUserMedia) return Promise.resolve(false);
    settle(false);
    return new Promise((done) => {
        finish = done;
        start().catch(() => settle(false));
    });
}

export const askNoMore = () => settle(false);

// The player's click: the only place that asks the browser
export async function allow() {
    const mine = finish, { device } = get(nearby);
    show('asking');
    let stream = null, why = '';
    try {
        stream = await navigator.mediaDevices.getUserMedia(device === 'camera' ? { video: true } : { audio: true });
        stream.getTracks().forEach((track) => track.stop());
    } catch (error) {
        why = error.name;
    }
    const still = await hidden().catch(() => true);
    if (!mine || finish !== mine) return;
    if (!still) return settle(true);
    if (stream && !firefox) return settle(true); // a browser this page does not know: the game tries
    if (stream) {
        once = true;
        return show('once');
    }
    const state = (await permission(device))?.state;
    if (finish !== mine) return;
    if (why === 'NotFoundError') show('none');
    else if (state === 'prompt') settle(false); // closed without an answer
    else show('blocked');
}
