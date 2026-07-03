// GIF picker backed by the Giphy API: search/trending grid wired to the "GIF"
// composer button. Picking a GIF hands back an attachment-shaped object
// pointing at Giphy's CDN — it flows through the same staging/send pipeline as
// regular file attachments, since the backend just stores whatever URL string
// it's given as the attachment's FileUrl (see MessagesController.SendMessage).
//
// Exposes window.ChronixGif. Used by both the server view and the DM view.
(function () {
    if (window.ChronixGif) return;

    // Giphy's own SDKs embed the key client-side the same way — it's a
    // rate-limited "beta" key, not a private secret. Regenerate at
    // developers.giphy.com if it's ever abused.
    const GIPHY_API_KEY = "bMlJLMFwd9nrGcwWypeEuxTCSdgUv1Hy";
    const GIPHY_BASE = "https://api.giphy.com/v1/gifs";
    const RATING = "pg-13";
    const SEARCH_DEBOUNCE_MS = 600; // the beta key's hourly limit is low — don't fetch per keystroke
    const MIN_SEARCH_LENGTH = 2;

    let panel = null;
    let searchDebounce = null;
    let trendingCache = null; // avoid re-spending a request just to reopen the picker

    function t(key, vars) {
        return window.ChronixI18n ? ChronixI18n.t(key, vars) : key;
    }

    function closePanel() {
        if (panel) { panel.remove(); panel = null; }
        clearTimeout(searchDebounce);
    }
    document.addEventListener("click", (e) => {
        if (panel && !panel.contains(e.target) && e.target !== panel._anchor) closePanel();
    });

    async function fetchGifs(url) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(t("gif.requestFailed", { status: res.status }));
        const json = await res.json();
        return json.data || [];
    }

    function fetchTrending() {
        if (trendingCache) return Promise.resolve(trendingCache);
        return fetchGifs(`${GIPHY_BASE}/trending?api_key=${GIPHY_API_KEY}&limit=24&rating=${RATING}`)
            .then((gifs) => { trendingCache = gifs; return gifs; });
    }

    function fetchSearch(query) {
        return fetchGifs(`${GIPHY_BASE}/search?api_key=${GIPHY_API_KEY}&q=${encodeURIComponent(query)}&limit=24&rating=${RATING}`);
    }

    // Reuses the exact { fileName, mimeType, fileSize, dataUrl } shape regular
    // attachments use — "dataUrl" just happens to be a real https:// URL here.
    function gifToAttachment(gif) {
        const rendition = gif.images.fixed_height || gif.images.original;
        const title = (gif.title || "").trim() || "gif";
        return {
            fileName: `${title}.gif`,
            mimeType: "image/gif",
            fileSize: parseInt(rendition.size, 10) || 0,
            dataUrl: rendition.url,
        };
    }

    function renderGrid(gridEl, gifs, onPick) {
        gridEl.innerHTML = "";
        if (!gifs.length) {
            gridEl.innerHTML = `<div class="gif-empty">${t("gif.none")}</div>`;
            return;
        }
        gifs.forEach((gif) => {
            const thumb = gif.images.fixed_height_small || gif.images.preview_gif || gif.images.fixed_height;
            if (!thumb || !thumb.url) return;
            const tile = document.createElement("img");
            tile.className = "gif-tile";
            tile.src = thumb.url;
            tile.alt = gif.title || "";
            tile.title = gif.title || "";
            tile.loading = "lazy";
            tile.addEventListener("click", () => {
                onPick(gifToAttachment(gif));
                closePanel();
            });
            gridEl.appendChild(tile);
        });
    }

    // Wire a "GIF" button: clicking opens a search + trending grid panel;
    // picking a tile calls onPick(attachment) and closes the panel.
    function attachGifButton(button, onPick) {
        if (!button) return;
        button.addEventListener("click", (e) => {
            e.stopPropagation();
            if (panel) { closePanel(); return; }

            panel = document.createElement("div");
            panel.className = "gif-panel";
            panel._anchor = button;
            panel.innerHTML = `
                <input class="gif-search" type="text" placeholder="${t("gif.searchPlaceholder")}" />
                <div class="gif-grid"><div class="gif-empty">${t("common.loading")}</div></div>
            `;
            document.body.appendChild(panel);

            const r = button.getBoundingClientRect();
            const pw = panel.offsetWidth || 300;
            const ph = panel.offsetHeight || 340;
            panel.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - pw - 8))}px`;
            panel.style.top = `${Math.max(8, r.top - ph - 8)}px`;

            const gridEl = panel.querySelector(".gif-grid");
            const searchEl = panel.querySelector(".gif-search");
            searchEl.focus();

            fetchTrending()
                .then((gifs) => { if (panel) renderGrid(gridEl, gifs, onPick); })
                .catch((err) => { if (panel) gridEl.innerHTML = `<div class="gif-empty">${t("error.generic", { message: err.message })}</div>`; });

            searchEl.addEventListener("input", () => {
                clearTimeout(searchDebounce);
                const query = searchEl.value.trim();
                searchDebounce = setTimeout(() => {
                    const request = query.length >= MIN_SEARCH_LENGTH ? fetchSearch(query) : fetchTrending();
                    request
                        .then((gifs) => { if (panel) renderGrid(gridEl, gifs, onPick); })
                        .catch((err) => { if (panel) gridEl.innerHTML = `<div class="gif-empty">${t("error.generic", { message: err.message })}</div>`; });
                }, SEARCH_DEBOUNCE_MS);
            });
        });
    }

    window.ChronixGif = { attachGifButton };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = {
            attachGifButton, gifToAttachment, fetchGifs, fetchTrending, fetchSearch, renderGrid, closePanel,
            SEARCH_DEBOUNCE_MS, MIN_SEARCH_LENGTH,
        };
    }
})();
