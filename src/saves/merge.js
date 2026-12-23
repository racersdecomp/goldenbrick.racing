// The first site had a database for each version. What is in them comes into the shared store, and they stay as they are: a rolled back
// site finds them. What changes in them later (a rollback, a tab of the old site) comes in as well.
import { problem } from './format.js';
import { SLOTS, slotKey, slotOf, toKey } from './paths.js';

export const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

export function print(bytes) { // to notice changes, not to prove anything
    let a = 0x811c9dc5, b = bytes.length;
    for (const x of bytes) {
        a = Math.imul(a ^ x, 0x01000193);
        b = Math.imul(b ^ x, 0x5bd1e995) ^ (b >>> 13);
    }
    return (a >>> 0).toString(16) + (b >>> 0).toString(16);
}

// store: key -> { bytes, time }. old: { classic, plus }, each path -> { bytes, time }. done: what this said the last time.
// -> { puts: Map, kept: [[key, file]], done, classicSlot (0: as before) }
export function merge(store, old, done = {}) {
    const puts = new Map(), kept = [], next = { ...done };
    let classicSlot = 0;
    const now = (key) => puts.get(key) || store.get(key);
    const free = () => {
        for (let s = 1; s <= SLOTS; s++) if (!now(slotKey(s))) return s;
        return 0;
    };
    for (const version of ['plus', 'classic']) { // Plus's have their slots already
        for (const [path, file] of old[version]) {
            if (path.endsWith('.new')) continue; // half written
            const id = `${version}/${path}`, mark = print(file.bytes), before = done[id];
            if (before?.mark === mark) continue;
            let key = before?.key || toKey(version, path, 1);
            const there = now(key);
            const put = () => puts.set(key, file);
            if (!there || same(there.bytes, file.bytes)) {
                if (!there) put();
            } else if (before && print(there.bytes) === before.mark) { // nobody has touched it since
                if (key.startsWith('saves/')) kept.push([key, there]);
                put();
            } else if (slotOf(key)) {
                const equal = Array.from({ length: SLOTS }, (_, i) => slotKey(i + 1)).find((k) => now(k) && same(now(k).bytes, file.bytes));
                const slot = problem(file.bytes) ? 0 : free();
                if (equal) key = equal;
                else if (slot) {
                    key = slotKey(slot);
                    put();
                } else {
                    kept.push([key, file]);
                    key = '';
                }
            } else if (key.startsWith('saves/')) kept.push([key, file]);
            if (version === 'classic' && slotOf(key)) classicSlot = slotOf(key);
            next[id] = { mark, key };
        }
    }
    return { puts, kept, done: next, classicSlot };
}
