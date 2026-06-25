// Points at the deployed backend by default so a packaged app works out of the box.
// For local development against `dotnet run`, override it in the DevTools console:
//   localStorage.setItem("chronix_api_base_url", "http://localhost:5278/api")
const DEFAULT_API_BASE_URL = "http://joqsfz2iotfe767mjoap45lv.173.249.10.33.sslip.io/api";
const API_BASE_URL =
    (typeof localStorage !== "undefined" && localStorage.getItem("chronix_api_base_url")) ||
    DEFAULT_API_BASE_URL;

async function apiRequest(path, options = {}) {
    const token = localStorage.getItem("chronix_token");
    const res = await fetch(`${API_BASE_URL}${path}`, {
        headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...options,
    });

    if (!res.ok) {
        const message = await res.text();
        throw new Error(message || `Request failed with status ${res.status}`);
    }

    if (res.status === 204) return null;
    return res.json();
}

const api = {
    get: (path) => apiRequest(path),
    post: (path, body) => apiRequest(path, { method: "POST", body: JSON.stringify(body) }),
    put: (path, body) => apiRequest(path, { method: "PUT", body: JSON.stringify(body) }),
    patch: (path, body) => apiRequest(path, { method: "PATCH", body: JSON.stringify(body) }),
    delete: (path, body) => apiRequest(path, { method: "DELETE", body: JSON.stringify(body) }),
};

if (typeof module !== "undefined" && module.exports) {
    module.exports = { API_BASE_URL, apiRequest, api };
}
