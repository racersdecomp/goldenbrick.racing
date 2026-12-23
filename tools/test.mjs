// `node site.mjs test`: dist/ and game/ in headless Chrome, with the site and the room service in Cloudflare's local runtime.
// The game itself is compared with the native build elsewhere: tools/web_replay.py --site.
import { spawn, execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

const site = path.dirname(import.meta.dirname);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const list = JSON.parse(readFileSync(path.join(site, 'game/game.json'), 'utf8'));
const chrome = process.env.LR2_BROWSER || path.join(path.dirname(execFileSync('git', ['-C', site, 'rev-parse',
    '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim()), 'toolchain/chrome/chrome');

const freePort = () => new Promise((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(String(port))); });
});

// A Chrome with a profile of its own, one tab
class Browser {
    logs = [];
    requests = [];
    waiting = new Map();
    id = 0;

    static async start() {
        const b = new Browser();
        b.profile = mkdtempSync(path.join(tmpdir(), 'goldenbrick-'));
        b.process = spawn(chrome, [`--user-data-dir=${b.profile}`, '--remote-debugging-port=0', '--no-first-run', '--headless=new',
            '--window-size=1000,640', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader',
            '--use-vulkan=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: 'ignore' }); // tools/web_browser.mjs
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
        b.ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((ok, no) => { b.ws.onopen = ok; b.ws.onerror = no; });
        b.ws.onmessage = ({ data }) => {
            const m = JSON.parse(data);
            if (m.id) { b.waiting.get(m.id)?.(m); b.waiting.delete(m.id); }
            if (m.method === 'Runtime.consoleAPICalled') b.logs.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
            if (m.method === 'Runtime.exceptionThrown') b.logs.push('Uncaught ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
            if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') b.logs.push(`[error] ${m.params.entry.text}`);
            if (m.method === 'Inspector.targetCrashed') b.logs.push('THE TAB CRASHED');
            if (m.method === 'Network.requestWillBeSent') b.requests.push(new URL(m.params.request.url).pathname);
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
        throw new Error(`waited ${seconds} s for ${expression}\n  ${this.logs.slice(-8).join('\n  ')}`);
    }

    async open(url) {
        this.logs = [];
        this.requests = [];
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
        expect(await b.eval(`Module.FS.readFile('/saves-classic/LEGO Media/test', { encoding: 'utf8' })`) === 'classic', 'the save is gone');
    },

    // the window's shape, resizing, the room service's address; Plus does not see Classic's saves; the crash page
    async plus(b, { home, rooms }) {
        await b.open(home);
        await b.eval(`localStorage.setItem('goldenbrick.config', JSON.stringify({ skipMovies: true }))`);
        await b.open(home);
        await b.click('Run Plus');
        await b.said('starting plus');
        await b.until('Module.canvas.width === innerWidth && Module.canvas.height === innerHeight');
        expect(await b.eval('Module.ENV.LR2_ROOMS') === `ws://127.0.0.1:${rooms}`, 'the room service');
        expect(await b.eval(`Module.FS.analyzePath('/saves-plus').exists && !Module.FS.analyzePath('/saves-classic').exists`), 'the saves');
        await b.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 500, deviceScaleFactor: 2, mobile: false });
        await b.until('Module.canvas.width === 2400 && Module.canvas.height === 1000');
        await sleep(3000);
        expect(data(b).length === list.parts.length, 'a movie was fetched, although they are to be skipped');
        await b.eval(`Module.onAbort('a test')`);
        await b.until(`document.body.textContent.includes('The game stopped')`);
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

// Everything downloaded; a newer site is offered and loaded; then the servers go, and both versions still run.
async function offline(b, { home, stopServers }) {
    const worker = path.join(site, 'dist/sw.js'), copy = path.join(b.profile, 'sw.js');
    await b.open(home + '#configure').catch(() => {}); // this page has no brick
    await b.until(`document.body.textContent.includes('Download everything')`);
    await b.click('Download everything');
    await b.until(`document.body.textContent.includes('Everything is in this browser')`, 58);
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

export async function test(startLocal, only) {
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
        await Promise.all(Object.entries(tests).filter(([name]) => !only || only === name).map(([name, body]) => run(name, body)));
        if (!only || only === 'offline') await run('offline', offline); // by itself: it ends the servers
    } finally {
        await stopServers();
    }
    console.log(failed ? `${failed} failed` : 'all passed');
    process.exitCode = failed ? 1 : 0;
}
