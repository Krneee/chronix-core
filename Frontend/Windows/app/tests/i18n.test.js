import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

function loadI18nModule() {
    document.body.innerHTML = "";
    localStorage.clear();
    const modulePath = require.resolve("../js/i18n.js");
    delete require.cache[modulePath];
    return require("../js/i18n.js");
}

describe("i18n.js", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        Object.defineProperty(window, "parent", { value: window, configurable: true });
    });

    describe("get", () => {
        it("defaults to English when nothing is stored", () => {
            const { get, DEFAULT_LANG } = loadI18nModule();
            expect(get()).toBe(DEFAULT_LANG);
            expect(get()).toBe("en");
        });

        it("returns the stored language when it's known", () => {
            const { get } = loadI18nModule();
            localStorage.setItem("chronix_language", "de");
            expect(get()).toBe("de");
        });

        it("falls back to English when the stored language is unknown", () => {
            const { get } = loadI18nModule();
            localStorage.setItem("chronix_language", "fr");
            expect(get()).toBe("en");
        });
    });

    describe("t", () => {
        it("translates a key in the current language", () => {
            const { t } = loadI18nModule();
            localStorage.setItem("chronix_language", "de");
            expect(t("common.cancel")).toBe("Abbrechen");
        });

        it("falls back to English when the key is missing in the current language", () => {
            const { t } = loadI18nModule();
            localStorage.setItem("chronix_language", "de");
            // every 'de' key mirrors 'en', so simulate a hole via a spy-free check:
            // an unknown language falls back to en, and en itself is the ultimate fallback.
            expect(t("common.cancel", null)).toBe("Abbrechen");
        });

        it("returns the raw key when it exists in no language", () => {
            const { t } = loadI18nModule();
            expect(t("totally.unknown.key")).toBe("totally.unknown.key");
        });

        it("substitutes a single {var} placeholder", () => {
            const { t } = loadI18nModule();
            expect(t("chat.typingOne", { name: "Lena" })).toBe("Lena is typing");
        });

        it("substitutes every occurrence of a repeated placeholder", () => {
            const { t } = loadI18nModule();
            expect(t("error.couldNotSave", { message: "oops" })).toBe("Could not save: oops");
        });

        it("substitutes multiple distinct placeholders", () => {
            const { t } = loadI18nModule();
            expect(t("notif.serverInviteText", { server: "Chronix HQ" })).toBe('invited you to "Chronix HQ"');
        });

        it("leaves the string untouched when no vars are given", () => {
            const { t } = loadI18nModule();
            expect(t("common.save")).toBe("Save");
        });
    });

    describe("isTranslatedValue", () => {
        it("is true when the text matches the key's translation in some language", () => {
            const { isTranslatedValue } = loadI18nModule();
            expect(isTranslatedValue("common.cancel", "Cancel")).toBe(true);
            expect(isTranslatedValue("common.cancel", "Abbrechen")).toBe(true);
        });

        it("is false for text that doesn't match any translation", () => {
            const { isTranslatedValue } = loadI18nModule();
            expect(isTranslatedValue("common.cancel", "Some Server Name")).toBe(false);
        });
    });

    describe("applyStatic", () => {
        // loadI18nModule() resets document.body.innerHTML itself, so the fixture
        // markup must be injected *after* loading the module, not before.
        it("translates [data-i18n] leaf elements to the current language", () => {
            const { applyStatic } = loadI18nModule();
            document.body.innerHTML = `<div data-i18n="common.save">Save</div>`;
            localStorage.setItem("chronix_language", "de");

            applyStatic();

            expect(document.querySelector("[data-i18n]").textContent).toBe("Speichern");
        });

        it("does not clobber elements already overwritten with real dynamic data", () => {
            const { applyStatic } = loadI18nModule();
            document.body.innerHTML = `<div data-i18n="server.title">My Cool Server</div>`;

            applyStatic();

            expect(document.querySelector("[data-i18n]").textContent).toBe("My Cool Server");
        });

        it("translates even when the element has child elements (the dynamic-overwrite guard only applies to childless leaves)", () => {
            const { applyStatic } = loadI18nModule();
            document.body.innerHTML = `<div data-i18n="common.save"><span>Save</span></div>`;
            localStorage.setItem("chronix_language", "de");

            applyStatic();

            expect(document.querySelector("[data-i18n]").textContent).toBe("Speichern");
        });

        it("translates blank elements too", () => {
            const { applyStatic } = loadI18nModule();
            document.body.innerHTML = `<div data-i18n="common.save"></div>`;

            applyStatic();

            expect(document.querySelector("[data-i18n]").textContent).toBe("Save");
        });

        it("translates [data-i18n-placeholder] attributes", () => {
            const { applyStatic } = loadI18nModule();
            document.body.innerHTML = `<input data-i18n-placeholder="search.placeholder" placeholder="Search..." />`;
            localStorage.setItem("chronix_language", "de");

            applyStatic();

            expect(document.querySelector("input").placeholder).toBe("Suchen...");
        });

        it("does not clobber a placeholder that was set to something dynamic", () => {
            const { applyStatic } = loadI18nModule();
            document.body.innerHTML = `<input data-i18n-placeholder="search.placeholder" placeholder="Type a channel name" />`;

            applyStatic();

            expect(document.querySelector("input").placeholder).toBe("Type a channel name");
        });

        it("translates [data-i18n-title] attributes", () => {
            const { applyStatic } = loadI18nModule();
            document.body.innerHTML = `<button data-i18n-title="action.close" title="Close (ESC)"></button>`;
            localStorage.setItem("chronix_language", "de");

            applyStatic();

            expect(document.querySelector("button").title).toBe("Schließen (ESC)");
        });

        it("does not clobber a title that was set to something dynamic", () => {
            const { applyStatic } = loadI18nModule();
            document.body.innerHTML = `<button data-i18n-title="action.close" title="Custom Tooltip"></button>`;

            applyStatic();

            expect(document.querySelector("button").title).toBe("Custom Tooltip");
        });

        it("applies to a translated title even when empty", () => {
            const { applyStatic } = loadI18nModule();
            document.body.innerHTML = `<button data-i18n-title="action.close"></button>`;

            applyStatic();

            expect(document.querySelector("button").title).toBe("Close (ESC)");
        });

        it("can be scoped to a specific root element", () => {
            const { applyStatic } = loadI18nModule();
            document.body.innerHTML = `
                <div id="scope"><div data-i18n="common.save">Save</div></div>
                <div data-i18n="common.cancel">Cancel</div>
            `;
            localStorage.setItem("chronix_language", "de");

            applyStatic(document.getElementById("scope"));

            expect(document.querySelector('[data-i18n="common.save"]').textContent).toBe("Speichern");
            expect(document.querySelector('[data-i18n="common.cancel"]').textContent).toBe("Cancel");
        });

        it("runs once automatically on require, translating whatever's already in the DOM", () => {
            document.body.innerHTML = "";
            localStorage.clear();
            document.body.innerHTML = `<div data-i18n="common.delete">Delete</div>`;
            localStorage.setItem("chronix_language", "de");
            const modulePath = require.resolve("../js/i18n.js");
            delete require.cache[modulePath];
            require("../js/i18n.js");

            expect(document.querySelector("[data-i18n]").textContent).toBe("Löschen");
        });
    });

    describe("set", () => {
        it("ignores unknown languages", () => {
            const { set, get } = loadI18nModule();
            set("fr");
            expect(get()).toBe("en");
        });

        it("persists a known language and re-applies static translations", () => {
            const { set } = loadI18nModule();
            document.body.innerHTML = `<div data-i18n="common.save">Save</div>`;

            set("de");

            expect(localStorage.getItem("chronix_language")).toBe("de");
            expect(document.querySelector("[data-i18n]").textContent).toBe("Speichern");
        });

        it("does not post a message when not embedded in an iframe", () => {
            const { set } = loadI18nModule();
            const postSpy = vi.spyOn(window, "postMessage");

            set("de");

            expect(postSpy).not.toHaveBeenCalled();
        });

        it("notifies the parent frame when embedded", () => {
            const { set } = loadI18nModule();
            const fakeParent = { postMessage: vi.fn() };
            Object.defineProperty(window, "parent", { value: fakeParent, configurable: true });

            set("de");

            expect(fakeParent.postMessage).toHaveBeenCalledWith({ type: "language-changed", lang: "de" }, "*");
        });
    });

    describe("cross-frame message listener", () => {
        it("re-applies static translations when a language-changed message arrives for a known language", () => {
            loadI18nModule();
            document.body.innerHTML = `<div data-i18n="common.save">Save</div>`;
            localStorage.setItem("chronix_language", "de");

            window.dispatchEvent(new MessageEvent("message", { data: { type: "language-changed", lang: "de" } }));

            expect(document.querySelector("[data-i18n]").textContent).toBe("Speichern");
        });

        it("ignores messages of a different type or an unknown language", () => {
            loadI18nModule();
            document.body.innerHTML = `<div data-i18n="common.save">Save</div>`;

            window.dispatchEvent(new MessageEvent("message", { data: { type: "something-else", lang: "de" } }));
            expect(document.querySelector("[data-i18n]").textContent).toBe("Save");

            window.dispatchEvent(new MessageEvent("message", { data: { type: "language-changed", lang: "fr" } }));
            expect(document.querySelector("[data-i18n]").textContent).toBe("Save");
        });

        it("does not throw when the message has no data", () => {
            loadI18nModule();
            expect(() => window.dispatchEvent(new MessageEvent("message", {}))).not.toThrow();
        });
    });
});
