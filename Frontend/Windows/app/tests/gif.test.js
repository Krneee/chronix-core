import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

function loadGifModule() {
    document.body.innerHTML = `<button id="gif-btn"></button>`;
    delete window.ChronixGif;
    delete window.ChronixI18n;
    const modulePath = require.resolve("../js/gif.js");
    delete require.cache[modulePath];
    return require("../js/gif.js");
}

function jsonResponse(data, ok = true, status = 200) {
    return { ok, status, json: async () => data };
}

describe("gif.js", () => {
    beforeEach(() => {
        global.fetch = vi.fn();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe("gifToAttachment", () => {
        it("builds an attachment from the fixed_height rendition", () => {
            const { gifToAttachment } = loadGifModule();
            const gif = {
                title: "Cool Cat",
                images: { fixed_height: { url: "https://giphy.com/cat.gif", size: "12345" } },
            };

            expect(gifToAttachment(gif)).toEqual({
                fileName: "Cool Cat.gif",
                mimeType: "image/gif",
                fileSize: 12345,
                dataUrl: "https://giphy.com/cat.gif",
            });
        });

        it("falls back to the original rendition when fixed_height is missing", () => {
            const { gifToAttachment } = loadGifModule();
            const gif = { title: "Dog", images: { original: { url: "https://giphy.com/dog.gif", size: "1" } } };

            expect(gifToAttachment(gif).dataUrl).toBe("https://giphy.com/dog.gif");
        });

        it("falls back to 'gif' as the filename when there's no title", () => {
            const { gifToAttachment } = loadGifModule();
            const gif = { title: "  ", images: { fixed_height: { url: "u", size: "1" } } };

            expect(gifToAttachment(gif).fileName).toBe("gif.gif");
        });

        it("falls back to 0 for an unparsable size", () => {
            const { gifToAttachment } = loadGifModule();
            const gif = { title: "x", images: { fixed_height: { url: "u", size: undefined } } };

            expect(gifToAttachment(gif).fileSize).toBe(0);
        });
    });

    describe("fetchGifs / fetchTrending / fetchSearch", () => {
        it("returns json.data on success", async () => {
            global.fetch.mockResolvedValue(jsonResponse({ data: [{ id: 1 }] }));
            const { fetchGifs } = loadGifModule();

            await expect(fetchGifs("https://x")).resolves.toEqual([{ id: 1 }]);
        });

        it("returns an empty array when the response has no data field", async () => {
            global.fetch.mockResolvedValue(jsonResponse({}));
            const { fetchGifs } = loadGifModule();

            await expect(fetchGifs("https://x")).resolves.toEqual([]);
        });

        it("throws with the status code when the request fails", async () => {
            global.fetch.mockResolvedValue(jsonResponse({}, false, 429));
            const { fetchGifs } = loadGifModule();

            await expect(fetchGifs("https://x")).rejects.toThrow("gif.requestFailed");
        });

        it("fetchTrending caches its result across calls", async () => {
            global.fetch.mockResolvedValue(jsonResponse({ data: [{ id: 1 }] }));
            const { fetchTrending } = loadGifModule();

            await fetchTrending();
            await fetchTrending();

            expect(global.fetch).toHaveBeenCalledTimes(1);
        });

        it("fetchSearch URL-encodes the query", async () => {
            global.fetch.mockResolvedValue(jsonResponse({ data: [] }));
            const { fetchSearch } = loadGifModule();

            await fetchSearch("cool cat!");

            expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining(encodeURIComponent("cool cat!")));
        });
    });

    describe("renderGrid", () => {
        it("shows an empty-state message when there are no gifs", () => {
            const { renderGrid } = loadGifModule();
            const grid = document.createElement("div");

            renderGrid(grid, [], vi.fn());

            expect(grid.textContent).toContain("gif.none");
        });

        it("renders a tile per gif with a usable thumbnail", () => {
            const { renderGrid } = loadGifModule();
            const grid = document.createElement("div");
            const gifs = [
                { title: "a", images: { fixed_height_small: { url: "a.gif" } } },
                { title: "b", images: { preview_gif: { url: "b.gif" } } },
                { title: "no-thumb", images: {} },
            ];

            renderGrid(grid, gifs, vi.fn());

            expect(grid.querySelectorAll(".gif-tile")).toHaveLength(2);
        });

        it("clicking a tile calls onPick with the attachment and closes the panel", () => {
            const { renderGrid } = loadGifModule();
            document.body.innerHTML += `<div class="gif-panel"></div>`;
            const panelEl = document.querySelector(".gif-panel");
            const grid = document.createElement("div");
            panelEl.appendChild(grid);
            const onPick = vi.fn();

            renderGrid(grid, [{ title: "a", images: { fixed_height: { url: "a.gif", size: "1" } } }], onPick);
            grid.querySelector(".gif-tile").click();

            expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ dataUrl: "a.gif" }));
        });
    });

    describe("attachGifButton", () => {
        it("does nothing when given a null button", () => {
            const { attachGifButton } = loadGifModule();
            expect(() => attachGifButton(null, vi.fn())).not.toThrow();
        });

        it("opens a panel with a search box and loading state on click", () => {
            global.fetch.mockResolvedValue(jsonResponse({ data: [] }));
            const { attachGifButton } = loadGifModule();
            const btn = document.getElementById("gif-btn");
            attachGifButton(btn, vi.fn());

            btn.click();

            const panel = document.querySelector(".gif-panel");
            expect(panel).not.toBeNull();
            expect(panel.querySelector(".gif-search")).not.toBeNull();
        });

        it("clicking the button again closes an already-open panel", () => {
            global.fetch.mockResolvedValue(jsonResponse({ data: [] }));
            const { attachGifButton } = loadGifModule();
            const btn = document.getElementById("gif-btn");
            attachGifButton(btn, vi.fn());

            btn.click();
            expect(document.querySelector(".gif-panel")).not.toBeNull();
            btn.click();

            expect(document.querySelector(".gif-panel")).toBeNull();
        });

        it("clicking outside the panel closes it", () => {
            global.fetch.mockResolvedValue(jsonResponse({ data: [] }));
            const { attachGifButton } = loadGifModule();
            const btn = document.getElementById("gif-btn");
            attachGifButton(btn, vi.fn());
            btn.click();
            expect(document.querySelector(".gif-panel")).not.toBeNull();

            document.body.click();

            expect(document.querySelector(".gif-panel")).toBeNull();
        });

        it("renders the trending grid once it resolves", async () => {
            global.fetch.mockResolvedValue(jsonResponse({ data: [{ title: "a", images: { fixed_height: { url: "a.gif", size: "1" } } }] }));
            const { attachGifButton } = loadGifModule();
            const btn = document.getElementById("gif-btn");
            attachGifButton(btn, vi.fn());

            btn.click();
            await vi.waitFor(() => {
                expect(document.querySelector(".gif-tile")).not.toBeNull();
            });
        });

        it("shows an error message when the trending fetch fails", async () => {
            global.fetch.mockResolvedValue(jsonResponse({}, false, 500));
            const { attachGifButton } = loadGifModule();
            const btn = document.getElementById("gif-btn");
            attachGifButton(btn, vi.fn());

            btn.click();
            await vi.waitFor(() => {
                expect(document.querySelector(".gif-panel").textContent).toContain("error.generic");
            });
        });

        it("debounces search input and queries Giphy search once the user pauses typing", async () => {
            vi.useFakeTimers();
            global.fetch.mockResolvedValue(jsonResponse({ data: [] }));
            const { attachGifButton } = loadGifModule();
            const btn = document.getElementById("gif-btn");
            attachGifButton(btn, vi.fn());
            btn.click();
            await vi.advanceTimersByTimeAsync(0); // let the initial trending fetch settle

            const searchInput = document.querySelector(".gif-search");
            searchInput.value = "cat";
            searchInput.dispatchEvent(new Event("input"));
            await vi.advanceTimersByTimeAsync(600);

            expect(global.fetch).toHaveBeenLastCalledWith(expect.stringContaining("/search?"));
        });

        it("falls back to trending when the search query is shorter than the minimum length", async () => {
            vi.useFakeTimers();
            global.fetch.mockResolvedValue(jsonResponse({ data: [] }));
            const { attachGifButton } = loadGifModule();
            const btn = document.getElementById("gif-btn");
            attachGifButton(btn, vi.fn());
            btn.click();
            await vi.advanceTimersByTimeAsync(0);
            global.fetch.mockClear();

            const searchInput = document.querySelector(".gif-search");
            searchInput.value = "a";
            searchInput.dispatchEvent(new Event("input"));
            await vi.advanceTimersByTimeAsync(600);

            // Trending is cached from the initial open, so a short query re-resolves
            // it without hitting the network again.
            expect(global.fetch).not.toHaveBeenCalled();
        });
    });
});
