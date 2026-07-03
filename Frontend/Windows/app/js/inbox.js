(function () {
    if (window.ChronixInbox) return;

    const MAX_ITEMS = 50;
    let items = [];
    let unread = 0;
    let panelEl = null;
    let bellBtn = null;
    let badgeEl = null;

    function t(key, vars) {
        return window.ChronixI18n ? ChronixI18n.t(key, vars) : key;
    }

    function init(btn) {
        bellBtn = btn;
        if (!btn) return;
        btn.style.position = "relative";

        badgeEl = document.createElement("span");
        badgeEl.className = "inbox-badge";
        badgeEl.style.display = "none";
        btn.appendChild(badgeEl);

        btn.addEventListener("click", toggle);
        document.addEventListener("click", (e) => {
            if (panelEl && !panelEl.contains(e.target) && !btn.contains(e.target)) close();
        });
    }

    function addItem(item) {
        // item: { authorName, label, time, onClick }
        items.unshift(item);
        if (items.length > MAX_ITEMS) items.pop();
        unread++;
        if (badgeEl) {
            badgeEl.textContent = unread > 99 ? "99+" : String(unread);
            badgeEl.style.display = "";
        }
        if (panelEl) renderList();
    }

    function toggle() {
        if (panelEl) { close(); return; }
        open();
    }

    function formatTime(iso) {
        if (!iso) return "";
        const d = new Date(iso);
        if (isNaN(d)) return "";
        const now = new Date();
        const diff = now - d;
        const locale = window.ChronixI18n && ChronixI18n.get() === "de" ? "de-DE" : "en-US";
        if (diff < 60_000) return t("time.justNow");
        if (diff < 3_600_000) return t("time.minutesAgo", { n: Math.floor(diff / 60_000) });
        if (diff < 86_400_000) return d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
        return d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit" });
    }

    function esc(v) {
        const d = document.createElement("div");
        d.textContent = v ?? "";
        return d.innerHTML;
    }

    function renderList() {
        const list = panelEl && panelEl.querySelector(".inbox-list");
        if (!list) return;
        list.innerHTML = "";
        if (items.length === 0) {
            list.innerHTML = `<div class="inbox-empty">${t("inbox.empty")}</div>`;
            return;
        }
        items.forEach((item) => {
            const row = document.createElement("div");
            row.className = "inbox-item";
            row.innerHTML = `
                <div class="inbox-item-main">
                    <div class="inbox-sender">${esc(item.authorName)}</div>
                    <div class="inbox-sub">${esc(item.label)}</div>
                </div>
                <div class="inbox-item-meta">
                    <div class="inbox-time">${formatTime(item.time)}</div>
                    <div class="inbox-hint">${t("inbox.tapToView")}</div>
                </div>
            `;
            row.addEventListener("click", () => { close(); item.onClick(); });
            list.appendChild(row);
        });
    }

    function clearAll() {
        items = [];
        unread = 0;
        if (badgeEl) badgeEl.style.display = "none";
        renderList();
    }

    function open() {
        unread = 0;
        if (badgeEl) badgeEl.style.display = "none";

        panelEl = document.createElement("div");
        panelEl.className = "inbox-panel";

        const header = document.createElement("div");
        header.className = "inbox-header";
        header.innerHTML = `
            <span>${t("nav.notifications")}</span>
            <div class="inbox-header-actions">
                <button class="inbox-clear-btn">${t("inbox.clear")}</button>
                <button class="inbox-close-btn"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg></button>
            </div>`;
        header.querySelector(".inbox-close-btn").addEventListener("click", close);
        header.querySelector(".inbox-clear-btn").addEventListener("click", clearAll);
        panelEl.appendChild(header);

        const list = document.createElement("div");
        list.className = "inbox-list";
        panelEl.appendChild(list);

        document.body.appendChild(panelEl);
        renderList();

        if (bellBtn) {
            const r = bellBtn.getBoundingClientRect();
            panelEl.style.top = `${r.bottom + 8}px`;
            panelEl.style.right = `${window.innerWidth - r.right}px`;
        }

        requestAnimationFrame(() => panelEl.classList.add("open"));
    }

    function close() {
        if (!panelEl) return;
        panelEl.classList.remove("open");
        const el = panelEl;
        panelEl = null;
        setTimeout(() => el.remove(), 180);
    }

    window.ChronixInbox = { init, addItem, open, close, clearAll };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = { init, addItem, open, close, clearAll, toggle, formatTime, esc };
    }
})();
