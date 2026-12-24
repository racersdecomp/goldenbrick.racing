<!-- The canvas (always there: the program looks for #canvas), the loading screen and the wait for a movie. -->
<script>
    import { game, movie } from '../stores.js';
    import { touch } from '../core/touch.js';
    import TouchControls from './TouchControls.svelte';

    function skip(event) {
        if ($movie && event.key === 'Escape') $movie.skip();
    }
</script>

<svelte:window onkeydown={skip} />

<div class={['game', $game.state, { fingers: $touch.shown }]}>
    <!-- its classes are core/launch.js's -->
    <canvas id="canvas" tabindex="-1" oncontextmenu={(e) => e.preventDefault()}></canvas>
    {#if $game.state === 'loading'}
        <div class="wait" role="status">
            <img src="/brick.svg" alt="" width="90" height="90">
            <p>{$game.text}</p>
            <progress value={$game.progress ?? 0} class={{ hidden: $game.progress === null }}></progress>
            <button type="button" onclick={() => location.reload()}>Cancel</button>
        </div>
    {:else if $game.state === 'running' && $movie}
        <div class="wait" role="status">
            <p>Fetching a movie</p>
            <progress value={$movie.progress}></progress>
            <button type="button" onclick={() => $movie.skip()}>{$touch.shown ? 'Skip it' : 'Skip it (Esc)'}</button>
        </div>
    {/if}
</div>
{#if $game.state === 'running'}<TouchControls />{/if}

<style>
    .game { position: fixed; inset: 0; display: grid; place-items: center; background: #000; z-index: 50; }
    .idle { display: none; }
    canvas { grid-area: 1 / 1; outline: 0; touch-action: none; user-select: none; -webkit-user-select: none; }
    .hidden, .loading canvas { visibility: hidden; }
    canvas:global(.window) { width: 100vw; height: 100dvh; }
    /* a phone held upright: the picture above, the controls below (TouchControls.svelte) */
    @media (orientation: portrait) {
        .fingers { place-items: start center; padding-top: env(safe-area-inset-top); }
        .fingers canvas:global(.window) { height: 75vw; }
        .fingers .wait { place-self: center; }
    }
    /* over what SDL writes into the element's own style */
    canvas:global(.placed) { width: var(--width) !important; height: var(--height) !important; }
    .wait { grid-area: 1 / 1; display: grid; justify-items: center; gap: 14px; z-index: 1; padding: 20px; text-align: center; }
    .wait p { margin: 0; font-variant-numeric: tabular-nums; }
    progress { width: min(420px, 80vw); accent-color: var(--gold); }
    button { padding: 8px 16px; font: inherit; color: var(--text-2); background: none; border: 1px solid #565b63; border-radius: 8px; cursor: pointer; }
</style>
