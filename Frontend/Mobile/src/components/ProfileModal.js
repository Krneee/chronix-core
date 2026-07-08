import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { rolesApi } from "../api/roles";
import { serversApi } from "../api/servers";
import { usersApi } from "../api/users";
import { useLanguage } from "../i18n/LanguageContext";
import { usePresence } from "../realtime/PresenceContext";
import { statusColor, statusLabel } from "../theme/theme";
import { useTheme } from "../theme/ThemeContext";
import Avatar from "./Avatar";

// Shared profile peek used from chat (DM + channel messages) and the server
// member list — fetches the full user record so pronouns/about-me are always
// up to date, not just whatever fields the calling list happened to include.
//
// Pass `serverId` when opening this for someone in a server context (channel
// chat or the server's member list) to additionally show that member's roles,
// and — if the viewer has permission — assign/unassign them right here.
export default function ProfileModal({ visible, userId, fallbackName, serverId, onClose }) {
    const { colors } = useTheme();
    const { t } = useLanguage();
    const { presence } = usePresence();
    const styles = createStyles(colors);
    const [profile, setProfile] = useState(null);
    const [isLoading, setIsLoading] = useState(false);

    // Server-role context — only populated when `serverId` is provided.
    const [ownerId, setOwnerId] = useState(null);
    const [serverRoles, setServerRoles] = useState([]);
    const [memberRoleIds, setMemberRoleIds] = useState([]);
    const [myPermissions, setMyPermissions] = useState([]);
    const [isEditingRoles, setIsEditingRoles] = useState(false);
    const [draftRoleIds, setDraftRoleIds] = useState([]);
    const [isSavingRoles, setIsSavingRoles] = useState(false);

    useEffect(() => {
        if (!visible || !userId) return;
        let active = true;
        setIsLoading(true);
        setProfile(null);
        setIsEditingRoles(false);
        usersApi
            .get(userId)
            .then((data) => {
                if (active) setProfile(data);
            })
            .catch(() => {})
            .finally(() => {
                if (active) setIsLoading(false);
            });
        return () => {
            active = false;
        };
    }, [visible, userId]);

    useEffect(() => {
        if (!visible || !userId || !serverId) {
            setOwnerId(null);
            setServerRoles([]);
            setMemberRoleIds([]);
            setMyPermissions([]);
            return;
        }
        let active = true;
        Promise.all([
            serversApi.get(serverId),
            rolesApi.list(serverId),
            serversApi.memberRoles(serverId, userId),
            serversApi.myPermissions(serverId),
        ])
            .then(([server, roles, memberRoles, permissions]) => {
                if (!active) return;
                setOwnerId(server.ownerId);
                setServerRoles(roles);
                setMemberRoleIds(memberRoles);
                setMyPermissions(permissions);
            })
            .catch(() => {
                // best-effort — the profile itself still shows without role info
            });
        return () => {
            active = false;
        };
    }, [visible, userId, serverId]);

    const name = profile?.displayName || fallbackName || "";
    const liveStatus = profile ? presence[profile.id] ?? profile.status : null;

    const isServerOwner = serverId != null && userId === ownerId;
    const canManageRoles =
        serverId != null &&
        !isServerOwner &&
        (myPermissions.includes("administrator") || myPermissions.includes("manage_roles"));

    const startEditingRoles = () => {
        setDraftRoleIds(memberRoleIds);
        setIsEditingRoles(true);
    };

    const toggleDraftRole = (roleId) => {
        setDraftRoleIds((prev) =>
            prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId]
        );
    };

    const saveRoles = async () => {
        setIsSavingRoles(true);
        try {
            const saved = await serversApi.setMemberRoles(serverId, userId, draftRoleIds);
            setMemberRoleIds(saved);
            setIsEditingRoles(false);
        } catch (err) {
            Alert.alert("Could not update roles", err.message);
        } finally {
            setIsSavingRoles(false);
        }
    };

    // Roles marked "default" apply to every member of *this* server implicitly
    // (no explicit MemberRole row) — shown alongside explicitly assigned ones
    // so it's clear this is the current server's own default role, not some
    // shared/global one, especially once an owner renames it per server.
    const assignedRoles = serverRoles.filter((r) => r.isDefault || memberRoleIds.includes(r.id));

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose}>
                <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
                    {isLoading ? (
                        <ActivityIndicator color={colors.accentStart} />
                    ) : (
                        <>
                            <Avatar name={name} uri={profile?.avatarUrl} size={72} fontSize={26} />
                            <Text style={styles.name}>{name}</Text>
                            <Text style={styles.username}>{profile?.username ? `@${profile.username}` : ""}</Text>
                            {liveStatus != null ? (
                                <View style={styles.statusRow}>
                                    <View style={[styles.statusDot, { backgroundColor: statusColor(liveStatus, colors) }]} />
                                    <Text style={styles.statusText}>{t(statusLabel(liveStatus))}</Text>
                                </View>
                            ) : null}
                            {profile?.pronouns ? <Text style={styles.pronouns}>{profile.pronouns}</Text> : null}
                            {profile?.aboutMe ? <Text style={styles.aboutMe}>{profile.aboutMe}</Text> : null}

                            {serverId != null ? (
                                <View style={styles.rolesSection}>
                                    <View style={styles.rolesHeader}>
                                        <Text style={styles.rolesLabel}>{t("profileRoles")}</Text>
                                        {canManageRoles && !isEditingRoles ? (
                                            <Pressable onPress={startEditingRoles}>
                                                <Text style={styles.editLink}>{t("commonEdit")}</Text>
                                            </Pressable>
                                        ) : null}
                                    </View>

                                    {!isEditingRoles ? (
                                        <View style={styles.chipRow}>
                                            {isServerOwner ? (
                                                <View style={[styles.chip, styles.ownerChip]}>
                                                    <Text style={styles.ownerChipText}>{t("profileOwner")}</Text>
                                                </View>
                                            ) : null}
                                            {assignedRoles.map((r) => (
                                                <View key={r.id} style={styles.chip}>
                                                    <View style={[styles.chipDot, { backgroundColor: r.color }]} />
                                                    <Text style={styles.chipText}>{r.name}</Text>
                                                </View>
                                            ))}
                                            {!isServerOwner && assignedRoles.length === 0 ? (
                                                <Text style={styles.noRoles}>{t("profileNoRolesAssigned")}</Text>
                                            ) : null}
                                        </View>
                                    ) : (
                                        <View style={styles.editList}>
                                            {serverRoles.map((r) => {
                                                const active = draftRoleIds.includes(r.id);
                                                return (
                                                    <Pressable
                                                        key={r.id}
                                                        style={styles.editRow}
                                                        onPress={() => toggleDraftRole(r.id)}
                                                    >
                                                        <View style={[styles.checkbox, active && styles.checkboxActive]}>
                                                            {active ? <Ionicons name="checkmark" size={12} color="#fff" /> : null}
                                                        </View>
                                                        <View style={[styles.chipDot, { backgroundColor: r.color }]} />
                                                        <Text style={styles.editRowText}>{r.name}</Text>
                                                    </Pressable>
                                                );
                                            })}
                                            <View style={styles.editActions}>
                                                <Pressable style={styles.cancelBtn} onPress={() => setIsEditingRoles(false)}>
                                                    <Text style={styles.cancelBtnText}>{t("commonCancel")}</Text>
                                                </Pressable>
                                                <Pressable style={styles.saveBtn} onPress={saveRoles} disabled={isSavingRoles}>
                                                    {isSavingRoles ? (
                                                        <ActivityIndicator size="small" color="#fff" />
                                                    ) : (
                                                        <Text style={styles.saveBtnText}>{t("commonSave")}</Text>
                                                    )}
                                                </Pressable>
                                            </View>
                                        </View>
                                    )}
                                </View>
                            ) : null}
                        </>
                    )}
                    <Pressable style={styles.closeBtn} onPress={onClose}>
                        <Text style={styles.closeBtnText}>{t("commonClose")}</Text>
                    </Pressable>
                </Pressable>
            </Pressable>
        </Modal>
    );
}

const createStyles = (colors) => StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", alignItems: "center", padding: 24 },
    card: {
        backgroundColor: colors.bgSidebar,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 24,
        alignItems: "center",
        gap: 4,
        minWidth: 240,
        maxWidth: 320,
        width: "100%",
    },
    name: { color: colors.text, fontSize: 17, fontWeight: "800", marginTop: 12 },
    username: { color: colors.textMuted, fontSize: 13 },
    statusRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 },
    statusDot: { width: 8, height: 8, borderRadius: 4 },
    statusText: { color: colors.textSecondary, fontSize: 12, fontWeight: "600" },
    pronouns: { color: colors.textSecondary, fontSize: 12, fontStyle: "italic", marginTop: 6 },
    aboutMe: { color: colors.textBody, fontSize: 13, lineHeight: 18, marginTop: 10, textAlign: "center" },
    closeBtn: { marginTop: 18, paddingVertical: 8, paddingHorizontal: 20, borderRadius: 10, backgroundColor: colors.bgInput },
    closeBtnText: { color: colors.text, fontSize: 13, fontWeight: "600" },
    rolesSection: { alignSelf: "stretch", marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border },
    rolesHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
    rolesLabel: { color: colors.textMuted, fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: "700" },
    editLink: { color: colors.accentStart, fontSize: 12, fontWeight: "700" },
    chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    chip: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 10,
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
    },
    chipDot: { width: 8, height: 8, borderRadius: 4 },
    chipText: { color: colors.text, fontSize: 12, fontWeight: "600" },
    ownerChip: { borderColor: colors.accentStart + "55", backgroundColor: colors.accentStart + "22" },
    ownerChipText: { color: colors.accentStart, fontSize: 12, fontWeight: "700" },
    noRoles: { color: colors.textMuted, fontSize: 12, fontStyle: "italic" },
    editList: { alignSelf: "stretch", gap: 2 },
    editRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
    checkbox: {
        width: 20,
        height: 20,
        borderRadius: 6,
        borderWidth: 2,
        borderColor: colors.textMuted,
        alignItems: "center",
        justifyContent: "center",
    },
    checkboxActive: { backgroundColor: colors.accentStart, borderColor: colors.accentStart },
    checkboxMark: { color: "#fff", fontSize: 12, fontWeight: "800" },
    editRowText: { color: colors.text, fontSize: 13, fontWeight: "600" },
    editActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 10 },
    cancelBtn: { backgroundColor: colors.bgInput, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
    cancelBtnText: { color: colors.text, fontSize: 12, fontWeight: "600" },
    saveBtn: { backgroundColor: colors.accentStart, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
    saveBtnText: { color: "#fff", fontSize: 12, fontWeight: "700" },
});
