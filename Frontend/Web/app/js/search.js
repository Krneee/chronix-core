// Topbar quick search — Discord-style "quick switcher". Filters whatever the
// host page passes in (servers, channels, DMs, ...) client-side; there's no
// backend search endpoint yet, so this only ever searches already-loaded data.
// Shared between index.html and directmessages.html since both have the same
// search input in their topbar.
(function () {
    function escapeHtml(value) {
        const div = document.createElement("div");
        div.textContent = value ?? "";
        return div.innerHTML;
    }

    // getResults(query) => [{ icon, label, sub, onSelect }]
    function attach(input, getResults) {
        const wrap = input.closest(".search-wrap") || input.parentElement;
        let panel = null;
        let items = [];
        let activeIndex = -1;

        function closePanel() {
            if (panel) panel.remove();
            panel = null;
            items = [];
            activeIndex = -1;
        }

        function setActive(i) {
            activeIndex = i;
            panel.querySelectorAll(".search-result-item").forEach((el) => {
                el.classList.toggle("active", parseInt(el.dataset.index, 10) === i);
            });
        }

        function select(i) {
            const item = items[i];
            if (!item) return;
            closePanel();
            input.value = "";
            input.blur();
            item.onSelect();
        }

        function renderPanel(results) {
            if (!panel) {
                panel = document.createElement("div");
                panel.className = "search-results-panel";
                wrap.appendChild(panel);
            }
            items = results;
            activeIndex = results.length ? 0 : -1;
            panel.innerHTML = results.length
                ? results.map((r, i) => `
                    <div class="search-result-item${i === 0 ? " active" : ""}" data-index="${i}">
                        <div class="search-result-icon">${r.icon || ""}</div>
                        <div class="search-result-text">
                            <div class="search-result-label">${escapeHtml(r.label)}</div>
                            ${r.sub ? `<div class="search-result-sub">${escapeHtml(r.sub)}</div>` : ""}
                        </div>
                    </div>
                `).join("")
                : `<div class="search-result-empty">No results</div>`;

            panel.querySelectorAll(".search-result-item").forEach((el) => {
                const i = parseInt(el.dataset.index, 10);
                el.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus on input so blur doesn't fire first
                el.addEventListener("mouseenter", () => setActive(i));
                el.addEventListener("click", () => select(i));
            });
        }

        input.addEventListener("input", () => {
            const q = input.value.trim();
            if (!q) { closePanel(); return; }
            renderPanel(getResults(q).slice(0, 8));
        });

        input.addEventListener("keydown", (e) => {
            if (!panel || !items.length) return;
            if (e.key === "ArrowDown") { e.preventDefault(); setActive(Math.min(activeIndex + 1, items.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive(Math.max(activeIndex - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); select(activeIndex); }
            else if (e.key === "Escape") { input.blur(); closePanel(); }
        });

        input.addEventListener("blur", () => closePanel());

        // Ctrl/Cmd+K focuses the search box from anywhere on the page.
        window.addEventListener("keydown", (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                input.focus();
                input.select();
            }
        });
    }

    window.ChronixSearch = { attach };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = { attach };
    }
})();
