import { describe, it, expect, beforeEach, vi } from "vitest";
import { webcrypto } from "node:crypto";

function setupDom(html = `<div id="login-status"></div>`) {
    document.body.innerHTML = html;
}

function loadOauthModule() {
    const modulePath = require.resolve("../js/oauth.js");
    delete require.cache[modulePath];
    return require("../js/oauth.js");
}

describe("oauth.js", () => {
    beforeEach(() => {
        localStorage.clear();
        setupDom();
        global.api = { get: vi.fn(), post: vi.fn() };
        delete window.chronixOAuth;
        Object.defineProperty(window, "parent", { value: window, configurable: true });
    });

    describe("base64UrlEncode", () => {
        it("encodes bytes as URL-safe base64 with no padding", () => {
            const { base64UrlEncode } = loadOauthModule();
            // 0xfb 0xff 0xbf -> base64 "+/+/" normally; URL-safe form swaps +/ and drops padding.
            const result = base64UrlEncode(new Uint8Array([0xfb, 0xff, 0xbf]));

            expect(result).not.toMatch(/[+/=]/);
            expect(result).toBe(Buffer.from([0xfb, 0xff, 0xbf]).toString("base64url"));
        });
    });

    describe("randomToken", () => {
        it("produces a URL-safe token of the expected length for the given byte length", () => {
            const { randomToken } = loadOauthModule();

            const token = randomToken(16);

            expect(token).not.toMatch(/[+/=]/);
            // 16 random bytes -> base64url without padding is 22 chars.
            expect(token).toHaveLength(22);
        });

        it("produces different tokens on successive calls", () => {
            const { randomToken } = loadOauthModule();
            expect(randomToken(16)).not.toBe(randomToken(16));
        });
    });

    describe("pkceChallengeFor", () => {
        it("hashes the code verifier with SHA-256 and base64url-encodes it", async () => {
            const { pkceChallengeFor } = loadOauthModule();

            const result = await pkceChallengeFor("test-verifier");

            const expectedDigest = await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode("test-verifier"));
            const expected = Buffer.from(expectedDigest).toString("base64url");
            expect(result).toBe(expected);
        });
    });

    describe("authStatusEl", () => {
        it("prefers #login-status when present", () => {
            setupDom(`<div id="login-status"></div><div id="register-status"></div>`);
            const { authStatusEl } = loadOauthModule();
            expect(authStatusEl().id).toBe("login-status");
        });

        it("falls back to #register-status when there's no login-status", () => {
            setupDom(`<div id="register-status"></div>`);
            const { authStatusEl } = loadOauthModule();
            expect(authStatusEl().id).toBe("register-status");
        });

        it("returns null when neither exists", () => {
            setupDom(`<div></div>`);
            const { authStatusEl } = loadOauthModule();
            expect(authStatusEl()).toBeNull();
        });
    });

    describe("startOAuthLogin", () => {
        it("shows a message and does not call the API when chronixOAuth isn't available", async () => {
            const { startOAuthLogin } = loadOauthModule();

            await startOAuthLogin("google");

            expect(document.getElementById("login-status").textContent).toBe("Sign-in isn't available in this window.");
            expect(global.api.get).not.toHaveBeenCalled();
        });

        it("completes the full PKCE flow and stores the token/user on success", async () => {
            window.chronixOAuth = { authorize: vi.fn() };
            global.api.get.mockResolvedValue({ clientId: "client-abc" });
            window.chronixOAuth.authorize.mockResolvedValue({ code: "auth-code", redirectUri: "http://127.0.0.1/callback" });
            global.api.post.mockResolvedValue({ token: "tok", user: { id: 1, username: "lena" } });
            const { startOAuthLogin } = loadOauthModule();

            await startOAuthLogin("google");

            expect(global.api.get).toHaveBeenCalledWith("/auth/oauth/google/config");
            expect(window.chronixOAuth.authorize).toHaveBeenCalledWith(
                "google", "client-abc", expect.any(String), expect.any(String)
            );
            expect(global.api.post).toHaveBeenCalledWith("/auth/oauth/google", {
                code: "auth-code",
                codeVerifier: expect.any(String),
                redirectUri: "http://127.0.0.1/callback",
            });
            expect(localStorage.getItem("chronix_token")).toBe("tok");
            expect(JSON.parse(localStorage.getItem("chronix_user"))).toEqual({ id: 1, username: "lena" });
        });

        it("notifies the parent frame when running inside the shell iframe", async () => {
            window.chronixOAuth = { authorize: vi.fn().mockResolvedValue({ code: "c", redirectUri: "r" }) };
            global.api.get.mockResolvedValue({ clientId: "client-abc" });
            global.api.post.mockResolvedValue({ token: "t", user: {} });
            const postMessage = vi.fn();
            Object.defineProperty(window, "parent", { value: { postMessage }, configurable: true });
            const { startOAuthLogin } = loadOauthModule();

            await startOAuthLogin("github");

            expect(postMessage).toHaveBeenCalledWith({ type: "login-success" }, "*");
        });

        it("shows an error when the provider hasn't been configured on the server", async () => {
            window.chronixOAuth = { authorize: vi.fn() };
            global.api.get.mockResolvedValue({ clientId: null });
            const { startOAuthLogin } = loadOauthModule();

            await startOAuthLogin("github");

            expect(document.getElementById("login-status").textContent).toBe(
                "Sign-in failed: github sign-in hasn't been set up on the server yet."
            );
            expect(window.chronixOAuth.authorize).not.toHaveBeenCalled();
        });

        it("shows an error when the user cancels/denies the OAuth window", async () => {
            window.chronixOAuth = { authorize: vi.fn().mockRejectedValue(new Error("User closed the window")) };
            global.api.get.mockResolvedValue({ clientId: "client-abc" });
            const { startOAuthLogin } = loadOauthModule();

            await startOAuthLogin("google");

            expect(document.getElementById("login-status").textContent).toBe("Sign-in failed: User closed the window");
        });

        it("does not throw when no status element exists on the page", async () => {
            setupDom("<div></div>");
            const { startOAuthLogin } = loadOauthModule();

            await expect(startOAuthLogin("google")).resolves.toBeUndefined();
        });

        it("wires click handlers for every [data-oauth-provider] button on load", async () => {
            setupDom(`
                <div id="login-status"></div>
                <button data-oauth-provider="google"></button>
            `);
            window.chronixOAuth = { authorize: vi.fn().mockResolvedValue({ code: "c", redirectUri: "r" }) };
            global.api.get.mockResolvedValue({ clientId: "abc" });
            global.api.post.mockResolvedValue({ token: "t", user: {} });
            loadOauthModule();

            document.querySelector("[data-oauth-provider]").click();
            await Promise.resolve();
            await Promise.resolve();
            await Promise.resolve();
            await Promise.resolve();

            expect(global.api.get).toHaveBeenCalledWith("/auth/oauth/google/config");
        });
    });
});
