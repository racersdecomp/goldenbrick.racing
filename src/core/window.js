// A window of the page over the running game: mouse, keys and pad are the window's, and the game hears none of them meanwhile.
const read = navigator.getGamepads?.bind(navigator);
let freeing = 0;

// buttons(): those that can be pressed now. leave(): Esc, or B on a pad. -> gives the game its keys and pads back
export function holdGame(buttons, leave) {
    const from = performance.now();
    const early = () => performance.now() - from < 500; // a key that was meant for the game
    const pads = () => [...(read?.() ?? [])].filter(Boolean);
    const held = () => pads().flatMap((p) => p.buttons.map((b, i) => b.pressed && i).filter((i) => i !== false));
    const press = () => buttons().includes(document.activeElement) && document.activeElement.click();
    const move = () => {
        const all = buttons();
        all[(all.indexOf(document.activeElement) + 1) % all.length]?.focus();
    };
    clearInterval(freeing);
    if (read) navigator.getGamepads = () => [];
    document.exitPointerLock?.();

    const key = (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || /^F\d+$/.test(event.key)) return event.stopImmediatePropagation(); // the browser's
        event.stopImmediatePropagation();
        event.preventDefault();
        if (event.repeat || early()) return;
        if (event.key === 'Escape') leave();
        else if (event.key === 'Enter' || event.key === ' ') press();
        else if (event.key === 'Tab' || event.key.startsWith('Arrow')) move();
    };
    addEventListener('keydown', key, true);

    let before = new Set(held()), leaning = true;
    const look = setInterval(() => {
        const now = new Set(held()), fresh = (i) => now.has(i) && !before.has(i) && !early();
        const leans = pads().some((p) => p.axes.slice(0, 2).some((a) => Math.abs(a) > 0.6));
        if (fresh(1)) leave();
        else if (fresh(0)) press();
        else if ([12, 13, 14, 15].some(fresh) || (leans && !leaning)) move();
        before = now;
        leaning = leans;
    }, 30);

    return () => {
        removeEventListener('keydown', key, true);
        clearInterval(look);
        if (!read) return;
        freeing = setInterval(() => { // the button that closed the window is not the game's
            if (held().length) return;
            clearInterval(freeing);
            navigator.getGamepads = read;
        }, 30);
    };
}
