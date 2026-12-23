<script>
    import BackButton from './BackButton.svelte';

    const text = fetch('/licences.txt').then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))));
</script>

<BackButton />
<h1>Licences and source</h1>
<div class="page">
    <p>The game's program is free software under the LGPL, version 3 or later. Its source:
        <a href="https://github.com/racersdecomp/racers2-portable" target="_blank" rel="noopener noreferrer">Classic</a>,
        <a href="https://github.com/racersdecomp/racers2-plus" target="_blank" rel="noopener noreferrer">Plus</a>,
        <a href="https://github.com/racersdecomp/goldenbrick.racing" target="_blank" rel="noopener noreferrer">this site</a> (MIT).
        The game's own files (pictures, sounds, tracks, movies) belong to their owners and are not covered by it.</p>
    {#await text then all}<pre>{all}</pre>{:catch}<p>The licence texts could not be loaded.</p>{/await}
</div>

<style>
    .page { max-width: 780px; color: var(--text-2); line-height: 1.6; }
    pre { font-size: 0.75rem; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
