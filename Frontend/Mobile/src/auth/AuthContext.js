import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { api, clearSession, getStoredUser, getToken, setSession } from "../api/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        (async () => {
            const token = await getToken();
            const storedUser = await getStoredUser();
            if (token && storedUser) setUser(storedUser);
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
        await clearSession();
        setUser(null);
    };

    const value = useMemo(
        () => ({ user, isLoading, login, register, logout }),
        [user, isLoading]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
    return ctx;
}
