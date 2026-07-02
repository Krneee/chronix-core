import { useCallback, useMemo, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import ScreenHeader from "../components/ScreenHeader";
import { invitesApi } from "../api/servers";
import { useLanguage } from "../i18n/LanguageContext";
import { usePresence } from "../realtime/PresenceContext";
import { fonts } from "../theme/theme";
import { useTheme } from "../theme/ThemeContext";

export default function NotificationsScreen({ navigation }) {
    const { colors } = useTheme();
    const { t } = useLanguage();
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
            <ScreenHeader eyebrow={t("alertsEyebrow")} title={t("alertsTitle")} />

            {isLoading ? (
                <ActivityIndicator color={colors.accentStart} style={{ marginTop: 24 }} />
            ) : (
                <>
                    {error ? <Text style={styles.error}>{error}</Text> : null}
                    <FlatList
                        data={items}
                        keyExtractor={(item, index) => `${item._type}-${item.id}-${index}`}
                        contentContainerStyle={styles.list}
                        ListEmptyComponent={
                            <View style={styles.emptyState}>
                                <View style={styles.emptyIconWrap}>
                                    <Ionicons name="notifications-outline" size={26} color={colors.textMuted} />
                                </View>
                                <Text style={styles.emptyTitle}>{t("alertsEmptyTitle")}</Text>
                                <Text style={styles.empty}>{t("alertsEmptyBody")}</Text>
                            </View>
                        }
                        renderItem={({ item }) => {
                            if (item._type === "invite") {
                                const isBusy = processingId === item.id;
                                return (
                                    <View style={styles.card}>
                                        <LinearGradient
                                            colors={[colors.accentStart, colors.accentEnd]}
                                            start={{ x: 0, y: 0 }}
                                            end={{ x: 1, y: 1 }}
                                            style={styles.iconBadge}
                                        >
                                            <Ionicons name="mail" size={18} color="#fff" />
                                        </LinearGradient>
                                        <View style={styles.cardBody}>
                                            <Text style={styles.cardText}>
                                                <Text style={styles.bold}>{item.creatorName}</Text> {t("alertsInvitedYouTo")}{" "}
                                                <Text style={styles.bold}>{item.serverName}</Text>
                                            </Text>
                                            <View style={styles.actions}>
                                                <Pressable style={styles.acceptBtn} onPress={() => acceptInvite(item.id)} disabled={!!processingId}>
                                                    {isBusy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="checkmark" size={16} color="#fff" />}
                                                    <Text style={styles.acceptBtnText}>{t("alertsAccept")}</Text>
                                                </Pressable>
                                                <Pressable style={styles.declineBtn} onPress={() => declineInvite(item.id)} disabled={!!processingId}>
                                                    <Ionicons name="close" size={16} color={colors.textSecondary} />
                                                    <Text style={styles.declineBtnText}>{t("alertsDecline")}</Text>
                                                </Pressable>
                                            </View>
                                        </View>
                                    </View>
                                );
                            }
                            if (item._type === "server_removed") {
                                const wasBanned = item.action === "banned";
                                return (
                                    <View style={[styles.card, styles.dangerCard]}>
                                        <View style={[styles.iconBadge, styles.iconBadgeDanger]}>
                                            <Ionicons name={wasBanned ? "lock-closed" : "exit-outline"} size={18} color={colors.danger} />
                                        </View>
                                        <View style={styles.cardBody}>
                                            <Text style={styles.cardText}>
                                                {t("alertsYouWere")} {wasBanned ? t("alertsBannedFrom") : t("alertsKickedFrom")}{" "}
                                                <Text style={styles.bold}>{item.serverName}</Text>
                                            </Text>
                                            <Text style={styles.mentionBody}>
                                                {wasBanned ? t("alertsBannedBody") : t("alertsKickedBody")}
                                            </Text>
                                        </View>
                                    </View>
                                );
                            }
                            return (
                                <Pressable
                                    style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
                                    onPress={() =>
                                        navigation.navigate("Servers", {
                                            screen: "Chat",
                                            params: { mode: "channel", channelId: item.channelId },
                                        })
                                    }
                                >
                                    <View style={[styles.iconBadge, styles.iconBadgeMention]}>
                                        <Ionicons name="at" size={18} color={colors.accentStart} />
                                    </View>
                                    <View style={styles.cardBody}>
                                        <Text style={styles.cardText}>
                                            <Text style={styles.bold}>{item.authorName}</Text> {t("alertsMentionedYou")}
                                        </Text>
                                        <Text style={styles.mentionBody} numberOfLines={2}>{item.content}</Text>
                                    </View>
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
    list: { padding: 16, gap: 12 },
    card: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 12,
        backgroundColor: colors.bgSidebar,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 18,
        padding: 14,
        shadowColor: "#000",
        shadowOpacity: 0.06,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 1,
    },
    cardPressed: { backgroundColor: colors.bgInput },
    dangerCard: { borderColor: colors.danger + "44" },
    cardBody: { flex: 1, gap: 4 },
    iconBadge: {
        width: 38,
        height: 38,
        borderRadius: 19,
        alignItems: "center",
        justifyContent: "center",
    },
    iconBadgeDanger: { backgroundColor: colors.danger + "1c" },
    iconBadgeMention: { backgroundColor: colors.accentStart + "1c" },
    cardText: { color: colors.textBody, fontSize: 13.5, lineHeight: 19 },
    mentionBody: { color: colors.textMuted, fontSize: 12.5, lineHeight: 17, marginTop: 1 },
    bold: { fontFamily: fonts.semibold, color: colors.text },
    actions: { flexDirection: "row", gap: 8, marginTop: 8 },
    acceptBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        backgroundColor: colors.accentStart,
        borderRadius: 10,
        paddingHorizontal: 13,
        paddingVertical: 8,
        shadowColor: colors.accentStart,
        shadowOpacity: 0.3,
        shadowRadius: 5,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
    },
    acceptBtnText: { color: "#fff", fontSize: 12.5, fontFamily: fonts.semibold },
    declineBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 10,
        paddingHorizontal: 13,
        paddingVertical: 8,
    },
    declineBtnText: { color: colors.textSecondary, fontSize: 12.5, fontFamily: fonts.semibold },
    emptyState: { alignItems: "center", paddingTop: 64, paddingHorizontal: 30, gap: 6 },
    emptyIconWrap: {
        width: 56, height: 56, borderRadius: 28,
        backgroundColor: colors.bgSidebar, borderWidth: 1, borderColor: colors.border,
        alignItems: "center", justifyContent: "center", marginBottom: 6,
    },
    emptyTitle: { color: colors.text, fontSize: 15, fontFamily: fonts.semibold },
    empty: { color: colors.textMuted, fontSize: 13, textAlign: "center" },
    error: { color: colors.danger, padding: 12, fontSize: 13 },
});
