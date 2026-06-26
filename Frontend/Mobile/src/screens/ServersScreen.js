import { useCallback, useMemo, useState } from "react";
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
import { useTheme } from "../theme/ThemeContext";

export default function ServersScreen({ navigation }) {
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const [servers, setServers] = useState([]);
    const [invites, setInvites] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [showCreate, setShowCreate] = useState(false);
    const [newServerName, setNewServerName] = useState("");
    const [isCreating, setIsCreating] = useState(false);
    const [processingInviteId, setProcessingInviteId] = useState(null);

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
        if (name.length < 2 || isCreating) return;
        setIsCreating(true);
        try {
            const server = await serversApi.create(name);
            setShowCreate(false);
            setNewServerName("");
            await load();
            navigation.navigate("ServerDetail", { serverId: server.id, serverName: server.name });
        } catch (err) {
            Alert.alert("Could not create server", err.message);
        } finally {
            setIsCreating(false);
        }
    };

    const acceptInvite = async (id) => {
        if (processingInviteId) return;
        setProcessingInviteId(id);
        try {
            await invitesApi.accept(id);
            load();
        } catch (err) {
            Alert.alert("Could not accept invite", err.message);
        } finally {
            setProcessingInviteId(null);
        }
    };

    const declineInvite = async (id) => {
        if (processingInviteId) return;
        setProcessingInviteId(id);
        try {
            await invitesApi.decline(id);
            load();
        } catch (err) {
            Alert.alert("Could not decline invite", err.message);
        } finally {
            setProcessingInviteId(null);
        }
    };

    return (
        <SafeAreaView style={styles.container} edges={["top"]}>
            <View style={styles.header}>
                <View>
                    <Text style={styles.eyebrow}>Your space</Text>
                    <Text style={styles.title}>Servers</Text>
                </View>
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
                    <Pressable style={styles.submitBtn} onPress={createServer} disabled={isCreating}>
                        <Text style={styles.submitBtnText}>{isCreating ? "…" : "Create"}</Text>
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
                    numColumns={2}
                    columnWrapperStyle={styles.gridRow}
                    ListHeaderComponent={
                        invites.length ? (
                            <View style={{ gap: 10, marginBottom: 14 }}>
                                {invites.map((inv) => (
                                    <View key={inv.id} style={styles.inviteBanner}>
                                        <Text style={styles.inviteText}>
                                            <Text style={{ fontWeight: "700", color: colors.text }}>{inv.creatorName}</Text> invited you to{" "}
                                            <Text style={{ fontWeight: "700", color: colors.text }}>{inv.serverName}</Text>
                                        </Text>
                                        <View style={styles.inviteActions}>
                                            <Pressable style={styles.acceptBtn} onPress={() => acceptInvite(inv.id)} disabled={!!processingInviteId}>
                                                <Text style={styles.acceptBtnText}>{processingInviteId === inv.id ? "…" : "Accept"}</Text>
                                            </Pressable>
                                            <Pressable style={styles.declineBtn} onPress={() => declineInvite(inv.id)} disabled={!!processingInviteId}>
                                                <Text style={styles.declineBtnText}>{processingInviteId === inv.id ? "…" : "Decline"}</Text>
                                            </Pressable>
                                        </View>
                                    </View>
                                ))}
                            </View>
                        ) : null
                    }
                    ListEmptyComponent={<Text style={styles.empty}>No servers yet. Create one to get started.</Text>}
                    renderItem={({ item, index }) => (
                        <Pressable
                            style={styles.card}
                            onPress={() => navigation.navigate("ServerDetail", { serverId: item.id, serverName: item.name })}
                        >
                            <Avatar name={item.name} colorIndex={index + 1} size={50} fontSize={20} />
                            <Text style={styles.cardName} numberOfLines={1}>{item.name}</Text>
                            <Text style={styles.cardSub} numberOfLines={2}>
                                {item.description || "Tap to open"}
                            </Text>
                        </Pressable>
                    )}
                />
            )}
        </SafeAreaView>
    );
}

const createStyles = (colors) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 20,
        paddingTop: 12,
        paddingBottom: 14,
    },
    eyebrow: { color: colors.accentEnd, fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 1 },
    title: { color: colors.text, fontSize: 24, fontWeight: "800", marginTop: 2 },
    addBtn: {
        backgroundColor: colors.accentStart,
        borderRadius: 12,
        paddingHorizontal: 16,
        paddingVertical: 9,
    },
    addBtnText: { color: "#fff", fontSize: 13, fontWeight: "700" },
    createRow: { flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingBottom: 8 },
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
    submitBtn: { backgroundColor: colors.accentStart, borderRadius: 12, paddingHorizontal: 18, justifyContent: "center" },
    submitBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
    list: { padding: 14 },
    gridRow: { gap: 12, marginBottom: 12 },
    card: {
        flex: 1,
        backgroundColor: colors.bgSidebar,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 20,
        padding: 16,
        gap: 4,
        minHeight: 138,
    },
    cardName: { color: colors.text, fontSize: 15, fontWeight: "700", marginTop: 10 },
    cardSub: { color: colors.textMuted, fontSize: 12, lineHeight: 16 },
    empty: { color: colors.textMuted, fontSize: 13, padding: 12 },
    error: { color: colors.danger, padding: 12, fontSize: 13 },
    inviteBanner: {
        backgroundColor: colors.bgElevated,
        borderWidth: 1,
        borderColor: colors.accentStart + "55",
        borderRadius: 16,
        padding: 14,
        gap: 10,
    },
    inviteText: { color: colors.textBody, fontSize: 13, lineHeight: 18 },
    inviteActions: { flexDirection: "row", gap: 8 },
    acceptBtn: { backgroundColor: colors.accentStart, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 7 },
    acceptBtnText: { color: "#fff", fontSize: 12, fontWeight: "700" },
    declineBtn: { backgroundColor: colors.bgInput, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 7 },
    declineBtnText: { color: colors.text, fontSize: 12, fontWeight: "700" },
});
