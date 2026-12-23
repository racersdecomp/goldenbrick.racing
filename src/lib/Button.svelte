<!-- A brick with studs (warp.parts) -->
<script>
    let { label, note = '', color = 'gold', disabled = false, onclick } = $props();
</script>

<button type="button" class="brick {color}" {disabled} {onclick}>
    <span class="label">{label}</span>
    {#if note}<span class="note">{note}</span>{/if}
</button>

<style>
    .brick {
        position: relative;
        padding: 26px 22px 17px;
        border: 0;
        border-radius: 9px;
        color: #1a1a1a;
        font-family: inherit;
        cursor: pointer;
        box-shadow: inset 0 -6px 0 rgba(0, 0, 0, 0.22), 0 6px 16px rgba(0, 0, 0, 0.45);
        transition: transform 0.1s ease, filter 0.1s ease;
    }
    .brick::before {
        content: '';
        position: absolute;
        inset: 7px 14px auto;
        height: 12px;
        background: radial-gradient(circle at 15px 6px, rgba(255, 255, 255, 0.5) 0 4px, rgba(0, 0, 0, 0.12) 5px 6px, transparent 7px) 0 0 / 30px 12px repeat-x;
        opacity: 0.75;
    }
    .label { display: block; font-weight: 800; font-size: 1.1rem; }
    .note { display: block; margin-top: 5px; font-size: 0.85rem; line-height: 1.35; }
    .brick:hover:enabled { transform: translateY(-2px); filter: brightness(1.06); }
    .brick:active:enabled { transform: translateY(1px); }
    .brick:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
    .brick:disabled { filter: grayscale(0.8) brightness(0.6); cursor: default; }
    .gold { background: linear-gradient(180deg, #ffd84a, #f0ab0a); }
    .red { background: linear-gradient(180deg, #d9352b, #b5160f); color: #fff; }
    .blue { background: linear-gradient(180deg, #1874bd, #0b5a9b); color: #fff; }
    .green { background: linear-gradient(180deg, #23804a, #176236); color: #fff; }
</style>
