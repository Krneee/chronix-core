import * as signalR from "@microsoft/signalr";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { getHubUrl, getToken } from "../api/api";
import { useAuth } from "../auth/AuthContext";


const PresenceContext = createContext({ presence: {}, updateStatus: async () => {} });

export function PresenceProvider({ children }) {
    const { user } = useAuth();
    const [presence, setPresence] = useState({});
    const connectionRef = useRef(null);

    useEffect(() => {
        if (!user) return;

        const connection = new signalR.HubConnectionBuilder()
        .withUrl(getHubUrl(), { accessTokenFactory: () => getToken() })
        .withAutomaticReconnect()
        .build();

        connection.on("PresenceChanged", ({ userId, status}) => {
            setPresence(prev => ({ ...prev, [userId]: status }));
        });

        connection.start().catch(() => {});
        connectionRef.current = connection;

       // Don't keep a socket open while the app is backgrounded — disconnect
        // and reconnect explicitly so we don't sit in a half-dead connection.
        const sub = AppState.addEventListener("change", (state) => {
            if (state === "active") connection.start().catch(() => {});
            else connection.stop();
        });

        return () => {
            sub.remove();
            connection.stop();
            connectionRef.current = null;
        };
    }, [user]);

    const updateStatus = async (status) => {
        await connectionRef.current?.invoke("UpdatePresence", status);
    };

    return (
        <PresenceContext.Provider value={{ presence, updateStatus }}>
            {children}
        </PresenceContext.Provider>
    );
}

export function usePresence() {
    return useContext(PresenceContext);
}