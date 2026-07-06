import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Platform, StyleSheet, View } from "react-native";
import WebView from "react-native-webview";
import { api } from "../api/api";
import { useAuth } from "../auth/AuthContext";
import { usePresence } from "../realtime/PresenceContext";
import { navigate } from "../navigation/navigationRef";
import { fetchIceServers, requestMicPermission } from "./rtcUtils";
import { useVoice } from "./VoiceContext";
import { VOICE_ENGINE_BASE_URL, VOICE_ENGINE_HTML } from "./voiceEngineHtml";

// DM calls (1:1 and group) — the ring-then-mesh pattern documented in
// Frontend/Windows/docs/VOICE_AND_CALLS.md. Kept as a fully separate context
// from VoiceContext (server voice channels), each with its own hidden WebView
// engine instance, mirroring how the desktop app keeps voice.js and
// directmessages.js as separate files that only share the generic
// SendOffer/SendAnswer/SendIceCandidate relay. See that doc for the full
// sequence diagrams this mirrors.
//
// Same Android caveat as VoiceContext: the engine can't be loaded as inline
// html on Android (see ANDROID_VOICE_ENGINE_URL there) — this must stay in
// sync with that constant since it's the same root cause.
const ANDROID_VOICE_ENGINE_URL = "";

const ENGINE_EVENT_TIMEOUT_MS = 20000;
// How long an outgoing/incoming ring can sit unanswered before it auto-clears.
const RING_TIMEOUT_MS = 30000;

const CallContext = createContext({
    incomingCall: null,
    activeCall: null,
    isRinging: false,
    isMuted: false,
    isDeafened: false,
    startCall: async () => {},
    acceptCall: async () => {},
    declineCall: async () => {},
    endCall: async () => {},
    setMuted: () => {},
    setDeafened: () => {},
});

export function CallProvider({ children }) {
    const { hubConnection } = usePresence();
    const { user } = useAuth();
    const voice = useVoice();

    const webviewRef = useRef(null);
    const conversationIdRef = useRef(null);
    const pendingRingUserIdsRef = useRef([]);
    const isMutedRef = useRef(false);
    const isDeafenedRef = useRef(false);
    const waitersRef = useRef({});
    const ringTimerRef = useRef(null);

    const [incomingCall, setIncomingCall] = useState(null);
    const [activeCall, setActiveCall] = useState(null); // { conversationId, isGroup, title, participants }
    const [isRinging, setIsRinging] = useState(false);
    const [isMuted, setIsMuted] = useState(false);
    const [isDeafened, setIsDeafened] = useState(false);

    const sendToEngine = useCallback((msg) => {
        webviewRef.current?.postMessage(JSON.stringify(msg));
    }, []);

    const waitForEngineEvent = useCallback((evtNames, timeoutMs = ENGINE_EVENT_TIMEOUT_MS) => {
        const names = Array.isArray(evtNames) ? evtNames : [evtNames];
        return new Promise((resolve, reject) => {
            const cleanup = () => {
                names.forEach((name) => {
                    waitersRef.current[name] = (waitersRef.current[name] || []).filter((fn) => fn !== settle);
                });
            };
            const timer = setTimeout(() => {
                cleanup();
                reject(new Error("Zeitüberschreitung beim Verbinden mit der Anruf-Engine."));
            }, timeoutMs);
            const settle = (msg) => {
                clearTimeout(timer);
                cleanup();
                if (msg.evt === "local-stream-error" || msg.evt === "error") {
                    reject(new Error(msg.message || "Anruf-Engine-Fehler"));
                } else {
                    resolve(msg);
                }
            };
            names.forEach((name) => {
                waitersRef.current[name] = waitersRef.current[name] || [];
                waitersRef.current[name].push(settle);
            });
        });
    }, []);

    const clearRingTimer = useCallback(() => {
        if (ringTimerRef.current) {
            clearTimeout(ringTimerRef.current);
            ringTimerRef.current = null;
        }
    }, []);

    const addParticipant = useCallback(async (userId, extra = {}) => {
        setActiveCall((prev) => {
            if (!prev || prev.participants[userId]) return prev;
            return { ...prev, participants: { ...prev.participants, [userId]: { name: `User ${userId}`, muted: false, deafened: false, self: false, ...extra } } };
        });
        try {
            const u = await api.get(`/users/${userId}`);
            setActiveCall((prev) => (prev && prev.participants[userId] ? { ...prev, participants: { ...prev.participants, [userId]: { ...prev.participants[userId], name: u.displayName || u.username } } } : prev));
        } catch {
            // Keep the fallback "User {id}" name if the lookup fails.
        }
    }, []);

    const removeParticipant = useCallback((userId) => {
        setActiveCall((prev) => {
            if (!prev || !prev.participants[userId]) return prev;
            const next = { ...prev.participants };
            delete next[userId];
            return { ...prev, participants: next };
        });
    }, []);

    // Tears the call down entirely once nobody is left connected or pending —
    // mirrors directmessages.js: "the call only fully tears down once both
    // callPeers and callPendingRings are empty".
    const teardownIfEmpty = useCallback(() => {
        setActiveCall((prev) => {
            if (!prev) return prev;
            const othersLeft = Object.keys(prev.participants).filter((id) => id !== "self").length;
            if (othersLeft > 0 || pendingRingUserIdsRef.current.length > 0) return prev;
            sendToEngine({ cmd: "leave" });
            conversationIdRef.current = null;
            setIsRinging(false);
            return null;
        });
    }, [sendToEngine]);

    // ---- Hub listeners ----
    useEffect(() => {
        if (!hubConnection) return;

        const onIncomingCallRing = async ({ conversationId, fromUserId }) => {
            clearRingTimer();
            setIncomingCall({ conversationId: String(conversationId), fromUserId: String(fromUserId), fromName: `User ${fromUserId}` });
            ringTimerRef.current = setTimeout(() => {
                setIncomingCall((prev) => {
                    if (prev) hubConnection.invoke("EndCall", prev.conversationId, prev.fromUserId).catch(() => {});
                    return null;
                });
            }, RING_TIMEOUT_MS);
            try {
                const u = await api.get(`/users/${fromUserId}`);
                setIncomingCall((prev) => (prev && prev.fromUserId === String(fromUserId) ? { ...prev, fromName: u.displayName || u.username } : prev));
            } catch {
                // Keep the fallback name.
            }
        };

        const onUserJoinedDmCall = ({ conversationId, userId }) => {
            if (String(conversationId) !== String(conversationIdRef.current) || !userId) return;
            pendingRingUserIdsRef.current = pendingRingUserIdsRef.current.filter((id) => id !== String(userId));
            setIsRinging(pendingRingUserIdsRef.current.length > 0);
            sendToEngine({ cmd: "create-offer", peerId: String(userId) });
            addParticipant(userId);
        };
        const onUserLeftDmCall = ({ conversationId, userId }) => {
            if (String(conversationId) !== String(conversationIdRef.current)) return;
            sendToEngine({ cmd: "close-peer", peerId: String(userId) });
            removeParticipant(userId);
            teardownIfEmpty();
        };
        const onCallEnded = ({ channelId, fromUserId }) => {
            if (String(channelId) !== String(conversationIdRef.current)) return;
            pendingRingUserIdsRef.current = pendingRingUserIdsRef.current.filter((id) => id !== String(fromUserId));
            setIsRinging(pendingRingUserIdsRef.current.length > 0);
            teardownIfEmpty();
        };
        const onReceiveOffer = ({ channelId, fromUserId, sdpOffer }) => {
            if (!conversationIdRef.current || String(channelId) !== String(conversationIdRef.current)) return;
            sendToEngine({ cmd: "set-remote-offer", peerId: String(fromUserId), sdp: sdpOffer });
            addParticipant(fromUserId);
        };
        const onReceiveAnswer = ({ channelId, fromUserId, sdpAnswer }) => {
            if (!conversationIdRef.current || String(channelId) !== String(conversationIdRef.current)) return;
            sendToEngine({ cmd: "set-remote-answer", peerId: String(fromUserId), sdp: sdpAnswer });
        };
        const onReceiveIceCandidate = ({ channelId, fromUserId, candidate }) => {
            if (!conversationIdRef.current || String(channelId) !== String(conversationIdRef.current) || !candidate) return;
            sendToEngine({ cmd: "add-ice-candidate", peerId: String(fromUserId), candidate });
        };

        hubConnection.on("IncomingCallRing", onIncomingCallRing);
        hubConnection.on("UserJoinedDmCall", onUserJoinedDmCall);
        hubConnection.on("UserLeftDmCall", onUserLeftDmCall);
        hubConnection.on("CallEnded", onCallEnded);
        hubConnection.on("ReceiveOffer", onReceiveOffer);
        hubConnection.on("ReceiveAnswer", onReceiveAnswer);
        hubConnection.on("ReceiveIceCandidate", onReceiveIceCandidate);

        return () => {
            hubConnection.off("IncomingCallRing", onIncomingCallRing);
            hubConnection.off("UserJoinedDmCall", onUserJoinedDmCall);
            hubConnection.off("UserLeftDmCall", onUserLeftDmCall);
            hubConnection.off("CallEnded", onCallEnded);
            hubConnection.off("ReceiveOffer", onReceiveOffer);
            hubConnection.off("ReceiveAnswer", onReceiveAnswer);
            hubConnection.off("ReceiveIceCandidate", onReceiveIceCandidate);
        };
    }, [hubConnection, sendToEngine, addParticipant, removeParticipant, teardownIfEmpty, clearRingTimer]);

    // ---- Engine (WebView) message handling ----
    const handleWebViewMessage = useCallback(
        (event) => {
            let msg;
            try {
                msg = JSON.parse(event.nativeEvent.data);
            } catch {
                return;
            }

            const waiters = waitersRef.current[msg.evt];
            if (waiters && waiters.length) {
                waitersRef.current[msg.evt] = [];
                waiters.forEach((settle) => settle(msg));
            }

            if (__DEV__) {
                if (["engine-loaded", "ready", "local-stream-ready", "left"].includes(msg.evt)) {
                    console.log("[call-engine]", msg.evt);
                } else if (msg.evt === "error" || msg.evt === "local-stream-error") {
                    console.warn("[call-engine]", msg.evt, msg.message);
                }
            }

            const conversationId = conversationIdRef.current;
            if (!conversationId || !hubConnection) return;

            switch (msg.evt) {
                case "local-offer":
                    hubConnection.invoke("SendOffer", conversationId, msg.peerId, msg.sdp).catch(() => {});
                    break;
                case "local-answer":
                    hubConnection.invoke("SendAnswer", conversationId, msg.peerId, msg.sdp).catch(() => {});
                    break;
                case "ice-candidate":
                    hubConnection.invoke("SendIceCandidate", conversationId, msg.peerId, msg.candidate).catch(() => {});
                    break;
                default:
                    break;
            }
        },
        [hubConnection],
    );

    const endCall = useCallback(async () => {
        clearRingTimer();
        const conversationId = conversationIdRef.current;
        if (!conversationId) return;

        if (hubConnection) {
            try {
                await hubConnection.invoke("LeaveDmCall", conversationId);
            } catch {
                // Best-effort — the server also cleans up on disconnect.
            }
        }
        sendToEngine({ cmd: "leave" });

        conversationIdRef.current = null;
        pendingRingUserIdsRef.current = [];
        setActiveCall(null);
        setIsRinging(false);
        setIsMuted(false);
        setIsDeafened(false);
        isMutedRef.current = false;
        isDeafenedRef.current = false;
    }, [hubConnection, sendToEngine, clearRingTimer]);

    // Shared setup for both starting and accepting a call: grabs the mic and
    // registers the engine, but doesn't touch hub/ring state — the caller
    // decides what happens next (JoinDmCall + RingForCall vs just JoinDmCall).
    const prepareEngine = useCallback(async () => {
        if (voice.currentChannelId) await voice.leaveVoiceChannel();

        const hasPermission = await requestMicPermission();
        if (!hasPermission) {
            throw new Error("Ohne Mikrofonberechtigung kann kein Anruf gestartet werden.");
        }

        const iceServers = await fetchIceServers();
        sendToEngine({ cmd: "init", iceServers });
        sendToEngine({ cmd: "start-local" });
        await waitForEngineEvent(["local-stream-ready", "local-stream-error"]);
    }, [voice, sendToEngine, waitForEngineEvent]);

    const startCall = useCallback(
        async (conversationId, isGroup, memberUserIds, title) => {
            if (!hubConnection) {
                Alert.alert("Nicht verbunden", "Die Echtzeitverbindung ist noch nicht bereit. Bitte kurz warten und erneut versuchen.");
                return;
            }
            if (conversationIdRef.current) return;

            const id = String(conversationId);
            try {
                await prepareEngine();

                conversationIdRef.current = id;
                pendingRingUserIdsRef.current = memberUserIds.map(String);
                setIsRinging(true);
                setActiveCall({
                    conversationId: id,
                    isGroup,
                    title,
                    startedAt: Date.now(),
                    participants: { self: { name: user?.displayName || user?.username || "Du", muted: isMutedRef.current, deafened: isDeafenedRef.current, self: true } },
                });

                await hubConnection.invoke("JoinDmCall", id);
                for (const targetUserId of memberUserIds) {
                    hubConnection.invoke("RingForCall", String(targetUserId), id).catch(() => {});
                }

                navigate("Call");
            } catch (err) {
                sendToEngine({ cmd: "leave" });
                conversationIdRef.current = null;
                pendingRingUserIdsRef.current = [];
                setActiveCall(null);
                setIsRinging(false);
                Alert.alert("Anruf konnte nicht gestartet werden", err.message || String(err));
            }
        },
        [hubConnection, prepareEngine, sendToEngine, user],
    );

    const acceptCall = useCallback(async () => {
        if (!incomingCall || !hubConnection) return;
        const { conversationId, fromUserId, fromName } = incomingCall;
        clearRingTimer();
        setIncomingCall(null);

        try {
            await prepareEngine();

            conversationIdRef.current = conversationId;
            pendingRingUserIdsRef.current = [];
            setActiveCall({
                conversationId,
                isGroup: null,
                title: fromName,
                startedAt: Date.now(),
                participants: { self: { name: user?.displayName || user?.username || "Du", muted: isMutedRef.current, deafened: isDeafenedRef.current, self: true } },
            });

            await hubConnection.invoke("JoinDmCall", conversationId);
            navigate("Call");
        } catch (err) {
            sendToEngine({ cmd: "leave" });
            conversationIdRef.current = null;
            setActiveCall(null);
            hubConnection.invoke("EndCall", conversationId, fromUserId).catch(() => {});
            Alert.alert("Anruf konnte nicht angenommen werden", err.message || String(err));
        }
    }, [incomingCall, hubConnection, prepareEngine, sendToEngine, user, clearRingTimer]);

    const declineCall = useCallback(async () => {
        if (!incomingCall || !hubConnection) return;
        clearRingTimer();
        const { conversationId, fromUserId } = incomingCall;
        setIncomingCall(null);
        hubConnection.invoke("EndCall", conversationId, fromUserId).catch(() => {});
    }, [incomingCall, hubConnection, clearRingTimer]);

    const setMuted = useCallback(
        (muted) => {
            isMutedRef.current = muted;
            setIsMuted(muted);
            sendToEngine({ cmd: "set-muted", muted });
            setActiveCall((prev) => (prev?.participants.self ? { ...prev, participants: { ...prev.participants, self: { ...prev.participants.self, muted } } } : prev));
        },
        [sendToEngine],
    );

    const setDeafened = useCallback(
        (deafened) => {
            isDeafenedRef.current = deafened;
            setIsDeafened(deafened);
            sendToEngine({ cmd: "set-deafened", deafened });
            setActiveCall((prev) => (prev?.participants.self ? { ...prev, participants: { ...prev.participants, self: { ...prev.participants.self, deafened } } } : prev));
        },
        [sendToEngine],
    );

    const value = useMemo(
        () => ({
            incomingCall,
            activeCall,
            isRinging,
            isMuted,
            isDeafened,
            startCall,
            acceptCall,
            declineCall,
            endCall,
            setMuted,
            setDeafened,
        }),
        [incomingCall, activeCall, isRinging, isMuted, isDeafened, startCall, acceptCall, declineCall, endCall, setMuted, setDeafened],
    );

    return (
        <CallContext.Provider value={value}>
            {children}
            {/* Kept permanently mounted, same reasoning as VoiceContext's engine
                WebView — peer connections must survive navigation while a call
                is active. */}
            <View style={styles.hiddenEngine} pointerEvents="none">
                <WebView
                    ref={webviewRef}
                    originWhitelist={["*"]}
                    source={
                        Platform.OS === "android" && ANDROID_VOICE_ENGINE_URL
                            ? { uri: ANDROID_VOICE_ENGINE_URL, headers: { "ngrok-skip-browser-warning": "1" } }
                            : { html: VOICE_ENGINE_HTML, baseUrl: VOICE_ENGINE_BASE_URL }
                    }
                    onMessage={handleWebViewMessage}
                    javaScriptEnabled
                    domStorageEnabled
                    mediaPlaybackRequiresUserAction={false}
                    allowsInlineMediaPlayback
                    mediaCapturePermissionGrantType="grant"
                />
            </View>
        </CallContext.Provider>
    );
}

const styles = StyleSheet.create({
    hiddenEngine: {
        position: "absolute",
        top: 0,
        left: 0,
        width: 1,
        height: 1,
        opacity: 0,
    },
});

export function useCall() {
    return useContext(CallContext);
}
