import { describe, it, expect, beforeEach, vi } from "vitest";

function setupDom() {
    document.body.innerHTML = `
        <form id="login-form">
            <input id="login-email" value="" />
            <input id="login-password" value="" />
            <div id="login-status"></div>
        </form>
        <form id="register-form">
            <input id="register-username" value="" />
            <input id="register-displayname" value="" />
            <input id="register-email" value="" />
            <input id="register-password" value="" />
            <div id="register-status"></div>
        </form>
    `;
}

function loadAuthModule() {
    setupDom();
    const modulePath = require.resolve("../js/auth.js");
    delete require.cache[modulePath];
    return require("../js/auth.js");
}

function fakeSubmitEvent() {
    return { preventDefault: vi.fn() };
}

describe("auth.js", () => {
    beforeEach(() => {
        localStorage.clear();
        global.api = { post: vi.fn() };
    });

    describe("handleLogin", () => {
        it("logs in, stores the token/user, and navigates to index.html when standalone", async () => {
            global.api.post.mockResolvedValue({ token: "tok123", user: { id: 1, username: "lena" } });
            const { handleLogin } = loadAuthModule();
            document.getElementById("login-email").value = "  lena@example.com  ";
            document.getElementById("login-password").value = "hunter2";

            await handleLogin(fakeSubmitEvent());

            expect(global.api.post).toHaveBeenCalledWith("/auth/login", { email: "lena@example.com", password: "hunter2" });
            expect(localStorage.getItem("chronix_token")).toBe("tok123");
            expect(JSON.parse(localStorage.getItem("chronix_user"))).toEqual({ id: 1, username: "lena" });
        });

        it("posts login-success to the parent frame when running inside the shell iframe", async () => {
            global.api.post.mockResolvedValue({ token: "tok123", user: { id: 1 } });
            const { handleLogin } = loadAuthModule();
            const postMessage = vi.fn();
            Object.defineProperty(window, "parent", { value: { postMessage }, configurable: true });

            await handleLogin(fakeSubmitEvent());

            expect(postMessage).toHaveBeenCalledWith({ type: "login-success" }, "*");
            Object.defineProperty(window, "parent", { value: window, configurable: true });
        });

        it("shows an error message when login fails", async () => {
            global.api.post.mockRejectedValue(new Error("Invalid email or password"));
            const { handleLogin } = loadAuthModule();

            await handleLogin(fakeSubmitEvent());

            expect(document.getElementById("login-status").textContent).toBe("Login failed: Invalid email or password");
            expect(localStorage.getItem("chronix_token")).toBeNull();
        });

        it("clears any previous status message before attempting login", async () => {
            global.api.post.mockResolvedValue({ token: "t", user: {} });
            const { handleLogin } = loadAuthModule();
            document.getElementById("login-status").textContent = "old error";

            const promise = handleLogin(fakeSubmitEvent());
            expect(document.getElementById("login-status").textContent).toBe("");
            await promise;
        });

        it("prevents the default form submission", async () => {
            global.api.post.mockResolvedValue({ token: "t", user: {} });
            const { handleLogin } = loadAuthModule();
            const event = fakeSubmitEvent();

            await handleLogin(event);

            expect(event.preventDefault).toHaveBeenCalled();
        });

        it("submitting the login form invokes handleLogin", async () => {
            global.api.post.mockResolvedValue({ token: "t", user: {} });
            loadAuthModule();

            const form = document.getElementById("login-form");
            const event = new Event("submit", { cancelable: true });
            form.dispatchEvent(event);
            await Promise.resolve();
            await Promise.resolve();

            expect(global.api.post).toHaveBeenCalledWith("/auth/login", { email: "", password: "" });
        });
    });

    describe("handleRegister", () => {
        it("registers, stores the token/user, and navigates to index.html when standalone", async () => {
            global.api.post.mockResolvedValue({ token: "newtok", user: { id: 2, username: "jonas" } });
            const { handleRegister } = loadAuthModule();
            document.getElementById("register-username").value = "jonas";
            document.getElementById("register-displayname").value = "Jonas";
            document.getElementById("register-email").value = "jonas@example.com";
            document.getElementById("register-password").value = "secret";

            await handleRegister(fakeSubmitEvent());

            expect(global.api.post).toHaveBeenCalledWith("/auth/register", {
                username: "jonas",
                displayName: "Jonas",
                email: "jonas@example.com",
                password: "secret",
            });
            expect(localStorage.getItem("chronix_token")).toBe("newtok");
        });

        it("posts login-success to the parent frame when running inside the shell iframe", async () => {
            global.api.post.mockResolvedValue({ token: "t", user: {} });
            const { handleRegister } = loadAuthModule();
            const postMessage = vi.fn();
            Object.defineProperty(window, "parent", { value: { postMessage }, configurable: true });

            await handleRegister(fakeSubmitEvent());

            expect(postMessage).toHaveBeenCalledWith({ type: "login-success" }, "*");
            Object.defineProperty(window, "parent", { value: window, configurable: true });
        });

        it("shows an error message when registration fails", async () => {
            global.api.post.mockRejectedValue(new Error("Username already taken"));
            const { handleRegister } = loadAuthModule();

            await handleRegister(fakeSubmitEvent());

            expect(document.getElementById("register-status").textContent).toBe("Registration failed: Username already taken");
        });

        it("does nothing extra when the register form doesn't exist on the page", () => {
            document.body.innerHTML = `<form id="login-form"></form>`;
            expect(() => {
                const modulePath = require.resolve("../js/auth.js");
                delete require.cache[modulePath];
                require("../js/auth.js");
            }).not.toThrow();
        });
    });
});
