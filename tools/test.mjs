// `node site.mjs test`: dist/ and game/ in headless Chrome, with the site and the room service in Cloudflare's local runtime.
// The game itself is compared with the native build elsewhere: racers2-plus's tools/web_replay.py --site.
import { spawn } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createSocket } from 'node:dgram';
import { createServer } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import path from 'node:path';
import { toolchainOf } from './build.mjs';
import { made } from './saves_test.mjs';

const site = path.dirname(import.meta.dirname);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const list = JSON.parse(readFileSync(path.join(site, 'game/game.json'), 'utf8'));
let chrome = process.env.LR2_BROWSER;

const freePort = () => new Promise((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(String(port))); });
});

// A Chrome with a profile of its own, one tab
export class Browser {
    logs = [];
    requests = [];
    addresses = []; // whole ones, of all but pages
    waiting = new Map();
    id = 0;

    static async start(...switches) {
        const b = new Browser();
        b.profile = mkdtempSync(path.join(tmpdir(), 'goldenbrick-'));
        b.process = spawn(chrome, [`--user-data-dir=${b.profile}`, '--remote-debugging-port=0', '--no-first-run', '--headless=new',
            '--window-size=1000,640', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader',
            '--use-vulkan=swiftshader', '--enable-unsafe-swiftshader', ...switches, 'about:blank'], { stdio: 'ignore' }); // as racers2-plus's tools/web_browser.mjs
        let page;
        for (let i = 0; !page; i++) {
            await sleep(300);
            try {
                const port = readFileSync(path.join(b.profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
                page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
            } catch (e) {
                if (i > 60) throw e;
            }
        }
        return b.connect(page.webSocketDebuggerUrl);
    }

    // Another tab of the same browser
    async tab() {
        const t = new Browser(), port = readFileSync(path.join(this.profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
        return t.connect((await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()).webSocketDebuggerUrl);
    }

    async connect(address) {
        const b = this;
        b.ws = new WebSocket(address);
        await new Promise((ok, no) => { b.ws.onopen = ok; b.ws.onerror = no; });
        b.ws.onmessage = ({ data }) => {
            const m = JSON.parse(data);
            if (m.id) { b.waiting.get(m.id)?.(m); b.waiting.delete(m.id); }
            if (m.method === 'Runtime.consoleAPICalled') b.logs.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
            if (m.method === 'Runtime.exceptionThrown') b.logs.push('Uncaught ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
            if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') b.logs.push(`[error] ${m.params.entry.text}`);
            if (m.method === 'Runtime.bindingCalled') b.called?.(m.params.payload);
            if (m.method === 'Inspector.targetCrashed') b.logs.push('THE TAB CRASHED');
            if (m.method === 'Network.requestWillBeSent') {
                b.requests.push(new URL(m.params.request.url).pathname);
                if (m.params.type !== 'Document') b.addresses.push(m.params.request.url);
            }
        };
        for (const d of ['Runtime', 'Log', 'Page', 'Network', 'Inspector']) await b.send(d + '.enable');
        return b;
    }

    send(method, params = {}) {
        return new Promise((r) => { this.waiting.set(++this.id, r); this.ws.send(JSON.stringify({ id: this.id, method, params })); });
    }

    async eval(expression) {
        const { result } = await Promise.race([this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }),
            sleep(20000).then(() => ({ result: {} }))]);
        if (result?.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
        return result?.result?.value;
    }

    async until(expression, seconds = 45) {
        for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) {
            if (this.logs.some((l) => /TAB CRASHED/.test(l))) throw new Error('the tab crashed');
            if (await this.eval(expression).catch(() => false)) return;
        }
        const page = await this.eval(`document.querySelector('main')?.innerText.slice(-700)`).catch(() => '');
        throw new Error(`waited ${seconds} s for ${expression}\n  ${page}\n  ${this.logs.slice(-8).join('\n  ')}`);
    }

    async open(url) {
        this.logs = [];
        this.requests = [];
        this.addresses = [];
        await this.send('Page.navigate', { url });
        await this.until('!!document.querySelector(".brick")', 20);
    }

    click = (text) => this.eval(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(text)})).click()`);
    said = (text, seconds = 45) => {
        const from = this.logs;
        return this.waitFor(() => from.some((l) => l.includes(text)), `"${text}"`, seconds);
    };

    async waitFor(test, what, seconds) {
        for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) {
            if (test()) return;
            if (this.logs.some((l) => /TAB CRASHED|^crashed/.test(l))) break;
        }
        throw new Error(`waited for ${what}\n  ${this.logs.slice(-8).join('\n  ')}`);
    }

    async stop() {
        await Promise.race([this.send('Browser.close'), sleep(3000)]);
        this.process.kill();
        await sleep(300);
        rmSync(this.profile, { recursive: true, force: true, maxRetries: 5 });
    }
}

function expect(ok, what) {
    if (!ok) throw new Error(what);
}

// A replay of the menu (platform/Replay.h): the program runs to its end without a person or a clock.
const SHORT = 'stay&env=LR2_REPLAY=/replay.txt&env=LR2_REPLAY_FRAMES=90';
const data = (b) => b.requests.filter((r) => r.startsWith('/data/') && r.endsWith('.br'));
const names = (parts) => parts.map((p) => `/data/${p.name}.br`);

const tests = {
    // the Download page: from the front page, what it links to, a phone's width, back; and by its own address
    async download(b, { home }) {
        await b.open(home);
        await b.click('Download');
        await b.until(`document.querySelector('h1')?.textContent === 'Download' && location.hash === '#download'`);
        const links = await b.eval(`[...document.querySelectorAll('article a')].map((a) => a.href)`);
        for (const [what, type] of [['/linux/lr2-plus-linux.', /./], ['/linux/install.sh', /^text\/plain/], ['/linux/install.desktop', /desktop/], ['/windows/lr2-plus-windows.', /zip/]]) {
            const link = links.find((l) => new URL(l).pathname.startsWith(what));
            expect(link, `no link to ${what}`);
            const r = await fetch(link), bytes = new Uint8Array(await r.arrayBuffer());
            expect(r.ok && bytes.length && type.test(r.headers.get('content-type') ?? ''), `${link}: ${r.status} ${r.headers.get('content-type')}`);
            if (what.endsWith('.sh')) expect(new TextDecoder().decode(bytes).startsWith('#!/bin/sh'), 'install.sh is something else');
        }
        const command = await b.eval(`document.querySelector('.command code').textContent`);
        expect(command === 'curl -fsSL https://goldenbrick.racing/linux/install.sh | sh', command);
        await b.eval(`document.documentElement.scrollTop = 0`);
        await picture(b, 'download');
        await b.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 1, mobile: true });
        expect(await b.eval('document.documentElement.scrollWidth <= innerWidth'), 'wider than a phone');
        await picture(b, 'download-phone');
        await b.click('Back');
        await b.until(`document.querySelector('h1')?.textContent === 'Golden Brick Racing'`);
        await picture(b, 'front-phone');
        await b.send('Emulation.clearDeviceMetricsOverride');
        await picture(b, 'front');
        await b.open(home + '#read-me').catch(() => {}); // this page has no brick
        await b.until(`document.querySelector('h1')?.textContent === 'Read Me'`);
        await b.eval(`document.querySelector('article a[href="#download"]').click()`);
        await b.until(`document.querySelector('h1')?.textContent === 'Download'`);
    },

    // first visit: one download, the first movie when it plays, the picture's size, saves; the second visit takes nothing from the network
    async classic(b, { home }) {
        await b.open(home);
        await b.click('Run Classic');
        await b.said('starting classic');
        await b.until('Module.canvas.classList.contains("placed")');
        const box = await b.eval('(() => { const r = Module.canvas.getBoundingClientRect(); return [r.width / r.height, Module.canvas.width / Module.canvas.height]; })()');
        expect(box.every((r) => Math.abs(r - 4 / 3) < 0.01), `not 4:3: ${box}`);
        const logo = list.movies.find((m) => /lego splash/i.test(m.path));
        await b.waitFor(() => data(b).includes(names([logo])[0]), 'the first movie', 20);
        expect(names(list.parts).every((p) => data(b).includes(p)), 'not every part was asked for');
        expect(!data(b).includes(names([list.movies.find((m) => /xalax/i.test(m.path))])[0]), 'a movie nobody plays was fetched');
        await b.eval(`(async () => { Module.FS.writeFile('/libsdl/LEGO Media/test', 'classic'); })()`);
        await sleep(6000); // saves are written every five seconds
        await b.open(home + '?' + SHORT);
        await b.click('Run Classic');
        await b.said('the game ended');
        expect(!data(b).length, `asked again for ${data(b)}`);
        expect(await b.eval(`Module.FS.readFile('/libsdl/LEGO Media/test', { encoding: 'utf8' })`) === 'classic', 'the file is gone');
    },

    // the window's shape, resizing, the room service's address; the crash page
    async plus(b, { home, rooms }) {
        await b.open(home);
        await b.eval(`localStorage.setItem('goldenbrick.config', JSON.stringify({ skipMovies: true }))`);
        await b.open(home);
        await b.click('Run Plus');
        await b.said('starting plus');
        await b.until('Module.canvas.width === innerWidth && Module.canvas.height === innerHeight');
        expect(await b.eval('Module.ENV.LR2_ROOMS') === `ws://127.0.0.1:${rooms}`, 'the room service');
        await b.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 500, deviceScaleFactor: 2, mobile: false });
        await b.until('Module.canvas.width === 2400 && Module.canvas.height === 1000');
        await sleep(3000);
        expect(data(b).length === list.parts.length, 'a movie was fetched, although they are to be skipped');
        await b.eval(`{ const e = new WebAssembly.RuntimeError('a test'); e.stack = 'f@lr2.wasm:1'; Module.onAbort(e); }`); // as Firefox's: no message in it
        await b.until(`document.body.textContent.includes('The game stopped')`);
        expect(await b.eval(`/RuntimeError: a test\\nf@/.test(document.querySelector('pre').textContent)`), 'the crash page leaves out what went wrong');
        await b.click('Back to the start');
        await b.until(`!!document.querySelector('.brick')`);
    },

    // the page's full screen outlives the game's start, and F11 is left to the browser. Headless Chrome refuses full screen: a stand-in
    async fullscreen(b, { home }) {
        await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `
            Object.defineProperty(Document.prototype, 'fullscreenElement', { get() { return window.isFull ? this.documentElement : null; } });
            Element.prototype.requestFullscreen = async () => { window.isFull = true; };
            Document.prototype.exitFullscreen = async () => { window.isFull = false; };` });
        for (const version of ['Classic', 'Plus']) {
            await b.open(home);
            await b.eval(`localStorage.setItem('goldenbrick.config', JSON.stringify({ skipMovies: true, fullscreen: true }))`);
            await b.open(home);
            await b.click('Run ' + version);
            await b.said('starting ' + version.toLowerCase());
            await b.until('Module.canvas.width > 300'); // SDL has made its window
            await sleep(2000);
            expect(await b.eval('window.isFull'), `${version} left full screen`);
            const kept = (key) => b.eval(`!Module.canvas.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', code: '${key}', bubbles: true, cancelable: true }))`);
            expect(await kept('F10') && !(await kept('F11')), `${version} keeps F11 from the browser`);
        }
    },

    // without JSPI
    async asyncify(b, { home }) {
        await b.open(`${home}?asyncify&${SHORT}`);
        await b.click('Run Plus');
        await b.said('the game ended', 58);
        expect(await b.eval('!Asyncify.currData'), 'the page took a waiting game for one that ended');
        expect(b.requests.some((r) => r.startsWith('/play/plus-asyncify')), 'another program ran');
    },


    // two players in a room of the service that the site names: every tick of a race is the same on both sides
    // Whoever opens a room looks at another window next, to pass on the code: the room must answer all the same.
    async hidden(b, { home }) {
        const other = await Browser.start();
        const start = async (side, room) => {
            await side.open(home);
            await side.eval(`localStorage.setItem('goldenbrick.config', JSON.stringify({ skipMovies: true }))`);
            await side.open(`${home}?stay&env=LR2_GFX_NOPRESENT=1&args=${encodeURIComponent(['/netroom', room, '/netlog', '/dev/stdout'].join())}`);
            await side.click('Run Plus');
        };
        try {
            await start(b, 'host');
            const code = () => b.logs.map((l) => / room ([A-Z0-9]{6}), number 1/.exec(l)?.[1]).find(Boolean);
            await b.waitFor(code, 'a room code', 30);
            await (await b.tab()).send('Page.bringToFront');
            await b.until('document.hidden', 5);
            await start(other, code());
            await Promise.all([b.said('connected with player 2', 40), other.said('connected with player 1', 40)]);
            expect(await b.eval('document.hidden'), 'the page was shown again');
        } finally {
            await other.stop();
        }
    },
    async online(b, { home }) {
        const other = await Browser.start();
        const start = async (side, room) => {
            const args = ['/netroom', room, '/netauto', '/netplayers', '2', '/netend', '600', '/netspeed', '4', '/netlog', '/dev/stdout', '/netstates', '/states.txt'];
            // nothing is drawn, and the next frame comes at once: headless Chrome is slow at both
            await side.send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 4)' });
            await side.open(home);
            await side.eval(`localStorage.setItem('goldenbrick.config', JSON.stringify({ skipMovies: true }))`);
            await side.open(`${home}?stay&env=LR2_GFX_NOPRESENT=1&args=${encodeURIComponent(args.join())}`);
            await side.click('Run Plus');
        };
        try {
            await start(b, 'host');
            const code = () => b.logs.map((l) => / room ([A-Z0-9]{6}), number 1/.exec(l)?.[1]).find(Boolean);
            await b.waitFor(code, 'a room code', 30);
            await start(other, code());
            await Promise.all([b.said('the game ended', 58), other.said('the game ended', 58)]);
            const [one, two] = await Promise.all([b, other].map(async (side) =>
                new Map((await side.eval(`Module.FS.readFile('/states.txt', { encoding: 'utf8' })`)).split('\n').map((l) => l.split(' '))
                    .filter((l) => l.length === 6 && l[5].length === 8).map((l) => [l[0] + ' ' + l[1], l.slice(2).join(' ')]))));
            const both = [...one.keys()].filter((k) => two.has(k));
            expect(both.length > 500, `only ${both.length} ticks on both sides`);
            expect(both.every((k) => one.get(k) === two.get(k)), 'the sides differ');
        } finally {
            await other.stop();
        }
    },
};

// A phone: its size, no mouse, real touches through DevTools
async function phone(b, width = 844, height = 390) {
    await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `(function wait() { const M = window.Module; if (!M?.touch) return setTimeout(wait, 5);
        const f = M.touch; M.touch = (set) => (window.set = set, window.held = f(set)); })()` }); // what the game asked for last, and got
    const down = new Map();
    const send = (type, points) => b.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, [x, y]]) => ({ id, x, y })) });
    b.finger = async (id, x, y) => { const type = down.has(id) ? 'touchMove' : 'touchStart'; down.set(id, [x, y]); await send(type, [...down]); };
    b.lift = async (id) => { const at = down.get(id); down.delete(id); await send('touchEnd', [[id, at]]); };
    b.hold = async (id, name) => {
        const at = await b.eval(`(() => { const r = document.querySelector('[data-hold="${name}"]')?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2]; })()`);
        if (at) await b.finger(id, ...at);
        return !!at;
    };
    b.tap = async (name) => { if (await b.hold(9, name)) { await sleep(90); await b.lift(9); } };
}
const [MENU, RACE, CODE, NAME] = [1, 2, 5, 6]; // Platform::eTouchSet
const race = (n) => `(held >> ${n} & 1) === 1`; // a button of the race
async function toRace(b) {
    await b.until(`window.set === ${MENU}`);
    await sleep(2000);
    await b.tap('ok');
    await sleep(3000); // the next menu opens; "down" before that would lead into the adventure
    await b.tap('down');
    await sleep(500);
    for (const end = Date.now() + 30000; Date.now() < end && await b.eval('set') !== RACE; await sleep(800)) await b.tap('ok');
    expect(await b.eval('set') === RACE, 'the menus did not lead into a race');
}

// On a phone, both versions: from the menu into a race and out of it, by touch alone; two fingers; a key puts the controls away and a finger brings them back
for (const version of ['classic', 'plus']) {
    tests['touch' + version] = async (b, { home }) => {
        await phone(b);
        await b.open(home);
        await b.until(`document.body.textContent.includes('The first start downloads 2')`, 10);
        await b.eval(`localStorage.setItem('goldenbrick.config', JSON.stringify({ skipMovies: true }))`);
        await b.open(home);
        await b.click('Run ' + (version === 'plus' ? 'Plus' : 'Classic'));
        await toRace(b);
        await b.hold(1, 'go');
        await b.finger(2, 170, 290);
        await b.finger(2, 100, 290);
        await b.until(`${race(0)} && (held >> 21 & 255) === 129`, 5); // go, and hard to the left
        await b.lift(2);
        await b.until(`${race(0)} && (held >> 21 & 255) === 0`, 5);
        await b.lift(1);
        await b.until(`(held & 0x1fffffff) === 0`, 5);
        expect(await b.eval('scrollY === 0 && visualViewport.scale === 1'), 'the page has moved');
        await b.tap('pause');
        await b.until(`set === ${MENU} && !!document.querySelector('[data-hold=ok]')`, 10);
        for (let i = 0; i < 6 && await b.eval('set') !== RACE; i++) { // go on; the menu takes no key while it opens
            await sleep(700);
            await b.tap('ok');
            await sleep(300);
        }
        expect(await b.eval('set') === RACE, 'the pause does not end');
        await key(b, 'KeyP');
        await b.until(`!document.querySelector('.touch') && held === 0`, 5);
        await b.finger(1, 400, 200);
        await b.lift(1);
        await b.until(`!!document.querySelector('.touch .go')`, 5).catch(async (e) => {
            await picture(b, version);
            throw new Error('the controls do not come back: ' + await b.eval(`JSON.stringify([set, held, document.querySelector('.touch')?.className, performance.now()])`));
        });
        await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); // held upright
        await b.until(`(() => { const r = Module.canvas.getBoundingClientRect(), go = document.querySelector('.go').getBoundingClientRect(); return r.top === 0 && r.bottom < 300 && go.top > r.bottom && go.right <= innerWidth; })()`, 10);
        expect(!b.logs.some((l) => /^crashed|Uncaught/.test(l)), 'an error');
    };
}

// Plus, a phone in Sandy Bay's world: beside the hidden plane (racers2-plus, PLUS.md "Hidden planes") by script, then by touch: the thumb climbs, banks and
// dives, and the talk button leads back into the car
tests.touchflight = async (b, { home }) => {
    const keys = '6:RIGHT/D:70,6.16:UP/D:70,6.32:UP/D:70,6.48:RIGHT/D:70,6.64:LEFT/D:70,6.8:DOWN/D:70,6.96:DOWN/D:70,7.12:LEFT/D:70,9:ENTER/D,10:DOWN/D,11:ENTER/D,14.5:ENTER/D,16.5:ENTER/D,18.5:ENTER/D,20.5:ENTER/D,22.5:ENTER/D,24.5:ENTER/D,26.5:ENTER/D,28.5:ENTER/D,30.5:ENTER/D';
    await phone(b);
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `(function wait() { const M = window.Module; if (!M?.preRun) return setTimeout(wait, 1);
        M.preRun.push(() => M.FS.writeFile('/actions.txt', 'teleport 31500 -37800 2600 31500 0\\n')); })()` });
    await b.open(home);
    await b.eval(`localStorage.setItem('goldenbrick.config', JSON.stringify({ skipMovies: true }))`);
    const env = ['LR2_REPLAY=/replay.txt', `LR2_REPLAY_KEYS=${keys}`, 'LR2_REPLAY_FRAMES=20000', 'LR2_REPLAY_ACTIONS=/actions.txt', 'LR2_REPLAY_PLANE=/plane.txt', 'LR2_REPLAY_TOUCH=1'];
    await b.open(`${home}?stay&args=${encodeURIComponent('/foyer,/noautosave')}${env.map((e) => '&env=' + encodeURIComponent(e)).join('')}`);
    await b.click('Run Plus');
    // a line: time, state, mode (2: flies), x, y, z, yaw, pitch, bank
    const now = `Module.FS.readFile('/plane.txt', { encoding: 'utf8' }).trim().split('\\n').at(-1).split(' ').map(Number)`;
    await b.until(`${now}[2] === 2 && ${now}[4] > 30 && set === 3`, 80); // a replay takes its time
    await b.finger(2, 170, 290);
    await b.finger(2, 170, 240);
    await b.until(`(held >> 19 & 3) === 1 && ${now}[7] > 0.45`, 10);
    await b.finger(2, 220, 240);
    await b.until(`${now}[8] > 0.5`, 10);
    await picture(b, 'flight');
    await b.finger(2, 170, 335);
    await b.until(`(held >> 19 & 3) === 2 && ${now}[7] < -0.2`, 10);
    await b.lift(2);
    await b.until('(held >> 19 & 3) === 0', 5);
    await b.tap('talk');
    await b.until(`${now}[2] === 0`, 10);
};

// Two phones: one types a name and the room's code by touch, both drive by touch, and every tick is the same on both
tests.touchonline = async (b, { home }) => {
    const other = await Browser.start();
    const start = async (side, more) => {
        await phone(side);
        await side.open(home);
        await side.eval(`localStorage.setItem('goldenbrick.config', JSON.stringify({ skipMovies: true }))`);
        await side.open(`${home}?stay&args=${encodeURIComponent([...more, '/netauto', '/netplayers', '2', '/netend', '900', '/netlog', '/dev/stdout', '/netstates', '/states.txt'].join())}`);
        await side.click('Run Plus');
    };
    try {
        await start(b, ['/netroom', 'host']);
        const code = () => b.logs.map((l) => / room ([A-Z0-9]{6}), number 1/.exec(l)?.[1]).find(Boolean);
        await b.waitFor(code, 'a room code', 30);
        await start(other, []);
        await other.until(`window.set === ${MENU}`);
        await sleep(2500);
        // MULTIPLAYER, and ONLINE with ROOM CODE, which begins at the same place; again and again, as a menu that is still opening takes nothing
        for (let i = 0; i < 50 && await other.eval('set') !== CODE; i++) {
            await other.finger(1, ...(i % 2 ? [422, 187] : [526, 183]));
            await sleep(80);
            await other.lift(1);
            await sleep(700);
        }
        if (await other.eval('set') !== CODE) {
            await picture(other, 'online');
            throw new Error("the menus did not lead to the room's code");
        }
        // YOUR RACER, on the same page, and its NAME; nothing asks for it, and it is there at the next start
        for (let i = 0; i < 20 && await other.eval('set') !== NAME; i++) {
            await other.finger(1, 422, i % 2 ? 82 : 255); // each does nothing on the other's page
            await sleep(80);
            await other.lift(1);
            await sleep(700);
        }
        expect(await other.eval('set') === NAME, 'NAME does not lead to its letters');
        await sleep(700); // the page opens
        for (const letter of 'ZOE X') await other.tap(letter);
        await picture(other, 'name');
        await other.tap('\\b');
        await other.tap('7');
        await sleep(700); // the last letter has arrived
        await other.tap('ok');
        await other.until(`set !== ${NAME}`, 10);
        await sleep(900);
        await picture(other, 'racer');
        await other.tap('back');
        await sleep(900);
        await other.finger(1, 422, 183);
        await sleep(80);
        await other.lift(1);
        await other.until(`set === ${CODE}`, 10);
        const profile = await other.eval(`Module.FS.readFile('/libsdl/LEGO Media/LEGO Racers 2/Games/LEGO Racers 2/profile.cfg', { encoding: 'utf8' })`);
        expect(/^name ZOE 7$/m.test(profile) && /^driver \d/m.test(profile), 'the name is not kept: ' + profile);
        await picture(other, 'door');
        for (const letter of code()) {
            await other.tap(letter);
        }
        await other.tap('ok');
        const sides = [b, other];
        await Promise.all([b.said('connected with player 2', 40), other.said('connected with player 1', 40)]);
        await Promise.all(sides.map((s) => s.until(`set === ${RACE}`, 40)));
        let driving = true;
        const over = Promise.all(sides.map((s) => s.said('the game ended', 75))).finally(() => (driving = false));
        await Promise.all(sides.map(async (s, i) => {
            await s.hold(1, 'go');
            await s.finger(2, 170, 290);
            for (let n = 0; driving; n++) {
                await s.finger(2, 170 + (n + i & 1 ? 25 : -25), 290);
                await sleep(500);
                if (n % 4 === 3) await s.hold(3, 'boost'), await sleep(100), await s.lift(3);
                if (n === 12) await picture(s, 'race' + i);
            }
        }));
        await over;
        const [one, two] = await Promise.all(sides.map(async (side) =>
            new Map((await side.eval(`Module.FS.readFile('/states.txt', { encoding: 'utf8' })`)).split('\n').map((l) => l.split(' '))
                .filter((l) => l.length === 6 && l[5].length === 8).map((l) => [l[0] + ' ' + l[1], l.slice(2).join(' ')]))));
        const both = [...one.keys()].filter((k) => two.has(k));
        expect(both.length > 800, `only ${both.length} ticks on both sides: ${one.size}, ${two.size}; ${[...one.keys()].at(-1)}, ${[...two.keys()].at(-1)}\n  ${sides.map((s) => s.logs.slice(-5).join('\n  ')).join('\n --\n  ')}`);
        expect(both.every((k) => one.get(k) === two.get(k)), 'the sides differ');
    } finally {
        await other.stop();
    }
};

// Two players on one network whose hidden names are not found: a STUN server that gives everybody the same public address, and candidates whose
// name is changed on the way. `play` gets both sides when they have failed to connect.
async function apart(b, home, play, host = '', join = host) {
    const stun = createSocket('udp4');
    stun.on('message', (ask, from) => {
        const answer = Buffer.alloc(32);
        answer.writeUInt16BE(0x0101, 0);
        answer.writeUInt16BE(12, 2);
        ask.copy(answer, 4, 4, 20);
        answer.writeUInt32BE(0x00200008, 20); // XOR-MAPPED-ADDRESS
        answer.writeUInt16BE(1, 24);
        answer.writeUInt16BE(from.port ^ 0x2112, 26);
        answer.writeUInt32BE((0xc0000201 ^ 0x2112a442) >>> 0, 28); // 192.0.2.1: nobody's
        stun.send(answer, from.port, from.address);
    });
    await new Promise((r) => stun.bind(0, r));
    const here = Object.values(networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address;
    if (!here) throw new Error('this computer has no network');
    const sides = [];
    const start = async (room, more) => {
        const side = await Browser.start('--use-fake-device-for-media-stream');
        sides.push(side);
        side.asked = 0;
        side.answer = 'granted'; // what the player says to the browser. Headless Chrome cannot show its question: it is answered beforehand
        side.permit = (setting) => side.send('Browser.setPermission', { permission: { name: 'microphone' }, setting, origin: home.slice(0, -1) });
        side.called = async () => {
            side.asked++;
            await side.permit(side.answer);
            await side.eval('answered()');
        };
        side.window = () => side.eval(`document.querySelector('.nearby')?.innerText ?? ''`);
        await side.send('Runtime.addBinding', { name: 'question' });
        await side.send('Page.addScriptToEvaluateOnNewDocument', { source: `
            const Peer = RTCPeerConnection;
            window.RTCPeerConnection = class extends Peer {
                constructor(c) { super(c?.iceServers ? { iceServers: [{ urls: 'stun:${here}:${stun.address().port}' }] } : c); }
                addIceCandidate(c) { return super.addIceCandidate({ ...c, candidate: c.candidate.replace(/[0-9a-f-]{36}\\.local/, crypto.randomUUID() + '.local') }); }
            };
            const media = navigator.mediaDevices, ask = media?.getUserMedia.bind(media);
            window.streams = [];
            if (media) media.getUserMedia = async (what) => {
                await new Promise((done) => { window.answered = done; question(JSON.stringify(what)); });
                const stream = await ask(what);
                streams.push(stream);
                return stream;
            };
            ${more}` });
        await side.open(home);
        await side.eval(`localStorage.setItem('goldenbrick.config', JSON.stringify({ skipMovies: true }))`);
        await side.open(`${home}?stay&env=LR2_GFX_NOPRESENT=1&args=${encodeURIComponent(['/netroom', room, '/netlog', '/dev/stdout'].join())}`);
        await side.click('Run Plus');
        return side;
    };
    try {
        const one = await start('host', host);
        const code = () => one.logs.map((l) => / room ([A-Z0-9]{6}), number 1/.exec(l)?.[1]).find(Boolean);
        await one.waitFor(code, 'a room code', 40);
        await play(one, await start(code(), join));
    } finally {
        stun.close();
        await Promise.all(sides.map((s) => s.stop()));
    }
}
const HIDDEN = 'browser hides the address';
const isOpen = (side) => side.until(`document.querySelector('.nearby')?.innerText.includes(${JSON.stringify(HIDDEN)})`, 30);
const together = (one, two) => Promise.all([one.said('connected with player 2', 25), two.said('connected with player 1', 25)]).catch(async (e) => {
    throw new Error(`${e.message}\n -- the joiner: asked ${two.asked}, "${await two.window()}"\n  ${two.logs.slice(-8).join('\n  ')}`);
});
const quiet = async (side) => {
    expect(await side.eval(`streams.length === 1 && streams[0].getTracks().every((t) => t.readyState === 'ended')`), 'the microphone is still on');
    expect(!(await side.window()), 'the window is still there');
};
const key = (side, name) => side.send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: name });

// The joiner takes longer to answer than the room waits for anybody, allows it by key, and the two connect. The opener's window goes by itself.
tests.nearby = (b, { home }) => apart(b, home, async (one, two) => {
    await Promise.all([isOpen(one), isOpen(two)]);
    await sleep(25000); // past the 30 s after which the opener lets go of a silent caller
    expect(!one.asked && !two.asked, 'asked without the button');
    expect(await isOpen(two) === undefined && two.logs.every((l) => !/no way to number/.test(l)), 'the time ran out');
    await key(two, 'ArrowRight');
    expect(await two.eval('document.activeElement.textContent') === 'Not now', 'the arrow does not move');
    await key(two, 'ArrowRight');
    await key(two, 'Enter');
    await together(one, two);
    await quiet(two);
    expect(two.asked === 1 && !one.asked && !(await one.window()), 'the opener was troubled');
});

// The opener's browser has it blocked: how to unblock. The moment it is allowed there, the two connect.
tests.nearbyblocked = (b, { home }) => apart(b, home, async (one, two) => {
    await Promise.all([isOpen(one), isOpen(two)]);
    one.answer = 'denied';
    await sleep(600);
    const [x, y] = await one.eval(`(() => { const r = document.querySelector('.nearby .yes').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await one.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await one.until(`document.querySelector('.nearby')?.innerText.includes('Click the icon')`, 10);
    await one.permit('granted');
    await together(one, two);
    expect(!(await one.window()) && !(await two.window()) && !two.asked, 'a window is still there');
});

// "Not now", by pad: nothing is asked, the game says why it failed. A side that has the permission already is not asked.
tests.nearbynot = (b, { home }) => {
    const pad = `window.pad = { id: 'a pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; navigator.getGamepads = () => [pad];`;
    // nothing gets through, whatever is allowed
    const wall = `const lost = RTCPeerConnection.prototype.addIceCandidate; RTCPeerConnection.prototype.addIceCandidate = async function (c) { if (c.candidate.includes('.local')) return lost.call(this, c); return Peer.prototype.addIceCandidate.call(this, { ...c, candidate: c.candidate.replace(/^(\\S+ \\S+ \\S+ \\S+) \\S+ \\d+/, '$1 192.0.2.7 40009') }); };`;
    return apart(b, home, async (one, two) => {
        await one.permit('granted');
        await isOpen(two);
        await sleep(600);
        await two.eval('pad.buttons[15].pressed = true'); // to the right
        await two.until(`document.activeElement.textContent === 'Not now'`, 5);
        await two.eval('pad.buttons[15].pressed = false');
        await sleep(200);
        await two.eval('pad.buttons[0].pressed = true');
        await two.until(`!document.querySelector('.nearby')`, 5);
        expect(await two.eval('navigator.getGamepads().length') === 0, 'the game sees the button that closed the window');
        await two.eval('pad.buttons[0].pressed = false');
        await two.until('navigator.getGamepads().length === 1', 5);
        await two.said('no connection to number 1', 30);
        await sleep(3000);
        expect(!one.asked && !two.asked && !(await two.window()) && !(await one.window()), 'asked all the same');
    }, wall, pad + wall);
};

// Keys (platform/Replay.h): 1 PLAYER, a new adventure with the first driver and the car as it is, as far as the first world;
const NEW_ADVENTURE = [...[6, 9, 13, 17], ...Array.from({ length: 20 }, (_, i) => 44 + i * 4)].map((t) => `${t}:ENTER/D`).join()
    + ',124:ESC/D,128:ESC/D,132:ESC/D,136:RIGHT/D,' + Array.from({ length: 15 }, (_, i) => `${140 + i * 4}:ENTER/D`).join();
// that adventure continued in Classic, and saved from the pause menu
const CLASSIC_SAVES = '6:ENTER/D,9:ENTER/D,12:DOWN/D,14:ENTER/D,17:LEFT/D,19:ENTER/D,40:ESC/D,41:DOWN/D,41.6:DOWN/D,42.2:DOWN/D,43:ENTER/D,45:LEFT/D,46:ENTER/D,49:ENTER/D';

// What the pages of this site and of the one before keep, from inside the page
const PAGE = `
    const answer = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const base64 = (bytes) => { let s = ''; for (const x of bytes) s += String.fromCharCode(x); return btoa(s); };
    const bytesOf = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    const old = async (folder, files) => { // as Emscripten's IDBFS writes them
        const request = indexedDB.open(folder, 21);
        request.onupgradeneeded = () => request.result.createObjectStore('FILE_DATA').createIndex('timestamp', 'timestamp', { unique: false });
        const db = await answer(request);
        if (files) {
            const tx = db.transaction('FILE_DATA', 'readwrite');
            for (const [name, text] of Object.entries(files)) tx.objectStore('FILE_DATA').put({ timestamp: new Date(1e12), mode: 0o100666, contents: bytesOf(text) }, folder + name);
            await new Promise((ok) => (tx.oncomplete = ok));
        }
        const store = db.transaction('FILE_DATA').objectStore('FILE_DATA'), found = {};
        for (const key of await answer(store.getAllKeys())) found[key.slice(folder.length)] = base64((await answer(db.transaction('FILE_DATA').objectStore('FILE_DATA').get(key))).contents);
        db.close();
        return found;
    };
    const put = async (files, slot) => { // the shared store, which the page has made; everything of the same second
        const db = await answer(indexedDB.open('goldenbrick-saves')), tx = db.transaction(['files', 'notes'], 'readwrite');
        for (const [key, text] of Object.entries(files)) tx.objectStore('files').put({ bytes: bytesOf(text), time: 1.7e12 }, key);
        if (slot) tx.objectStore('notes').put(slot, 'classicSlot');
        await new Promise((ok, no) => { tx.oncomplete = ok; tx.onabort = no; });
        db.close();
    };
    const kept = async () => {
        const db = await answer(indexedDB.open('goldenbrick-saves')), found = {}, tx = db.transaction(['files', 'copies', 'notes']);
        const all = (name) => Promise.all([answer(tx.objectStore(name).getAllKeys()), answer(tx.objectStore(name).getAll())]);
        const [[keys, files], [, copies], slot] = await Promise.all([all('files'), all('copies'), answer(tx.objectStore('notes').get('classicSlot'))]);
        db.close();
        keys.forEach((k, i) => (found[k] = base64(files[i].bytes)));
        return { times: Object.fromEntries(keys.map((k, i) => [k, files[i].time])), files: found, copies: copies.map((c) => ({ why: c.why, files: c.files.map(([k, x]) => [k, x && base64(x)]) })), slot };
    };`;
const inside = (b, code) => b.eval(`(async () => { ${PAGE} return ${code}; })()`);
const text64 = (bytes) => Buffer.from(bytes).toString('base64');
const SAVED = '/LEGO Media/LEGO Racers 2/Games/LEGO Racers 2/Saved Games/';
const bodyHas = (b, text, seconds = 20) => b.until(`document.body.textContent.includes(${JSON.stringify(text)})`, seconds);
const saves = async (b, home) => {
    await b.send('Page.navigate', { url: 'about:blank' });
    await b.send('Page.navigate', { url: home + '#saves' });
    await b.until(`!!document.querySelector('.saves li')`, 20);
};
// Gives the page's file field a file
const choose = (b, name, bytes) => b.eval(`(() => { const t = new DataTransfer(), field = document.querySelector('input[type=file]');
    t.items.add(new File([Uint8Array.from(atob('${text64(bytes)}'), (c) => c.charCodeAt(0))], '${name}')); field.files = t.files; field.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const press = (b, label) => b.eval(`(() => { const x = document.querySelector('[aria-label="${label}"]') || [...document.querySelectorAll('.saves button')].find((e) => e.textContent.trim() === '${label}');
    if (!x || x.disabled) throw new Error('cannot press ${label}'); x.click(); })()`);

// The saves of the first site, a database for each version, come into the shared store and stay where they are.
tests.migrate = async (b, { home }) => {
    const [one, two, three, four] = [1, 2, 3, 4].map((seed) => text64(made({ seed, name: 'SEED ' + seed })));
    const quiet = async () => { // the page's own work on the store is over
        await bodyHas(b, 'Classic plays');
        return inside(b, 'await kept()');
    };
    await b.open(home);
    const stay = await inside(b, `(await indexedDB.databases()).map((d) => d.name)`);
    expect(!stay.some((n) => n.startsWith('/saves')), `an old database came into being: ${stay}`);
    const classic = { [SAVED + 'GameSave']: two }, plus = { [SAVED + 'GameSave']: one, [SAVED + 'GameSave2']: three };
    await inside(b, `[await old('/saves-classic', ${JSON.stringify(classic)}), await old('/saves-plus', ${JSON.stringify(plus)})]`);

    // broken off in the middle: nothing of it is there
    const { result: { identifier } } = await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `
        const put = IDBObjectStore.prototype.put; let n = 0;
        IDBObjectStore.prototype.put = function (...a) { const r = put.apply(this, a); if (++n === 2) this.transaction.abort(); return r; };` });
    await b.open(home);
    await sleep(1000);
    let now = await inside(b, 'await kept()');
    expect(!Object.keys(now.files).length && !now.slot, 'broken off, but not undone');
    await b.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });

    for (const time of ['first', 'second']) {
        await b.open(home);
        now = await quiet();
        expect(JSON.stringify(now.files) === JSON.stringify({ 'saves/GameSave': one, 'saves/GameSave2': three, 'saves/GameSave3': two }), `${time}: ${Object.keys(now.files)}`);
        expect(now.slot === 3 && !now.copies.length, `${time}: Classic plays ${now.slot}`);
        await bodyHas(b, 'Classic plays save 3: SEED 2');
    }
    const same = async () => JSON.stringify(await inside(b, `[await old('/saves-classic'), await old('/saves-plus')]`)) === JSON.stringify([classic, plus]);
    expect(await same(), 'the old databases have changed');

    // the site is rolled back, Classic played there, and the site renewed
    await inside(b, `await old('/saves-classic', ${JSON.stringify({ [SAVED + 'GameSave']: four })})`);
    await b.open(home);
    now = await quiet();
    expect(now.files['saves/GameSave3'] === four && now.copies.some((c) => c.files.some(([, x]) => x === two)), 'what was played after a rollback');
    expect(now.files['saves/GameSave'] === one && Object.keys(now.files).length === 3, 'the others after a rollback');
};

// The Saves page: upload, refusal, undo, delete, everything down and up again
tests.backup = async (b, { home }) => {
    const [one, two] = [1, 2].map((seed) => made({ seed, name: 'SEED ' + seed }));
    const files = async () => (await inside(b, 'await kept()')).files;
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `
        window.down = []; const make = URL.createObjectURL; URL.createObjectURL = (x) => (down.push(x), make(x)); HTMLAnchorElement.prototype.click = () => {};` });
    await saves(b, home);
    await choose(b, 'GameSave', one.slice(0, -1));
    await bodyHas(b, 'Not a save of LEGO Racers 2');
    await choose(b, 'GameSave', one.map((x, i) => (i === 4000 ? x ^ 1 : x)));
    await bodyHas(b, 'Damaged');
    expect(!Object.keys(await files()).length, 'something was written');

    await choose(b, 'GameSave', one);
    await bodyHas(b, 'SEED 1');
    await press(b, 'Restore');
    await bodyHas(b, 'Restored');
    expect((await files())['saves/GameSave'] === text64(one), 'the upload');
    await choose(b, 'GameSave', two);
    await b.until(`!!document.querySelector('.saves select')`);
    await b.eval(`(() => { const s = document.querySelector('.saves select'); s.value = 1; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await press(b, 'Restore');
    await bodyHas(b, 'Replace save 1?');
    expect((await files())['saves/GameSave'] === text64(one), 'replaced without an answer');
    await press(b, 'Replace');
    await bodyHas(b, 'Restored');
    expect((await files())['saves/GameSave'] === text64(two), 'replaced');
    await press(b, 'Undo');
    await bodyHas(b, 'Undone');
    expect((await files())['saves/GameSave'] === text64(one), 'undone');

    // from the editor, unchanged: the same bytes
    await press(b, 'Edit save 1');
    await bodyHas(b, 'Golden bricks: 0 / 35');
    await press(b, 'Download');
    expect(await b.eval(`down.at(-1).arrayBuffer().then((x) => btoa(String.fromCharCode(...new Uint8Array(x))))`) === text64(one), 'an unchanged save is not the same');

    await saves(b, home);
    await press(b, 'Download everything');
    await b.eval(`down.at(-1).arrayBuffer().then((x) => { let s = ''; for (const c of new Uint8Array(x)) s += String.fromCharCode(c); sessionStorage.zip = btoa(s); })`);
    await press(b, 'Delete save 1');
    await press(b, 'Delete');
    await bodyHas(b, 'Save 1 deleted');
    expect(!Object.keys(await files()).length, 'deleted');
    await choose(b, 'all.zip', Buffer.from(await b.eval('sessionStorage.zip'), 'base64'));
    await bodyHas(b, 'Configuration of this page');
    await press(b, 'Restore');
    await press(b, 'Replace');
    await bodyHas(b, 'Restored');
    expect((await files())['saves/GameSave'] === text64(one), 'everything back');
};

const CONFIG = 'plus' + SAVED.replace('Saved Games/', 'plus.cfg');
const lines = (...l) => text64(Buffer.from(l.join('\n') + '\n'));
const equal = (a, b, what) => {
    const [x, y] = [a, b].map((o) => JSON.stringify(Object.entries(o).sort()));
    expect(x === y, `${what}: ${Object.keys(a).sort()}`);
};

// Copy and move on the Saves page: over a save, undone, broken off; what points to a slot goes along
tests.move = async (b, { home }) => {
    const [one, three, back, back3] = [1, 3, 11, 13].map((seed) => text64(made({ seed, name: 'SEED ' + seed })));
    const first = { 'saves/GameSave': one, 'saves/GameSave.bak': back, 'saves/GameSave3': three, 'saves/GameSave3.bak': back3, 'saves/GameSave3.previous': one, [CONFIG]: lines('alien 0', 'slot 1', 'elo 1016') };
    const now = () => inside(b, 'await kept()');
    const select = (slot) => b.eval(`(() => { const s = document.querySelector('.placing select'); s.value = ${slot}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await saves(b, home);
    await inside(b, `await put(${JSON.stringify(first)})`);
    await saves(b, home);
    await press(b, 'Copy save 1');
    await press(b, 'OK');
    await bodyHas(b, 'Save 1 copied to 2');
    equal((await now()).files, { ...first, 'saves/GameSave2': one }, 'the copy, without backups');
    await press(b, 'Undo');
    await bodyHas(b, 'Undone');
    equal((await now()).files, first, 'the copy undone');

    await press(b, 'Move save 1');
    await select(3);
    await press(b, 'OK');
    await bodyHas(b, 'Replace save 3 (SEED 3 ');
    equal((await now()).files, first, 'before the answer');
    await press(b, 'Cancel');
    await b.eval(`{ const put = IDBObjectStore.prototype.put; let n = 0; window.mend = () => (IDBObjectStore.prototype.put = put);
        IDBObjectStore.prototype.put = function (...a) { const r = put.apply(this, a); if (++n === 2) this.transaction.abort(); return r; }; }`);
    await press(b, 'OK');
    await press(b, 'Replace');
    await b.until(`!!document.querySelector('.saves .error')`);
    await b.eval('mend()');
    equal((await now()).files, first, 'broken off');
    if (!(await b.eval(`!!document.querySelector('.placing')`))) await press(b, 'Move save 1');
    await select(3);
    await press(b, 'OK');
    await press(b, 'Replace');
    await bodyHas(b, 'Save 1 moved to 3');
    let all = await now();
    equal(all.files, { 'saves/GameSave3': one, 'saves/GameSave3.bak': back, [CONFIG]: lines('alien 0', 'slot 3', 'elo 1016') }, 'the move');
    expect(all.slot === 3 && all.times['saves/GameSave3'] === 1.7e12, `Classic plays ${all.slot} after the move`);
    expect(all.copies.some((c) => c.why === 'Before moving' && c.files.some(([k, x]) => k === 'saves/GameSave3' && x === three)), 'what was replaced is not kept');
    await press(b, 'Undo');
    await bodyHas(b, 'Undone');
    all = await now();
    equal(all.files, first, 'the move undone');
    expect(all.slot === 1, `Classic plays ${all.slot} after undoing`);

    // Classic's own slot and Plus's stay when another save moves; changes in the editor go to where the save is now
    await press(b, 'Edit save 3');
    await bodyHas(b, 'Golden bricks: 0 / 35');
    await press(b, 'All');
    await b.eval(`location.hash = '#saves'`);
    await b.until(`!!document.querySelector('[aria-label="Move save 3"]')`);
    await press(b, 'Move save 3');
    await select(8);
    await press(b, 'OK');
    await bodyHas(b, 'Save 3 moved to 8');
    all = await now();
    expect(all.slot === 1 && all.files[CONFIG] === first[CONFIG] && all.files['saves/GameSave8'] === three && !all.files['saves/GameSave3'], 'another save moved');
    await press(b, 'Continue');
    await press(b, 'Save');
    await bodyHas(b, 'Saved');
    all = await now();
    expect(all.files['saves/GameSave8'] !== three && !all.files['saves/GameSave3'], 'the editor lost the save');
};

// Plus itself moves the slot in play over another save, whose file has the same size and time
tests.moved = async (b, { home }) => {
    const [one, two, back] = [1, 2, 11].map((seed) => text64(made({ name: 'SEED ' + seed, noise: false })));
    const keys = 'UP UP ENTER . . DOWN DOWN DOWN ENTER . . LEFT DOWN DOWN ENTER . LEFT ENTER . .'.split(' ').map((k, i) => (k === '.' ? '' : `${(8 + i * 0.4).toFixed(1)}:${k}/D`)).filter(Boolean).join();
    await saves(b, home);
    await inside(b, `await put(${JSON.stringify({ 'saves/GameSave': one, 'saves/GameSave.bak': back, 'saves/GameSave2': two, [CONFIG]: lines('slot 1') })}, 1)`);
    await b.eval(`localStorage.setItem('goldenbrick.config', JSON.stringify({ skipMovies: true }))`);
    await b.open(`${home}?stay&env=LR2_GFX_NOPRESENT=1&env=LR2_REPLAY=/replay.txt&env=LR2_REPLAY_FRAMES=520&env=LR2_REPLAY_KEYS=${encodeURIComponent(keys)}`);
    await b.click('Run Plus');
    await b.said('the game ended', 100);
    await sleep(1000);
    const { files, slot } = await inside(b, 'await kept()');
    expect(files['saves/GameSave2'] === one && files['saves/GameSave2.bak'] === back && !files['saves/GameSave'] && !files['saves/GameSave.bak'], `the move: ${Object.keys(files)}`);
    expect(Object.entries(files).some(([k, x]) => k.startsWith('saves/Old saves/') && x === two), 'the replaced save is gone');
    expect(slot === 2, `Classic plays ${slot}`);
    expect(Buffer.from(files[CONFIG], 'base64').toString().includes('slot 2\n'), 'the slot for the next start');
};

// The profile for online play: Plus makes and changes it, the saves stay what they are byte for byte, and Classic neither sees nor changes it
tests.profile = async (b, { home }) => {
    const [one, two] = [1, 2].map((seed) => text64(made({ name: 'SEED ' + seed, noise: false }))), KEY = CONFIG.replace('plus.cfg', 'profile.cfg');
    const first = { 'saves/GameSave': one, 'saves/GameSave3': two };
    const FILE = `/libsdl${SAVED.replace('Saved Games/', 'profile.cfg')}`;
    const now = async () => {
        const { files } = await inside(b, 'await kept()'), text = Buffer.from(files[KEY] || '', 'base64').toString('latin1');
        equal(Object.fromEntries(Object.entries(files).filter(([k]) => k.startsWith('saves/'))), first, 'the saves');
        return text;
    };
    const run = async (version, keys) => {
        const list = keys.split(' ').map((k, i) => (k === '.' ? '' : `${(8 + i * 0.4).toFixed(1)}:${k}/D`)).filter(Boolean).join();
        await b.eval(`localStorage.setItem('goldenbrick.config', JSON.stringify({ skipMovies: true }))`);
        await b.open(`${home}?stay&env=LR2_GFX_NOPRESENT=1&env=LR2_REPLAY=/replay.txt&env=LR2_REPLAY_FRAMES=${Math.round((10 + keys.split(' ').length * 0.4) * 30)}&env=LR2_REPLAY_KEYS=${encodeURIComponent(list)}`);
        await b.click('Run ' + version);
        await b.said('the game ended', 100);
        const there = await b.eval(`Module.FS.analyzePath(${JSON.stringify(FILE)}).exists`);
        await sleep(1000);
        return there;
    };
    const ONLINE = 'DOWN ENTER . . DOWN ENTER . . ';
    await saves(b, home);
    await inside(b, `await put(${JSON.stringify(first)}, 3)`);
    expect(await run('Plus', ONLINE + '.'), 'Plus made no profile');
    const made1 = await now();
    expect(/^racer 1\nname .+\ndriver .+\n(car|vehicle) .+\n$/.test(made1), 'the profile: ' + made1.slice(0, 80));
    expect(!await run('Classic', 'DOWN . UP .'), 'Classic has the profile');
    expect(await now() === made1, 'Classic changed the profile');
    await run('Plus', ONLINE + 'DOWN DOWN ENTER . . ENTER . . . ENTER RIGHT ENTER . UP . RIGHT RIGHT . ENTER . . .');
    const made2 = await now();
    expect(made2 === made1.replace(/^name .+$/m, 'name AB'), 'the name: ' + made2.slice(0, 80));
    // a save goes, the profile stays
    await saves(b, home);
    await b.until(`!document.querySelector('[aria-label="Delete save 1"]').disabled`); // the page has seen that the game is gone
    await press(b, 'Delete save 1');
    await press(b, 'Delete');
    await bodyHas(b, 'Save 1 deleted');
    expect(Buffer.from((await inside(b, 'await kept()')).files[KEY], 'base64').toString('latin1') === made2, 'the profile went with a save');
};

// Plus plays a new adventure and saves it; the editor changes it; Classic goes on with it. Meanwhile no other tab may write.
tests.shared = async (b, { home }) => {
    const fast = { source: 'if (!location.search.includes("slow")) window.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 0)' };
    const run = async (tab, version, keys, frames, more = '') => {
        await tab.open(home);
        await tab.eval(`localStorage.setItem('goldenbrick.config', JSON.stringify({ skipMovies: true }))`);
        await tab.open(`${home}?stay&env=LR2_GFX_NOPRESENT=1&env=LR2_REPLAY=/replay.txt&env=LR2_REPLAY_FRAMES=${frames}&env=LR2_REPLAY_KEYS=${encodeURIComponent(keys)}${more}`);
        await tab.click('Run ' + version);
    };
    const { read, problem } = await import('../src/saves/format.js');
    const slot = async (n) => new Uint8Array(Buffer.from((await inside(b, 'await kept()')).files['saves/GameSave' + (n > 1 ? n : '')] || '', 'base64'));
    await b.send('Page.addScriptToEvaluateOnNewDocument', fast);
    await run(b, 'Plus', NEW_ADVENTURE, 6200, '&args=/autosave');
    await b.said('starting plus');

    const other = await b.tab();
    await other.open(home);
    await other.click('Run Classic');
    await bodyHas(other, 'The game is running in another tab');
    await saves(other, home);
    await bodyHas(other, 'Plus is running in another tab');
    expect(await other.eval(`[...document.querySelectorAll('.saves button')].filter((x) => /Edit|Delete|Upload/.test(x.textContent)).every((x) => x.disabled)`), 'a save can be changed under the game');

    await other.send('Page.close');
    await b.send('Page.bringToFront'); // a tab behind another hardly runs

    await b.said('the game ended', 150);
    const played = await slot(1);
    expect(!problem(played) && read(played).adventure, 'Plus saved no adventure');
    await b.open(home); // the game is gone
    await b.until(`document.body.textContent.includes('Classic plays save 1: 1UP')`);

    await saves(b, home);
    await press(b, 'Edit save 1');
    await bodyHas(b, 'Golden bricks: 0 / 35');
    await b.eval(`(() => { const x = document.querySelector('.saves input[type=text]'); x.value = 'edited 1'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await press(b, 'All');
    await press(b, 'Save');
    await bodyHas(b, 'Saved');
    const edited = read(await slot(1)).adventure, before = Date.now();
    expect(edited.players[0].name === 'EDITED 1' && edited.race.flat().every(Boolean) && edited.open.worlds.slice(0, 4).every(Boolean), 'the edit');

    await run(b, 'Classic', CLASSIC_SAVES, 1700);
    await b.said('the game ended', 100);
    const after = await slot(1), now = read(after);
    expect(!problem(after) && (await inside(b, 'await kept()')).times['saves/GameSave'] > before, 'Classic wrote no save');
    expect(JSON.stringify(now.adventure) === JSON.stringify(edited), 'Classic lost something');
    expect((await inside(b, 'await kept()')).copies.some((c) => c.why === 'Before Classic'), 'no copy from before the game');
};

// Opens a room from a page without a word about it on its command line. -> its code
const LOG = '/netlog,/dev/stdout';
const SKIP = `localStorage.setItem('goldenbrick.config', JSON.stringify({ skipMovies: true }))`;
async function openRoom(side, home) {
    await side.open(home);
    await side.eval(SKIP);
    // without pictures nothing is drawn: beside other tests a frame can take longer than a key is down
    await side.open(`${home}?stay${process.env.LR2_PICTURES ? '' : '&env=LR2_GFX_NOPRESENT=1'}&args=${LOG},/netroom,host`);
    await side.click('Run Plus');
    const code = () => side.logs.map((l) => / room ([A-Z0-9]{6}), number 1/.exec(l)?.[1]).find(Boolean);
    await side.waitFor(code, 'a room code', 40);
    await side.waitFor(() => side.logs.some((l) => /\d lobby$/.test(l)), 'the lobby', 30);
    await sleep(1500);
    return code();
}
const invited = (side) => side.eval(`document.querySelector('.invite')?.innerText ?? ''`);
const hold = async (side, name) => {
    await key(side, name);
    await sleep(250);
    await side.send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: name });
    await sleep(500);
};
const picture = async (side, name) => process.env.LR2_PICTURES &&
    writeFileSync(path.join(process.env.LR2_PICTURES, name + '.png'), Buffer.from((await side.send('Page.captureScreenshot')).result.data, 'base64'));

// The lobby's link goes to the clipboard; somebody who has never been here follows it into the room
tests.invite = async (b, { home }) => {
    const other = await Browser.start();
    try {
        await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.link = t; } } });` });
        const made = openRoom(b, home);
        made.catch(() => {});
        for (const wrong of ['ABCDE', 'ABCDEFG', 'abcdef', 'ABCDE1', 'ABCDEO', 'ABCDE%0A', 'ABC%20EF', 'ABCDEF,/host', '/host', '', 'ABCDEF&room=ABCDEG']) {
            await other.open(`${home}?room=${wrong}`);
            expect(!(await invited(other)), `taken for a code: ${wrong}`);
        }
        const code = await made;
        await hold(b, 'ArrowUp');
        await picture(b, 'lobby-web');
        await hold(b, 'Enter');
        await b.until('!!window.link', 5);
        const link = await b.eval('link');
        expect(link === `${home}?room=${code}`, `the link: ${link}`);
        await picture(b, 'lobby-web-copied');

        await other.open(link);
        await other.eval('navigator.serviceWorker.ready');
        await other.open(link + '&stay&args=' + LOG); // and from the service worker
        await other.eval('location.reload()');
        await sleep(1000);
        await other.until(`document.querySelector('.invite')?.innerText.includes('${code}')`, 20);
        await picture(other, 'site-invite');
        await other.click('Join the room');
        await other.until(`document.body.textContent.includes('Downloading the game')`, 20);
        await picture(other, 'site-download');
        await Promise.all([b.said('connected with player 2', 58), other.said('connected with player 1', 58)]);
        expect(!(await other.eval('location.href')).includes(code), 'the code is still in the address');
        const told = other.addresses.filter((a) => a.startsWith('http') && a.includes(code));
        expect(!told.length, `the code went to the site: ${told}`);
        expect(!other.logs.some((l) => l.startsWith('starting plus') && l.includes(code)), 'the code is in the text for the crash page');
        await sleep(2000);
        await picture(other, 'lobby-joined');
    } finally {
        await other.stop();
    }
};

// On a phone: the share sheet, by a tap, while the browser takes it for the player's own. A room that is gone says so.
tests.share = async (b, { home }) => {
    await b.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
    await b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `navigator.share = async (what) => { window.shared = { ...what, active: navigator.userActivation.isActive }; };` });
    const code = await openRoom(b, home);
    await sleep(5500); // the click that started the game no longer counts
    const at = { x: 422 + 0.3 * 520, y: 0.12 * 390 };
    await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await sleep(200);
    await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await picture(b, 'lobby-phone');
    await b.until('!!window.shared', 5);
    const shared = await b.eval('shared');
    expect(shared.url === `${home}?room=${code}` && shared.active, `shared: ${JSON.stringify(shared)}`);

    await b.open(`${home}?room=ZZZZZZ&stay&args=${LOG}`);
    await picture(b, 'site-invite-phone');
    await b.click('Join the room');
    await b.said('room service: no room', 40);
    await sleep(1500);
    await picture(b, 'no-such-room');
};

// The room has another build, and the service worker has given out an old page: the new one is offered, and the code is not lost.
async function stale(b, { home }) {
    const host = await Browser.start(), worker = path.join(site, 'dist/sw.js'), copy = path.join(b.profile, 'sw.js');
    try {
        const made = openRoom(host, home);
        made.catch(() => {});
        await b.open(home);
        await b.eval(SKIP);
        await b.eval('navigator.serviceWorker.ready');
        const code = await made;
        const join = async (more) => {
            await b.open(`${home}?room=${code}&stay&args=${LOG}${more}`);
            await b.click('Join the room');
        };
        await join(',/netbuild,1');
        await sleep(12000);
        expect(!(await b.eval(`!!document.querySelector('.update')`)), 'a new version is offered, but there is none');
        await picture(b, 'other-build');

        copyFileSync(worker, copy);
        try {
            appendFileSync(worker, '// newer\n');
            await sleep(2000);
            await join(',/netbuild,1');
            await b.until(`!!document.querySelector('.update')`, 40);
            await sleep(700);
            await picture(b, 'site-update');
            await host.until(`document.querySelector('.update')?.innerText.includes('closes this room')`, 20); // alone in it: asked too
            await key(host, 'Escape');
            await host.until(`!document.querySelector('.update')`, 5);
            await b.eval('window.before = true');
            await key(b, 'Enter');
            await b.until(`!window.before && document.querySelector('.invite')?.innerText.includes('${code}')`, 20);
        } finally {
            copyFileSync(copy, worker);
        }
    } finally {
        await host.stop();
    }
}

// Everything downloaded; a newer site is offered and loaded; then the servers go, and both versions still run.
async function offline(b, { home, stopServers }) {
    const worker = path.join(site, 'dist/sw.js'), copy = path.join(b.profile, 'sw.js');
    await b.open(home + '#configure').catch(() => {}); // this page has no brick
    await b.until(`document.body.textContent.includes('Download everything')`);
    await b.click('Download everything');
    await b.until(`document.body.textContent.includes('Remove the download')`, 58);
    const kept = await b.eval(`caches.open('game-files').then((c) => c.keys()).then((k) => k.length)`);
    expect(kept === list.parts.length + list.movies.length + 1, `${kept} files are kept`);

    copyFileSync(worker, copy);
    try {
        appendFileSync(worker, '// newer\n');
        await sleep(2000);
        await b.open(home);
        await b.eval('navigator.serviceWorker.getRegistration().then((r) => r.update())');
        await b.until(`document.body.textContent.includes('There is a new version')`, 20);
        await b.eval('window.before = true');
        await b.click('Load it');
        await b.until(`!window.before && !!document.querySelector('.brick')`, 20);
    } finally {
        copyFileSync(copy, worker);
    }

    await stopServers();
    for (const version of ['Classic', 'Plus']) {
        await b.open(`${home}?${SHORT}`);
        await b.click('Run ' + version);
        await b.said('the game ended');
        expect(await b.eval(`fetch('/data/nothing').then(() => false, () => true)`), 'a server still answers');
    }
}

export async function test(startLocal, only, plus) {
    chrome ||= path.join(toolchainOf(plus), 'chrome/chrome');
    const port = await freePort(), rooms = await freePort(), home = `http://127.0.0.1:${port}/`;
    const servers = startLocal(port, rooms, 'ignore');
    const stopServers = async () => {
        for (const s of servers) if (s.exitCode === null) s.kill();
        await Promise.all(servers.map((s) => s.exitCode !== null || s.signalCode || new Promise((r) => s.on('exit', r))));
    };
    let failed = 0;
    const run = async (name, body) => {
        const from = Date.now();
        let b;
        try {
            b = await Browser.start();
            await body(b, { home, rooms, stopServers });
            console.log(`ok     ${name} (${Math.round((Date.now() - from) / 1000)} s)`);
        } catch (e) {
            failed++;
            console.log(`FAILED ${name}: ${e.message}`);
        }
        await b?.stop();
    };
    try {
        for (let i = 0; ; i++) {
            const up = await Promise.all([home, `http://127.0.0.1:${rooms}/`].map((u) => fetch(u).then((r) => r.ok, () => false)));
            if (up.every(Boolean)) break;
            if (i > 60) throw new Error('the servers do not start: node site.mjs local');
            await sleep(500);
        }
        await Promise.all(Object.entries(tests).filter(([name]) => !only || only.split(',').includes(name)).map(([name, body]) => run(name, body)));
        if (!only || only.split(',').includes('stale')) await run('stale', stale); // these two change what the server gives out
        if (!only || only.split(',').includes('offline')) await run('offline', offline); // by itself: it ends the servers
    } finally {
        await stopServers();
    }
    console.log(failed ? `${failed} failed` : 'all passed');
    process.exitCode = failed ? 1 : 0;
}
