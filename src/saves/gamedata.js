// The game's own words, out of the player's game files: GAMEDATA.GTC is cut into packed chunks (COMPRESS.INF) and holds the files that
// FILELIST.INF names (src/Engine/Core/File Support.cpp). Everything the editor wants lies at its start.
const CHUNK = 0x20000;
const latin = new TextDecoder('latin1');
const wide = new TextDecoder('utf-16le');

// Decompress in src/Engine/Windows/Platform Support.cpp. A damaged stream throws.
function unpack(from, size) {
    const to = new Uint8Array(size);
    let at = 0, out = 0, bits = 0, left = 0;
    const byte = () => {
        if (at >= from.length) throw new Error('game files: a chunk ends early');
        return from[at++];
    };
    const load = () => {
        bits = (byte() | byte() << 8 | byte() << 16 | byte() << 24) >>> 0;
        left = 32;
    };
    const next = () => {
        bits >>>= 1;
        if (!--left) load();
        return bits & 1;
    };
    const copy = (back, count) => {
        if (back > out || out + count > size) throw new Error('game files: a chunk is damaged');
        for (; count--; out++) to[out] = to[out - back];
    };
    load();
    for (let bit = bits & 1; ; bit = next()) {
        if (!bit) {
            if (out >= size) throw new Error('game files: a chunk is damaged');
            to[out++] = byte();
        } else if (next()) {
            const word = byte() | byte() << 8;
            let back = 0x2000 - (word >> 3), count = word & 7;
            if (count) count += 2;
            else {
                count = byte();
                if (count & 0x80) back += 0x2000;
                count &= 0x7f;
                if (count === 1) return to;
                count = count ? count + 2 : byte() | byte() << 8;
            }
            copy(back, count);
        } else {
            const back = 256 - byte();
            const more = next() ? 4 : 2;
            copy(back, more);
            if (next()) copy(back, 1);
        }
    }
}

// files: name in capitals -> its bytes, or as many of them as are there. -> read(path)
export function openArchive(files) {
    const table = new DataView(files['COMPRESS.INF'].slice().buffer), names = files['FILELIST.INF'], data = files['GAMEDATA.GTC'];
    const where = new Map();
    const numbers = new DataView(names.buffer, names.byteOffset, names.length);
    for (let i = 0; i + 0x88 <= names.length; i += 0x88) {
        const name = latin.decode(names.subarray(i, i + 0x80));
        where.set(name.slice(0, name.indexOf('\0')).toUpperCase(), [numbers.getInt32(i + 0x80, true), numbers.getInt32(i + 0x84, true)]);
    }
    const chunks = new Map();
    const chunk = (n) => {
        if (!chunks.has(n)) {
            const [offset, packed, padded] = [0, 4, 8].map((k) => table.getInt32(n * 20 + k, true));
            if (offset + padded > data.length) throw new Error('game files: not all here');
            chunks.set(n, padded < CHUNK ? unpack(data.subarray(offset + padded - packed, offset + padded), CHUNK) : data.subarray(offset, offset + CHUNK));
        }
        return chunks.get(n);
    };
    return (path) => {
        const entry = where.get(path.toUpperCase());
        if (!entry) throw new Error(`game files: no ${path}`);
        const [offset, size] = entry, bytes = new Uint8Array(size);
        for (let done = 0; done < size; ) {
            const at = offset + done, part = chunk(Math.floor(at / CHUNK)).subarray(at % CHUNK, at % CHUNK + size - done);
            bytes.set(part, done);
            done += part.length;
        }
        return bytes;
    };
}

// src/Engine/Core/Localisation Strings.cpp: entries of 16 bytes, a name and, counted from its own place, where the text begins.
export function strings(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const at = (view.getInt32(0, true) + 3) * 4 + 4;
    return Array.from({ length: view.getInt32(at - 4, true) }, (_, i) => {
        const field = at + i * 16 + 12, from = field + view.getInt32(field, true);
        let end = from;
        while (end + 1 < bytes.length && (bytes[end] || bytes[end + 1])) end += 2;
        return wide.decode(bytes.subarray(from, end));
    });
}

export const lines = (bytes) => latin.decode(bytes).split(/[\r\n]+/).map((l) => l.trim()).filter((l) => l && !/^(\/\/|;|#)/.test(l));
