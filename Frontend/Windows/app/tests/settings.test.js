import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const SETTINGS_HTML = `
    <nav class="settings-nav">
        <div class="settings-nav-item active" data-panel="account" id="nav-account">Account</div>
        <div class="settings-nav-item" data-panel="profile" id="nav-profile">Profile</div>
        <div class="settings-nav-item danger" id="logout-btn">Log Out</div>
    </nav>
    <main class="settings-content">
        <section class="settings-panel active" data-panel="account">
            <div class="avatar account-avatar" id="account-avatar">?</div>
            <div class="account-name" id="account-name"></div>
            <div class="account-tag" id="account-tag"></div>
            <label><input id="avatar-file" type="file" /></label>
            <div id="avatar-status"></div>

            <div class="settings-field-value" id="username-value">…</div>
            <button id="username-edit-btn">Edit</button>
            <div class="settings-field-value" id="email-value">…</div>
            <button id="email-edit-btn">Edit</button>
            <div class="settings-field" id="password-field">
                <button id="password-change-btn">Change</button>
            </div>

            <div class="danger-zone">
                <button id="disable-account-btn">Disable</button>
                <button id="delete-account-btn">Delete</button>
            </div>
        </section>

        <section class="settings-panel" data-panel="profile">
            <input id="display-name-input" type="text" />
            <input id="pronouns-input" type="text" />
            <textarea id="about-me-input"></textarea>
            <button id="profile-save-btn">Save Changes</button>
            <span id="profile-save-status"></span>
        </section>

        <section class="settings-panel" data-panel="appearance">
            <div class="theme-options" id="theme-options"></div>
        </section>

        <section class="settings-panel" data-panel="notifications">
            <input type="checkbox" id="notif-desktop-toggle" />
            <input type="checkbox" id="notif-sound-toggle" />
            <input type="checkbox" id="notif-mentions-toggle" />
        </section>

        <section class="settings-panel" data-panel="language">
            <select id="language-select">
                <option value="en">English</option>
                <option value="de">Deutsch</option>
            </select>
        </section>
    </main>
    <button class="settings-close" id="close-settings">Close</button>
`;

function loadSettingsModule() {
    document.body.innerHTML = SETTINGS_HTML;
    localStorage.clear();
    sessionStorage.clear();
    delete window.ChronixTheme;
    delete window.ChronixI18n;
    delete window.api;
    delete window.signalR;
    const modulePath = require.resolve("../js/settings.js");
    delete require.cache[modulePath];
    return require("../js/settings.js");
}

describe("settings.js", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    describe("maskEmail", () => {
        it("masks the local part but keeps the domain visible", () => {
            const { maskEmail } = loadSettingsModule();
            expect(maskEmail("alice@example.com")).toBe("a••••@example.com");
        });

        it("pads short local parts to at least 3 bullets", () => {
            const { maskEmail } = loadSettingsModule();
            expect(maskEmail("ab@example.com")).toBe("a•••@example.com");
        });

        it("returns the input unchanged when there's no '@'", () => {
            const { maskEmail } = loadSettingsModule();
            expect(maskEmail("not-an-email")).toBe("not-an-email");
        });
    });

    describe("avatarInitials", () => {
        it("uppercases the first letter of a name", () => {
            const { avatarInitials } = loadSettingsModule();
            expect(avatarInitials("lena")).toBe("L");
        });

        it("falls back to '?' when no name is given", () => {
            const { avatarInitials } = loadSettingsModule();
            expect(avatarInitials("")).toBe("?");
            expect(avatarInitials(undefined)).toBe("?");
        });
    });

    describe("renderAccountAvatar", () => {
        it("shows a background image when avatarUrl is set", () => {
            const { renderAccountAvatar } = loadSettingsModule();
            renderAccountAvatar({ avatarUrl: "https://x/a.png", displayName: "Lena" });

            const el = document.getElementById("account-avatar");
            expect(el.style.backgroundImage).toContain("https://x/a.png");
            expect(el.textContent).toBe("");
        });

        it("shows an initial when there's no avatarUrl", () => {
            const { renderAccountAvatar } = loadSettingsModule();
            renderAccountAvatar({ displayName: "Mira" });

            const el = document.getElementById("account-avatar");
            expect(el.textContent).toBe("M");
            expect(el.style.backgroundImage).toBe("");
        });

        it("does nothing when the element or user is missing", () => {
            const { renderAccountAvatar } = loadSettingsModule();
            expect(() => renderAccountAvatar(null)).not.toThrow();
            document.getElementById("account-avatar").remove();
            expect(() => renderAccountAvatar({ displayName: "Mira" })).not.toThrow();
        });
    });

    describe("getStoredUser / applyUser", () => {
        it("returns null when nothing is stored", () => {
            const { getStoredUser } = loadSettingsModule();
            expect(getStoredUser()).toBeNull();
        });

        it("parses the stored user JSON", () => {
            const { getStoredUser } = loadSettingsModule();
            localStorage.setItem("chronix_user", JSON.stringify({ id: 1, username: "lena" }));
            expect(getStoredUser()).toEqual({ id: 1, username: "lena" });
        });

        it("paints every account/profile field and persists the user", () => {
            const { applyUser } = loadSettingsModule();
            applyUser({
                id: 5, username: "lena", displayName: "Lena K.", email: "lena@example.com",
                pronouns: "she/her", aboutMe: "hi there",
            });

            expect(document.getElementById("account-name").textContent).toBe("Lena K.");
            expect(document.getElementById("account-tag").textContent).toBe("@lena");
            expect(document.getElementById("username-value").textContent).toBe("lena");
            expect(document.getElementById("email-value").textContent).toBe("l•••@example.com");
            expect(document.getElementById("display-name-input").value).toBe("Lena K.");
            expect(document.getElementById("pronouns-input").value).toBe("she/her");
            expect(document.getElementById("about-me-input").value).toBe("hi there");
            expect(JSON.parse(localStorage.getItem("chronix_user")).username).toBe("lena");
        });

        it("falls back to the username as display name and blanks a missing email", () => {
            const { applyUser } = loadSettingsModule();
            applyUser({ id: 5, username: "lena" });

            expect(document.getElementById("account-name").textContent).toBe("lena");
            expect(document.getElementById("email-value").textContent).toBe("");
        });
    });

    describe("goToLogin", () => {
        it("clears session and navigates directly when not inside an iframe", () => {
            const { goToLogin } = loadSettingsModule();
            localStorage.setItem("chronix_token", "t");
            localStorage.setItem("chronix_user", "{}");

            goToLogin();

            expect(localStorage.getItem("chronix_token")).toBeNull();
            expect(localStorage.getItem("chronix_user")).toBeNull();
            expect(window.location.href).toContain("login.html");
        });

        it("posts a logout message to the parent frame when embedded", () => {
            const { goToLogin } = loadSettingsModule();
            const fakeParent = { postMessage: vi.fn() };
            Object.defineProperty(window, "parent", { value: fakeParent, configurable: true });

            goToLogin();

            expect(fakeParent.postMessage).toHaveBeenCalledWith({ type: "logout" }, "*");
            Object.defineProperty(window, "parent", { value: window, configurable: true });
        });
    });

    describe("closeSettings", () => {
        it("goes back in history when not inside an iframe", () => {
            const { closeSettings } = loadSettingsModule();
            const backSpy = vi.spyOn(window.history, "back").mockImplementation(() => {});

            closeSettings();

            expect(backSpy).toHaveBeenCalled();
        });

        it("posts a navigate message to the parent using the stored return URL", () => {
            const { closeSettings } = loadSettingsModule();
            sessionStorage.setItem("chronix_settings_return", "server.html");
            const fakeParent = { postMessage: vi.fn() };
            Object.defineProperty(window, "parent", { value: fakeParent, configurable: true });

            closeSettings();

            expect(fakeParent.postMessage).toHaveBeenCalledWith({ type: "navigate", url: "server.html" }, "*");
            Object.defineProperty(window, "parent", { value: window, configurable: true });
        });

        it("falls back to index.html when no return URL was stored", () => {
            const { closeSettings } = loadSettingsModule();
            const fakeParent = { postMessage: vi.fn() };
            Object.defineProperty(window, "parent", { value: fakeParent, configurable: true });

            closeSettings();

            expect(fakeParent.postMessage).toHaveBeenCalledWith({ type: "navigate", url: "index.html" }, "*");
            Object.defineProperty(window, "parent", { value: window, configurable: true });
        });

        it("closes on Escape", () => {
            loadSettingsModule();
            const backSpy = vi.spyOn(window.history, "back").mockImplementation(() => {});

            window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

            expect(backSpy).toHaveBeenCalled();
        });

        it("ignores other keys", () => {
            loadSettingsModule();
            const backSpy = vi.spyOn(window.history, "back").mockImplementation(() => {});

            window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

            expect(backSpy).not.toHaveBeenCalled();
        });
    });

    describe("settings nav panel switching", () => {
        it("clicking a nav item activates the matching panel and deactivates the rest", () => {
            loadSettingsModule();

            document.getElementById("nav-profile").click();

            expect(document.getElementById("nav-profile").classList.contains("active")).toBe(true);
            expect(document.getElementById("nav-account").classList.contains("active")).toBe(false);
            expect(document.querySelector('.settings-panel[data-panel="profile"]').classList.contains("active")).toBe(true);
            expect(document.querySelector('.settings-panel[data-panel="account"]').classList.contains("active")).toBe(false);
        });
    });

    describe("logout / close wiring", () => {
        it("clicking Log Out triggers goToLogin", () => {
            loadSettingsModule();
            const backSpy = vi.spyOn(window.history, "back").mockImplementation(() => {});
            document.getElementById("logout-btn").click();

            expect(window.location.href).toContain("login.html");
            backSpy.mockRestore();
        });

        it("clicking the close button triggers closeSettings", () => {
            loadSettingsModule();
            const backSpy = vi.spyOn(window.history, "back").mockImplementation(() => {});

            document.getElementById("close-settings").click();

            expect(backSpy).toHaveBeenCalled();
        });
    });

    describe("theme switcher", () => {
        it("does nothing when ChronixTheme isn't available", () => {
            expect(() => loadSettingsModule()).not.toThrow();
            expect(document.getElementById("theme-options").innerHTML).toBe("");
        });

        it("renders a card per theme, marks the active one, and switches on click", () => {
            document.body.innerHTML = SETTINGS_HTML;
            localStorage.clear();
            window.ChronixTheme = {
                get: () => "ocean",
                set: vi.fn(),
                THEMES: [{ key: "violet", label: "Violet" }, { key: "ocean", label: "Ocean" }],
            };
            const modulePath = require.resolve("../js/settings.js");
            delete require.cache[modulePath];
            require("../js/settings.js");

            const cards = document.querySelectorAll(".theme-card");
            expect(cards.length).toBe(2);
            expect(document.querySelector('[data-theme-key="ocean"]').classList.contains("active")).toBe(true);

            document.querySelector('[data-theme-key="violet"]').click();

            expect(window.ChronixTheme.set).toHaveBeenCalledWith("violet");
            expect(document.querySelector('[data-theme-key="violet"]').classList.contains("active")).toBe(true);
            expect(document.querySelector('[data-theme-key="ocean"]').classList.contains("active")).toBe(false);
        });
    });

    describe("language switcher", () => {
        it("does nothing when ChronixI18n isn't available", () => {
            expect(() => loadSettingsModule()).not.toThrow();
        });

        it("seeds the select from the current language and saves on change", () => {
            document.body.innerHTML = SETTINGS_HTML;
            localStorage.clear();
            window.ChronixI18n = { get: () => "de", set: vi.fn() };
            const modulePath = require.resolve("../js/settings.js");
            delete require.cache[modulePath];
            require("../js/settings.js");

            const select = document.getElementById("language-select");
            expect(select.value).toBe("de");

            select.value = "en";
            select.dispatchEvent(new Event("change"));

            expect(window.ChronixI18n.set).toHaveBeenCalledWith("en");
        });
    });

    describe("notification preferences", () => {
        it("seeds the toggles from defaults when nothing is stored", () => {
            loadSettingsModule();
            expect(document.getElementById("notif-desktop-toggle").checked).toBe(true);
            expect(document.getElementById("notif-sound-toggle").checked).toBe(true);
            expect(document.getElementById("notif-mentions-toggle").checked).toBe(false);
        });

        it("seeds the toggles from stored prefs", () => {
            document.body.innerHTML = SETTINGS_HTML;
            localStorage.clear();
            localStorage.setItem("chronix_notification_prefs", JSON.stringify({ desktop: false, sound: false, mentionsOnly: true }));
            const modulePath = require.resolve("../js/settings.js");
            delete require.cache[modulePath];
            require("../js/settings.js");

            expect(document.getElementById("notif-desktop-toggle").checked).toBe(false);
            expect(document.getElementById("notif-mentions-toggle").checked).toBe(true);
        });

        it("persists a toggle change without clobbering the other prefs", () => {
            loadSettingsModule();

            document.getElementById("notif-sound-toggle").checked = false;
            document.getElementById("notif-sound-toggle").dispatchEvent(new Event("change"));

            const saved = JSON.parse(localStorage.getItem("chronix_notification_prefs"));
            expect(saved).toEqual({ desktop: true, sound: false, mentionsOnly: false });
        });

        it("recovers from corrupt stored JSON by using the defaults", () => {
            document.body.innerHTML = SETTINGS_HTML;
            localStorage.clear();
            localStorage.setItem("chronix_notification_prefs", "{not json");
            const modulePath = require.resolve("../js/settings.js");
            delete require.cache[modulePath];
            require("../js/settings.js");

            expect(document.getElementById("notif-desktop-toggle").checked).toBe(true);
        });
    });

    describe("account initialization", () => {
        it("does nothing when no user is stored", async () => {
            loadSettingsModule();
            await Promise.resolve();
            expect(document.getElementById("account-name").textContent).toBe("");
        });

        it("paints cached data immediately, then refreshes from the API", async () => {
            const { applyUser } = loadSettingsModule();
            localStorage.setItem("chronix_user", JSON.stringify({ id: 1, username: "lena", displayName: "Lena" }));
            window.api = { get: vi.fn().mockResolvedValue({ displayName: "Lena Fresh" }) };
            const modulePath = require.resolve("../js/settings.js");
            delete require.cache[modulePath];
            require("../js/settings.js");

            expect(document.getElementById("account-name").textContent).toBe("Lena");
            await vi.waitFor(() => expect(document.getElementById("account-name").textContent).toBe("Lena Fresh"));
            expect(window.api.get).toHaveBeenCalledWith("/users/1");
        });

        it("keeps showing cached data when the API refresh fails", async () => {
            localStorage.setItem("chronix_user", JSON.stringify({ id: 1, username: "lena", displayName: "Lena" }));
            window.api = { get: vi.fn().mockRejectedValue(new Error("offline")) };
            const modulePath = require.resolve("../js/settings.js");
            delete require.cache[modulePath];
            require("../js/settings.js");

            await vi.waitFor(() => expect(window.api.get).toHaveBeenCalled());
            expect(document.getElementById("account-name").textContent).toBe("Lena");
        });
    });

    describe("inline edit (username/email) and profile save", () => {
        async function setupWithUser(apiOverrides = {}) {
            localStorage.setItem("chronix_user", JSON.stringify({ id: 7, username: "lena", displayName: "Lena", email: "lena@example.com" }));
            window.api = {
                get: vi.fn().mockResolvedValue({}),
                patch: vi.fn().mockResolvedValue({}),
                post: vi.fn().mockResolvedValue({}),
                delete: vi.fn().mockResolvedValue({}),
                ...apiOverrides,
            };
            const modulePath = require.resolve("../js/settings.js");
            delete require.cache[modulePath];
            require("../js/settings.js");
            await vi.waitFor(() => expect(window.api.get).toHaveBeenCalled());
            return window.api;
        }

        beforeEach(() => {
            document.body.innerHTML = SETTINGS_HTML;
            localStorage.clear();
            delete window.api;
        });

        it("editing the username validates length and saves via the API", async () => {
            const api = await setupWithUser({ patch: vi.fn().mockResolvedValue({ username: "lena2" }) });

            document.getElementById("username-edit-btn").click();
            const input = document.querySelector("#username-value input");
            input.value = "ab";
            document.querySelector("#username-value button.btn-primary").click();
            await vi.waitFor(() => expect(document.querySelector("#username-value div")).toBeTruthy());
            expect(document.querySelector("#username-value div").textContent).toContain("at least 3 characters");

            input.value = "lena2";
            document.querySelector("#username-value button.btn-primary").click();
            await vi.waitFor(() => expect(api.patch).toHaveBeenCalledWith("/users/7", { username: "lena2" }));
        });

        it("cancelling the username edit restores the original text", async () => {
            await setupWithUser();

            document.getElementById("username-edit-btn").click();
            document.querySelector("#username-value button.btn-secondary").click();

            expect(document.getElementById("username-value").textContent).toBe("lena");
        });

        it("Enter saves and Escape cancels the inline username edit", async () => {
            const api = await setupWithUser({ patch: vi.fn().mockResolvedValue({ username: "lena3" }) });

            document.getElementById("username-edit-btn").click();
            const input = document.querySelector("#username-value input");
            input.value = "lena3";
            input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
            await vi.waitFor(() => expect(document.getElementById("username-value").textContent).toBe("lena3"));

            document.getElementById("username-edit-btn").click();
            document.querySelector("#username-value input").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
            expect(document.getElementById("username-value").textContent).toBe("lena3");
        });

        it("editing the email validates the format and saves via the API", async () => {
            const api = await setupWithUser();

            document.getElementById("email-edit-btn").click();
            const input = document.querySelector("#email-value input");
            input.value = "not-an-email";
            document.querySelector("#email-value button.btn-primary").click();
            await vi.waitFor(() => expect(document.querySelector("#email-value div")).toBeTruthy());
            expect(document.querySelector("#email-value div").textContent).toContain("valid email");

            input.value = "new@example.com";
            document.querySelector("#email-value button.btn-primary").click();
            await vi.waitFor(() => expect(api.patch).toHaveBeenCalledWith("/users/7/email", { email: "new@example.com" }));
        });

        it("saving the profile requires a display name and otherwise patches the API", async () => {
            const api = await setupWithUser();

            document.getElementById("display-name-input").value = "";
            document.getElementById("profile-save-btn").click();
            expect(document.getElementById("profile-save-status").textContent).toContain("can't be empty");

            document.getElementById("display-name-input").value = "New Name";
            document.getElementById("pronouns-input").value = "they/them";
            document.getElementById("about-me-input").value = "hey";
            document.getElementById("profile-save-btn").click();

            await vi.waitFor(() => expect(api.patch).toHaveBeenCalledWith("/users/7", {
                displayName: "New Name", pronouns: "they/them", aboutMe: "hey",
            }));
            await vi.waitFor(() => expect(document.getElementById("profile-save-status").textContent).toContain("Saved"));
        });

        it("shows an error message when the profile save fails", async () => {
            const api = await setupWithUser({ patch: vi.fn().mockRejectedValue(new Error("nope")) });

            document.getElementById("display-name-input").value = "New Name";
            document.getElementById("profile-save-btn").click();

            await vi.waitFor(() => expect(document.getElementById("profile-save-status").textContent).toBe("nope"));
        });

        it("submits a password change and closes the panel on success", async () => {
            vi.useFakeTimers();
            const api = await setupWithUser();

            document.getElementById("password-change-btn").click();
            document.getElementById("pw-new").value = "hi";
            document.getElementById("pw-save-btn").click();
            expect(document.getElementById("pw-status").textContent).toContain("at least 5 characters");

            document.getElementById("pw-current").value = "old-pass";
            document.getElementById("pw-new").value = "new-password";
            document.getElementById("pw-save-btn").click();
            await vi.waitFor(() => expect(api.post).toHaveBeenCalledWith("/users/7/change-password", {
                currentPassword: "old-pass", newPassword: "new-password",
            }));
            await vi.waitFor(() => expect(document.getElementById("pw-status").textContent).toContain("updated"));

            vi.advanceTimersByTime(1200);
            expect(document.getElementById("password-field").querySelector("#pw-current")).toBeNull();
        });

        it("shows an error message when the password change request fails", async () => {
            const api = await setupWithUser({ post: vi.fn().mockRejectedValue(new Error("wrong-password")) });

            document.getElementById("password-change-btn").click();
            document.getElementById("pw-current").value = "old-pass";
            document.getElementById("pw-new").value = "new-password";
            document.getElementById("pw-save-btn").click();

            await vi.waitFor(() => expect(document.getElementById("pw-status").textContent).toContain("wrong-password"));
            expect(document.getElementById("pw-save-btn").disabled).toBe(false);
        });

        it("cancelling the password panel removes it without saving", async () => {
            await setupWithUser();

            document.getElementById("password-change-btn").click();
            document.getElementById("pw-cancel-btn").click();

            expect(document.getElementById("password-field").querySelector("#pw-current")).toBeNull();
            expect(document.getElementById("password-change-btn").style.display).toBe("");
        });

        it("uploads an avatar via a fake canvas pipeline and patches the API", async () => {
            window.HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({ drawImage: vi.fn() });
            window.HTMLCanvasElement.prototype.toDataURL = vi.fn().mockReturnValue("data:image/jpeg;base64,fake");
            class FakeImage {
                set src(_v) { this.width = 200; this.height = 100; this.onload && this.onload(); }
            }
            window.Image = FakeImage;

            const api = await setupWithUser({ patch: vi.fn().mockResolvedValue({ avatarUrl: "data:image/jpeg;base64,fake" }) });

            const fileInput = document.getElementById("avatar-file");
            const file = new File(["x"], "a.png", { type: "image/png" });
            Object.defineProperty(fileInput, "files", { value: [file], configurable: true });
            fileInput.dispatchEvent(new Event("change"));

            await vi.waitFor(() => expect(api.patch).toHaveBeenCalledWith("/users/7", { avatarUrl: "data:image/jpeg;base64,fake" }));
            expect(document.getElementById("avatar-status").textContent).toContain("updated");
        });

        it("shows an error when the avatar upload fails", async () => {
            window.HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({ drawImage: vi.fn() });
            window.HTMLCanvasElement.prototype.toDataURL = vi.fn().mockReturnValue("data:image/jpeg;base64,fake");
            class FakeImage {
                set src(_v) { this.width = 200; this.height = 100; this.onload && this.onload(); }
            }
            window.Image = FakeImage;

            await setupWithUser({ patch: vi.fn().mockRejectedValue(new Error("too big")) });

            const fileInput = document.getElementById("avatar-file");
            const file = new File(["x"], "a.png", { type: "image/png" });
            Object.defineProperty(fileInput, "files", { value: [file], configurable: true });
            fileInput.dispatchEvent(new Event("change"));

            await vi.waitFor(() => expect(document.getElementById("avatar-status").textContent).toContain("too big"));
        });
    });

    describe("danger zone", () => {
        beforeEach(() => {
            document.body.innerHTML = SETTINGS_HTML;
            localStorage.clear();
            delete window.api;
        });

        async function setupWithUser(apiOverrides = {}) {
            localStorage.setItem("chronix_user", JSON.stringify({ id: 9, username: "lena" }));
            window.api = { get: vi.fn().mockResolvedValue({}), ...apiOverrides };
            const modulePath = require.resolve("../js/settings.js");
            delete require.cache[modulePath];
            require("../js/settings.js");
            await vi.waitFor(() => expect(window.api.get).toHaveBeenCalled());
        }

        it("does nothing when the disable confirmation is declined", async () => {
            global.confirm = vi.fn().mockReturnValue(false);
            const post = vi.fn();
            await setupWithUser({ post });

            document.getElementById("disable-account-btn").click();

            expect(post).not.toHaveBeenCalled();
        });

        it("disables the account and logs out on confirmation", async () => {
            global.confirm = vi.fn().mockReturnValue(true);
            const post = vi.fn().mockResolvedValue({});
            await setupWithUser({ post });

            document.getElementById("disable-account-btn").click();

            await vi.waitFor(() => expect(post).toHaveBeenCalledWith("/users/9/disable", {}));
            await vi.waitFor(() => expect(window.location.href).toContain("login.html"));
        });

        it("re-enables the disable button when the request fails", async () => {
            global.confirm = vi.fn().mockReturnValue(true);
            global.alert = vi.fn();
            const post = vi.fn().mockRejectedValue(new Error("server error"));
            await setupWithUser({ post });

            document.getElementById("disable-account-btn").click();

            await vi.waitFor(() => expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("server error")));
            expect(document.getElementById("disable-account-btn").disabled).toBe(false);
        });

        it("requires both delete confirmations before calling the API", async () => {
            global.confirm = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
            const del = vi.fn();
            await setupWithUser({ delete: del });

            document.getElementById("delete-account-btn").click();

            expect(del).not.toHaveBeenCalled();
        });

        it("deletes the account and logs out once both confirmations pass", async () => {
            global.confirm = vi.fn().mockReturnValue(true);
            const del = vi.fn().mockResolvedValue({});
            await setupWithUser({ delete: del });

            document.getElementById("delete-account-btn").click();

            await vi.waitFor(() => expect(del).toHaveBeenCalledWith("/users/9"));
            await vi.waitFor(() => expect(window.location.href).toContain("login.html"));
        });

        it("re-enables the delete button when the request fails", async () => {
            global.confirm = vi.fn().mockReturnValue(true);
            global.alert = vi.fn();
            const del = vi.fn().mockRejectedValue(new Error("delete-server-error"));
            await setupWithUser({ delete: del });

            document.getElementById("delete-account-btn").click();

            await vi.waitFor(() => expect(global.alert).toHaveBeenCalledWith(expect.stringContaining("delete-server-error")));
            expect(document.getElementById("delete-account-btn").disabled).toBe(false);
        });
    });

    describe("keepPresenceAlive", () => {
        function makeFakeHub() {
            const handlers = {};
            const hub = {
                on: vi.fn((event, cb) => { handlers[event] = cb; }),
                start: vi.fn(() => Promise.resolve()),
                invoke: vi.fn(() => Promise.resolve()),
            };
            hub.__handlers = handlers;
            return hub;
        }

        it("holds a hub connection open, mirrors presence updates, and re-asserts our own status once connected", async () => {
            document.body.innerHTML = SETTINGS_HTML;
            localStorage.clear();
            localStorage.setItem("chronix_user", JSON.stringify({ id: 1, username: "lena", status: 3 }));
            window.API_BASE_URL = "http://localhost/api";
            const fakeHub = makeFakeHub();
            window.signalR = {
                HubConnectionBuilder: function () {
                    return {
                        withUrl: vi.fn().mockReturnThis(),
                        withAutomaticReconnect: vi.fn().mockReturnThis(),
                        build: vi.fn(() => fakeHub),
                    };
                },
            };

            const modulePath = require.resolve("../js/settings.js");
            delete require.cache[modulePath];
            require("../js/settings.js");

            await vi.waitFor(() => expect(fakeHub.invoke).toHaveBeenCalledWith("UpdatePresence", 3));

            fakeHub.__handlers.PresenceChanged({ userId: 1, status: 2 });
            expect(JSON.parse(localStorage.getItem("chronix_user")).status).toBe(2);

            fakeHub.__handlers.PresenceChanged({ userId: 999, status: 1 }); // a different user, ignored
            expect(JSON.parse(localStorage.getItem("chronix_user")).status).toBe(2);

            delete window.signalR;
        });

        it("defaults to Online when there is no cached status, and tolerates a failed connect", async () => {
            document.body.innerHTML = SETTINGS_HTML;
            localStorage.clear();
            localStorage.setItem("chronix_user", JSON.stringify({ id: 1, username: "lena" }));
            window.API_BASE_URL = "http://localhost/api";
            const fakeHub = { on: vi.fn(), start: vi.fn(() => Promise.reject(new Error("offline"))), invoke: vi.fn() };
            window.signalR = {
                HubConnectionBuilder: function () {
                    return { withUrl: vi.fn().mockReturnThis(), withAutomaticReconnect: vi.fn().mockReturnThis(), build: vi.fn(() => fakeHub) };
                },
            };

            const modulePath = require.resolve("../js/settings.js");
            delete require.cache[modulePath];
            expect(() => require("../js/settings.js")).not.toThrow();

            await vi.waitFor(() => expect(fakeHub.start).toHaveBeenCalled());
            expect(fakeHub.invoke).not.toHaveBeenCalled(); // start() rejected, so UpdatePresence is never reached

            delete window.signalR;
        });
    });
});
