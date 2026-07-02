import { useCallback, useEffect, useMemo, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    FlatList,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect } from "@react-navigation/native";
import Avatar from "../components/Avatar";
import ProfileModal from "../components/ProfileModal";
import { useAuth } from "../auth/AuthContext";
import { serversApi } from "../api/servers";
import { channelsApi } from "../api/channels";
import { friendshipsApi } from "../api/friendships";
import { usePresence } from "../realtime/PresenceContext";
import { useVoice } from "../voice/VoiceContext";
import { useTheme } from "../theme/ThemeContext";
import { captureImageAsDataUrl, downloadDataUrlImage } from "../utils/pickImage";

// The API serializes ChannelType as a string ("Text"/"Voice"); accept the
// numeric form too, matching Frontend/Windows/app/js/renderer.js.
const isTextChannel = (c) => c.type === "Text" || c.type === 0;
const isVoiceChannel = (c) => c.type === "Voice" || c.type === 1;

export default function ServerDetailScreen({ route, navigation }) {
    const { colors } = useTheme();
    const { user } = useAuth();
    const { presence } = usePresence();
    const voice = useVoice();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const { serverId, serverName, ownerId: routeOwnerId } = route.params;
    const [server, setServer] = useState(routeOwnerId != null ? { id: serverId, name: serverName, ownerId: routeOwnerId } : null);
    const [members, setMembers] = useState([]);
    const [channels, setChannels] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");

    const [showCreateChannel, setShowCreateChannel] = useState(false);
    const [newChannelName, setNewChannelName] = useState("");
    const [newChannelType, setNewChannelType] = useState(0);
    const [isCreatingChannel, setIsCreatingChannel] = useState(false);

    const [showInvite, setShowInvite] = useState(false);
    const [friends, setFriends] = useState([]);
    const [inviteStatus, setInviteStatus] = useState("");
    const [profileUserId, setProfileUserId] = useState(null);

    const [showServerSettings, setShowServerSettings] = useState(false);
    const [editName, setEditName] = useState(serverName);
    const [editIcon, setEditIcon] = useState(null);
    const [isSavingServer, setIsSavingServer] = useState(false);

    const [editChannel, setEditChannel] = useState(null);
    const [editChannelName, setEditChannelName] = useState("");
    const [isSavingChannel, setIsSavingChannel] = useState(false);

    // Effective permission ids for the current user in this server — drives
    // whether kick/ban actions and the banned-users list show up at all.
    const [myPermissions, setMyPermissions] = useState([]);
    const [managingMemberId, setManagingMemberId] = useState(null);

    const [showBans, setShowBans] = useState(false);
    const [bans, setBans] = useState([]);
    const [isLoadingBans, setIsLoadingBans] = useState(false);
    const [unbanningUserId, setUnbanningUserId] = useState(null);

    const isOwner = server?.ownerId === user?.id;
    const canKick = isOwner || myPermissions.includes("kick_members") || myPermissions.includes("administrator");
    const canBan = isOwner || myPermissions.includes("ban_members") || myPermissions.includes("administrator");

    useEffect(() => {
        navigation.setOptions({
            title: serverName,
            headerRight: () => (
                <View style={{ flexDirection: "row" }}>
                    {isOwner ? (
                        <Pressable
                            onPress={() => navigation.navigate("Roles", { serverId })}
                            style={styles.headerBtn}
                        >
                            <Text style={styles.headerBtnText}>Roles</Text>
                        </Pressable>
                    ) : null}
                    {isOwner ? (
                        <Pressable
                            onPress={() => {
                                setEditName(server?.name || serverName);
                                setEditIcon(null);
                                setShowServerSettings(true);
                            }}
                            style={styles.headerBtn}
                        >
                            <Text style={styles.headerBtnText}>⚙︎</Text>
                        </Pressable>
                    ) : null}
                    {canBan ? (
                        <Pressable onPress={openBans} style={styles.headerBtn}>
                            <Text style={styles.headerBtnText}>Banned</Text>
                        </Pressable>
                    ) : null}
                    <Pressable onPress={() => setShowInvite(true)} style={styles.headerBtn}>
                        <Text style={styles.headerBtnText}>Invite</Text>
                    </Pressable>
                </View>
            ),
        });
    }, [navigation, serverName, isOwner, canBan, server]);

    const load = useCallback(async () => {
        setIsLoading(true);
        setError("");
        try {
            const [serverData, memberData, channelData, permissions] = await Promise.all([
                serversApi.get(serverId),
                serversApi.members(serverId),
                channelsApi.list(serverId),
                serversApi.myPermissions(serverId).catch(() => []),
            ]);
            setServer(serverData);
            setMembers(memberData);
            setChannels(channelData);
            setMyPermissions(permissions);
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
            const channel = await channelsApi.create(serverId, name, newChannelType);
            setChannels((prev) => [...prev, channel]);
            setShowCreateChannel(false);
            setNewChannelName("");
            setNewChannelType(0);
        } catch (err) {
            Alert.alert("Could not create channel", err.message);
        } finally {
            setIsCreatingChannel(false);
        }
    };

    const toggleVoiceChannel = (channel) => {
        if (voice.currentChannelId === String(channel.id)) {
            voice.leaveVoiceChannel();
        } else {
            voice.joinVoiceChannel(channel.id, channel.name);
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

    const applyServerIcon = async (source) => {
        const { dataUrl, error: pickError } = await captureImageAsDataUrl(source);
        if (pickError) {
            Alert.alert("Could not pick image", pickError);
            return;
        }
        if (dataUrl) setEditIcon(dataUrl);
    };

    const pickServerIcon = () => {
        const currentIcon = editIcon || server?.iconUrl;
        Alert.alert("Server Icon", undefined, [
            { text: "Take Photo", onPress: () => applyServerIcon("camera") },
            { text: "Choose from Library", onPress: () => applyServerIcon("library") },
            ...(currentIcon
                ? [{ text: "Save Current Icon", onPress: () => saveServerIconToDevice(currentIcon) }]
                : []),
            { text: "Cancel", style: "cancel" },
        ]);
    };

    const saveServerIconToDevice = async (iconUrl) => {
        const { error: saveError } = await downloadDataUrlImage(iconUrl);
        if (saveError) {
            Alert.alert("Could not save image", saveError);
        } else {
            Alert.alert("Saved", "Server icon saved to your photos.");
        }
    };

    const saveServerSettings = async () => {
        const name = editName.trim();
        if (name.length < 2) return;
        setIsSavingServer(true);
        try {
            const patch = { name };
            if (editIcon) patch.iconUrl = editIcon;
            const updated = await serversApi.update(serverId, patch);
            setServer(updated);
            navigation.setParams({ serverName: updated.name });
            setShowServerSettings(false);
        } catch (err) {
            Alert.alert("Could not update server", err.message);
        } finally {
            setIsSavingServer(false);
        }
    };

    const deleteServer = () => {
        Alert.alert(
            "Delete server?",
            `"${server?.name}" and all of its channels will be permanently deleted.`,
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Delete",
                    style: "destructive",
                    onPress: async () => {
                        try {
                            await serversApi.remove(serverId);
                            setShowServerSettings(false);
                            navigation.goBack();
                        } catch (err) {
                            Alert.alert("Could not delete server", err.message);
                        }
                    },
                },
            ]
        );
    };

    const openEditChannel = (channel) => {
        setEditChannel(channel);
        setEditChannelName(channel.name);
    };

    const saveChannelEdit = async () => {
        const name = editChannelName.trim();
        if (name.length < 2) return;
        setIsSavingChannel(true);
        try {
            const updated = await channelsApi.update(editChannel.id, { name });
            setChannels((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
            setEditChannel(null);
        } catch (err) {
            Alert.alert("Could not update channel", err.message);
        } finally {
            setIsSavingChannel(false);
        }
    };

    const deleteChannel = () => {
        Alert.alert(
            "Delete channel?",
            `"#${editChannel.name}" and its messages will be permanently deleted.`,
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Delete",
                    style: "destructive",
                    onPress: async () => {
                        try {
                            await channelsApi.remove(editChannel.id);
                            setChannels((prev) => prev.filter((c) => c.id !== editChannel.id));
                            setEditChannel(null);
                        } catch (err) {
                            Alert.alert("Could not delete channel", err.message);
                        }
                    },
                },
            ]
        );
    };

    // Long-press entry point for a member row. The owner can't be targeted
    // (backend rejects kicking/banning them anyway), and the sheet only
    // offers actions the current user actually has permission for.
    const openMemberActions = (member) => {
        const name = member.nickname || member.user.displayName || member.user.username;
        if (member.user.id === server?.ownerId || (!canKick && !canBan) || managingMemberId) return;

        const actions = [];
        if (canKick) {
            actions.push({
                text: "Kick",
                style: "destructive",
                onPress: () => confirmKick(member.user.id, name),
            });
        }
        if (canBan) {
            actions.push({
                text: "Ban",
                style: "destructive",
                onPress: () => confirmBan(member.user.id, name),
            });
        }
        actions.push({ text: "Cancel", style: "cancel" });

        Alert.alert(name, undefined, actions);
    };

    const confirmKick = (userId, name) => {
        Alert.alert(
            "Kick member?",
            `"${name}" will be removed from this server. They can rejoin with a new invite.`,
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Kick",
                    style: "destructive",
                    onPress: async () => {
                        setManagingMemberId(userId);
                        try {
                            await serversApi.kick(serverId, userId);
                            setMembers((prev) => prev.filter((m) => m.user.id !== userId));
                        } catch (err) {
                            Alert.alert("Could not kick member", err.message);
                        } finally {
                            setManagingMemberId(null);
                        }
                    },
                },
            ]
        );
    };

    const confirmBan = (userId, name) => {
        Alert.alert(
            "Ban member?",
            `"${name}" will be removed and won't be able to rejoin this server until unbanned.`,
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Ban",
                    style: "destructive",
                    onPress: async () => {
                        setManagingMemberId(userId);
                        try {
                            await serversApi.ban(serverId, userId);
                            setMembers((prev) => prev.filter((m) => m.user.id !== userId));
                        } catch (err) {
                            Alert.alert("Could not ban member", err.message);
                        } finally {
                            setManagingMemberId(null);
                        }
                    },
                },
            ]
        );
    };

    const openBans = async () => {
        setShowBans(true);
        setIsLoadingBans(true);
        try {
            const list = await serversApi.bans(serverId);
            setBans(list);
        } catch (err) {
            Alert.alert("Could not load banned users", err.message);
        } finally {
            setIsLoadingBans(false);
        }
    };

    const unbanUser = async (banUserId) => {
        setUnbanningUserId(banUserId);
        try {
            await serversApi.unban(serverId, banUserId);
            setBans((prev) => prev.filter((b) => b.userId !== banUserId));
        } catch (err) {
            Alert.alert("Could not unban user", err.message);
        } finally {
            setUnbanningUserId(null);
        }
    };

    const sortedMembers = members.slice().sort((a, b) =>
        (b.user.id === server?.ownerId ? 1 : 0) - (a.user.id === server?.ownerId ? 1 : 0)
    );

    return (
        <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : "height"}>
            <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                <LinearGradient
                    colors={[colors.accentStart, colors.accentEnd]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.hero}
                >
                    <Avatar name={server?.name || serverName || "?"} uri={server?.iconUrl} colorIndex={1} size={64} fontSize={24} />
                    <Text style={styles.heroName} numberOfLines={1}>{server?.name || serverName}</Text>
                    <Text style={styles.heroMeta}>
                        {members.length} {members.length === 1 ? "member" : "members"} · {channels.length} {channels.length === 1 ? "channel" : "channels"}
                    </Text>
                </LinearGradient>

                <View style={styles.card}>
                    <View style={styles.sectionHeader}>
                        <Text style={styles.sectionLabel}>Channels</Text>
                        <Pressable onPress={() => setShowCreateChannel((v) => !v)}>
                            <Text style={styles.addLink}>{showCreateChannel ? "Cancel" : "+ Add"}</Text>
                        </Pressable>
                    </View>

                    {showCreateChannel && (
                        <View>
                            <View style={styles.typeToggleRow}>
                                <Pressable
                                    style={[styles.typeToggleBtn, newChannelType === 0 && styles.typeToggleBtnActive]}
                                    onPress={() => setNewChannelType(0)}
                                >
                                    <Text style={[styles.typeToggleText, newChannelType === 0 && styles.typeToggleTextActive]}># Text</Text>
                                </Pressable>
                                <Pressable
                                    style={[styles.typeToggleBtn, newChannelType === 1 && styles.typeToggleBtnActive]}
                                    onPress={() => setNewChannelType(1)}
                                >
                                    <Text style={[styles.typeToggleText, newChannelType === 1 && styles.typeToggleTextActive]}>🔊 Voice</Text>
                                </Pressable>
                            </View>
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
                        </View>
                    )}

                    <View style={styles.channelList}>
                        {channels.length === 0 && !isLoading ? (
                            <Text style={styles.empty}>No channels yet. Add one to get started.</Text>
                        ) : (
                            <>
                                {channels.filter(isTextChannel).map((c) => (
                                    <Pressable
                                        key={c.id}
                                        style={({ pressed }) => [styles.channelRow, pressed && styles.channelRowPressed]}
                                        onPress={() =>
                                            navigation.navigate("Chat", {
                                                mode: "channel",
                                                channelId: c.id,
                                                serverId,
                                                title: `# ${c.name}`,
                                                subtitle: c.topic,
                                            })
                                        }
                                        onLongPress={isOwner ? () => openEditChannel(c) : undefined}
                                    >
                                        <View style={styles.hashBadge}>
                                            <Text style={styles.hash}>#</Text>
                                        </View>
                                        <View style={styles.channelTextCol}>
                                            <Text style={styles.channelName} numberOfLines={1}>{c.name}</Text>
                                            {c.topic ? (
                                                <Text style={styles.channelTopic} numberOfLines={1}>{c.topic}</Text>
                                            ) : null}
                                        </View>
                                        {isOwner ? (
                                            <Pressable onPress={() => openEditChannel(c)} style={styles.channelEditBtn}>
                                                <Text style={styles.channelEditBtnText}>⋯</Text>
                                            </Pressable>
                                        ) : (
                                            <Text style={styles.chevron}>›</Text>
                                        )}
                                    </Pressable>
                                ))}

                                {channels.filter(isVoiceChannel).map((c) => {
                                    const isJoined = voice.currentChannelId === String(c.id);
                                    const isBusy = voice.isConnecting && !isJoined;
                                    const channelParticipants = isJoined ? Object.values(voice.participants) : [];
                                    return (
                                        <View key={c.id} style={styles.voiceChannelGroup}>
                                            <Pressable
                                                style={({ pressed }) => [
                                                    styles.channelRow,
                                                    pressed && styles.channelRowPressed,
                                                    isJoined && styles.channelRowConnected,
                                                ]}
                                                onPress={() => toggleVoiceChannel(c)}
                                                onLongPress={isOwner ? () => openEditChannel(c) : undefined}
                                                disabled={isBusy}
                                            >
                                                <View style={styles.hashBadge}>
                                                    <Text style={styles.hash}>🔊</Text>
                                                </View>
                                                <View style={styles.channelTextCol}>
                                                    <Text style={styles.channelName} numberOfLines={1}>{c.name}</Text>
                                                </View>
                                                {isBusy ? (
                                                    <ActivityIndicator size="small" color={colors.accentStart} />
                                                ) : (
                                                    <Text style={isJoined ? styles.voiceLeaveText : styles.voiceJoinText}>
                                                        {isJoined ? "Leave" : "Join"}
                                                    </Text>
                                                )}
                                                {isOwner ? (
                                                    <Pressable onPress={() => openEditChannel(c)} style={styles.channelEditBtn}>
                                                        <Text style={styles.channelEditBtnText}>⋯</Text>
                                                    </Pressable>
                                                ) : null}
                                            </Pressable>
                                            {isJoined && channelParticipants.length > 0 ? (
                                                <View style={styles.voiceParticipantList}>
                                                    {channelParticipants.map((p, idx) => (
                                                        <View key={idx} style={styles.voiceParticipantRow}>
                                                            <Avatar name={p.name} colorIndex={idx + 1} size={22} fontSize={10} />
                                                            <Text style={styles.voiceParticipantName} numberOfLines={1}>{p.name}</Text>
                                                            {p.muted ? <Text style={styles.voiceMutedTag}>Muted</Text> : null}
                                                        </View>
                                                    ))}
                                                </View>
                                            ) : null}
                                        </View>
                                    );
                                })}
                            </>
                        )}
                    </View>
                </View>

                <View style={styles.card}>
                    <Text style={styles.sectionLabel}>Members — {members.length}</Text>
                    {isLoading ? (
                        <ActivityIndicator color={colors.accentStart} style={{ marginVertical: 16 }} />
                    ) : error ? (
                        <Text style={styles.error}>{error}</Text>
                    ) : (
                        <View style={styles.memberGrid}>
                            {sortedMembers.map((item, index) => {
                                const name = item.nickname || item.user.displayName || item.user.username;
                                const isServerOwner = item.user.id === server?.ownerId;
                                const isBusy = managingMemberId === item.user.id;
                                return (
                                    <Pressable
                                        key={item.user.id}
                                        style={[styles.memberTile, isBusy && styles.memberRowBusy]}
                                        onPress={() => setProfileUserId(item.user.id)}
                                        onLongPress={() => openMemberActions(item)}
                                    >
                                        <Avatar name={name} uri={item.user.avatarUrl} colorIndex={index + 1} size={52} fontSize={18} status={presence[item.user.id] ?? item.user.status} />
                                        <Text style={styles.memberTileName} numberOfLines={1}>{name}</Text>
                                        {isServerOwner ? (
                                            <View style={styles.ownerBadge}>
                                                <Text style={styles.ownerBadgeText}>Owner</Text>
                                            </View>
                                        ) : null}
                                    </Pressable>
                                );
                            })}
                        </View>
                    )}
                </View>
            </ScrollView>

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

            <Modal visible={showServerSettings} transparent animationType="fade" onRequestClose={() => setShowServerSettings(false)}>
                <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
                    <Pressable style={styles.modalBackdrop} onPress={() => setShowServerSettings(false)}>
                        <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
                            <Text style={styles.modalTitle}>Server Settings</Text>
                            <View style={styles.editIconRow}>
                                <Pressable onPress={pickServerIcon}>
                                    <Avatar name={editName || "?"} uri={editIcon || server?.iconUrl} colorIndex={3} size={56} fontSize={20} />
                                </Pressable>
                                <Pressable style={styles.changeIconBtn} onPress={pickServerIcon}>
                                    <Text style={styles.changeIconBtnText}>Change Icon</Text>
                                </Pressable>
                            </View>
                            <TextInput
                                style={[styles.input, { flex: 0, marginBottom: 10 }]}
                                value={editName}
                                onChangeText={setEditName}
                                placeholderTextColor={colors.textMuted}
                            />
                            <Pressable style={[styles.submitBtn, { paddingVertical: 11 }]} onPress={saveServerSettings} disabled={isSavingServer}>
                                {isSavingServer ? (
                                    <ActivityIndicator size="small" color="#fff" />
                                ) : (
                                    <Text style={styles.submitBtnText}>Save</Text>
                                )}
                            </Pressable>
                            <Pressable style={styles.deleteBtn} onPress={deleteServer}>
                                <Text style={styles.deleteBtnText}>Delete Server</Text>
                            </Pressable>
                            <Pressable style={styles.modalCloseBtn} onPress={() => setShowServerSettings(false)}>
                                <Text style={styles.modalCloseBtnText}>Cancel</Text>
                            </Pressable>
                        </Pressable>
                    </Pressable>
                </KeyboardAvoidingView>
            </Modal>

            <Modal visible={!!editChannel} transparent animationType="fade" onRequestClose={() => setEditChannel(null)}>
                <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
                    <Pressable style={styles.modalBackdrop} onPress={() => setEditChannel(null)}>
                        <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
                            <Text style={styles.modalTitle}>Edit Channel</Text>
                            <TextInput
                                style={[styles.input, { flex: 0, marginBottom: 10 }]}
                                value={editChannelName}
                                onChangeText={setEditChannelName}
                                autoCapitalize="none"
                                placeholderTextColor={colors.textMuted}
                            />
                            <Pressable style={[styles.submitBtn, { paddingVertical: 11 }]} onPress={saveChannelEdit} disabled={isSavingChannel}>
                                {isSavingChannel ? (
                                    <ActivityIndicator size="small" color="#fff" />
                                ) : (
                                    <Text style={styles.submitBtnText}>Save</Text>
                                )}
                            </Pressable>
                            <Pressable style={styles.deleteBtn} onPress={deleteChannel}>
                                <Text style={styles.deleteBtnText}>Delete Channel</Text>
                            </Pressable>
                            <Pressable style={styles.modalCloseBtn} onPress={() => setEditChannel(null)}>
                                <Text style={styles.modalCloseBtnText}>Cancel</Text>
                            </Pressable>
                        </Pressable>
                    </Pressable>
                </KeyboardAvoidingView>
            </Modal>

            <ProfileModal
                visible={profileUserId != null}
                userId={profileUserId}
                serverId={serverId}
                onClose={() => setProfileUserId(null)}
            />

            <Modal visible={showBans} transparent animationType="fade" onRequestClose={() => setShowBans(false)}>
                <Pressable style={styles.modalBackdrop} onPress={() => setShowBans(false)}>
                    <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
                        <Text style={styles.modalTitle}>Banned Users</Text>
                        {isLoadingBans ? (
                            <ActivityIndicator color={colors.accentStart} style={{ marginVertical: 12 }} />
                        ) : (
                            <FlatList
                                data={bans}
                                keyExtractor={(item) => String(item.id)}
                                ListEmptyComponent={<Text style={styles.empty}>No one is banned.</Text>}
                                renderItem={({ item }) => (
                                    <View style={styles.banRow}>
                                        <Text style={styles.banName} numberOfLines={1}>{item.username}</Text>
                                        <Pressable
                                            style={styles.unbanBtn}
                                            onPress={() => unbanUser(item.userId)}
                                            disabled={unbanningUserId === item.userId}
                                        >
                                            {unbanningUserId === item.userId ? (
                                                <ActivityIndicator size="small" color={colors.text} />
                                            ) : (
                                                <Text style={styles.unbanBtnText}>Unban</Text>
                                            )}
                                        </Pressable>
                                    </View>
                                )}
                            />
                        )}
                        <Pressable style={styles.modalCloseBtn} onPress={() => setShowBans(false)}>
                            <Text style={styles.modalCloseBtnText}>Close</Text>
                        </Pressable>
                    </Pressable>
                </Pressable>
            </Modal>
        </KeyboardAvoidingView>
    );
}

const createStyles = (colors) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    flex: { flex: 1 },
    headerBtn: { paddingHorizontal: 12, paddingVertical: 6 },
    headerBtnText: { color: colors.accentEnd, fontSize: 14, fontWeight: "700" },
    scrollContent: { paddingBottom: 32 },
    hero: {
        alignItems: "center",
        paddingTop: 28,
        paddingBottom: 24,
        paddingHorizontal: 20,
        borderBottomLeftRadius: 28,
        borderBottomRightRadius: 28,
        gap: 4,
    },
    heroName: { color: "#fff", fontSize: 20, fontWeight: "800", marginTop: 10 },
    heroMeta: { color: "rgba(255,255,255,0.85)", fontSize: 12, fontWeight: "600" },
    card: {
        backgroundColor: colors.bgSidebar,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: colors.border,
        marginHorizontal: 16,
        marginTop: 16,
        paddingBottom: 12,
        shadowColor: "#000",
        shadowOpacity: 0.06,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 1,
    },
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
    channelList: { paddingHorizontal: 12, gap: 6 },
    channelRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingVertical: 10,
        paddingHorizontal: 10,
        borderRadius: 12,
    },
    channelRowPressed: { backgroundColor: colors.bgInput },
    hashBadge: {
        width: 34,
        height: 34,
        borderRadius: 10,
        backgroundColor: colors.accentStart + "1c",
        alignItems: "center",
        justifyContent: "center",
    },
    hash: { color: colors.accentStart, fontSize: 15, fontWeight: "800" },
    channelTextCol: { flex: 1 },
    channelName: { color: colors.textBody, fontSize: 14, fontWeight: "700" },
    channelTopic: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
    channelEditBtn: { paddingHorizontal: 8, paddingVertical: 2 },
    channelEditBtnText: { color: colors.textMuted, fontSize: 16, fontWeight: "700" },
    typeToggleRow: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingBottom: 8 },
    typeToggleBtn: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.bgInput,
    },
    typeToggleBtnActive: { borderColor: colors.accentStart, backgroundColor: colors.accentStart + "22" },
    typeToggleText: { color: colors.textMuted, fontSize: 12, fontWeight: "700" },
    typeToggleTextActive: { color: colors.accentStart },
    voiceChannelGroup: { gap: 4 },
    channelRowConnected: { borderColor: colors.online },
    voiceJoinText: { color: colors.accentEnd, fontSize: 12, fontWeight: "700" },
    voiceLeaveText: { color: colors.danger, fontSize: 12, fontWeight: "700" },
    voiceParticipantList: { paddingLeft: 28, paddingBottom: 4, gap: 6 },
    voiceParticipantRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    voiceParticipantName: { color: colors.textSecondary, fontSize: 12, flexShrink: 1 },
    voiceMutedTag: { color: colors.textMuted, fontSize: 10, fontStyle: "italic" },
    chevron: { color: colors.textMuted, fontSize: 20, fontWeight: "600" },
    memberGrid: {
        flexDirection: "row",
        flexWrap: "wrap",
        paddingHorizontal: 10,
        paddingTop: 4,
        paddingBottom: 8,
    },
    memberTile: {
        width: "25%",
        alignItems: "center",
        gap: 6,
        paddingVertical: 10,
        paddingHorizontal: 4,
    },
    memberTileName: { color: colors.text, fontSize: 11, fontWeight: "600", maxWidth: "100%" },
    memberRowBusy: { opacity: 0.5 },
    ownerBadge: {
        backgroundColor: colors.accentStart + "22",
        borderWidth: 1,
        borderColor: colors.accentStart + "55",
        borderRadius: 8,
        paddingHorizontal: 6,
        paddingVertical: 2,
    },
    ownerBadgeText: { color: colors.accentStart, fontSize: 10, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.4 },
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
    editIconRow: { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 12 },
    changeIconBtn: { backgroundColor: colors.bgInput, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
    changeIconBtnText: { color: colors.text, fontSize: 12, fontWeight: "700" },
    deleteBtn: { borderWidth: 1, borderColor: colors.danger, borderRadius: 12, paddingVertical: 11, alignItems: "center", marginTop: 10 },
    deleteBtnText: { color: colors.danger, fontWeight: "700", fontSize: 13 },
    banRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 },
    banName: { flex: 1, color: colors.text, fontSize: 14, fontWeight: "600" },
    unbanBtn: { backgroundColor: colors.bgInput, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 7 },
    unbanBtnText: { color: colors.text, fontSize: 12, fontWeight: "700" },
});
