// As much of the zip format as a backup needs. Written without compression (saves are small); read also as other programs pack them.
const MANY = 2000;

const table = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
});
function crc32(bytes) {
    let c = -1;
    for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8);
    return ~c >>> 0;
}

function record(size, fields) {
    const v = new DataView(new ArrayBuffer(size));
    for (const [at, bits, n] of fields) bits === 16 ? v.setUint16(at, n, true) : v.setUint32(at, n, true);
    return new Uint8Array(v.buffer);
}

// files: [{ name, bytes, time }]
export function zip(files) {
    const local = [], central = [];
    let at = 0, listed = 0;
    for (const { name, bytes, time } of files) {
        const text = new TextEncoder().encode(name), d = new Date(time);
        const clock = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, day = Math.max(0, d.getFullYear() - 1980) << 9 | d.getMonth() + 1 << 5 | d.getDate();
        // version, flags (names in UTF-8), method, time, day, sum, sizes, length of the name
        const common = (o) => [[o, 16, 20], [o + 2, 16, 0x800], [o + 6, 16, clock], [o + 8, 16, day], [o + 10, 32, crc32(bytes)],
            [o + 14, 32, bytes.length], [o + 18, 32, bytes.length], [o + 22, 16, text.length]];
        local.push(record(30, [[0, 32, 0x04034b50], ...common(4)]), text, bytes);
        const entry = [record(46, [[0, 32, 0x02014b50], [4, 16, 20], ...common(6), [42, 32, at]]), text];
        central.push(...entry);
        at += 30 + text.length + bytes.length;
        listed += 46 + text.length;
    }
    const end = record(22, [[0, 32, 0x06054b50], [8, 16, files.length], [10, 16, files.length], [12, 32, listed], [16, 32, at]]);
    return new Blob([...local, ...central, end], { type: 'application/zip' });
}

export const isZip = (bytes) => bytes[0] === 0x50 && bytes[1] === 0x4b;

async function inflate(bytes, size) {
    const out = new Uint8Array(size);
    let at = 0;
    for (const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(); ; ) {
        const { done, value } = await reader.read();
        if (done) break;
        if (at + value.length > size) throw new Error();
        out.set(value, at);
        at += value.length;
    }
    if (at !== size) throw new Error();
    return out;
}

// -> [{ name, bytes }] of the files that wanted(name) takes and that are no larger than `largest`. Anything wrong in the file: throws
export async function unzip(bytes, wanted, largest) {
    try {
        const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), found = [];
        let end = bytes.length - 22;
        while (v.getUint32(end, true) !== 0x06054b50) end--;
        const count = v.getUint16(end + 10, true);
        if (count > MANY) throw new Error();
        for (let i = 0, at = v.getUint32(end + 16, true); i < count; i++) {
            if (v.getUint32(at, true) !== 0x02014b50) throw new Error();
            const [flags, method] = [8, 10].map((o) => v.getUint16(at + o, true));
            const [sum, packed, size] = [16, 20, 24].map((o) => v.getUint32(at + o, true));
            const [text, extra, note] = [28, 30, 32].map((o) => v.getUint16(at + o, true)), local = v.getUint32(at + 42, true);
            const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + text)).replaceAll('\\', '/');
            at += 46 + text + extra + note;
            if (name.endsWith('/') || !wanted(name)) continue;
            if (size > largest || flags & 1 || (method && method !== 8) || v.getUint32(local, true) !== 0x04034b50) throw new Error();
            const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true), data = bytes.subarray(from, from + packed);
            const whole = method ? await inflate(data, size) : data.slice();
            if (whole.length !== size || crc32(whole) !== sum) throw new Error();
            found.push({ name, bytes: whole });
        }
        return found;
    } catch {
        throw new Error('This zip file is damaged');
    }
}
