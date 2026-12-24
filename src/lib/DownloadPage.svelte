<script>
    import BackButton from './BackButton.svelte';
    import packages from '../packages.json';

    const command = 'curl -fsSL https://goldenbrick.racing/linux/install.sh | sh';
    const megabytes = (p) => (p.size / 1e6).toFixed(1) + ' MB';
    let copied = $state(false);
    async function copy() {
        try {
            await navigator.clipboard.writeText(command);
            copied = true;
            setTimeout(() => { copied = false; }, 2000);
        } catch { /* it can be marked by hand */ }
    }
</script>

{#snippet install()}
    <div class="command"><code>{command}</code><button type="button" onclick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>
{/snippet}

<BackButton />
<h1>Download</h1>
<article>
    <p>Plus as a program, to play without a browser. <b>You need your own copy of the game</b> (PC, 2001): its disc, an image of the disc (.iso or .bin), or the installed
        folder. It asks for it at the first start.</p>
    {#if !packages.linux}
        <p>This copy of the site was built without the programs.</p>
    {:else}
        <section id="deck">
            <h2>Steam Deck</h2>
            <ol>
                <li>STEAM button &gt; Power &gt; <b>Switch to Desktop</b>. Put an image of your game's disc into Downloads.</li>
                <li>Open <b>Konsole</b> (in the menu, under System), paste this and press Enter:
                    {@render install()}</li>
                <li>Close Steam (its menu &gt; Exit) and start it again. "LEGO Racers 2 Plus" is in your library.</li>
                <li>Return to Gaming Mode and start it. It finds the image in Downloads.</li>
            </ol>
            <p>Without Konsole: download <a href="/linux/install.desktop" download="install-lr2-plus.desktop">this installer</a>, drag it to the desktop, and open it there with a
                double click. If Firefox added ".download" to its name, take that off first.</p>
        </section>
        <section id="linux">
            <h2>Linux</h2>
            <p>64-bit PC (x86-64) with a Vulkan driver, glibc 2.30 or newer. In a terminal, without sudo:</p>
            {@render install()}
            <p>It goes into <code>~/lr2-plus-linux</code>, the applications menu and, if you have it, Steam. (Ending the line with <code>| sh -s -- --no-steam</code> leaves Steam out.)
                You can <a href="/linux/install.sh" target="_blank">read the script</a> first, or do it by hand:
                <a href={packages.linux.file} download>download the archive</a> ({megabytes(packages.linux)}), extract it, start <code>lr2.sh</code>.</p>
        </section>
        <section id="windows">
            <h2>Windows</h2>
            <p>Windows 10 or 11, 64-bit. New, and not yet tried on many computers.</p>
            <ol>
                <li><a href={packages.windows.file} download>Download the zip file</a> ({megabytes(packages.windows)}).</li>
                <li>Right click on it &gt; <b>Extract All</b>, to a folder such as Documents (not Program Files).</li>
                <li>Start <b>LEGO Racers 2 Plus</b> in the new folder.</li>
            </ol>
            <p>Windows will probably say <b>"Windows protected your PC"</b>. It says that of programs that are not signed, and this one is not: a certificate costs money every
                year. <b>More info</b> &gt; <b>Run anyway</b> starts it. If that is not offered, Smart App Control is on: it blocks such programs without exceptions, and then
                the game in the browser is the way to play.</p>
        </section>
        <section id="mac">
            <h2>Mac</h2>
            <p>There is no program for the Mac. Play here in Chrome or Edge.</p>
        </section>
        <section id="updates">
            <h2>Updates</h2>
            <p>Each start asks this site for a new version, checks it and uses it, so that you can always race with those who play in a browser. Without a connection the version you
                have starts, and if a new one does not run, the one before comes back. Your saves and the game's files are not touched.</p>
            <p>That means whoever runs this site decides what program runs on your computer. To turn it off: launcher &gt; Settings &gt; Updates.</p>
            <p>The source is on <a href="https://github.com/racersdecomp/racers2-plus" target="_blank" rel="noopener noreferrer">GitHub</a>.</p>
        </section>
    {/if}
</article>

<style>
    article { width: min(700px, 100%); line-height: 1.6; color: var(--text-2); }
    p { margin: 8px 0; }
    h2 { margin: 28px 0 4px; font-size: 1.3rem; color: var(--text); }
    b { color: var(--text); }
    ol { margin: 8px 0; padding-left: 1.4em; }
    li { margin: 6px 0; }
    code { font-size: 0.95em; overflow-wrap: anywhere; }
    .command { display: flex; align-items: center; gap: 12px; margin: 8px 0; padding: 10px 12px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; }
    .command code { flex: 1; color: var(--text); user-select: all; }
    .command button { flex: none; padding: 6px 14px; border: 0; border-radius: 6px; background: var(--gold); color: #1a1a1a; font: 700 0.95rem var(--font); cursor: pointer; }
</style>
