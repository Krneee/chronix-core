import { useCallback, useMemo, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Avatar from "../components/Avatar";
import ScreenHeader from "../components/ScreenHeader";
import { friendshipsApi } from "../api/friendships";
import { usePresence } from "../realtime/PresenceContext";
import { statusLabel } from "../theme/theme";
import { useTheme } from "../theme/ThemeContext";

export default function DirectMessagesScreen({ navigation }) {
    const { colors } = useTheme();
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

    return (
        <SafeAreaView style={styles.container} edges={["top"]}>
            <ScreenHeader eyebrow="Conversations" title="Messages" />

            {isLoading ? (
                <ActivityIndicator color={colors.accentStart} style={{ marginTop: 24 }} />
            ) : error ? (
                <Text style={styles.error}>{error}</Text>
            ) : (
                <FlatList
                    data={friends}
                    keyExtractor={(item) => String(item.id)}
                    contentContainerStyle={styles.list}
                    ListEmptyComponent={<Text style={styles.empty}>Add a friend to start a conversation.</Text>}
                    renderItem={({ item, index }) => {
                        const name = item.friend.displayName || item.friend.username;
                        const liveStatus = presence[item.friend.id] ?? item.friend.status;
                        const isOnline = liveStatus === 1;
                        return (
                            <Pressable
                                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                                onPress={() =>
                                    navigation.navigate("Chat", { mode: "dm", friendId: item.friend.id, title: name })
                                }
                            >
                                <Avatar name={name} uri={item.friend.avatarUrl} colorIndex={index + 1} status={liveStatus} size={50} />
                                <View style={styles.rowInfo}>
                                    <Text style={styles.rowName} numberOfLines={1}>{name}</Text>
                                    <View style={styles.rowSubWrap}>
                                        <View style={[styles.statusDot, { backgroundColor: isOnline ? colors.online ?? "#3fc66e" : colors.textMuted }]} />
                                        <Text style={styles.rowSub}>{statusLabel(liveStatus)}</Text>
                                    </View>
                                </View>
                                <Text style={styles.chevron}>›</Text>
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
    list: { padding: 14, gap: 10 },
    row: {
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        padding: 14,
        borderRadius: 18,
        backgroundColor: colors.bgSidebar,
        borderWidth: 1,
        borderColor: colors.border,
        shadowColor: "#000",
        shadowOpacity: 0.05,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 1,
    },
    rowPressed: { backgroundColor: colors.bgInput },
    rowInfo: { flex: 1 },
    rowName: { color: colors.text, fontSize: 15, fontWeight: "700" },
    rowSubWrap: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
    statusDot: { width: 7, height: 7, borderRadius: 4 },
    rowSub: { color: colors.textMuted, fontSize: 12 },
    chevron: { color: colors.textMuted, fontSize: 22, fontWeight: "300" },
    empty: { color: colors.textMuted, fontSize: 13, padding: 12 },
    error: { color: colors.danger, padding: 12, fontSize: 13 },
});
