import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

function loadNotificationsModule() {
    document.body.innerHTML = "";
    document.head.querySelectorAll("#chronix-toast-styles").forEach((el) => el.remove());
    delete window.chronixNotify;
    delete window.chronixNotificationPrefs;
    // notifications.js resolves its sound file relative to `document.currentScript`,
    // which is only ever set by the browser while an actual <script> tag is
    // executing — never true for a plain require(). Faking it here lets the
    // real Audio-URL-building and playback code run under test instead of
    // silently short-circuiting on an empty SOUND_URL.
    Object.defineProperty(document, "currentScript", {
        value: { src: "http://localhost/js/notifications.js" },
        configurable: true,
    });
    const modulePath = require.resolve("../js/notifications.js");
    delete require.cache[modulePath];
    const mod = require("../js/notifications.js");
    Object.defineProperty(document, "currentScript", { value: null, configurable: true });
    return mod;
}

describe("notifications.js", () => {
    beforeEach(() => {
        localStorage.clear();
        global.requestAnimationFrame = (cb) => { cb(); return 0; };
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    describe("getPrefs", () => {
        it("returns the defaults when nothing is stored", () => {
            const { getPrefs } = loadNotificationsModule();
            expect(getPrefs()).toEqual({ desktop: true, sound: true, mentionsOnly: false });
        });

        it("merges stored prefs over the defaults", () => {
            localStorage.setItem("chronix_notification_prefs", JSON.stringify({ sound: false }));
            const { getPrefs } = loadNotificationsModule();
            expect(getPrefs()).toEqual({ desktop: true, sound: false, mentionsOnly: false });
        });

        it("falls back to defaults when the stored value is invalid JSON", () => {
            localStorage.setItem("chronix_notification_prefs", "{not json");
            const { getPrefs } = loadNotificationsModule();
            expect(getPrefs()).toEqual({ desktop: true, sound: true, mentionsOnly: false });
        });

        it("is also exposed globally as window.chronixNotificationPrefs.get", () => {
            loadNotificationsModule();
            expect(window.chronixNotificationPrefs.get()).toEqual({ desktop: true, sound: true, mentionsOnly: false });
        });
    });

    describe("notify", () => {
        it("does nothing and returns null when desktop notifications are disabled", () => {
            localStorage.setItem("chronix_notification_prefs", JSON.stringify({ desktop: false }));
            const { notify } = loadNotificationsModule();

            const result = notify({ title: "Hi" });

            expect(result).toBeNull();
            expect(document.querySelector(".chronix-toast")).toBeNull();
        });

        it("renders a toast with the given title and text", () => {
            const { notify } = loadNotificationsModule();

            notify({ title: "Lena", text: "Hey there" });

            const toast = document.querySelector(".chronix-toast");
            expect(toast.querySelector(".chronix-toast-title").textContent).toBe("Lena");
            expect(toast.querySelector(".chronix-toast-text").textContent).toBe("Hey there");
        });

        it("defaults the title to 'New message' and omits the text element when there's no text", () => {
            const { notify } = loadNotificationsModule();

            notify({});

            const toast = document.querySelector(".chronix-toast");
            expect(toast.querySelector(".chronix-toast-title").textContent).toBe("New message");
            expect(toast.querySelector(".chronix-toast-text")).toBeNull();
        });

        it("uses the avatar image when an avatarUrl is given", () => {
            const { notify } = loadNotificationsModule();

            notify({ title: "Lena", avatarUrl: "https://example.com/a.png" });

            const avatar = document.querySelector(".chronix-toast-avatar");
            expect(avatar.style.backgroundImage).toContain("https://example.com/a.png");
            expect(avatar.textContent).toBe("");
        });

        it("falls back to an initial letter from avatarName, then title", () => {
            const { notify } = loadNotificationsModule();

            notify({ title: "lena", avatarName: "mira" });
            expect(document.querySelector(".chronix-toast-avatar").textContent).toBe("M");
        });

        it("falls back to '?' when there's no name at all", () => {
            const { notify } = loadNotificationsModule();
            notify({});
            expect(document.querySelector(".chronix-toast-avatar").textContent).toBe("?");
        });

        it("adds the 'show' class on the next frame", () => {
            const { notify } = loadNotificationsModule();
            notify({ title: "Lena" });
            expect(document.querySelector(".chronix-toast").classList.contains("show")).toBe(true);
        });

        it("trims the oldest toast once the stack reaches the max size", () => {
            const { notify, MAX_TOASTS } = loadNotificationsModule();
            for (let i = 0; i < MAX_TOASTS; i++) notify({ title: `msg-${i}` });
            expect(document.querySelectorAll(".chronix-toast")).toHaveLength(MAX_TOASTS);

            notify({ title: "newest" });

            const toasts = document.querySelectorAll(".chronix-toast");
            expect(toasts).toHaveLength(MAX_TOASTS);
            expect([...toasts].some((t) => t.textContent.includes("msg-0"))).toBe(false);
            expect([...toasts].some((t) => t.textContent.includes("newest"))).toBe(true);
        });

        it("clicking the close button dismisses the toast without firing onClick", () => {
            vi.useFakeTimers();
            const onClick = vi.fn();
            const { notify } = loadNotificationsModule();
            notify({ title: "Lena", onClick });

            document.querySelector(".chronix-toast-close").dispatchEvent(new MouseEvent("click", { bubbles: true }));
            expect(onClick).not.toHaveBeenCalled();
            expect(document.querySelector(".chronix-toast").classList.contains("show")).toBe(false);

            vi.advanceTimersByTime(200);
            expect(document.querySelector(".chronix-toast")).toBeNull();
        });

        it("clicking the toast body fires onClick and then dismisses it", () => {
            vi.useFakeTimers();
            const onClick = vi.fn();
            const { notify } = loadNotificationsModule();
            notify({ title: "Lena", onClick });

            document.querySelector(".chronix-toast").click();

            expect(onClick).toHaveBeenCalled();
            vi.advanceTimersByTime(200);
            expect(document.querySelector(".chronix-toast")).toBeNull();
        });

        it("auto-dismisses after VISIBLE_MS even without a click", () => {
            vi.useFakeTimers();
            const { notify, VISIBLE_MS } = loadNotificationsModule();
            notify({ title: "Lena" });

            vi.advanceTimersByTime(VISIBLE_MS);
            vi.advanceTimersByTime(200);

            expect(document.querySelector(".chronix-toast")).toBeNull();
        });

        it("dismiss() is idempotent — dismissing an already-dismissed toast does nothing extra", () => {
            vi.useFakeTimers();
            const { notify } = loadNotificationsModule();
            const toast = notify({ title: "Lena" });

            const closeBtn = toast.querySelector(".chronix-toast-close");
            closeBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            closeBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));

            expect(() => vi.advanceTimersByTime(200)).not.toThrow();
            expect(document.querySelector(".chronix-toast")).toBeNull();
        });

        it("plays a sound when the sound preference is enabled", () => {
            const playSpy = vi.spyOn(window.HTMLMediaElement.prototype, "play");
            const { notify } = loadNotificationsModule();

            notify({ title: "Lena" });

            expect(playSpy).toHaveBeenCalled();
        });

        it("does not play a sound when the sound preference is disabled", () => {
            localStorage.setItem("chronix_notification_prefs", JSON.stringify({ sound: false }));
            const playSpy = vi.spyOn(window.HTMLMediaElement.prototype, "play");
            const { notify } = loadNotificationsModule();

            notify({ title: "Lena" });

            expect(playSpy).not.toHaveBeenCalled();
        });

        it("throttles repeated sounds within a 250ms burst", () => {
            const playSpy = vi.spyOn(window.HTMLMediaElement.prototype, "play");
            const { notify } = loadNotificationsModule();

            notify({ title: "one" });
            notify({ title: "two" });

            expect(playSpy).toHaveBeenCalledTimes(1);
        });
    });

    describe("initials", () => {
        it("uppercases the first letter", () => {
            const { initials } = loadNotificationsModule();
            expect(initials("lena")).toBe("L");
        });

        it("falls back to '?' for an empty/missing name", () => {
            const { initials } = loadNotificationsModule();
            expect(initials("")).toBe("?");
            expect(initials(undefined)).toBe("?");
        });
    });

    describe("getContainer", () => {
        it("creates the container once and reuses it on subsequent calls", () => {
            const { getContainer } = loadNotificationsModule();

            const first = getContainer();
            const second = getContainer();

            expect(first).toBe(second);
            expect(document.querySelectorAll("#chronix-toast-container")).toHaveLength(1);
        });
    });
});
