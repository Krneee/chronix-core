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
import Avatar from "../components/Avatar";
import ScreenHeader from "../components/ScreenHeader";
import { friendshipsApi } from "../api/friendships";
import { usePresence } from "../realtime/PresenceContext";
import { statusLabel } from "../theme/theme";
import { useTheme } from "../theme/ThemeContext";

const TABS = [
    { key: "friends", label: "All" },
    { key: "pending", label: "Pending" },
    { key: "add", label: "Add" },
];

export default function FriendsScreen({ navigation }) {
    const { colors } = useTheme();
    const { presence } = usePresence();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const [tab, setTab] = useState("friends");
    const [friends, setFriends] = useState([]);
    const [pending, setPending] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");

    const [username, setUsername] = useState("");
    const [addStatus, setAddStatus] = useState("");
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
                text: "Remove Friend",
                style: "destructive",
                onPress: () => {
                    setManagingId(friendshipId);
                    removeFriend(friendshipId, name);
                },
            },
            {
                text: "Block User",
                style: "destructive",
                onPress: () => {
                    setManagingId(friendshipId);
                    blockFriend(friendshipId, name);
                },
            },
            { text: "Cancel", style: "cancel" },
        ]);
    };

    const sendRequest = async () => {
        if (isSending) return;
        const trimmed = username.trim();
        if (!trimmed) {
            setAddStatus("Please enter a username.");
            return;
        }
        setIsSending(true);
        try {
            await friendshipsApi.sendByUsername(trimmed);
            setAddStatus("Request sent!");
            setUsername("");
        } catch (err) {
            setAddStatus(`Error: ${err.message}`);
        } finally {
            setIsSending(false);
        }
    };

    return (
        <SafeAreaView style={styles.container} edges={["top"]}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
            <ScreenHeader eyebrow="Your people" title="Friends" />
            <View style={styles.tabsWrap}>
                <View style={styles.tabs}>
                    {TABS.map((t) => (
                        <Pressable
                            key={t.key}
                            style={[styles.tab, tab === t.key && styles.tabActive]}
                            onPress={() => setTab(t.key)}
                        >
                            <Text style={[styles.tabText, tab === t.key && styles.tabTextActive]}>{t.label}</Text>
                            {t.key === "pending" && pending.length ? (
                                <View style={styles.badge}>
                                    <Text style={styles.badgeText}>{pending.length}</Text>
                                </View>
                            ) : null}
                        </Pressable>
                    ))}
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
                            ListEmptyComponent={<Text style={styles.empty}>No friends added yet.</Text>}
                            renderItem={({ item, index }) => {
                                const name = item.friend.displayName || item.friend.username;
                                return (
                                    <Pressable
                                        style={[styles.row, managingId === item.id && styles.rowDisabled]}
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
                                        <Avatar
                                            name={name}
                                            uri={item.friend.avatarUrl}
                                            colorIndex={index + 1}
                                            status={presence[item.friend.id] ?? item.friend.status}
                                        />
                                        <View style={styles.rowInfo}>
                                            <Text style={styles.rowName}>{name}</Text>
                                            <Text style={styles.rowSub}>
                                                {managingId === item.id ? "Updating…" : statusLabel(presence[item.friend.id] ?? item.friend.status)}
                                            </Text>
                                        </View>
                                        <Text style={styles.chevron}>›</Text>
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
                            ListEmptyComponent={<Text style={styles.empty}>No pending requests.</Text>}
                            renderItem={({ item, index }) => (
                                <View style={styles.row}>
                                    <Avatar name={item.friend.displayName || item.friend.username} uri={item.friend.avatarUrl} colorIndex={index + 2} />
                                    <View style={styles.rowInfo}>
                                        <Text style={styles.rowName}>{item.friend.displayName || item.friend.username}</Text>
                                        <Text style={styles.rowSub}>Wants to connect</Text>
                                    </View>
                                    <View style={styles.rowActions}>
                                        <Pressable style={styles.acceptBtn} onPress={() => respond(item.id, "accept")} disabled={!!respondingId}>
                                            <Text style={styles.acceptBtnText}>{respondingId === item.id ? "…" : "✓"}</Text>
                                        </Pressable>
                                        <Pressable style={styles.declineBtn} onPress={() => respond(item.id, "decline")} disabled={!!respondingId}>
                                            <Text style={styles.declineBtnText}>{respondingId === item.id ? "…" : "✕"}</Text>
                                        </Pressable>
                                    </View>
                                </View>
                            )}
                        />
                    )}

                    {tab === "add" && (
                        <View style={styles.addForm}>
                            <Text style={styles.label}>Add by username</Text>
                            <View style={styles.addRow}>
                                <TextInput
                                    style={styles.input}
                                    placeholder="e.g. maxmustermann"
                                    placeholderTextColor={colors.textMuted}
                                    autoCapitalize="none"
                                    value={username}
                                    onChangeText={setUsername}
                                />
                                <Pressable style={styles.submitBtn} onPress={sendRequest} disabled={isSending}>
                                    <Text style={styles.submitBtnText}>{isSending ? "…" : "Send"}</Text>
                                </Pressable>
                            </View>
                            {addStatus ? <Text style={styles.addStatus}>{addStatus}</Text> : null}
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
    header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12 },
    eyebrow: { color: colors.accentEnd, fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 1 },
    title: { color: colors.text, fontSize: 24, fontWeight: "800", marginTop: 2, marginBottom: 14 },
    tabsWrap: { paddingHorizontal: 20, paddingBottom: 12 },
    tabs: { flexDirection: "row", gap: 8 },
    tab: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingVertical: 8,
        paddingHorizontal: 16,
        borderRadius: 20,
        backgroundColor: colors.bgInput,
    },
    tabActive: { backgroundColor: colors.accentStart },
    tabText: { color: colors.textSecondary, fontSize: 13, fontWeight: "600" },
    tabTextActive: { color: "#fff" },
    badge: { backgroundColor: colors.danger, borderRadius: 10, minWidth: 18, paddingHorizontal: 5, paddingVertical: 1, alignItems: "center" },
    badgeText: { color: "#fff", fontSize: 11, fontWeight: "700" },
    list: { padding: 14, gap: 10 },
    row: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        padding: 14,
        borderRadius: 16,
        backgroundColor: colors.bgSidebar,
        borderWidth: 1,
        borderColor: colors.border,
    },
    rowDisabled: { opacity: 0.5 },
    rowInfo: { flex: 1 },
    rowName: { color: colors.text, fontSize: 14, fontWeight: "700" },
    rowSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
    chevron: { color: colors.textMuted, fontSize: 22, fontWeight: "300" },
    rowActions: { flexDirection: "row", gap: 8 },
    acceptBtn: {
        width: 34, height: 34, borderRadius: 17,
        backgroundColor: colors.accentStart, alignItems: "center", justifyContent: "center",
    },
    acceptBtnText: { color: "#fff", fontSize: 15, fontWeight: "700" },
    declineBtn: {
        width: 34, height: 34, borderRadius: 17,
        backgroundColor: colors.bgInput, alignItems: "center", justifyContent: "center",
    },
    declineBtnText: { color: colors.textSecondary, fontSize: 14, fontWeight: "700" },
    empty: { color: colors.textMuted, fontSize: 13, padding: 12 },
    error: { color: colors.danger, padding: 12, fontSize: 13 },
    addForm: { padding: 20 },
    label: { color: colors.textMuted, fontSize: 12, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 10 },
    addRow: { flexDirection: "row", gap: 10 },
    input: {
        flex: 1,
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
        color: colors.text,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 11,
        fontSize: 14,
    },
    submitBtn: { backgroundColor: colors.accentStart, borderRadius: 12, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
    submitBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
    addStatus: { color: colors.textSecondary, fontSize: 12, marginTop: 12 },
});
