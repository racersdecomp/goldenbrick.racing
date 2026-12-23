<script>
    import { game, toast, updateReady } from '../stores.js';
    import { takeUpdate } from '../core/offline.js';
</script>

{#if $game.state === 'idle' && $updateReady}
    <div class="notice" role="status">
        <p>There is a new version.</p>
        <button type="button" onclick={takeUpdate}>Load it</button>
        <button type="button" class="later" onclick={() => ($updateReady = false)}>Later</button>
    </div>
{/if}
<div class={['toast', { shown: $toast }]} role="status">{$toast}</div>

<style>
    .notice { position: fixed; right: 20px; bottom: 20px; z-index: 20; padding: 14px 18px; background: var(--panel); border: 2px solid var(--gold); border-radius: 12px; }
    .notice p { margin: 0 0 10px; }
    button { padding: 8px 16px; font: 700 0.95rem var(--font); background: var(--gold); color: #1a1a1a; border: 0; border-radius: 6px; cursor: pointer; }
    .later { background: #2a2d33; color: var(--text); }
    .toast { position: fixed; left: 50%; bottom: 20px; z-index: 20; transform: translateX(-50%); padding: 10px 22px; background: var(--panel); border: 1px solid var(--gold); border-radius: 8px; opacity: 0; transition: opacity 0.2s; pointer-events: none; }
    .shown { opacity: 1; }
</style>
