import { useCallback, useEffect, useMemo, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    FlatList,
    Modal,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import Avatar from "../components/Avatar";
import ProfileModal from "../components/ProfileModal";
import { serversApi } from "../api/servers";
import { channelsApi } from "../api/channels";
import { friendshipsApi } from "../api/friendships";
import { usePresence } from "../realtime/PresenceContext";
import { useTheme } from "../theme/ThemeContext";

export default function ServerDetailScreen({ route, navigation }) {
    const { colors } = useTheme();
    const { presence } = usePresence();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const { serverId, serverName } = route.params;
    const [members, setMembers] = useState([]);
    const [channels, setChannels] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");

    const [showCreateChannel, setShowCreateChannel] = useState(false);
    const [newChannelName, setNewChannelName] = useState("");
    const [isCreatingChannel, setIsCreatingChannel] = useState(false);

    const [showInvite, setShowInvite] = useState(false);
    const [friends, setFriends] = useState([]);
    const [inviteStatus, setInviteStatus] = useState("");
    const [profileUserId, setProfileUserId] = useState(null);

    useEffect(() => {
        navigation.setOptions({
            title: serverName,
            headerRight: () => (
                <Pressable onPress={() => setShowInvite(true)} style={styles.headerBtn}>
                    <Text style={styles.headerBtnText}>Invite</Text>
                </Pressable>
            ),
        });
    }, [navigation, serverName]);

    const load = useCallback(async () => {
        setIsLoading(true);
        setError("");
        try {
            const [memberData, channelData] = await Promise.all([
                serversApi.members(serverId),
                channelsApi.list(serverId),
            ]);
            setMembers(memberData);
            setChannels(channelData);
        } catch (err) {
            setError(err.message || "Failed to load server");
        } finally {
            setIsLoading(false);
        }
    }, [serverId]);

    useFocusEffect(
        useCallback(() => {
            load();
        }, [load])
    );

    const createChannel = async () => {
        const name = newChannelName.trim();
        if (name.length < 2) return;
        setIsCreatingChannel(true);
        try {
            const channel = await channelsApi.create(serverId, name);
            setChannels((prev) => [...prev, channel]);
            setShowCreateChannel(false);
            setNewChannelName("");
        } catch (err) {
            Alert.alert("Could not create channel", err.message);
        } finally {
            setIsCreatingChannel(false);
        }
    };

    const openInvite = async () => {
        setInviteStatus("");
        try {
            const data = await friendshipsApi.list();
            setFriends(data);
        } catch (err) {
            setInviteStatus(`Error: ${err.message}`);
        }
    };

    useEffect(() => {
        if (showInvite) openInvite();
    }, [showInvite]);

    const inviteFriend = async (friendUserId) => {
        setInviteStatus("");
        try {
            await serversApi.invite(serverId, friendUserId);
            setInviteStatus("Invite sent!");
        } catch (err) {
            setInviteStatus(`Error: ${err.message}`);
        }
    };

    return (
        <View style={styles.container}>
            <View style={styles.sectionHeader}>
                <Text style={styles.sectionLabel}>Channels</Text>
                <Pressable onPress={() => setShowCreateChannel((v) => !v)}>
                    <Text style={styles.addLink}>{showCreateChannel ? "Cancel" : "+ Add"}</Text>
                </Pressable>
            </View>

            {showCreateChannel && (
                <View style={styles.createRow}>
                    <TextInput
                        style={styles.input}
                        placeholder="channel-name"
                        placeholderTextColor={colors.textMuted}
                        autoCapitalize="none"
                        value={newChannelName}
                        onChangeText={setNewChannelName}
                    />
                    <Pressable style={styles.submitBtn} onPress={createChannel} disabled={isCreatingChannel}>
                        {isCreatingChannel ? (
                            <ActivityIndicator size="small" color="#fff" />
                        ) : (
                            <Text style={styles.submitBtnText}>Create</Text>
                        )}
                    </Pressable>
                </View>
            )}

            <View style={styles.channelList}>
                {channels.length === 0 && !isLoading ? (
                    <Text style={styles.empty}>No channels yet. Add one to get started.</Text>
                ) : (
                    channels.map((c) => (
                        <Pressable
                            key={c.id}
                            style={styles.channelRow}
                            onPress={() =>
                                navigation.navigate("Chat", {
                                    mode: "channel",
                                    channelId: c.id,
                                    title: `# ${c.name}`,
                                    subtitle: c.topic,
                                })
                            }
                        >
                            <Text style={styles.hash}>#</Text>
                            <Text style={styles.channelName}>{c.name}</Text>
                        </Pressable>
                    ))
                )}
            </View>

            <Text style={[styles.sectionLabel, { marginTop: 8 }]}>Members — {members.length}</Text>
            {isLoading ? (
                <ActivityIndicator color={colors.accentStart} style={{ marginTop: 12 }} />
            ) : error ? (
                <Text style={styles.error}>{error}</Text>
            ) : (
                <FlatList
                    data={members}
                    keyExtractor={(item) => String(item.user.id)}
                    contentContainerStyle={styles.memberList}
                    renderItem={({ item, index }) => {
                        const name = item.nickname || item.user.displayName || item.user.username;
                        return (
                            <Pressable style={styles.memberRow} onPress={() => setProfileUserId(item.user.id)}>
                                <Avatar name={name} uri={item.user.avatarUrl} colorIndex={index + 1} size={32} fontSize={13} status={presence[item.user.id] ?? item.user.status} />
                                <Text style={styles.memberName}>{name}</Text>
                            </Pressable>
                        );
                    }}
                />
            )}

            <Modal visible={showInvite} transparent animationType="fade" onRequestClose={() => setShowInvite(false)}>
                <Pressable style={styles.modalBackdrop} onPress={() => setShowInvite(false)}>
                    <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
                        <Text style={styles.modalTitle}>Invite a friend</Text>
                        {inviteStatus ? <Text style={styles.modalStatus}>{inviteStatus}</Text> : null}
                        <FlatList
                            data={friends}
                            keyExtractor={(item) => String(item.id)}
                            ListEmptyComponent={<Text style={styles.empty}>Add friends first to invite them.</Text>}
                            renderItem={({ item }) => {
                                const friendName = item.friend.displayName || item.friend.username;
                                return (
                                    <Pressable style={styles.inviteRow} onPress={() => inviteFriend(item.friend.id)}>
                                        <Avatar name={friendName} uri={item.friend.avatarUrl} colorIndex={item.friend.id} size={34} />
                                        <Text style={styles.inviteName}>{friendName}</Text>
                                        <Text style={styles.inviteAction}>Invite</Text>
                                    </Pressable>
                                );
                            }}
                        />
                        <Pressable style={styles.modalCloseBtn} onPress={() => setShowInvite(false)}>
                            <Text style={styles.modalCloseBtnText}>Close</Text>
                        </Pressable>
                    </Pressable>
                </Pressable>
            </Modal>

            <ProfileModal
                visible={profileUserId != null}
                userId={profileUserId}
                onClose={() => setProfileUserId(null)}
            />
        </View>
    );
}

const createStyles = (colors) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    headerBtn: { paddingHorizontal: 12, paddingVertical: 6 },
    headerBtnText: { color: colors.accentEnd, fontSize: 14, fontWeight: "700" },
    sectionHeader: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 8,
    },
    sectionLabel: {
        color: colors.textMuted,
        fontSize: 11,
        textTransform: "uppercase",
        letterSpacing: 0.5,
        fontWeight: "700",
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 8,
    },
    addLink: { color: colors.accentEnd, fontSize: 13, fontWeight: "700" },
    createRow: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingBottom: 10 },
    input: {
        flex: 1,
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
        color: colors.text,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 9,
        fontSize: 13,
    },
    submitBtn: { backgroundColor: colors.accentStart, borderRadius: 10, paddingHorizontal: 14, justifyContent: "center" },
    submitBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
    channelList: { paddingHorizontal: 12, gap: 4 },
    channelRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 12,
        backgroundColor: colors.bgSidebar,
        borderWidth: 1,
        borderColor: colors.border,
    },
    hash: { color: colors.accentEnd, fontSize: 15, fontWeight: "700" },
    channelName: { color: colors.textBody, fontSize: 14, fontWeight: "600" },
    memberList: { paddingHorizontal: 16, gap: 12, paddingBottom: 16 },
    memberRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 2 },
    memberName: { color: colors.text, fontSize: 13, fontWeight: "600" },
    error: { color: colors.danger, padding: 16, fontSize: 13 },
    empty: { color: colors.textMuted, fontSize: 13, paddingHorizontal: 16, paddingVertical: 8 },
    modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", padding: 24 },
    modalCard: { backgroundColor: colors.bgSidebar, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 18, maxHeight: "70%" },
    modalTitle: { color: colors.text, fontSize: 16, fontWeight: "800", marginBottom: 8 },
    modalStatus: { color: colors.textSecondary, fontSize: 12, marginBottom: 8 },
    inviteRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 },
    inviteName: { color: colors.text, fontSize: 14, fontWeight: "600", flex: 1 },
    inviteAction: { color: colors.accentEnd, fontSize: 13, fontWeight: "700" },
    modalCloseBtn: { marginTop: 12, alignItems: "center", paddingVertical: 10 },
    modalCloseBtnText: { color: colors.textMuted, fontSize: 13, fontWeight: "600" },
});
