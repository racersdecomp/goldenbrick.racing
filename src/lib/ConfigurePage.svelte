<script>
    import { onMount } from 'svelte';
    import { config, offline, toast } from '../stores.js';
    import { saveConfig } from '../core/config.js';
    import { checkOffline, installOffline, offlinePossible, removeOffline } from '../core/offline.js';
    import BackButton from './BackButton.svelte';

    onMount(checkOffline);

    let gone;
    function change(changes) {
        saveConfig(changes);
        $toast = 'Settings saved';
        clearTimeout(gone);
        gone = setTimeout(() => ($toast = ''), 2000);
    }

    function remove() {
        if (confirm('Remove the downloaded game from this browser? Saved games stay.')) removeOffline();
    }

    const heights = [[0, 'Your screen'], [480, '480 (the original)'], [720, '720'], [1080, '1080'], [1440, '1440'], [2160, '2160']];
</script>

<BackButton />
<h1>Configuration</h1>

<section>
    <label>Picture height
        <select value={$config.height} onchange={(e) => change({ height: Number(e.target.value) })}>
            {#each heights as [value, text]}<option {value}>{text}</option>{/each}
        </select>
        <small>Lower is faster on a weak graphics card.</small>
    </label>
    <label>Classic's shape
        <select value={$config.fill} onchange={(e) => change({ fill: e.target.value })}>
            <option value="fit">4:3, with bars at the sides</option>
            <option value="stretch">Stretched over the window</option>
        </select>
    </label>
    <label>Plus's shape
        <select value={$config.aspect} onchange={(e) => change({ aspect: e.target.value })}>
            <option value="auto">Your window's</option>
            {#each ['16:9', '16:10', '21:9', '4:3'] as shape}<option value={shape}>{shape}</option>{/each}
        </select>
    </label>
    <label class="row"><span>Skip movies<small>The logos at the start and the films between the worlds.</small></span>
        <input type="checkbox" checked={$config.skipMovies} onchange={(e) => change({ skipMovies: e.target.checked })}>
    </label>
    <label class="row"><span>Full screen<small>When a game starts. F11 does the same at any time, and leaves it. Esc also pauses the game: in Chrome and Edge hold it to leave full screen; in Firefox a short press leaves, so use F11 there.</small></span>
        <input type="checkbox" checked={$config.fullscreen} onchange={(e) => change({ fullscreen: e.target.checked })}>
    </label>
</section>

<section>
    <h2>Play offline</h2>
    {#if !offlinePossible}
        <p>This browser cannot keep the site.</p>
    {:else if $offline.busy}
        <p>Downloading: {Math.floor($offline.progress * 100)} %</p>
        <progress value={$offline.progress}></progress>
    {:else if $offline.ready}
        <p>Everything is in this browser, for both versions. The game starts without a connection.</p>
        <button type="button" onclick={remove}>Remove the download</button>
    {:else}
        <p>Playing downloads the game once, about 190 MB, and each movie when it is first shown. This gets everything now, about 340 MB,
            so that both versions also start without a connection.</p>
        {#if $offline.error}<p class="error" role="alert">It did not work: {$offline.error}</p>{/if}
        <button type="button" onclick={installOffline}>Download everything</button>
    {/if}
</section>

<style>
    section {
        width: min(640px, 100%);
        padding: 6px 20px;
        background: var(--panel);
        border: 1px solid var(--line);
        border-radius: 12px;
    }
    h2 { margin: 12px 0 0; font-size: 1.1rem; }
    p { color: var(--text-2); line-height: 1.5; }
    label { display: grid; gap: 8px; padding: 15px 0; font-weight: 600; border-bottom: 1px solid var(--line); }
    label:last-child { border: 0; }
    small { display: block; margin-top: 3px; font-weight: 400; color: var(--text-3); line-height: 1.4; }
    .row { grid-template-columns: 1fr auto; align-items: center; gap: 16px; }
    select, button {
        padding: 10px 12px;
        font: inherit;
        color: var(--text);
        background: #101216;
        border: 1px solid #3a3e45;
        border-radius: 8px;
        cursor: pointer;
    }
    button { margin-bottom: 14px; background: var(--gold); color: #1a1a1a; font-weight: 700; border: 0; }
    input { width: 22px; height: 22px; accent-color: var(--gold); cursor: pointer; }
    progress { width: 100%; margin-bottom: 16px; accent-color: var(--gold); }
    .error { color: #ffb3a8; }
</style>
