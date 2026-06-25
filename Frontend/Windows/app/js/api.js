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

// Maps a UserStatus (0 Offline, 1 Online, 2 Idle, 3 DoNotDisturb) to a dot
// CSS class and a label. Accepts the numeric or string form.
function statusInfo(status) {
    const s = typeof status === "string" ? status.toLowerCase() : status;
    if (s === 1 || s === "online") return { cls: "online", label: "Online" };
    if (s === 2 || s === "idle") return { cls: "away", label: "Away" };
    if (s === 3 || s === "donotdisturb") return { cls: "busy", label: "Busy" };
    return { cls: "offline", label: "Offline" };
}

if (typeof module !== "undefined" && module.exports) {
    module.exports = { API_BASE_URL, apiRequest, api, statusInfo };
}
