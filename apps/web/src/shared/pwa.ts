/** Offline page support (frontend/shared/pwa.js). */
export function registerServiceWorker(): void {
    if ('serviceWorker' in navigator && window.isSecureContext) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('/sw.js').catch((error) => {
                console.warn('App offline support unavailable:', error);
            });
        });
    }
}

const FULLSCREEN_OFF_KEY = 'medpulse_app_fullscreen_off';

/**
 * Installed apps open full screen.
 *
 * Every manifest asks for `display: fullscreen`, which Android honours natively. Desktop browsers
 * fall back to a standalone window, so when the page runs as an installed app but not yet full
 * screen, the first tap/click/key on each page enters full screen (browsers only allow it after a
 * user gesture, and leaving a page always exits it). If the user leaves full screen themselves
 * (Esc / F11), we stop asking for the rest of that app session.
 */
export function installAppFullscreen(): void {
    const media = (q: string) => typeof window.matchMedia === 'function' && window.matchMedia(q).matches;
    if (media('(display-mode: fullscreen)')) return;
    const installed = media('(display-mode: standalone)') || media('(display-mode: minimal-ui)') ||
        media('(display-mode: window-controls-overlay)');
    if (!installed || !document.fullscreenEnabled) return;
    try {
        if (sessionStorage.getItem(FULLSCREEN_OFF_KEY) === '1') return;
    } catch { /* storage blocked: keep going */ }

    let leaving = false;
    let entered = false;
    const events = ['pointerup', 'keydown', 'touchend'] as const;
    const stop = () => events.forEach((ev) => window.removeEventListener(ev, enter, true));
    function enter(): void {
        if (document.fullscreenElement) return;
        document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => {
            entered = true;
            stop();
        }).catch(() => { /* not allowed for this gesture; the next one tries again */ });
    }
    events.forEach((ev) => window.addEventListener(ev, enter, { capture: true, passive: true }));
    window.addEventListener('pagehide', () => { leaving = true; });
    window.addEventListener('beforeunload', () => { leaving = true; });
    document.addEventListener('fullscreenchange', () => {
        if (document.fullscreenElement || !entered || leaving) return;
        try { sessionStorage.setItem(FULLSCREEN_OFF_KEY, '1'); } catch { /* ignore */ }
    });
}
