// The eight saves as the pages show them.
import { BRICKS, problem, summary } from './format.js';
import { SLOTS, slotKey } from './paths.js';
import { alone, bringOld, Busy, read } from './store.js';
import { words } from './words.js';

let old; // brought in once for each visit
const settled = () => (old ??= alone(bringOld).catch((error) => {
    old = null;
    if (!(error instanceof Busy)) console.warn(error); // a running game did it when it began
}));

// One line about a save
export async function describe(bytes) {
    if (!bytes) return 'Empty';
    if (problem(bytes)) return problem(bytes);
    const s = summary(bytes);
    return s.adventure ? `${s.name} · ${s.bricks} / ${BRICKS} · ${(await words(s.language)).worlds[s.world]}` : `${s.name} · No adventure`;
}

// -> { slots: [{ slot, key, bytes or null, time, text, problem }], files, copies, classicSlot }
export async function overview() {
    await settled();
    const all = await read();
    const slots = await Promise.all(Array.from({ length: SLOTS }, async (_, i) => {
        const key = slotKey(i + 1), { bytes = null, time = 0 } = all.files.get(key) || {};
        return { slot: i + 1, key, bytes, time, text: await describe(bytes), problem: bytes ? problem(bytes) : '' };
    }));
    return { ...all, slots };
}

export const date = (time) => new Date(time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

export function download(name, content) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type: 'application/octet-stream' }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
