import { useCallback, useMemo, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { ActivityIndicator, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import Avatar from "../components/Avatar";
import ScreenHeader from "../components/ScreenHeader";
import { dmApi } from "../api/dm";
import { friendshipsApi } from "../api/friendships";
import { useAuth } from "../auth/AuthContext";
import { useLanguage } from "../i18n/LanguageContext";
import { usePresence } from "../realtime/PresenceContext";
import { fonts, statusLabel } from "../theme/theme";
import { useTheme } from "../theme/ThemeContext";

// Screen that lists your direct messages: group chats and one-on-one friend chats
export default function DirectMessagesScreen({ navigation }) {
    const { colors } = useTheme(); // theme colors
    const { t } = useLanguage(); // translations
    const { user } = useAuth(); // the logged-in user
    const { presence } = usePresence(); // live online/offline status per user
    const styles = useMemo(() => createStyles(colors), [colors]);
    const [friends, setFriends] = useState([]); // list of friends (for 1-on-1 chats)
    const [groups, setGroups] = useState([]); // list of group conversations
    const [isLoading, setIsLoading] = useState(true); // true while loading
    const [error, setError] = useState(""); // error message, if any

    // "Create group" popup state
    const [showCreateGroup, setShowCreateGroup] = useState(false); // is the popup open?
    const [groupName, setGroupName] = useState(""); // typed group name
    const [selectedIds, setSelectedIds] = useState([]); // friends ticked for the new group
    const [isCreatingGroup, setIsCreatingGroup] = useState(false); // true while creating

    // Load friends and group conversations every time the screen comes into focus
    useFocusEffect(
        useCallback(() => {
            let active = true; // guards against setting state after leaving the screen
            (async () => {
                setIsLoading(true);
                try {
                    // Fetch friends and conversations at the same time
                    const [friendsData, conversations] = await Promise.all([
                        friendshipsApi.list(),
                        dmApi.list(),
                    ]);
                    if (active) {
                        setFriends(friendsData);
                        setGroups(conversations.filter((c) => c.isGroup)); // keep only group chats
                    }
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

    // Builds the display name for a group: its custom name, or the members' names joined together
    const groupLabel = (group) => {
        if (group.groupName) return group.groupName;
        const others = group.members.filter((m) => m.id !== user?.id);
        return others.map((m) => m.displayName || m.username).join(", ") || t("dmNewGroup");
    };

    // Tick/untick a friend in the "create group" member list
    const toggleSelected = (friendId) => {
        setSelectedIds((prev) => (prev.includes(friendId) ? prev.filter((id) => id !== friendId) : [...prev, friendId]));
    };

    // Close the create-group popup and reset its fields
    const closeCreateGroup = () => {
        setShowCreateGroup(false);
        setGroupName("");
        setSelectedIds([]);
    };

    // Create the group on the server (needs at least 2 members), then open its chat
    const submitCreateGroup = async () => {
        if (selectedIds.length < 2) return;
        setIsCreatingGroup(true);
        try {
            const group = await dmApi.createGroup(groupName.trim() || null, selectedIds);
            closeCreateGroup();
            navigation.navigate("Chat", {
                mode: "dm",
                conversationId: group.id,
                isGroup: true,
                title: groupLabel(group),
            });
        } catch (err) {
            setError(err.message || "Could not create group");
        } finally {
            setIsCreatingGroup(false);
        }
    };

    // Online friends surface first under their own header, like a proper
    // roster instead of one flat undifferentiated list — mirrors the
    // "Online / All Friends" split from the Windows/desktop client.
    const sections = useMemo(() => {
        const online = friends.filter((f) => (presence[f.friend.id] ?? f.friend.status) === 1);
        const offline = friends.filter((f) => (presence[f.friend.id] ?? f.friend.status) !== 1);
        const rows = [];
        if (groups.length) {
            rows.push({ _type: "header", id: "header-groups", label: t("dmSectionGroups", { count: groups.length }) });
            rows.push(...groups.map((g) => ({ _type: "group", ...g })));
        }
        if (online.length) {
            rows.push({ _type: "header", id: "header-online", label: t("dmSectionOnline", { count: online.length }) });
            rows.push(...online.map((f) => ({ _type: "friend", ...f })));
        }
        if (offline.length) {
            rows.push({ _type: "header", id: "header-offline", label: t("dmSectionAll", { count: offline.length }) });
            rows.push(...offline.map((f) => ({ _type: "friend", ...f })));
        }
        return rows;
    }, [friends, groups, presence, t]);

    // Screen layout: a header, then either a spinner, an error, or the list of chats. Plus the create-group popup.
    return (
        <SafeAreaView style={styles.container} edges={["top"]}>
            <ScreenHeader
                eyebrow={t("messagesEyebrow")}
                title={t("messagesTitle")}
                right={
                    <Pressable style={styles.newGroupBtn} onPress={() => setShowCreateGroup(true)}>
                        <Ionicons name="people" size={14} color="#fff" />
                        <Text style={styles.newGroupBtnText}>{t("dmNewGroup")}</Text>
                    </Pressable>
                }
            />

            {isLoading ? (
                <ActivityIndicator color={colors.accentStart} style={{ marginTop: 24 }} />
            ) : error ? (
                <Text style={styles.error}>{error}</Text>
            ) : (
                <FlatList
                    data={sections}
                    keyExtractor={(item) => (item._type === "header" ? item.id : `${item._type}-${item.id}`)}
                    contentContainerStyle={styles.list}
                    ListEmptyComponent={<Text style={styles.empty}>{t("dmEmpty")}</Text>}
                    renderItem={({ item, index }) => {
                        // A section title row (e.g. "Groups", "Online", "All friends")
                        if (item._type === "header") {
                            return <Text style={styles.sectionLabel}>{item.label}</Text>;
                        }

                        // A group chat row
                        if (item._type === "group") {
                            const name = groupLabel(item);
                            return (
                                <Pressable
                                    style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                                    onPress={() =>
                                        navigation.navigate("Chat", { mode: "dm", conversationId: item.id, isGroup: true, title: name })
                                    }
                                >
                                    <View style={styles.groupIcon}>
                                        <Ionicons name="people" size={20} color={colors.accentStart} />
                                    </View>
                                    <View style={styles.rowInfo}>
                                        <Text style={styles.rowName} numberOfLines={1}>{name}</Text>
                                        <Text style={styles.rowSub}>{t("dmGroupMembers", { count: item.members.length })}</Text>
                                    </View>
                                    <View style={styles.chatBtn}>
                                        <Text style={styles.chatBtnText}>{t("dmChat")}</Text>
                                    </View>
                                </Pressable>
                            );
                        }

                        // Otherwise it's a friend row (a one-on-one chat)
                        const name = item.friend.displayName || item.friend.username;
                        const liveStatus = presence[item.friend.id] ?? item.friend.status; // live status, or last known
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

            <Modal visible={showCreateGroup} transparent animationType="fade" onRequestClose={closeCreateGroup}>
                <Pressable style={styles.modalBackdrop} onPress={closeCreateGroup}>
                    <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
                        <Text style={styles.modalTitle}>{t("dmNewGroupTitle")}</Text>
                        <TextInput
                            style={styles.input}
                            placeholder={t("dmGroupNamePlaceholder")}
                            placeholderTextColor={colors.textMuted}
                            value={groupName}
                            onChangeText={setGroupName}
                        />
                        <Text style={styles.modalSubLabel}>{t("dmSelectMembers")}</Text>
                        <ScrollView style={styles.memberList}>
                            {friends.map((f) => {
                                const name = f.friend.displayName || f.friend.username;
                                const selected = selectedIds.includes(f.friend.id);
                                return (
                                    <Pressable
                                        key={f.friend.id}
                                        style={styles.memberRow}
                                        onPress={() => toggleSelected(f.friend.id)}
                                    >
                                        <Avatar name={name} uri={f.friend.avatarUrl} size={32} />
                                        <Text style={styles.memberName} numberOfLines={1}>{name}</Text>
                                        <Ionicons
                                            name={selected ? "checkbox" : "square-outline"}
                                            size={20}
                                            color={selected ? colors.accentStart : colors.textMuted}
                                        />
                                    </Pressable>
                                );
                            })}
                        </ScrollView>
                        {selectedIds.length < 2 && <Text style={styles.hint}>{t("dmSelectAtLeastTwo")}</Text>}
                        <Pressable
                            style={[styles.submitBtn, selectedIds.length < 2 && styles.submitBtnDisabled]}
                            onPress={submitCreateGroup}
                            disabled={isCreatingGroup || selectedIds.length < 2}
                        >
                            {isCreatingGroup ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.submitBtnText}>{t("commonCreate")}</Text>}
                        </Pressable>
                        <Pressable style={styles.modalCloseBtn} onPress={closeCreateGroup}>
                            <Text style={styles.modalCloseBtnText}>{t("commonCancel")}</Text>
                        </Pressable>
                    </Pressable>
                </Pressable>
            </Modal>
        </SafeAreaView>
    );
}

const createStyles = (colors) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14 },
    eyebrow: { color: colors.accentEnd, fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 1 },
    title: { color: colors.text, fontSize: 24, fontWeight: "800", marginTop: 2 },
    newGroupBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        backgroundColor: colors.accentStart,
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    newGroupBtnText: { color: "#fff", fontSize: 12, fontFamily: fonts.semibold },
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
    groupIcon: {
        width: 46,
        height: 46,
        borderRadius: 23,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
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
    modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", padding: 24 },
    modalCard: { backgroundColor: colors.bgSidebar, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 18, gap: 12, maxHeight: "80%" },
    modalTitle: { color: colors.text, fontSize: 16, fontFamily: fonts.semibold },
    modalSubLabel: { color: colors.textMuted, fontSize: 12, fontFamily: fonts.medium, marginTop: 4 },
    input: {
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        color: colors.text,
        fontSize: 14,
    },
    memberList: { maxHeight: 260 },
    memberRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 },
    memberName: { flex: 1, color: colors.text, fontSize: 14, fontFamily: fonts.body },
    hint: { color: colors.textMuted, fontSize: 12 },
    submitBtn: { backgroundColor: colors.accentStart, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 12, alignItems: "center", justifyContent: "center" },
    submitBtnDisabled: { opacity: 0.5 },
    submitBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
    modalCloseBtn: { alignItems: "center", paddingVertical: 6 },
    modalCloseBtnText: { color: colors.textMuted, fontSize: 13, fontWeight: "600" },
});
