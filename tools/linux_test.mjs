// `node site.mjs test linux`: what tools/linux.mjs refuses to deploy, tried on damaged copies of dist/linux. The updating itself: racers2-plus, tools/update_test.py.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LIST, parse, verify, verifyDist } from './linux.mjs';

export async function test() {
    const dist = path.join(path.dirname(import.meta.dirname), 'dist'), good = verifyDist();
    const ranges = readdirSync(path.join(dist, 'play')).filter((f) => /^plus-.*\.ranges\.txt$/.test(f)).map((f) => readFileSync(path.join(dist, 'play', f), 'utf8'));
    const tmp = mkdtempSync(path.join(tmpdir(), 'goldenbrick-linux-'));
    let n = 0;
    const refuses = (what, damage, says, web = ranges) => {
        const dir = path.join(tmp, String(n++));
        cpSync(path.join(dist, 'linux'), dir, { recursive: true });
        damage?.(dir, path.join(dir, `lr2-plus-linux.${good.version}.tar.gz`));
        let said = 'nothing';
        try { verify(dir, web); } catch (e) { said = e.message; }
        if (!says.test(said)) throw new Error(`${what}: it says ${said}`);
        console.log(`ok   refused: ${what}`);
    };
    // The package packed again after a change, with a list that fits it
    const repack = (change) => (dir, archive) => {
        const t = mkdtempSync(path.join(tmp, 'x'));
        execFileSync('tar', ['-xzf', archive, '-C', t]);
        change(path.join(t, 'lr2-plus-linux'));
        execFileSync('tar', ['-czf', archive, '-C', t, 'lr2-plus-linux']);
        const bytes = readFileSync(archive);
        const list = { ...parse(readFileSync(path.join(dir, LIST), 'utf8')), size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
        writeFileSync(path.join(dir, LIST), Object.entries(list).map((e) => e.join(' ') + '\n').join(''));
    };
    try {
        refuses('a web build of another netplay version', null, /could not play together/, [ranges[0], ranges[1].replace(/^build \w+/, 'build 12345678')]);
        refuses('a list with another netplay version', (dir) => {
            const f = path.join(dir, LIST);
            writeFileSync(f, readFileSync(f, 'utf8').replace(/netplay \w+/, 'netplay 12345678'));
        }, /says netplay/);
        refuses('no list', (dir) => rmSync(path.join(dir, LIST)), /has no Linux package/);
        refuses('two packages', (dir) => writeFileSync(path.join(dir, 'lr2-plus-linux.0123456789abcdef.tar.gz'), ''), /more or less/);
        refuses('a package that is cut off', (dir, archive) => writeFileSync(archive, readFileSync(archive).subarray(0, 100000)), /is not what/);
        refuses('one with a file of the game', repack((dir) => writeFileSync(path.join(dir, 'GAMEDATA.GTC'), 'x')), /does not belong there: GAMEDATA.GTC/);
        refuses('one without its scripts', repack((dir) => rmSync(path.join(dir, 'update.sh'))), /lacks update.sh/);
        refuses('one not made for the site', repack((dir) => {
            const f = path.join(dir, 'BUILD');
            writeFileSync(f, readFileSync(f, 'utf8').replace('site', 'own'));
        }), /not made for the site/);
        const worker = readFileSync(path.join(dist, 'sw.js'), 'utf8');
        if (worker.includes('lr2-plus-linux')) throw new Error('the service worker would load the Linux package for every visitor');
        console.log('ok   the service worker leaves the package alone');
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
}
