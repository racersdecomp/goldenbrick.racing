// Invite links: https://goldenbrick.racing/?room=CODE goes into that room of Plus. The code stays in the address, so that loading the page again
// (an update, say) does not lose it, until the game has it.
import { invite } from '../stores.js';

const CODE = /^[A-HJKMNP-Z2-9]{6}$/; // as racers2-plus's rooms/worker.js draws them

const good = (code) => (typeof code === 'string' && CODE.test(code) ? code : '');

// The code in the address; anything that is not exactly one is as if it were not there
export function readInvite() {
    const codes = new URLSearchParams(location.search).getAll('room');
    invite.set(codes.length === 1 ? good(codes[0]) : '');
}

const address = (code) => {
    const query = new URLSearchParams(location.search);
    query.delete('room');
    if (code) query.set('room', code);
    history.replaceState(history.state, '', location.pathname + (query.size ? '?' + query : '') + location.hash);
};

// The game has it: the page loaded again is the start page
export function dropInvite() {
    address('');
    invite.set('');
}

// For the page that comes after this one
export const keepInvite = (code) => address(good(code));

export const inviteAddress = () => location.origin + '/?room=';
