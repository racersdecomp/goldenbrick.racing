<script>
    import { onMount } from 'svelte';
    import { game, invite } from '../stores.js';
    import { readDisc } from '../core/disc.js';
    import { keepDisc } from '../core/files.js';
    import { firstDownload, launch, whyNot } from '../core/launch.js';
    import { navigateTo } from '../core/navigation.js';
    import { overview } from '../saves/overview.js';
    import Button from './Button.svelte';

    let problem = $state('');
    let classic = $state(null); // the save that Classic plays
    let download = $state(0); // bytes
    let picker;
    let reading = $state(null); // progress of the player's disc image, 0..1
    let disc = $state(''); // what became of it
    let discError = $state('');

    async function useDisc(event) {
        const [file] = event.target.files;
        event.target.value = ''; // the same file may be picked again
        if (!file) return;
        [reading, disc, discError] = [0, '', ''];
        try {
            navigator.storage?.persist?.();
            const same = await keepDisc(await readDisc(file), (progress) => (reading = progress));
            disc = same ? 'Your disc’s files are in. There is nothing to download.'
                : 'Your disc’s files are in. They differ from this site’s, so racing others online may not work.';
            download = await firstDownload().catch(() => 0);
        } catch (error) {
            discError = String(error.message || error);
        }
        reading = null;
    }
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
    <Button label="Run Classic" disabled={!!problem || reading !== null} onclick={() => launch('classic')} />
    <Button label="Run Plus" color="red" disabled={!!problem || reading !== null} onclick={() => launch('plus')} />
</div>
{#if reading !== null}
    <p class="classic" role="status">Reading your disc: {Math.floor(reading * 100)} %</p>
    <progress value={reading}></progress>
{:else if disc}
    <p class="classic" role="status">{disc}</p>
{:else if download && !problem}
    <p class="classic">The first start downloads {Math.round(download / 1e6)} MB.
        <button type="button" class="link" onclick={() => picker.click()}>Have the disc image? Use it instead</button></p>
{/if}
{#if discError}<p class="problem" role="alert">{discError}</p>{/if}
<input type="file" id="disc" accept=".iso,.bin,.img,.mdf,.nrg" bind:this={picker} onchange={useDisc} hidden>
<div class="pages">
    <Button label="Configuration" color="blue" onclick={() => navigateTo('configure')} />
    <Button label="Read Me" color="green" onclick={() => navigateTo('read-me')} />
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
    .pages { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
    .invite { display: grid; gap: 14px; width: min(600px, 100%); box-sizing: border-box; padding: 18px 22px 22px; text-align: center; background: var(--panel); border: 2px solid var(--gold); border-radius: 12px; }
    .invite p { margin: 0; font-size: 1.1rem; }
    .invite b { letter-spacing: 0.12em; }
    .classic { margin: 0; color: var(--text-2); font-size: 0.9rem; text-align: center; }
    .link { padding: 0; border: 0; background: none; color: var(--gold); font: inherit; text-decoration: underline; cursor: pointer; }
    progress { width: min(600px, 100%); }
    .problem { max-width: 600px; margin: 0; padding: 12px 16px; border: 1px solid #ff8a7a; border-radius: 8px; color: #ffb3a8; }
</style>
