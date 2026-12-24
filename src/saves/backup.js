// "Download everything" and what can be put back. The zip is laid out as the desktop game's folder: Plus's settings and the saves lie
// where it looks for them. Classic's settings are beside, in "Classic", and this page's in site.json.
import { invalidConfig } from '../core/config.js';
import { problem, SIZE } from './format.js';
import { HOME, settingKeys, slotKey, slotOf } from './paths.js';
import { isZip, unzip, zip } from './zip.js';

const FOLDER = 'Games/LEGO Racers 2/';
const TEXT = 64 << 10; // settings are never this long

export function pack({ files, classicSlot }, config) {
    const all = [];
    for (const [key, { bytes, time }] of files) if (key.startsWith('saves/')) all.push({ name: `${FOLDER}Saved Games/${key.slice(6)}`, bytes, time });
    for (const [version, folder] of [['plus', ''], ['classic', 'Classic/']]) {
        for (const key of Object.values(settingKeys(version))) {
            if (files.has(key)) all.push({ name: folder + key.slice(`${version}/${HOME}/`.length), ...files.get(key) });
        }
    }
    all.push({ name: 'site.json', bytes: new TextEncoder().encode(JSON.stringify({ config, classicSlot }, null, 1)), time: Date.now() });
    return zip(all);
}

const base = (name) => name.slice(name.lastIndexOf('/') + 1);
const BACKUP = /^GameSave[2-8]?\.(bak|previous)$/, OLD = /(?:^|\/)Old saves\/([^/]+)$/;
const SETTINGS = ['settings.txt', 'plus.cfg', 'Controls.txt', 'profile.cfg'];

function keyOf(name) { // '' : not one of ours
    const file = base(name), old = OLD.exec(name);
    if (old) return 'saves/Old saves/' + old[1];
    if (slotOf('saves/' + file) || BACKUP.test(file)) return 'saves/' + file;
    if (SETTINGS.includes(file)) return settingKeys(/(^|\/)Classic\//i.test(name) ? 'classic' : 'plus')[file];
    return name === 'site.json' ? name : '';
}

const readable = (bytes) => bytes.length <= TEXT && bytes.every((b) => b === 9 || b === 10 || b === 13 || (b >= 32 && b !== 127));

// A file the player chose -> { saves: [{ slot (0: not said), name, bytes, problem }], backups: [[key, bytes]], settings: [[key, bytes]], page }
// Throws if there is nothing in it to put back.
export async function unpack(name, bytes) {
    const found = { saves: [], backups: [], settings: [], page: null };
    if (!isZip(bytes)) {
        const wrong = problem(bytes);
        if (wrong) throw new Error(wrong);
        found.saves.push({ slot: 0, name, bytes, problem: '' });
        return found;
    }
    const seen = new Set();
    for (const file of await unzip(bytes, keyOf, 1 << 20)) {
        const key = keyOf(file.name);
        if (seen.has(key)) throw new Error('This zip file has the same save twice');
        seen.add(key);
        if (slotOf(key)) found.saves.push({ slot: slotOf(key), name: base(file.name), bytes: file.bytes, problem: problem(file.bytes) });
        else if (key.startsWith('saves/')) file.bytes.length === SIZE && found.backups.push([key, file.bytes]);
        else if (!readable(file.bytes)) throw new Error(`${file.name} is damaged`);
        else if (key !== 'site.json') found.settings.push([key, file.bytes]);
        else {
            try {
                const { config, classicSlot } = JSON.parse(new TextDecoder().decode(file.bytes));
                if (!invalidConfig(config) && slotOf(slotKey(classicSlot))) found.page = { config, classicSlot }; // else of a later site
            } catch {
                throw new Error('site.json is damaged');
            }
        }
    }
    found.saves.sort((a, b) => a.slot - b.slot);
    if (!seen.size) throw new Error('No saves in this file');
    return found;
}
