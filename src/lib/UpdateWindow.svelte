<!-- Over the game: the other player's build is another one, and this page has a newer version (core/launch.js otherBuild). -->
<script>
    import { outdated } from '../stores.js';
    import { holdGame } from '../core/window.js';

    let yes = $state(), no = $state(), loading = $state(false);
    const open = $derived(!!$outdated);
    const buttons = () => [yes, no].filter((b) => b && !b.disabled);

    function load() {
        loading = true;
        $outdated.load();
    }

    $effect(() => {
        if (!open) return;
        yes.focus();
        return holdGame(buttons, () => !loading && $outdated.later());
    });
</script>

{#if $outdated}
    <div class="over">
        <div class="update" role="alertdialog" aria-modal="true" aria-labelledby="update-title" aria-describedby="update-text">
            <h1 id="update-title">There is a new version</h1>
            <p id="update-text">{$outdated.leads ? 'A player with another version tried to join. Loading the new one closes this room.'
                : 'This room is played with another version than yours.'}</p>
            <button type="button" class="yes" bind:this={yes} disabled={loading} onclick={load}>{$outdated.leads ? 'Load it' : 'Load it and join'}</button>
            <button type="button" bind:this={no} disabled={loading} onclick={() => $outdated.later()}>Later</button>
        </div>
    </div>
{/if}

<style>
    .over { position: fixed; inset: 0; z-index: 70; display: grid; place-items: center; padding: 20px; background: rgba(0, 0, 0, 0.6); }
    .update { width: min(520px, 100%); padding: 20px 24px 24px; background: var(--panel); border: 2px solid var(--gold); border-radius: 12px; }
    h1 { font-size: 1.3rem; }
    p { margin: 12px 0 20px; line-height: 1.5; color: var(--text-2); }
    button { margin-right: 8px; padding: 10px 16px; font: 600 1rem var(--font); color: var(--text); background: #2a2d33; border: 0; border-radius: 8px; cursor: pointer; }
    .yes { background: var(--gold); color: #1a1a1a; }
    button:disabled { opacity: 0.5; cursor: default; }
    button:focus { outline: 3px solid #fff; outline-offset: 2px; }
</style>
