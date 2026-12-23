<script>
    import { navigateTo } from '../core/navigation.js';

    function back() {
        if (history.state?.fromApp) history.back();
        else navigateTo('main'); // came here by a link
    }
</script>

<button type="button" class="back" onclick={back}>← Back</button>

<style>
    .back {
        align-self: flex-start;
        border: 0;
        background: none;
        color: var(--text);
        font: 700 1.2rem var(--font);
        cursor: pointer;
        padding: 6px 0;
    }
    .back:hover { color: var(--gold); }
</style>
