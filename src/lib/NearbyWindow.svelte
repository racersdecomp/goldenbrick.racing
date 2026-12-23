<!-- Over the game: why two players on one network do not connect, and the permission that helps (core/nearby.js). Mouse, keys and pad; the game
     hears none of them meanwhile. -->
<script>
    import { nearby } from '../stores.js';
    import { allow, askNoMore, firefox, safari } from '../core/nearby.js';

    const TITLES = { offer: 'No connection to the other player', asking: 'No connection to the other player', blocked: 'The browser blocks it',
        once: 'The address is still hidden', none: 'No microphone found' };
    const read = navigator.getGamepads?.bind(navigator);
    let freeing = 0;
    let yes = $state(), no = $state();
    const device = $derived($nearby?.device);
    const open = $derived(!!$nearby);
    const unblock = $derived(safari ? `Safari > Settings for this website > ${device}: Allow.`
        : firefox ? `Click the crossed-out ${device} beside the address and remove the block.`
        : `Click the icon at the left end of the address and switch the ${device} on.`);

    const buttons = () => [yes, no].filter((b) => b && !b.disabled);
    function move() {
        const all = buttons();
        all[(all.indexOf(document.activeElement) + 1) % all.length]?.focus();
    }
    const press = () => buttons().includes(document.activeElement) && document.activeElement.click();

    // The address bar is needed
    $effect(() => {
        if (['blocked', 'none'].includes($nearby?.step)) document.exitFullscreen?.().catch(() => {});
    });
    $effect(() => {
        if ($nearby) buttons()[0]?.focus();
    });

    $effect(() => {
        if (!open) return;
        const from = performance.now();
        const early = () => performance.now() - from < 500; // a key that was meant for the game
        const pads = () => [...(read?.() ?? [])].filter(Boolean);
        const held = () => pads().flatMap((p) => p.buttons.map((b, i) => b.pressed && i).filter((i) => i !== false));
        clearInterval(freeing);
        if (read) navigator.getGamepads = () => [];
        document.exitPointerLock?.();

        const key = (event) => {
            if (event.ctrlKey || event.metaKey || event.altKey || /^F\d+$/.test(event.key)) return event.stopImmediatePropagation(); // the browser's
            event.stopImmediatePropagation();
            event.preventDefault();
            if (event.repeat || early()) return;
            if (event.key === 'Escape') askNoMore();
            else if (event.key === 'Enter' || event.key === ' ') press();
            else if (event.key === 'Tab' || event.key.startsWith('Arrow')) move();
        };
        addEventListener('keydown', key, true);

        let before = new Set(held()), leaning = true;
        const look = setInterval(() => {
            const now = new Set(held()), fresh = (i) => now.has(i) && !before.has(i) && !early();
            const leans = pads().some((p) => p.axes.slice(0, 2).some((a) => Math.abs(a) > 0.6));
            if (fresh(1)) askNoMore();
            else if (fresh(0)) press();
            else if ([12, 13, 14, 15].some(fresh) || (leans && !leaning)) move();
            before = now;
            leaning = leans;
        }, 30);

        return () => {
            removeEventListener('keydown', key, true);
            clearInterval(look);
            if (!read) return;
            freeing = setInterval(() => { // the button that closed the window is not the game's
                if (held().length) return;
                clearInterval(freeing);
                navigator.getGamepads = read;
            }, 30);
        };
    });
</script>

{#if $nearby}
    <div class="over">
        <div class="nearby" role="alertdialog" aria-modal="true" aria-labelledby="nearby-title" aria-describedby="nearby-text">
            <h1 id="nearby-title">{TITLES[$nearby.step]}</h1>
            <p id="nearby-text">
                {#if $nearby.step === 'offer' || $nearby.step === 'asking'}
                    You both seem to be on the same network, and your browser hides the address that the two games need to connect directly.
                    Allowing the {device} lifts that. The game does not record or send any {device === 'camera' ? 'picture or sound' : 'sound'}.
                    {#if firefox}Tick "Remember" in Firefox's question, or the address stays hidden.{/if}
                {:else if $nearby.step === 'blocked'}
                    {unblock} Then try again.
                {:else if $nearby.step === 'once'}
                    Firefox still hides the address, because "Remember" was not ticked. Load this page again, go back to the room, and tick it this time.
                {:else}
                    Without a microphone or a camera the browser does not ask. Connect one, or allow the microphone on the other player's computer.
                {/if}
            </p>
            {#if $nearby.step !== 'once'}
                <button type="button" class="yes" bind:this={yes} disabled={$nearby.step === 'asking'} onclick={allow}>
                {$nearby.step === 'offer' || $nearby.step === 'asking' ? `Allow the ${device}` : 'Try again'}</button>
            {/if}
            <button type="button" bind:this={no} onclick={askNoMore}>{$nearby.step === 'once' ? 'Close' : 'Not now'}</button>
        </div>
    </div>
{/if}

<style>
    .over { position: fixed; inset: 0; z-index: 70; display: grid; place-items: center; padding: 20px; background: rgba(0, 0, 0, 0.6); }
    .nearby { width: min(520px, 100%); padding: 20px 24px 24px; background: var(--panel); border: 2px solid var(--gold); border-radius: 12px; }
    h1 { font-size: 1.3rem; }
    p { margin: 12px 0 20px; line-height: 1.5; color: var(--text-2); }
    button { margin-right: 8px; padding: 10px 16px; font: 600 1rem var(--font); color: var(--text); background: #2a2d33; border: 0; border-radius: 8px; cursor: pointer; }
    .yes { background: var(--gold); color: #1a1a1a; }
    button:disabled { opacity: 0.5; cursor: default; }
    button:focus { outline: 3px solid #fff; outline-offset: 2px; }
</style>
