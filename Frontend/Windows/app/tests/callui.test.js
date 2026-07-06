import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

class FakeAudioContext {
    constructor() {
        this.state = "running";
        this.currentTime = 0;
        this.destination = {};
    }
    createOscillator() {
        return { frequency: {}, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
    }
    createGain() {
        return { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
    }
    resume() {}
}

// callui.js resolves the ringtone URL relative to `document.currentScript`,
// which is only set by the browser while an actual <script> tag is executing.
// By default we fake it so the real ringtone-playback branch runs under test;
// pass { withRingUrl: false } to instead exercise the synthesized-beep
// fallback (as if no ringtone file could be resolved at all).
function loadCallUiModule({ withRingUrl = true } = {}) {
    document.body.innerHTML = "";
    document.head.querySelectorAll("#chronix-call-styles").forEach((el) => el.remove());
    delete window.ChronixCallUI;
    delete window.ChronixI18n;
    Object.defineProperty(document, "currentScript", {
        value: withRingUrl ? { src: "http://localhost/js/callui.js" } : null,
        configurable: true,
    });
    const modulePath = require.resolve("../js/callui.js");
    delete require.cache[modulePath];
    const mod = require("../js/callui.js");
    Object.defineProperty(document, "currentScript", { value: null, configurable: true });
    return mod;
}

describe("callui.js", () => {
    beforeEach(() => {
        window.AudioContext = FakeAudioContext;
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        delete window.AudioContext;
    });

    describe("showIncoming", () => {
        it("builds the overlay with the caller's name and shows it", () => {
            const { showIncoming } = loadCallUiModule();

            showIncoming({ name: "Lena", onAccept: vi.fn(), onDecline: vi.fn() });

            const overlay = document.getElementById("chronix-call-overlay");
            expect(overlay.style.display).toBe("flex");
            expect(document.getElementById("chronix-call-name").textContent).toBe("Lena");
        });

        it("falls back to the caller-fallback label when no name is given", () => {
            const { showIncoming } = loadCallUiModule();

            showIncoming({});

            expect(document.getElementById("chronix-call-name").textContent).toBe("call.callerFallback");
        });

        it("shows the avatar image when given, otherwise an initial", () => {
            const { showIncoming } = loadCallUiModule();

            showIncoming({ name: "Lena", avatarUrl: "https://x/a.png" });
            let avatar = document.getElementById("chronix-call-avatar");
            expect(avatar.style.backgroundImage).toContain("https://x/a.png");
            expect(avatar.textContent).toBe("");

            showIncoming({ name: "Mira" });
            avatar = document.getElementById("chronix-call-avatar");
            expect(avatar.textContent).toBe("M");
            expect(avatar.style.backgroundImage).toBe("");
        });

        it("falls back to '?' as the avatar initial when there's no name", () => {
            const { showIncoming } = loadCallUiModule();
            showIncoming({});
            expect(document.getElementById("chronix-call-avatar").textContent).toBe("?");
        });

        it("uses translated labels for the incoming-call chrome", () => {
            const { showIncoming } = loadCallUiModule();
            window.ChronixI18n = { t: (k) => `T:${k}` }; // read at call time, so set after loading the module

            showIncoming({ name: "Lena" });

            expect(document.getElementById("chronix-call-label").textContent).toBe("T:call.incoming");
            expect(document.getElementById("chronix-call-sub").textContent).toBe("T:call.wantsToTalk");
            expect(document.getElementById("chronix-call-decline-label").textContent).toBe("T:action.decline");
            expect(document.getElementById("chronix-call-accept-label").textContent).toBe("T:action.accept");
        });

        it("accepting the call hides the overlay and calls onAccept", () => {
            const { showIncoming } = loadCallUiModule();
            const onAccept = vi.fn();
            const onDecline = vi.fn();
            showIncoming({ name: "Lena", onAccept, onDecline });

            document.getElementById("chronix-call-accept").click();

            expect(onAccept).toHaveBeenCalled();
            expect(onDecline).not.toHaveBeenCalled();
            expect(document.getElementById("chronix-call-overlay").style.display).toBe("none");
        });

        it("declining the call hides the overlay and calls onDecline", () => {
            const { showIncoming } = loadCallUiModule();
            const onAccept = vi.fn();
            const onDecline = vi.fn();
            showIncoming({ name: "Lena", onAccept, onDecline });

            document.getElementById("chronix-call-decline").click();

            expect(onDecline).toHaveBeenCalled();
            expect(onAccept).not.toHaveBeenCalled();
        });

        it("does not throw when onAccept/onDecline are omitted", () => {
            const { showIncoming } = loadCallUiModule();
            showIncoming({ name: "Lena" });

            expect(() => document.getElementById("chronix-call-accept").click()).not.toThrow();
        });

        it("a second incoming call replaces the previous callbacks instead of stacking them", () => {
            const { showIncoming } = loadCallUiModule();
            const firstAccept = vi.fn();
            const secondAccept = vi.fn();
            showIncoming({ name: "Lena", onAccept: firstAccept });

            showIncoming({ name: "Mira", onAccept: secondAccept });
            document.getElementById("chronix-call-accept").click();

            expect(firstAccept).not.toHaveBeenCalled();
            expect(secondAccept).toHaveBeenCalledTimes(1);
        });

        it("plays the real ringtone file when a URL is resolvable", () => {
            const playSpy = vi.spyOn(window.HTMLMediaElement.prototype, "play");
            const { showIncoming } = loadCallUiModule({ withRingUrl: true });

            showIncoming({ name: "Lena" });

            expect(playSpy).toHaveBeenCalled();
        });

        it("falls back to the synthesized beep when ringtone playback is rejected (e.g. autoplay blocked)", async () => {
            vi.spyOn(window.HTMLMediaElement.prototype, "play").mockReturnValue(Promise.reject(new Error("blocked")));
            const { showIncoming } = loadCallUiModule({ withRingUrl: true });
            const oscSpy = vi.spyOn(FakeAudioContext.prototype, "createOscillator");

            showIncoming({ name: "Lena" });
            await vi.waitFor(() => expect(oscSpy).toHaveBeenCalled());
        });

        it("starts the synthesized beep directly when no ringtone URL can be resolved at all", () => {
            vi.useFakeTimers();
            const { showIncoming } = loadCallUiModule({ withRingUrl: false });
            const oscSpy = vi.spyOn(FakeAudioContext.prototype, "createOscillator");

            showIncoming({ name: "Lena" });

            expect(oscSpy).toHaveBeenCalled();
        });

        it("repeats the beep every 2 seconds while ringing", () => {
            vi.useFakeTimers();
            const { showIncoming } = loadCallUiModule({ withRingUrl: false });
            const oscSpy = vi.spyOn(FakeAudioContext.prototype, "createOscillator");
            showIncoming({ name: "Lena" });
            const initialCalls = oscSpy.mock.calls.length;

            vi.advanceTimersByTime(2000);

            expect(oscSpy.mock.calls.length).toBeGreaterThan(initialCalls);
        });

        it("resumes a suspended AudioContext", () => {
            class SuspendedCtx extends FakeAudioContext {
                constructor() { super(); this.state = "suspended"; }
            }
            window.AudioContext = SuspendedCtx;
            const resumeSpy = vi.spyOn(SuspendedCtx.prototype, "resume");
            const { showIncoming } = loadCallUiModule({ withRingUrl: false });

            showIncoming({ name: "Lena" });

            expect(resumeSpy).toHaveBeenCalled();
        });

        it("silently gives up on audio when the Web Audio API isn't available", () => {
            delete window.AudioContext;
            delete window.webkitAudioContext;
            const { showIncoming } = loadCallUiModule({ withRingUrl: false });

            expect(() => showIncoming({ name: "Lena" })).not.toThrow();
        });
    });

    describe("hideIncoming", () => {
        it("hides the overlay and stops the ring", () => {
            vi.useFakeTimers();
            const { showIncoming, hideIncoming } = loadCallUiModule({ withRingUrl: false });
            showIncoming({ name: "Lena" });
            const oscSpy = vi.spyOn(FakeAudioContext.prototype, "createOscillator");

            hideIncoming();

            expect(document.getElementById("chronix-call-overlay").style.display).toBe("none");
            oscSpy.mockClear();
            vi.advanceTimersByTime(4000);
            expect(oscSpy).not.toHaveBeenCalled(); // the repeating beep interval was cleared
        });

        it("does nothing when the overlay was never built", () => {
            const { hideIncoming } = loadCallUiModule();
            expect(() => hideIncoming()).not.toThrow();
        });
    });
});
