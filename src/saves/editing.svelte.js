// The save that is open in the editor; it stays open when the page is left, until it is saved or closed.
import { read } from './format.js';

export const editor = $state({ open: null }); // { slot (0: from a file), name, bytes (as opened), save (as changed) }

export function edit(slot, name, bytes) {
    editor.open = { slot, name, bytes, save: read(bytes), changed: false };
}
