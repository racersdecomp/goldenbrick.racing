// Asks a running site for everything a player needs, and compares.
import { createHash } from 'node:crypto';

export async function check(address) {
    const url = (p) => new URL(p, address);
    let wrong = 0;
    const say = (ok, what) => {
        console.log(`${ok ? 'ok   ' : 'WRONG'} ${what}`);
        if (!ok) wrong++;
    };
    const isolated = (r) => r.headers.get('cross-origin-opener-policy') === 'same-origin' && r.headers.get('cross-origin-embedder-policy') === 'require-corp';

    const page = await fetch(url('/')), html = await page.text();
    say(page.ok && html.includes('id="app"'), `the page: ${page.status}`);
    say(isolated(page), 'isolation headers on the page');
    const worker = await (await fetch(url('/sw.js'))).text();
    const programs = [...new Set(worker.match(/\/play\/[\w.-]+\.(js|wasm|txt)/g) ?? [])];
    say(programs.length === 10, `the service worker names ${programs.length} program files of 10`);
    for (const p of programs.filter((f) => f.endsWith('.wasm'))) {
        const r = await fetch(url(p), { method: 'HEAD' });
        say(r.ok && r.headers.get('content-type') === 'application/wasm' && isolated(r), `${p}: ${r.status} ${r.headers.get('content-type')}`);
    }

    const answer = await fetch(url('/data/game.json'));
    say(answer.ok && isolated(answer), `the list of game files: ${answer.status}`);
    if (answer.ok) {
        const list = await answer.json(), parts = [...list.parts, ...list.movies];
        const heads = await Promise.all(parts.map((p) => fetch(url(`/data/${p.name}.br`), { method: 'HEAD' })));
        say(heads.every((r) => r.ok), `${heads.filter((r) => r.ok).length} of ${parts.length} game file parts are there`);
        const small = parts.reduce((a, b) => (a.packed < b.packed ? a : b));
        const r = await fetch(url(`/data/${small.name}.br`)); // fetch unpacks it, as a browser does
        const bytes = new Uint8Array(await r.arrayBuffer());
        say(bytes.length === small.size && createHash('sha256').update(bytes).digest('hex') === small.name, `a part unpacks to what it should be (${bytes.length} bytes)`);
        say(/immutable/.test(r.headers.get('cache-control') ?? ''), 'parts may be kept by the browser');
    }
    const others = await Promise.all(['nothing', 'game.kept.json'].map((key) => fetch(url('/data/' + key))));
    say(others.every((r) => r.status === 404), 'nothing else can be asked for');

    const { rooms } = await (await fetch(url('/config.json'))).json();
    say(/^wss?:\/\//.test(rooms), `the room service's address: ${rooms || 'none'}`);
    if (rooms) {
        const first = await new Promise((done) => {
            const s = new WebSocket(rooms.replace(/\/$/, '') + '/v1/new');
            const late = setTimeout(() => done('no answer'), 10000);
            s.onerror = () => done('no connection');
            s.onmessage = (e) => {
                clearTimeout(late);
                done(e.data);
                s.send('bye');
                s.close(1000);
            };
        });
        say(first.startsWith('welcome '), `the room service opens a room (${first.split(' ')[0]})`);
    }
    console.log(wrong ? `\n${wrong} wrong` : '\nall as it should be');
    process.exitCode = wrong ? 1 : 0;
}
