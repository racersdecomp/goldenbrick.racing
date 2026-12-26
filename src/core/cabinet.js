// The archives that InstallShield 5 to 9 keeps a disc's files in: data1.hdr (what is in them), data1.cab, data2.cab ... A port
// of racers2-plus's platform/Cabinet.cpp and Inflate.h; the format is explained there. All numbers have the low byte first.

const u16 = (b, at) => b[at] | b[at + 1] << 8;
const u32 = (b, at) => (u16(b, at) | u16(b, at + 2) << 16) >>> 0;
const u64 = (b, at) => u32(b, at) + u32(b, at + 4) * 0x100000000;
const SPLIT = 1, SCRAMBLED = 2, PACKED = 4, INVALID = 8;

// --- Raw deflate (RFC 1951). A piece may end without a last block, so DecompressionStream does not do.

const LENGTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCES = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193,
    12289, 16385, 24577];
const DISTANCE_BITS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

const damaged = () => new Error('an archive on the disc is damaged');

// lengths -> { bits, table: by the next bits, symbol << 4 | length }
function codes(lengths) {
    const counts = new Array(16).fill(0), next = new Array(16).fill(0);
    for (const n of lengths) counts[n]++;
    counts[0] = 0;
    let bits = 1;
    for (let i = 1, code = 0; i < 16; i++) {
        code = (code + counts[i - 1]) << 1;
        next[i] = code;
        if (code + counts[i] > 1 << i) throw damaged();
        if (counts[i]) bits = i;
    }
    const table = new Uint16Array(1 << bits);
    for (let i = 0; i < lengths.length; i++) {
        const length = lengths[i];
        if (!length) continue;
        const forward = next[length]++;
        let reversed = 0;
        for (let bit = 0; bit < length; bit++) reversed |= (forward >> bit & 1) << (length - 1 - bit);
        for (let at = reversed; at < table.length; at += 1 << length) table[at] = i << 4 | length;
    }
    return { bits, table };
}

const FIXED_LETTERS = codes(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)));
const FIXED_DISTANCES = codes(new Array(30).fill(5));

// input -> into out; -> how many bytes came out
export function inflate(input, out) {
    let at = 0, hold = 0, count = 0, done = 0;
    const left = () => (input.length - at) * 8 + count;
    const fill = (n) => {
        for (; count < n; count += 8, at++) hold |= (input[at] ?? 0) << count;
    };
    const take = (n) => {
        fill(n);
        const value = hold & ((1 << n) - 1);
        hold >>>= n;
        count -= n;
        return value;
    };
    const symbol = ({ bits, table }) => {
        fill(bits);
        const entry = table[hold & ((1 << bits) - 1)];
        if (!entry || left() < -128) throw damaged();
        hold >>>= entry & 15;
        count -= entry & 15;
        return entry >> 4;
    };
    const readCodes = () => {
        const order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
        const letters = take(5) + 257, distances = take(5) + 1, n = take(4) + 4;
        const first = new Array(19).fill(0);
        for (let i = 0; i < n; i++) first[order[i]] = take(3);
        if (letters > 286 || distances > 30) throw damaged();
        const table = codes(first), lengths = [];
        while (lengths.length < letters + distances) {
            const s = symbol(table);
            if (s < 16) {
                lengths.push(s);
                continue;
            }
            if (s === 16 && !lengths.length) throw damaged();
            const value = s === 16 ? lengths[lengths.length - 1] : 0;
            let repeat = s === 16 ? 3 + take(2) : s === 17 ? 3 + take(3) : 11 + take(7);
            if (lengths.length + repeat > letters + distances) throw damaged();
            while (repeat--) lengths.push(value);
        }
        return [codes(lengths.slice(0, letters)), codes(lengths.slice(letters))];
    };

    for (let last = 0; !last && left() >= 3;) {
        last = take(1);
        const kind = take(2);
        if (kind === 0) {
            take(count & 7); // to the next whole byte
            if (left() < 32) break;
            const size = take(16), inverse = take(16);
            const from = at - (count >> 3);
            if ((size ^ inverse) !== 0xffff || size > input.length - from || size > out.length - done) throw damaged();
            out.set(input.subarray(from, from + size), done);
            done += size;
            at = from + size;
            hold = count = 0;
            continue;
        }
        if (kind === 3) throw damaged();
        const [letters, distances] = kind === 1 ? [FIXED_LETTERS, FIXED_DISTANCES] : readCodes();
        for (;;) {
            let s = symbol(letters);
            if (s < 256) {
                if (done >= out.length) throw damaged();
                out[done++] = s;
                continue;
            }
            if (s === 256) break;
            s -= 257;
            if (s >= 29) throw damaged();
            const length = LENGTHS[s] + take(LENGTH_BITS[s]);
            const d = symbol(distances);
            if (d >= 30) throw damaged();
            const distance = DISTANCES[d] + take(DISTANCE_BITS[d]);
            if (distance > done || length > out.length - done) throw damaged();
            for (let end = done + length; done < end; done++) out[done] = out[done - distance];
        }
    }
    return done;
}

// --- MD5 (RFC 1321): what the files are checked against

const TURNS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const SINES = Int32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) | 0);

export function md5(bytes) {
    const tail = new Uint8Array((((bytes.length % 64) + 72) >> 6) * 64);
    const whole = bytes.length - (bytes.length % 64);
    tail.set(bytes.subarray(whole));
    tail[bytes.length - whole] = 0x80;
    new DataView(tail.buffer).setBigUint64(tail.length - 8, BigInt(bytes.length) * 8n, true);
    const state = Int32Array.from([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]);
    const words = new Int32Array(16);
    const block = (from, start) => {
        for (let i = 0; i < 16; i++) words[i] = u32(from, start + i * 4) | 0;
        let [a, b, c, d] = state;
        for (let i = 0; i < 64; i++) {
            let f, word;
            if (i < 16) [f, word] = [(b & c) | (~b & d), i];
            else if (i < 32) [f, word] = [(d & b) | (~d & c), (5 * i + 1) & 15];
            else if (i < 48) [f, word] = [b ^ c ^ d, (3 * i + 5) & 15];
            else [f, word] = [c ^ (b | ~d), (7 * i) & 15];
            f = (f + a + SINES[i] + words[word]) | 0;
            a = d;
            d = c;
            c = b;
            const turn = TURNS[(i >> 4) * 4 + (i & 3)];
            b = (b + (f << turn | f >>> (32 - turn))) | 0;
        }
        state[0] += a;
        state[1] += b;
        state[2] += c;
        state[3] += d;
    };
    for (let at = 0; at < whole; at += 64) block(bytes, at);
    for (let at = 0; at < tail.length; at += 64) block(tail, at);
    return new Uint8Array(state.buffer);
}

// --- The archives

// sizes[n]: of volume n in bytes, 0 is data1.hdr, n is data<n>.cab, undefined: not there. read(n, at, size) -> Promise of exactly
// those bytes. -> { files: [{ folder, name, size, complete(), unpack() }] }
export async function openCabinet(sizes, read) {
    const number = sizes[0] > 0 ? 0 : 1, length = sizes[number] ?? 0;
    const unknown = () => new Error('the disc’s files are packed in a way that is not known here');
    if (length < 20) throw unknown();
    const head = await read(number, 0, 20);
    if (String.fromCharCode(...head.subarray(0, 4)) !== 'ISc(') throw unknown();
    const code = u32(head, 4);
    const version = code >>> 24 === 1 ? (code >>> 12) & 15 : code >>> 24 === 2 || code >>> 24 === 4 ? Math.floor((code & 0xffff) / 100) : 0;
    if (version < 5 || version > 16) throw unknown();
    const start = u32(head, 12);
    const size = number ? u32(head, 16) : Math.min(length - Math.min(start, length), 0x4000000); // all of the .hdr that follows
    if (size < 0x3e || size > 0x4000000 || start > length || size > length - start) throw unknown();
    const data = await read(number, start, size);
    const table = u32(data, 0x0c), folders = u32(data, 0x1c), count = u32(data, 0x28), records = u32(data, 0x2c);
    if (table > size || folders > size / 4 || count > size / 4) throw unknown();

    const nothing = new Uint8Array(128);
    const part = (offset, n) => (table + offset + n <= size ? data.subarray(table + offset, table + offset + n) : nothing);
    const text = (offset) => {
        let s = '';
        for (let c; s.length < 259 && (c = part(offset + s.length, 1)[0]);) s += String.fromCharCode(c);
        return s;
    };

    function record(index) {
        if (index < 0 || index >= count) return null;
        let r;
        if (version <= 5) {
            const p = part(u32(part((folders + index) * 4, 4), 0), 0x3a);
            r = { name: u32(p, 0), folder: u32(p, 4), flags: u16(p, 8), size: u32(p, 10), packedSize: u32(p, 14), offset: u32(p, 38), volume: 0,
                sameAs: -1, sum: null };
        } else {
            const p = part(records + index * 0x57, 0x57);
            r = { flags: u16(p, 0), size: u64(p, 2), packedSize: u64(p, 10), offset: u64(p, 18), sum: p.slice(26, 42), name: u32(p, 58),
                folder: u16(p, 62), volume: u16(p, 85), sameAs: p[84] & 1 ? u32(p, 76) : -1 };
            if (!r.sum.some(Boolean)) r.sum = null;
        }
        // A file that the disc has loose beside the archives is listed too, as beginning at 0, where a volume's head is.
        const here = r.offset || !r.size || r.sameAs >= 0;
        return here && !(r.flags & INVALID) && r.name ? r : null;
    }

    // The record with the bytes of the file: several may share them.
    function contents(index) {
        for (let hops = 0; hops < 1000; hops++) {
            const r = record(index);
            if (!r) return null;
            if (r.sameAs < 0) return { index, r };
            index = r.sameAs;
        }
        return null;
    }

    const heads = new Map();
    async function volume(n) {
        if (!heads.has(n)) {
            const wide = version > 5, need = wide ? 84 : 60;
            let found = null;
            if (n >= 1 && sizes[n] >= need) {
                const h = await read(n, 0, need);
                if (String.fromCharCode(...h.subarray(0, 4)) === 'ISc(') {
                    const v = Array.from({ length: 6 }, (_, i) => (wide ? u64(h, 36 + i * 8) : u32(h, 36 + i * 4)));
                    found = { length: sizes[n], first: u32(h, 28), last: u32(h, 32), firstOffset: v[0], firstSize: v[1], firstPacked: v[2],
                        lastOffset: v[3], lastSize: v[4], lastPacked: v[5] };
                }
            }
            heads.set(n, found);
        }
        return heads.get(n);
    }

    // Where in volume n the file's bytes are.
    async function extent(index, r, n) {
        const v = await volume(n);
        if (!v) return null;
        const packed = r.flags & PACKED;
        const hasLast = v.lastOffset !== 0 && v.lastOffset !== 0x7fffffff;
        const split = version <= 5 // the flag cannot be relied on there
            ? (index === v.last && hasLast && v.lastPacked !== r.packedSize) || (index === v.first && v.firstPacked !== r.packedSize)
            : r.flags & SPLIT;
        let at, n2;
        if (!split) [at, n2] = [r.offset, packed ? r.packedSize : r.size];
        else if (index === v.last && hasLast) [at, n2] = [v.lastOffset, packed ? v.lastPacked : v.lastSize];
        else if (index === v.first) [at, n2] = [v.firstOffset, packed ? v.firstPacked : v.firstSize];
        else return null;
        return at <= v.length && n2 <= v.length - at ? { at, size: n2 } : null;
    }

    async function firstVolume(index, r) {
        for (let n = Math.max(r.volume, 1); n <= 99; n++) {
            const v = await volume(n);
            if (!v) return 0;
            if (index <= v.last) return n;
        }
        return 0;
    }

    // -> [{ volume, at, size }] that hold the file as stored, or null if not all of it is there
    async function pieces(start) {
        const found = contents(start);
        if (!found) return null;
        const { index, r } = found, list = [];
        let wanted = r.flags & PACKED ? r.packedSize : r.size;
        for (let n = wanted > 0 ? await firstVolume(index, r) : 0; wanted > 0; n++) {
            const e = n && await extent(index, r, n);
            if (!e || !e.size) return null;
            list.push({ volume: n, ...e });
            wanted -= e.size;
        }
        return wanted === 0 ? { r, list } : null;
    }

    async function unpack(start) {
        const found = await pieces(start);
        if (!found) throw new Error('an archive on the disc is cut off');
        const { r, list } = found;
        const stored = new Uint8Array(r.flags & PACKED ? r.packedSize : r.size);
        let at = 0;
        for (const p of list) {
            stored.set(await read(p.volume, p.at, p.size), at);
            at += p.size;
        }
        if (r.flags & SCRAMBLED) {
            for (let i = 0; i < stored.length; i++) {
                const value = stored[i] ^ 0xd5;
                stored[i] = ((value >> 2 | value << 6) & 255) - (i % 0x47);
            }
        }
        let out = stored;
        if (r.flags & PACKED) { // pieces, each with its length in two bytes and then deflate that starts afresh
            out = new Uint8Array(r.size);
            const piece = new Uint8Array(131072);
            let done = 0;
            for (let from = 0; done < r.size;) {
                const length = u16(stored, from);
                if (!length || from + 2 + length > stored.length) throw damaged();
                const n = inflate(stored.subarray(from + 2, from + 2 + length), piece);
                if (!n || n > r.size - done) throw damaged();
                out.set(piece.subarray(0, n), done);
                done += n;
                from += 2 + length;
                await new Promise((go) => setTimeout(go)); // the page stays alive
            }
        }
        if (r.sum && md5(out).some((b, i) => b !== r.sum[i])) throw damaged();
        return out;
    }

    const files = [];
    for (let i = 0; i < count; i++) {
        const r = record(i);
        if (!r) continue;
        const name = text(r.name);
        if (!name) continue;
        const folder = r.folder < folders ? text(u32(part(r.folder * 4, 4), 0)) : '';
        files.push({ folder, name, size: r.size, complete: async () => !!(await pieces(i)), unpack: () => unpack(i) });
    }
    return { files };
}
