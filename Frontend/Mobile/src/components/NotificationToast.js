import { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePresence } from "../realtime/PresenceContext";
import { useTheme } from "../theme/ThemeContext";
import { navigate } from "../navigation/navigationRef";

const AUTO_DISMISS_MS = 4000;

// Small banner shown over whatever screen is currently open, for incoming DMs
// and channel messages that @mention us. Lives in App.js so it works no
// matter which tab/screen is focused.
export default function NotificationToast() {
    const { notification, dismissNotification } = usePresence();
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();

    useEffect(() => {
        if (!notification) return;
        const timer = setTimeout(dismissNotification, AUTO_DISMISS_MS);
        return () => clearTimeout(timer);
    }, [notification, dismissNotification]);

    if (!notification) return null;

    const isDm = notification.kind === "dm";
    const isServerRemoved = notification.kind === "server_removed";

    let title;
    let body;
    if (isServerRemoved) {
        const verb = notification.action === "banned" ? "banned from" : "removed from";
        title = `You were ${verb} ${notification.serverName}`;
        body = notification.action === "banned"
            ? "You can't rejoin until you're unbanned."
            : "You can rejoin with a new invite.";
    } else if (isDm) {
        title = notification.authorName;
        // "Show message previews" toggle in Settings — when off, the toast
        // still tells you who messaged but hides the actual text.
        body = notification.showPreview === false ? "Sent you a message" : notification.content;
    } else {
        title = `${notification.authorName} mentioned you`;
        body = notification.showPreview === false ? "Tap to view the message" : notification.content;
    }

    const handlePress = () => {
        dismissNotification();
        // Nowhere useful to send someone who was just removed from a server —
        // just dismiss the toast.
        if (isServerRemoved) return;
        if (isDm) {
            navigate("Direct Messages", {
                screen: "Chat",
                params: { mode: "dm", friendId: notification.authorId, title: notification.authorName },
            });
        } else {
            // Channel name isn't included in the notification payload, so ChatScreen
            // falls back to showing the channel id until the message list loads.
            navigate("Servers", {
                screen: "Chat",
                params: { mode: "channel", channelId: notification.channelId },
            });
        }
    };

    return (
        <Pressable
            onPress={handlePress}
            style={[styles.wrap, { top: insets.top + 8, backgroundColor: colors.bgElevated, borderColor: colors.border }]}
        >
            <View style={[styles.dot, { backgroundColor: isServerRemoved ? colors.danger : colors.accentStart }]} />
            <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>{title}</Text>
                <Text style={[styles.body, { color: colors.textSecondary }]} numberOfLines={2}>{body}</Text>
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    wrap: {
        position: "absolute",
        left: 12,
        right: 12,
        zIndex: 999,
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        borderRadius: 14,
        borderWidth: 1,
        paddingHorizontal: 14,
        paddingVertical: 12,
        shadowColor: "#000",
        shadowOpacity: 0.25,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 4 },
        elevation: 6,
    },
    dot: { width: 8, height: 8, borderRadius: 4 },
    title: { fontSize: 13, fontWeight: "700" },
    body: { fontSize: 12, marginTop: 2 },
});
