import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { api, clearSession, getStoredUser, getToken, setSession, setUnauthorizedCallback } from "../api/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        // Auto-logout when any API call receives a 401 (expired token)
        setUnauthorizedCallback(() => setUser(null));

        (async () => {
            const token = await getToken();
            const storedUser = await getStoredUser();
            if (token && storedUser) {
                setUser(storedUser);
                // Refresh from the backend so changes made elsewhere (e.g. a new
                // profile picture set in the Windows app) show up without re-login.
                // Fired without awaiting: the stored user is already good enough
                // to render the app, so startup shouldn't block on this
                // round-trip (and previously did, making a slow/flaky network
                // stretch out the splash screen for no reason).
                api.get(`/users/${storedUser.id}`)
                    .then(async (fresh) => {
                        if (fresh?.id) {
                            setUser(fresh);
                            await setSession(token, fresh);
                        }
                    })
                    .catch(() => {
                        // offline or stale token – keep the stored user
                    });
            }
            setIsLoading(false);
        })();
    }, []);

    const login = async (email, password) => {
        const data = await api.post("/auth/login", { email, password });
        await setSession(data.token, data.user);
        setUser(data.user);
    };

    const register = async (username, displayName, email, password) => {
        const data = await api.post("/auth/register", { username, displayName, email, password });
        await setSession(data.token, data.user);
        setUser(data.user);
    };

    const logout = async () => {
        try {
            await clearSession();
        } finally {
            setUser(null);
        }
    };

    // Sends a partial update (e.g. { displayName } or { avatarUrl }) to the
    // backend, then keeps local state and AsyncStorage in sync so every screen
    // re-renders with the new value immediately.
    const updateUser = async (patch) => {
        if (!user) throw new Error("Not authenticated");
        const updated = await api.patch(`/users/${user.id}`, patch);
        const merged = { ...user, ...updated };
        const token = await getToken();
        await setSession(token, merged);
        setUser(merged);
        return merged;
    };

    const value = useMemo(
        () => ({ user, isLoading, login, register, logout, updateUser }),
        [user, isLoading]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
    return ctx;
}
