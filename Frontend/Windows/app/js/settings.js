// ── Keep presence alive while the settings page is open ──────────────────────
// Navigating here from the main window tears down that page's hub connection,
// which would otherwise drop the user to Offline. We hold our own connection so
// the user keeps showing their real status (Online/Away/Busy) the whole time.
(function keepPresenceAlive() {
    if (typeof signalR === "undefined") return;

    const HUB_URL = API_BASE_URL.replace(/\/api$/, "") + "/hubs/chat";
    const conn = new signalR.HubConnectionBuilder()
        .withUrl(HUB_URL, { accessTokenFactory: () => localStorage.getItem("chronix_token") })
        .withAutomaticReconnect()
        .build();

    // Mirror presence updates for ourselves back into storage so the rest of the
    // app stays in sync when we navigate back out of settings.
    conn.on("PresenceChanged", ({ userId, status }) => {
        const me = JSON.parse(localStorage.getItem("chronix_user") || "null");
        if (me && me.id === userId) localStorage.setItem("chronix_user", JSON.stringify({ ...me, status }));
    });

    conn.start()
        .then(() => {
            // Re-assert the status the user actually had, in case the connect was
            // treated as a fresh "came online" and overwrote a manual Busy/Offline.
            const me = JSON.parse(localStorage.getItem("chronix_user") || "null");
            const status = me && typeof me.status === "number" ? me.status : 1; // default Online
            return conn.invoke("UpdatePresence", status);
        })
        .catch(() => { /* offline; presence will sync on reconnect */ });
})();

document.querySelectorAll(".settings-nav-item[data-panel]").forEach((item) => {
    item.addEventListener("click", () => {
        const panel = item.dataset.panel;

        document.querySelectorAll(".settings-nav-item[data-panel]").forEach((el) => {
            el.classList.toggle("active", el === item);
        });

        document.querySelectorAll(".settings-panel").forEach((el) => {
            el.classList.toggle("active", el.dataset.panel === panel);
        });
    });
});

// ── Theme switcher (same 6 palettes as the mobile app, see js/theme.js) ─────
(function wireThemeCards() {
    const container = document.getElementById("theme-options");
    if (!container || !window.ChronixTheme) return;

    const active = ChronixTheme.get();

    container.innerHTML = ChronixTheme.THEMES.map(({ key, label }) => `
        <div class="theme-card${key === active ? " active" : ""}" data-theme-key="${key}">
            <div class="theme-swatch" data-theme="${key}">
                <span class="theme-swatch-dot start"></span>
                <span class="theme-swatch-dot end"></span>
            </div>
            ${label}
        </div>
    `).join("");

    container.querySelectorAll(".theme-card").forEach((card) => {
        card.addEventListener("click", () => {
            const key = card.dataset.themeKey;
            ChronixTheme.set(key);
            container.querySelectorAll(".theme-card").forEach((el) => el.classList.toggle("active", el === card));
        });
    });
})();

// ── Language switcher (English / German, see js/i18n.js) ────────────────────
(function wireLanguageSelect() {
    const select = document.getElementById("language-select");
    if (!select || !window.ChronixI18n) return;

    select.value = ChronixI18n.get();
    select.addEventListener("change", () => ChronixI18n.set(select.value));
})();

// ── Notification preferences ─────────────────────────────────────────────────
// Read by notifications.js (desktop/sound) and renderer.js's maybeNotify()
// (mentionsOnly) via window.chronixNotificationPrefs / the same localStorage key.
// Not loaded here since settings.html never shows a toast itself.
(function wireNotificationPrefs() {
    const PREFS_KEY = "chronix_notification_prefs";
    const DEFAULT_PREFS = { desktop: true, sound: true, mentionsOnly: false };

    function getPrefs() {
        try {
            return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") };
        } catch (_) {
            return { ...DEFAULT_PREFS };
        }
    }

    function savePrefs(prefs) {
        localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    }

    const desktopToggle = document.getElementById("notif-desktop-toggle");
    const soundToggle = document.getElementById("notif-sound-toggle");
    const mentionsToggle = document.getElementById("notif-mentions-toggle");
    if (!desktopToggle || !soundToggle || !mentionsToggle) return;

    const prefs = getPrefs();
    desktopToggle.checked = prefs.desktop;
    soundToggle.checked = prefs.sound;
    mentionsToggle.checked = prefs.mentionsOnly;

    function bind(toggle, key) {
        toggle.addEventListener("change", () => {
            const current = getPrefs();
            current[key] = toggle.checked;
            savePrefs(current);
        });
    }

    bind(desktopToggle, "desktop");
    bind(soundToggle, "sound");
    bind(mentionsToggle, "mentionsOnly");
})();

function goToLogin() {
    localStorage.removeItem("chronix_token");
    localStorage.removeItem("chronix_user");
    if (window.parent !== window) {
        window.parent.postMessage({ type: 'logout' }, '*');
    } else {
        window.location.href = "../login/login.html";
    }
}

document.getElementById("logout-btn").addEventListener("click", goToLogin);

// Whoever opened Settings (server view or DM view) stores this before navigating
// here, so closing returns to the right place instead of always the server view.
function closeSettings() {
    if (window.parent !== window) {
        const returnUrl = sessionStorage.getItem("chronix_settings_return") || "index.html";
        window.parent.postMessage({ type: 'navigate', url: returnUrl }, '*');
    } else {
        window.history.back();
    }
}

document.getElementById("close-settings").addEventListener("click", closeSettings);

window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    closeSettings();
});

// ── Profile picture ──────────────────────────────────────────────────────────

function getStoredUser() {
    return JSON.parse(localStorage.getItem("chronix_user") || "null");
}

function avatarInitials(name) {
    return (name || "?").slice(0, 1).toUpperCase();
}

function renderAccountAvatar(user) {
    const el = document.getElementById("account-avatar");
    if (!el || !user) return;
    if (user.avatarUrl) {
        el.style.backgroundImage = `url("${user.avatarUrl}")`;
        el.style.backgroundSize = "cover";
        el.style.backgroundPosition = "center";
        el.textContent = "";
    } else {
        el.style.backgroundImage = "";
        el.textContent = avatarInitials(user.displayName || user.username);
    }
}

// Reads an image file and scales it down to a small data URL.
function imageFileToDataUrl(file, maxSize = 128) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const img = new Image();
            img.onload = () => {
                const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
                const w = Math.max(1, Math.round(img.width * scale));
                const h = Math.max(1, Math.round(img.height * scale));
                const canvas = document.createElement("canvas");
                canvas.width = w;
                canvas.height = h;
                canvas.getContext("2d").drawImage(img, 0, 0, w, h);
                resolve(canvas.toDataURL("image/jpeg", 0.85));
            };
            img.onerror = reject;
            img.src = reader.result;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

// ── Current user state ───────────────────────────────────────────────────────
// Every field on this page is driven by `currentUser` — nothing here is
// hardcoded. It's seeded from localStorage for an instant paint, then refreshed
// from the API so pronouns/about-me/email (not present in the login response
// cache) show up too.

let currentUser = null;

function maskEmail(email) {
    const at = email.indexOf("@");
    if (at <= 0) return email;
    const name = email.slice(0, at);
    const domain = email.slice(at);
    return `${name.slice(0, 1)}${"•".repeat(Math.max(name.length - 1, 3))}${domain}`;
}

function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}

function applyUser(user) {
    currentUser = user;
    localStorage.setItem("chronix_user", JSON.stringify(user));

    setText("account-name", user.displayName || user.username);
    setText("account-tag", `@${user.username}`);
    renderAccountAvatar(user);

    setText("username-value", user.username);
    setText("email-value", user.email ? maskEmail(user.email) : "");

    const displayNameInput = document.getElementById("display-name-input");
    if (displayNameInput) displayNameInput.value = user.displayName || "";
    const pronounsInput = document.getElementById("pronouns-input");
    if (pronounsInput) pronounsInput.value = user.pronouns || "";
    const aboutMeInput = document.getElementById("about-me-input");
    if (aboutMeInput) aboutMeInput.value = user.aboutMe || "";
}

// Turns a `.settings-field-value` into an inline text input with Save/Cancel
// buttons, so Username/Email edits happen without a separate modal system.
function wireInlineEdit({ valueId, buttonId, inputType = "text", getInitialValue, onSave }) {
    const valueEl = document.getElementById(valueId);
    const editBtn = document.getElementById(buttonId);
    if (!valueEl || !editBtn) return;

    let editing = false;

    editBtn.addEventListener("click", () => {
        if (editing) return;
        editing = true;
        editBtn.style.display = "none";

        const original = valueEl.textContent;
        valueEl.innerHTML = "";

        const wrap = document.createElement("div");
        wrap.style.cssText = "display:flex; flex-wrap:wrap; gap:8px; width:100%; align-items:center;";

        const input = document.createElement("input");
        input.type = inputType;
        input.className = "settings-input";
        input.style.width = "auto";
        input.style.flex = "1";
        input.value = getInitialValue();

        const saveBtn = document.createElement("button");
        saveBtn.className = "btn-primary";
        saveBtn.textContent = "Save";

        const cancelBtn = document.createElement("button");
        cancelBtn.className = "btn-secondary";
        cancelBtn.textContent = "Cancel";

        const statusEl = document.createElement("div");
        statusEl.style.cssText = "font-size:12px; color:#ff8080; width:100%;";

        wrap.append(input, saveBtn, cancelBtn, statusEl);
        valueEl.appendChild(wrap);
        input.focus();

        function endEdit(finalText) {
            editing = false;
            valueEl.innerHTML = "";
            valueEl.textContent = finalText;
            editBtn.style.display = "";
        }

        cancelBtn.addEventListener("click", () => endEdit(original));
        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") saveBtn.click();
            if (e.key === "Escape") cancelBtn.click();
        });

        saveBtn.addEventListener("click", async () => {
            statusEl.textContent = "";
            saveBtn.disabled = true;
            try {
                const finalText = await onSave(input.value.trim());
                endEdit(finalText);
            } catch (err) {
                statusEl.textContent = err.message || "Could not save.";
                saveBtn.disabled = false;
            }
        });
    });
}

function wireUsernameEdit() {
    wireInlineEdit({
        valueId: "username-value",
        buttonId: "username-edit-btn",
        getInitialValue: () => currentUser.username,
        onSave: async (value) => {
            if (value.length < 3) throw new Error("Username must be at least 3 characters.");
            const updated = await api.patch(`/users/${currentUser.id}`, { username: value });
            applyUser({ ...currentUser, ...updated });
            return currentUser.username;
        },
    });
}

function wireEmailEdit() {
    wireInlineEdit({
        valueId: "email-value",
        buttonId: "email-edit-btn",
        inputType: "email",
        getInitialValue: () => currentUser.email || "",
        onSave: async (value) => {
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new Error("Enter a valid email address.");
            await api.patch(`/users/${currentUser.id}/email`, { email: value });
            applyUser({ ...currentUser, email: value });
            return maskEmail(value);
        },
    });
}

// Password change needs two inputs, so it gets its own expanding panel rather
// than reusing the single-input inline editor above.
function wirePasswordChange() {
    const btn = document.getElementById("password-change-btn");
    const field = document.getElementById("password-field");
    if (!btn || !field) return;

    let editing = false;

    btn.addEventListener("click", () => {
        if (editing) return;
        editing = true;
        btn.style.display = "none";

        const panel = document.createElement("div");
        panel.style.cssText = "width:100%; display:flex; flex-direction:column; gap:8px; padding-top:12px;";
        panel.innerHTML = `
            <input type="password" class="settings-input" placeholder="Current password" id="pw-current" />
            <input type="password" class="settings-input" placeholder="New password (min. 5 characters)" id="pw-new" />
            <div style="display:flex; gap:8px; align-items:center;">
                <button class="btn-primary" id="pw-save-btn">Save</button>
                <button class="btn-secondary" id="pw-cancel-btn">Cancel</button>
                <span id="pw-status" style="font-size:12px;"></span>
            </div>
        `;
        field.after(panel);

        const currentInput = panel.querySelector("#pw-current");
        const newInput = panel.querySelector("#pw-new");
        const statusEl = panel.querySelector("#pw-status");
        const saveBtn = panel.querySelector("#pw-save-btn");
        const cancelBtn = panel.querySelector("#pw-cancel-btn");
        currentInput.focus();

        function close() {
            editing = false;
            panel.remove();
            btn.style.display = "";
        }

        cancelBtn.addEventListener("click", close);

        saveBtn.addEventListener("click", async () => {
            statusEl.style.color = "#ff8080";
            if (newInput.value.length < 5) {
                statusEl.textContent = "New password must be at least 5 characters.";
                return;
            }
            saveBtn.disabled = true;
            try {
                await api.post(`/users/${currentUser.id}/change-password`, {
                    currentPassword: currentInput.value,
                    newPassword: newInput.value,
                });
                statusEl.style.color = "#8a93a6";
                statusEl.innerHTML = `Password updated<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px; margin-left:4px;"><path d="M20 6 9 17l-5-5" /></svg>`;
                setTimeout(close, 1200);
            } catch (err) {
                statusEl.textContent = err.message || "Could not update password.";
                saveBtn.disabled = false;
            }
        });
    });
}

function wireProfileSave() {
    const btn = document.getElementById("profile-save-btn");
    const statusEl = document.getElementById("profile-save-status");
    if (!btn) return;

    btn.addEventListener("click", async () => {
        const displayName = document.getElementById("display-name-input").value.trim();
        const pronouns = document.getElementById("pronouns-input").value.trim();
        const aboutMe = document.getElementById("about-me-input").value.trim();

        if (!displayName) {
            statusEl.style.color = "#ff8080";
            statusEl.textContent = "Display name can't be empty.";
            return;
        }

        btn.disabled = true;
        statusEl.style.color = "#8a93a6";
        statusEl.textContent = "Saving…";
        try {
            const updated = await api.patch(`/users/${currentUser.id}`, { displayName, pronouns, aboutMe });
            applyUser({ ...currentUser, ...updated });
            statusEl.innerHTML = `Saved<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px; margin-left:4px;"><path d="M20 6 9 17l-5-5" /></svg>`;
        } catch (err) {
            statusEl.style.color = "#ff8080";
            statusEl.textContent = err.message || "Could not save.";
        } finally {
            btn.disabled = false;
        }
    });
}

function wireDangerZone() {
    const disableBtn = document.getElementById("disable-account-btn");
    const deleteBtn = document.getElementById("delete-account-btn");

    if (disableBtn) {
        disableBtn.addEventListener("click", async () => {
            if (!confirm("Disable your account? It will be hidden until you log back in.")) return;
            disableBtn.disabled = true;
            try {
                await api.post(`/users/${currentUser.id}/disable`, {});
                goToLogin();
            } catch (err) {
                alert(`Could not disable account: ${err.message}`);
                disableBtn.disabled = false;
            }
        });
    }

    if (deleteBtn) {
        deleteBtn.addEventListener("click", async () => {
            if (!confirm("Delete your account permanently? This cannot be undone.")) return;
            if (!confirm("Are you absolutely sure? All your data will be permanently removed.")) return;
            deleteBtn.disabled = true;
            try {
                await api.delete(`/users/${currentUser.id}`);
                goToLogin();
            } catch (err) {
                alert(`Could not delete account: ${err.message}`);
                deleteBtn.disabled = false;
            }
        });
    }
}

function wireAvatarUpload() {
    const fileInput = document.getElementById("avatar-file");
    const statusEl = document.getElementById("avatar-status");
    if (!fileInput) return;

    fileInput.addEventListener("change", async () => {
        const file = fileInput.files[0];
        if (!file) return;
        statusEl.textContent = "Uploading…";
        try {
            const avatarUrl = await imageFileToDataUrl(file);
            const updated = await api.patch(`/users/${currentUser.id}`, { avatarUrl });
            applyUser({ ...currentUser, ...updated });
            statusEl.innerHTML = `Profile picture updated<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px; margin-left:4px;"><path d="M20 6 9 17l-5-5" /></svg>`;
        } catch (err) {
            statusEl.textContent = `Could not update: ${err.message}`;
        }
    });
}

(async function initAccount() {
    const stored = getStoredUser();
    if (!stored) return;

    applyUser(stored); // paint immediately with cached data

    try {
        const fresh = await api.get(`/users/${stored.id}`);
        applyUser({ ...stored, ...fresh });
    } catch (err) {
        // offline / request failed — keep showing the cached data
    }

    wireAvatarUpload();
    wireUsernameEdit();
    wireEmailEdit();
    wirePasswordChange();
    wireProfileSave();
    wireDangerZone();
})();

if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        maskEmail, avatarInitials, renderAccountAvatar, imageFileToDataUrl,
        getStoredUser, applyUser, setText, goToLogin, closeSettings,
    };
}
