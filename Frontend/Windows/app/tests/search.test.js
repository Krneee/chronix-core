import { describe, it, expect, beforeEach, vi } from "vitest";

function setupDom() {
    document.body.innerHTML = `
        <div class="search-wrap">
            <input class="search" type="text" />
        </div>
    `;
}

function loadSearchModule() {
    setupDom();
    const modulePath = require.resolve("../js/search.js");
    delete require.cache[modulePath];
    return require("../js/search.js");
}

function input() {
    return document.querySelector(".search");
}

function panel() {
    return document.querySelector(".search-results-panel");
}

function type(el, value) {
    el.value = value;
    el.dispatchEvent(new Event("input"));
}

describe("search.js", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it("does nothing (no panel) while the query is empty", () => {
        const { attach } = loadSearchModule();
        attach(input(), () => [{ label: "Server", onSelect: vi.fn() }]);

        type(input(), "   ");

        expect(panel()).toBeNull();
    });

    it("renders results returned by getResults for a non-empty query", () => {
        const { attach } = loadSearchModule();
        const getResults = vi.fn().mockReturnValue([
            { icon: "#", label: "general", sub: "My Server", onSelect: vi.fn() },
        ]);
        attach(input(), getResults);

        type(input(), "gen");

        expect(getResults).toHaveBeenCalledWith("gen");
        expect(panel().textContent).toContain("general");
        expect(panel().textContent).toContain("My Server");
    });

    it("shows a 'No results' message when getResults returns an empty array", () => {
        const { attach } = loadSearchModule();
        attach(input(), () => []);

        type(input(), "xyz");

        expect(panel().textContent).toContain("No results");
    });

    it("caps rendered results at 8 even if getResults returns more", () => {
        const { attach } = loadSearchModule();
        const many = Array.from({ length: 15 }, (_, i) => ({ label: `item-${i}`, onSelect: vi.fn() }));
        attach(input(), () => many);

        type(input(), "item");

        expect(panel().querySelectorAll(".search-result-item")).toHaveLength(8);
    });

    it("escapes HTML in result labels/sub so nothing can inject markup", () => {
        const { attach } = loadSearchModule();
        attach(input(), () => [{ label: "<img src=x onerror=alert(1)>", onSelect: vi.fn() }]);

        type(input(), "x");

        expect(panel().querySelector(".search-result-label").innerHTML).not.toContain("<img");
        expect(panel().textContent).toContain("<img src=x onerror=alert(1)>");
    });

    it("clicking a result calls onSelect, clears the input, and closes the panel", () => {
        const { attach } = loadSearchModule();
        const onSelect = vi.fn();
        attach(input(), () => [{ label: "general", onSelect }]);
        type(input(), "gen");

        panel().querySelector(".search-result-item").dispatchEvent(new MouseEvent("click", { bubbles: true }));

        expect(onSelect).toHaveBeenCalled();
        expect(input().value).toBe("");
        expect(panel()).toBeNull();
    });

    it("mousedown on a result item prevents default so the input doesn't blur first", () => {
        const { attach } = loadSearchModule();
        attach(input(), () => [{ label: "general", onSelect: vi.fn() }]);
        type(input(), "gen");

        const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
        panel().querySelector(".search-result-item").dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
    });

    it("hovering a result item makes it active", () => {
        const { attach } = loadSearchModule();
        attach(input(), () => [
            { label: "one", onSelect: vi.fn() },
            { label: "two", onSelect: vi.fn() },
        ]);
        type(input(), "t");

        const items = panel().querySelectorAll(".search-result-item");
        items[1].dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));

        expect(items[0].classList.contains("active")).toBe(false);
        expect(items[1].classList.contains("active")).toBe(true);
    });

    describe("keyboard navigation", () => {
        function keydown(el, key, extra = {}) {
            const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra });
            el.dispatchEvent(event);
            return event;
        }

        it("ArrowDown/ArrowUp move the active selection and clamp at the ends", () => {
            const { attach } = loadSearchModule();
            attach(input(), () => [
                { label: "one", onSelect: vi.fn() },
                { label: "two", onSelect: vi.fn() },
            ]);
            type(input(), "t");
            const items = () => panel().querySelectorAll(".search-result-item");

            keydown(input(), "ArrowDown");
            expect(items()[1].classList.contains("active")).toBe(true);

            keydown(input(), "ArrowDown"); // already at the last item — stays clamped
            expect(items()[1].classList.contains("active")).toBe(true);

            keydown(input(), "ArrowUp");
            expect(items()[0].classList.contains("active")).toBe(true);
        });

        it("Enter selects the currently active item", () => {
            const { attach } = loadSearchModule();
            const onSelect = vi.fn();
            attach(input(), () => [{ label: "one", onSelect }]);
            type(input(), "o");

            keydown(input(), "Enter");

            expect(onSelect).toHaveBeenCalled();
        });

        it("Escape blurs the input and closes the panel", () => {
            const { attach } = loadSearchModule();
            attach(input(), () => [{ label: "one", onSelect: vi.fn() }]);
            type(input(), "o");
            input().focus();
            expect(document.activeElement).toBe(input());

            keydown(input(), "Escape");

            expect(panel()).toBeNull();
        });

        it("ignores navigation keys when there's no open panel", () => {
            const { attach } = loadSearchModule();
            attach(input(), () => [{ label: "one", onSelect: vi.fn() }]);

            expect(() => keydown(input(), "ArrowDown")).not.toThrow();
            expect(panel()).toBeNull();
        });
    });

    it("closes the panel on blur", () => {
        const { attach } = loadSearchModule();
        attach(input(), () => [{ label: "one", onSelect: vi.fn() }]);
        type(input(), "o");
        expect(panel()).not.toBeNull();

        input().dispatchEvent(new FocusEvent("blur"));

        expect(panel()).toBeNull();
    });

    it("Ctrl+K focuses and selects the search input from anywhere on the page", () => {
        const { attach } = loadSearchModule();
        attach(input(), () => []);
        const focusSpy = vi.spyOn(input(), "focus");
        const selectSpy = vi.spyOn(input(), "select");

        const event = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true });
        window.dispatchEvent(event);

        expect(focusSpy).toHaveBeenCalled();
        expect(selectSpy).toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(true);
    });

    it("Cmd+K (metaKey) also focuses the search input", () => {
        const { attach } = loadSearchModule();
        attach(input(), () => []);
        const focusSpy = vi.spyOn(input(), "focus");

        window.dispatchEvent(new KeyboardEvent("keydown", { key: "K", metaKey: true }));

        expect(focusSpy).toHaveBeenCalled();
    });

    it("plain 'k' without a modifier does not trigger the shortcut", () => {
        const { attach } = loadSearchModule();
        attach(input(), () => []);
        const focusSpy = vi.spyOn(input(), "focus");

        window.dispatchEvent(new KeyboardEvent("keydown", { key: "k" }));

        expect(focusSpy).not.toHaveBeenCalled();
    });

    it("falls back to the input's parentElement when no .search-wrap ancestor exists", () => {
        document.body.innerHTML = `<div id="plain"><input class="search" /></div>`;
        const modulePath = require.resolve("../js/search.js");
        delete require.cache[modulePath];
        const { attach } = require("../js/search.js");
        attach(input(), () => [{ label: "one", onSelect: vi.fn() }]);

        type(input(), "o");

        expect(document.getElementById("plain").querySelector(".search-results-panel")).not.toBeNull();
    });
});
