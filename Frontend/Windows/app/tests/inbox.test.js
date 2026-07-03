import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

function loadInboxModule() {
    document.body.innerHTML = `<button id="bell-btn"></button>`;
    delete window.ChronixInbox;
    delete window.ChronixI18n;
    const modulePath = require.resolve("../js/inbox.js");
    delete require.cache[modulePath];
    return require("../js/inbox.js");
}

describe("inbox.js", () => {
    beforeEach(() => {
        global.requestAnimationFrame = (cb) => { cb(); return 0; };
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe("init", () => {
        it("does nothing when given a null button", () => {
            const { init } = loadInboxModule();
            expect(() => init(null)).not.toThrow();
        });

        it("attaches a hidden badge to the bell button", () => {
            const { init } = loadInboxModule();
            const btn = document.getElementById("bell-btn");

            init(btn);

            const badge = btn.querySelector(".inbox-badge");
            expect(badge).not.toBeNull();
            expect(badge.style.display).toBe("none");
            expect(btn.style.position).toBe("relative");
        });

        it("clicking the bell toggles the panel open and closed", () => {
            vi.useFakeTimers();
            const { init } = loadInboxModule();
            const btn = document.getElementById("bell-btn");
            init(btn);

            btn.click();
            expect(document.querySelector(".inbox-panel")).not.toBeNull();

            btn.click(); // starts the closing animation...
            expect(document.querySelector(".inbox-panel").classList.contains("open")).toBe(false);
            vi.advanceTimersByTime(180); // ...which removes the element from the DOM after 180ms

            expect(document.querySelector(".inbox-panel")).toBeNull();
        });
    });

    describe("addItem", () => {
        it("shows the badge with the unread count", () => {
            const { init, addItem } = loadInboxModule();
            const btn = document.getElementById("bell-btn");
            init(btn);

            addItem({ authorName: "Lena", label: "sent a message", time: new Date().toISOString(), onClick: vi.fn() });

            const badge = btn.querySelector(".inbox-badge");
            expect(badge.textContent).toBe("1");
            expect(badge.style.display).toBe("");
        });

        it("caps the badge at 99+", () => {
            const { init, addItem } = loadInboxModule();
            init(document.getElementById("bell-btn"));

            for (let i = 0; i < 105; i++) addItem({ authorName: "x", label: "y", time: "", onClick: vi.fn() });

            expect(document.querySelector(".inbox-badge").textContent).toBe("99+");
        });

        it("keeps only the most recent 50 items", () => {
            const { init, addItem, open } = loadInboxModule();
            init(document.getElementById("bell-btn"));

            for (let i = 0; i < 55; i++) addItem({ authorName: `user${i}`, label: "y", time: "", onClick: vi.fn() });
            open();

            expect(document.querySelectorAll(".inbox-item")).toHaveLength(50);
            // Newest first — the very last one added (user54) should be at the top.
            expect(document.querySelector(".inbox-item .inbox-sender").textContent).toBe("user54");
        });

        it("re-renders the list live when the panel is already open", () => {
            const { init, open, addItem } = loadInboxModule();
            init(document.getElementById("bell-btn"));
            open();

            addItem({ authorName: "Lena", label: "hi", time: "", onClick: vi.fn() });

            expect(document.querySelector(".inbox-item").textContent).toContain("Lena");
        });

        it("does not throw when no badge/bell was ever initialized", () => {
            const { addItem } = loadInboxModule();
            expect(() => addItem({ authorName: "x", label: "y", time: "", onClick: vi.fn() })).not.toThrow();
        });
    });

    describe("open/close", () => {
        it("resets the unread badge on open", () => {
            const { init, addItem, open } = loadInboxModule();
            const btn = document.getElementById("bell-btn");
            init(btn);
            addItem({ authorName: "x", label: "y", time: "", onClick: vi.fn() });

            open();

            expect(btn.querySelector(".inbox-badge").style.display).toBe("none");
        });

        it("positions the panel relative to the bell button", () => {
            const { init, open } = loadInboxModule();
            const btn = document.getElementById("bell-btn");
            init(btn);
            btn.getBoundingClientRect = () => ({ bottom: 40, right: 100 });

            open();

            const panel = document.querySelector(".inbox-panel");
            expect(panel.style.top).toBe("48px");
        });

        it("close removes the panel from the DOM after the closing animation", () => {
            vi.useFakeTimers();
            const { init, open, close } = loadInboxModule();
            init(document.getElementById("bell-btn"));
            open();

            close();
            expect(document.querySelector(".inbox-panel").classList.contains("open")).toBe(false);
            vi.advanceTimersByTime(180);

            expect(document.querySelector(".inbox-panel")).toBeNull();
        });

        it("close is a no-op when the panel isn't open", () => {
            const { close } = loadInboxModule();
            expect(() => close()).not.toThrow();
        });

        it("the header's close button closes the panel", () => {
            const { init, open } = loadInboxModule();
            init(document.getElementById("bell-btn"));
            open();

            document.querySelector(".inbox-close-btn").click();

            expect(document.querySelector(".inbox-panel").classList.contains("open")).toBe(false);
        });

        it("the header's clear button clears all items", () => {
            const { init, open, addItem } = loadInboxModule();
            init(document.getElementById("bell-btn"));
            addItem({ authorName: "x", label: "y", time: "", onClick: vi.fn() });
            open();

            document.querySelector(".inbox-clear-btn").click();

            expect(document.querySelector(".inbox-empty")).not.toBeNull();
        });

        it("clicking outside the panel and bell closes it", () => {
            const { init, open } = loadInboxModule();
            init(document.getElementById("bell-btn"));
            open();

            document.body.click();

            expect(document.querySelector(".inbox-panel").classList.contains("open")).toBe(false);
        });

        it("clicking inside the panel does not close it", () => {
            const { init, open } = loadInboxModule();
            init(document.getElementById("bell-btn"));
            open();

            document.querySelector(".inbox-panel").click();

            expect(document.querySelector(".inbox-panel").classList.contains("open")).toBe(true);
        });
    });

    describe("renderList / clicking an item", () => {
        it("shows an empty state when there are no items", () => {
            const { init, open } = loadInboxModule();
            init(document.getElementById("bell-btn"));

            open();

            expect(document.querySelector(".inbox-empty").textContent).toBe("inbox.empty");
        });

        it("escapes HTML in author names/labels", () => {
            const { init, addItem, open } = loadInboxModule();
            init(document.getElementById("bell-btn"));
            addItem({ authorName: "<b>hax</b>", label: "y", time: "", onClick: vi.fn() });

            open();

            expect(document.querySelector(".inbox-sender").innerHTML).not.toContain("<b>");
            expect(document.querySelector(".inbox-sender").textContent).toBe("<b>hax</b>");
        });

        it("clicking an item closes the panel and invokes its onClick", () => {
            const { init, addItem, open } = loadInboxModule();
            init(document.getElementById("bell-btn"));
            const onClick = vi.fn();
            addItem({ authorName: "Lena", label: "hi", time: "", onClick });
            open();

            document.querySelector(".inbox-item").click();

            expect(onClick).toHaveBeenCalled();
            expect(document.querySelector(".inbox-panel").classList.contains("open")).toBe(false);
        });
    });

    describe("formatTime", () => {
        it("returns an empty string for a falsy timestamp", () => {
            const { formatTime } = loadInboxModule();
            expect(formatTime(null)).toBe("");
            expect(formatTime("")).toBe("");
        });

        it("returns an empty string for an invalid date", () => {
            const { formatTime } = loadInboxModule();
            expect(formatTime("not-a-date")).toBe("");
        });

        it("says 'just now' for timestamps under a minute old", () => {
            const { formatTime } = loadInboxModule();
            expect(formatTime(new Date(Date.now() - 5000).toISOString())).toBe("time.justNow");
        });

        it("says 'X min ago' for timestamps under an hour old", () => {
            const { formatTime } = loadInboxModule();
            expect(formatTime(new Date(Date.now() - 5 * 60_000).toISOString())).toBe("time.minutesAgo");
        });

        it("formats same-day timestamps with the time of day", () => {
            const { formatTime } = loadInboxModule();
            const iso = new Date(Date.now() - 3 * 3_600_000).toISOString();
            expect(formatTime(iso)).toMatch(/\d/);
        });

        it("formats older timestamps as a date", () => {
            const { formatTime } = loadInboxModule();
            const iso = new Date(Date.now() - 3 * 86_400_000).toISOString();
            expect(formatTime(iso)).toMatch(/\d/);
        });

        it("uses the German locale when ChronixI18n is set to 'de'", () => {
            const { formatTime } = loadInboxModule();
            window.ChronixI18n = { get: () => "de", t: (k) => k };
            const spy = vi.spyOn(Date.prototype, "toLocaleTimeString");
            formatTime(new Date(Date.now() - 3 * 3_600_000).toISOString());
            expect(spy).toHaveBeenCalledWith("de-DE", expect.anything());
            spy.mockRestore();
        });
    });

    describe("esc", () => {
        it("escapes HTML special characters", () => {
            const { esc } = loadInboxModule();
            expect(esc('<script>alert("x")</script>')).not.toContain("<script>");
        });

        it("treats null/undefined as an empty string", () => {
            const { esc } = loadInboxModule();
            expect(esc(null)).toBe("");
            expect(esc(undefined)).toBe("");
        });
    });
});
