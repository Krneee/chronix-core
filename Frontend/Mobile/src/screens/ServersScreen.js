import { useCallback, useEffect, useMemo, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {
    ActivityIndicator,
    Alert,
    FlatList,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Avatar from "../components/Avatar";
import ScreenHeader from "../components/ScreenHeader";
import { useAuth } from "../auth/AuthContext";
import { serversApi, invitesApi } from "../api/servers";
import { useLanguage } from "../i18n/LanguageContext";
import { usePresence } from "../realtime/PresenceContext";
import { useTheme } from "../theme/ThemeContext";
import { captureImageAsDataUrl } from "../utils/pickImage";

export default function ServersScreen({ navigation }) {
    const { colors } = useTheme();
    const { t } = useLanguage();
    const { user } = useAuth();
    const { notification } = usePresence();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const [servers, setServers] = useState([]);
    const [invites, setInvites] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [showCreate, setShowCreate] = useState(false);
    const [newServerName, setNewServerName] = useState("");
    const [newServerIcon, setNewServerIcon] = useState(null);
    const [isCreating, setIsCreating] = useState(false);
    const [processingInviteId, setProcessingInviteId] = useState(null);

    const [manageServer, setManageServer] = useState(null);
    const [editName, setEditName] = useState("");
    const [editIcon, setEditIcon] = useState(null);
    const [isSavingEdit, setIsSavingEdit] = useState(false);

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

    // If we get kicked/banned while sitting on this screen, drop the server
    // from the list right away instead of leaving a stale card that errors
    // when tapped. (On next focus, load() refetches and confirms it's gone.)
    useEffect(() => {
        if (notification?.kind !== "server_removed") return;
        setServers((prev) => prev.filter((s) => s.id !== notification.serverId));
    }, [notification]);

    const pickNewServerIcon = () => {
        Alert.alert(t("serversServerIconTitle"), undefined, [
            { text: t("commonTakePhoto"), onPress: () => applyNewServerIcon("camera") },
            { text: t("commonChooseFromLibrary"), onPress: () => applyNewServerIcon("library") },
            { text: t("commonCancel"), style: "cancel" },
        ]);
    };

    const applyNewServerIcon = async (source) => {
        const { dataUrl, error: pickError } = await captureImageAsDataUrl(source);
        if (pickError) {
            Alert.alert("Could not pick image", pickError);
            return;
        }
        if (dataUrl) setNewServerIcon(dataUrl);
    };

    const createServer = async () => {
        const name = newServerName.trim();
        if (name.length < 2 || isCreating) return;
        setIsCreating(true);
        try {
            const server = await serversApi.create({ name, iconUrl: newServerIcon || undefined });
            setShowCreate(false);
            setNewServerName("");
            setNewServerIcon(null);
            await load();
            navigation.navigate("ServerDetail", { serverId: server.id, serverName: server.name, ownerId: server.ownerId });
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

    // Long-press on a server card: owners get the full manage/edit sheet,
    // everyone else gets a "leave this server" confirmation instead — they
    // can't rename/delete a server they don't own.
    const openManage = (server) => {
        if (server.ownerId === user?.id) {
            setManageServer(server);
            setEditName(server.name);
            setEditIcon(null);
        } else {
            confirmLeaveServer(server);
        }
    };

    const confirmLeaveServer = (server) => {
        Alert.alert(
            t("serversLeaveTitle"),
            t("serversLeaveBody", { name: server.name }),
            [
                { text: t("commonCancel"), style: "cancel" },
                {
                    text: t("serversLeave"),
                    style: "destructive",
                    onPress: async () => {
                        try {
                            // Backend's DELETE /servers/{id}/members/{userId} lets any
                            // member remove themselves — passing our own id is what
                            // makes this "leave" rather than "kick".
                            await serversApi.leave(server.id, user.id);
                            setServers((prev) => prev.filter((s) => s.id !== server.id));
                        } catch (err) {
                            Alert.alert("Could not leave server", err.message);
                        }
                    },
                },
            ]
        );
    };

    const pickEditIcon = () => {
        Alert.alert(t("serversServerIconTitle"), undefined, [
            { text: t("commonTakePhoto"), onPress: () => applyEditIcon("camera") },
            { text: t("commonChooseFromLibrary"), onPress: () => applyEditIcon("library") },
            { text: t("commonCancel"), style: "cancel" },
        ]);
    };

    const applyEditIcon = async (source) => {
        const { dataUrl, error: pickError } = await captureImageAsDataUrl(source);
        if (pickError) {
            Alert.alert("Could not pick image", pickError);
            return;
        }
        if (dataUrl) setEditIcon(dataUrl);
    };

    const saveServerEdit = async () => {
        const name = editName.trim();
        if (name.length < 2) return;
        setIsSavingEdit(true);
        try {
            const patch = { name };
            if (editIcon) patch.iconUrl = editIcon;
            const updated = await serversApi.update(manageServer.id, patch);
            setServers((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
            setManageServer(null);
        } catch (err) {
            Alert.alert("Could not update server", err.message);
        } finally {
            setIsSavingEdit(false);
        }
    };

    const deleteServer = () => {
        Alert.alert(
            t("serversDeleteTitle"),
            t("serversDeleteBody", { name: manageServer.name }),
            [
                { text: t("commonCancel"), style: "cancel" },
                {
                    text: t("commonDelete"),
                    style: "destructive",
                    onPress: async () => {
                        try {
                            await serversApi.remove(manageServer.id);
                            setServers((prev) => prev.filter((s) => s.id !== manageServer.id));
                            setManageServer(null);
                        } catch (err) {
                            Alert.alert("Could not delete server", err.message);
                        }
                    },
                },
            ]
        );
    };

    return (
        <SafeAreaView style={styles.container} edges={["top"]}>
            <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
            <ScreenHeader
                eyebrow={t("serversEyebrow")}
                title={t("serversTitle")}
                right={
                    <Pressable style={styles.addBtn} onPress={() => setShowCreate((v) => !v)}>
                        <Text style={styles.addBtnText}>{showCreate ? t("commonCancel") : t("serversCreate")}</Text>
                    </Pressable>
                }
            />

            {showCreate && (
                <View style={styles.createBox}>
                    <View style={styles.createRow}>
                        <Pressable style={styles.iconPicker} onPress={pickNewServerIcon}>
                            <Avatar name={newServerName || "?"} uri={newServerIcon} colorIndex={2} size={44} fontSize={16} />
                            <Text style={styles.iconPickerLabel}>{t("serversIcon")}</Text>
                        </Pressable>
                        <TextInput
                            style={styles.input}
                            placeholder={t("serversServerNamePlaceholder")}
                            placeholderTextColor={colors.textMuted}
                            value={newServerName}
                            onChangeText={setNewServerName}
                        />
                    </View>
                    <Pressable style={styles.submitBtn} onPress={createServer} disabled={isCreating}>
                        {isCreating ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.submitBtnText}>{t("commonCreate")}</Text>}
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
                                            <Text style={{ fontWeight: "700", color: colors.text }}>{inv.creatorName}</Text> {t("serversInvitedYouTo")}{" "}
                                            <Text style={{ fontWeight: "700", color: colors.text }}>{inv.serverName}</Text>
                                        </Text>
                                        <View style={styles.inviteActions}>
                                            <Pressable style={styles.acceptBtn} onPress={() => acceptInvite(inv.id)} disabled={!!processingInviteId}>
                                                <Text style={styles.acceptBtnText}>{processingInviteId === inv.id ? "…" : t("alertsAccept")}</Text>
                                            </Pressable>
                                            <Pressable style={styles.declineBtn} onPress={() => declineInvite(inv.id)} disabled={!!processingInviteId}>
                                                <Text style={styles.declineBtnText}>{processingInviteId === inv.id ? "…" : t("alertsDecline")}</Text>
                                            </Pressable>
                                        </View>
                                    </View>
                                ))}
                            </View>
                        ) : null
                    }
                    ListEmptyComponent={<Text style={styles.empty}>{t("serversEmpty")}</Text>}
                    renderItem={({ item, index }) => (
                        <Pressable
                            style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
                            onPress={() => navigation.navigate("ServerDetail", { serverId: item.id, serverName: item.name, ownerId: item.ownerId })}
                            onLongPress={() => openManage(item)}
                        >
                            <LinearGradient
                                colors={[colors.accentStart, colors.accentEnd]}
                                start={{ x: 0, y: 0 }}
                                end={{ x: 1, y: 1 }}
                                style={styles.cardBanner}
                            />
                            <View style={styles.cardAvatarWrap}>
                                <Avatar name={item.name} uri={item.iconUrl} colorIndex={index + 1} size={56} fontSize={22} />
                            </View>
                            <View style={styles.cardBody}>
                                <Text style={styles.cardName} numberOfLines={1}>{item.name}</Text>
                                <Text style={styles.cardSub} numberOfLines={2}>
                                    {item.description || t("serversTapToOpen")}
                                </Text>
                                <View style={styles.cardFooter}>
                                    {item.ownerId === user?.id ? (
                                        <View style={styles.ownerChip}>
                                            <Text style={styles.ownerChipText}>{t("serversOwner")}</Text>
                                        </View>
                                    ) : <View />}
                                    <Text style={styles.cardHint}>{item.ownerId === user?.id ? t("serversHoldToEdit") : t("serversHoldToLeave")}</Text>
                                </View>
                            </View>
                        </Pressable>
                    )}
                />
            )}
        </KeyboardAvoidingView>

            <Modal visible={!!manageServer} transparent animationType="fade" onRequestClose={() => setManageServer(null)}>
                <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"}>
                    <Pressable style={styles.modalBackdrop} onPress={() => setManageServer(null)}>
                        <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
                            <Text style={styles.modalTitle}>{t("serversEditServer")}</Text>
                            <View style={styles.editIconRow}>
                                <Pressable onPress={pickEditIcon}>
                                    <Avatar name={editName || "?"} uri={editIcon || manageServer?.iconUrl} colorIndex={3} size={56} fontSize={20} />
                                </Pressable>
                                <Pressable style={styles.changeIconBtn} onPress={pickEditIcon}>
                                    <Text style={styles.changeIconBtnText}>{t("serversChangeIcon")}</Text>
                                </Pressable>
                            </View>
                            <TextInput
                                style={styles.input}
                                value={editName}
                                onChangeText={setEditName}
                                placeholderTextColor={colors.textMuted}
                            />
                            <Pressable style={styles.submitBtn} onPress={saveServerEdit} disabled={isSavingEdit}>
                                {isSavingEdit ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.submitBtnText}>{t("commonSave")}</Text>}
                            </Pressable>
                            <Pressable style={styles.deleteBtn} onPress={deleteServer}>
                                <Text style={styles.deleteBtnText}>{t("serversDeleteServer")}</Text>
                            </Pressable>
                            <Pressable style={styles.modalCloseBtn} onPress={() => setManageServer(null)}>
                                <Text style={styles.modalCloseBtnText}>{t("commonCancel")}</Text>
                            </Pressable>
                        </Pressable>
                    </Pressable>
                </KeyboardAvoidingView>
            </Modal>
        </SafeAreaView>
    );
}

const createStyles = (colors) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    flex: { flex: 1 },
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
    createBox: { paddingHorizontal: 16, paddingBottom: 12, gap: 10 },
    createRow: { flexDirection: "row", gap: 10, alignItems: "center" },
    iconPicker: { alignItems: "center", gap: 4 },
    iconPickerLabel: { color: colors.textMuted, fontSize: 10, fontWeight: "600" },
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
    submitBtn: { backgroundColor: colors.accentStart, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 12, alignItems: "center", justifyContent: "center" },
    submitBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
    list: { padding: 14 },
    gridRow: { gap: 14, marginBottom: 14 },
    card: {
        flex: 1,
        backgroundColor: colors.bgSidebar,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 20,
        overflow: "hidden",
        minHeight: 168,
        shadowColor: "#000",
        shadowOpacity: 0.08,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 2,
    },
    cardPressed: { opacity: 0.9 },
    cardBanner: { height: 46, width: "100%" },
    cardAvatarWrap: {
        marginTop: -28,
        marginLeft: 14,
        borderRadius: 31,
        borderWidth: 3,
        borderColor: colors.bgSidebar,
        alignSelf: "flex-start",
        backgroundColor: colors.bgSidebar,
    },
    cardBody: { padding: 14, paddingTop: 8, gap: 4, flex: 1 },
    cardName: { color: colors.text, fontSize: 15, fontWeight: "700" },
    cardSub: { color: colors.textMuted, fontSize: 12, lineHeight: 16, flex: 1 },
    cardFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6 },
    ownerChip: {
        backgroundColor: colors.accentStart + "22",
        borderWidth: 1,
        borderColor: colors.accentStart + "55",
        borderRadius: 8,
        paddingHorizontal: 7,
        paddingVertical: 2,
    },
    ownerChipText: { color: colors.accentStart, fontSize: 9, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.4 },
    cardHint: { color: colors.textMuted, fontSize: 10, fontStyle: "italic" },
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
    modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", padding: 24 },
    modalCard: { backgroundColor: colors.bgSidebar, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 18, gap: 12 },
    modalTitle: { color: colors.text, fontSize: 16, fontWeight: "800" },
    editIconRow: { flexDirection: "row", alignItems: "center", gap: 14 },
    changeIconBtn: { backgroundColor: colors.bgInput, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
    changeIconBtnText: { color: colors.text, fontSize: 12, fontWeight: "700" },
    deleteBtn: { borderWidth: 1, borderColor: colors.danger, borderRadius: 12, paddingVertical: 11, alignItems: "center" },
    deleteBtnText: { color: colors.danger, fontWeight: "700", fontSize: 13 },
    modalCloseBtn: { alignItems: "center", paddingVertical: 6 },
    modalCloseBtnText: { color: colors.textMuted, fontSize: 13, fontWeight: "600" },
});
