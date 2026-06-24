import { describe, it, expect, beforeEach, vi } from "vitest";

function loadApiModule() {
    vi.resetModules();
    return require("../js/api.js");
}

describe("api.js", () => {
    beforeEach(() => {
        localStorage.clear();
        // Pin the base URL so these assertions don't depend on the deployed default.
        localStorage.setItem("chronix_api_base_url", "http://localhost:5278/api");
        global.fetch = vi.fn();
    });

    it("sends a GET request without an Authorization header when no token is stored", async () => {
        global.fetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ hello: "world" }) });
        const { api } = loadApiModule();

        const result = await api.get("/users");

        expect(global.fetch).toHaveBeenCalledWith(
            "http://localhost:5278/api/users",
            expect.objectContaining({ headers: { "Content-Type": "application/json" } })
        );
        expect(result).toEqual({ hello: "world" });
    });

    it("adds an Authorization header when a token is stored", async () => {
        localStorage.setItem("chronix_token", "abc123");
        global.fetch.mockResolvedValue({ ok: true, status: 200, json: async () => [] });
        const { api } = loadApiModule();

        await api.get("/friendships");

        expect(global.fetch).toHaveBeenCalledWith(
            "http://localhost:5278/api/friendships",
            expect.objectContaining({
                headers: { "Content-Type": "application/json", Authorization: "Bearer abc123" },
            })
        );
    });

    it("sends a POST request with a JSON-stringified body", async () => {
        global.fetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: 1 }) });
        const { api } = loadApiModule();

        await api.post("/friendships/by-username", { username: "lena" });

        expect(global.fetch).toHaveBeenCalledWith(
            "http://localhost:5278/api/friendships/by-username",
            expect.objectContaining({ method: "POST", body: JSON.stringify({ username: "lena" }) })
        );
    });

    it("sends PATCH and DELETE requests with the correct method", async () => {
        global.fetch.mockResolvedValue({ ok: true, status: 204 });
        const { api } = loadApiModule();

        await api.patch("/friendships/5/accept");
        expect(global.fetch).toHaveBeenLastCalledWith(
            "http://localhost:5278/api/friendships/5/accept",
            expect.objectContaining({ method: "PATCH" })
        );

        await api.delete("/friendships/5");
        expect(global.fetch).toHaveBeenLastCalledWith(
            "http://localhost:5278/api/friendships/5",
            expect.objectContaining({ method: "DELETE" })
        );
    });

    it("returns null for a 204 No Content response", async () => {
        global.fetch.mockResolvedValue({ ok: true, status: 204 });
        const { api } = loadApiModule();

        const result = await api.delete("/friendships/5");

        expect(result).toBeNull();
    });

    it("throws an error with the response body text when the request fails", async () => {
        global.fetch.mockResolvedValue({ ok: false, status: 401, text: async () => "Unauthorized" });
        const { api } = loadApiModule();

        await expect(api.get("/users")).rejects.toThrow("Unauthorized");
    });

    it("falls back to a generic error message when the response body is empty", async () => {
        global.fetch.mockResolvedValue({ ok: false, status: 500, text: async () => "" });
        const { api } = loadApiModule();

        await expect(api.get("/users")).rejects.toThrow("Request failed with status 500");
    });
});
