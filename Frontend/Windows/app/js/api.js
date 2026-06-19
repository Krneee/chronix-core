const API_BASE_URL = "http://localhost:5278/api";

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
    patch: (path, body) => apiRequest(path, { method: "PATCH", body: JSON.stringify(body) }),
    delete: (path, body) => apiRequest(path, { method: "DELETE", body: JSON.stringify(body) }),
};

if (typeof module !== "undefined" && module.exports) {
    module.exports = { API_BASE_URL, apiRequest, api };
}
