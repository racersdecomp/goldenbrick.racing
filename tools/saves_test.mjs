// `node site.mjs test saves`: the save format, what comes out of the old databases, and backups; without a browser or game files.
// LR2_SAVES=FOLDER: saves that the game made are read, written and compared as well (every "GameSave" below it).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

globalThis.location ??= { hash: '', search: '' }; // stores.js
const F = await import('../src/saves/format.js');
const { merge, same } = await import('../src/saves/merge.js');
const { pack, unpack } = await import('../src/saves/backup.js');
const { HOME, settingKeys, slotKey, toKey, toPath } = await import('../src/saves/paths.js');

const STORY = 0x7fbc;
function expect(ok, what) {
    if (!ok) throw new Error(what);
}
function refuses(work, what) {
    try {
        work();
    } catch {
        return;
    }
    throw new Error(what + ' was taken');
}
const refusesLater = async (work, what) => expect(await work().then(() => false, () => true), what + ' was taken');

// Not format.js's own: from CalculateCheckSum, cSecondaryManager
function seal(save) {
    for (const [from, size] of [[0, 0x7fb8], [STORY, 0x1e30]]) {
        let sum = 0n;
        for (let i = from; i < from + size - 1; i++) sum += BigInt(save[i] * save[i + 1]);
        save.writeUInt32LE(Number(sum & 0xffffffffn), from + size);
    }
    return new Uint8Array(save);
}

// A save with something in every byte that nobody looks at, so that a lost one is noticed;
// without noise the game can load it
export function made({ adventure = true, seed = 1, name = 'TESTER', noise = true } = {}) {
    const s = Buffer.alloc(F.SIZE);
    for (let i = 0, x = seed; noise && i < s.length; i++) s[i] = (x = (x * 1103515245 + 12345) & 0x7fffffff) >> 16;
    const text = (at, t) => s.fill(0, at, at + 20).write(t, at, 'utf16le');
    const ints = (at, ...n) => n.forEach((v, i) => s.writeInt32LE(v, at + i * 4));
    text(4, name);
    text(24, '2UP');
    ints(0x2c, ...Array(25).fill(3));
    ints(0x94, 1);
    [0.5, 0.75].forEach((v, i) => s.writeFloatLE(v, 0x98 + i * 4));
    ints(0xa0, 1, 1, 1, 0, 3);
    ints(0x20c, 10, 8, 3);
    ints(0x220, 0x21, 0, 0, -1, -1, -1, -1, 1, 0);
    for (let i = 0; i < 75; i++) {
        text(0x244 + i * 24, '--------');
        s.writeFloatLE(-1, 0x244 + i * 24 + 20);
    }
    for (let i = 0; i < 40; i++) ints(0x94c + i * 0x2f4, i % 8 ? 0 : 12);
    ints(0x7f6c, ...Array(8).fill(-1));
    ints(0x7fb4, 0xf00cf00c | 0);
    ints(STORY, adventure ? 1 : 0, 1);
    text(STORY + 8, name);
    ints(STORY + 0x30, 48, 49, 50, 51);
    ints(STORY + 0x50, 1);
    for (let i = 0; i < 10; i++) ints(STORY + 0x58 + i * 0x2f4, i < 2 ? 20 : 0);
    ints(STORY + 0x1de0, 0, 3, 0, 0, 0, 0, 0, 0, 0);
    ints(STORY + 0x1e04, 0x21, 0, 0, -1, -1, -1, -1, 1, 0);
    s.writeFloatLE(0, STORY + 0x1e28);
    ints(STORY + 0x1e2c, 0xb00bface | 0);
    return seal(s);
}

const differ = (a, b) => [...a.keys()].filter((i) => a[i] !== b[i]);
const SUMS = [0x7fb8, STORY + 0x1e30].flatMap((at) => [0, 1, 2, 3].map((i) => at + i));

// Changes one thing and says which bytes may differ
function only(save, from, size, set) {
    const now = F.read(save);
    set(now);
    const out = F.write(save, now), where = differ(save, out).filter((i) => !SUMS.includes(i));
    expect(where.length && where.every((i) => i >= from && i < from + size), `${set}: bytes ${where.slice(0, 8).map((i) => i.toString(16))}`);
    expect(!F.problem(out) && same(out, seal(Buffer.from(out))), `${set}: the checksums`);
    expect(JSON.stringify(F.read(out)) === JSON.stringify(now), `${set}: read again it differs`);
    return out;
}

const tests = {
    'unchanged: the same bytes'() {
        for (const s of [made(), made({ adventure: false, seed: 7 })]) {
            expect(!F.problem(s), F.problem(s));
            expect(same(F.write(s, F.read(s)), s), 'not the same');
        }
    },
    'one change touches its own bytes'() {
        const s = made(), at = STORY;
        only(s, at + 8, 20, (n) => (n.adventure.players[0].name = 'NEW ONE'));
        only(s, 4, 20, (n) => (n.names[0] = 'A'));
        only(s, at + 0x30, 16, (n) => (n.adventure.players[0].driver.torso = 55));
        only(s, at + 0x1df4, 4, (n) => (n.adventure.race[4][3] = true));
        only(s, at + 0x1df8, 4, (n) => (n.adventure.hidden[4][2] = true));
        only(s, at + 0x1dfc, 4, (n) => (n.adventure.upgrades[2] = { boss: true, bonus: 10 }));
        only(s, at + 0x1e00, 4, (n) => (n.adventure.champion = true));
        only(s, at + 0x1e24, 4, (n) => (n.adventure.cars[1] = true));
        only(s, at + 0x1e04 + 4, 4, (n) => (n.adventure.bonusWon[4][1] = true));
        only(s, 0x240, 4, (n) => (n.cars[0] = true));
        only(s, 0x224, 4, (n) => (n.open.bonus[2][1] = true));
        only(s, 0x220, 4, (n) => (n.open.tracks[1][4] = true));
        only(s, 0x2c + 6 * 4, 4, (n) => (n.laps[1][1] = 5));
        only(s, 0x244 + 24 * 24, 24, (n) => (n.lapTimes[4][4] = { name: 'FAST', time: 61.5 }));
        only(s, 0x244 + 59 * 24, 24, (n) => (n.bonusTimes[4][1] = { name: 'FAST', time: 90 }));
        only(s, 0x94c + 8 * 0x2f4, 0x2f4, (n) => (n.garage[1][0] = 0));
        only(s, 0x98, 4, (n) => (n.options.music = 0.25));
        only(s, 0x94, 4, (n) => (n.options.sideBySide = true));
        const w = only(s, 0x220, 0x1c, (n) => (n.open.worlds[3] = n.open.worlds[1] = true));
        const v = new DataView(w.buffer);
        expect([0, 1, 3, -1, -1].every((n, i) => v.getInt32(0x228 + i * 4, true) === n), 'the order of the worlds');
        const back = F.read(w);
        back.open.worlds[1] = false;
        const u = new DataView(F.write(w, back).buffer);
        expect([0, 3, -1, -1, -1].every((n, i) => u.getInt32(0x228 + i * 4, true) === n), 'the order after one was closed');
    },
    'what the game would not take is refused'() {
        const s = made();
        for (const set of [(n) => (n.names[0] = ''), (n) => (n.names[0] = 'NINE CHAR'), (n) => (n.adventure.upgrades[0].bonus = 11), (n) => (n.laps[0][0] = 6),
            (n) => (n.adventure.world = 3), (n) => (n.options.music = 1.1), (n) => (n.garage[0][1] = 5), (n) => (n.adventure.script = 9),
            (n) => (n.lapTimes[0][0] = { name: 'A', time: -5 }), (n) => (n.options.detail = 0)]) {
            const now = F.read(s);
            set(now);
            refuses(() => F.write(s, now), String(set));
        }
    },
    'damaged and foreign files'() {
        const s = made(), bad = (change) => {
            const b = Buffer.from(s);
            change(b);
            return b;
        };
        expect(F.problem(s.subarray(1)) && F.problem(new Uint8Array(0)) && F.problem(new Uint8Array(F.SIZE)), 'foreign');
        for (let i = 0; i < 0x7000; i += 997) expect(F.problem(bad((b) => (b[i + 0xb4] ^= 0x10))) || !s[i + 0xb4 - 1] && !s[i + 0xb4 + 1], `byte ${i}`);
        expect(F.problem(seal(bad((b) => b.writeInt32LE(1, STORY + 0x1e2c)))), "the adventure's number");
        expect(F.problem(seal(bad((b) => b.writeInt32LE(7, STORY + 0x1de0)))), 'a sixth world');
        expect(F.problem(seal(bad((b) => b.writeInt32LE(900, 0x94c)))), 'a car of 900 bricks');
        expect(F.problem(seal(bad((b) => b.writeInt32LE(0, STORY + 0x58)))), 'no car in the world');
    },
    'bricks open what they open in the game'() {
        const n = F.read(made());
        n.adventure.race[0] = [true, true, true, true];
        F.follow(n);
        expect(n.adventure.open.worlds.join() === 'true,false,true,false,false', `with four: ${n.adventure.open.worlds}`);
        expect(n.adventure.open.tracks[2].join() === 'true,true,true,true,false', 'Dino Island without its boss');
        expect(n.adventure.script === 7 && n.open.worlds[2] && n.open.tracks[2][4], 'the challengers, the menus');
        for (const l of [...n.adventure.race, ...n.adventure.hidden]) l.fill(true);
        F.follow(n);
        expect(n.adventure.open.worlds.join() === 'true,true,true,true,false', 'Xalax without upgrades');
        n.adventure.upgrades.forEach((u) => (u.boss = true));
        F.follow(n);
        expect(n.adventure.open.worlds[4] && n.adventure.open.tracks[4][4] && F.bricks(n.adventure) === 35, 'Xalax');
        expect(!F.problem(F.write(made(), n)), 'written');
    },
    'saves of the game'() {
        if (!process.env.LR2_SAVES) return 'none given';
        const all = readdirSync(process.env.LR2_SAVES, { recursive: true }).filter((f) => /^GameSave\d?$/.test(path.basename(f)));
        expect(all.length, 'no saves there');
        for (const f of all) {
            const s = new Uint8Array(readFileSync(path.join(process.env.LR2_SAVES, f)));
            expect(!F.problem(s), `${f}: ${F.problem(s)}`);
            expect(same(F.write(s, F.read(s)), s), `${f} is not the same`);
        }
        return `${all.length} saves`;
    },

    'old databases'() {
        const [a, b, c, d] = [1, 2, 3, 4].map((seed) => ({ bytes: made({ seed }), time: seed }));
        const text = (t) => ({ bytes: new TextEncoder().encode(t), time: 5 });
        const at = (version, name) => toPath(version, name.startsWith('GameSave') ? 'saves/' + name : name, 1);
        const old = (classic, plus) => ({ classic: new Map(Object.entries(classic).map(([n, f]) => [at('classic', n), f])), plus: new Map(Object.entries(plus).map(([n, f]) => [at('plus', n), f])) });
        const go = (store, from, done) => {
            const r = merge(store, from, done);
            return { ...r, store: new Map([...store, ...r.puts]) };
        };
        const holds = (r, want, what) => {
            for (const [slot, f] of Object.entries(want)) expect(r.store.get(slotKey(Number(slot)))?.bytes === f?.bytes, `${what}: slot ${slot}`);
        };
        let r = go(new Map(), old({ GameSave: a }, {}));
        holds(r, { 1: a, 2: null }, 'only Classic');
        r = go(new Map(), old({}, { GameSave: a, GameSave3: b }));
        holds(r, { 1: a, 2: null, 3: b }, 'only Plus');
        expect(!r.classicSlot, 'only Plus: Classic plays the first');
        r = go(new Map(), old({ GameSave: { ...a, bytes: a.bytes.slice() } }, { GameSave: a }));
        holds(r, { 1: a, 2: null }, 'the same');
        expect(r.classicSlot === 1 && !r.kept.length, 'the same: nothing else');
        const both = old({ GameSave: b }, { GameSave: a, GameSave2: c });
        r = go(new Map(), both);
        holds(r, { 1: a, 2: c, 3: b, 4: null }, 'different');
        expect(r.classicSlot === 3 && !r.kept.length, 'different: Classic goes on with its own');
        const again = merge(r.store, both, r.done);
        expect(!again.puts.size && !again.kept.length && !again.classicSlot, 'twice');
        // rolled back, played, and forward again
        const later = go(r.store, old({ GameSave: d }, { GameSave: a, GameSave2: c }), r.done);
        holds(later, { 1: a, 2: c, 3: d, 4: null }, 'after a rollback');
        expect(later.kept.length === 1 && later.kept[0][1].bytes === b.bytes, 'after a rollback: the one before is kept');
        const newer = new Map(r.store).set(slotKey(3), a);
        holds(go(newer, old({ GameSave: d }, { GameSave: a, GameSave2: c }), r.done), { 3: a, 4: d }, 'both went on');
        // all eight taken
        const eight = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i ? `GameSave${i + 1}` : 'GameSave', { bytes: made({ seed: 20 + i }), time: i }]));
        r = go(new Map(), old({ GameSave: a }, eight));
        expect(r.kept.length === 1 && r.kept[0][1].bytes === a.bytes && r.puts.size === 8 && !r.classicSlot, 'full: a copy is kept');
        expect(!merge(r.store, old({ GameSave: a }, eight), r.done).kept.length, 'full, twice: one copy');
        // settings stay with their version; half-written files stay out
        const settings = `${HOME}/settings.txt`;
        r = go(new Map(), { classic: new Map([[settings, text('a=1')], [at('classic', 'GameSave') + '.new', a]]), plus: new Map([[settings, text('a=2')], [at('plus', 'GameSave') + '.bak', b]]) });
        expect([...r.store.keys()].sort().join() === `classic/${settings},plus/${settings},saves/GameSave.bak`, [...r.store.keys()].join());
    },
    'where files lie'() {
        for (const p of ['Saved Games/GameSave', 'Saved Games/GameSave2', 'Saved Games/LR2.cfg', 'plus.cfg', 'profile.cfg'].map((n) => `${HOME}/Games/LEGO Racers 2/${n}`)) {
            for (const v of ['classic', 'plus']) for (const slot of [1, 4]) expect(toPath(v, toKey(v, p, slot), slot) === p, `${v} ${p} ${slot}`);
        }
        const main = `${HOME}/Games/LEGO Racers 2/Saved Games/GameSave`;
        expect(toKey('classic', main, 4) === 'saves/GameSave4' && !toPath('classic', 'saves/GameSave', 4), "Classic's slot");
        expect(toPath('classic', 'saves/GameSave4.bak', 4) === '', 'a backup is no save of Classic');
        expect(toPath('classic', settingKeys('plus')['profile.cfg'], 1) === '', "Classic gets Plus's profile");
    },

    async backups() {
        const file = (bytes) => ({ bytes, time: Date.UTC(2026, 11, 23) });
        const settings = new TextEncoder().encode('language=3\n'), profile = new Uint8Array(Buffer.from('racer 1\nname J\xdcRGEN\nvehicle BERG\n', 'latin1')), [a, b] = [made(), made({ seed: 2 })];
        const files = new Map([[slotKey(1), file(a)], [slotKey(5), file(b)], ['saves/GameSave5.bak', file(a)], ['saves/Old saves/2026-12-23 10.00.00-1 GameSave', file(b)],
            [`classic/${HOME}/settings.txt`, file(settings)], [`plus/${HOME}/settings.txt`, file(settings)], [`plus/${HOME}/Games/LEGO Racers 2/plus.cfg`, file(new TextEncoder().encode('slot 2\nelo 1016\n'))], [`plus/${HOME}/Photos/x.png`, file(settings)],
            [settingKeys('plus')['profile.cfg'], file(profile)]]);
        const page = { version: 'plus', skipMovies: true };
        const zip = new Uint8Array(await pack({ files, classicSlot: 5 }, page).arrayBuffer());
        const check = (r, what) => {
            expect(r.saves.map((s) => s.slot).join() === '1,5' && same(r.saves[0].bytes, a) && same(r.saves[1].bytes, b) && r.saves.every((s) => !s.problem), `${what}: saves`);
            expect(r.backups.length === 2 && r.backups.every(([key, bytes]) => same(files.get(key).bytes, bytes)), `${what}: backups`);
            expect(r.settings.map(([key]) => key).sort().join() === `classic/${HOME}/settings.txt,plus/${HOME}/Games/LEGO Racers 2/plus.cfg,plus/${HOME}/Games/LEGO Racers 2/profile.cfg,plus/${HOME}/settings.txt`, `${what}: settings`);
            expect(same(r.settings.find(([key]) => key.endsWith('/profile.cfg'))[1], profile), `${what}: the profile`);
        };
        const mine = await unpack('a.zip', zip);
        check(mine, 'our own');
        expect(mine.page.classicSlot === 5 && mine.page.config.version === 'plus', 'the page');
        // other programs read it, and what they pack is read
        const folder = mkdtempSync(path.join(tmpdir(), 'lr2zip-'));
        try {
            writeFileSync(path.join(folder, 'a.zip'), zip);
            execFileSync('python3', ['-I', '-c', `
import sys, zipfile
a = zipfile.ZipFile(sys.argv[1])
assert a.testzip() is None
b = zipfile.ZipFile(sys.argv[2], 'w', zipfile.ZIP_DEFLATED)
for n in a.namelist():
    if n != 'site.json': b.writestr('My saves/' + n, a.read(n))
b.writestr('My saves/readme.txt', 'x' * 5000000)
b.close()`, path.join(folder, 'a.zip'), path.join(folder, 'b.zip')]);
            const theirs = new Uint8Array(readFileSync(path.join(folder, 'b.zip')));
            check(await unpack('b.zip', theirs), "Python's");
            for (let i = 40; i < theirs.length; i += 1777) {
                const broken = theirs.slice();
                broken[i] ^= 0x55;
                const r = await unpack('b.zip', broken).catch(() => null);
                if (r) for (const s of r.saves) expect(s.problem || same(s.bytes, a) || same(s.bytes, b), `byte ${i}: a changed save was taken`);
            }
            await refusesLater(() => unpack('b.zip', theirs.slice(0, -100)), 'half a zip');
        } finally {
            rmSync(folder, { recursive: true });
        }
        expect((await unpack('GameSave', a)).saves[0].slot === 0, 'a save by itself');
        await refusesLater(() => unpack('x', new Uint8Array(500)), 'another file');
        await refusesLater(() => unpack('x', a.slice(0, -1)), 'a cut save');
        const damaged = new Map([[slotKey(1), file(a.map((x, i) => (i === 5000 ? x + 1 : x)))]]);
        expect((await unpack('a.zip', new Uint8Array(await pack({ files: damaged, classicSlot: 1 }, page).arrayBuffer()))).saves[0].problem, 'a damaged save in a zip');
    },
};

export async function test() {
    for (const [name, body] of Object.entries(tests)) {
        try {
            const note = await body();
            console.log(`ok     ${name}${note ? ` (${note})` : ''}`);
        } catch (e) {
            throw new Error(`${name}: ${e.message}`);
        }
    }
}
