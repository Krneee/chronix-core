import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Alert, PermissionsAndroid, Platform, StyleSheet, View } from "react-native";
import WebView from "react-native-webview";
import { api } from "../api/api";
import { useAuth } from "../auth/AuthContext";
import { usePresence } from "../realtime/PresenceContext";
import { VOICE_ENGINE_BASE_URL, VOICE_ENGINE_HTML } from "./voiceEngineHtml";

// Same signaling protocol as Frontend/Web/app/js/voice.js: whoever is already
// in the channel offers to a newcomer (not the other way around), matching
// what ChatHub.cs actually broadcasts, not the flow described in its comments.

// The engine itself now retries getUserMedia once internally (up to two 8s
// attempts, see voiceEngineHtml.js) before giving up — this must stay safely
// above that, or we'd time out here first and never see the engine's own,
// more specific error.
const ENGINE_EVENT_TIMEOUT_MS = 20000;

// Android can NOT load the engine as inline html: react-native-webview's
// `source={{ html, baseUrl }}` goes through loadDataWithBaseURL, which
// Chromium commits browser-side as a data: URL. Only the renderer-side
// document adopts the fake https baseUrl (which is why isSecureContext
// reports true), but the browser-side media-permission pipeline sees the
// data: scheme and silently DROPS the microphone request before it ever
// reaches the Java onPermissionRequest handler — getUserMedia then hangs
// forever, never resolving or rejecting (react-native-webview#2004; same
// class of restriction Google documents for file:// URLs). iOS/WKWebView
// has no such renderer/browser origin split, so inline html works there.
//
// Fix: on Android the engine page must be loaded from a real https URL.
// For local testing: `node scripts/serve-voice-engine.mjs` + `npx ngrok
// http 8788`, then paste the https URL here. For production this should
// point at a permanently hosted copy (e.g. the backend, once it has TLS).
// Empty string = fall back to inline html (Android voice will then hang;
// iOS is unaffected either way).
const ANDROID_VOICE_ENGINE_URL = "";

const VoiceContext = createContext({
    currentChannelId: null,
    currentChannelName: null,
    participants: {},
    isConnecting: false,
    isMuted: false,
    isDeafened: false,
    joinVoiceChannel: async () => {},
    leaveVoiceChannel: async () => {},
    setMuted: () => {},
    setDeafened: () => {},
});

async function requestMicPermission() {
    if (Platform.OS !== "android") return true;
    try {
        // Skip the request entirely if already granted — request() alone
        // should already no-op in that case, but some OEM permission
        // managers have been reported to re-show the dialog anyway if it's
        // called unconditionally. This doesn't help if the user picked
        // Android's "Only this time" option on the dialog itself, though —
        // that's an OS-level one-time grant that expires on its own and
        // nothing in app code can prevent it from re-prompting.
        const alreadyGranted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
        if (alreadyGranted) return true;

        const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
            title: "Mikrofonzugriff",
            message: "Chronix Core benötigt Zugriff auf dein Mikrofon, um an Voice-Kanälen teilzunehmen.",
            buttonPositive: "Erlauben",
            buttonNegative: "Ablehnen",
        });
        return granted === PermissionsAndroid.RESULTS.GRANTED;
    } catch {
        return false;
    }
}

async function fetchIceServers() {
    try {
        const creds = await api.get("/voice/turn-credentials");
        return [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: creds.urls, username: creds.username, credential: creds.password },
        ];
    } catch {
        return [{ urls: "stun:stun.l.google.com:19302" }];
    }
}

export function VoiceProvider({ children }) {
    const { hubConnection } = usePresence();
    const { user } = useAuth();

    const webviewRef = useRef(null);
    const currentChannelIdRef = useRef(null);
    const isMutedRef = useRef(false);
    const isDeafenedRef = useRef(false);
    // evtName -> array of resolver functions waiting on that engine event.
    const waitersRef = useRef({});

    const [currentChannelId, setCurrentChannelId] = useState(null);
    const [currentChannelName, setCurrentChannelName] = useState(null);
    const [participants, setParticipants] = useState({});
    const [isConnecting, setIsConnecting] = useState(false);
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
                reject(new Error("Zeitüberschreitung beim Verbinden mit der Voice-Engine."));
            }, timeoutMs);
            const settle = (msg) => {
                clearTimeout(timer);
                cleanup();
                if (msg.evt === "local-stream-error" || msg.evt === "error") {
                    reject(new Error(msg.message || "Voice-Engine-Fehler"));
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

    const addParticipant = useCallback(async (userId, extra = {}) => {
        setParticipants((prev) => {
            if (prev[userId]) return prev;
            return { ...prev, [userId]: { name: `User ${userId}`, muted: false, deafened: false, self: false, ...extra } };
        });
        try {
            const u = await api.get(`/users/${userId}`);
            setParticipants((prev) => (prev[userId] ? { ...prev, [userId]: { ...prev[userId], name: u.displayName || u.username } } : prev));
        } catch {
            // Keep the fallback "User {id}" name if the lookup fails.
        }
    }, []);

    const removeParticipant = useCallback((userId) => {
        setParticipants((prev) => {
            if (!prev[userId]) return prev;
            const next = { ...prev };
            delete next[userId];
            return next;
        });
    }, []);

    // ---- Hub listeners, attached to the single shared PresenceContext connection ----
    useEffect(() => {
        if (!hubConnection) return;

        const onUserJoinedVoice = ({ channelId, userId }) => {
            if (String(channelId) !== String(currentChannelIdRef.current) || !userId) return;
            sendToEngine({ cmd: "create-offer", peerId: String(userId) });
            addParticipant(userId);
        };
        const onUserLeftVoice = ({ channelId, userId }) => {
            if (String(channelId) !== String(currentChannelIdRef.current)) return;
            sendToEngine({ cmd: "close-peer", peerId: String(userId) });
            removeParticipant(userId);
        };
        const onVoiceStateUpdated = ({ userId, isMuted: muted, isDeafened: deafened }) => {
            setParticipants((prev) => (prev[userId] ? { ...prev, [userId]: { ...prev[userId], muted, deafened } } : prev));
        };
        const onReceiveOffer = ({ fromUserId, sdpOffer }) => {
            if (!currentChannelIdRef.current) return;
            sendToEngine({ cmd: "set-remote-offer", peerId: String(fromUserId), sdp: sdpOffer });
            addParticipant(fromUserId);
        };
        const onReceiveAnswer = ({ fromUserId, sdpAnswer }) => {
            sendToEngine({ cmd: "set-remote-answer", peerId: String(fromUserId), sdp: sdpAnswer });
        };
        const onReceiveIceCandidate = ({ fromUserId, candidate }) => {
            if (!candidate) return;
            sendToEngine({ cmd: "add-ice-candidate", peerId: String(fromUserId), candidate });
        };

        hubConnection.on("UserJoinedVoice", onUserJoinedVoice);
        hubConnection.on("UserLeftVoice", onUserLeftVoice);
        hubConnection.on("VoiceStateUpdated", onVoiceStateUpdated);
        hubConnection.on("ReceiveOffer", onReceiveOffer);
        hubConnection.on("ReceiveAnswer", onReceiveAnswer);
        hubConnection.on("ReceiveIceCandidate", onReceiveIceCandidate);

        return () => {
            hubConnection.off("UserJoinedVoice", onUserJoinedVoice);
            hubConnection.off("UserLeftVoice", onUserLeftVoice);
            hubConnection.off("VoiceStateUpdated", onVoiceStateUpdated);
            hubConnection.off("ReceiveOffer", onReceiveOffer);
            hubConnection.off("ReceiveAnswer", onReceiveAnswer);
            hubConnection.off("ReceiveIceCandidate", onReceiveIceCandidate);
        };
    }, [hubConnection, sendToEngine, addParticipant, removeParticipant]);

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

            // Surfaces engine-side diagnostics (getUserMedia errors, ICE/peer
            // connection state, the "did the WebView even load" heartbeat) in
            // the Metro/device log — the only window into the hidden WebView,
            // since it has no visible UI. Runs unconditionally (before the
            // "joined a channel" guard below) because events like
            // "engine-loaded" and "local-stream-error" fire before any
            // channel is joined. See docs/VOICE_TESTING.md.
            if (__DEV__) {
                if (["engine-loaded", "ready", "local-stream-ready", "left"].includes(msg.evt)) {
                    console.log("[voice-engine]", msg.evt);
                } else if (msg.evt === "peer-connection-state") {
                    console.log("[voice-engine] peer", msg.peerId, "->", msg.state);
                } else if (msg.evt === "error" || msg.evt === "local-stream-error") {
                    console.warn("[voice-engine]", msg.evt, msg.message);
                } else if (msg.evt === "log") {
                    console.log("[voice-engine]", msg.message);
                }
            }

            const channelId = currentChannelIdRef.current;
            if (!channelId || !hubConnection) return;

            switch (msg.evt) {
                case "local-offer":
                    hubConnection.invoke("SendOffer", channelId, msg.peerId, msg.sdp).catch(() => {});
                    break;
                case "local-answer":
                    hubConnection.invoke("SendAnswer", channelId, msg.peerId, msg.sdp).catch(() => {});
                    break;
                case "ice-candidate":
                    hubConnection.invoke("SendIceCandidate", channelId, msg.peerId, msg.candidate).catch(() => {});
                    break;
                default:
                    break;
            }
        },
        [hubConnection],
    );

    const leaveVoiceChannel = useCallback(async () => {
        const channelId = currentChannelIdRef.current;
        if (!channelId) return;

        if (hubConnection) {
            try {
                await hubConnection.invoke("LeaveVoiceChannel", channelId);
            } catch {
                // Best-effort — the server also cleans up on disconnect.
            }
        }
        sendToEngine({ cmd: "leave" });

        currentChannelIdRef.current = null;
        setCurrentChannelId(null);
        setCurrentChannelName(null);
        setParticipants({});
        setIsMuted(false);
        setIsDeafened(false);
        isMutedRef.current = false;
        isDeafenedRef.current = false;
    }, [hubConnection, sendToEngine]);

    const joinVoiceChannel = useCallback(
        async (channelId, channelName) => {
            if (!hubConnection) {
                Alert.alert("Nicht verbunden", "Die Echtzeitverbindung ist noch nicht bereit. Bitte kurz warten und erneut versuchen.");
                return;
            }
            const id = String(channelId);
            if (currentChannelIdRef.current === id) return;
            if (currentChannelIdRef.current) await leaveVoiceChannel();

            const hasPermission = await requestMicPermission();
            if (!hasPermission) {
                Alert.alert("Mikrofonzugriff verweigert", "Ohne Mikrofonberechtigung kann kein Voice-Kanal beigetreten werden.");
                return;
            }

            setIsConnecting(true);
            try {
                const iceServers = await fetchIceServers();
                sendToEngine({ cmd: "init", iceServers });

                sendToEngine({ cmd: "start-local" });
                await waitForEngineEvent(["local-stream-ready", "local-stream-error"]);

                currentChannelIdRef.current = id;
                setCurrentChannelId(id);
                setCurrentChannelName(channelName);
                setParticipants({
                    self: { name: user?.displayName || user?.username || "Du", muted: isMutedRef.current, deafened: isDeafenedRef.current, self: true },
                });

                await hubConnection.invoke("JoinVoiceChannel", id);
            } catch (err) {
                sendToEngine({ cmd: "leave" });
                currentChannelIdRef.current = null;
                setCurrentChannelId(null);
                setCurrentChannelName(null);
                setParticipants({});
                Alert.alert("Voice-Kanal konnte nicht beigetreten werden", err.message || String(err));
            } finally {
                setIsConnecting(false);
            }
        },
        [hubConnection, leaveVoiceChannel, sendToEngine, user, waitForEngineEvent],
    );

    const setMuted = useCallback(
        (muted) => {
            isMutedRef.current = muted;
            setIsMuted(muted);
            sendToEngine({ cmd: "set-muted", muted });
            setParticipants((prev) => (prev.self ? { ...prev, self: { ...prev.self, muted } } : prev));
            if (currentChannelIdRef.current && hubConnection) {
                hubConnection.invoke("UpdateVoiceState", currentChannelIdRef.current, muted, isDeafenedRef.current).catch(() => {});
            }
        },
        [hubConnection, sendToEngine],
    );

    const setDeafened = useCallback(
        (deafened) => {
            isDeafenedRef.current = deafened;
            setIsDeafened(deafened);
            sendToEngine({ cmd: "set-deafened", deafened });
            setParticipants((prev) => (prev.self ? { ...prev, self: { ...prev.self, deafened } } : prev));
            if (currentChannelIdRef.current && hubConnection) {
                hubConnection.invoke("UpdateVoiceState", currentChannelIdRef.current, isMutedRef.current, deafened).catch(() => {});
            }
        },
        [hubConnection, sendToEngine],
    );

    const value = useMemo(
        () => ({
            currentChannelId,
            currentChannelName,
            participants,
            isConnecting,
            isMuted,
            isDeafened,
            joinVoiceChannel,
            leaveVoiceChannel,
            setMuted,
            setDeafened,
        }),
        [currentChannelId, currentChannelName, participants, isConnecting, isMuted, isDeafened, joinVoiceChannel, leaveVoiceChannel, setMuted, setDeafened],
    );

    return (
        <VoiceContext.Provider value={value}>
            {children}
            {/* Kept permanently mounted (not conditionally rendered) so peer
                connections survive navigation while a call is active — only
                its content, not its presence, is controlled by voice state. */}
            <View style={styles.hiddenEngine} pointerEvents="none">
                <WebView
                    ref={webviewRef}
                    originWhitelist={["*"]}
                    source={
                        Platform.OS === "android" && ANDROID_VOICE_ENGINE_URL
                            ? {
                                  uri: ANDROID_VOICE_ENGINE_URL,
                                  // ngrok's free tier serves an HTML interstitial to
                                  // browser user agents unless this header is present —
                                  // without it the WebView would load the warning page
                                  // instead of the engine. Harmless for other hosts.
                                  headers: { "ngrok-skip-browser-warning": "1" },
                              }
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
        </VoiceContext.Provider>
    );
}

const styles = StyleSheet.create({
    // Positioned INSIDE the visible viewport (top/left: 0) and hidden purely
    // via opacity — WebViews placed fully off-screen (large negative
    // top/left) have been reported to unreliably load/execute their content
    // on Android (react-native-webview#788: "~95%" failure when off-screen),
    // which matches the flaky getUserMedia hangs seen in testing. Kept at
    // 1x1px so it's still visually a no-op.
    hiddenEngine: {
        position: "absolute",
        top: 0,
        left: 0,
        width: 1,
        height: 1,
        opacity: 0,
    },
});

export function useVoice() {
    return useContext(VoiceContext);
}
