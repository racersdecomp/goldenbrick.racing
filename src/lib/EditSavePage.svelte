<script>
    import { onMount } from 'svelte';
    import '../saves.css';
    import { navigateTo } from '../core/navigation.js';
    import { editor } from '../saves/editing.svelte.js';
    import { BRICKS, ACCESS, bricks, count, follow, NAME_LENGTH, read, write } from '../saves/format.js';
    import { describe, download, overview } from '../saves/overview.js';
    import { slotKey } from '../saves/paths.js';
    import { change, running, undo } from '../saves/store.js';
    import { words } from '../saves/words.js';
    import BackButton from './BackButton.svelte';

    const PART = 48; // the parts a player chooses from are the last eight of 56, after those of the people in the game
    const PARTS = [['head', 'Head'], ['face', 'Face'], ['torso', 'Torso'], ['legs', 'Legs']];
    const BOSS = [-1, 0, 2, 1]; // of a world -> its car upgrade
    const UPGRADES = ['Wheels', 'Shield', 'Engine'];

    const open = editor.open;
    const save = open?.save, story = save?.adventure;
    const was = $derived(open && read(open.bytes));
    let w = $state(null);
    let slots = $state.raw([]);
    let to = $state(open?.slot || 0);
    let busy = $state('');
    let error = $state('');
    let asked = $state('');
    let done = $state(null);

    async function look() {
        busy = await running();
        slots = (await overview()).slots;
    }
    onMount(() => {
        if (!open) return navigateTo('saves');
        words(save.language).then((all) => (w = all));
        look().then(() => { to ||= slots.find((s) => !s.bytes)?.slot || 1; }, (e) => (error = e.message));
        const timer = setInterval(async () => { busy = await running(); }, 2000);
        const warn = (e) => open.changed && e.preventDefault();
        addEventListener('beforeunload', warn);
        return () => {
            clearInterval(timer);
            removeEventListener('beforeunload', warn);
        };
    });

    function changed() {
        open.changed = true;
        done = null;
        asked = '';
    }
    function won() { // the game opens what follows from it
        follow(save);
        changed();
    }
    function setWorld(at, world, on) {
        at.tracks[world].forEach((_, t) => { at.tracks[world][t] = on && (world === 0 || t < 4 || at.tracks[world][t]); });
        changed();
    }
    const everything = (at, on) => {
        for (let i = 0; i < 5; i++) {
            at.worlds[i] = on || i === 0;
            at.tracks[i].forEach((_, t) => { at.tracks[i][t] = on || i + t === 0; });
            at.bonus[i].fill(on);
        }
        changed();
    };
    function allBricks(on) {
        for (const list of [...story.race, ...story.hidden]) list.fill(on);
        won();
    }

    const clean = (text) => [...text.toUpperCase()].filter((c) => c === ' ' || (c >= '0' && c <= '9') || w.letters.includes(c)).join('').slice(0, NAME_LENGTH);
    function rename(event, set, old) {
        const text = clean(event.target.value).trimEnd();
        event.target.value = text || old;
        if (text) set(text);
        changed();
    }
    function dress(driver, player, part, value) {
        driver[part] = value;
        if (player && part === 'face') player.male = value - PART < 5;
        changed();
    }
    function readyMade(driver, player, value) {
        for (const [part] of PARTS) dress(driver, player, part, value);
    }

    const clock = (t) => (t < 0 ? '' : `${Math.floor(Math.round(t * 100) / 6000)}:${((Math.round(t * 100) % 6000) / 100).toFixed(2).padStart(5, '0')}`);
    function time(event, best) {
        const m = /^\s*(?:(\d{1,2}):)?(\d{1,2})(?:[.,](\d{1,2}))?\s*$/.exec(event.target.value);
        const t = m && Number(m[1] || 0) * 60 + Number(m[2]) + Number((m[3] || '0').padEnd(2, '0')) / 100;
        if (!event.target.value.trim()) best.time = -1;
        else if (t >= 1) {
            if (best.time < 0) best.name = save.names[0];
            best.time = t;
        }
        event.target.value = clock(best.time);
        changed();
    }

    const needs = (i) => {
        const [race, all, upgrades] = ACCESS[i];
        return i ? `Needs ${all} golden bricks, ${race} races won${upgrades ? `, ${upgrades} bosses beaten` : ''}` : '';
    };

    function result() {
        try {
            error = '';
            return write(open.bytes, $state.snapshot(save));
        } catch (e) {
            error = e.message;
            return null;
        }
    }
    async function keep(sure) {
        const bytes = result();
        if (!bytes) return;
        try {
            const seen = slots[to - 1];
            await look();
            const there = slots[to - 1], own = to === open.slot && there.bytes && there.bytes.every((b, i) => b === open.bytes[i]);
            const agreed = sure && seen.time === there.time;
            if (there.bytes && !own && !agreed) {
                asked = `Replace save ${to}? ${await describe(there.bytes)}`;
                return;
            }
            const copy = await change('Before editing', new Map([[slotKey(to), bytes]]), new Map([[slotKey(to), there.bytes]]));
            Object.assign(open, { slot: to, name: `Save ${to}`, bytes, changed: false });
            asked = '';
            done = { text: 'Saved', copy };
        } catch (e) {
            error = e.message;
        }
        await look();
    }
    async function takeBack() {
        try {
            await undo(done.copy);
            editor.open = null;
            navigateTo('saves');
        } catch (e) {
            error = e.message;
        }
    }
</script>

{#snippet driver(d, player)}
    <div class="line parts">
        <label>Driver
            <select value={PARTS.every(([p]) => d[p] === d.head) ? d.head : ''} onchange={(e) => readyMade(d, player, Number(e.target.value))}>
                {#if !(PARTS.every(([p]) => d[p] === d.head) && d.head >= PART)}<option value={PARTS.every(([p]) => d[p] === d.head) ? d.head : ''}>-</option>{/if}
                {#each { length: 8 } as _, i}<option value={PART + i}>{i + 1}</option>{/each}
            </select>
        </label>
        {#each PARTS as [part, label]}
            <label>{label}
                <select value={d[part]} disabled={d.head < 0 || d.face < 0} onchange={(e) => dress(d, player, part, Number(e.target.value))}>
                    {#if d[part] < PART || d[part] >= PART + 8}<option value={d[part]}>-</option>{/if}
                    {#each { length: 8 } as _, i}<option value={PART + i}>{i + 1}</option>{/each}
                </select>
            </label>
        {/each}
    </div>
{/snippet}

{#snippet named(label, value, set)}
    <label>{label} <input type="text" size="10" maxlength={NAME_LENGTH} {value} spellcheck="false" autocomplete="off" onchange={(e) => rename(e, set, value)}></label>
{/snippet}

{#snippet check(label, list, i, then = changed, disabled = false)}
    <label><input type="checkbox" bind:checked={list[i]} {disabled} onchange={then}>{label}</label>
{/snippet}

{#snippet slider(label, o, key, min, max, step)}
    <label class="slide"><span>{label}</span><input type="range" {min} {max} {step} value={o[key]} oninput={(e) => { o[key] = Number(e.target.value); changed(); }}>
        <output>{max === 1 && min === 0 ? Math.round(o[key] * 100) + ' %' : step < 1 ? o[key].toFixed(1) : o[key]}</output></label>
{/snippet}

<BackButton />
{#if open && w}
    <h1>{open.name}</h1>
    <div class="saves">
        {#if story}
            <section>
                {#each story.players as p, i}
                    <div class="line">{@render named(story.players.length > 1 ? `Name ${i + 1}` : 'Name', p.name, (text) => (p.name = text))}</div>
                    {@render driver(p.driver, p)}
                {/each}
                <div class="line">
                    <label>World
                        <select bind:value={story.world} onchange={changed}>
                            {#each w.worlds as name, i}{#if was.adventure.been[i] || i === was.adventure.world}<option value={i}>{name}</option>{/if}{/each}
                        </select>
                    </label>
                </div>
            </section>
            <section>
                <div class="line">
                    <h2 class="grow">Golden bricks: {bricks(story)} / {BRICKS}</h2>
                    <button type="button" onclick={() => allBricks(true)}>All</button>
                    <button type="button" onclick={() => allBricks(false)}>None</button>
                </div>
                <div class="worlds">
                    {#each w.worlds as name, i}
                        <fieldset>
                            <legend>{@render check(name, story.open.worlds, i, () => setWorld(story.open, i, story.open.worlds[i]), i === 0)}</legend>
                            {#if i}<span class="dim">{needs(i)}</span>{/if}
                            <table>
                                <thead><tr><th></th><th>Open</th><th>Won</th></tr></thead>
                                <tbody>
                                    {#each w.tracks[i] as track, t}
                                        <tr>
                                            <th>{track}</th>
                                            <td><input type="checkbox" aria-label="{track}: open" bind:checked={story.open.tracks[i][t]} disabled={i + t === 0 || !story.open.worlds[i]} onchange={changed}></td>
                                            <td>
                                                {#if t < 4}<input type="checkbox" aria-label="{track}: won" bind:checked={story.race[i][t]} onchange={won}>
                                                {:else if i === 4}<input type="checkbox" aria-label="{track}: won" bind:checked={story.champion} onchange={won}>
                                                {:else}<input type="checkbox" aria-label="{track}: won" bind:checked={story.upgrades[BOSS[i]].boss} onchange={won}>{/if}
                                            </td>
                                        </tr>
                                    {/each}
                                    {#each [w.easy, w.hard] as level, b}
                                        <tr>
                                            <th>Bonus: {level}</th>
                                            <td><input type="checkbox" aria-label="{name}, bonus {level}: open" bind:checked={story.open.bonus[i][b]} onchange={won}></td>
                                            <td><input type="checkbox" aria-label="{name}, bonus {level}: won" bind:checked={story.bonusWon[i][b]} onchange={changed}></td>
                                        </tr>
                                    {/each}
                                </tbody>
                            </table>
                            <div class="line hidden"><span>Hidden bricks</span>
                                {#each story.hidden[i] as _, h}<input type="checkbox" aria-label="{name}, hidden brick {h + 1}" bind:checked={story.hidden[i][h]} onchange={won}>{/each}
                            </div>
                        </fieldset>
                    {/each}
                </div>
            </section>
            <section>
                <h2>Car</h2>
                {#each UPGRADES as name, i}{@render slider(name, story.upgrades[i], 'bonus', 0, 10, 1)}{/each}
                <div class="line">
                    {@render check('Bugatti', story.cars, 0, won)}
                    {@render check(w.rocketRacer, story.cars, 1, won)}
                </div>
                {@render slider('Difficulty', story, 'difficulty', -1, 1, 0.1)}
            </section>
        {/if}

        <details open={!story}>
            <summary>Single races</summary>
            {#each save.names as _, i}
                <div class="line">{@render named(`Name ${i + 1}`, save.names[i], (text) => (save.names[i] = text))}</div>
                {@render driver(save.drivers[i])}
            {/each}
            <div class="line">
                <button type="button" onclick={() => everything(save.open, true)}>Open all</button>
                <button type="button" onclick={() => everything(save.open, false)}>Close all</button>
                {@render check('Bugatti', save.cars, 0)}
                {@render check(w.rocketRacer, save.cars, 1)}
            </div>
            <div class="worlds">
                {#each w.worlds as name, i}
                    <fieldset>
                        <legend>{@render check(name, save.open.worlds, i, () => setWorld(save.open, i, save.open.worlds[i]), i === 0)}</legend>
                        <table>
                            <thead><tr><th></th><th>Open</th><th>{w.laps}</th></tr></thead>
                            <tbody>
                                {#each w.tracks[i] as track, t}
                                    <tr>
                                        <th>{track}</th>
                                        <td><input type="checkbox" aria-label="{track}: open" bind:checked={save.open.tracks[i][t]} disabled={i + t === 0 || !save.open.worlds[i]} onchange={changed}></td>
                                        <td><select aria-label="{track}: {w.laps}" bind:value={save.laps[i][t]} onchange={changed}>
                                            {#if save.laps[i][t] < 1 || save.laps[i][t] > 5}<option value={save.laps[i][t]}>{save.laps[i][t]}</option>{/if}
                                            {#each [1, 2, 3, 4, 5] as n}<option value={n}>{n}</option>{/each}
                                        </select></td>
                                    </tr>
                                {/each}
                                {#each [w.easy, w.hard] as level, b}
                                    <tr><th>Bonus: {level}</th><td><input type="checkbox" aria-label="{name}, bonus {level}: open" bind:checked={save.open.bonus[i][b]} onchange={changed}></td><td></td></tr>
                                {/each}
                            </tbody>
                        </table>
                    </fieldset>
                {/each}
            </div>
        </details>

        <details>
            <summary>{w.bestTime}</summary>
            <div class="worlds">
                {#each w.worlds as name, i}
                    <fieldset>
                        <legend>{name}</legend>
                        {#each [...w.tracks[i].map((track, t) => [`${track}`, save.lapTimes[i][t]]), ...[w.easy, w.hard].map((level, b) => [`Bonus: ${level}`, save.bonusTimes[i][b]])] as [label, best]}
                            <div class="best">
                                <span>{label}</span>
                                <input type="text" size="7" placeholder="0:00.00" aria-label="{name}, {label}: time" value={clock(best.time)} onchange={(e) => time(e, best)}>
                                <input type="text" size="9" maxlength={NAME_LENGTH} aria-label="{name}, {label}: name" value={best.time < 0 ? '' : best.name} disabled={best.time < 0} onchange={(e) => rename(e, (text) => (best.name = text), best.name)}>
                            </div>
                        {/each}
                    </fieldset>
                {/each}
            </div>
        </details>

        {#if count(was.garage.map((l) => l.map((n) => n > 0)))}
            <details>
                <summary>Garage</summary>
                {#each w.worlds as name, i}
                    {#each was.garage[i] as had, c}
                        {#if had}<div class="line"><span class="grow">{name} {c + 1}: {had} bricks</span>
                            <button type="button" onclick={() => { save.garage[i][c] = save.garage[i][c] ? 0 : had; changed(); }}>{save.garage[i][c] ? 'Remove' : 'Keep'}</button></div>{/if}
                    {/each}
                {/each}
            </details>
        {/if}

        <details>
            <summary>Settings</summary>
            <div class="line">
                {@render check(w.catchUp, save.options, 'catchUp')}
                {@render check(`${w.vibration} 1`, save.options.vibration, 0)}
                {@render check(`${w.vibration} 2`, save.options.vibration, 1)}
                {@render check('Split screen side by side', save.options, 'sideBySide')}
            </div>
            <h3>Classic</h3>
            {@render slider(w.music, save.options, 'music', 0, 1, 0.05)}
            {@render slider(w.effects, save.options, 'effects', 0, 1, 0.05)}
            <label class="slide"><span>{w.quality}</span>
                <select bind:value={save.options.quality} onchange={changed}>{#each [w.low, w.medium, w.high] as name, i}<option value={i}>{name}</option>{/each}</select></label>
            {@render slider(w.detail, save.options, 'detail', 1, 10, 1)}
            {@render slider(w.image, save.options, 'image', 1, 10, 1)}
            {@render slider(w.compression, save.options, 'compression', 1, 5, 1)}
        </details>

        <section class="bar">
            {#if error}<p class="error" role="alert">{error}</p>{/if}
            {#if busy}<p role="status">{busy === 'plus' ? 'Plus' : 'Classic'} is running in another tab</p>{/if}
            {#if asked}
                <div class="line" role="alertdialog" aria-label={asked}>
                    <strong class="grow">{asked}</strong>
                    <button type="button" class="go" onclick={() => keep(true)}>Replace</button>
                    <button type="button" onclick={() => (asked = '')}>Cancel</button>
                </div>
            {:else}
                <div class="line">
                    <button type="button" class="go" disabled={!!busy || !to || (!open.changed && to === open.slot)} onclick={() => keep(false)}>Save</button>
                    <label>to <select bind:value={to}>{#each slots as s}<option value={s.slot}>{s.slot}: {s.text}</option>{/each}</select></label>
                    <button type="button" onclick={() => { const bytes = result(); if (bytes) download('GameSave', bytes); }}>Download</button>
                    <span class="grow dim" role="status">{done ? done.text : open.changed ? 'Not saved' : ''}</span>
                    {#if done?.copy}<button type="button" disabled={!!busy} onclick={takeBack}>Undo</button>{/if}
                </div>
            {/if}
        </section>
    </div>
{/if}

<style>
    section, details[open] { display: grid; gap: 12px; }
    details[open] > summary { margin-bottom: 10px; }
    details .line, details .slide { margin-bottom: 8px; }
    .worlds { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(330px, 100%), 1fr)); gap: 12px; }
    fieldset { min-width: 0; margin: 0; padding: 8px 12px 12px; border: 1px solid var(--line); border-radius: 10px; }
    legend { padding: 0 6px; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; }
    th { text-align: left; font-weight: 400; padding: 3px 0; }
    thead th { color: var(--text-3); font-size: 0.82rem; }
    td, thead th:not(:first-child) { width: 58px; text-align: center; }
    td select { padding: 3px 6px !important; }
    .hidden { margin-top: 6px; }
    .slide { display: grid !important; grid-template-columns: 9.5em minmax(0, 260px) 4em; }
    .slide select { justify-self: start; }
    .best { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 6px; align-items: center; padding: 3px 0; }
    .best input { padding: 5px 7px !important; }
    .parts label { font-size: 0.9rem; }
    .bar { position: sticky; bottom: 8px; z-index: 5; border-color: var(--gold) !important; box-shadow: 0 -8px 24px rgba(0, 0, 0, 0.6); }
    .bar p { margin: 0; }
    .bar select { max-width: min(260px, 50vw); }
    @media (max-width: 560px) {
        .best span { grid-column: 1 / 3; }
        .best { grid-template-columns: auto 1fr; }
        .slide { grid-template-columns: 1fr 4em; } .slide span { grid-column: 1 / 3; }
    }
</style>
