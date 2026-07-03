// Several modules navigate between pages via `window.location.href = "..."`.
// jsdom doesn't implement real navigation, and logs a noisy
// "Not implemented: navigation" warning for every such assignment. Tests
// only ever assert on the side effects around that line (localStorage,
// postMessage, ...), never the resulting page, so replacing the whole
// `location` object with a plain assignable stub keeps the real code path
// exercised (for coverage) without the console noise or jsdom's internal
// "not implemented" error plumbing.
Object.defineProperty(window, "location", {
    value: { href: "" },
    writable: true,
    configurable: true,
});

// jsdom's window.crypto implements getRandomValues but not SubtleCrypto
// (crypto.subtle), which oauth.js needs for the PKCE code-challenge hash.
// Node's own webcrypto implementation provides a real SubtleCrypto, so graft
// it onto window.crypto rather than mocking the hash itself — this keeps the
// actual SHA-256 + base64url logic under test, not a stand-in for it.
if (!window.crypto.subtle) {
    const { webcrypto } = require("node:crypto");
    Object.defineProperty(window.crypto, "subtle", { value: webcrypto.subtle, configurable: true });
}

// jsdom doesn't implement real media playback — HTMLMediaElement.play()/.pause()
// log a noisy "Not implemented" warning instead of throwing. notifications.js
// and callui.js both play sounds; stub these so tests exercise the real
// play()-call code path without the console noise.
if (window.HTMLMediaElement) {
    window.HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
    window.HTMLMediaElement.prototype.pause = function () {};
}
