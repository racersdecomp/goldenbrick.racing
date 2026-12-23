// A running game's files: out of the store into the program's file system, and back every five seconds and when the page is left.
import { slotOf, toKey, toPath } from './paths.js';
import { bringOld, copySlots, read, writer } from './store.js';

const ROOT = '/libsdl'; // where SDL looks for the folder of settings and saves

export async function keep(FS, version, failed) {
    await bringOld();
    await copySlots(version === 'plus' ? 'Before Plus' : 'Before Classic');
    const { files, classicSlot } = await read(), write = await writer();
    const known = new Map(); // path -> { bytes, time } as in the store
    FS.mkdirTree(ROOT);
    for (const [key, { bytes, time }] of files) {
        const path = toPath(version, key, classicSlot);
        if (!path) continue;
        const full = `${ROOT}/${path}`, date = new Date(time);
        FS.mkdirTree(full.slice(0, full.lastIndexOf('/')));
        FS.writeFile(full, bytes);
        FS.utime(full, date, date);
        known.set(path, { bytes, time });
    }

    // Plus moves saves between slots. The file that arrives may have the size and the time of the one that was there, and Classic's mark
    // goes with the save.
    let mark = classicSlot, markKept = classicSlot;
    const rename = FS.rename;
    FS.rename = (from, to) => {
        const result = rename.call(FS, from, to);
        const [a, b] = [from, to].map((path) => FS.lookupPath(path.slice(0, path.lastIndexOf('/')) || '/').path.slice(ROOT.length + 1) + path.slice(path.lastIndexOf('/')));
        if (known.has(b)) known.set(b, { ...known.get(b), time: -1 });
        if (version === 'plus' && slotOf(toKey(version, a)) === mark && slotOf(toKey(version, b))) mark = slotOf(toKey(version, b));
        return result;
    };

    const walk = (folder, found = new Map()) => {
        for (const name of FS.readdir(`${ROOT}/${folder}`)) {
            if (name === '.' || name === '..' || name.endsWith('.new')) continue; // .new: not finished
            const path = folder ? `${folder}/${name}` : name, stat = FS.stat(`${ROOT}/${path}`);
            if (FS.isDir(stat.mode)) walk(path, found);
            else found.set(path, stat);
        }
        return found;
    };
    let last = Promise.resolve();
    const save = () => {
        const found = walk(''), changes = new Map();
        for (const [path, stat] of found) {
            const old = known.get(path), time = +stat.mtime;
            if (old?.time === time && old.bytes.length === stat.size) continue;
            changes.set(path, { bytes: FS.readFile(`${ROOT}/${path}`), time });
        }
        for (const path of known.keys()) if (!found.has(path)) changes.set(path, null);
        if (!changes.size) return last;
        const before = [...changes.keys()].map((path) => [path, known.get(path)]);
        for (const [path, file] of changes) file ? known.set(path, file) : known.delete(path);
        const slot = mark;
        const written = write(new Map([...changes].map(([path, file]) => [toKey(version, path, classicSlot), file])), slot === markKept ? 0 : slot).then(() => (markKept = slot));
        last = written.catch((error) => { // again the next time
            for (const [path, file] of before) file ? known.set(path, { ...file, time: -1 }) : known.delete(path);
            failed(error);
        });
        return last;
    };
    setInterval(save, 5000);
    document.addEventListener('visibilitychange', save);
    addEventListener('pagehide', save);
    return save;
}
