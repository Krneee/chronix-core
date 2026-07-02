import * as signalR from "@microsoft/signalr";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { AppState, Vibration } from "react-native";
import { getHubUrl, getToken } from "../api/api";
import { useAuth } from "../auth/AuthContext";

// How many @mentions we keep around for the Alerts screen. Older ones just fall off.
const MAX_STORED_MENTIONS = 50;
// Same idea for "you were kicked/banned from a server" alerts.
const MAX_STORED_SERVER_ALERTS = 30;

// Defaults for the "Notifications" panel in Settings. Each flag is checked in
// the ReceiveNotification handler below to decide whether/how to surface an
// incoming DM or @mention as an in-app toast.
const DEFAULT_NOTIFICATION_SETTINGS = {
  pushEnabled: true, // master switch — off mutes every toast below, no matter what
  dmEnabled: true, // show a toast for direct messages
  mentionEnabled: true, // show a toast when someone @mentions you in a channel
  soundEnabled: true, // vibrate when a toast is shown (see note near Vibration.vibrate)
  showPreview: true, // off replaces the message text in the toast with a generic line
};

const PresenceContext = createContext({
  presence: {},
  updateStatus: async () => {},
  notification: null,
  dismissNotification: () => {},
  mentions: [],
  clearMentions: () => {},
  serverAlerts: [],
  clearServerAlerts: () => {},
  notificationSettings: DEFAULT_NOTIFICATION_SETTINGS,
  updateNotificationSetting: () => {},
});

export function PresenceProvider({ children }) {
  const { user } = useAuth();
  const [presence, setPresence] = useState({});
  // Latest unread notification to show as a toast (DM, or a channel message that @mentions us).
  const [notification, setNotification] = useState(null);
  // Persisted list of mentions so they still show up in the Alerts screen
  // after the toast has disappeared (or the app was restarted).
  const [mentions, setMentions] = useState([]);
  // Persisted list of "removed from server" alerts (kick/ban), shown on the
  // Alerts screen the same way mentions are.
  const [serverAlerts, setServerAlerts] = useState([]);
  const [typingUsers, setTypingUsers] = useState({});
  // Backs the "Notifications" panel in Settings. Loaded from AsyncStorage per
  // account (see notificationSettingsKey below) so choices survive restarts.
  const [notificationSettings, setNotificationSettings] = useState(DEFAULT_NOTIFICATION_SETTINGS);
  const connectionRef = useRef(null);
  // Mirrors connectionRef as state — refs don't trigger re-renders, so
  // consumers that need to attach hub listeners exactly once per connection
  // (e.g. VoiceContext) can depend on this instead of connectionRef.current,
  // which would otherwise silently miss the initial connection if their own
  // effect happens to run before this one does.
  const [hubConnection, setHubConnection] = useState(null);
  // The SignalR "ReceiveNotification" callback is registered once per socket
  // connection (inside the `userId` effect further down) and would otherwise
  // close over whatever notificationSettings looked like at that time. This
  // ref lets the callback always read the current settings instead.
  const notificationSettingsRef = useRef(notificationSettings);
  notificationSettingsRef.current = notificationSettings;

  // Only the id matters for the effects below — using it instead of the whole
  // `user` object means we don't tear down/reconnect the socket every time
  // AuthContext re-creates the user object (e.g. after a profile edit).
  const userId = user?.id ?? null;

  // Each account gets its own saved mention list on this device.
  const mentionsKey = userId ? `chronix_mentions_${userId}` : null;
  const serverAlertsKey = userId ? `chronix_server_alerts_${userId}` : null;
  const notificationSettingsKey = userId ? `chronix_notification_settings_${userId}` : null;

  // Load this account's saved notification preferences (or fall back to the
  // defaults for a first-time user) whenever the logged-in account changes.
  useEffect(() => {
    if (!notificationSettingsKey) {
      setNotificationSettings(DEFAULT_NOTIFICATION_SETTINGS);
      return;
    }
    (async () => {
      const raw = await AsyncStorage.getItem(notificationSettingsKey);
      setNotificationSettings(raw ? { ...DEFAULT_NOTIFICATION_SETTINGS, ...JSON.parse(raw) } : DEFAULT_NOTIFICATION_SETTINGS);
    })();
  }, [notificationSettingsKey]);

  useEffect(() => {
    if (!mentionsKey) {
      setMentions([]);
      return;
    }
    (async () => {
      const raw = await AsyncStorage.getItem(mentionsKey);
      setMentions(raw ? JSON.parse(raw) : []);
    })();
  }, [mentionsKey]);

  useEffect(() => {
    if (!serverAlertsKey) {
      setServerAlerts([]);
      return;
    }
    (async () => {
      const raw = await AsyncStorage.getItem(serverAlertsKey);
      setServerAlerts(raw ? JSON.parse(raw) : []);
    })();
  }, [serverAlertsKey]);

  useEffect(() => {
    if (!userId) return;

    const connection = new signalR.HubConnectionBuilder()
      .withUrl(getHubUrl(), { accessTokenFactory: () => getToken() })
      .withAutomaticReconnect()
      .build();

    connection.on("PresenceChanged", ({ userId: changedId, status }) => {
      setPresence((prev) => ({ ...prev, [changedId]: status }));
    });

    // The backend sends this for every new DM and every new channel message.
    // We only want to surface a toast for DMs (always) and channel messages
    // that actually @mention us — anything else would be too noisy.
    // Ids are compared with Number(...) because one side can come back as a
    // string depending on how it was round-tripped through JSON/storage.
    connection.on("ReceiveNotification", (n) => {
      // "You were kicked/banned from a server" — always relevant to us since
      // the backend only sends it to the affected user. Persist it for the
      // Alerts screen and surface a toast.
      if (n.kind === "server_removed") {
        setNotification(n);
        setServerAlerts((prev) => {
          const next = [
            { ...n, id: `${n.serverId}-${n.action}-${n.createdAt}` },
            ...prev,
          ].slice(0, MAX_STORED_SERVER_ALERTS);
          if (serverAlertsKey)
            AsyncStorage.setItem(serverAlertsKey, JSON.stringify(next)).catch(() => {});
          return next;
        });
        return;
      }

      const isMention =
        n.kind === "channel" &&
        (n.mentionedUserIds || []).some((id) => Number(id) === Number(userId));
      const isDm = n.kind === "dm";
      if (!isDm && !isMention) return;

      // Mentions are always recorded for the Alerts screen — that list isn't
      // affected by the toast/sound preferences checked further below, which
      // only control the live pop-up.
      if (isMention) {
        setMentions((prev) => {
          const next = [
            { ...n, id: `${n.channelId}-${n.createdAt}-${n.authorId}` },
            ...prev,
          ].slice(0, MAX_STORED_MENTIONS);
          if (mentionsKey)
            AsyncStorage.setItem(mentionsKey, JSON.stringify(next)).catch(
              () => {},
            );
          return next;
        });
      }

      const settings = notificationSettingsRef.current;
      // Master switch: with push notifications off, nothing below fires.
      if (!settings.pushEnabled) return;
      // Per-kind switches: a DM only pops a toast if DMs are enabled, a
      // mention only if mentions are enabled.
      if (isDm && !settings.dmEnabled) return;
      if (isMention && !settings.mentionEnabled) return;

      // showPreview controls whether NotificationToast renders n.content or a
      // generic "New message" line — see its use in NotificationToast.js.
      setNotification({ ...n, isMention, showPreview: settings.showPreview });

      // No bundled notification sound asset yet, so a short vibration stands
      // in as the audible/haptic cue for "Notification Sounds" until one is
      // added (swap this for an Audio.Sound.playAsync call at that point).
      if (settings.soundEnabled) Vibration.vibrate(200);
    });

    connection.on("UserTyping", ({ channelId, userId, username }) => {
      setTypingUsers((prev) => ({ ...prev, [`channel-${channelId}`]: { ...prev[`channel-${channelId}`], [userId]: username } }));
    });
    connection.on("UserStoppedTyping", ({ channelId, userId }) => {
      setTypingUsers((prev) => {
        const group = { ...prev[`channel-${channelId}`] };
        delete group[userId];
        return { ...prev, [`channel-${channelId}`]: group };
      });
    });
    connection.on("DmUserTyping", ({ conversationId, userId, username }) => {
      setTypingUsers((prev) => ({ ...prev, [`dm-${conversationId}`]: { ...prev[`dm-${conversationId}`], [userId]: username } }));
    });
    connection.on("DmUserStoppedTyping", ({ conversationId, userId }) => {
      setTypingUsers((prev) => {
        const group = { ...prev[`dm-${conversationId}`] };
        delete group[userId];
        return { ...prev, [`dm-${conversationId}`]: group };
      });
    });

    // Tracks the in-flight start() call so stop() never races against it —
    // calling stop() while start() is still negotiating throws "The
    // connection was stopped during negotiation."
    let startPromise = connection.start().catch(() => {});
    connectionRef.current = connection;
    setHubConnection(connection);

    // Don't keep a socket open while the app is backgrounded — disconnect
    // and reconnect explicitly so we don't sit in a half-dead connection.
    //
    // The "leaving active" case is debounced: Android briefly pauses the
    // Activity (and AppState fires a non-"active" change) for things like
    // the native microphone permission dialog during a voice-channel join —
    // without this delay, that split-second blip tore down the socket and
    // reconnected it a moment later, right in the middle of the voice
    // engine's getUserMedia() call. A real backgrounding is easily longer
    // than this delay, so it still disconnects as before; only sub-second
    // blips are absorbed.
    const BACKGROUND_DISCONNECT_DELAY_MS = 2000;
    let pendingStopTimer = null;

    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        if (pendingStopTimer) {
          clearTimeout(pendingStopTimer);
          pendingStopTimer = null;
        }
        if (connection.state === signalR.HubConnectionState.Disconnected) {
          startPromise = connection.start().catch(() => {});
        }
      } else {
        if (pendingStopTimer) clearTimeout(pendingStopTimer);
        pendingStopTimer = setTimeout(() => {
          pendingStopTimer = null;
          // Wait for any pending start() before stopping, instead of firing
          // both at once.
          startPromise.finally(() => {
            if (connection.state !== signalR.HubConnectionState.Disconnected) {
              connection.stop().catch(() => {});
            }
          });
        }, BACKGROUND_DISCONNECT_DELAY_MS);
      }
    });

    return () => {
      sub.remove();
      if (pendingStopTimer) clearTimeout(pendingStopTimer);
      startPromise.finally(() => {
        const stop = () => connection.stop().catch(() => {});
        if (connection.state === signalR.HubConnectionState.Connected) {
          connection
            .invoke("UpdatePresence", 0)
            .catch(() => {})
            .finally(stop);
        } else {
          stop();
        }
      });
      connectionRef.current = null;
      setHubConnection(null);
    };
  }, [userId, mentionsKey, serverAlertsKey]);

  const updateStatus = async (status) => {
    await connectionRef.current?.invoke("UpdatePresence", status);
  };

  const dismissNotification = () => setNotification(null);

  // Called once the user has opened the Alerts screen and seen the mentions.
  const clearMentions = () => {
    setMentions([]);
    if (mentionsKey)
      AsyncStorage.setItem(mentionsKey, JSON.stringify([])).catch(() => {});
  };

  const clearServerAlerts = () => {
    setServerAlerts([]);
    if (serverAlertsKey)
      AsyncStorage.setItem(serverAlertsKey, JSON.stringify([])).catch(() => {});
  };

  // Flips one or more flags in the Notifications panel (e.g. { dmEnabled: false })
  // and persists the merged result so it's still set after an app restart.
  const updateNotificationSetting = (patch) => {
    setNotificationSettings((prev) => {
      const next = { ...prev, ...patch };
      if (notificationSettingsKey)
        AsyncStorage.setItem(notificationSettingsKey, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  return (
    <PresenceContext.Provider
      value={{
        presence,
        updateStatus,
        notification,
        dismissNotification,
        mentions,
        clearMentions,
        serverAlerts,
        clearServerAlerts,
        typingUsers,
        connectionRef,
        hubConnection,
        notificationSettings,
        updateNotificationSetting,
      }}
    >
      {children}
    </PresenceContext.Provider>
  );
}

export function usePresence() {
  return useContext(PresenceContext);
}
