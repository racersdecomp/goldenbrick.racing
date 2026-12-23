// The game files in the R2 bucket. It keeps the live list and the one before it, to go back to, with the parts of both; the rest is
// deleted. wrangler cannot list a bucket, so the bucket records what it holds, in game.kept.json (the Worker does not give it out):
//
//   previous   the other list: the one that was live before (after game-back: the newer one)
//   back       the live list is the older of the two
//   switching  { from, to, back }: game.json is being replaced. Which of the two it holds says how far that came.
//   held       every part that may be in the bucket. A name is added before its upload and taken out after its deletion.
//
// So at every step game.json and `previous` name only parts that are there, and no part is forgotten. Any of it can be broken off
// and run again. Two at the same time are not guarded against.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const LIST = 'game.json', RECORD = 'game.kept.json';

const partsOf = (list) => (list ? [...list.parts, ...list.movies] : []);
export const namesOf = (list) => partsOf(list).map((p) => p.name);
// The same game files. How small they were compressed is not part of that.
const same = (a, b) => !!a && !!b && JSON.stringify([a.files, namesOf(a), a.movies.map((m) => m.path)])
    === JSON.stringify([b.files, namesOf(b), b.movies.map((m) => m.path)]);

// The bucket by way of wrangler. run(args, options) is wrangler's spawnSync; where: ['--remote'] or ['--local', ...].
export function wranglerStore(run, bucket, where) {
    const failed = (what, r) => new Error(`${what} failed. Put it right and run this again.\n${(r.stderr || r.error?.message || '').trim()}`);
    const absent = (r) => /specified key does not exist/i.test(`${r.stdout}${r.stderr}`);
    const object = (verb, key, ...more) => ['r2', 'object', verb, `${bucket}/${key}`, ...more, ...where];
    return {
        // -> the text, or null if there is no such object. Anything else that goes wrong must not look like that.
        get(key) {
            const r = run(object('get', key, '--pipe'), { maxBuffer: 64 << 20 });
            if (r.status === 0) return r.stdout;
            if (absent(r)) return null;
            throw failed(`reading ${key} from the bucket`, r);
        },
        put(key, file, type) {
            const r = run(object('put', key, '--file', file, '--content-type', type), { stdio: ['ignore', 'ignore', 'pipe'] });
            if (r.status !== 0) throw failed(`the upload of ${key}`, r);
        },
        delete(key) {
            const r = run(object('delete', key), {});
            if (r.status !== 0 && !absent(r)) throw failed(`deleting ${key}`, r);
        },
    };
}

export const runWrangler = (script, cwd, env) => (args, more = {}) =>
    spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: 'utf8', ...more });

function parse(text, key) {
    if (text === null) return null;
    let value;
    try {
        value = JSON.parse(text);
    } catch {
        value = null;
    }
    const good = key === LIST ? Array.isArray(value?.parts) && Array.isArray(value?.movies) : value?.version === 1 && Array.isArray(value?.held);
    if (!good) throw new Error(`${key} in the bucket is not what this program writes. Nothing was changed.`);
    return value;
}

function putText(store, key, text) {
    const dir = mkdtempSync(path.join(tmpdir(), 'goldenbrick-list-'));
    try {
        writeFileSync(path.join(dir, key), text);
        store.put(key, path.join(dir, key), 'application/json');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

// What is in the bucket, with a switch that was broken off settled.
function open(store) {
    const live = parse(store.get(LIST), LIST), text = store.get(RECORD);
    const record = parse(text, RECORD) ?? { version: 1, previous: null, back: false, switching: null, held: [] };
    const s = record.switching;
    if (s && same(live, s.to)) {
        record.previous = s.from ?? record.previous;
        record.back = s.back;
    }
    record.switching = null;
    const held = new Set([...record.held, ...namesOf(live), ...namesOf(record.previous)]);
    let written = text;
    const save = () => {
        record.held = [...held].sort();
        const next = JSON.stringify(record);
        if (next !== written) putText(store, RECORD, next);
        written = next;
    };
    return { live, record, held, save };
}

// game.json: from the live list to another. Both lists' parts are in the bucket.
function change(store, bucket, to, text, back) {
    const { record } = bucket;
    record.switching = { from: bucket.live, to, back };
    bucket.save();
    putText(store, LIST, text);
    record.previous = bucket.live ?? record.previous;
    record.back = back;
    record.switching = null;
    bucket.live = to;
    bucket.save();
}

// Deletes what neither list names.
function sweep(store, bucket, log) {
    const keep = new Set([...namesOf(bucket.live), ...namesOf(bucket.record.previous)]);
    const old = [...bucket.held].filter((name) => !keep.has(name));
    if (old.length) log(`game files: deleting ${old.length} old parts`);
    for (const name of old) {
        store.delete(`${name}.br`);
        bucket.held.delete(name);
    }
    bucket.save();
}

// The files in dir (pack.mjs's) become the live ones.
export function publish(store, dir, log = console.log) {
    const text = readFileSync(path.join(dir, LIST), 'utf8'), list = JSON.parse(text);
    const bucket = open(store);
    if (bucket.record.back && same(list, bucket.record.previous)) {
        log('game files: left as they are. These are the newer ones that game-back took down; node site.mjs game-forward brings them back.');
    } else if (!same(list, bucket.live)) {
        const there = new Set([...namesOf(bucket.live), ...namesOf(bucket.record.previous)]);
        const parts = [...new Map(partsOf(list).filter((p) => !there.has(p.name)).map((p) => [p.name, p])).values()];
        for (const p of parts) {
            if (!existsSync(path.join(dir, `${p.name}.br`))) throw new Error(`${dir}: ${p.name}.br is missing: node site.mjs pack again`);
        }
        for (const name of namesOf(list)) bucket.held.add(name);
        bucket.save(); // before the first upload
        parts.forEach((p, i) => {
            log(`game files: ${i + 1} of ${parts.length}, ${(p.packed / 1e6).toFixed(1)} MB`);
            store.put(`${p.name}.br`, path.join(dir, `${p.name}.br`), 'application/octet-stream');
        });
        change(store, bucket, list, text, false); // after the last one
    }
    sweep(store, bucket, log);
}

// back: the previous list becomes the live one. Otherwise: forward again. A second time changes nothing.
export function turn(store, back, log = console.log) {
    const bucket = open(store), { record } = bucket;
    if (record.back === back) {
        log(back ? 'game files: the previous ones are live already' : 'game files: the newest ones are live already');
    } else if (!record.previous) {
        throw new Error('there are no previous game files to go back to');
    } else {
        change(store, bucket, record.previous, JSON.stringify(record.previous), back);
        log(back ? 'game files: the previous ones are live. node site.mjs game-forward undoes this.' : 'game files: the newest ones are live again');
    }
    sweep(store, bucket, log);
}
