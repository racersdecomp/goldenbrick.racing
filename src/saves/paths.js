// Where the game keeps what is the player's, and where the site does. The saves themselves, everything in "Saved Games", are the same
// for both versions; the settings beside them are each version's own.
export const SLOTS = 8;
export const VERSIONS = ['classic', 'plus'];
export const HOME = 'LEGO Media/LEGO Racers 2'; // in /libsdl: SDL's folder for the player's files
const GAME = `${HOME}/Games/LEGO Racers 2`;
const SAVES = `${GAME}/Saved Games/`;
const OWN = 'LR2.cfg'; // a version's own, though it lies there

export const slotName = (slot) => (slot === 1 ? 'GameSave' : `GameSave${slot}`);
export const slotKey = (slot) => 'saves/' + slotName(slot);
export const slotOf = (key) => {
    const n = /^saves\/GameSave([2-8]?)$/.exec(key);
    return n ? Number(n[1] || 1) : 0;
};
export const settingKeys = (version) => ({
    'settings.txt': `${version}/${HOME}/settings.txt`,
    'plus.cfg': `${version}/${GAME}/plus.cfg`,
    'Controls.txt': `${version}/${GAME}/Controls.txt`,
    'profile.cfg': `${version}/${GAME}/profile.cfg`, // Plus: name, driver and car online
});

// Classic knows one save, GameSave: it gets the slot that is chosen for it, and sees nothing of the others.
export function toKey(version, path, classicSlot) {
    const name = path.startsWith(SAVES) ? path.slice(SAVES.length) : '';
    if (!name || name === OWN) return `${version}/${path}`;
    if (version === 'plus') return 'saves/' + name;
    return name === 'GameSave' ? slotKey(classicSlot) : `classic/${path}`;
}

export function toPath(version, key, classicSlot) { // or ''
    if (key.startsWith(version + '/')) return key.slice(version.length + 1);
    if (!key.startsWith('saves/')) return '';
    if (version === 'plus') return SAVES + key.slice(6);
    return key === slotKey(classicSlot) ? SAVES + 'GameSave' : '';
}
