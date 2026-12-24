#!/usr/bin/env node
// goldenbrick.racing from this computer. README.md has the whole procedure.
//
//   node site.mjs pack --game DIR      the installed game's folder -> game/ (compressed; never in git)
//   node site.mjs build [--classic DIR] [--plus DIR] [--no-compile] [--no-packages]
//                                      both web builds (the checkouts racers2-portable and racers2-plus beside this one) and Plus's packages for Linux and Windows,
//                                      then dist/; --no-packages leaves these out, and that cannot be deployed
//   node site.mjs local [--port 8788] [--rooms-port 8787]
//                                      all of it on this computer, in Cloudflare's own runtime: no account, nothing leaves the machine
//   node site.mjs test [NAME]          the bucket's bookkeeping (tools/bucket_test.mjs), then dist/ and game/ in headless Chrome
//                                      (tools/test.mjs; several names with commas). NAME bucket, saves (tools/saves_test.mjs) or packages
//                                      (tools/packages_test.mjs, needs dist/): that alone
//   node site.mjs deploy [--only game,rooms,site]     to Cloudflare; can be run again after a failure
//   node site.mjs game-back | game-forward [--local]  the previous game files live, or the newest again (tools/bucket.mjs)
//   --plus DIR also says where the room service (rooms/) and the test's Chrome are, for local, test and deploy
//   node site.mjs check [https://goldenbrick.racing]  what is up there answers as it should
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { SYSTEMS, verifyDist } from './tools/packages.mjs';
import { publish, runWrangler, turn, wranglerStore } from './tools/bucket.mjs';

const site = import.meta.dirname, beside = path.dirname(site);
const DOMAIN = 'https://goldenbrick.racing', BUCKET = 'goldenbrick-game';
const { values: opt, positionals: [command, target] } = parseArgs({
    allowPositionals: true,
    options: {
        game: { type: 'string' }, classic: { type: 'string', default: path.join(beside, 'racers2-portable') },
        plus: { type: 'string', default: path.join(beside, 'racers2-plus') }, 'no-compile': { type: 'boolean' }, 'no-packages': { type: 'boolean' }, port: { type: 'string', default: '8788' },
        'rooms-port': { type: 'string', default: '8787' }, only: { type: 'string', default: 'game,rooms,site' },
        local: { type: 'boolean' }, 'persist-to': { type: 'string' },
    },
});

const die = (text) => {
    console.error('\nsite: ' + text);
    process.exit(1);
};

// Cloudflare's program, the version package-lock.json pins. No usage reports.
const WRANGLER = path.join(site, 'node_modules/wrangler/bin/wrangler.js');
const quiet = { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', CLOUDFLARE_CF_FETCH_ENABLED: 'false' };
const wrangler = runWrangler(WRANGLER, site, quiet);
function must(args, what) {
    if (wrangler(args, { stdio: 'inherit' }).status) die(`${what} failed (above). Put it right and run this again.`);
}

function haveList() {
    if (!existsSync(path.join(site, 'game/game.json'))) die('no game files yet: node site.mjs pack --game DIR');
}

// Into the bucket: tools/bucket.mjs
function upload(where) {
    haveList();
    publish(wranglerStore(wrangler, BUCKET, where), path.join(site, 'game'));
}

function loggedIn() {
    const who = wrangler(['whoami']);
    if (who.status || /not authenticated|not logged in/i.test(who.stdout + who.stderr)) die('not logged in to Cloudflare: npx wrangler login --device (README.md, step 2)');
}

function goto(back) {
    if (opt['persist-to'] && !opt.local) die('--persist-to goes with --local');
    if (!opt.local) loggedIn();
    const where = opt.local ? ['--local', ...(opt['persist-to'] ? ['--persist-to', path.resolve(opt['persist-to'])] : [])] : ['--remote'];
    turn(wranglerStore(wrangler, BUCKET, where), back);
}

function haveBuild() {
    if (!existsSync(path.join(site, 'dist/sw.js'))) die('no site yet: node site.mjs build');
}

// The room service's settings, in racers2-plus
function rooms() {
    const file = path.resolve(opt.plus, 'rooms/wrangler.toml');
    if (!existsSync(file)) die(`${file} is missing: racers2-plus belongs beside this checkout (or --plus DIR)`);
    return file;
}

export function startLocal(port, roomsPort, output = 'inherit') {
    haveBuild();
    const service = rooms();
    upload(['--local']);
    const run = (...args) => spawn(process.execPath, [WRANGLER, 'dev', '--ip', '127.0.0.1', '--show-interactive-dev-session=false', ...args],
        { cwd: site, env: quiet, stdio: ['ignore', output, output] });
    return [
        run('--port', port, '--inspector-port', '0', '--var', `ROOMS:ws://127.0.0.1:${roomsPort}`),
        run('--config', service, '--port', roomsPort, '--inspector-port', '0', '--persist-to', path.join(site, '.wrangler/rooms')),
    ];
}

function deploy() {
    const only = opt.only.split(',');
    if (only.some((o) => !['game', 'rooms', 'site'].includes(o))) die('--only takes game, rooms, site');
    if (only.includes('site')) {
        haveBuild();
        verifyDist(); // the same Plus for Linux, Windows and the web, or nothing goes up
    }
    if (only.includes('game')) haveList();
    const service = only.includes('rooms') && rooms();
    loggedIn();
    if (only.includes('game')) {
        if (wrangler(['r2', 'bucket', 'info', BUCKET]).status) must(['r2', 'bucket', 'create', BUCKET], 'making the bucket (is R2 switched on? README.md, step 1)');
        upload(['--remote']);
    }
    if (only.includes('rooms')) must(['deploy', '--config', service], 'the room service');
    if (only.includes('site')) must(['deploy'], 'the site');
    console.log(`\nDone. A new domain takes some minutes to answer; then: node site.mjs check ${DOMAIN}`);
}

const main = {
    async pack() {
        if (!opt.game) die('pack --game DIR: the folder of the installed game');
        await (await import('./tools/pack.mjs')).pack(path.resolve(opt.game), path.join(site, 'game'));
    },
    async build() {
        const checkouts = { classic: path.resolve(opt.classic), plus: path.resolve(opt.plus) };
        for (const dir of Object.values(checkouts)) {
            if (!existsSync(path.join(dir, 'tools/web.py'))) die(`${dir} is no checkout of the game (--classic, --plus)`);
            const python = process.platform === 'win32' ? 'python' : 'python3';
            if (!opt['no-compile'] && spawnSync(python, ['tools/web.py', 'build'], { cwd: dir, stdio: 'inherit' }).status) die(`the web build in ${dir}`);
        }
        const packages = !opt['no-packages'];
        for (const { title, script } of packages && !opt['no-compile'] ? Object.values(SYSTEMS) : []) {
            if (spawnSync('python3', ['tools/' + script, 'package', '--site'], { cwd: checkouts.plus, stdio: 'inherit' }).status)
                die(`the ${title} package in ${checkouts.plus} (on Linux only; --no-packages to go without)`);
        }
        await (await import('./tools/build.mjs')).build(checkouts, { packages });
    },
    local() {
        const running = startLocal(opt.port, opt['rooms-port']);
        for (const p of running) p.on('exit', () => running.forEach((q) => q.kill()));
        process.on('SIGTERM', () => running.forEach((q) => q.kill()));
        process.on('SIGINT', () => running.forEach((q) => q.kill()));
    },
    async test() {
        if (!target || target === 'packages') {
            await (await import('./tools/packages_test.mjs')).test();
            if (target) return;
        }
        if (!target || target === 'bucket') {
            await (await import('./tools/bucket_test.mjs')).test(WRANGLER);
            if (target) return;
        }
        if (!target || target === 'saves') {
            await (await import('./tools/saves_test.mjs')).test();
            if (target) return;
        }
        await (await import('./tools/test.mjs')).test(startLocal, target, path.resolve(opt.plus));
    },
    deploy,
    'game-back': () => goto(true),
    'game-forward': () => goto(false),
    async check() {
        await (await import('./tools/check.mjs')).check(target || DOMAIN);
    },
};
if (import.meta.main ?? process.argv[1] === import.meta.filename) {
    if (!main[command]) die(`site.mjs ${Object.keys(main).join(' | ')} (the head of the file says more)`);
    try {
        await main[command]();
    } catch (e) {
        die(e.message);
    }
}
