import { useCallback, useMemo, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import {
    ActivityIndicator,
    Alert,
    FlatList,
    Modal,
    Pressable,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TextInput,
    View,
} from "react-native";
import { PERMISSION_CATALOG, rolesApi } from "../api/roles";
import { useLanguage } from "../i18n/LanguageContext";
import { useTheme } from "../theme/ThemeContext";

// Fixed swatch palette for role colors — a full color picker would be
// overkill here, a handful of Discord-style role colors covers this well.
const COLOR_SWATCHES = [
    "#99AAB5", "#1ABC9C", "#3498DB", "#9B59B6",
    "#F1C40F", "#E91E63", "#E74C3C", "#2ECC71",
];

// Server owner's role management screen: create/edit/delete roles for this
// server and choose exactly which permissions (including full Administrator
// rights) each one grants.
export default function RolesScreen({ route }) {
    const { serverId } = route.params;
    const { colors } = useTheme();
    const { t } = useLanguage();
    const styles = useMemo(() => createStyles(colors), [colors]);

    const [roles, setRoles] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");

    // Shared create/edit modal state. `editingRole` null => creating a new one.
    const [modalOpen, setModalOpen] = useState(false);
    const [editingRole, setEditingRole] = useState(null);
    const [name, setName] = useState("");
    const [color, setColor] = useState(COLOR_SWATCHES[0]);
    const [isDefault, setIsDefault] = useState(false);
    const [permissionIds, setPermissionIds] = useState([]);
    const [isSaving, setIsSaving] = useState(false);

    const load = useCallback(async () => {
        setIsLoading(true);
        setError("");
        try {
            const roleList = await rolesApi.list(serverId);
            // Highest priority (lowest Position) first, matching the role hierarchy.
            setRoles(roleList.slice().sort((a, b) => a.position - b.position));
        } catch (err) {
            setError(err.message || "Failed to load roles");
        } finally {
            setIsLoading(false);
        }
    }, [serverId]);

    // Reload the roles every time the screen is opened
    useFocusEffect(
        useCallback(() => {
            load();
        }, [load])
    );

    // Open the popup with empty fields to create a brand new role
    const openCreate = () => {
        setEditingRole(null);
        setName("");
        setColor(COLOR_SWATCHES[0]);
        setIsDefault(false);
        setPermissionIds([]);
        setModalOpen(true);
    };

    // Open the popup filled with an existing role's data to edit it
    const openEdit = async (role) => {
        setEditingRole(role);
        setName(role.name);
        setColor(role.color);
        setIsDefault(role.isDefault);
        setModalOpen(true);
        try {
            // Load the role's current permissions so the checkboxes start ticked correctly
            const ids = await rolesApi.permissions(role.id);
            setPermissionIds(ids);
        } catch {
            setPermissionIds([]);
        }
    };

    const closeModal = () => setModalOpen(false);

    // Tick/untick a permission checkbox
    const togglePermission = (id) => {
        setPermissionIds((prev) => {
            // "administrator" means all rights, so picking it clears everything else
            if (id === "administrator") {
                return prev.includes("administrator") ? [] : ["administrator"];
            }
            // Picking any other permission removes "administrator"
            const withoutAdmin = prev.filter((p) => p !== "administrator");
            return withoutAdmin.includes(id)
                ? withoutAdmin.filter((p) => p !== id)
                : [...withoutAdmin, id];
        });
    };

    // Save the role: update an existing one, or create a new one
    const saveRole = async () => {
        const trimmed = name.trim();
        if (trimmed.length < 1) return; // a name is required
        setIsSaving(true);
        try {
            if (editingRole) {
                // Editing: save the details, then save the permissions
                const updated = await rolesApi.update(editingRole.id, {
                    name: trimmed,
                    color,
                    position: editingRole.position,
                    isDefault,
                });
                await rolesApi.setPermissions(editingRole.id, permissionIds);
                setRoles((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
            } else {
                // Creating: put the new role at the end of the list
                const position = roles.length ? Math.max(...roles.map((r) => r.position)) + 1 : 0;
                const created = await rolesApi.create({ serverId, name: trimmed, color, position, isDefault });
                // Permissions must be set in a second request after the role exists
                if (permissionIds.length > 0) await rolesApi.setPermissions(created.id, permissionIds);
                setRoles((prev) => [...prev, created]);
            }
            setModalOpen(false);
        } catch (err) {
            Alert.alert("Could not save role", err.message);
        } finally {
            setIsSaving(false);
        }
    };

    const deleteRole = () => {
        Alert.alert(
            t("rolesDeleteTitle"),
            t("rolesDeleteBody", { name: editingRole.name }),
            [
                { text: t("commonCancel"), style: "cancel" },
                {
                    text: t("commonDelete"),
                    style: "destructive",
                    onPress: async () => {
                        try {
                            await rolesApi.remove(editingRole.id);
                            setRoles((prev) => prev.filter((r) => r.id !== editingRole.id));
                            setModalOpen(false);
                        } catch (err) {
                            Alert.alert("Could not delete role", err.message);
                        }
                    },
                },
            ]
        );
    };

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <View>
                    <Text style={styles.headerTitle}>{t("rolesTitle")}</Text>
                    <Text style={styles.headerSub}>{t("rolesSubtitle")}</Text>
                </View>
                <Pressable style={styles.addBtn} onPress={openCreate}>
                    <Text style={styles.addBtnText}>{t("rolesNewRole")}</Text>
                </Pressable>
            </View>

            {isLoading ? (
                <ActivityIndicator color={colors.accentStart} style={{ marginTop: 24 }} />
            ) : error ? (
                <Text style={styles.error}>{error}</Text>
            ) : (
                <FlatList
                    data={roles}
                    keyExtractor={(item) => String(item.id)}
                    contentContainerStyle={styles.list}
                    ListEmptyComponent={<Text style={styles.empty}>{t("rolesEmpty")}</Text>}
                    renderItem={({ item }) => (
                        <Pressable style={styles.roleRow} onPress={() => openEdit(item)}>
                            <View style={[styles.colorDot, { backgroundColor: item.color }]} />
                            <Text style={styles.roleName}>{item.name}</Text>
                            {item.isDefault ? <Text style={styles.defaultTag}>{t("rolesDefault")}</Text> : null}
                            <Text style={styles.chevron}>›</Text>
                        </Pressable>
                    )}
                />
            )}

            <Modal visible={modalOpen} transparent animationType="fade" onRequestClose={closeModal}>
                <Pressable style={styles.modalBackdrop} onPress={closeModal}>
                    <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
                        <ScrollView showsVerticalScrollIndicator={false}>
                            <Text style={styles.modalTitle}>{editingRole ? t("rolesEditRole") : t("rolesNewRoleTitle")}</Text>

                            <Text style={styles.label}>{t("rolesName")}</Text>
                            <TextInput
                                style={styles.input}
                                placeholder={t("rolesNamePlaceholder")}
                                placeholderTextColor={colors.textMuted}
                                value={name}
                                onChangeText={setName}
                            />

                            <Text style={styles.label}>{t("rolesColor")}</Text>
                            <View style={styles.swatchRow}>
                                {COLOR_SWATCHES.map((c) => (
                                    <Pressable
                                        key={c}
                                        style={[styles.swatch, { backgroundColor: c }, color === c && styles.swatchActive]}
                                        onPress={() => setColor(c)}
                                    />
                                ))}
                            </View>

                            <View style={styles.toggleRow}>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.toggleLabel}>{t("rolesDefaultRole")}</Text>
                                    <Text style={styles.toggleSub}>{t("rolesDefaultRoleSub")}</Text>
                                </View>
                                <Switch
                                    value={isDefault}
                                    onValueChange={setIsDefault}
                                    trackColor={{ false: colors.bgInput, true: colors.accentStart }}
                                    thumbColor="white"
                                />
                            </View>

                            <Text style={styles.label}>{t("rolesPermissions")}</Text>
                            {PERMISSION_CATALOG.map((perm) => {
                                const active = permissionIds.includes(perm.id);
                                // Once Administrator is on, every other permission is implied —
                                // gray those rows out so it's clear ticking them does nothing extra.
                                const impliedByAdmin = perm.id !== "administrator" && permissionIds.includes("administrator");
                                return (
                                    <Pressable
                                        key={perm.id}
                                        style={styles.permRow}
                                        onPress={() => togglePermission(perm.id)}
                                        disabled={impliedByAdmin}
                                    >
                                        <View style={[styles.checkbox, active && styles.checkboxActive]}>
                                            {active ? <Ionicons name="checkmark" size={13} color="#fff" /> : null}
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={[styles.permLabel, impliedByAdmin && styles.permLabelMuted]}>
                                                {perm.label}
                                            </Text>
                                            <Text style={styles.permDescription}>{perm.description}</Text>
                                        </View>
                                    </Pressable>
                                );
                            })}

                            <Pressable style={styles.submitBtn} onPress={saveRole} disabled={isSaving}>
                                {isSaving ? (
                                    <ActivityIndicator size="small" color="#fff" />
                                ) : (
                                    <Text style={styles.submitBtnText}>{editingRole ? t("commonSave") : t("commonCreate")}</Text>
                                )}
                            </Pressable>

                            {editingRole ? (
                                <Pressable style={styles.deleteBtn} onPress={deleteRole}>
                                    <Text style={styles.deleteBtnText}>{t("rolesDeleteRole")}</Text>
                                </Pressable>
                            ) : null}

                            <Pressable style={styles.modalCloseBtn} onPress={closeModal}>
                                <Text style={styles.modalCloseBtnText}>{t("commonCancel")}</Text>
                            </Pressable>
                        </ScrollView>
                    </Pressable>
                </Pressable>
            </Modal>
        </View>
    );
}

const createStyles = (colors) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 10,
    },
    headerTitle: { color: colors.text, fontSize: 18, fontWeight: "800" },
    headerSub: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
    addBtn: { backgroundColor: colors.accentStart, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
    addBtnText: { color: "#fff", fontSize: 13, fontWeight: "700" },
    list: { padding: 14, gap: 8 },
    roleRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        padding: 14,
        borderRadius: 14,
        backgroundColor: colors.bgSidebar,
        borderWidth: 1,
        borderColor: colors.border,
    },
    colorDot: { width: 12, height: 12, borderRadius: 6 },
    roleName: { flex: 1, color: colors.text, fontSize: 14, fontWeight: "700" },
    defaultTag: {
        color: colors.textMuted,
        fontSize: 10,
        fontWeight: "700",
        textTransform: "uppercase",
        backgroundColor: colors.bgInput,
        borderRadius: 6,
        paddingHorizontal: 6,
        paddingVertical: 2,
    },
    chevron: { color: colors.textMuted, fontSize: 20, fontWeight: "300" },
    empty: { color: colors.textMuted, fontSize: 13, padding: 12 },
    error: { color: colors.danger, padding: 12, fontSize: 13 },
    modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", padding: 24 },
    modalCard: {
        backgroundColor: colors.bgSidebar,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 18,
        maxHeight: "85%",
    },
    modalTitle: { color: colors.text, fontSize: 16, fontWeight: "800", marginBottom: 12 },
    label: { color: colors.textMuted, fontSize: 12, textTransform: "uppercase", letterSpacing: 0.4, marginTop: 14, marginBottom: 8 },
    input: {
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
        color: colors.text,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 11,
        fontSize: 14,
    },
    swatchRow: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    swatch: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, borderColor: "transparent" },
    swatchActive: { borderColor: colors.text },
    toggleRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 16 },
    toggleLabel: { color: colors.text, fontSize: 14, fontWeight: "600" },
    toggleSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
    permRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 8 },
    checkbox: {
        width: 22,
        height: 22,
        borderRadius: 6,
        borderWidth: 2,
        borderColor: colors.textMuted,
        alignItems: "center",
        justifyContent: "center",
        marginTop: 1,
    },
    checkboxActive: { backgroundColor: colors.accentStart, borderColor: colors.accentStart },
    checkboxMark: { color: "#fff", fontSize: 13, fontWeight: "800" },
    permLabel: { color: colors.text, fontSize: 13, fontWeight: "600" },
    permLabelMuted: { color: colors.textMuted },
    permDescription: { color: colors.textMuted, fontSize: 11, marginTop: 1, lineHeight: 15 },
    submitBtn: {
        backgroundColor: colors.accentStart,
        borderRadius: 12,
        paddingVertical: 13,
        alignItems: "center",
        marginTop: 18,
    },
    submitBtnText: { color: "#fff", fontWeight: "700", fontSize: 14 },
    deleteBtn: { borderWidth: 1, borderColor: colors.danger, borderRadius: 12, paddingVertical: 11, alignItems: "center", marginTop: 10 },
    deleteBtnText: { color: colors.danger, fontWeight: "700", fontSize: 13 },
    modalCloseBtn: { alignItems: "center", paddingVertical: 10, marginTop: 4 },
    modalCloseBtnText: { color: colors.textMuted, fontSize: 13, fontWeight: "600" },
});
