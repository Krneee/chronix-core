import { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {
    ActivityIndicator,
    Alert,
    FlatList,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Avatar from "../components/Avatar";
import { serversApi, invitesApi } from "../api/servers";
import { colors } from "../theme/theme";

export default function ServersScreen({ navigation }) {
    const [servers, setServers] = useState([]);
    const [invites, setInvites] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [showCreate, setShowCreate] = useState(false);
    const [newServerName, setNewServerName] = useState("");

    const load = useCallback(async () => {
        setIsLoading(true);
        setError("");
        try {
            const [mine, received] = await Promise.all([
                serversApi.mine(),
                invitesApi.received().catch(() => []),
            ]);
            setServers(mine);
            setInvites(received);
        } catch (err) {
            setError(err.message || "Failed to load servers");
        } finally {
            setIsLoading(false);
        }
    }, []);

    useFocusEffect(
        useCallback(() => {
            load();
        }, [load])
    );

    const createServer = async () => {
        const name = newServerName.trim();
        if (name.length < 2) return;
        try {
            const server = await serversApi.create(name);
            setShowCreate(false);
            setNewServerName("");
            await load();
            navigation.navigate("ServerDetail", { serverId: server.id, serverName: server.name });
        } catch (err) {
            Alert.alert("Could not create server", err.message);
        }
    };

    const acceptInvite = async (id) => {
        try {
            await invitesApi.accept(id);
            load();
        } catch (err) {
            Alert.alert("Could not accept invite", err.message);
        }
    };

    const declineInvite = async (id) => {
        try {
            await invitesApi.decline(id);
            load();
        } catch (err) {
            Alert.alert("Could not decline invite", err.message);
        }
    };

    return (
        <SafeAreaView style={styles.container} edges={["top"]}>
            <View style={styles.header}>
                <Text style={styles.title}>Servers</Text>
                <Pressable style={styles.addBtn} onPress={() => setShowCreate((v) => !v)}>
                    <Text style={styles.addBtnText}>{showCreate ? "Cancel" : "+ Create"}</Text>
                </Pressable>
            </View>

            {showCreate && (
                <View style={styles.createRow}>
                    <TextInput
                        style={styles.input}
                        placeholder="Server name"
                        placeholderTextColor={colors.textMuted}
                        value={newServerName}
                        onChangeText={setNewServerName}
                    />
                    <Pressable style={styles.submitBtn} onPress={createServer}>
                        <Text style={styles.submitBtnText}>Create</Text>
                    </Pressable>
                </View>
            )}

            {isLoading ? (
                <ActivityIndicator color={colors.accentStart} style={{ marginTop: 24 }} />
            ) : error ? (
                <Text style={styles.error}>{error}</Text>
            ) : (
                <FlatList
                    data={servers}
                    keyExtractor={(item) => String(item.id)}
                    contentContainerStyle={styles.list}
                    ListHeaderComponent={
                        invites.length ? (
                            <View style={{ gap: 8, marginBottom: 12 }}>
                                {invites.map((inv) => (
                                    <View key={inv.id} style={styles.inviteBanner}>
                                        <Text style={styles.inviteText}>
                                            <Text style={{ fontWeight: "700" }}>{inv.creatorName}</Text> invited you to{" "}
                                            <Text style={{ fontWeight: "700" }}>{inv.serverName}</Text>
                                        </Text>
                                        <View style={styles.inviteActions}>
                                            <Pressable style={styles.acceptBtn} onPress={() => acceptInvite(inv.id)}>
                                                <Text style={styles.acceptBtnText}>Accept</Text>
                                            </Pressable>
                                            <Pressable style={styles.declineBtn} onPress={() => declineInvite(inv.id)}>
                                                <Text style={styles.declineBtnText}>Decline</Text>
                                            </Pressable>
                                        </View>
                                    </View>
                                ))}
                            </View>
                        ) : null
                    }
                    ListEmptyComponent={<Text style={styles.empty}>No servers yet. Create one to get started.</Text>}
                    renderItem={({ item }) => (
                        <Pressable
                            style={styles.row}
                            onPress={() => navigation.navigate("ServerDetail", { serverId: item.id, serverName: item.name })}
                        >
                            <Avatar name={item.name} colorIndex={1} size={44} />
                            <View style={styles.rowInfo}>
                                <Text style={styles.rowName}>{item.name}</Text>
                                {item.description ? <Text style={styles.rowSub}>{item.description}</Text> : null}
                            </View>
                        </Pressable>
                    )}
                />
            )}
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 20,
        paddingTop: 16,
        paddingBottom: 12,
        borderBottomColor: colors.border,
        borderBottomWidth: 1,
    },
    title: { color: colors.text, fontSize: 18, fontWeight: "700" },
    addBtn: { backgroundColor: colors.bgInput, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
    addBtnText: { color: colors.text, fontSize: 13, fontWeight: "600" },
    createRow: { flexDirection: "row", gap: 10, padding: 16 },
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
    submitBtn: { backgroundColor: colors.accentStart, borderRadius: 8, paddingHorizontal: 16, justifyContent: "center" },
    submitBtnText: { color: "white", fontWeight: "600", fontSize: 13 },
    list: { padding: 12, gap: 4 },
    row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 10, borderRadius: 8 },
    rowInfo: { flex: 1 },
    rowName: { color: colors.text, fontSize: 14, fontWeight: "600" },
    rowSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
    empty: { color: colors.textMuted, fontSize: 13, padding: 12 },
    error: { color: colors.danger, padding: 12, fontSize: 13 },
    inviteBanner: { backgroundColor: "#23314a", borderRadius: 8, padding: 12, gap: 8 },
    inviteText: { color: colors.text, fontSize: 13 },
    inviteActions: { flexDirection: "row", gap: 8 },
    acceptBtn: { backgroundColor: colors.accentStart, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 },
    acceptBtnText: { color: "white", fontSize: 12, fontWeight: "600" },
    declineBtn: { backgroundColor: colors.bgInput, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 },
    declineBtnText: { color: colors.text, fontSize: 12, fontWeight: "600" },
});
