// tools/bucket.mjs with small made-up game files: a bucket in memory that breaks off at every step, then wrangler's local bucket.
// Nothing here can reach Cloudflare: the memory needs no wrangler, and wrangler gets --local and an empty home.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import worker from '../worker/index.js';
import { LIST, RECORD, namesOf, publish, runWrangler, turn, wranglerStore } from './bucket.mjs';

const site = path.dirname(import.meta.dirname);
const quiet = () => {};
const name = (letter) => letter.repeat(64);

// A game folder as pack.mjs leaves it: parts a..h, one "movie" m or n.
function game(root, id, parts, movie) {
    const dir = path.join(root, id);
    mkdirSync(dir);
    const entry = (letter) => {
        writeFileSync(path.join(dir, `${name(letter)}.br`), letter);
        return { name: name(letter), size: 1, packed: 1 };
    };
    const list = { version: 1, files: [{ path: id, size: parts.length }], parts: [...parts].map(entry), movies: [{ path: 'm.mpg', ...entry(movie) }] };
    writeFileSync(path.join(dir, LIST), JSON.stringify(list));
    return dir;
}

// fail: { at: the number of the operation that breaks off, after: whether it has had its effect by then }
function memory(objects = new Map()) {
    const store = {
        objects, fail: null, count: 0, writes: 0,
        step(effect) {
            const broken = store.fail && ++store.count === store.fail.at;
            if (broken && !store.fail.after) throw new Error('broken off');
            const result = effect();
            if (broken) throw new Error('broken off');
            return result;
        },
        get: (key) => store.step(() => objects.get(key) ?? null),
        put: (key, file) => store.step(() => { store.writes++; objects.set(key, readFileSync(file, 'utf8')); }),
        delete: (key) => store.step(() => { store.writes++; objects.delete(key); }),
    };
    return store;
}

const json = (objects, key) => (objects.has(key) ? JSON.parse(objects.get(key)) : null);
const parts = (objects) => [...objects.keys()].filter((k) => k.endsWith('.br')).map((k) => k.slice(0, -3)).sort();

// What must be true at every moment
function sound(objects, when) {
    const live = json(objects, LIST), record = json(objects, RECORD);
    for (const list of [live, record?.previous]) {
        for (const n of namesOf(list)) assert(objects.has(`${n}.br`), `${when}: a list names a part that is not there (${n[0]})`);
    }
    if (record) {
        const known = new Set([...record.held, ...namesOf(live), ...namesOf(record.previous)]);
        for (const n of parts(objects)) assert(known.has(n), `${when}: a part is forgotten (${n[0]})`);
    }
}

// The bucket holds the live list, the other one, and their parts, nothing else.
function holds(objects, live, previous, when) {
    sound(objects, when);
    const list = (dir) => dir && JSON.parse(readFileSync(path.join(dir, LIST), 'utf8'));
    assert.deepEqual(json(objects, LIST), list(live), `${when}: the live list`);
    assert.deepEqual(json(objects, RECORD).previous, list(previous), `${when}: the previous list`);
    const wanted = [...new Set([...namesOf(list(live)), ...namesOf(list(previous))])].sort();
    assert.deepEqual(parts(objects), wanted, `${when}: the parts`);
    assert.deepEqual(json(objects, RECORD).held, wanted, `${when}: the record of parts`);
}

function inMemory(A, B, C) {
    const deploy = (dir) => (store) => publish(store, dir, quiet);
    const back = (store) => turn(store, true, quiet), forward = (store) => turn(store, false, quiet);
    // [what, command, live afterwards, previous afterwards]
    const story = [
        ['the first deploy', deploy(A), A, null],
        ['the same again', deploy(A), A, null],
        ['a second set', deploy(B), B, A],
        ['that again', deploy(B), B, A],
        ['a third', deploy(C), C, B],
        ['back', back, B, C],
        ['back twice', back, B, C],
        ['the newer ones again after going back', deploy(C), B, C],
        ['the older ones again after going back', deploy(B), B, C],
        ['forward', forward, C, B],
        ['forward twice', forward, C, B],
        ['the previous ones by deploying them', deploy(B), B, C],
        ['back after that', back, C, B],
        ['other files after going back', deploy(A), A, C],
    ];

    let objects = new Map(), points = 0;
    for (const [what, command, live, previous] of story) {
        for (let at = 1; ; at++) {
            let broke = false;
            for (const after of [false, true]) {
                const when = `${what}, broken off ${after ? 'after' : 'before'} step ${at}`;
                const store = memory(new Map(objects));
                store.fail = { at, after };
                try {
                    command(store);
                } catch (e) {
                    if (e.message !== 'broken off') throw e;
                    broke = true;
                    points++;
                    sound(store.objects, when);
                    // run again
                    const again = memory(new Map(store.objects));
                    command(again);
                    holds(again.objects, live, previous, `${when}, run again`);
                    // or something else instead: nothing of the broken run stays behind
                    for (const other of [A, B, C]) {
                        const next = memory(new Map(store.objects));
                        publish(next, other, quiet);
                        sound(next.objects, `${when}, then other files`);
                        const kept = [json(next.objects, LIST), json(next.objects, RECORD).previous].flatMap(namesOf);
                        assert.deepEqual(parts(next.objects), [...new Set(kept)].sort(), `${when}, then other files: left over`);
                    }
                }
            }
            if (!broke) break;
        }
        const store = memory(objects);
        command(store);
        holds(objects, live, previous, what);
        const writes = store.writes;
        command(store);
        assert.equal(store.writes, writes, `${what}: a second run wrote`);
    }

    // a bucket from before there was a record
    const old = memory();
    publish(old, A, quiet);
    old.objects.delete(RECORD);
    publish(old, B, quiet);
    holds(old.objects, B, A, 'a bucket without a record');

    // a record that cannot be read is not an empty one
    for (const key of [LIST, RECORD]) {
        const store = memory(new Map(old.objects).set(key, 'half a fi'));
        assert.throws(() => publish(store, C, quiet), /Nothing was changed/);
        assert.equal(store.writes, 0);
    }
    assert.throws(() => turn(memory(), true, quiet), /no previous/);
    console.log(`ok     bucket: ${story.length} steps in memory, broken off at ${points} points`);
}

function inWrangler(wrangler, root, A, B, C) {
    const env = { PATH: process.env.PATH, HOME: path.join(root, 'home'), XDG_CONFIG_HOME: path.join(root, 'home/config'),
        WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', CLOUDFLARE_CF_FETCH_ENABLED: 'false' };
    const state = path.join(root, 'state'), where = ['--local', '--persist-to', state];
    const real = wranglerStore(runWrangler(wrangler, site, env), 'goldenbrick-game', where);
    const there = (letters) => {
        for (const l of 'abcdefmn') assert.equal(real.get(`${name(l)}.br`), letters.includes(l) ? l : null, `part ${l}`);
    };
    const cli = (command) => {
        const r = runWrangler(path.join(site, 'site.mjs'), site, env)([command, ...where]);
        assert.equal(r.status, 0, r.stderr);
    };

    assert.equal(real.get(LIST), null);
    publish(real, A, quiet);
    publish(real, B, quiet);
    there('abcmd'); // A: a b m, B: a c d m
    // the third deploy, broken off in the middle of its uploads; again, broken off after its switch, at the first deletion
    const off = () => { throw new Error('broken off'); };
    let uploads = 0;
    assert.throws(() => publish({ ...real, put: (key, ...more) => (key.endsWith('.br') && ++uploads === 2 ? off() : real.put(key, ...more)) }, C, quiet), /broken off/);
    assert.equal(real.get(LIST), readFileSync(path.join(B, LIST), 'utf8'));
    assert.throws(() => publish({ ...real, delete: off }, C, quiet), /broken off/);
    assert.equal(real.get(LIST), readFileSync(path.join(C, LIST), 'utf8'));
    publish(real, C, quiet);
    there('acdefmn'); // B and C
    cli('game-back');
    assert.equal(real.get(LIST), readFileSync(path.join(B, LIST), 'utf8'));
    there('acdefmn');
    cli('game-forward');
    assert.equal(real.get(LIST), readFileSync(path.join(C, LIST), 'utf8'));
    publish(real, A, quiet);
    there('abefmn'); // C and A
    console.log("ok     bucket: in wrangler's local bucket");
}

// A read that fails (no network, not allowed) is not a missing object: taking it for one would delete what a list names.
function failedRead(folder) {
    const answering = (stderr) => wranglerStore(() => ({ status: 1, stdout: '', stderr }), 'b', []);
    assert.equal(answering('ERROR The specified key does not exist.').get(LIST), null);
    for (const store of [answering('ERROR fetch failed'), answering('')]) {
        assert.throws(() => store.get(LIST), /reading game.json/);
        assert.throws(() => publish(store, folder, quiet), /reading game.json/);
        assert.throws(() => turn(store, true, quiet), /reading game.json/);
        assert.throws(() => store.put('x', 'x', 'x'), /upload/);
        assert.throws(() => store.delete('x'), /deleting/);
    }
}

// The Worker gives out the list and parts, not the record.
async function servesNoRecord() {
    const GAME = { get: () => assert.fail('the bucket was asked'), head: () => assert.fail('the bucket was asked') };
    for (const key of [RECORD, `${RECORD}.br`]) {
        assert.equal((await worker.fetch(new Request(`http://127.0.0.1/data/${key}`), { GAME })).status, 404);
    }
    console.log('ok     bucket: the Worker does not give out the record');
}

export async function test(wrangler) {
    const root = mkdtempSync(path.join(tmpdir(), 'goldenbrick-bucket-'));
    try {
        const A = game(root, 'A', 'ab', 'm'), B = game(root, 'B', 'acd', 'm'), C = game(root, 'C', 'aef', 'n');
        inMemory(A, B, C);
        failedRead(A);
        inWrangler(wrangler, root, A, B, C);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
    await servesNoRecord();
}
