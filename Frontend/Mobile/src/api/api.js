import AsyncStorage from "@react-native-async-storage/async-storage";

// Points at the deployed backend by default so the app works out of the box.
// For local development against `dotnet run`, override it with setApiBaseUrl()
// (e.g. http://<your-lan-ip>:5278/api — Android emulators can't reach localhost).
const DEFAULT_API_BASE_URL = "http://joqsfz2iotfe767mjoap45lv.173.249.10.33.sslip.io/api";

const TOKEN_KEY = "chronix_token";
const USER_KEY = "chronix_user";

let apiBaseUrl = DEFAULT_API_BASE_URL;
let _unauthorizedCallback = null;

export function setApiBaseUrl(url) {
    apiBaseUrl = url;
}

// Hub is mapped at "/hubs/chat" (no "/api" prefix) — see Program.cs MapHub<ChatHub>
export function getHubUrl() {
    return `${apiBaseUrl.replace(/\/api$/, "")}/hubs/chat`;
}

export function setUnauthorizedCallback(cb) {
    _unauthorizedCallback = cb;
}

export async function getToken() {
    return AsyncStorage.getItem(TOKEN_KEY);
}

export async function setSession(token, user) {
    await AsyncStorage.setItem(TOKEN_KEY, token);
    await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
}

export async function getStoredUser() {
    const raw = await AsyncStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
}

export async function clearSession() {
    await AsyncStorage.multiRemove([TOKEN_KEY, USER_KEY]);
}

// Without this, `fetch` has no default timeout at all — a slow/stuck server
// would leave every loading spinner in the app spinning forever instead of
// failing so the screen can show a retry/error state.
const REQUEST_TIMEOUT_MS = 10000;

async function apiRequest(path, options = {}) {
    const token = await getToken();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let res;
    try {
        res = await fetch(`${apiBaseUrl}${path}`, {
            headers: {
                "Content-Type": "application/json",
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            signal: controller.signal,
            ...options,
        });
    } catch (err) {
        if (err.name === "AbortError") throw new Error("Request timed out. Check your connection and try again.");
        throw err;
    } finally {
        clearTimeout(timeoutId);
    }

    if (res.status === 401) {
        await clearSession();
        if (_unauthorizedCallback) _unauthorizedCallback();
        throw new Error("Session expired. Please log in again.");
    }

    if (!res.ok) {
        const message = await res.text();
        throw new Error(message || `Request failed with status ${res.status}`);
    }

    if (res.status === 204) return null;
    return res.json();
}

export const api = {
    get: (path) => apiRequest(path),
    post: (path, body) => apiRequest(path, { method: "POST", body: JSON.stringify(body) }),
    put: (path, body) => apiRequest(path, { method: "PUT", body: JSON.stringify(body) }),
    patch: (path, body) => apiRequest(path, { method: "PATCH", body: JSON.stringify(body) }),
    delete: (path, body) => apiRequest(path, { method: "DELETE", body: JSON.stringify(body) }),
};
