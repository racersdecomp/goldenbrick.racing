<script>
    import { onMount } from 'svelte';
    import '../saves.css';
    import { config } from '../stores.js';
    import { saveConfig } from '../core/config.js';
    import { navigateTo } from '../core/navigation.js';
    import { pack, unpack } from '../saves/backup.js';
    import { edit, editor } from '../saves/editing.svelte.js';
    import { date, describe, download, overview } from '../saves/overview.js';
    import { SLOTS, slotKey, slotName, slotOf } from '../saves/paths.js';
    import { change, place, playInClassic, running, undo } from '../saves/store.js';
    import BackButton from './BackButton.svelte';

    const TITLES = { classic: 'Classic', plus: 'Plus' };
    let all = $state.raw(null);
    let busy = $state(''); // the version that runs in another tab
    let error = $state('');
    let done = $state(null); // { text, copy }
    let asked = $state(null); // { text, go }: a question before something is replaced
    let incoming = $state(null); // what an upload or a copy would put back
    let placing = $state(null); // { from, moves, to }: a save on its way to another slot
    let chooser = $state();

    async function look() {
        busy = await running();
        all = await overview();
    }
    onMount(() => {
        look().catch((e) => (error = e.message));
        const timer = setInterval(() => running().then((now) => (now || busy) && look()), 2000);
        return () => clearInterval(timer);
    });

    async function act(work) {
        error = '';
        asked = null;
        try {
            await work();
        } catch (e) {
            error = e.message;
        }
        await look();
    }

    const remove = (s) => act(async () => {
        const gone = [s.key, s.key + '.bak', s.key + '.previous'];
        done = { text: `Save ${s.slot} deleted`, copy: await change('Before deleting', new Map(gone.map((key) => [key, null])), new Map([[s.key, s.bytes]])) };
    });

    function startPlacing(s, moves) {
        asked = done = null;
        error = '';
        const to = all.slots.find((t) => !t.bytes)?.slot || (s.slot % SLOTS) + 1;
        placing = { from: s.slot, moves, to };
    }

    // The save that is open in the editor is still that save
    function follow(from, to) {
        if (editor.open?.slot === from) Object.assign(editor.open, { slot: to, name: `Save ${to}` });
    }

    function putThere() {
        const { from, moves, to } = placing, source = all.slots[from - 1], there = all.slots[to - 1];
        const go = () => act(async () => {
            placing = null;
            const copy = await place(from, to, moves, new Map([[source.key, source.bytes], [there.key, there.bytes]]));
            if (moves) follow(from, to);
            done = { text: `Save ${from} ${moves ? 'moved' : 'copied'} to ${to}`, copy, moved: moves && { from, to } };
        });
        if (there.bytes) asked = { text: `Replace save ${to} (${there.text})?`, label: 'Replace', go };
        else go();
    }

    const takeBack = () => act(async () => {
        if (done.copy) await undo(done.copy);
        if (done.moved) follow(done.moved.to, done.moved.from);
        if (done.page) {
            saveConfig(done.page.config);
            await playInClassic(done.page.classicSlot);
        }
        done = { text: 'Undone', copy: 0 };
    });

    function open(slot, name, bytes) {
        placing = null;
        const go = () => {
            edit(slot, name, bytes);
            navigateTo('edit-save');
        };
        if (editor.open?.changed) asked = { text: `Discard the changes to ${editor.open.name}?`, label: 'Discard', go };
        else go();
    }

    // A list to choose from, each save with the slot it goes to
    async function show(title, found) {
        const free = all.slots.find((s) => !s.bytes)?.slot || 0;
        const saves = await Promise.all(found.saves.map(async (s) => {
            const slot = s.slot || free;
            return { ...s, text: await describe(s.bytes), to: slot, take: !s.problem && !!slot };
        }));
        const others = [
            ...found.settings.map(([key, bytes]) => ({ text: `${TITLES[key.split('/')[0]]}: ${key.slice(key.lastIndexOf('/') + 1)}`, files: [[key, bytes]] })),
            ...(found.backups.length ? [{ text: `Backups of saves (${found.backups.length})`, files: found.backups }] : []),
            ...(found.page ? [{ text: 'Configuration of this page', files: [], page: found.page }] : []),
        ].map((o) => ({ ...o, take: true }));
        incoming = { title, saves, others };
        done = placing = null;
        scrollTo(0, 0);
    }

    async function upload(event) {
        const [file] = event.target.files;
        event.target.value = '';
        if (!file) return;
        await act(async () => {
            if (file.size > 64 << 20) throw new Error('This file is too large');
            await show(file.name, await unpack(file.name, new Uint8Array(await file.arrayBuffer())));
        });
    }

    const putBack = (copy) => act(() => show(`${copy.why}, ${date(copy.time)}`, {
        saves: copy.files.filter(([key, bytes]) => slotOf(key) && bytes).map(([key, bytes]) => ({ slot: slotOf(key), name: slotName(slotOf(key)), bytes, problem: '' })),
        backups: copy.files.filter(([key, bytes]) => key.startsWith('saves/') && !slotOf(key) && bytes),
        settings: copy.files.filter(([key, bytes]) => !key.startsWith('saves/') && bytes),
        page: null,
    }));

    const taken = $derived(incoming?.saves.filter((s) => s.take) || []);
    const others = $derived(incoming?.others.filter((o) => o.take) || []);
    const twice = $derived(new Set(taken.map((s) => s.to)).size < taken.length);
    const replaced = $derived(taken.filter((s) => s.to && all.slots[s.to - 1].bytes).map((s) => s.to));

    function restore() {
        const saves = $state.snapshot(taken), rest = $state.snapshot(others), slots = all.slots;
        const go = () => act(async () => {
            const changes = new Map([...rest.flatMap((o) => o.files), ...saves.map((s) => [slotKey(s.to), s.bytes])]);
            const copy = await change('Before restoring', changes, new Map(saves.map((s) => [slotKey(s.to), slots[s.to - 1].bytes])));
            const page = rest.find((o) => o.page)?.page, before = page && { config: $config, classicSlot: all.classicSlot };
            if (page) {
                saveConfig(page.config);
                await playInClassic(page.classicSlot);
            }
            incoming = null;
            done = { text: 'Restored', copy, page: before };
        });
        const settings = rest.some((o) => o.files.some(([key]) => all.files.has(key)) || o.page);
        const what = [replaced.length && `${replaced.length > 1 ? 'saves' : 'save'} ${replaced.toSorted().join(', ')}`, settings && 'settings'].filter(Boolean);
        if (what.length) asked = { text: `Replace ${what.join(' and ')}?`, label: 'Replace', go };
        else go();
    }
</script>

<BackButton />
<h1>Saves</h1>

{#snippet question()}
    <div class="line" role="alertdialog" aria-label={asked.text}>
        <strong class="grow">{asked.text}</strong>
        <!-- svelte-ignore a11y_autofocus -->
        <button type="button" class="go" autofocus onclick={asked.go}>{asked.label}</button>
        <button type="button" onclick={() => (asked = null)}>Cancel</button>
    </div>
{/snippet}

<div class="saves">
    {#if busy}<section role="status">{TITLES[busy]} is running in another tab</section>{/if}
    {#if error}<section><p class="error" role="alert">{error}</p></section>{/if}
    {#if done}
        <section class="line" role="status">
            <span class="grow">{done.text}</span>
            {#if done.copy || done.page}<button type="button" disabled={!!busy} onclick={takeBack}>Undo</button>{/if}
        </section>
    {/if}
    {#if asked && !incoming && !placing}<section>{@render question()}</section>{/if}

    {#if all && incoming}
        <section>
            <h2>{incoming.title}</h2>
            <ul>
                {#each incoming.saves as s}
                    <li class="line">
                        <label class="grow">
                            <input type="checkbox" bind:checked={s.take} disabled={!!s.problem || !!asked}>
                            <span>{s.text}<br><span class="dim">{s.name}</span></span>
                        </label>
                        {#if !s.problem}
                            <label>to
                                <select bind:value={s.to} disabled={!!asked}>
                                    {#if !s.to}<option value={0}>-</option>{/if}
                                    {#each all.slots as t}<option value={t.slot}>{t.slot}: {t.text}</option>{/each}
                                </select>
                            </label>
                            <button type="button" onclick={() => open(0, s.name, $state.snapshot(s.bytes))}>Edit</button>
                            <button type="button" onclick={() => download('GameSave', $state.snapshot(s.bytes))}>Download</button>
                        {/if}
                    </li>
                {/each}
                {#each incoming.others as o}
                    <li><label><input type="checkbox" bind:checked={o.take} disabled={!!asked}> {o.text}</label></li>
                {/each}
            </ul>
            {#if twice}<p class="error" role="alert">Two saves go to the same place</p>{/if}
            {#if asked}{@render question()}
            {:else}
                <div class="line">
                    <button type="button" class="go" disabled={!!busy || twice || !(taken.length + others.length) || taken.some((s) => !s.to)} onclick={restore}>Restore</button>
                    <button type="button" onclick={() => (incoming = null)}>Cancel</button>
                </div>
            {/if}
        </section>
    {:else if all}
        {#if editor.open?.changed}
            <section class="line">
                <span class="grow">Unsaved changes: {editor.open.name}</span>
                <button type="button" class="go" onclick={() => navigateTo('edit-save')}>Continue</button>
                <button type="button" onclick={() => (editor.open = null)}>Discard</button>
            </section>
        {/if}
        <section>
            <ul>
                {#each all.slots as s}
                    <li class="line slot">
                        <strong class="number">{s.slot}</strong>
                        <span class={['grow', { dim: !s.bytes }]}>{s.text}{#if s.bytes}<br><span class="dim">{date(s.time)}</span>{/if}</span>
                        <label class="dim"><input type="radio" name="classic" checked={all.classicSlot === s.slot} disabled={!!busy}
                            onchange={() => act(() => playInClassic(s.slot))}>Classic</label>
                        <span class="line buttons">
                            <button type="button" disabled={!s.bytes || !!s.problem || !!busy} onclick={() => open(s.slot, `Save ${s.slot}`, s.bytes)} aria-label="Edit save {s.slot}">Edit</button>
                            <button type="button" disabled={!s.bytes} onclick={() => download('GameSave', s.bytes)} aria-label="Download save {s.slot}">Download</button>
                            <button type="button" disabled={!s.bytes || !!s.problem || !!busy} onclick={() => startPlacing(s, false)} aria-label="Copy save {s.slot}">Copy</button>
                            <button type="button" disabled={!s.bytes || !!s.problem || !!busy} onclick={() => startPlacing(s, true)} aria-label="Move save {s.slot}">Move</button>
                            <button type="button" disabled={!s.bytes || !!busy} onclick={() => { placing = null; asked = { text: `Delete save ${s.slot}?`, label: 'Delete', go: () => remove(s) }; }} aria-label="Delete save {s.slot}">Delete</button>
                        </span>
                        {#if placing?.from === s.slot}
                            <div class="placing">
                                {#if asked}{@render question()}
                                {:else}
                                    <div class="line">
                                        <label class="grow">{placing.moves ? 'Move' : 'Copy'} to
                                            <!-- svelte-ignore a11y_autofocus -->
                                            <select autofocus bind:value={placing.to}>
                                                {#each all.slots.filter((t) => t !== s) as t}<option value={t.slot}>{t.slot}: {t.text}</option>{/each}
                                            </select>
                                        </label>
                                        <button type="button" class="go" disabled={!!busy} onclick={putThere}>OK</button>
                                        <button type="button" onclick={() => (placing = null)}>Cancel</button>
                                    </div>
                                {/if}
                            </div>
                        {/if}
                    </li>
                {/each}
            </ul>
        </section>
        <div class="line">
            <button type="button" class="go" disabled={!!busy} onclick={() => chooser.click()}>Upload</button>
            <button type="button" onclick={() => download('LEGO Racers 2 saves.zip', pack(all, $config))}>Download everything</button>
            <input type="file" hidden bind:this={chooser} onchange={upload}>
        </div>
        {#if all.copies.length}
            <details>
                <summary>Earlier copies</summary>
                <ul>
                    {#each all.copies as copy (copy.id)}
                        <li class="line">
                            <span class="grow">{copy.why}<br><span class="dim">{date(copy.time)}</span></span>
                            <button type="button" disabled={!copy.files.some(([, bytes]) => bytes)} onclick={() => putBack(copy)}>Open</button>
                        </li>
                    {/each}
                </ul>
            </details>
        {/if}
    {/if}
</div>

<style>
    .number { width: 1.4em; color: var(--gold); font-size: 1.2rem; }
    .placing { flex-basis: 100%; padding-left: 2em; }
    select { max-width: min(300px, 60vw); }
    @media (max-width: 560px) { .buttons { width: 100%; padding-left: 2em; } }
</style>
