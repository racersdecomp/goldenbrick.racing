<script>
    import BackButton from './BackButton.svelte';
</script>

<BackButton />
<h1>Read Me</h1>
<article>
    <p>LEGO Racers 2 (Attention To Detail, 2001), from a
        <a href="https://github.com/racersdecomp/racers2" target="_blank" rel="noopener noreferrer">decompilation</a>. Unofficial.</p>
    <dl>
        <dt>Classic</dt><dd>The game as it was sold</dd>
        <dt>Plus</dt><dd>Wide screen, online races, more vehicles, a tour</dd>
        <dt>Needs</dt><dd>Chrome or Edge on a computer; a keyboard or a gamepad</dd>
        <dt>Saved games</dt><dd>Kept in this browser. Clearing its data for this site deletes them.</dd>
        <dt>Online</dt><dd>The players in a room can learn each other's network addresses. Two on one network may be asked to allow the microphone, which lets
            their browsers connect; no sound is recorded or sent.</dd>
        <dt>Without a browser</dt><dd>Plus as a program for the Steam Deck, Linux and Windows: <a href="#download">Download</a></dd>
    </dl>
</article>

<style>
    article { max-width: 700px; line-height: 1.6; color: var(--text-2); }
    p { margin: 8px 0; }
    dl { display: grid; grid-template-columns: auto 1fr; gap: 10px 20px; margin: 20px 0 0; }
    dt { font-weight: 700; color: var(--text); }
    dd { margin: 0; }
</style>
