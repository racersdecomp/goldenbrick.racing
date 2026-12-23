<script>
    import BackButton from './BackButton.svelte';
</script>

<BackButton />
<h1>Read Me</h1>
<article>
    <p>This is <strong>LEGO Racers 2</strong> (Attention To Detail, 2001) running in your browser: no installation, no plug-in. It comes from a
        <a href="https://github.com/racersdecomp/racers2" target="_blank" rel="noopener noreferrer">decompilation</a>, source code
        written again until it matched the original program, which was then moved to today's systems.</p>

    <h2>Two versions</h2>
    <p><strong>Classic</strong> is the game as it was sold. <strong>Plus</strong> adds to it: any screen shape, races over the internet by room
        code, a tour, more vehicles, more save slots. They share the game's files and the saved games; the settings inside the game are
        separate.</p>

    <h2>What you need</h2>
    <p>A browser with WebGPU: Chrome or Edge on a computer. Others may work and have not been tried. A keyboard, or a gamepad, which the
        browser notices once you press a button on it. There are no touch controls.</p>

    <h2>Downloads and saved games</h2>
    <p>The first start downloads the game, about 190 MB, and keeps it in this browser. Movies are fetched when they are first shown.
        <a href="#configure">Configuration</a> can fetch everything for playing offline. Saved games stay in this browser too: clearing its
        data for this site deletes them, and a private window forgets them.</p>

    <h2>Racing online</h2>
    <p>In Plus, MULTIPLAYER &gt; ONLINE opens a room or joins one by its code. The race goes directly from player to player, so the players in a
        room can learn each other's network addresses. Share codes with people you know.</p>

    <h2>Bugs</h2>
    <p>This is an unofficial project in active work. If the game crashes, a page with details appears that you can copy into a report.</p>
</article>

<style>
    article { max-width: 700px; line-height: 1.6; color: var(--text-2); }
    h2 { margin: 26px 0 0; font-size: 1.15rem; color: var(--text); }
    p { margin: 8px 0; }
    strong { color: var(--text); }
</style>
