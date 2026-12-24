// Starts a version of the game: its files into the program's file system, its saves from the browser's storage, then its program.
import { get } from 'svelte/store';
import { config, game, invite, movie, outdated, toast } from '../stores.js';
import { fitted, plan, saveConfig } from './config.js';
import { gameList, missing, readGame, readMovie } from './files.js';
import { dropInvite, inviteAddress, keepInvite } from './invite.js';
import { askForAddress, askNoMore } from './nearby.js';
import { newerSite, takeUpdate } from './offline.js';
import { keep } from '../saves/keeper.js';
import { alone, Busy } from '../saves/store.js';
import { programFor, suspends } from './programs.js';
import { isPhone, touch, watchTouch } from './touch.js';

const query = new URLSearchParams(location.search);
// Tests only: ?args=/a,b and ?env=NAME=value. Not on the real site, where a link could send a player to somebody's room service.
const testing = ['localhost', '127.0.0.1'].includes(location.hostname);

const lines = []; // the program's last words, for the crash page
function say(text) {
    console.log(text);
    lines.push(String(text));
    if (lines.length > 60) lines.shift();
}

function crash(error) {
    if (get(game).state === 'crashed') return;
    console.log('crashed: ' + (error?.stack || error));
    document.exitFullscreen?.().catch(() => {});
    // Chrome's stack begins with the message, Firefox's and Safari's are the functions alone
    const what = String(error), stack = String(error?.stack || '');
    game.set({ state: 'crashed', why: String(error?.message || error), details: [...lines, stack.includes(what) ? stack : `${what}\n${stack}`].join('\n') });
}

const loading = (text, progress = null) => game.set({ state: 'loading', text, progress });

export async function whyNot() {
    if (!navigator.gpu) {
        const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1); // an iPad says it is a Mac
        return 'This browser has no WebGPU, which the game draws with. ' + (apple ? 'iPhones and iPads have it from iOS 26 on.' : 'Current Chrome and Edge have it.');
    }
    try {
        if (await navigator.gpu.requestAdapter()) return '';
    } catch {
        // as if none
    }
    return 'This browser offers WebGPU, but no graphics card for it: its settings or the graphics driver may have it switched off.';
}

// The boot videos, in their order: while one plays, the next is fetched.
const BOOT = ['lego splash.mpg', 'atd splash.mpg', 'lr2 splash.mpg'];
// What the first start downloads, in bytes; 0: it has been here
export async function firstDownload() {
    const list = await gameList(), parts = await missing(list);
    const films = get(config).skipMovies || !parts.length ? [] : list.movies.filter((m) => BOOT.includes(base(m.path)));
    return [...parts, ...films].reduce((sum, p) => sum + p.packed, 0);
}

const base = (path) => path.slice(path.lastIndexOf('/') + 1).toLowerCase();

function movies(Module, list, put) {
    const wanted = new Map(); // name -> promise of its bytes
    let last = null;
    const bring = (film) => {
        if (!wanted.has(film.path)) {
            const bytes = readMovie(film, (progress) => movie.update((m) => (m?.path === film.path ? { ...m, progress } : m)));
            bytes.catch(() => wanted.delete(film.path)); // another try the next time
            wanted.set(film.path, bytes);
        }
        return wanted.get(film.path);
    };
    for (const film of list.movies) put(film.path, new Uint8Array(0));
    Module.bringMovie = async (path) => {
        const film = list.movies.find((f) => base(f.path) === base(path));
        if (!film) return;
        if (last) put(last.path, new Uint8Array(0)); // played: its memory back
        last = film;
        try {
            const skipped = new Promise((skip) => movie.set({ path: film.path, progress: 0, skip }));
            const bytes = await Promise.race([bring(film), skipped]);
            if (bytes) put(film.path, bytes);
        } catch (error) {
            say(`${film.path}: ${error}`); // the game goes on without it
        }
        wanted.delete(film.path);
        movie.set(null);
        document.getElementById('canvas').focus();
        const next = list.movies.find((f) => base(f.path) === BOOT[BOOT.indexOf(base(film.path)) + 1]);
        if (BOOT.includes(base(film.path)) && next) bring(next).catch(() => {});
    };
}

// SDL takes the picture's size from the page's styles if there are any, else from the command line: so the styles that fit a picture of
// its own size into the window come after it was made.
function placeCanvas(canvas, how) {
    // the picture's place depends on whether there are controls below it, which SDL is told as a new size of the window
    let shown = null;
    touch.subscribe((t) => {
        if (shown !== null && t.shown !== shown) requestAnimationFrame(() => dispatchEvent(new Event('resize')));
        shown = t.shown;
    });
    if (how === 'window') return canvas.classList.add('window');
    const place = () => {
        const { width, height } = how === 'stretch' ? { width: innerWidth, height: innerHeight } : fitted(how);
        canvas.style.setProperty('--width', width + 'px');
        canvas.style.setProperty('--height', height + 'px');
    };
    place();
    addEventListener('resize', place);
    const made = new MutationObserver(() => {
        if (canvas.width < 2) return;
        made.disconnect();
        canvas.classList.add('placed');
    });
    made.observe(canvas, { attributes: true, attributeFilter: ['width'] });
}

async function fullscreen() {
    const page = document.documentElement;
    try {
        await (page.requestFullscreen ?? page.webkitRequestFullscreen).call(page); // an iPhone has neither
        if (isPhone()) screen.orientation?.lock?.('landscape').catch(() => {}); // Android; elsewhere the player turns it
        await navigator.keyboard?.lock?.(['Escape']); // where it can be had, Esc is the game's; held down it still leaves full screen
    } catch {
        // refused: a window then
    }
}

const roomService = async () => {
    try {
        return (await (await fetch('/config.json')).json()).rooms || '';
    } catch {
        return ''; // no connection
    }
};

// room: the code of an invite link; Plus goes straight there
export async function launch(version, room = '') {
    if (get(game).state !== 'idle') return;
    loading('Starting');
    saveConfig({ version });
    const settings = get(config);
    if (settings.fullscreen || isPhone()) fullscreen(); // now: it has to follow from the player's click
    navigator.storage?.persist?.();

    // Both versions write the same saves: one game at a time. The second lock says which it is.
    try {
        await new Promise((go, no) => alone(() => navigator.locks?.request(`play-${version}`, { ifAvailable: true }, (lock) => {
            if (!lock) throw new Busy('The game is running in another tab'); // from before the site was renewed
            go();
            return new Promise(() => {}); // until the page goes
        }) || go()).catch(no));
    } catch (error) {
        document.exitFullscreen?.().catch(() => {});
        return game.set({ state: 'idle', note: error.message });
    }

    const program = programFor(version);
    const canvas = document.getElementById('canvas');
    let save; // keeper.js
    const Module = {
        canvas,
        print: say,
        printErr: say,
        locateFile: (name) => (name.endsWith('.wasm') ? program.wasm : name),
        onAbort: crash,
        askForAddress,
        askNoMore,
        touch: watchTouch(),
        otherBuild,
        // The game's static constructors read its files: they must be there before the program starts.
        preRun: [() => {
            Module.addRunDependency('game');
            prepare().then(() => Module.removeRunDependency('game'), crash);
        }],
        onRuntimeInitialized: () => play().catch(crash),
    };
    window.Module = Module;
    window.alert = (text) => say('message box: ' + text); // the game's error box must not stop the page
    window.confirm = (text) => (say('message box: ' + text), true);

    // Two builds do not play together, and the service worker may have given out an old page. leads: this player's room, nobody else is in it.
    let looking = false;
    async function otherBuild(code, leads) {
        if (looking || get(outdated)) return;
        looking = true;
        const newer = await newerSite();
        looking = false;
        if (!newer || get(game).state !== 'running') return;
        const load = async () => {
            await save();
            keepInvite(leads ? '' : code);
            takeUpdate();
        };
        outdated.set({ leads, load, later: () => { outdated.set(null); canvas.focus(); } });
    }

    async function prepare() {
        const { FS, ENV } = Module;
        const [list, rooms] = await Promise.all([gameList(), version === 'plus' ? roomService() : '']);
        if (rooms) ENV.LR2_ROOMS = rooms;
        if (rooms) ENV.LR2_INVITE = inviteAddress();
        if (testing) query.getAll('env').forEach((e) => (ENV[e.slice(0, e.indexOf('='))] = e.slice(e.indexOf('=') + 1)));
        save = await keep(FS, version, (error) => {
            say('not saved: ' + error);
            toast.set('Not saved: ' + error.message);
        });
        if (program.ranges) { // what a rollback in a race over the network puts back
            const ranges = await fetch(program.ranges);
            if (!ranges.ok) throw new Error(`${program.ranges}: ${ranges.status}`);
            FS.writeFile('/netplay_ranges.txt', await ranges.text());
        }
        FS.mkdirTree('/game');
        const put = (path, bytes) => {
            const full = '/game/' + path;
            FS.mkdirTree(full.slice(0, full.lastIndexOf('/')));
            FS.writeFile(full, bytes, { canOwn: true });
        };
        await readGame(list, put, ({ done, total, fresh }) => {
            const mb = (n) => Math.round(n / 1e6);
            loading(fresh ? `Downloading the game: ${mb(done)} of ${mb(total)} MB` : 'Reading the game', done / total);
        });
        if (!settings.skipMovies) movies(Module, list, put); // without the files the game skips them
        FS.chdir('/game');
        loading('Starting');
    }

    async function play() {
        const extra = testing && query.has('args') ? query.get('args').split(',') : [];
        let { args, canvas: how } = plan(settings, version);
        if (extra.includes('/width')) { // a test's own size
            const size = (name) => Number(extra[extra.indexOf(name) + 1]);
            [args, how] = [['/windowed'], size('/width') / size('/height')];
        }
        placeCanvas(canvas, how);
        args.push(...extra);
        const shown = args.join(' '); // the crash page's text gets passed on: without the room
        if (room) {
            if (!settings.skipMovies) args.push('/skipintro');
            args.push('/netroom', room);
            dropInvite();
        }
        game.set({ state: 'running' });
        await new Promise((r) => setTimeout(r)); // the canvas is shown now
        canvas.focus();
        say(`starting ${version} (${suspends}): ${shown}`);
        try {
            await Module.callMain(args);
            // Asyncify's callMain comes back when the game first waits for the browser, not when it ends
            if (window.Asyncify?.currData) await window.Asyncify.whenDone();
        } catch (error) {
            if (error?.name !== 'ExitStatus' || error.status) throw error;
        }
        say('the game ended');
        await save();
        if (!testing || !query.has('stay')) location.reload();
    }

    addEventListener('error', (e) => e.error instanceof WebAssembly.RuntimeError && crash(e.error));
    addEventListener('unhandledrejection', (e) => e.reason instanceof WebAssembly.RuntimeError && crash(e.reason));
    const script = document.createElement('script');
    script.src = program.js;
    script.onerror = () => crash(new Error('The program could not be loaded. Is there a connection?'));
    document.body.appendChild(script);
}
