import { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {
    ActivityIndicator,
    FlatList,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Avatar from "../components/Avatar";
import { friendshipsApi } from "../api/friendships";
import { colors } from "../theme/theme";

const TABS = [
    { key: "friends", label: "All" },
    { key: "pending", label: "Pending" },
    { key: "add", label: "Add" },
];

export default function FriendsScreen({ navigation }) {
    const [tab, setTab] = useState("friends");
    const [friends, setFriends] = useState([]);
    const [pending, setPending] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");

    const [username, setUsername] = useState("");
    const [addStatus, setAddStatus] = useState("");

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
        try {
            if (action === "accept") await friendshipsApi.accept(id);
            else await friendshipsApi.decline(id);
            load();
        } catch (err) {
            setError(err.message || "Action failed");
        }
    };

    const sendRequest = async () => {
        const trimmed = username.trim();
        if (!trimmed) {
            setAddStatus("Please enter a username.");
            return;
        }
        try {
            await friendshipsApi.sendByUsername(trimmed);
            setAddStatus("Request sent!");
            setUsername("");
        } catch (err) {
            setAddStatus(`Error: ${err.message}`);
        }
    };

    return (
        <SafeAreaView style={styles.container} edges={["top"]}>
            <View style={styles.header}>
                <Text style={styles.title}>Friends</Text>
                <View style={styles.tabs}>
                    {TABS.map((t) => (
                        <Pressable
                            key={t.key}
                            style={[styles.tab, tab === t.key && styles.tabActive]}
                            onPress={() => setTab(t.key)}
                        >
                            <Text style={[styles.tabText, tab === t.key && styles.tabTextActive]}>{t.label}</Text>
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
                            renderItem={({ item }) => (
                                <Pressable
                                    style={styles.row}
                                    onPress={() =>
                                        navigation.navigate("Chat", {
                                            mode: "dm",
                                            friendId: item.friend.id,
                                            title: item.friend.displayName || item.friend.username,
                                        })
                                    }
                                >
                                    <Avatar name={item.friend.displayName || item.friend.username} colorIndex={1} />
                                    <View style={styles.rowInfo}>
                                        <Text style={styles.rowName}>{item.friend.displayName || item.friend.username}</Text>
                                        <Text style={styles.rowSub}>{item.friend.status === 1 ? "Online" : "Offline"}</Text>
                                    </View>
                                </Pressable>
                            )}
                        />
                    )}

                    {tab === "pending" && (
                        <FlatList
                            data={pending}
                            keyExtractor={(item) => String(item.id)}
                            contentContainerStyle={styles.list}
                            ListEmptyComponent={<Text style={styles.empty}>No pending requests.</Text>}
                            renderItem={({ item }) => (
                                <View style={styles.row}>
                                    <Avatar name={item.friend.displayName || item.friend.username} colorIndex={2} />
                                    <View style={styles.rowInfo}>
                                        <Text style={styles.rowName}>{item.friend.displayName || item.friend.username}</Text>
                                    </View>
                                    <View style={styles.rowActions}>
                                        <Pressable style={styles.actionBtn} onPress={() => respond(item.id, "accept")}>
                                            <Text style={styles.actionBtnText}>✓</Text>
                                        </Pressable>
                                        <Pressable style={styles.actionBtn} onPress={() => respond(item.id, "decline")}>
                                            <Text style={styles.actionBtnText}>✕</Text>
                                        </Pressable>
                                    </View>
                                </View>
                            )}
                        />
                    )}

                    {tab === "add" && (
                        <View style={styles.addForm}>
                            <Text style={styles.label}>Username</Text>
                            <View style={styles.addRow}>
                                <TextInput
                                    style={styles.input}
                                    placeholder="e.g. maxmustermann"
                                    placeholderTextColor={colors.textMuted}
                                    autoCapitalize="none"
                                    value={username}
                                    onChangeText={setUsername}
                                />
                                <Pressable style={styles.submitBtn} onPress={sendRequest}>
                                    <Text style={styles.submitBtnText}>Send</Text>
                                </Pressable>
                            </View>
                            {addStatus ? <Text style={styles.addStatus}>{addStatus}</Text> : null}
                        </View>
                    )}
                </>
            )}
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: { paddingHorizontal: 20, paddingTop: 16, borderBottomColor: colors.border, borderBottomWidth: 1, paddingBottom: 12 },
    title: { color: colors.text, fontSize: 18, fontWeight: "700", marginBottom: 12 },
    tabs: { flexDirection: "row", gap: 6 },
    tab: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8 },
    tabActive: { backgroundColor: "#2a2740" },
    tabText: { color: colors.textSecondary, fontSize: 13, fontWeight: "600" },
    tabTextActive: { color: colors.text },
    list: { padding: 12, gap: 4 },
    row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 10, borderRadius: 8 },
    rowInfo: { flex: 1 },
    rowName: { color: colors.text, fontSize: 14, fontWeight: "600" },
    rowSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
    rowActions: { flexDirection: "row", gap: 8 },
    actionBtn: {
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: colors.bgInput,
        alignItems: "center",
        justifyContent: "center",
    },
    actionBtnText: { color: colors.text, fontSize: 14 },
    empty: { color: colors.textMuted, fontSize: 13, padding: 12 },
    error: { color: colors.danger, padding: 12, fontSize: 13 },
    addForm: { padding: 20, maxWidth: 480 },
    label: { color: colors.textMuted, fontSize: 12, textTransform: "uppercase", marginBottom: 8 },
    addRow: { flexDirection: "row", gap: 10 },
    input: {
        flex: 1,
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
        color: colors.text,
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        fontSize: 14,
    },
    submitBtn: {
        backgroundColor: colors.accentStart,
        borderRadius: 8,
        paddingHorizontal: 16,
        alignItems: "center",
        justifyContent: "center",
    },
    submitBtnText: { color: "white", fontWeight: "600", fontSize: 13 },
    addStatus: { color: colors.textMuted, fontSize: 12, marginTop: 10 },
});
