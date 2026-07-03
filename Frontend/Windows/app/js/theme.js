// Theme switcher — the same 6 palettes as Frontend/Mobile (see theme.css for
// the actual color definitions). This module just handles picking/persisting
// one and keeping every open page/frame in sync; the colors themselves live
// entirely in CSS custom properties.
//
// The `data-theme` attribute is already set once, synchronously, by an inline
// script in each page's <head> (before any stylesheet is parsed) so there's
// no flash of the wrong theme on load. This module is what changes it live —
// when the user picks a new theme, e.g. from Settings.
(function () {
    const STORAGE_KEY = "chronix_theme";
    const DEFAULT_THEME = "violet";

    // Keep in sync with the palettes defined in theme.css / Frontend/Mobile/src/theme/theme.js.
    const THEMES = [
        { key: "core", label: "Chronix Core" },
        { key: "violet", label: "Midnight Violet" },
        { key: "ocean", label: "Deep Ocean" },
        { key: "emerald", label: "Emerald Forest" },
        { key: "rose", label: "Rosé Noir" },
        { key: "light", label: "Daylight" },
    ];
    const KEYS = THEMES.map((t) => t.key);

    function get() {
        const stored = localStorage.getItem(STORAGE_KEY);
        return KEYS.includes(stored) ? stored : DEFAULT_THEME;
    }

    function applyLocally(key) {
        document.documentElement.setAttribute("data-theme", key);
    }

    function set(key) {
        if (!KEYS.includes(key)) return;
        localStorage.setItem(STORAGE_KEY, key);
        applyLocally(key);
        // Tell the shell (and, through it, whichever other frame is open —
        // server view, DMs, settings — since they don't share a page/reload)
        // so the whole app updates live instead of only the frame the user
        // changed it from.
        if (window.parent !== window) {
            window.parent.postMessage({ type: "theme-changed", theme: key }, "*");
        }
    }

    // Applied when another frame (relayed through shell.js) changes the theme.
    window.addEventListener("message", (e) => {
        if (e.data && e.data.type === "theme-changed" && KEYS.includes(e.data.theme)) {
            applyLocally(e.data.theme);
        }
    });

    window.ChronixTheme = { THEMES, KEYS, DEFAULT_THEME, get, set };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = { THEMES, KEYS, DEFAULT_THEME, get, set };
    }
})();
