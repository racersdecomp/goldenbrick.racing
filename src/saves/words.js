// The names on the pages: the game's own, in its language, once its files are here; plain ones until then.
import { firstFiles } from '../core/files.js';
import { LANGUAGES, PLAIN } from './format.js';
import { openArchive, strings } from './gamedata.js';

const TRACKS = [0x92, 0x8d, 0x97, 0x9c, 0xa1]; // of each world
const WORDS = {
    letters: [0xb5, PLAIN], easy: [0xad, 'Easy'], hard: [0xae, 'Hard'], bestLap: [0xa6, 'Best Lap'], bestTime: [0xaf, 'Best Time'],
    laps: [0xb, 'LAPS'], music: [8, 'MUSIC VOL'], effects: [9, 'SFX VOL'], catchUp: [0xa, 'CATCH UP'], vibration: [0xab, 'Vibration'],
    quality: [0x20c, 'Quality'], low: [0x20d, 'Low'], medium: [0x20e, 'Medium'], high: [0x20f, 'High'], detail: [0x32c, 'Detail Level'],
    image: [0x32d, 'Image Quality'], compression: [0x33f, 'Compression'], rocketRacer: [0x1fe, 'Rocket Racer'],
};

let archive;
export async function words(language) {
    let text = [];
    try {
        archive ??= firstFiles().then((files) => files && openArchive(files));
        const open = await archive;
        if (open) text = strings(open(`Game Data\\Text\\Lego Strings.${LANGUAGES[language] || 'ame'}`));
        else archive = null; // perhaps the next time
    } catch (error) {
        console.warn(error); // other files than those this knows
    }
    return {
        ...Object.fromEntries(Object.entries(WORDS).map(([key, [id, plain]]) => [key, text[id] || plain])),
        worlds: ['Sandy Bay', 'Arctic', 'Dino Island', 'Mars', 'Xalax'].map((plain, w) => text[0x84 + w] || plain),
        tracks: TRACKS.map((id, w) => Array.from({ length: w ? 5 : 4 }, (_, t) => text[id + t] || `Track ${t + 1}`)),
    };
}
