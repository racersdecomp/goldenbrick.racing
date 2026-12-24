// dist/: the pages, both versions of the game under names that change with their contents, the licences, the service worker's lists.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { addPackages, withoutPackages } from './packages.mjs';

const site = path.dirname(import.meta.dirname);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 10);
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();

// Emscripten's names: lr2-jspi.*, lr2.* (Asyncify)
function programs(checkouts) {
    const out = path.join(site, 'public/play');
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    const all = {};
    for (const [version, dir] of Object.entries(checkouts)) {
        for (const [mode, name] of [['jspi', 'lr2-jspi'], ['asyncify', 'lr2']]) {
            const id = `${version}-${mode}`;
            all[id] = {};
            for (const kind of ['js', 'wasm', ...(version === 'plus' ? ['ranges'] : [])]) {
                const ending = kind === 'ranges' ? 'ranges.txt' : kind;
                const source = path.join(dir, 'build-web', `${name}.${ending}`);
                if (!existsSync(source)) throw new Error(`${source} is missing: python3 tools/web.py build there`);
                const file = `${id}.${hash(readFileSync(source))}.${ending}`;
                copyFileSync(source, path.join(out, file));
                all[id][kind] = '/play/' + file;
            }
        }
    }
    writeFileSync(path.join(site, 'src/programs.json'), JSON.stringify(all, null, 1));
    return all;
}

function licences(root, toolchain) {
    const third = path.join(root, 'third_party'), emscripten = path.join(toolchain, 'emscripten/emscripten');
    const sdl = readdirSync(toolchain).find((d) => /^sdl3-[0-9a-f]{7}$/.test(d));
    const texts = [
        ['The game\'s program and Plus: LGPL-3.0-or-later', path.join(root, 'LICENSE')],
        ['The GPL-3.0, which the LGPL refers to', path.join(root, 'COPYING')],
        ['This site, after warp.parts', path.join(site, 'LICENSE')],
        ['SDL 3', path.join(toolchain, sdl, 'LICENSE.txt')],
        ['pl_mpeg, which plays the movies', path.join(third, 'pl_mpeg/LICENSE')],
        ['libogg', path.join(third, 'xiph/ogg/COPYING')],
        ['libvorbis', path.join(third, 'xiph/vorbis/COPYING')],
        ['CORE-MATH', path.join(third, 'core-math/LICENSE')],
        ['Emscripten', path.join(emscripten, 'LICENSE')],
        ['musl, Emscripten\'s C library', path.join(emscripten, 'system/lib/libc/musl/COPYRIGHT')],
        ['Dawn\'s WebGPU bindings (emdawnwebgpu)', path.join(emscripten, 'cache/ports/emdawnwebgpu/emdawnwebgpu_pkg/webgpu_cpp/LICENSE')],
        ['Svelte', path.join(site, 'node_modules/svelte/LICENSE.md')],
    ];
    const line = '='.repeat(100);
    writeFileSync(path.join(site, 'public/licences.txt'),
        texts.map(([title, file]) => `${line}\n${title}\n${line}\n\n${readFileSync(file, 'utf8').trim()}\n`).join('\n\n'));
}

function serviceWorker(all) {
    const dist = path.join(site, 'dist');
    const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
        .map((e) => '/' + path.relative(dist, path.join(e.parentPath, e.name)).replaceAll('\\', '/'))
        .filter((f) => !/^\/(play|linux|windows)\//.test(f) && !['/_headers', '/sw.js'].includes(f)).sort();
    const version = hash(files.map((f) => f + hash(readFileSync(path.join(dist, f)))).join() + JSON.stringify(all));
    const lists = {
        VERSION: version,
        SHELL: files.map((f) => (f === '/index.html' ? '/' : f)), // Cloudflare sends /index.html on to /
        PROGRAMS: Object.fromEntries(Object.entries(all).map(([id, f]) => [id, Object.values(f)])),
    };
    let text = readFileSync(path.join(site, 'src-sw/sw.js'), 'utf8');
    for (const [name, value] of Object.entries(lists)) {
        if (text.split(`'@${name}@'`).length !== 2) throw new Error(`sw.js: @${name}@`);
        text = text.replace(`'@${name}@'`, () => JSON.stringify(value));
    }
    writeFileSync(path.join(dist, 'sw.js'), text);
}

// toolchain/ is in the main one of a checkout's worktrees
export const toolchainOf = (dir) => path.join(path.dirname(git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir')), 'toolchain');

const commitOf = (dir) => git(dir, 'describe', '--always', '--dirty', '--exclude=*');

export async function build(checkouts, { packages = true } = {}) {
    const all = programs(checkouts);
    if (packages) addPackages(checkouts.plus, commitOf(checkouts.plus), ['plus-jspi', 'plus-asyncify'].map((id) => path.join(site, 'public', all[id].ranges)));
    else withoutPackages();
    licences(checkouts.plus, toolchainOf(checkouts.plus));
    process.env.SITE_BUILD = [new Date().toISOString().slice(0, 10),
        ...Object.entries({ ...checkouts, site }).map(([v, dir]) => `${v} ${commitOf(dir)}`)].join(' · ');
    const vite = await import('vite');
    await vite.build({ root: site, configFile: path.join(site, 'vite.config.js'), logLevel: 'warn' });
    serviceWorker(all);
    console.log(`dist/: ${process.env.SITE_BUILD}`);
}
