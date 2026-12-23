import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// `site.mjs build` runs this; `npx vite` serves the pages alone, with the game files and settings of a `site.mjs local` beside it.
const local = 'http://127.0.0.1:8788';

export default defineConfig({
    plugins: [svelte()],
    define: { __BUILD__: JSON.stringify(process.env.SITE_BUILD || 'development') },
    build: { outDir: 'dist', emptyOutDir: true, modulePreload: { polyfill: false } },
    server: { host: '127.0.0.1', proxy: { '/data': local, '/config.json': local } }
});
