// The Linux and the Windows package (racers2-plus, tools/linux.py and tools/windows.py, package --site) as files of the site: installed copies fetch
// /linux/latest.txt or /windows/latest.txt at each start and follow it (racers2-plus, LINUX.md "Updates"). They are part of dist/ and not in the
// bucket, so a deploy or a rollback moves pages, web programs and packages together. They must be the same Plus as the web's, or the players could
// not race each other.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

const site = path.dirname(import.meta.dirname);
export const LIST = 'latest.txt';
const MOST = 20e6; // Cloudflare takes files of up to 25 MiB

// has: all that is in a package, besides the licences. in: where the program itself is. beside: files of racers2-plus that go up next to it.
export const SYSTEMS = {
    linux: {
        title: 'Linux', name: 'lr2-plus-linux', ending: 'tar.gz', script: 'linux.py', in: '', beside: ['install.sh', 'install.desktop'],
        has: ['BUILD', 'LEGORacers2', 'README.txt', 'VERSION', 'add-to-steam.sh', 'cacert.pem', 'launcher.sh', 'liblr2online.so', 'lr2.sh', 'netplay_ranges.txt', 'play.sh', 'update.sh'],
    },
    windows: {
        title: 'Windows', name: 'lr2-plus-windows', ending: 'zip', script: 'windows.py', in: 'program/', beside: [],
        has: ['LEGO Racers 2 Plus.exe', 'Launcher.cmd', 'README.txt', ...['BUILD', 'LEGORacers2.exe', 'VERSION', 'cacert.pem', 'lr2online.dll', 'netplay_ranges.txt', 'update.exe'].map((f) => 'program/' + f)],
    },
};

export const netplayOf = (ranges) => /^build ([0-9a-f]+) /.exec(ranges)?.[1];
export const parse = (text) => Object.fromEntries(text.trim().split('\n').map((l) => l.split(' ')));
export const packageFile = (system, version) => `${SYSTEMS[system].name}.${version}.${SYSTEMS[system].ending}`;

// [{ kind, name }] and a reader, of either archive
function openTar(archive) {
    const tar = (...args) => execFileSync('tar', args, { encoding: 'utf8', maxBuffer: 1e8 });
    return {
        inside: tar('-tzvf', archive).trim().split('\n').map((l) => ({ kind: l[0], name: l.slice(l.indexOf('lr2-plus-linux/')) })),
        read: (name) => tar('-xzOf', archive, name),
    };
}
function openZip(archive) {
    const zip = readFileSync(archive), end = zip.lastIndexOf('PK\x05\x06', undefined, 'latin1'), files = new Map();
    if (end < 0) throw new Error(`${archive} is no zip file`);
    for (let i = 0, at = zip.readUInt32LE(end + 16); i < zip.readUInt16LE(end + 10); i++) {
        const length = zip.readUInt16LE(at + 28), local = zip.readUInt32LE(at + 42);
        const data = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
        files.set(zip.toString('utf8', at + 46, at + 46 + length), { packed: zip.readUInt16LE(at + 10) === 8, bytes: zip.subarray(data, data + zip.readUInt32LE(at + 20)) });
        at += 46 + length + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    }
    return {
        inside: [...files.keys()].map((name) => ({ kind: name.endsWith('/') ? 'd' : '-', name })),
        read: (name) => { const f = files.get(name); return (f.packed ? inflateRawSync(f.bytes) : f.bytes).toString(); },
    };
}

// What is in a package; throws when it holds anything but the program (the game's files above all).
function look(system, archive) {
    const { title, name: folder, script, in: program, has, ending } = SYSTEMS[system], top = folder + '/';
    const { inside, read } = ending === 'zip' ? openZip(archive) : openTar(archive);
    const own = (f) => f.name.slice(top.length);
    const files = inside.filter((f) => f.kind !== 'd').map(own);
    const licence = (f) => f.startsWith(program) && /^licenses\/[\w.-]+\.(txt|md)$/.test(f.slice(program.length));
    const other = inside.filter((f) => !'-d'.includes(f.kind) || !f.name.startsWith(top)).map((f) => f.name).concat(files.filter((f) => !has.includes(f) && !licence(f)));
    if (other.length) throw new Error(`the ${title} package holds what does not belong there: ${other.join(', ')}`);
    const missing = has.filter((f) => !files.includes(f));
    if (missing.length) throw new Error(`the ${title} package lacks ${missing.join(', ')}`);
    const [version, time, kind] = read(top + program + 'BUILD').trim().split(' ');
    if (!/^[0-9a-f]{16}$/.test(version) || !/^\d+$/.test(time) || kind !== 'site') throw new Error(`the ${title} package was not made for the site: tools/${script} package --site`);
    return { version, time, commit: read(top + program + 'VERSION').trim().split(' ').pop(), netplay: netplayOf(read(top + program + 'netplay_ranges.txt')) };
}

// Into public/linux/ and public/windows/. commit: of the Plus checkout; ranges: the files of its two web programs.
export function addPackages(plus, commit, ranges) {
    const links = {};
    for (const [system, { title, name, ending, script, beside }] of Object.entries(SYSTEMS)) {
        const out = path.join(site, 'public', system), archive = path.join(plus, `build-${system}/${name}.${ending}`);
        rmSync(out, { recursive: true, force: true });
        if (!existsSync(archive)) throw new Error(`${archive} is missing: python3 tools/${script} package --site there`);
        const has = look(system, archive), bytes = readFileSync(archive), file = packageFile(system, has.version);
        if (has.commit !== commit) throw new Error(`the ${title} package is of racers2-plus ${has.commit}, the checkout is at ${commit}`);
        mkdirSync(out, { recursive: true });
        copyFileSync(archive, path.join(out, file));
        for (const f of beside) copyFileSync(path.join(plus, 'port', system, f), path.join(out, f));
        writeFileSync(path.join(out, LIST), Object.entries({
            [name]: 1, version: has.version, time: has.time, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), netplay: has.netplay, commit,
        }).map((e) => e.join(' ') + '\n').join(''));
        verify(system, out, ranges.map((f) => readFileSync(f, 'utf8')));
        links[system] = { file: `/${system}/${file}`, size: bytes.length };
        console.log(`the ${title} package: ${has.version}, ${commit}, netplay ${has.netplay}, ${(bytes.length / 1e6).toFixed(1)} MB`);
    }
    writeFileSync(path.join(site, 'src/packages.json'), JSON.stringify(links));
}

export function withoutPackages() {
    for (const system of Object.keys(SYSTEMS)) rmSync(path.join(site, 'public', system), { recursive: true, force: true });
    writeFileSync(path.join(site, 'src/packages.json'), '{}');
}

// The folder holds one package, whole, and the web programs have its netplay version. Before a deploy as well (site.mjs).
export function verify(system, folder, ranges) {
    const { title, name, beside } = SYSTEMS[system], listed = path.join(folder, LIST);
    if (!existsSync(listed)) throw new Error(`dist/ has no ${title} package (built with --no-packages?): node site.mjs build`);
    const list = parse(readFileSync(listed, 'utf8')), file = packageFile(system, list.version), archive = path.join(folder, file);
    if (readdirSync(folder).sort().join() !== [LIST, file, ...beside].sort().join()) throw new Error(`more or less in ${folder} than one package, its list and ${beside.join(', ') || 'nothing'}`);
    const bytes = readFileSync(archive);
    if (list[name] !== '1' || statSync(archive).size !== Number(list.size) || bytes.length > MOST || createHash('sha256').update(bytes).digest('hex') !== list.sha256)
        throw new Error(`${file} is not what ${LIST} says`);
    const has = look(system, archive), web = ranges.map(netplayOf);
    for (const key of ['version', 'time', 'commit', 'netplay']) if (has[key] !== list[key]) throw new Error(`${LIST} says ${key} ${list[key]}, the package ${has[key]}`);
    if (web.length !== 2 || !list.netplay || web.some((n) => n !== list.netplay))
        throw new Error(`the web's Plus has netplay version ${web.join(' and ')}, the ${title} package ${list.netplay}: they could not play together. Build both again.`);
    return list;
}

export const webRanges = () => {
    const play = path.join(site, 'dist/play');
    return readdirSync(play).filter((f) => /^plus-.*\.ranges\.txt$/.test(f)).map((f) => readFileSync(path.join(play, f), 'utf8'));
};

export function verifyDist() {
    return Object.fromEntries(Object.keys(SYSTEMS).map((system) => [system, verify(system, path.join(site, 'dist', system), webRanges())]));
}
