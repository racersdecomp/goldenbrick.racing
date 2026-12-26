<!-- The controls on the screen, over the canvas (core/touch.js). Signs, no words. Whatever is not a control lets the finger through to the
     game, whose menus take it as a mouse. -->
<script>
    import { onMount } from 'svelte';
    import { lean, letGo, press, release, touch, wheel } from '../core/touch.js';

    const REACH = 56; // px from the middle to full lock
    const fingers = new Map(); // pointerId -> { x, y } or { kept, now }
    let held = $state([]);
    let stick = $state(null); // { x, y, at }: where the thumb went down, and how far it has moved
    let full = $state(false);
    const canFull = document.fullscreenEnabled ?? document.webkitFullscreenEnabled;

    const driving = $derived($touch.set === 'drive' || $touch.set === 'explore');
    const BACK = '\b';
    const LETTERS = {
        code: ['ABCDEFGH', 'JKMNPQRS', 'TUVWXYZ' + BACK, '23456789'], // of racers2-plus's rooms/worker.js
        name: ['ABCDEFGHI', 'JKLMNOPQR', 'STUVWXYZ', '0123456789', ' ' + BACK],
    };
    const SPOKEN = { ' ': 'Space', [BACK]: 'Delete' };

    const under = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-hold]')?.dataset.hold ?? null;
    function count() {
        const now = new Set([...fingers.values()].flatMap((f) => [f.kept, f.now].filter(Boolean)));
        for (const name of held) if (!now.has(name)) release(name);
        for (const name of now) if (!held.includes(name)) press(name);
        held = [...now];
    }

    function start(e) {
        e.preventDefault();
        if (e.target.closest('.wheel')) {
            if (stick) return;
            fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            stick = { x: e.clientX, y: e.clientY, at: 0, id: e.pointerId };
            return;
        }
        const name = under(e);
        if (!name) return;
        // The thumb that is on the pedal stays there while it slides over the weapon
        fingers.set(e.pointerId, { kept: name === 'go' ? name : null, now: name });
        count();
    }
    function move(e) {
        const f = fingers.get(e.pointerId);
        if (!f) return;
        if (f.x !== undefined) {
            const at = Math.max(-REACH, Math.min(REACH, e.clientX - f.x));
            if (Math.abs(e.clientX - f.x) > REACH) f.x = e.clientX - at; // the middle follows, so that the way back is short
            stick = { ...stick, x: f.x, at };
            const way = Math.abs(at) / REACH;
            wheel(way < 0.12 ? 0 : (Math.sign(at) * (way - 0.12)) / 0.88);
            if ($touch.set === 'explore') {
                const up = f.y - e.clientY;
                if (Math.abs(up) > REACH) f.y = e.clientY + Math.sign(up) * REACH;
                lean(Math.abs(up) > REACH * 0.45 ? Math.sign(up) : 0);
            }
            return;
        }
        const name = under(e);
        if (name !== f.now) {
            f.now = name;
            count();
        }
    }
    function end(e) {
        const f = fingers.get(e.pointerId);
        if (!f) return;
        fingers.delete(e.pointerId);
        if (f.x !== undefined) {
            stick = null;
            wheel(0);
            lean(0);
        } else count();
    }

    // Another set, or none: whatever was held is over
    $effect(() => {
        void $touch.set, $touch.shown;
        fingers.clear();
        held = [];
        stick = null;
        letGo();
    });

    const fullscreen = () => (document.documentElement.requestFullscreen ?? document.documentElement.webkitRequestFullscreen)?.call(document.documentElement)?.catch(() => {}); // refused: a window then
    onMount(() => {
        const look = () => (full = !!(document.fullscreenElement ?? document.webkitFullscreenElement));
        look();
        document.addEventListener('fullscreenchange', look);
        // iPhone: two fingers zoom the page whatever it says about that
        const no = (e) => e.preventDefault();
        document.addEventListener('gesturestart', no);
        return () => {
            document.removeEventListener('fullscreenchange', look);
            document.removeEventListener('gesturestart', no);
        };
    });
</script>

<svelte:window onpointermove={move} onpointerup={end} onpointercancel={end} />

{#snippet hold(name, label, icon)}
    <div class={['key', name, { on: held.includes(name) }]} data-hold={name} role="button" tabindex="-1" aria-label={label}>
        <svg viewBox="0 0 48 48" aria-hidden="true">{@html icon}</svg>
    </div>
{/snippet}

{#if $touch.shown && $touch.set}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class={['touch', $touch.set, { wide: $touch.wide }]} onpointerdown={start} onmousedown={(e) => e.preventDefault()} oncontextmenu={(e) => e.preventDefault()}>
        {#if driving}
            <div class="wheel" role="slider" tabindex="-1" aria-label="Steer" aria-valuenow={Math.round((stick?.at ?? 0) / REACH * 100)}>
                <div class={['base', { free: stick }]} style={stick ? `left:${stick.x}px;top:${stick.y}px` : ''}>
                    <svg viewBox="0 0 160 80" aria-hidden="true"><path d="M26 24 10 40l16 16M134 24l16 16-16 16" /></svg>
                    <i style={`transform:translateX(${stick?.at ?? 0}px)`}></i>
                </div>
            </div>
            <div class="top">
                {@render hold('look', 'Look behind', '<rect x="8" y="14" width="32" height="18" rx="7"/><path d="M24 32v6M16 26l5-6M24 27l5-7"/>')}
                {@render hold('target', 'Next target', '<circle cx="24" cy="24" r="10"/><path d="M24 7v9M24 32v9M7 24h9M32 24h9"/>')}
                {#if $touch.set === 'explore'}{@render hold('talk', 'Talk', '<path d="M9 11h30v20H22l-8 8v-8H9z"/>')}{/if}
                {@render hold('pause', 'Pause', '<path d="M18 14v20M30 14v20" stroke-width="6"/>')}
            </div>
            <div class="pedals">
                {@render hold('drift', 'Handbrake', '<circle cx="24" cy="24" r="10"/><path d="M9 14a18 18 0 0 0 0 20M39 14a18 18 0 0 1 0 20M24 18v7M24 29v1"/>')}
                {@render hold('boost', 'Boost', '<path d="M12 24 24 12l12 12M12 36l12-12 12 12"/>')}
                {@render hold('fire', 'Use the weapon', '<path class="solid" d="m24 6 4 11 11-5-5 11 9 5-10 3 3 11-9-7-7 8v-11l-12 1 8-8-7-9 11 2z"/>')}
                {@render hold('brake', 'Brake and reverse', '<path d="M24 10v24M13 24l11 11 11-11"/>')}
                {@render hold('go', 'Go', '<path d="M24 38V12M12 24l12-13 12 13" stroke-width="5"/>')}
            </div>
        {:else if LETTERS[$touch.set]}
            <div class="letters">
                {#each LETTERS[$touch.set] as line}
                    <div class="line">
                        {#each line as c}<div class={['letter', { on: held.includes(c), space: c === ' ' }]} data-hold={c} role="button" tabindex="-1" aria-label={SPOKEN[c]}>{c === BACK ? '⌫' : c === ' ' ? '␣' : c}</div>{/each}
                    </div>
                {/each}
            </div>
        {/if}
        {#if !driving}
            <div class="arrows">
                {@render hold('up', 'Up', '<path d="M12 30 24 17l12 13"/>')}
                {@render hold('left', 'Left', '<path d="M30 12 17 24l13 12"/>')}
                {@render hold('right', 'Right', '<path d="m18 12 13 12-13 12"/>')}
                {@render hold('down', 'Down', '<path d="m12 18 12 13 12-13"/>')}
            </div>
            <div class="answers">
                {#if $touch.set === 'builder'}
                    {@render hold('turnLeft', 'Turn left', '<path d="M14 12v10h10M15 22a12 12 0 1 1-1 10"/>')}
                    {@render hold('turnRight', 'Turn right', '<path d="M34 12v10H24M33 22a12 12 0 1 0 1 10"/>')}
                    {@render hold('before', 'Previous brick', '<path d="M27 14 17 24l10 10"/><rect x="31" y="16" width="6" height="16"/>')}
                    {@render hold('after', 'Next brick', '<path d="m21 14 10 10-10 10"/><rect x="11" y="16" width="6" height="16"/>')}
                {/if}
                {@render hold('back', 'Back', '<path d="M18 12 9 21l9 9M10 21h19a9 9 0 0 1 0 18h-6"/>')}
                {@render hold('ok', 'OK', '<path d="m11 25 9 10 17-22" stroke-width="5"/>')}
            </div>
            {#if canFull && !full}
                <button type="button" class="full" tabindex="-1" aria-label="Full screen" onclick={fullscreen}>
                    <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 19v-9h9M29 10h9v9M38 29v9h-9M19 38h-9v-9"/></svg>
                </button>
            {/if}
        {/if}
        <svg class="turn" viewBox="0 0 96 96" aria-hidden="true"><rect x="32" y="16" width="32" height="56" rx="5"/><path d="M12 60a38 38 0 0 0 38 28M44 81l7 7-7 6M84 36A38 38 0 0 0 46 8M52 2l-7 6 7 7"/></svg>
    </div>
{/if}

<style>
    /* --k: one key. From the lower side of the screen, so that a phone's fit beside a 4:3 picture and a tablet's stay thumb-sized */
    .touch {
        --k: clamp(44px, 14.5vmin, 76px);
        --l: max(10px, env(safe-area-inset-left)); --r: max(10px, env(safe-area-inset-right)); --b: max(10px, env(safe-area-inset-bottom)); --t: max(8px, env(safe-area-inset-top));
        position: fixed; inset: 0; z-index: 55; pointer-events: none; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
        -webkit-tap-highlight-color: transparent;
    }
    .key, .full, .letter {
        pointer-events: auto; touch-action: none; display: grid; place-items: center; width: var(--k); height: var(--k); padding: 0; border-radius: 50%;
        color: #fff; background: rgba(16, 18, 24, 0.42); border: 2px solid rgba(255, 255, 255, 0.55); box-sizing: border-box;
    }
    .key.on, .letter.on { background: rgba(255, 201, 31, 0.75); border-color: #fff; }
    svg { width: 66%; height: 66%; fill: none; stroke: #fff; stroke-width: 3.5; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.7)); }
    svg :global(.solid) { fill: #fff; }

    .wheel { position: absolute; inset: 22% 55% 0 0; pointer-events: auto; touch-action: none; }
    .base { position: absolute; left: calc(var(--l) + 86px); bottom: calc(var(--b) + 19vmin); width: 160px; height: 80px; margin-left: -80px; border-radius: 40px; background: rgba(16, 18, 24, 0.36); border: 2px solid rgba(255, 255, 255, 0.4); }
    .base.free { position: fixed; bottom: auto; margin-top: -40px; }
    .base svg { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0.8; }
    .base i { position: absolute; left: 50%; top: 50%; width: 56px; height: 56px; margin: -28px; border-radius: 50%; background: rgba(255, 255, 255, 0.55); }

    .top { position: absolute; top: var(--t); right: var(--r); display: flex; gap: 10px; }
    .wide .top { right: calc(var(--r) + 43vmin); } /* beside the speed and the times */
    .top .key { width: calc(var(--k) * 0.82); height: calc(var(--k) * 0.82); }
    .pedals { position: absolute; right: var(--r); bottom: var(--b); width: calc(var(--k) * 3.9); height: calc(var(--k) * 3.2); }
    .pedals .key { position: absolute; }
    .pedals .go { right: 0; bottom: 0; width: calc(var(--k) * 1.7); height: calc(var(--k) * 1.7); background: rgba(40, 150, 60, 0.5); }
    .pedals .brake { right: calc(var(--k) * 1.95); bottom: 0; width: calc(var(--k) * 1.2); height: calc(var(--k) * 1.2); background: rgba(180, 40, 40, 0.5); }
    .pedals .fire { right: 0; bottom: calc(var(--k) * 1.85); width: calc(var(--k) * 1.25); height: calc(var(--k) * 1.25); }
    .pedals .boost { right: calc(var(--k) * 1.55); bottom: calc(var(--k) * 1.5); }
    .pedals .drift { right: calc(var(--k) * 2.75); bottom: calc(var(--k) * 1.4); }
    .pedals .go.on { background: rgba(90, 220, 110, 0.8); }
    .pedals .brake.on { background: rgba(240, 90, 80, 0.85); }

    .arrows { position: absolute; left: var(--l); bottom: var(--b); display: grid; grid-template: repeat(3, calc(var(--k) * 0.92)) / repeat(3, calc(var(--k) * 0.92)); }
    .arrows .key { width: 100%; height: 100%; border-radius: 14px; }
    .arrows .up { grid-area: 1 / 2; } .arrows .left { grid-area: 2 / 1; } .arrows .right { grid-area: 2 / 3; } .arrows .down { grid-area: 3 / 2; }
    .answers { position: absolute; right: var(--r); bottom: var(--b); display: grid; grid-template-columns: repeat(2, auto); gap: 10px; align-items: end; justify-items: end; }
    .answers .ok { width: calc(var(--k) * 1.35); height: calc(var(--k) * 1.35); background: rgba(40, 150, 60, 0.5); }
    .answers .ok.on { background: rgba(90, 220, 110, 0.8); }
    .full { position: absolute; top: var(--t); right: var(--r); width: calc(var(--k) * 0.82); height: calc(var(--k) * 0.82); }

    .letters { position: absolute; left: 50%; top: var(--t); /* the code is in the middle of the picture */ transform: translateX(-50%); display: grid; gap: 5px; padding: 6px; border-radius: 14px; background: rgba(10, 12, 16, 0.75); }
    .line { display: flex; justify-content: center; gap: 5px; }
    .letter { width: clamp(32px, 11vmin, 60px); height: clamp(32px, 9.3vmin, 60px); border-radius: 8px; font: 700 1.1rem var(--font); }

    .name :is(.letters, .line) { gap: 3px; } /* ten in a line, also upright */
    .name .letters { padding-bottom: 14px; background: rgba(10, 12, 16, 0.96); } /* the game's own letters are under it */
    .name .letter { width: clamp(26px, min(11vmin, 8.2vw), 60px); }
    .name .letter.space { width: calc(clamp(26px, min(11vmin, 8.2vw), 60px) * 5); }

    /* Upright: the picture above, the controls below, and the sign to turn the phone between them (GameView.svelte has the canvas) */
    .turn { display: none; }
    @media (orientation: portrait) {
        .turn { display: block; position: absolute; left: 50%; top: calc(var(--t) + 75vw + (100% - 75vw - var(--t) - var(--k) * 3.4 - var(--b)) / 2); width: 96px; height: 96px; transform: translate(-50%, -50%); animation: turn 3s ease-in-out infinite; }
        .touch { --k: clamp(44px, 14vw, 84px); }
        .top, .wide .top { right: var(--r); top: auto; bottom: calc(var(--b) + var(--k) * 3.4); }
        .wheel { top: calc(var(--t) + 75vw); }
        :is(.code, .name) .turn { display: none; }
        .letters { top: auto; bottom: calc(var(--b) + var(--k) * 3); }
    }
    @keyframes turn { 0%, 30% { transform: translate(-50%, -50%) rotate(0); } 60%, 90% { transform: translate(-50%, -50%) rotate(90deg); } 100% { transform: translate(-50%, -50%) rotate(90deg); opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .turn { animation: none; } }
</style>
