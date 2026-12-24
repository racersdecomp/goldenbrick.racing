// `node site.mjs test packages`: what tools/packages.mjs refuses to deploy, tried on damaged copies of dist/linux and dist/windows. The updating itself:
// racers2-plus, tools/update_test.py and tools/update_windows_test.py.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LIST, packageFile, parse, SYSTEMS, verify, verifyDist, webRanges } from './packages.mjs';

// Packs and unpacks with Python, which the build needs anyway
const python = (code, ...args) => execFileSync('python3', ['-I', '-c', code, ...args]);
const unpack = (archive, dir) => python('import shutil, sys; shutil.unpack_archive(sys.argv[1], sys.argv[2])', archive, dir);
const pack = (archive, dir, name) => python(`
import sys, os, shutil
made = shutil.make_archive(sys.argv[1] + '.x', 'zip' if sys.argv[1].endswith('.zip') else 'gztar', sys.argv[2], sys.argv[3])
os.replace(made, sys.argv[1])`, archive, dir, name);

export async function test() {
    const dist = path.join(path.dirname(import.meta.dirname), 'dist'), good = verifyDist(), ranges = webRanges();
    const tmp = mkdtempSync(path.join(tmpdir(), 'goldenbrick-packages-'));
    let n = 0;
    try {
        for (const [system, { title, name, in: program, has }] of Object.entries(SYSTEMS)) {
            const refuses = (what, damage, says, web = ranges) => {
                const dir = path.join(tmp, String(n++));
                cpSync(path.join(dist, system), dir, { recursive: true });
                damage?.(dir, path.join(dir, packageFile(system, good[system].version)));
                let said = 'nothing';
                try { verify(system, dir, web); } catch (e) { said = e.message; }
                if (!says.test(said)) throw new Error(`${title}, ${what}: it says ${said}`);
                console.log(`ok   ${title}, refused: ${what}`);
            };
            // The package packed again after a change, with a list that fits it
            const repack = (change) => (dir, archive) => {
                const t = mkdtempSync(path.join(tmp, 'x'));
                unpack(archive, t);
                change(path.join(t, name));
                pack(archive, t, name);
                const bytes = readFileSync(archive);
                const list = { ...parse(readFileSync(path.join(dir, LIST), 'utf8')), size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
                writeFileSync(path.join(dir, LIST), Object.entries(list).map((e) => e.join(' ') + '\n').join(''));
            };
            refuses('a web build of another netplay version', null, /could not play together/, [ranges[0], ranges[1].replace(/^build \w+/, 'build 12345678')]);
            refuses('a list with another netplay version', (dir) => {
                const f = path.join(dir, LIST);
                writeFileSync(f, readFileSync(f, 'utf8').replace(/netplay \w+/, 'netplay 12345678'));
            }, /says netplay/);
            refuses('no list', (dir) => rmSync(path.join(dir, LIST)), new RegExp(`has no ${title} package`));
            refuses('two packages', (dir) => writeFileSync(path.join(dir, packageFile(system, '0123456789abcdef')), ''), /more or less/);
            refuses('a package that is cut off', (dir, archive) => writeFileSync(archive, readFileSync(archive).subarray(0, 100000)), /is not what/);
            refuses('one with a file of the game', repack((dir) => writeFileSync(path.join(dir, 'GAMEDATA.GTC'), 'x')), /does not belong there: GAMEDATA.GTC/);
            refuses('one with something among the licences', repack((dir) => writeFileSync(path.join(dir, program, 'licenses/picture.png'), 'x')), /does not belong there/);
            const last = has.at(-1);
            refuses('one that lacks something', repack((dir) => rmSync(path.join(dir, last))), new RegExp(`lacks ${last}`));
            refuses('one not made for the site', repack((dir) => {
                const f = path.join(dir, program, 'BUILD');
                writeFileSync(f, readFileSync(f, 'utf8').replace('site', 'own'));
            }), /not made for the site/);
        }
        const worker = readFileSync(path.join(dist, 'sw.js'), 'utf8');
        if (/lr2-plus-(linux|windows)|install\.sh/.test(worker)) throw new Error('the service worker would load the packages for every visitor');
        console.log('ok   the service worker leaves the packages alone');
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
}
