import { useCallback, useMemo, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {
    ActivityIndicator,
    Alert,
    FlatList,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import Avatar from "../components/Avatar";
import ScreenHeader from "../components/ScreenHeader";
import { friendshipsApi } from "../api/friendships";
import { useLanguage } from "../i18n/LanguageContext";
import { usePresence } from "../realtime/PresenceContext";
import { fonts, statusLabel } from "../theme/theme";
import { useTheme } from "../theme/ThemeContext";

const TABS = [
    { key: "friends", labelKey: "friendsTabAll", icon: "people" },
    { key: "pending", labelKey: "friendsTabPending", icon: "time" },
    { key: "add", labelKey: "friendsTabAdd", icon: "person-add" },
];

export default function FriendsScreen({ navigation }) {
    const { colors } = useTheme();
    const { t } = useLanguage();
    const { presence } = usePresence();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const [tab, setTab] = useState("friends");
    const [friends, setFriends] = useState([]);
    const [pending, setPending] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");

    const [username, setUsername] = useState("");
    const [addStatus, setAddStatus] = useState("");
    // Tracked separately instead of sniffing addStatus for an "Error" prefix —
    // that check would silently break once the string itself is translated.
    const [addIsError, setAddIsError] = useState(false);
    const [isSending, setIsSending] = useState(false);
    const [respondingId, setRespondingId] = useState(null);
    // id of the friendship currently being removed/blocked, used to disable
    // the row and avoid firing the request twice while it's in flight.
    const [managingId, setManagingId] = useState(null);

    const load = useCallback(async () => {
        setIsLoading(true);
        setError("");
        try {
            const [f, p] = await Promise.all([friendshipsApi.list(), friendshipsApi.pending()]);
            setFriends(f);
            setPending(p);
        } catch (err) {
            setError(err.message || "Failed to load friends");
        } finally {
            setIsLoading(false);
        }
    }, []);

    useFocusEffect(
        useCallback(() => {
            load();
        }, [load])
    );

    const respond = async (id, action) => {
        if (respondingId) return;
        setRespondingId(id);
        try {
            if (action === "accept") await friendshipsApi.accept(id);
            else await friendshipsApi.decline(id);
            load();
        } catch (err) {
            setError(err.message || "Action failed");
        } finally {
            setRespondingId(null);
        }
    };

    // Removes an accepted friendship (DELETE /friendships/{id}). The backend
    // only checks that the caller is a participant, so this works for either
    // side of the friendship — removing a friend never notifies the other
    // user, it just deletes the row on both accounts.
    const removeFriend = async (friendshipId, name) => {
        try {
            await friendshipsApi.remove(friendshipId);
            // Drop it from local state immediately instead of waiting for
            // the screen to refocus and re-fetch.
            setFriends((prev) => prev.filter((f) => f.id !== friendshipId));
        } catch (err) {
            Alert.alert("Could not remove friend", err.message);
        } finally {
            setManagingId(null);
        }
    };

    // Blocks the other user (PATCH /friendships/{id}/block). Unlike removing,
    // this keeps the friendship row around but flips its status to Blocked,
    // which the backend then uses to stop new friend requests between the two.
    const blockFriend = async (friendshipId, name) => {
        try {
            await friendshipsApi.block(friendshipId);
            setFriends((prev) => prev.filter((f) => f.id !== friendshipId));
        } catch (err) {
            Alert.alert("Could not block user", err.message);
        } finally {
            setManagingId(null);
        }
    };

    // Long-press entry point for a friend row: confirms before taking either
    // destructive action so a stray long-press can't silently remove/block someone.
    const openFriendActions = (friendshipId, name) => {
        if (managingId) return;
        Alert.alert(name, undefined, [
            {
                text: t("friendsRemoveFriend"),
                style: "destructive",
                onPress: () => {
                    setManagingId(friendshipId);
                    removeFriend(friendshipId, name);
                },
            },
            {
                text: t("friendsBlockUser"),
                style: "destructive",
                onPress: () => {
                    setManagingId(friendshipId);
                    blockFriend(friendshipId, name);
                },
            },
            { text: t("commonCancel"), style: "cancel" },
        ]);
    };

    const sendRequest = async () => {
        if (isSending) return;
        const trimmed = username.trim();
        if (!trimmed) {
            setAddIsError(true);
            setAddStatus(t("friendsEnterUsername"));
            return;
        }
        setIsSending(true);
        try {
            await friendshipsApi.sendByUsername(trimmed);
            setAddIsError(false);
            setAddStatus(t("friendsRequestSent"));
            setUsername("");
        } catch (err) {
            setAddIsError(true);
            setAddStatus(`${t("commonErrorPrefix")}${err.message}`);
        } finally {
            setIsSending(false);
        }
    };

    return (
        <SafeAreaView style={styles.container} edges={["top"]}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
            <ScreenHeader eyebrow={t("friendsEyebrow")} title={t("friendsTitle")} />
            <View style={styles.tabsWrap}>
                <View style={styles.tabs}>
                    {TABS.map((tabItem) => {
                        const active = tab === tabItem.key;
                        return (
                            <Pressable
                                key={tabItem.key}
                                style={[styles.tab, active && styles.tabActive]}
                                onPress={() => setTab(tabItem.key)}
                            >
                                <Ionicons
                                    name={active ? tabItem.icon : `${tabItem.icon}-outline`}
                                    size={15}
                                    color={active ? "#fff" : colors.textSecondary}
                                />
                                <Text
                                    numberOfLines={1}
                                    adjustsFontSizeToFit
                                    minimumFontScale={0.8}
                                    style={[styles.tabText, active && styles.tabTextActive]}
                                >
                                    {t(tabItem.labelKey)}
                                </Text>
                                {tabItem.key === "pending" && pending.length ? (
                                    <View style={styles.badge}>
                                        <Text style={styles.badgeText}>{pending.length}</Text>
                                    </View>
                                ) : null}
                            </Pressable>
                        );
                    })}
                </View>
            </View>

            {isLoading ? (
                <ActivityIndicator color={colors.accentStart} style={{ marginTop: 24 }} />
            ) : (
                <>
                    {error ? <Text style={styles.error}>{error}</Text> : null}

                    {tab === "friends" && (
                        <FlatList
                            data={friends}
                            keyExtractor={(item) => String(item.id)}
                            contentContainerStyle={styles.list}
                            ListHeaderComponent={
                                friends.length ? <Text style={styles.sectionLabel}>{t("friendsSectionFriends", { count: friends.length })}</Text> : null
                            }
                            ListEmptyComponent={
                                <View style={styles.emptyState}>
                                    <View style={styles.emptyIconWrap}>
                                        <Ionicons name="people-outline" size={26} color={colors.textMuted} />
                                    </View>
                                    <Text style={styles.emptyTitle}>{t("friendsEmptyTitle")}</Text>
                                    <Text style={styles.empty}>{t("friendsEmptyBody")}</Text>
                                </View>
                            }
                            renderItem={({ item, index }) => {
                                const name = item.friend.displayName || item.friend.username;
                                const liveStatus = presence[item.friend.id] ?? item.friend.status;
                                const isOnline = liveStatus === 1;
                                const accentColor = isOnline ? colors.online : colors.textMuted;
                                return (
                                    <Pressable
                                        style={({ pressed }) => [
                                            styles.row,
                                            pressed && styles.rowPressed,
                                            managingId === item.id && styles.rowDisabled,
                                        ]}
                                        onPress={() =>
                                            navigation.navigate("Chat", {
                                                mode: "dm",
                                                friendId: item.friend.id,
                                                title: name,
                                            })
                                        }
                                        // Long-press opens the Remove/Block action sheet for this friend.
                                        onLongPress={() => openFriendActions(item.id, name)}
                                    >
                                        <View style={[styles.avatarRing, isOnline && { borderColor: accentColor }]}>
                                            <Avatar
                                                name={name}
                                                uri={item.friend.avatarUrl}
                                                colorIndex={index + 1}
                                                size={46}
                                                status={liveStatus}
                                            />
                                        </View>
                                        <View style={styles.rowInfo}>
                                            <Text style={styles.rowName} numberOfLines={1}>{name}</Text>
                                            <View style={styles.rowSubWrap}>
                                                <View style={[styles.statusDot, { backgroundColor: accentColor }]} />
                                                <Text style={styles.rowSub}>
                                                    {managingId === item.id ? t("commonUpdating") : t(statusLabel(liveStatus))}
                                                </Text>
                                            </View>
                                        </View>
                                        <View style={styles.chatBtn}>
                                            <Ionicons name="chatbubble-outline" size={15} color={colors.textSecondary} />
                                        </View>
                                    </Pressable>
                                );
                            }}
                        />
                    )}

                    {tab === "pending" && (
                        <FlatList
                            data={pending}
                            keyExtractor={(item) => String(item.id)}
                            contentContainerStyle={styles.list}
                            ListHeaderComponent={
                                pending.length ? <Text style={styles.sectionLabel}>{t("friendsSectionRequests", { count: pending.length })}</Text> : null
                            }
                            ListEmptyComponent={
                                <View style={styles.emptyState}>
                                    <View style={styles.emptyIconWrap}>
                                        <Ionicons name="time-outline" size={26} color={colors.textMuted} />
                                    </View>
                                    <Text style={styles.emptyTitle}>{t("friendsPendingEmptyTitle")}</Text>
                                    <Text style={styles.empty}>{t("friendsPendingEmptyBody")}</Text>
                                </View>
                            }
                            renderItem={({ item, index }) => {
                                const isBusy = respondingId === item.id;
                                return (
                                    <View style={[styles.row, styles.pendingRow]}>
                                        <View style={styles.avatarRingPending}>
                                            <Avatar name={item.friend.displayName || item.friend.username} uri={item.friend.avatarUrl} colorIndex={index + 2} size={46} />
                                        </View>
                                        <View style={styles.rowInfo}>
                                            <Text style={styles.rowName} numberOfLines={1}>{item.friend.displayName || item.friend.username}</Text>
                                            <Text style={styles.pendingSub}>{t("friendsWantsToConnect")}</Text>
                                        </View>
                                        <View style={styles.rowActions}>
                                            <Pressable style={styles.declineBtn} onPress={() => respond(item.id, "decline")} disabled={!!respondingId}>
                                                {isBusy ? <ActivityIndicator size="small" color={colors.textSecondary} /> : <Ionicons name="close" size={17} color={colors.textSecondary} />}
                                            </Pressable>
                                            <Pressable style={styles.acceptBtn} onPress={() => respond(item.id, "accept")} disabled={!!respondingId}>
                                                {isBusy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="checkmark" size={18} color="#fff" />}
                                            </Pressable>
                                        </View>
                                    </View>
                                );
                            }}
                        />
                    )}

                    {tab === "add" && (
                        <View style={styles.addForm}>
                            <View style={styles.addCard}>
                                <LinearGradient
                                    colors={[colors.accentStart, colors.accentEnd]}
                                    start={{ x: 0, y: 0 }}
                                    end={{ x: 1, y: 1 }}
                                    style={styles.addIconWrap}
                                >
                                    <Ionicons name="person-add" size={26} color="#fff" />
                                </LinearGradient>
                                <Text style={styles.addTitle}>{t("friendsAddTitle")}</Text>
                                <Text style={styles.addSubtitle}>
                                    {t("friendsAddSubtitle")}
                                </Text>

                                <View style={styles.inputWrap}>
                                    <Ionicons name="at" size={16} color={colors.textMuted} style={styles.inputIcon} />
                                    <TextInput
                                        style={styles.input}
                                        placeholder={t("friendsAddPlaceholder")}
                                        placeholderTextColor={colors.textMuted}
                                        autoCapitalize="none"
                                        autoCorrect={false}
                                        value={username}
                                        onChangeText={setUsername}
                                        onSubmitEditing={sendRequest}
                                    />
                                </View>

                                <Pressable onPress={sendRequest} disabled={isSending || !username.trim()}>
                                    <LinearGradient
                                        colors={[colors.accentStart, colors.accentEnd]}
                                        start={{ x: 0, y: 0 }}
                                        end={{ x: 1, y: 0 }}
                                        style={[styles.submitBtn, (isSending || !username.trim()) && styles.submitBtnDisabled]}
                                    >
                                        {isSending ? (
                                            <ActivityIndicator size="small" color="#fff" />
                                        ) : (
                                            <View style={styles.submitBtnRow}>
                                                <Ionicons name="paper-plane-outline" size={15} color="#fff" style={styles.submitBtnIconSlot} />
                                                <Text style={styles.submitBtnText}>{t("friendsSendRequest")}</Text>
                                                <View style={styles.submitBtnIconSlot} />
                                            </View>
                                        )}
                                    </LinearGradient>
                                </Pressable>

                                {addStatus ? (
                                    <View style={styles.addStatusRow}>
                                        <Ionicons
                                            name={addIsError ? "alert-circle" : "checkmark-circle"}
                                            size={14}
                                            color={addIsError ? colors.danger : colors.online ?? "#3fc66e"}
                                        />
                                        <Text style={[styles.addStatus, addIsError && { color: colors.danger }]}>
                                            {addStatus}
                                        </Text>
                                    </View>
                                ) : null}
                            </View>
                        </View>
                    )}
                </>
            )}
        </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const createStyles = (colors) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    flex: { flex: 1 },
    tabsWrap: { paddingHorizontal: 20, paddingBottom: 14 },
    tabs: {
        flexDirection: "row",
        gap: 6,
        backgroundColor: colors.bgInput,
        borderRadius: 16,
        padding: 4,
    },
    tab: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        paddingVertical: 9,
        borderRadius: 12,
    },
    tabActive: {
        backgroundColor: colors.accentStart,
        shadowColor: colors.accentStart,
        shadowOpacity: 0.3,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
    },
    tabText: { color: colors.textSecondary, fontSize: 13, fontFamily: fonts.semibold },
    tabTextActive: { color: "#fff" },
    badge: { backgroundColor: colors.danger, borderRadius: 10, minWidth: 18, paddingHorizontal: 5, paddingVertical: 1, alignItems: "center" },
    badgeText: { color: "#fff", fontSize: 11, fontWeight: "700" },
    list: { padding: 16, paddingTop: 4, gap: 10 },
    sectionLabel: {
        color: colors.textMuted,
        fontSize: 11,
        fontFamily: fonts.brand,
        textTransform: "uppercase",
        letterSpacing: 1.2,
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
    rowDisabled: { opacity: 0.5 },
    pendingRow: { borderColor: `${colors.away}55` },
    avatarRing: {
        borderRadius: 25,
        borderWidth: 2,
        borderColor: "transparent",
        padding: 2,
    },
    avatarRingPending: {
        borderRadius: 25,
        borderWidth: 2,
        borderColor: `${colors.away}66`,
        padding: 2,
    },
    rowInfo: { flex: 1 },
    rowName: { color: colors.text, fontSize: 15, fontFamily: fonts.semibold },
    rowSubWrap: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
    statusDot: { width: 7, height: 7, borderRadius: 4 },
    rowSub: { color: colors.textMuted, fontSize: 12, fontFamily: fonts.body },
    pendingSub: { color: "#e0a72e", fontSize: 12, fontFamily: fonts.medium, marginTop: 2 },
    chatBtn: {
        width: 34,
        height: 34,
        borderRadius: 17,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
    },
    rowActions: { flexDirection: "row", gap: 8 },
    acceptBtn: {
        width: 36, height: 36, borderRadius: 18,
        backgroundColor: colors.accentStart, alignItems: "center", justifyContent: "center",
        shadowColor: colors.accentStart, shadowOpacity: 0.35, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 2,
    },
    declineBtn: {
        width: 36, height: 36, borderRadius: 18,
        backgroundColor: colors.bgInput, alignItems: "center", justifyContent: "center",
        borderWidth: 1, borderColor: colors.border,
    },
    empty: { color: colors.textMuted, fontSize: 13, textAlign: "center" },
    error: { color: colors.danger, padding: 12, fontSize: 13 },
    emptyState: { alignItems: "center", paddingTop: 48, paddingHorizontal: 30, gap: 6 },
    emptyIconWrap: {
        width: 56, height: 56, borderRadius: 28,
        backgroundColor: colors.bgSidebar, borderWidth: 1, borderColor: colors.border,
        alignItems: "center", justifyContent: "center", marginBottom: 6,
    },
    emptyTitle: { color: colors.text, fontSize: 15, fontFamily: fonts.semibold },
    addForm: { padding: 20, alignItems: "center" },
    addCard: {
        width: "100%",
        alignItems: "center",
        backgroundColor: colors.bgSidebar,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 22,
        paddingVertical: 28,
        paddingHorizontal: 22,
        gap: 6,
        shadowColor: "#000",
        shadowOpacity: 0.06,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 2,
    },
    addIconWrap: {
        width: 60,
        height: 60,
        borderRadius: 30,
        alignItems: "center",
        justifyContent: "center",
        marginBottom: 4,
    },
    addTitle: { color: colors.text, fontSize: 17, fontFamily: fonts.title },
    addSubtitle: { color: colors.textMuted, fontSize: 12.5, textAlign: "center", lineHeight: 17, marginBottom: 12, maxWidth: 260 },
    inputWrap: {
        width: "100%",
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 14,
        paddingHorizontal: 14,
        marginBottom: 12,
    },
    inputIcon: { marginRight: 6 },
    input: {
        flex: 1,
        color: colors.text,
        paddingVertical: 12,
        fontSize: 14,
    },
    submitBtn: {
        width: "100%",
        borderRadius: 14,
        paddingVertical: 13,
        alignItems: "center",
        justifyContent: "center",
        shadowColor: colors.accentStart,
        shadowOpacity: 0.3,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 2,
    },
    submitBtnDisabled: { opacity: 0.5 },
    // [icon][text][invisible icon-sized spacer] instead of just [icon, gap,
    // text] — a plain icon+text row centered as one block visually drags the
    // text off-center (the group's center isn't the text's center). Mirroring
    // the icon's width on the other side with a same-size empty spacer makes
    // the text's own flex:1 + textAlign:center land it truly in the middle.
    submitBtnRow: { flexDirection: "row", alignItems: "center", width: "100%", paddingHorizontal: 18 },
    submitBtnIconSlot: { width: 15 },
    submitBtnText: { flex: 1, textAlign: "center", color: "#fff", fontFamily: fonts.semibold, fontSize: 14 },
    addStatusRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 14 },
    addStatus: { color: colors.textSecondary, fontSize: 12.5 },
});
