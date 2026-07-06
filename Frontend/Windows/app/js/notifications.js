// Lightweight toast notifications shown at the top-center of the screen when a
// new message arrives while you're not looking at that conversation/channel.
//
// Standalone module: it injects its own styles + container and exposes a single
// global, window.chronixNotify(...). The realtime hub handlers in renderer.js
// (channels) and directmessages.js (DMs) call it for incoming messages.
(function () {
    if (window.chronixNotify) return; // already initialised on this page

    const CONTAINER_ID = "chronix-toast-container";
    const VISIBLE_MS = 5000; // how long a toast stays before auto-dismissing
    const MAX_TOASTS = 4;    // keep the stack from growing without bound

    // Notification sound. Resolved relative to THIS script (app/js/) so the path is
    // correct regardless of which page loaded it. The tune lives in Frontend/Tunes.
    const SCRIPT_SRC = (document.currentScript && document.currentScript.src) || "";
    const SOUND_URL = SCRIPT_SRC
        ? new URL("../../../Tunes/notification_sound.m4a", SCRIPT_SRC).href
        : "";
    let soundEl = null;
    let lastSoundAt = 0;
    function playSound() {
        if (!SOUND_URL) return;
        // Throttle so a burst of messages doesn't machine-gun the sound.
        const now = Date.now();
        if (now - lastSoundAt < 250) return;
        lastSoundAt = now;
        try {
            if (!soundEl) { soundEl = new Audio(SOUND_URL); soundEl.volume = 0.6; }
            soundEl.currentTime = 0;
            const p = soundEl.play();
            if (p && p.catch) p.catch(() => {});
        } catch (_) { /* best-effort */ }
    }

    function initials(name) {
        return (name || "?").slice(0, 1).toUpperCase();
    }

    // Notification preferences, set from the Settings → Notifications panel.
    // Read fresh on every call (not cached) so a change in Settings takes effect
    // immediately without needing a reload.
    const PREFS_KEY = "chronix_notification_prefs";
    const DEFAULT_PREFS = { desktop: true, sound: true, mentionsOnly: false };
    function getPrefs() {
        try {
            return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") };
        } catch (_) {
            return { ...DEFAULT_PREFS };
        }
    }
    window.chronixNotificationPrefs = { get: getPrefs };

    function injectStyles() {
        if (document.getElementById("chronix-toast-styles")) return;
        const style = document.createElement("style");
        style.id = "chronix-toast-styles";
        style.textContent = `
            #${CONTAINER_ID} {
                position: fixed;
                top: 16px;
                left: 50%;
                transform: translateX(-50%);
                z-index: 4000;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 8px;
                pointer-events: none;
            }
            .chronix-toast {
                display: flex;
                align-items: center;
                gap: 10px;
                min-width: 260px;
                max-width: 360px;
                padding: 10px 14px;
                border-radius: 10px;
                background: #1f2233;
                border: 1px solid #3a3f55;
                box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
                color: #fff;
                font-size: 13px;
                cursor: pointer;
                pointer-events: auto;
                opacity: 0;
                transform: translateY(-12px);
                transition: opacity 0.18s ease, transform 0.18s ease;
            }
            .chronix-toast.show {
                opacity: 1;
                transform: translateY(0);
            }
            .chronix-toast .chronix-toast-avatar {
                flex: 0 0 auto;
                width: 36px;
                height: 36px;
                border-radius: 50%;
                background: #5865f2;
                background-size: cover;
                background-position: center;
                display: flex;
                align-items: center;
                justify-content: center;
                font-weight: 600;
                font-size: 14px;
                color: #fff;
            }
            .chronix-toast .chronix-toast-body { min-width: 0; flex: 1 1 auto; }
            .chronix-toast .chronix-toast-title {
                font-weight: 600;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .chronix-toast .chronix-toast-text {
                color: #c7cdda;
                margin-top: 2px;
                display: -webkit-box;
                -webkit-line-clamp: 2;
                -webkit-box-orient: vertical;
                overflow: hidden;
            }
            .chronix-toast .chronix-toast-close {
                flex: 0 0 auto;
                color: #8a93a6;
                font-size: 16px;
                line-height: 1;
                padding: 2px 4px;
                border-radius: 4px;
            }
            .chronix-toast .chronix-toast-close:hover { color: #fff; background: #3a3f55; }
        `;
        document.head.appendChild(style);
    }

    function getContainer() {
        let el = document.getElementById(CONTAINER_ID);
        if (!el) {
            el = document.createElement("div");
            el.id = CONTAINER_ID;
            document.body.appendChild(el);
        }
        return el;
    }

    function dismiss(toast) {
        if (!toast || toast.dataset.dismissed) return;
        toast.dataset.dismissed = "1";
        toast.classList.remove("show");
        setTimeout(() => toast.remove(), 200);
    }

    // opts: { title, text, avatarName, avatarUrl, onClick }
    function notify(opts) {
        opts = opts || {};
        const prefs = getPrefs();
        if (!prefs.desktop) return null;

        injectStyles();
        const container = getContainer();

        // Trim the oldest toasts so the stack stays small. Remove them hard
        // (not via the animated dismiss()): a toast that's already animating out
        // still counts as a child until its 200ms removal timer fires, so calling
        // dismiss() here would spin forever and freeze the UI thread.
        while (container.children.length >= MAX_TOASTS) {
            container.firstElementChild.remove();
        }

        const toast = document.createElement("div");
        toast.className = "chronix-toast";

        const avatar = document.createElement("div");
        avatar.className = "chronix-toast-avatar";
        if (opts.avatarUrl) {
            avatar.style.backgroundImage = `url("${opts.avatarUrl}")`;
        } else {
            avatar.textContent = initials(opts.avatarName || opts.title);
        }

        const body = document.createElement("div");
        body.className = "chronix-toast-body";
        const titleEl = document.createElement("div");
        titleEl.className = "chronix-toast-title";
        titleEl.textContent = opts.title || "New message";
        const textEl = document.createElement("div");
        textEl.className = "chronix-toast-text";
        textEl.textContent = opts.text || "";
        body.appendChild(titleEl);
        if (opts.text) body.appendChild(textEl);

        const close = document.createElement("div");
        close.className = "chronix-toast-close";
        close.textContent = "×";
        close.addEventListener("click", (e) => {
            e.stopPropagation();
            dismiss(toast);
        });

        toast.appendChild(avatar);
        toast.appendChild(body);
        toast.appendChild(close);

        if (typeof opts.onClick === "function") {
            toast.addEventListener("click", () => {
                try { opts.onClick(); } finally { dismiss(toast); }
            });
        }

        container.appendChild(toast);
        // Next frame so the entry transition runs.
        requestAnimationFrame(() => toast.classList.add("show"));
        setTimeout(() => dismiss(toast), VISIBLE_MS);
        if (prefs.sound) playSound();

        return toast;
    }

    window.chronixNotify = notify;

    if (typeof module !== "undefined" && module.exports) {
        module.exports = { notify, getPrefs, dismiss, initials, VISIBLE_MS, MAX_TOASTS, getContainer };
    }
})();
