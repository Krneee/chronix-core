import * as signalR from "@microsoft/signalr";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { getHubUrl, getToken } from "../api/api";
import { useAuth } from "../auth/AuthContext";

// How many @mentions we keep around for the Alerts screen. Older ones just fall off.
const MAX_STORED_MENTIONS = 50;
// Same idea for "you were kicked/banned from a server" alerts.
const MAX_STORED_SERVER_ALERTS = 30;

const PresenceContext = createContext({
  presence: {},
  updateStatus: async () => {},
  notification: null,
  dismissNotification: () => {},
  mentions: [],
  clearMentions: () => {},
  serverAlerts: [],
  clearServerAlerts: () => {},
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
  const connectionRef = useRef(null);

  // Only the id matters for the effects below — using it instead of the whole
  // `user` object means we don't tear down/reconnect the socket every time
  // AuthContext re-creates the user object (e.g. after a profile edit).
  const userId = user?.id ?? null;

  // Each account gets its own saved mention list on this device.
  const mentionsKey = userId ? `chronix_mentions_${userId}` : null;
  const serverAlertsKey = userId ? `chronix_server_alerts_${userId}` : null;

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

      setNotification({ ...n, isMention });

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

    // Don't keep a socket open while the app is backgrounded — disconnect
    // and reconnect explicitly so we don't sit in a half-dead connection.
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        if (connection.state === signalR.HubConnectionState.Disconnected) {
          startPromise = connection.start().catch(() => {});
        }
      } else {
        // Wait for any pending start() before stopping, instead of firing
        // both at once.
        startPromise.finally(() => {
          if (connection.state !== signalR.HubConnectionState.Disconnected) {
            connection.stop().catch(() => {});
          }
        });
      }
    });

    return () => {
      sub.remove();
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
      }}
    >
      {children}
    </PresenceContext.Provider>
  );
}

export function usePresence() {
  return useContext(PresenceContext);
}
