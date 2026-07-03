import { describe, it, expect, beforeEach, vi } from "vitest";

function setupDom() {
    document.body.innerHTML = `
        <div id="shell-bar">
            <div class="bar-dot"></div>
            <span id="bar-label"></span>
            <span id="bar-detail"></span>
            <button id="bar-mute-btn"></button>
            <button id="bar-leave-btn"></button>
        </div>
        <div id="frame-wrap">
            <iframe id="main-frame"></iframe>
            <iframe id="overlay-frame"></iframe>
        </div>
    `;
}

function loadShellModule() {
    setupDom();
    delete window.ChronixI18n;
    const modulePath = require.resolve("../js/shell.js");
    delete require.cache[modulePath];
    require("../js/shell.js");
    return {
        shellBar: document.getElementById("shell-bar"),
        barLabel: document.getElementById("bar-label"),
        barDetail: document.getElementById("bar-detail"),
        barMuteBtn: document.getElementById("bar-mute-btn"),
        barLeaveBtn: document.getElementById("bar-leave-btn"),
        mainFrame: document.getElementById("main-frame"),
        overlayFrame: document.getElementById("overlay-frame"),
    };
}

function postToShell(data) {
    window.dispatchEvent(new MessageEvent("message", { data }));
}

describe("shell.js", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it("t() falls back to the raw key when ChronixI18n isn't loaded", () => {
        const { } = loadShellModule();
        const { t } = require("../js/shell.js");
        expect(t("voice.mute")).toBe("voice.mute");
    });

    it("t() delegates to window.ChronixI18n.t when available", () => {
        loadShellModule();
        window.ChronixI18n = { t: (key) => `translated:${key}` };
        const { t } = require("../js/shell.js");
        expect(t("voice.mute")).toBe("translated:voice.mute");
    });

    describe("voice-joined / voice-left", () => {
        it("shows the voice bar with the channel name on voice-joined", () => {
            const { shellBar, barLabel, barDetail, barMuteBtn } = loadShellModule();

            postToShell({ type: "voice-joined", channelName: "general" });

            expect(shellBar.className).toBe("active voice");
            expect(barLabel.textContent).toBe("voice.connected");
            expect(barDetail.textContent).toBe("#general");
            expect(barMuteBtn.style.display).toBe("");
        });

        it("handles voice-joined with no channel name", () => {
            const { barDetail } = loadShellModule();
            postToShell({ type: "voice-joined" });
            expect(barDetail.textContent).toBe("");
        });

        it("hides the bar again on voice-left and resets the mute label", () => {
            const { shellBar, barMuteBtn } = loadShellModule();
            postToShell({ type: "voice-joined", channelName: "general" });
            barMuteBtn.textContent = "voice.unmute";

            postToShell({ type: "voice-left" });

            expect(shellBar.className).toBe("");
            expect(barMuteBtn.textContent).toBe("voice.mute");
        });
    });

    describe("dm-call-active / dm-call-ended", () => {
        it("shows the call bar with the partner's name", () => {
            const { shellBar, barLabel, barDetail, barMuteBtn } = loadShellModule();

            postToShell({ type: "dm-call-active", partnerName: "Lena" });

            expect(shellBar.className).toBe("active call");
            expect(barLabel.textContent).toBe("voice.inCall");
            expect(barDetail.textContent).toBe("Lena");
            expect(barMuteBtn.style.display).toBe("none");
        });

        it("hides the bar again on dm-call-ended", () => {
            const { shellBar } = loadShellModule();
            postToShell({ type: "dm-call-active", partnerName: "Lena" });

            postToShell({ type: "dm-call-ended" });

            expect(shellBar.className).toBe("");
        });
    });

    describe("login-success / logout", () => {
        it("hides the overlay and points the main frame at index.html on login-success", () => {
            const { mainFrame, overlayFrame } = loadShellModule();
            overlayFrame.classList.add("active");

            postToShell({ type: "login-success" });

            expect(overlayFrame.classList.contains("active")).toBe(false);
            expect(mainFrame.src).toContain("index.html");
        });

        it("resets all call state and sends the user to the login page on logout", () => {
            const { mainFrame, barMuteBtn, shellBar } = loadShellModule();
            postToShell({ type: "voice-joined", channelName: "general" });

            postToShell({ type: "logout" });

            expect(shellBar.className).toBe("");
            expect(barMuteBtn.textContent).toBe("voice.mute");
            expect(mainFrame.src).toContain("html/login/login.html");
        });
    });

    describe("navigate", () => {
        it("routes html/login/... and html/register/... to the main frame, hiding the overlay", () => {
            const { mainFrame, overlayFrame } = loadShellModule();
            overlayFrame.classList.add("active");

            postToShell({ type: "navigate", url: "html/login/login.html" });

            expect(mainFrame.src).toContain("html/login/login.html");
            expect(overlayFrame.classList.contains("active")).toBe(false);
        });

        it("treats index.html (with or without a query string) as 'go back to the server view'", () => {
            const { overlayFrame } = loadShellModule();
            overlayFrame.classList.add("active");

            postToShell({ type: "navigate", url: "index.html?serverId=3" });

            expect(overlayFrame.classList.contains("active")).toBe(false);
        });

        it("shows the overlay frame for anything else (DMs, settings, ...)", () => {
            const { overlayFrame } = loadShellModule();

            postToShell({ type: "navigate", url: "html/settings/settings.html" });

            expect(overlayFrame.src).toContain("html/settings/settings.html");
            expect(overlayFrame.classList.contains("active")).toBe(true);
        });

        it("strips leading ../ segments so paths are relative to the app root", () => {
            const { overlayFrame } = loadShellModule();

            postToShell({ type: "navigate", url: "../../html/directmessages/directmessages.html" });

            expect(overlayFrame.src).toContain("html/directmessages/directmessages.html");
        });

        it("ignores a navigate message with no url", () => {
            const { mainFrame, overlayFrame } = loadShellModule();
            const prevMain = mainFrame.src;
            const prevOverlay = overlayFrame.src;

            postToShell({ type: "navigate", url: "" });

            expect(mainFrame.src).toBe(prevMain);
            expect(overlayFrame.src).toBe(prevOverlay);
        });
    });

    describe("theme-changed / language-changed", () => {
        it("applies the theme locally and relays it to the main frame", () => {
            const { mainFrame } = loadShellModule();
            const postMessage = vi.spyOn(mainFrame.contentWindow, "postMessage");

            postToShell({ type: "theme-changed", theme: "ocean" });

            expect(document.documentElement.getAttribute("data-theme")).toBe("ocean");
            expect(postMessage).toHaveBeenCalledWith({ type: "theme-changed", theme: "ocean" }, "*");
        });

        it("also relays to the overlay frame when it's active", () => {
            const { overlayFrame } = loadShellModule();
            overlayFrame.classList.add("active");
            const postMessage = vi.spyOn(overlayFrame.contentWindow, "postMessage");

            postToShell({ type: "theme-changed", theme: "ocean" });

            expect(postMessage).toHaveBeenCalledWith({ type: "theme-changed", theme: "ocean" }, "*");
        });

        it("does not relay to an inactive overlay frame", () => {
            const { overlayFrame } = loadShellModule();
            const postMessage = vi.spyOn(overlayFrame.contentWindow, "postMessage");

            postToShell({ type: "theme-changed", theme: "ocean" });

            expect(postMessage).not.toHaveBeenCalled();
        });

        it("relays language-changed the same way, without touching the DOM attribute", () => {
            const { mainFrame } = loadShellModule();
            const postMessage = vi.spyOn(mainFrame.contentWindow, "postMessage");

            postToShell({ type: "language-changed", lang: "de" });

            expect(postMessage).toHaveBeenCalledWith({ type: "language-changed", lang: "de" }, "*");
        });
    });

    it("ignores messages with no data or no type", () => {
        loadShellModule();
        expect(() => postToShell(null)).not.toThrow();
        expect(() => postToShell({})).not.toThrow();
    });

    it("ignores unrecognized message types", () => {
        const { shellBar } = loadShellModule();
        expect(() => postToShell({ type: "totally-unknown" })).not.toThrow();
        expect(shellBar.className).toBe("");
    });

    describe("mute/leave buttons", () => {
        it("mute button toggles mutedLocally and notifies the main frame while in a voice channel", () => {
            const { barMuteBtn, mainFrame } = loadShellModule();
            postToShell({ type: "voice-joined", channelName: "general" });
            const postMessage = vi.spyOn(mainFrame.contentWindow, "postMessage");

            barMuteBtn.click();
            expect(barMuteBtn.textContent).toBe("voice.unmute");
            expect(postMessage).toHaveBeenCalledWith({ type: "shell-set-muted", muted: true }, "*");

            barMuteBtn.click();
            expect(barMuteBtn.textContent).toBe("voice.mute");
            expect(postMessage).toHaveBeenLastCalledWith({ type: "shell-set-muted", muted: false }, "*");
        });

        it("mute button does nothing while not in a voice channel", () => {
            const { barMuteBtn, mainFrame } = loadShellModule();
            const postMessage = vi.spyOn(mainFrame.contentWindow, "postMessage");

            barMuteBtn.click();

            expect(postMessage).not.toHaveBeenCalled();
        });

        it("leave button ends the voice channel via the main frame", () => {
            const { barLeaveBtn, mainFrame } = loadShellModule();
            postToShell({ type: "voice-joined", channelName: "general" });
            const postMessage = vi.spyOn(mainFrame.contentWindow, "postMessage");

            barLeaveBtn.click();

            expect(postMessage).toHaveBeenCalledWith({ type: "shell-leave-voice" }, "*");
        });

        it("leave button ends a DM call via the overlay frame", () => {
            const { barLeaveBtn, overlayFrame } = loadShellModule();
            postToShell({ type: "dm-call-active", partnerName: "Lena" });
            const postMessage = vi.spyOn(overlayFrame.contentWindow, "postMessage");

            barLeaveBtn.click();

            expect(postMessage).toHaveBeenCalledWith({ type: "shell-end-call" }, "*");
        });

        it("leave button does nothing when not in a voice channel or call", () => {
            const { barLeaveBtn, mainFrame, overlayFrame } = loadShellModule();
            const mainPost = vi.spyOn(mainFrame.contentWindow, "postMessage");
            const overlayPost = vi.spyOn(overlayFrame.contentWindow, "postMessage");

            barLeaveBtn.click();

            expect(mainPost).not.toHaveBeenCalled();
            expect(overlayPost).not.toHaveBeenCalled();
        });
    });
});
