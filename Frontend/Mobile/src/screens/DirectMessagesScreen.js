import { useCallback, useMemo, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Avatar from "../components/Avatar";
import ScreenHeader from "../components/ScreenHeader";
import { friendshipsApi } from "../api/friendships";
import { useLanguage } from "../i18n/LanguageContext";
import { usePresence } from "../realtime/PresenceContext";
import { fonts, statusLabel } from "../theme/theme";
import { useTheme } from "../theme/ThemeContext";

export default function DirectMessagesScreen({ navigation }) {
    const { colors } = useTheme();
    const { t } = useLanguage();
    const { presence } = usePresence();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const [friends, setFriends] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");

    useFocusEffect(
        useCallback(() => {
            let active = true;
            (async () => {
                setIsLoading(true);
                try {
                    const data = await friendshipsApi.list();
                    if (active) setFriends(data);
                } catch (err) {
                    if (active) setError(err.message || "Failed to load direct messages");
                } finally {
                    if (active) setIsLoading(false);
                }
            })();
            return () => {
                active = false;
            };
        }, [])
    );

    // Online friends surface first under their own header, like a proper
    // roster instead of one flat undifferentiated list — mirrors the
    // "Online / All Friends" split from the Windows/desktop client.
    const sections = useMemo(() => {
        const online = friends.filter((f) => (presence[f.friend.id] ?? f.friend.status) === 1);
        const offline = friends.filter((f) => (presence[f.friend.id] ?? f.friend.status) !== 1);
        const rows = [];
        if (online.length) {
            rows.push({ _type: "header", id: "header-online", label: t("dmSectionOnline", { count: online.length }) });
            rows.push(...online.map((f) => ({ _type: "friend", ...f })));
        }
        if (offline.length) {
            rows.push({ _type: "header", id: "header-offline", label: t("dmSectionAll", { count: offline.length }) });
            rows.push(...offline.map((f) => ({ _type: "friend", ...f })));
        }
        return rows;
    }, [friends, presence, t]);

    return (
        <SafeAreaView style={styles.container} edges={["top"]}>
            <ScreenHeader eyebrow={t("messagesEyebrow")} title={t("messagesTitle")} />

            {isLoading ? (
                <ActivityIndicator color={colors.accentStart} style={{ marginTop: 24 }} />
            ) : error ? (
                <Text style={styles.error}>{error}</Text>
            ) : (
                <FlatList
                    data={sections}
                    keyExtractor={(item) => (item._type === "header" ? item.id : String(item.id))}
                    contentContainerStyle={styles.list}
                    ListEmptyComponent={<Text style={styles.empty}>{t("dmEmpty")}</Text>}
                    renderItem={({ item, index }) => {
                        if (item._type === "header") {
                            return <Text style={styles.sectionLabel}>{item.label}</Text>;
                        }

                        const name = item.friend.displayName || item.friend.username;
                        const liveStatus = presence[item.friend.id] ?? item.friend.status;
                        const isOnline = liveStatus === 1;
                        const accentColor = isOnline ? colors.online ?? "#3fc66e" : colors.textMuted;
                        return (
                            <Pressable
                                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                                onPress={() =>
                                    navigation.navigate("Chat", { mode: "dm", friendId: item.friend.id, title: name })
                                }
                            >
                                <View style={[styles.avatarRing, isOnline && { borderColor: accentColor }]}>
                                    <Avatar name={name} uri={item.friend.avatarUrl} colorIndex={index + 1} status={liveStatus} size={46} />
                                </View>
                                <View style={styles.rowInfo}>
                                    <Text style={styles.rowName} numberOfLines={1}>{name}</Text>
                                    <View style={styles.rowSubWrap}>
                                        <View style={[styles.statusDot, { backgroundColor: accentColor }]} />
                                        <Text style={styles.rowSub}>{t(statusLabel(liveStatus))}</Text>
                                    </View>
                                </View>
                                <View style={styles.chatBtn}>
                                    <Text style={styles.chatBtnText}>{t("dmChat")}</Text>
                                </View>
                            </Pressable>
                        );
                    }}
                />
            )}
        </SafeAreaView>
    );
}

const createStyles = (colors) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14 },
    eyebrow: { color: colors.accentEnd, fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 1 },
    title: { color: colors.text, fontSize: 24, fontWeight: "800", marginTop: 2 },
    list: { padding: 16, paddingTop: 4, gap: 8 },
    sectionLabel: {
        color: colors.textMuted,
        fontSize: 11,
        fontFamily: fonts.brand,
        textTransform: "uppercase",
        letterSpacing: 1.2,
        marginTop: 16,
        marginBottom: 8,
        paddingHorizontal: 2,
    },
    row: {
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        padding: 12,
        borderRadius: 16,
        backgroundColor: colors.bgSidebar,
        borderWidth: 1,
        borderColor: colors.border,
        shadowColor: "#000",
        shadowOpacity: 0.05,
        shadowRadius: 5,
        shadowOffset: { width: 0, height: 2 },
        elevation: 1,
    },
    rowPressed: { backgroundColor: colors.bgInput, borderColor: colors.bgInput },
    avatarRing: {
        borderRadius: 25,
        borderWidth: 2,
        borderColor: "transparent",
        padding: 2,
    },
    rowInfo: { flex: 1 },
    rowName: { color: colors.text, fontSize: 15, fontFamily: fonts.semibold },
    rowSubWrap: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
    statusDot: { width: 7, height: 7, borderRadius: 4 },
    rowSub: { color: colors.textMuted, fontSize: 12, fontFamily: fonts.body },
    chatBtn: {
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 7,
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
    },
    chatBtnText: { color: colors.textSecondary, fontSize: 12, fontFamily: fonts.semibold },
    empty: { color: colors.textMuted, fontSize: 13, padding: 12 },
    error: { color: colors.danger, padding: 12, fontSize: 13 },
});
