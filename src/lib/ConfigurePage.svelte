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
    <label class="row"><span>Skip movies</span>
        <input type="checkbox" checked={$config.skipMovies} onchange={(e) => change({ skipMovies: e.target.checked })}>
    </label>
    <label class="row"><span>Full screen (F11)</span>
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
        <p>Downloaded</p>
        <button type="button" onclick={remove}>Remove the download</button>
    {:else}
        {#if $offline.error}<p class="error" role="alert">It did not work: {$offline.error}</p>{/if}
        <button type="button" onclick={installOffline}>Download everything (340 MB)</button>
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
    button { margin: 14px 0; background: var(--gold); color: #1a1a1a; font-weight: 700; border: 0; }
    input { width: 22px; height: 22px; accent-color: var(--gold); cursor: pointer; }
    progress { width: 100%; margin-bottom: 16px; accent-color: var(--gold); }
    .error { color: #ffb3a8; }
</style>
