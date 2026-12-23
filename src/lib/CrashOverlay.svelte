<script>
    import { game } from '../stores.js';

    let copied = $state(false);
    async function copy() {
        await navigator.clipboard.writeText(`${__BUILD__}\n${navigator.userAgent}\n${$game.details}`);
        copied = true;
    }
</script>

{#if $game.state === 'crashed'}
    <div class="crash" role="alertdialog" aria-labelledby="crash-title">
        <div>
            <h1 id="crash-title">The game stopped</h1>
            <p>{$game.why}</p>
            <p>What the game had saved is kept.</p>
            <pre>{$game.details}</pre>
            <button type="button" class="again" onclick={() => location.reload()}>Back to the start</button>
            <button type="button" onclick={copy}>{copied ? 'Copied' : 'Copy the details'}</button>
        </div>
    </div>
{/if}

<style>
    .crash { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; padding: 20px; background: rgba(0, 0, 0, 0.85); }
    .crash > div { width: min(680px, 100%); padding: 20px 24px; background: var(--panel); border: 2px solid #d9352b; border-radius: 12px; }
    pre { max-height: 38vh; overflow: auto; padding: 10px; font-size: 0.75rem; background: #0c0d10; white-space: pre-wrap; overflow-wrap: anywhere; }
    p { overflow-wrap: anywhere; }
    button { padding: 10px 16px; font: 600 1rem var(--font); color: var(--text); background: #2a2d33; border: 0; border-radius: 8px; cursor: pointer; }
    .again { background: var(--gold); color: #1a1a1a; }
</style>
