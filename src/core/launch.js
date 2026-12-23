// Starts a version of the game: its files into the program's file system, its saves from the browser's storage, then its program.
import { get } from 'svelte/store';
import { config, game, movie } from '../stores.js';
import { fitted, plan, saveConfig } from './config.js';
import { gameList, readGame, readMovie } from './files.js';
import { programFor, suspends } from './programs.js';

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
    game.set({ state: 'crashed', why: String(error?.message || error), details: [...lines, String(error?.stack || error)].join('\n') });
}

const loading = (text, progress = null) => game.set({ state: 'loading', text, progress });

export async function whyNot() {
    if (!navigator.gpu) return 'This browser has no WebGPU, which the game draws with. Current Chrome and Edge have it.';
    try {
        if (await navigator.gpu.requestAdapter()) return '';
    } catch {
        // as if none
    }
    return 'This browser offers WebGPU, but no graphics card for it: its settings or the graphics driver may have it switched off.';
}

const save = (FS) => new Promise((done) => FS.syncfs(false, done));

// Each version has a database of its own, named after the folder. SDL's folder for settings and saves leads there.
async function mountSaves(Module, version) {
    const FS = Module.FS, folder = `/saves-${version}`;
    FS.mkdirTree(folder);
    FS.mount(Module.IDBFS, {}, folder);
    FS.symlink(folder, '/libsdl');
    await new Promise((done, failed) => FS.syncfs(true, (error) => (error ? failed(error) : done())));
    let busy = false;
    const write = async () => {
        if (busy) return;
        busy = true;
        await save(FS);
        busy = false;
    };
    setInterval(write, 5000);
    document.addEventListener('visibilitychange', write);
    addEventListener('pagehide', write);
}

// The boot videos, in their order: while one plays, the next is fetched.
const BOOT = ['lego splash.mpg', 'atd splash.mpg', 'lr2 splash.mpg'];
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
    try {
        await document.documentElement.requestFullscreen();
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

export async function launch(version) {
    if (get(game).state !== 'idle') return;
    loading('Starting');
    saveConfig({ version });
    const settings = get(config);
    if (settings.fullscreen) fullscreen(); // now: it has to follow from the player's click
    navigator.storage?.persist?.();

    // Two copies would write over each other's saves.
    const alone = !navigator.locks || (await new Promise((answer) => {
        navigator.locks.request(`play-${version}`, { ifAvailable: true }, (lock) => {
            answer(!!lock);
            return lock && new Promise(() => {}); // until the page goes
        });
    }));
    if (!alone) return game.set({ state: 'idle', note: 'This version already runs in another tab.' });

    const program = programFor(version);
    const canvas = document.getElementById('canvas');
    const Module = {
        canvas,
        print: say,
        printErr: say,
        locateFile: (name) => (name.endsWith('.wasm') ? program.wasm : name),
        onAbort: crash,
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

    async function prepare() {
        const { FS, ENV } = Module;
        const [list, rooms] = await Promise.all([gameList(), version === 'plus' ? roomService() : '']);
        if (rooms) ENV.LR2_ROOMS = rooms;
        if (testing) query.getAll('env').forEach((e) => (ENV[e.slice(0, e.indexOf('='))] = e.slice(e.indexOf('=') + 1)));
        await mountSaves(Module, version);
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
            loading(fresh ? `Downloading the game: ${mb(done)} of ${mb(total)} MB (only this once)` : 'Reading the game', done / total);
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
        game.set({ state: 'running' });
        await new Promise((r) => setTimeout(r)); // the canvas is shown now
        canvas.focus();
        say(`starting ${version} (${suspends}): ${args.join(' ')}`);
        try {
            await Module.callMain(args);
            // Asyncify's callMain comes back when the game first waits for the browser, not when it ends
            if (window.Asyncify?.currData) await window.Asyncify.whenDone();
        } catch (error) {
            if (error?.name !== 'ExitStatus' || error.status) throw error;
        }
        say('the game ended');
        await save(Module.FS);
        if (!testing || !query.has('stay')) location.reload();
    }

    addEventListener('error', (e) => e.error instanceof WebAssembly.RuntimeError && crash(e.error));
    addEventListener('unhandledrejection', (e) => e.reason instanceof WebAssembly.RuntimeError && crash(e.reason));
    const script = document.createElement('script');
    script.src = program.js;
    script.onerror = () => crash(new Error('The program could not be loaded. Is there a connection?'));
    document.body.appendChild(script);
}
