// @-mention support for server channels: an autocomplete popup while typing
// "@name", plus safe highlighting of mentions in rendered messages.
//
// Standalone module exposing window.ChronixMentions:
//   attachAutocomplete({ input, getMembers })  → wires the popup to a text input
//   renderText(container, content, members)     → fills `container` with the
//        message text, wrapping known @mentions in a highlighted span (the text
//        is added as DOM nodes, never innerHTML, so it stays injection-safe).
//
// A "member" is either { user: { id, username, displayName, avatarUrl } } (as
// returned by the members API) or a plain user object; both are accepted.
(function () {
    if (window.ChronixMentions) return;

    // Usernames are space-free; allow word chars plus . _ - so we don't swallow
    // following punctuation/spaces into the mention token.
    const NAME_CHARS = "A-Za-z0-9_.\\-";
    const TOKEN_RE = new RegExp(`@([${NAME_CHARS}]*)$`);       // the @token left of the caret
    const MENTION_RE = new RegExp(`@([${NAME_CHARS}]+)`, "g"); // all @mentions in a message
    const MAX_RESULTS = 8;

    function injectStyles() {
        if (document.getElementById("chronix-mention-styles")) return;
        const style = document.createElement("style");
        style.id = "chronix-mention-styles";
        style.textContent = `
            .chronix-mention {
                background: rgba(88, 101, 242, 0.25);
                color: #c9d0ff;
                border-radius: 4px;
                padding: 0 3px;
                font-weight: 500;
            }
            .chronix-mention.me { background: rgba(250, 200, 60, 0.28); color: #ffe28a; }
            #chronix-mention-popup {
                position: fixed;
                z-index: 4500;
                min-width: 220px;
                max-width: 320px;
                max-height: 260px;
                overflow-y: auto;
                background: #1f2233;
                border: 1px solid #3a3f55;
                border-radius: 10px;
                box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
                padding: 6px;
                display: none;
            }
            .chronix-mention-item {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 6px 8px;
                border-radius: 6px;
                cursor: pointer;
                color: #fff;
                font-size: 13px;
            }
            .chronix-mention-item.active,
            .chronix-mention-item:hover { background: #2f3450; }
            .chronix-mention-item .cm-avatar {
                flex: 0 0 auto;
                width: 26px; height: 26px;
                border-radius: 50%;
                background: #5865f2;
                background-size: cover; background-position: center;
                display: flex; align-items: center; justify-content: center;
                font-size: 12px; font-weight: 600;
            }
            .chronix-mention-item .cm-name { font-weight: 600; }
            .chronix-mention-item .cm-handle { color: #8a93a6; margin-left: 4px; font-weight: 400; }
        `;
        document.head.appendChild(style);
    }

    function currentUserId() {
        try { return (JSON.parse(localStorage.getItem("chronix_user") || "null") || {}).id ?? null; }
        catch (_) { return null; }
    }

    function asUser(member) {
        return member && member.user ? member.user : member;
    }

    function initials(name) {
        return (name || "?").slice(0, 1).toUpperCase();
    }

    // ── Rendering: highlight @mentions inside a message ─────────────────────────
    function renderText(container, content, members) {
        container.textContent = "";
        const map = {};
        (members || []).forEach((m) => {
            const u = asUser(m);
            if (u && u.username) map[u.username.toLowerCase()] = u;
        });
        const meId = currentUserId();

        let last = 0;
        let match;
        MENTION_RE.lastIndex = 0;
        while ((match = MENTION_RE.exec(content)) !== null) {
            const [full, name] = match;
            const user = map[name.toLowerCase()];
            if (match.index > last) {
                container.appendChild(document.createTextNode(content.slice(last, match.index)));
            }
            if (user) {
                const span = document.createElement("span");
                span.className = "chronix-mention" + (meId != null && user.id === meId ? " me" : "");
                span.textContent = "@" + (user.displayName || user.username);
                span.title = "@" + user.username;
                container.appendChild(span);
            } else {
                // Unknown handle — leave it as plain text so we never highlight
                // something that isn't actually a member.
                container.appendChild(document.createTextNode(full));
            }
            last = match.index + full.length;
        }
        if (last < content.length) {
            container.appendChild(document.createTextNode(content.slice(last)));
        }
    }

    // ── Autocomplete popup ──────────────────────────────────────────────────────
    function attachAutocomplete({ input, getMembers }) {
        if (!input) return;
        injectStyles();

        const popup = document.createElement("div");
        popup.id = "chronix-mention-popup";
        document.body.appendChild(popup);

        let matches = [];
        let activeIndex = 0;
        let tokenStart = -1; // index of the "@" currently being completed
        let open = false;

        function close() {
            open = false;
            popup.style.display = "none";
            matches = [];
            tokenStart = -1;
        }

        function position() {
            const r = input.getBoundingClientRect();
            popup.style.left = `${r.left}px`;
            popup.style.bottom = `${window.innerHeight - r.top + 6}px`;
            popup.style.minWidth = `${Math.min(320, Math.max(220, r.width))}px`;
        }

        function render() {
            popup.textContent = "";
            matches.forEach((u, i) => {
                const item = document.createElement("div");
                item.className = "chronix-mention-item" + (i === activeIndex ? " active" : "");
                const name = u.displayName || u.username;

                const avatar = document.createElement("div");
                avatar.className = "cm-avatar";
                if (u.avatarUrl) avatar.style.backgroundImage = `url("${u.avatarUrl}")`;
                else avatar.textContent = initials(name);

                const label = document.createElement("div");
                const nameEl = document.createElement("span");
                nameEl.className = "cm-name";
                nameEl.textContent = name;
                const handle = document.createElement("span");
                handle.className = "cm-handle";
                handle.textContent = "@" + u.username;
                label.appendChild(nameEl);
                label.appendChild(handle);

                item.appendChild(avatar);
                item.appendChild(label);
                // mousedown (not click) so it fires before the input's blur.
                item.addEventListener("mousedown", (e) => { e.preventDefault(); accept(u); });
                popup.appendChild(item);
            });
            popup.style.display = "block";
            position();
        }

        function refresh() {
            const caret = input.selectionStart ?? input.value.length;
            const left = input.value.slice(0, caret);
            const m = left.match(TOKEN_RE);
            if (!m) { close(); return; }

            tokenStart = caret - m[0].length; // position of the "@"
            const query = m[1].toLowerCase();
            const members = (getMembers ? getMembers() : []) || [];
            const seen = new Set();
            matches = [];
            for (const member of members) {
                const u = asUser(member);
                if (!u || !u.username || seen.has(u.id)) continue;
                const uname = u.username.toLowerCase();
                const dname = (u.displayName || "").toLowerCase();
                if (!query || uname.startsWith(query) || uname.includes(query) || dname.includes(query)) {
                    seen.add(u.id);
                    matches.push(u);
                    if (matches.length >= MAX_RESULTS) break;
                }
            }
            if (!matches.length) { close(); return; }
            activeIndex = 0;
            open = true;
            render();
        }

        function accept(user) {
            const u = user || matches[activeIndex];
            if (!u) return;
            const caret = input.selectionStart ?? input.value.length;
            const before = input.value.slice(0, tokenStart);
            const after = input.value.slice(caret);
            const insert = "@" + u.username + " ";
            input.value = before + insert + after;
            const newCaret = before.length + insert.length;
            input.setSelectionRange(newCaret, newCaret);
            input.focus();
            close();
        }

        function move(delta) {
            if (!matches.length) return;
            activeIndex = (activeIndex + delta + matches.length) % matches.length;
            render();
        }

        input.addEventListener("input", refresh);
        input.addEventListener("blur", () => setTimeout(close, 120));

        // Capture-phase on document so we intercept Enter/Tab/Arrows BEFORE the
        // input's own "Enter = send" handler (stopPropagation keeps it from firing).
        document.addEventListener("keydown", (e) => {
            if (!open || e.target !== input) return;
            switch (e.key) {
                case "ArrowDown": e.preventDefault(); e.stopPropagation(); move(1); break;
                case "ArrowUp":   e.preventDefault(); e.stopPropagation(); move(-1); break;
                case "Enter":
                case "Tab":       e.preventDefault(); e.stopPropagation(); accept(); break;
                case "Escape":    e.preventDefault(); e.stopPropagation(); close(); break;
            }
        }, true);

        window.addEventListener("resize", () => { if (open) position(); });
    }

    window.ChronixMentions = { attachAutocomplete, renderText };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = { attachAutocomplete, renderText, asUser, initials, currentUserId, MAX_RESULTS };
    }
})();
