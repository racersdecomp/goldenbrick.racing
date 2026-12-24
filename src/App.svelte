<script>
    import { onMount } from 'svelte';
    import { currentPage, game, pageForHash } from './stores.js';
    import { loadConfig } from './core/config.js';
    import { readInvite } from './core/invite.js';
    import { checkOffline, startServiceWorker } from './core/offline.js';
    import MainPage from './lib/MainPage.svelte';
    import ConfigurePage from './lib/ConfigurePage.svelte';
    import ReadMePage from './lib/ReadMePage.svelte';
    import DownloadPage from './lib/DownloadPage.svelte';
    import LicencesPage from './lib/LicencesPage.svelte';
    import SavesPage from './lib/SavesPage.svelte';
    import EditSavePage from './lib/EditSavePage.svelte';
    import GameView from './lib/GameView.svelte';
    import CrashOverlay from './lib/CrashOverlay.svelte';
    import NearbyWindow from './lib/NearbyWindow.svelte';
    import Notices from './lib/Notices.svelte';
    import UpdateWindow from './lib/UpdateWindow.svelte';

    loadConfig();
    readInvite();

    onMount(() => {
        startServiceWorker();
        checkOffline();
        const follow = () => currentPage.set(pageForHash(location.hash));
        addEventListener('hashchange', follow);
        addEventListener('popstate', follow);
    });

    $effect(() => {
        $currentPage;
        scrollTo(0, 0);
    });
</script>

{#if $game.state === 'idle'}
    <main>
        {#if $currentPage === 'configure'}
            <ConfigurePage />
        {:else if $currentPage === 'read-me'}
            <ReadMePage />
        {:else if $currentPage === 'download'}
            <DownloadPage />
        {:else if $currentPage === 'licences'}
            <LicencesPage />
        {:else if $currentPage === 'saves'}
            <SavesPage />
        {:else if $currentPage === 'edit-save'}
            <EditSavePage />
        {:else}
            <MainPage />
        {/if}

        <footer>
            <p>LEGO® and LEGO Racers™ are trademarks of the LEGO Group. This is an unofficial fan project, not affiliated with or
                endorsed by the LEGO Group.</p>
            <p>The site is based on <a href="https://github.com/isledecomp/warp.parts" target="_blank" rel="noopener noreferrer">warp.parts</a>
                (MIT). <a href="#licences">Licences and source</a></p>
            <p class="build">{__BUILD__}</p>
        </footer>
    </main>
{/if}

<GameView />
<NearbyWindow />
<UpdateWindow />
<CrashOverlay />
<Notices />
