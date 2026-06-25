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

document.querySelectorAll(".theme-card").forEach((card) => {
    card.addEventListener("click", () => {
        document.querySelectorAll(".theme-card").forEach((el) => el.classList.toggle("active", el === card));
    });
});

document.getElementById("logout-btn").addEventListener("click", () => {
    localStorage.removeItem("chronix_token");
    localStorage.removeItem("chronix_user");
    window.location.href = "../login/login.html";
});

document.getElementById("close-settings").addEventListener("click", () => {
    window.history.back();
});

window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") window.history.back();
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

(function initAccount() {
    const user = getStoredUser();
    if (!user) return;

    const nameEl = document.getElementById("account-name");
    if (nameEl) nameEl.textContent = user.displayName || user.username;
    renderAccountAvatar(user);

    const fileInput = document.getElementById("avatar-file");
    const statusEl = document.getElementById("avatar-status");
    if (!fileInput) return;

    fileInput.addEventListener("change", async () => {
        const file = fileInput.files[0];
        if (!file) return;
        statusEl.textContent = "Uploading…";
        try {
            const avatarUrl = await imageFileToDataUrl(file);
            const updated = await api.patch(`/users/${user.id}`, { avatarUrl });
            const merged = { ...user, ...updated };
            localStorage.setItem("chronix_user", JSON.stringify(merged));
            renderAccountAvatar(merged);
            statusEl.textContent = "Profile picture updated ✓";
        } catch (err) {
            statusEl.textContent = `Could not update: ${err.message}`;
        }
    });
})();
