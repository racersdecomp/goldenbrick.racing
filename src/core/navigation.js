import { get } from 'svelte/store';
import { currentPage } from '../stores.js';

export function navigateTo(page) {
    if (get(currentPage) === page) return;
    currentPage.set(page);
    history.pushState({ fromApp: true }, '', page === 'main' ? location.pathname + location.search : '#' + page);
}
