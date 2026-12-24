// The Linux package (racers2-plus, tools/linux.py package --site) as files of the site: installed copies fetch /linux/latest.txt at each start
// and follow it (racers2-plus, LINUX.md "Updates"). It is part of dist/ and not in the bucket, so a deploy or a rollback moves pages,
// web programs and package together. The package must be the same Plus as the web's, or the two could not race each other.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const site = path.dirname(import.meta.dirname);
export const LIST = 'latest.txt';
const MOST = 20e6; // Cloudflare takes files of up to 25 MiB
const HAS = ['BUILD', 'LEGORacers2', 'README.txt', 'VERSION', 'add-to-steam.sh', 'cacert.pem', 'launcher.sh', 'liblr2online.so', 'lr2.sh', 'netplay_ranges.txt', 'play.sh', 'update.sh'];

export const netplayOf = (ranges) => /^build ([0-9a-f]+) /.exec(ranges)?.[1];
export const parse = (text) => Object.fromEntries(text.trim().split('\n').map((l) => l.split(' ')));

// What is in a package; throws when it holds anything but the program (the game's files above all).
function look(archive) {
    const tar = (...args) => execFileSync('tar', args, { encoding: 'utf8', maxBuffer: 1e8 });
    const inside = tar('-tzvf', archive).trim().split('\n').map((l) => ({ kind: l[0], name: l.slice(l.indexOf('lr2-plus-linux/') + 15) }));
    const files = inside.filter((f) => f.kind !== 'd').map((f) => f.name);
    const other = inside.filter((f) => !'-d'.includes(f.kind)).map((f) => f.name).concat(files.filter((f) => !HAS.includes(f) && !/^licenses\/[\w.-]+\.(txt|md)$/.test(f)));
    if (other.length) throw new Error(`the Linux package holds what does not belong there: ${other.join(', ')}`);
    const missing = HAS.filter((f) => !files.includes(f));
    if (missing.length) throw new Error(`the Linux package lacks ${missing.join(', ')}`);
    const read = (name) => tar('-xzOf', archive, 'lr2-plus-linux/' + name);
    const [version, time, kind] = read('BUILD').trim().split(' ');
    if (!/^[0-9a-f]{16}$/.test(version) || !/^\d+$/.test(time) || kind !== 'site') throw new Error('the Linux package was not made for the site: tools/linux.py package --site');
    return { version, time, commit: read('VERSION').trim().split(' ').pop(), netplay: netplayOf(read('netplay_ranges.txt')) };
}

// Into public/linux/. commit: of the Plus checkout; ranges: the files of its two web programs.
export function addPackage(plus, commit, ranges) {
    const out = path.join(site, 'public/linux'), archive = path.join(plus, 'build-linux/lr2-plus-linux.tar.gz');
    rmSync(out, { recursive: true, force: true });
    if (!existsSync(archive)) throw new Error(`${archive} is missing: python3 tools/linux.py package --site there`);
    const has = look(archive), bytes = readFileSync(archive);
    if (has.commit !== commit) throw new Error(`the Linux package is of racers2-plus ${has.commit}, the checkout is at ${commit}`);
    const file = `lr2-plus-linux.${has.version}.tar.gz`;
    mkdirSync(out, { recursive: true });
    copyFileSync(archive, path.join(out, file));
    writeFileSync(path.join(out, LIST), Object.entries({
        'lr2-plus-linux': 1, version: has.version, time: has.time, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
        netplay: has.netplay, commit,
    }).map((e) => e.join(' ') + '\n').join(''));
    verify(out, ranges.map((f) => readFileSync(f, 'utf8')));
    writeFileSync(path.join(site, 'src/linux.json'), JSON.stringify({ file: '/linux/' + file, size: bytes.length }));
    console.log(`the Linux package: ${has.version}, ${commit}, netplay ${has.netplay}, ${(bytes.length / 1e6).toFixed(1)} MB`);
}

export function withoutPackage() {
    rmSync(path.join(site, 'public/linux'), { recursive: true, force: true });
    writeFileSync(path.join(site, 'src/linux.json'), '{}');
}

// The folder holds one package, whole, and the web programs have its netplay version. Before a deploy as well (site.mjs).
export function verify(folder, ranges) {
    const listed = path.join(folder, LIST);
    if (!existsSync(listed)) throw new Error('dist/ has no Linux package (built with --no-linux?): node site.mjs build');
    const list = parse(readFileSync(listed, 'utf8')), file = `lr2-plus-linux.${list.version}.tar.gz`, archive = path.join(folder, file);
    if (readdirSync(folder).sort().join() !== [LIST, file].sort().join()) throw new Error(`more or less in ${folder} than one package and its list`);
    const bytes = readFileSync(archive);
    if (statSync(archive).size !== Number(list.size) || bytes.length > MOST || createHash('sha256').update(bytes).digest('hex') !== list.sha256)
        throw new Error(`${file} is not what ${LIST} says`);
    const has = look(archive), web = ranges.map(netplayOf);
    for (const key of ['version', 'time', 'commit', 'netplay']) if (has[key] !== list[key]) throw new Error(`${LIST} says ${key} ${list[key]}, the package ${has[key]}`);
    if (web.length !== 2 || !list.netplay || web.some((n) => n !== list.netplay))
        throw new Error(`the web's Plus has netplay version ${web.join(' and ')}, the Linux package ${list.netplay}: they could not play together. Build both again.`);
    return list;
}

export function verifyDist() {
    const play = path.join(site, 'dist/play');
    return verify(path.join(site, 'dist/linux'), readdirSync(play).filter((f) => /^plus-.*\.ranges\.txt$/.test(f)).map((f) => readFileSync(path.join(play, f), 'utf8')));
}
