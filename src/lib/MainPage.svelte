<script>
    import { onMount } from 'svelte';
    import { game, invite } from '../stores.js';
    import { firstDownload, launch, whyNot } from '../core/launch.js';
    import { navigateTo } from '../core/navigation.js';
    import { overview } from '../saves/overview.js';
    import Button from './Button.svelte';

    let problem = $state('');
    let classic = $state(null); // the save that Classic plays
    let download = $state(0); // bytes
    onMount(async () => { problem = await whyNot(); });
    onMount(async () => { download = await firstDownload().catch(() => 0); });
    onMount(async () => {
        const { slots, classicSlot } = await overview();
        if (slots.some((s) => s.bytes)) classic = slots[classicSlot - 1];
    });
</script>

<header>
    <img src="/brick.svg" alt="" width="150" height="150" class={{ small: $invite }}>
    <h1>Golden Brick Racing</h1>
    <p>LEGO® Racers 2, in your browser</p>
</header>

{#if problem || $game.note}<p class="problem" role="alert">{problem || $game.note}</p>{/if}

{#if $invite}
    <div class="invite">
        <p>You are invited to room <b>{$invite}</b></p>
        <Button label="Join the room" color="red" disabled={!!problem} onclick={() => launch('plus', $invite)} />
    </div>
{/if}
<div class="versions">
    <Button label="Run Classic" disabled={!!problem} onclick={() => launch('classic')} />
    <Button label="Run Plus" color="red" disabled={!!problem} onclick={() => launch('plus')} />
</div>
{#if download && !problem}<p class="classic">The first start downloads {Math.round(download / 1e6)} MB</p>{/if}
<div class="pages">
    <Button label="Configuration" color="blue" onclick={() => navigateTo('configure')} />
    <Button label="Read Me" color="green" onclick={() => navigateTo('read-me')} />
    <Button label="Download" color="red" onclick={() => navigateTo('download')} />
    <Button label="Saves" onclick={() => navigateTo('saves')} />
</div>
{#if classic}<p class="classic">Classic plays save {classic.slot}: {classic.text}</p>{/if}

<style>
    header { text-align: center; }
    header img { width: min(150px, 34vw); height: auto; filter: drop-shadow(0 14px 30px rgba(255, 190, 20, 0.25)); }
    header img.small { width: 80px; }
    h1 {
        margin: 0;
        font-size: clamp(2rem, 7vw, 3.6rem);
        font-weight: 900;
        letter-spacing: -0.02em;
        background: linear-gradient(180deg, #ffe88f, #f2ae0c);
        background-clip: text;
        color: transparent;
    }
    header p { margin: 6px 0 0; color: var(--text-2); font-size: 1.1rem; }
    .versions, .pages { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; width: min(600px, 100%); }
    .invite { display: grid; gap: 14px; width: min(600px, 100%); box-sizing: border-box; padding: 18px 22px 22px; text-align: center; background: var(--panel); border: 2px solid var(--gold); border-radius: 12px; }
    .invite p { margin: 0; font-size: 1.1rem; }
    .invite b { letter-spacing: 0.12em; }
    .classic { margin: 0; color: var(--text-2); font-size: 0.9rem; }
    .problem { max-width: 600px; margin: 0; padding: 12px 16px; border: 1px solid #ff8a7a; border-radius: 8px; color: #ffb3a8; }
</style>
