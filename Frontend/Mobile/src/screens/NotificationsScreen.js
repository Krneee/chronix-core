import { useCallback, useMemo, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import ScreenHeader from "../components/ScreenHeader";
import { invitesApi } from "../api/servers";
import { usePresence } from "../realtime/PresenceContext";
import { useTheme } from "../theme/ThemeContext";

export default function NotificationsScreen({ navigation }) {
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const { mentions, clearMentions, serverAlerts, clearServerAlerts } = usePresence();
    const [invites, setInvites] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [processingId, setProcessingId] = useState(null);

    const load = useCallback(async () => {
        setIsLoading(true);
        setError("");
        try {
            const data = await invitesApi.received();
            setInvites(data);
        } catch (err) {
            setError(err.message || "Failed to load notifications");
        } finally {
            setIsLoading(false);
        }
    }, []);

    useFocusEffect(
        useCallback(() => {
            load();
            // Opening this screen counts as having seen the pending mentions
            // and server alerts.
            return () => {
                clearMentions();
                clearServerAlerts();
            };
        }, [load, clearMentions, clearServerAlerts])
    );

    const acceptInvite = async (id) => {
        if (processingId) return;
        setProcessingId(id);
        try {
            await invitesApi.accept(id);
            load();
        } catch (err) {
            setError(err.message || "Could not accept invite");
        } finally {
            setProcessingId(null);
        }
    };

    const declineInvite = async (id) => {
        if (processingId) return;
        setProcessingId(id);
        try {
            await invitesApi.decline(id);
            load();
        } catch (err) {
            setError(err.message || "Could not decline invite");
        } finally {
            setProcessingId(null);
        }
    };

    // Both lists are small, so just merge them into one feed instead of
    // building separate sections — invites first since they need action.
    const items = [
        ...invites.map((inv) => ({ ...inv, _type: "invite" })),
        ...serverAlerts.map((a) => ({ ...a, _type: "server_removed" })),
        ...mentions.map((m) => ({ ...m, _type: "mention" })),
    ];

    return (
        <SafeAreaView style={styles.container} edges={["top"]}>
            <ScreenHeader eyebrow="Stay in the loop" title="Alerts" />

            {isLoading ? (
                <ActivityIndicator color={colors.accentStart} style={{ marginTop: 24 }} />
            ) : (
                <>
                    {error ? <Text style={styles.error}>{error}</Text> : null}
                    <FlatList
                        data={items}
                        keyExtractor={(item, index) => `${item._type}-${item.id}-${index}`}
                        contentContainerStyle={styles.list}
                        ListEmptyComponent={<Text style={styles.empty}>Nothing new right now.</Text>}
                        renderItem={({ item }) => {
                            if (item._type === "invite") {
                                return (
                                    <View style={styles.card}>
                                        <Text style={styles.cardText}>
                                            <Text style={styles.bold}>{item.creatorName}</Text> invited you to{" "}
                                            <Text style={styles.bold}>{item.serverName}</Text>
                                        </Text>
                                        <View style={styles.actions}>
                                            <Pressable style={styles.acceptBtn} onPress={() => acceptInvite(item.id)} disabled={!!processingId}>
                                                <Text style={styles.acceptBtnText}>{processingId === item.id ? "…" : "Accept"}</Text>
                                            </Pressable>
                                            <Pressable style={styles.declineBtn} onPress={() => declineInvite(item.id)} disabled={!!processingId}>
                                                <Text style={styles.declineBtnText}>{processingId === item.id ? "…" : "Decline"}</Text>
                                            </Pressable>
                                        </View>
                                    </View>
                                );
                            }
                            if (item._type === "server_removed") {
                                const wasBanned = item.action === "banned";
                                return (
                                    <View style={[styles.card, styles.dangerCard]}>
                                        <Text style={styles.cardText}>
                                            You were {wasBanned ? "banned from" : "kicked from"}{" "}
                                            <Text style={styles.bold}>{item.serverName}</Text>
                                        </Text>
                                        <Text style={styles.mentionBody}>
                                            {wasBanned
                                                ? "You can't rejoin until you're unbanned."
                                                : "You can rejoin with a new invite."}
                                        </Text>
                                    </View>
                                );
                            }
                            return (
                                <Pressable
                                    style={styles.card}
                                    onPress={() =>
                                        navigation.navigate("Servers", {
                                            screen: "Chat",
                                            params: { mode: "channel", channelId: item.channelId },
                                        })
                                    }
                                >
                                    <Text style={styles.cardText}>
                                        <Text style={styles.bold}>{item.authorName}</Text> mentioned you
                                    </Text>
                                    <Text style={styles.mentionBody} numberOfLines={2}>{item.content}</Text>
                                </Pressable>
                            );
                        }}
                    />
                </>
            )}
        </SafeAreaView>
    );
}

const createStyles = (colors) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14 },
    eyebrow: { color: colors.accentEnd, fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 1 },
    title: { color: colors.text, fontSize: 24, fontWeight: "800", marginTop: 2 },
    list: { padding: 14, gap: 10 },
    card: {
        backgroundColor: colors.bgSidebar,
        borderWidth: 1,
        borderColor: colors.accentStart + "55",
        borderRadius: 16,
        padding: 14,
        gap: 10,
    },
    dangerCard: { borderColor: colors.danger + "77" },
    cardText: { color: colors.textBody, fontSize: 13, lineHeight: 18 },
    mentionBody: { color: colors.textMuted, fontSize: 12, lineHeight: 16 },
    bold: { fontWeight: "700", color: colors.text },
    actions: { flexDirection: "row", gap: 8 },
    acceptBtn: { backgroundColor: colors.accentStart, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 7 },
    acceptBtnText: { color: "#fff", fontSize: 12, fontWeight: "700" },
    declineBtn: { backgroundColor: colors.bgInput, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 7 },
    declineBtnText: { color: colors.text, fontSize: 12, fontWeight: "700" },
    empty: { color: colors.textMuted, fontSize: 13, padding: 12 },
    error: { color: colors.danger, padding: 12, fontSize: 13 },
});
