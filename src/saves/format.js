// The game's save, the same file in every version of it: sGameData (settings, menus, garage) and then sSaveData (the adventure).
// src/Game Code/Game Control/Game Data.h and Story Control.h have the layout. Only what is changed is written, so a save that is read and
// written again is the same, byte for byte, with everything in it that is not understood here.
export const SIZE = 0x9df0;
const STORY = 0x7fbc, STORY_SUM = STORY + 0x1e30, SUM = 0x7fb8, MAGIC = 0x7fb4;
const CAR = 0x2f4, MAX_BRICKS = 36;
export const WORLDS = ['SANDY BAY', 'ARCTIC', 'DINO', 'MARS', 'XALAX']; // as Plus calls them; with the game files here: their names
export const NAME_LENGTH = 8;
export const PLAIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const BRICKS = 35;
export const LANGUAGES = ['dan', 'dut', 'bri', 'ame', 'fre', 'ger', 'ita', 'spa', 'swe'];
// WorldAccess: golden bricks from races, golden bricks in all, car upgrades
export const ACCESS = [[0, 0, 0], [4, 9, 0], [4, 4, 0], [4, 8, 0], [4, 16, 3]];
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i));

function sum(bytes, from, size) {
    let s = 0;
    for (let i = from; i < from + size - 1; i++) s = (s + bytes[i] * bytes[i + 1]) | 0;
    return s;
}

const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.length);

// '' or what is wrong. The first four are what the game asks itself; the rest it takes unasked and then falls over.
export function problem(bytes) {
    if (bytes.length !== SIZE) return 'Not a save of LEGO Racers 2';
    const v = viewOf(bytes), int = (at) => v.getInt32(at, true), within = (at, low, high) => int(at) >= low && int(at) <= high;
    if (v.getUint32(MAGIC, true) !== 0xf00cf00c) return 'Not a save of LEGO Racers 2';
    if (int(SUM) !== sum(bytes, 0, SUM) || int(STORY_SUM) !== sum(bytes, STORY, 0x1e30)) return 'Damaged';
    const adventure = int(STORY) !== 0;
    if (adventure && v.getUint32(STORY + 0x1e2c, true) !== 0xb00bface) return 'Damaged';
    let good = within(0xb0, 0, 8);
    for (let i = 0; i < 40; i++) good &&= within(0x94c + i * CAR, 0, MAX_BRICKS);
    if (adventure) {
        good &&= within(STORY + 4, 1, 2) && within(STORY + 0x1de0, 0, 4) && within(STORY + 0x1de4, -1, 7) && within(STORY + 0x1df0, 0, 12);
        for (let p = 0; good && p < int(STORY + 4); p++) good = within(STORY + 0x58 + (p * 5 + int(STORY + 0x1de0)) * CAR, 1, MAX_BRICKS);
    }
    return good ? '' : 'Damaged';
}

// One place for each thing: how it is read and how it is written.
class Fields {
    constructor(bytes) {
        this.bytes = bytes;
        this.v = viewOf(bytes);
    }
    int = (at) => this.v.getInt32(at, true);
    setInt = (at, n) => this.v.setInt32(at, n, true);
    float = (at) => this.v.getFloat32(at, true);
    setFloat = (at, n) => this.v.setFloat32(at, n, true);
    bit = (at, n) => (this.v.getUint32(at, true) >>> n & 1) === 1;
    setBit = (at, n, on) => this.setInt(at, on ? this.int(at) | 1 << n : this.int(at) & ~(1 << n));
    name(at) {
        let s = '';
        for (let i = 0; i < 10 && this.v.getUint16(at + i * 2, true); i++) s += String.fromCharCode(this.v.getUint16(at + i * 2, true));
        return s;
    }
    setName(at, text) {
        for (let i = 0; i < 10; i++) this.v.setUint16(at + i * 2, i < text.length ? text.charCodeAt(i) : 0, true);
    }
}

const int = (at) => [(f) => f.int(at), (f, n) => f.setInt(at, n)];
const float = (at) => [(f) => f.float(at), (f, n) => f.setFloat(at, n)];
const bit = (at, n) => [(f) => f.bit(at, n), (f, on) => f.setBit(at, n, on)];
const flag = (at) => [(f) => f.int(at) !== 0, (f, on) => f.setInt(at, on ? 1 : 0)];
const name = (at) => [(f) => f.name(at), (f, text) => f.setName(at, text)];
const driver = (at) => [ // -1: none yet
    (f) => ({ head: f.int(at), face: f.int(at + 4), torso: f.int(at + 8), legs: f.int(at + 12) }),
    (f, d) => [d.head, d.face, d.torso, d.legs].forEach((n, i) => f.setInt(at + i * 4, n)),
];
const best = (at) => [ // time -1: none
    (f) => ({ name: f.name(at), time: f.float(at + 20) }),
    (f, t) => {
        f.setName(at, t.time < 0 ? '-'.repeat(8) : t.name);
        f.setFloat(at + 20, t.time);
    },
];
const car = (at) => [ // the number of its bricks; it can only be taken away
    (f) => f.int(at),
    (f) => f.bytes.fill(0, at, at + CAR),
];

// cTrackLockData. The worlds are in a list too, in the order they were opened.
const world = (at, w) => [(f) => f.bit(at, w), (f, on) => {
    f.setBit(at, w, on);
    const list = times(5, (i) => f.int(at + 8 + i * 4)).filter((n) => n !== -1 && n !== w);
    if (on) list.push(w);
    times(5, (i) => f.setInt(at + 8 + i * 4, list[i] ?? -1));
}];
const open = (at) => ({
    worlds: times(5, (w) => world(at, w)),
    tracks: times(5, (w) => times(w ? 5 : 4, (t) => bit(at, w * 5 + 5 + t))), // Sandy Bay has four
    bonus: times(5, (w) => times(2, (b) => bit(at + 4, w * 3 + b))),
});

const BEST = 0x244, LOCKS = STORY + 0x1e04;
const layout = {
    names: times(2, (i) => name(4 + i * 20)),
    drivers: times(2, (i) => driver(0x7f6c + i * 16)),
    open: open(0x220),
    cars: [bit(0x240, 1), bit(0x240, 0)], // the Bugatti, Rocket Racer's
    laps: times(5, (w) => times(w ? 5 : 4, (t) => int(0x2c + (w * 5 + t) * 4))),
    lapTimes: times(5, (w) => times(w ? 5 : 4, (t) => best(BEST + (w * 5 + t) * 24))),
    bonusTimes: times(5, (w) => times(2, (b) => best(BEST + 0x4b0 + (w * 2 + b) * 24))),
    garage: times(5, (w) => times(8, (i) => car(0x94c + (w * 8 + i) * CAR))),
    options: {
        catchUp: flag(0xa4), vibration: [flag(0xa8), flag(0xac)], sideBySide: [(f) => f.int(0x94) === 2, (f, on) => f.setInt(0x94, on ? 2 : 1)],
        music: float(0x98), effects: float(0x9c), quality: int(0xa0), detail: int(0x20c), image: int(0x210), compression: int(0x214),
    },
};
const player = (p) => ({ name: name(STORY + 8 + p * 20), driver: driver(STORY + 0x30 + p * 16), male: flag(STORY + 0x50 + p * 4) });
const adventureLayout = (players) => ({
    players: times(players, player),
    world: [(f) => f.int(STORY + 0x1de0), (f, n) => {
        f.setInt(STORY + 0x1de0, n);
        f.setInt(STORY + 0x1df0, 8); // starts at the jump point, which every world has
    }],
    race: times(5, (w) => times(4, (t) => bit(STORY + 0x1df4, w * 4 + t))),
    hidden: times(5, (w) => times(3, (b) => bit(STORY + 0x1df8, w * 3 + b))),
    // wheels, shield, engine: the boss's (Arctic, Mars, Dino) and the bonus games', up to ten
    upgrades: times(3, (i) => ({
        boss: bit(STORY + 0x1dfc, i * 5 + 4),
        bonus: [(f) => f.int(STORY + 0x1dfc) >>> i * 5 & 15, (f, n) => f.setInt(STORY + 0x1dfc, f.int(STORY + 0x1dfc) & ~(15 << i * 5) | n << i * 5)],
    })),
    champion: flag(STORY + 0x1e00),
    open: open(LOCKS),
    bonusWon: times(5, (w) => times(2, (b) => bit(LOCKS + 4, 15 + w * 2 + b))),
    cars: [bit(STORY + 0x1e24, 1), bit(STORY + 0x1e24, 0)],
    script: int(STORY + 0x1de4),
    difficulty: float(STORY + 0x1e28),
});

const isField = (l) => typeof l?.[0] === 'function';
const map = (l, f) => (isField(l) ? f(l) : Array.isArray(l) ? l.map((x) => map(x, f)) : Object.fromEntries(Object.entries(l).map(([k, x]) => [k, map(x, f)])));
const same = (a, b) => (typeof a === 'object' && a ? Object.keys(a).every((k) => same(a[k], b[k])) : Object.is(a, b));

function put(l, f, was, now) {
    if (!isField(l)) return Object.keys(l).forEach((k) => put(l[k], f, was[k], now[k]));
    if (!same(was, now)) l[1](f, now);
}

// -> the save as plain values: menus' and options, and .adventure or null
export function read(bytes) {
    const f = new Fields(bytes), get = (l) => map(l, ([from]) => from(f));
    const save = get(layout);
    save.language = f.int(0xb0);
    save.adventure = f.int(STORY) ? get(adventureLayout(f.int(STORY + 4))) : null;
    if (save.adventure) {
        // the worlds with a car of each player: only there can it go on
        save.adventure.been = times(5, (w) => save.adventure.players.every((_, p) => f.int(STORY + 0x58 + (p * 5 + w) * CAR) > 0));
        save.adventure.visited = times(5, (w) => f.bit(LOCKS + 0x1c, w));
    }
    return save;
}

// -> new bytes: the old ones with what differs in `save`
export function write(bytes, save) {
    const out = bytes.slice(), f = new Fields(out), was = read(bytes);
    const wrong = invalid(save, was);
    if (wrong) throw new Error(wrong);
    put(layout, f, was, save);
    if (was.adventure) put(adventureLayout(was.adventure.players.length), f, was.adventure, save.adventure);
    f.setInt(SUM, sum(out, 0, SUM));
    f.setInt(STORY_SUM, sum(out, STORY, 0x1e30));
    return out;
}

// '' or the first value that the game would not take. What was in the save before may stay.
export function invalid(save, was) {
    const errors = [];
    const check = (now, before, good, what) => same(now, before) || good(now) || errors.push(what);
    const range = (low, high) => (n) => Number.isInteger(n) && n >= low && n <= high;
    const share = (n) => n >= 0 && n <= 1;
    const named = (n) => n.length >= 1 && n.length <= NAME_LENGTH;
    const timed = (t) => t.time === -1 || (t.time >= 1 && t.time < 6000 && named(t.name));
    const dressed = (d) => Object.values(d).every(range(0, 999));
    save.names.forEach((n, i) => check(n, was.names[i], named, 'Name'));
    save.drivers.forEach((d, i) => check(d, was.drivers[i], dressed, 'Driver'));
    save.laps.flat().forEach((n, i) => check(n, was.laps.flat()[i], range(1, 5), 'Laps'));
    for (const k of ['lapTimes', 'bonusTimes']) save[k].flat().forEach((t, i) => check(t, was[k].flat()[i], timed, 'Time'));
    save.garage.flat().forEach((n, i) => check(n, was.garage.flat()[i], (x) => x === 0, 'Garage'));
    const o = save.options, p = was.options;
    check(o.music, p.music, share, 'Music');
    check(o.effects, p.effects, share, 'Effects');
    check(o.quality, p.quality, range(0, 2), 'Sound quality');
    check(o.detail, p.detail, range(1, 10), 'Detail level');
    check(o.image, p.image, range(1, 10), 'Image quality');
    check(o.compression, p.compression, range(1, 5), 'Compression');
    const a = save.adventure, b = was.adventure;
    if (a && b) {
        a.players.forEach((x, i) => {
            check(x.name, b.players[i].name, named, 'Name');
            check(x.driver, b.players[i].driver, dressed, 'Driver');
        });
        check(a.world, b.world, (n) => range(0, 4)(n) && b.been[n], 'World');
        check(a.script, b.script, range(3, 7), 'Challenges');
        check(a.difficulty, b.difficulty, (n) => n >= -1 && n <= 1, 'Difficulty');
        a.upgrades.forEach((u, i) => check(u.bonus, b.upgrades[i].bonus, range(0, 10), 'Upgrades'));
    }
    return errors[0] || '';
}

export const count = (flags) => flags.flat().filter(Boolean).length;
export const bricks = (adventure) => count(adventure.race) + count(adventure.hidden);

// What the game does by itself when a brick or an upgrade is won (SetNewUnlockedTracks): it opens, and never closes.
export function follow(save) {
    const a = save.adventure;
    if (!a) return;
    const have = [count(a.race), bricks(a), count(a.upgrades.map((u) => u.boss))];
    for (let w = 0; w < 5; w++) {
        if (ACCESS[w].every((n, i) => have[i] >= n)) a.open.worlds[w] = true;
        if (!a.open.worlds[w]) continue;
        a.open.tracks[w].forEach((_, t) => {
            if (w ? t < 4 || a.race[w].every(Boolean) : t === 0 || a.race[0][t - 1]) a.open.tracks[w][t] = true;
        });
    }
    if (a.script >= 3) { // Sandy Bay's challengers wait one after the other
        const next = a.race[0].indexOf(false);
        a.script = next < 0 ? 7 : 3 + next;
    }
    a.cars.forEach((on, i) => (save.cars[i] ||= on));
    for (let w = 0; w < 5; w++) {
        save.open.worlds[w] ||= a.open.worlds[w];
        if (save.open.worlds[w]) save.open.tracks[w].fill(true);
        a.open.bonus[w].forEach((on, i) => (save.open.bonus[w][i] ||= on));
    }
}

// For lists: { adventure, name, bricks, world }
export function summary(bytes) {
    const save = read(bytes), a = save.adventure;
    return { adventure: !!a, name: a ? a.players[0].name : save.names[0], bricks: a ? bricks(a) : 0, world: a ? a.world : 0, language: save.language };
}
