// The player's game files for the site: one stream of everything but the movies, cut into parts, and each movie by itself, all
// compressed with brotli and named after their contents. game.json lists them. Nothing here may go into git.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';

process.env.UV_THREADPOOL_SIZE ??= '12'; // before the first compression: each takes a thread
const PART = 32 << 20; // a download that breaks off goes on with the part it was in
const compress = promisify(brotliCompress);
const MB = (n) => (n / 1048576).toFixed(1);

// The files the game reads, and only those: a folder that was played in holds saves and settings of its owner too.
const WANTED = [/^gamedata\.gtc$/i, /^filelist\.inf$/i, /^compress\.inf$/i, /^game data\/music\/[^/]+\.\d$/i, /^game data\/movies\/[^/]+\.mpg$/i];
const MUST = [/^gamedata\.gtc$/i, /^game data\/music\//i, /^game data\/movies\//i];

function list(folder, below = '') {
    return readdirSync(path.join(folder, below), { withFileTypes: true }).flatMap((e) => {
        const name = below + e.name;
        return e.isDirectory() ? list(folder, name + '/') : e.isFile() ? [name] : [];
    });
}

async function part(bytes, out) {
    const name = createHash('sha256').update(bytes).digest('hex');
    const file = path.join(out, name + '.br');
    if (!existsSync(file)) {
        const packed = await compress(bytes, {
            params: {
                [constants.BROTLI_PARAM_QUALITY]: 11,
                [constants.BROTLI_PARAM_LGWIN]: 24,
                [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
            },
        });
        writeFileSync(file + '.tmp', packed);
        renameSync(file + '.tmp', file);
    }
    return { name, size: bytes.length, packed: statSync(file).size };
}

export async function pack(folder, out) {
    const files = list(folder).filter((f) => WANTED.some((w) => w.test(f))).sort();
    for (const must of MUST) {
        if (!files.some((f) => must.test(f))) throw new Error(`${folder}: nothing like ${must} here. Is it the installed game's folder?`);
    }
    mkdirSync(out, { recursive: true });
    const movie = (f) => /\.mpg$/i.test(f);
    const main = files.filter((f) => !movie(f)).map((f) => ({ path: f, bytes: readFileSync(path.join(folder, f)) }));
    const stream = Buffer.concat(main.map((f) => f.bytes));
    const cuts = [];
    for (let at = 0; at < stream.length; at += PART) cuts.push(stream.subarray(at, at + PART));

    console.log(`${files.length} files; compressing takes a minute or two ...`);
    const [parts, movies] = await Promise.all([
        Promise.all(cuts.map((bytes) => part(bytes, out))),
        Promise.all(files.filter(movie).map(async (f) => ({ path: f, ...(await part(readFileSync(path.join(folder, f)), out)) }))),
    ]);
    const game = { version: 1, files: main.map((f) => ({ path: f.path, size: f.bytes.length })), parts, movies };
    writeFileSync(path.join(out, 'game.json'), JSON.stringify(game));

    const keep = new Set([...parts, ...movies].map((p) => p.name + '.br').concat('game.json'));
    for (const old of readdirSync(out)) if (!keep.has(old)) rmSync(path.join(out, old));
    const sum = (l, k) => l.reduce((n, p) => n + p[k], 0);
    console.log(`at the start: ${MB(sum(parts, 'packed'))} MB (${MB(sum(parts, 'size'))} unpacked) in ${parts.length} parts`);
    console.log(`movies, when played: ${MB(sum(movies, 'packed'))} MB (${MB(sum(movies, 'size'))} unpacked), ${movies.length} of them`);
    return game;
}
