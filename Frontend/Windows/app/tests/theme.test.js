import { describe, it, expect, beforeEach, vi } from "vitest";

function loadThemeModule() {
    const modulePath = require.resolve("../js/theme.js");
    delete require.cache[modulePath];
    return require("../js/theme.js");
}

describe("theme.js", () => {
    beforeEach(() => {
        localStorage.clear();
        document.documentElement.removeAttribute("data-theme");
        Object.defineProperty(window, "parent", { value: window, configurable: true });
    });

    it("exposes the same 6 palettes as the mobile app", () => {
        const { THEMES, KEYS, DEFAULT_THEME } = loadThemeModule();

        expect(KEYS).toEqual(["core", "violet", "ocean", "emerald", "rose", "light"]);
        expect(THEMES).toHaveLength(6);
        expect(DEFAULT_THEME).toBe("violet");
    });

    describe("get", () => {
        it("returns the default theme when nothing is stored", () => {
            const { get, DEFAULT_THEME } = loadThemeModule();
            expect(get()).toBe(DEFAULT_THEME);
        });

        it("returns the stored theme when it's a valid key", () => {
            localStorage.setItem("chronix_theme", "ocean");
            const { get } = loadThemeModule();
            expect(get()).toBe("ocean");
        });

        it("falls back to the default theme when the stored value is unknown", () => {
            localStorage.setItem("chronix_theme", "not-a-real-theme");
            const { get, DEFAULT_THEME } = loadThemeModule();
            expect(get()).toBe(DEFAULT_THEME);
        });
    });

    describe("set", () => {
        it("persists the theme and applies it to the document immediately", () => {
            const { set } = loadThemeModule();

            set("emerald");

            expect(localStorage.getItem("chronix_theme")).toBe("emerald");
            expect(document.documentElement.getAttribute("data-theme")).toBe("emerald");
        });

        it("ignores unknown theme keys entirely", () => {
            const { set } = loadThemeModule();

            set("does-not-exist");

            expect(localStorage.getItem("chronix_theme")).toBeNull();
            expect(document.documentElement.getAttribute("data-theme")).toBeNull();
        });

        it("does not post a message when running standalone (not inside an iframe)", () => {
            const { set } = loadThemeModule();
            const postMessage = vi.spyOn(window, "postMessage");

            set("core");

            expect(postMessage).not.toHaveBeenCalled();
            postMessage.mockRestore();
        });

        it("notifies the parent frame when running inside the shell iframe", () => {
            const { set } = loadThemeModule();
            const postMessage = vi.fn();
            Object.defineProperty(window, "parent", { value: { postMessage }, configurable: true });

            set("rose");

            expect(postMessage).toHaveBeenCalledWith({ type: "theme-changed", theme: "rose" }, "*");
        });
    });

    describe("live updates from another frame", () => {
        it("applies the theme when a theme-changed message with a valid key arrives", () => {
            loadThemeModule();

            window.dispatchEvent(new MessageEvent("message", { data: { type: "theme-changed", theme: "light" } }));

            expect(document.documentElement.getAttribute("data-theme")).toBe("light");
        });

        it("ignores a theme-changed message with an invalid theme key", () => {
            loadThemeModule();
            document.documentElement.setAttribute("data-theme", "violet");

            window.dispatchEvent(new MessageEvent("message", { data: { type: "theme-changed", theme: "bogus" } }));

            expect(document.documentElement.getAttribute("data-theme")).toBe("violet");
        });

        it("ignores unrelated message types", () => {
            loadThemeModule();
            document.documentElement.setAttribute("data-theme", "violet");

            window.dispatchEvent(new MessageEvent("message", { data: { type: "something-else" } }));

            expect(document.documentElement.getAttribute("data-theme")).toBe("violet");
        });

        it("ignores messages with no data", () => {
            loadThemeModule();
            expect(() => window.dispatchEvent(new MessageEvent("message", { data: null }))).not.toThrow();
        });
    });
});
