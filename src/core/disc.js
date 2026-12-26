// The game's files out of the player's own image of the disc (.iso, .bin, .img, .mdf, .nrg), read where it lies: nothing is sent
// anywhere. As racers2-plus's platform/GameFiles.cpp: ISO 9660 with Joliet's long names, 2048 bytes to a sector or raw ones,
// and the files as they are or in the installer's archives (cabinet.js).
import { openCabinet } from './cabinet.js';

const CORE = ['filelist.inf', 'compress.inf', 'gamedata.gtc'];
const MUSIC = ['arctic', 'bonus', 'dino', 'mars', 'menu', 'sandybay', 'xalax'];
const u32 = (b, at) => (b[at] | b[at + 1] << 8 | b[at + 2] << 16 | b[at + 3] << 24) >>> 0;
const text = (b, from, to) => String.fromCharCode(...b.subarray(from, to));

const notIt = () => new Error('This is not an image of the LEGO Racers 2 disc');
const cutOff = () => new Error('This image is cut off: not all of the game is in it');

async function openImage(file) {
    const bytes = async (at, n) => new Uint8Array(await file.slice(at, at + n).arrayBuffer());
    // Sizes with and without the sector's head, its checksums and the subchannels; Nero's images start with the 150 sectors
    // before the first.
    const shapes = [[2048, 0], [2352, 16], [2352, 24], [2448, 16], [2448, 24], [2336, 8], [2336, 0]];
    for (const lead of [0, 150]) {
        for (const [sector, data] of shapes) {
            const base = lead * sector;
            const mark = await bytes(base + 16 * sector + data, 6);
            if (mark[0] !== 1 || text(mark, 1, 6) !== 'CD001') continue;

            // The data of count sectors
            const sectors = async (first, count) => {
                const at = base + first * sector;
                if (sector === 2048) {
                    const all = await bytes(at, count * 2048);
                    if (all.length !== count * 2048) throw cutOff();
                    return all;
                }
                const need = (count - 1) * sector + data + 2048; // the last one's end may be missing
                const raw = await bytes(at, need);
                if (raw.length !== need) throw cutOff();
                const out = new Uint8Array(count * 2048);
                for (let i = 0; i < count; i++) out.set(raw.subarray(i * sector + data, i * sector + data + 2048), i * 2048);
                return out;
            };
            // size bytes from byte `from` of what starts at the sector
            const read = async (start, from, size) => {
                if (!size) return new Uint8Array(0);
                const first = start + Math.floor(from / 2048), skip = from % 2048, out = new Uint8Array(size);
                const count = Math.ceil((skip + size) / 2048);
                for (let done = 0; done < count; done += 2048) {
                    const piece = await sectors(first + done, Math.min(2048, count - done));
                    const begin = Math.max(skip - done * 2048, 0), put = done * 2048 + begin - skip;
                    out.set(piece.subarray(begin, begin + size - put), put);
                }
                return out;
            };
            const whole = (start, size) => base + (start + Math.ceil(size / 2048) - 1) * sector + data + (size ? (size - 1) % 2048 + 1 : 0) <= file.size;

            let root = null, joliet = false;
            for (let at = 16; at < 48; at++) {
                const d = await sectors(at, 1);
                if (text(d, 1, 6) !== 'CD001' || d[0] === 255) break;
                const long = d[0] === 2 && d[88] === 37 && d[89] === 47 && '@CE'.includes(String.fromCharCode(d[90]));
                if ((d[0] === 1 && !root) || (long && !joliet)) {
                    root = { sector: u32(d, 158), size: u32(d, 166) };
                    joliet = long;
                }
            }
            if (root) return { sectors, read, whole, root, joliet };
        }
    }
    return null;
}

// Every file of the image: { folder (its own name), dir (where it is, unique), name, sector, size }
async function walk(image) {
    const found = [], folders = [{ ...image.root, name: '', depth: 0 }], seen = new Set([image.root.sector]);
    for (let at = 0; at < folders.length; at++) {
        const folder = folders[at];
        const count = Math.ceil(folder.size / 2048);
        if (!count || count > 2048) continue;
        const data = await image.sectors(folder.sector, count);
        for (let offset = 0; offset < data.length;) {
            const length = data[offset], left = 2048 - (offset % 2048);
            if (!length) { // the rest of the sector is empty
                offset += left;
                continue;
            }
            const r = data.subarray(offset, offset + length);
            offset += length;
            if (length > left) break;
            if (length < 34 || r[32] + 33 > length || (r[32] === 1 && r[33] < 2)) continue; // damaged, or itself and the one above
            const raw = r.subarray(33, 33 + r[32]);
            let name = '';
            if (image.joliet) for (let i = 0; i + 1 < raw.length; i += 2) name += String.fromCharCode(raw[i] << 8 | raw[i + 1]);
            else name = text(raw, 0, raw.length);
            name = name.split(';')[0].replace(/\.$/, '');
            const sector = u32(r, 2) + r[1], size = u32(r, 10);
            if (r[25] & 2) {
                if (folder.depth < 8 && folders.length < 2000 && !seen.has(sector)) {
                    seen.add(sector);
                    folders.push({ sector, size, name, depth: folder.depth + 1 });
                }
                continue;
            }
            found.push({ folder: folder.name, dir: at, name, sector, size });
        }
    }
    return found;
}

// The path in the copy, in small letters, of a movie or a piece of music, from its own name and its folder's; '' if neither.
function mediaName(folder, name) {
    if (/[/\\:]/.test(name) || name.startsWith('.')) return '';
    folder = folder.toLowerCase();
    if (folder === 'movies' && /\.mpg$/i.test(name)) return 'game data/movies/' + name.toLowerCase();
    if (folder === 'music' && /\.\d$/.test(name)) return 'game data/music/' + name.toLowerCase();
    return '';
}

// The same for a file of the archives. An installer's folders need not be the game's, so the names of the pieces of music count too.
function packedName(file) {
    const name = file.name.toLowerCase();
    if (/[^ -~]/.test(name)) return '';
    if (CORE.includes(name)) return name;
    if (mediaName('movies', file.name)) return mediaName('movies', file.name);
    const music = mediaName('music', file.name);
    return music && (/music$/i.test(file.folder) || MUSIC.includes(name.split('.')[0])) ? music : '';
}

const ARCHIVE = /^data(1\.hdr|([1-9]\d?)\.cab)$/i;

// -> Map: path in the copy, in small letters -> { path (as on the disc, under the site's folder names), size, read() }
export async function readDisc(file) {
    const image = await openImage(file);
    if (!image) throw notIt();
    const files = await walk(image);
    const found = new Map();
    const add = (key, name, size, read) => {
        if (found.has(key)) return; // the first one counts
        const folder = key.startsWith('game data/movies/') ? 'game data/Movies/' : key.startsWith('game data/music/') ? 'game data/music/' : '';
        found.set(key, { path: folder ? folder + name : name.toUpperCase(), size, read });
    };
    const sets = new Map(); // folder -> volume number -> its file
    for (const f of files) {
        const archive = ARCHIVE.exec(f.name);
        if (archive && image.whole(f.sector, f.size)) {
            if (!sets.has(f.dir)) sets.set(f.dir, []);
            sets.get(f.dir)[Number(archive[2] ?? 0)] = f;
        }
        const key = CORE.includes(f.name.toLowerCase()) ? f.name.toLowerCase() : mediaName(f.folder, f.name);
        if (!key) continue;
        add(key, f.name, f.size, () => {
            if (!image.whole(f.sector, f.size)) throw cutOff();
            return image.read(f.sector, 0, f.size);
        });
    }

    // What is not there as it is may be in the installer's archives; the first set with something of the game in it.
    let unknown = null;
    for (const set of sets.values()) {
        const before = found.size;
        try {
            const cabinet = await openCabinet(Array.from(set, (v) => v?.size), (n, at, size) => {
                if (at + size > set[n].size) throw cutOff();
                return image.read(set[n].sector, at, size);
            });
            for (const packed of cabinet.files) {
                const key = packedName(packed);
                if (key && !found.has(key) && (await packed.complete())) add(key, packed.name, packed.size, packed.unpack);
            }
        } catch (error) {
            unknown = error;
        }
        if (found.size > before) break;
    }

    const lacking = CORE.filter((name) => !found.has(name));
    if (lacking.length || ![...found.keys()].some((k) => k.startsWith('game data/music/'))) {
        if (files.some((f) => /^system\.cnf$/i.test(f.name))) throw new Error('This is a PlayStation disc. The PC game’s disc is needed');
        if (unknown) throw unknown;
        throw notIt();
    }
    // COMPRESS.INF lists the pieces of GAMEDATA.GTC: the last one must be in it.
    const table = await found.get('compress.inf').read(), size = found.get('gamedata.gtc').size;
    const last = Math.floor(table.length / 20) * 20 - 20;
    if (last < 0 || u32(table, last) + u32(table, last + 4) > size) throw cutOff();
    return found;
}
