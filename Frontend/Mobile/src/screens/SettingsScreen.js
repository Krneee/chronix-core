import { useMemo, useState } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Avatar from "../components/Avatar";
import { useAuth } from "../auth/AuthContext";
import { useLanguage } from "../i18n/LanguageContext";
import { usePresence } from "../realtime/PresenceContext";
import { useTheme } from "../theme/ThemeContext";
import { fonts, statusColor } from "../theme/theme";
import { usersApi } from "../api/users";
import { captureImageAsDataUrl, downloadDataUrlImage } from "../utils/pickImage";

// Language names are shown in their own language (standard convention), not
// translated — "Deutsch" stays "Deutsch" even when the app is in English.
const LANGUAGES = [
    { code: "en", label: "English" },
    { code: "de", label: "Deutsch" },
];

// Matches the UserStatus enum in the backend (Model/users.cs).
// Offline is included here as a manual "appear offline" choice — picking it
// sends UpdatePresence(0) over the still-open connection, it does not disconnect.
const STATUS_OPTIONS = [
    { value: 1, labelKey: "statusOnline" },
    { value: 2, labelKey: "statusAway" },
    { value: 3, labelKey: "statusBusy" },
    { value: 0, labelKey: "statusOffline" },
];

export default function SettingsScreen() {
    const { user, logout, updateUser } = useAuth();
    const { colors, palettes, paletteKey, setPaletteKey } = useTheme();
    // notificationSettings/updateNotificationSetting are backed by AsyncStorage
    // in PresenceContext (key: chronix_notification_settings_<userId>). That
    // context is also the one reading these values when a message comes in
    // over SignalR — this screen only displays/edits them. language/setLanguage
    // work the same way, backed by LanguageContext.
    const { presence, updateStatus, notificationSettings, updateNotificationSetting } = usePresence();
    const { t, language, setLanguage } = useLanguage();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const currentStatus = presence[user?.id] ?? user?.status ?? 1;
    const SECTIONS = [
        { key: "account", label: t("settingsSectionAccount") },
        { key: "profile", label: t("settingsSectionProfile") },
        { key: "appearance", label: t("settingsSectionAppearance") },
        { key: "notifications", label: t("settingsSectionNotifications") },
        { key: "language", label: t("settingsSectionLanguage") },
    ];
    const [panel, setPanel] = useState("account");
    const [density, setDensity] = useState("standard");

    const [displayName, setDisplayName] = useState(user?.displayName || "");
    const [isSavingName, setIsSavingName] = useState(false);
    const [nameStatus, setNameStatus] = useState("");
    const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);

    const [pronouns, setPronouns] = useState(user?.pronouns || "");
    const [aboutMe, setAboutMe] = useState(user?.aboutMe || "");
    const [isSavingPronouns, setIsSavingPronouns] = useState(false);
    const [pronounsStatus, setPronounsStatus] = useState("");
    const [isSavingAboutMe, setIsSavingAboutMe] = useState(false);
    const [aboutMeStatus, setAboutMeStatus] = useState("");

    // --- Account modals ---
    const [activeModal, setActiveModal] = useState(null); // "username" | "email" | "password"
    const [modalValue, setModalValue] = useState("");
    const [modalValue2, setModalValue2] = useState(""); // current password field
    const [modalLoading, setModalLoading] = useState(false);
    const [modalError, setModalError] = useState("");

    const openModal = (which) => {
        setActiveModal(which);
        setModalValue("");
        setModalValue2("");
        setModalError("");
    };
    const closeModal = () => setActiveModal(null);

    const saveUsername = async () => {
        const trimmed = modalValue.trim();
        if (!trimmed || trimmed === user?.username) { closeModal(); return; }
        setModalLoading(true);
        setModalError("");
        try {
            await updateUser({ username: trimmed });
            closeModal();
        } catch (err) {
            setModalError(err.message || "Could not update username.");
        } finally {
            setModalLoading(false);
        }
    };

    const saveEmail = async () => {
        const trimmed = modalValue.trim();
        if (!trimmed || trimmed === user?.email) { closeModal(); return; }
        setModalLoading(true);
        setModalError("");
        try {
            await usersApi.changeEmail(user.id, trimmed);
            // PATCH with no changes just to get the updated UserDto (now includes email) into local state
            await updateUser({});
            closeModal();
        } catch (err) {
            setModalError(err.message || "Could not update email.");
        } finally {
            setModalLoading(false);
        }
    };

    const savePassword = async () => {
        if (!modalValue2 || !modalValue) {
            setModalError(t("settingsFillBothFields"));
            return;
        }
        setModalLoading(true);
        setModalError("");
        try {
            await usersApi.changePassword(user.id, modalValue2, modalValue);
            closeModal();
            Alert.alert(t("settingsPasswordChanged"), t("settingsPasswordChangedBody"));
        } catch (err) {
            setModalError(err.message || "Could not change password.");
        } finally {
            setModalLoading(false);
        }
    };

    // Deleting the account is irreversible, so instead of just an OK/Cancel
    // alert we make the user type the literal word "DELETE" into the modal
    // input (modalValue) as a confirmation — this matches the backend, which
    // has no separate "confirm" endpoint and just deletes on DELETE /users/{id}.
    const deleteAccount = async () => {
        if (modalValue.trim().toUpperCase() !== "DELETE") {
            setModalError(t("settingsModalTypeDeleteToConfirm") + ".");
            return;
        }
        setModalLoading(true);
        setModalError("");
        try {
            await usersApi.remove(user.id);
            // The account (and its token) no longer exists server-side, so just
            // clear local session/state the same way a normal logout would.
            closeModal();
            await logout();
        } catch (err) {
            setModalError(err.message || "Could not delete account.");
        } finally {
            setModalLoading(false);
        }
    };

    const name = user?.displayName || user?.username || "";

    const applyAvatar = async (source) => {
        const { dataUrl, error: pickError } = await captureImageAsDataUrl(source);
        if (pickError) {
            Alert.alert("Could not update profile picture", pickError);
            return;
        }
        if (!dataUrl) return;

        setIsUploadingAvatar(true);
        try {
            await updateUser({ avatarUrl: dataUrl });
        } catch (err) {
            Alert.alert("Could not update profile picture", err.message);
        } finally {
            setIsUploadingAvatar(false);
        }
    };

    const pickAvatar = () => {
        Alert.alert(t("settingsProfilePictureTitle"), undefined, [
            { text: t("commonTakePhoto"), onPress: () => applyAvatar("camera") },
            { text: t("commonChooseFromLibrary"), onPress: () => applyAvatar("library") },
            ...(user?.avatarUrl
                ? [{ text: t("settingsSaveCurrentPicture"), onPress: () => saveAvatarToDevice() }]
                : []),
            { text: t("commonCancel"), style: "cancel" },
        ]);
    };

    const saveAvatarToDevice = async () => {
        const { error: saveError } = await downloadDataUrlImage(user.avatarUrl);
        if (saveError) {
            Alert.alert("Could not save image", saveError);
        } else {
            Alert.alert(t("settingsSavedTitle"), t("settingsProfilePictureSaved"));
        }
    };

    const saveDisplayName = async () => {
        const trimmed = displayName.trim();
        if (!trimmed || trimmed === user?.displayName) return;
        setIsSavingName(true);
        setNameStatus("");
        try {
            await updateUser({ displayName: trimmed });
            setNameStatus(t("commonSaved"));
        } catch (err) {
            setNameStatus(`${t("commonErrorPrefix")}${err.message}`);
        } finally {
            setIsSavingName(false);
        }
    };

    const savePronouns = async () => {
        const trimmed = pronouns.trim();
        if (trimmed === (user?.pronouns || "")) return;
        setIsSavingPronouns(true);
        setPronounsStatus("");
        try {
            await updateUser({ pronouns: trimmed });
            setPronounsStatus(t("commonSaved"));
        } catch (err) {
            setPronounsStatus(`${t("commonErrorPrefix")}${err.message}`);
        } finally {
            setIsSavingPronouns(false);
        }
    };

    const saveAboutMe = async () => {
        const trimmed = aboutMe.trim();
        if (trimmed === (user?.aboutMe || "")) return;
        setIsSavingAboutMe(true);
        setAboutMeStatus("");
        try {
            await updateUser({ aboutMe: trimmed });
            setAboutMeStatus(t("commonSaved"));
        } catch (err) {
            setAboutMeStatus(`${t("commonErrorPrefix")}${err.message}`);
        } finally {
            setIsSavingAboutMe(false);
        }
    };

    return (
        <View style={styles.container}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.nav} contentContainerStyle={styles.navContent}>
                {SECTIONS.map((s) => (
                    <Pressable key={s.key} style={[styles.navItem, panel === s.key && styles.navItemActive]} onPress={() => setPanel(s.key)}>
                        <Text style={[styles.navItemText, panel === s.key && styles.navItemTextActive]}>{s.label}</Text>
                    </Pressable>
                ))}
            </ScrollView>

            <ScrollView style={styles.content} contentContainerStyle={styles.contentInner}>
                {panel === "account" && (
                    <View>
                        <Text style={styles.h1}>{t("settingsSectionAccount")}</Text>

                        <View style={styles.accountCard}>
                            <Pressable onPress={pickAvatar} disabled={isUploadingAvatar} style={styles.avatarPressable}>
                                <Avatar name={name} uri={user?.avatarUrl} colorIndex={1} size={56} fontSize={20} status={currentStatus} />
                                <View style={styles.avatarEditBadge}>
                                    {isUploadingAvatar ? (
                                        <ActivityIndicator size="small" color="#fff" />
                                    ) : (
                                        <Ionicons name="pencil" size={11} color="#fff" />
                                    )}
                                </View>
                            </Pressable>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.accountName}>{name}</Text>
                                <Text style={styles.accountTag}>{user?.username ? `@${user.username}` : ""}</Text>
                            </View>
                        </View>

                        <Text style={styles.label}>{t("settingsStatus")}</Text>
                        <View style={styles.statusRow}>
                            {STATUS_OPTIONS.map((opt) => {
                                const active = currentStatus === opt.value;
                                return (
                                    <Pressable
                                        key={opt.value}
                                        style={[styles.statusPill, active && styles.statusPillActive]}
                                        onPress={() => updateStatus(opt.value)}
                                    >
                                        <View style={[styles.statusDot, { backgroundColor: statusColor(opt.value, colors) }]} />
                                        <Text style={[styles.statusPillText, active && styles.statusPillTextActive]}>{t(opt.labelKey)}</Text>
                                    </Pressable>
                                );
                            })}
                        </View>

                        <Field styles={styles} label={t("settingsUsername")} value={user?.username || ""} actionLabel={t("commonEdit")} onPress={() => openModal("username")} />
                        <Field styles={styles} label={t("settingsEmail")} value={user?.email ? maskEmail(user.email) : "—"} actionLabel={t("commonEdit")} onPress={() => openModal("email")} />
                        <Field styles={styles} label={t("settingsPassword")} value="••••••••" actionLabel={t("commonChange")} onPress={() => openModal("password")} />

                        <Text style={styles.dangerTitle}>{t("settingsDangerZone")}</Text>
                        <DangerField
                            styles={styles}
                            label={t("settingsDeleteAccount")}
                            sub={t("settingsDeleteAccountSub")}
                            actionLabel={t("commonDelete")}
                            danger
                            onPress={() => openModal("delete")}
                        />
                    </View>
                )}

                {panel === "profile" && (
                    <View>
                        <Text style={styles.h1}>{t("settingsSectionProfile")}</Text>
                        <Text style={styles.label}>{t("settingsDisplayName")}</Text>
                        <View style={styles.addRow}>
                            <TextInput
                                style={[styles.input, { flex: 1 }]}
                                value={displayName}
                                onChangeText={setDisplayName}
                                placeholderTextColor={colors.textMuted}
                            />
                            <Pressable style={styles.submitBtn} onPress={saveDisplayName} disabled={isSavingName}>
                                {isSavingName ? (
                                    <ActivityIndicator size="small" color="#fff" />
                                ) : (
                                    <Text style={styles.submitBtnText}>{t("commonSave")}</Text>
                                )}
                            </Pressable>
                        </View>
                        {nameStatus ? <Text style={styles.addStatus}>{nameStatus}</Text> : null}

                        <Text style={styles.label}>{t("settingsPronouns")}</Text>
                        <View style={styles.addRow}>
                            <TextInput
                                style={[styles.input, { flex: 1 }]}
                                value={pronouns}
                                onChangeText={setPronouns}
                                placeholder={t("settingsPronounsPlaceholder")}
                                placeholderTextColor={colors.textMuted}
                            />
                            <Pressable style={styles.submitBtn} onPress={savePronouns} disabled={isSavingPronouns}>
                                {isSavingPronouns ? (
                                    <ActivityIndicator size="small" color="#fff" />
                                ) : (
                                    <Text style={styles.submitBtnText}>{t("commonSave")}</Text>
                                )}
                            </Pressable>
                        </View>
                        {pronounsStatus ? <Text style={styles.addStatus}>{pronounsStatus}</Text> : null}

                        <Text style={styles.label}>{t("settingsAboutMe")}</Text>
                        <TextInput
                            style={[styles.input, styles.textarea]}
                            value={aboutMe}
                            onChangeText={setAboutMe}
                            placeholder={t("settingsAboutMePlaceholder")}
                            placeholderTextColor={colors.textMuted}
                            multiline
                        />
                        <Pressable style={[styles.submitBtn, styles.aboutMeSaveBtn]} onPress={saveAboutMe} disabled={isSavingAboutMe}>
                            {isSavingAboutMe ? (
                                <ActivityIndicator size="small" color="#fff" />
                            ) : (
                                <Text style={styles.submitBtnText}>{t("commonSave")}</Text>
                            )}
                        </Pressable>
                        {aboutMeStatus ? <Text style={styles.addStatus}>{aboutMeStatus}</Text> : null}
                    </View>
                )}


                {panel === "appearance" && (
                    <View>
                        <Text style={styles.h1}>{t("settingsSectionAppearance")}</Text>
                        <Text style={styles.label}>{t("settingsTheme")}</Text>
                        <View style={styles.themeRow}>
                            {Object.entries(palettes).map(([key, palette]) => (
                                <ThemeCard
                                    key={key}
                                    styles={styles}
                                    label={palette.label}
                                    active={paletteKey === key}
                                    onPress={() => setPaletteKey(key)}
                                    swatch={palette.bgTopbar}
                                    accentStart={palette.accentStart}
                                    accentEnd={palette.accentEnd}
                                    border={palette.border}
                                />
                            ))}
                        </View>
                    </View>
                )}

                {panel === "notifications" && (
                    <View>
                        <Text style={styles.h1}>{t("settingsSectionNotifications")}</Text>
                        <ToggleRow
                            styles={styles}
                            colors={colors}
                            label={t("settingsPushNotifications")}
                            sub={t("settingsPushNotificationsSub")}
                            value={notificationSettings.pushEnabled}
                            onValueChange={(v) => updateNotificationSetting({ pushEnabled: v })}
                        />

                        <Text style={[styles.label, { marginTop: 12 }]}>{t("settingsNotifyMeAbout")}</Text>
                        <ToggleRow
                            styles={styles}
                            colors={colors}
                            label={t("settingsDirectMessages")}
                            sub={t("settingsDirectMessagesSub")}
                            value={notificationSettings.dmEnabled}
                            onValueChange={(v) => updateNotificationSetting({ dmEnabled: v })}
                            disabled={!notificationSettings.pushEnabled}
                        />
                        <ToggleRow
                            styles={styles}
                            colors={colors}
                            label={t("settingsMentions")}
                            sub={t("settingsMentionsSub")}
                            value={notificationSettings.mentionEnabled}
                            onValueChange={(v) => updateNotificationSetting({ mentionEnabled: v })}
                            disabled={!notificationSettings.pushEnabled}
                        />

                        <Text style={[styles.label, { marginTop: 12 }]}>{t("settingsPopupBehavior")}</Text>
                        <ToggleRow
                            styles={styles}
                            colors={colors}
                            label={t("settingsNotificationSounds")}
                            sub={t("settingsNotificationSoundsSub")}
                            value={notificationSettings.soundEnabled}
                            onValueChange={(v) => updateNotificationSetting({ soundEnabled: v })}
                            disabled={!notificationSettings.pushEnabled}
                        />
                        <ToggleRow
                            styles={styles}
                            colors={colors}
                            label={t("settingsShowPreviews")}
                            sub={t("settingsShowPreviewsSub")}
                            value={notificationSettings.showPreview}
                            onValueChange={(v) => updateNotificationSetting({ showPreview: v })}
                            disabled={!notificationSettings.pushEnabled}
                        />
                    </View>
                )}

                {panel === "language" && (
                    <View>
                        <Text style={styles.h1}>{t("settingsSectionLanguage")}</Text>
                        <Text style={styles.label}>{t("settingsAppLanguage")}</Text>
                        {LANGUAGES.map((lang) => (
                            <RadioRow
                                key={lang.code}
                                styles={styles}
                                label={lang.label}
                                active={language === lang.code}
                                onPress={() => setLanguage(lang.code)}
                            />
                        ))}
                        <Text style={styles.addStatus}>{t("settingsLanguageHint")}</Text>
                    </View>
                )}

                <Pressable style={styles.logoutBtn} onPress={logout}>
                    <Text style={styles.logoutBtnText}>{t("settingsLogOut")}</Text>
                </Pressable>
            </ScrollView>

            {/* Username modal */}
            <Modal visible={activeModal === "username"} transparent animationType="fade" onRequestClose={closeModal}>
                <View style={styles.modalOverlay}>
                    <View style={styles.modalCard}>
                        <Text style={styles.modalTitle}>{t("settingsModalChangeUsername")}</Text>
                        <TextInput
                            style={styles.modalInput}
                            placeholder={user?.username || t("settingsModalNewUsername")}
                            placeholderTextColor={colors.textMuted}
                            value={modalValue}
                            onChangeText={setModalValue}
                            autoCapitalize="none"
                            autoFocus
                        />
                        {modalError ? <Text style={styles.modalError}>{modalError}</Text> : null}
                        <View style={styles.modalActions}>
                            <Pressable style={styles.modalCancelBtn} onPress={closeModal}>
                                <Text style={styles.modalCancelText}>{t("commonCancel")}</Text>
                            </Pressable>
                            <Pressable style={styles.modalSaveBtn} onPress={saveUsername} disabled={modalLoading}>
                                {modalLoading ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSaveText}>{t("commonSave")}</Text>}
                            </Pressable>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* Email modal */}
            <Modal visible={activeModal === "email"} transparent animationType="fade" onRequestClose={closeModal}>
                <View style={styles.modalOverlay}>
                    <View style={styles.modalCard}>
                        <Text style={styles.modalTitle}>{t("settingsModalChangeEmail")}</Text>
                        <TextInput
                            style={styles.modalInput}
                            placeholder={t("settingsModalNewEmail")}
                            placeholderTextColor={colors.textMuted}
                            value={modalValue}
                            onChangeText={setModalValue}
                            keyboardType="email-address"
                            autoCapitalize="none"
                            autoFocus
                        />
                        {modalError ? <Text style={styles.modalError}>{modalError}</Text> : null}
                        <View style={styles.modalActions}>
                            <Pressable style={styles.modalCancelBtn} onPress={closeModal}>
                                <Text style={styles.modalCancelText}>{t("commonCancel")}</Text>
                            </Pressable>
                            <Pressable style={styles.modalSaveBtn} onPress={saveEmail} disabled={modalLoading}>
                                {modalLoading ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSaveText}>{t("commonSave")}</Text>}
                            </Pressable>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* Password modal */}
            <Modal visible={activeModal === "password"} transparent animationType="fade" onRequestClose={closeModal}>
                <View style={styles.modalOverlay}>
                    <View style={styles.modalCard}>
                        <Text style={styles.modalTitle}>{t("settingsModalChangePassword")}</Text>
                        <TextInput
                            style={[styles.modalInput, { marginBottom: 10 }]}
                            placeholder={t("settingsModalCurrentPassword")}
                            placeholderTextColor={colors.textMuted}
                            value={modalValue2}
                            onChangeText={setModalValue2}
                            secureTextEntry
                            autoFocus
                        />
                        <TextInput
                            style={styles.modalInput}
                            placeholder={t("settingsModalNewPassword")}
                            placeholderTextColor={colors.textMuted}
                            value={modalValue}
                            onChangeText={setModalValue}
                            secureTextEntry
                        />
                        {modalError ? <Text style={styles.modalError}>{modalError}</Text> : null}
                        <View style={styles.modalActions}>
                            <Pressable style={styles.modalCancelBtn} onPress={closeModal}>
                                <Text style={styles.modalCancelText}>{t("commonCancel")}</Text>
                            </Pressable>
                            <Pressable style={styles.modalSaveBtn} onPress={savePassword} disabled={modalLoading}>
                                {modalLoading ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSaveText}>{t("commonSave")}</Text>}
                            </Pressable>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* Delete account modal — requires typing DELETE to confirm since this is irreversible */}
            <Modal visible={activeModal === "delete"} transparent animationType="fade" onRequestClose={closeModal}>
                <View style={styles.modalOverlay}>
                    <View style={styles.modalCard}>
                        <Text style={styles.modalTitle}>{t("settingsModalDeleteAccount")}</Text>
                        <Text style={styles.modalWarning}>
                            {t("settingsModalDeleteWarning")}
                        </Text>
                        <TextInput
                            style={styles.modalInput}
                            placeholder={t("settingsModalTypeDeleteToConfirm")}
                            placeholderTextColor={colors.textMuted}
                            value={modalValue}
                            onChangeText={setModalValue}
                            autoCapitalize="characters"
                            autoFocus
                        />
                        {modalError ? <Text style={styles.modalError}>{modalError}</Text> : null}
                        <View style={styles.modalActions}>
                            <Pressable style={styles.modalCancelBtn} onPress={closeModal}>
                                <Text style={styles.modalCancelText}>{t("commonCancel")}</Text>
                            </Pressable>
                            <Pressable style={styles.dangerBtn} onPress={deleteAccount} disabled={modalLoading}>
                                {modalLoading ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSaveText}>{t("settingsModalDeleteForever")}</Text>}
                            </Pressable>
                        </View>
                    </View>
                </View>
            </Modal>
        </View>
    );
}

function maskEmail(email) {
    const [user, domain] = email.split("@");
    if (!domain) return email;
    return `${user.slice(0, 1)}${"•".repeat(Math.max(user.length - 1, 4))}@${domain}`;
}

function Field({ styles, label, value, actionLabel = "Edit", onPress }) {
    return (
        <View style={styles.fieldRow}>
            <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>{label}</Text>
                <Text style={styles.fieldValue}>{value}</Text>
            </View>
            <Pressable style={styles.secondaryBtn} onPress={onPress}>
                <Text style={styles.secondaryBtnText}>{actionLabel}</Text>
            </Pressable>
        </View>
    );
}

function DangerField({ styles, label, sub, actionLabel, danger, onPress }) {
    return (
        <View style={styles.fieldRow}>
            <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>{label}</Text>
                <Text style={styles.toggleSub}>{sub}</Text>
            </View>
            <Pressable style={danger ? styles.dangerBtn : styles.dangerOutlineBtn} onPress={onPress}>
                <Text style={danger ? styles.dangerBtnText : styles.dangerOutlineBtnText}>{actionLabel}</Text>
            </Pressable>
        </View>
    );
}

function ToggleRow({ styles, colors, label, sub, value, onValueChange, disabled }) {
    return (
        <View style={[styles.toggleRow, disabled && styles.toggleRowDisabled]}>
            <View style={{ flex: 1 }}>
                <Text style={styles.toggleLabel}>{label}</Text>
                {sub ? <Text style={styles.toggleSub}>{sub}</Text> : null}
            </View>
            <Switch
                value={value}
                onValueChange={onValueChange}
                disabled={disabled}
                trackColor={{ false: colors.bgInput, true: colors.accentStart }}
                thumbColor="white"
            />
        </View>
    );
}

function ThemeCard({ styles, label, active, onPress, swatch, accentStart, accentEnd, border }) {
    return (
        <Pressable style={[styles.themeCard, active && styles.themeCardActive]} onPress={onPress}>
            <View style={[styles.themePreview, { backgroundColor: swatch, borderColor: border }]}>
                <View style={[styles.themePreviewAccent, { backgroundColor: accentStart }]} />
                <View style={[styles.themePreviewAccent, styles.themePreviewAccent2, { backgroundColor: accentEnd }]} />
            </View>
            <Text style={[styles.themeCardLabel, active && styles.themeCardLabelActive]}>{label}</Text>
        </Pressable>
    );
}

function RadioRow({ styles, label, active, onPress }) {
    return (
        <Pressable style={styles.radioRow} onPress={onPress}>
            <View style={[styles.radioOuter, active && styles.radioOuterActive]}>
                {active ? <View style={styles.radioInner} /> : null}
            </View>
            <Text style={styles.radioLabel}>{label}</Text>
        </Pressable>
    );
}

const createStyles = (colors) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    nav: { flexGrow: 0, flexShrink: 0, height: 56, borderBottomColor: colors.border, borderBottomWidth: 1 },
    navContent: { paddingHorizontal: 12, alignItems: "center", gap: 6 },
    navItem: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 20, justifyContent: "center" },
    navItemActive: { backgroundColor: colors.accentStart },
    navItemText: { color: colors.textSecondary, fontSize: 13, fontWeight: "600" },
    navItemTextActive: { color: "#ffffff" },
    content: { flex: 1 },
    contentInner: { padding: 20, paddingBottom: 32 },
    h1: { color: colors.text, fontSize: 17, fontFamily: fonts.brand, letterSpacing: 1, textTransform: "uppercase", marginBottom: 16 },
    accountCard: {
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        backgroundColor: colors.bgSidebar,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 18,
        padding: 16,
        marginBottom: 20,
    },
    accountName: { color: colors.text, fontSize: 17, fontFamily: fonts.title, letterSpacing: 0.3 },
    accountTag: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
    statusRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 4 },
    statusPill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingVertical: 7,
        paddingHorizontal: 12,
        borderRadius: 18,
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
    },
    statusPillActive: { borderColor: colors.accentStart, backgroundColor: colors.accentStart + "1a" },
    statusDot: { width: 8, height: 8, borderRadius: 4 },
    statusPillText: { color: colors.textSecondary, fontSize: 12, fontWeight: "600" },
    statusPillTextActive: { color: colors.text },
    avatarPressable: { position: "relative" },
    avatarEditBadge: {
        position: "absolute",
        right: -2,
        bottom: -2,
        width: 22,
        height: 22,
        borderRadius: 11,
        backgroundColor: colors.accentStart,
        borderWidth: 2,
        borderColor: colors.bgSidebar,
        alignItems: "center",
        justifyContent: "center",
    },
    avatarEditBadgeText: { color: "#fff", fontSize: 11 },
    addRow: { flexDirection: "row", gap: 10 },
    submitBtn: {
        backgroundColor: colors.accentStart,
        borderRadius: 12,
        paddingHorizontal: 18,
        alignItems: "center",
        justifyContent: "center",
    },
    submitBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
    aboutMeSaveBtn: { marginTop: 10, alignSelf: "flex-start", paddingVertical: 10 },
    addStatus: { color: colors.textSecondary, fontSize: 12, marginTop: 10 },
    fieldRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 12,
        borderBottomColor: colors.border,
        borderBottomWidth: 1,
    },
    fieldLabel: { color: colors.textMuted, fontSize: 11, textTransform: "uppercase", letterSpacing: 0.4 },
    fieldValue: { color: colors.text, fontSize: 14, marginTop: 4 },
    secondaryBtn: { backgroundColor: colors.bgInput, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 7 },
    secondaryBtnText: { color: colors.text, fontSize: 12, fontWeight: "700" },
    dangerTitle: { color: colors.danger, fontSize: 12, fontFamily: fonts.brand, letterSpacing: 1, textTransform: "uppercase", marginTop: 18, marginBottom: 4 },
    dangerBtn: { backgroundColor: colors.danger, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 7 },
    dangerBtnText: { color: "white", fontSize: 12, fontWeight: "700" },
    dangerOutlineBtn: { borderWidth: 1, borderColor: colors.danger, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 7 },
    dangerOutlineBtnText: { color: colors.danger, fontSize: 12, fontWeight: "700" },
    label: { color: colors.textMuted, fontSize: 12, textTransform: "uppercase", letterSpacing: 0.4, marginTop: 18, marginBottom: 10 },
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
    textarea: { minHeight: 80, textAlignVertical: "top" },
    toggleRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 14,
        borderBottomColor: colors.border,
        borderBottomWidth: 1,
    },
    toggleRowDisabled: { opacity: 0.45 },
    toggleLabel: { color: colors.text, fontSize: 14, fontWeight: "600" },
    toggleSub: { color: colors.textMuted, fontSize: 12, marginTop: 2, lineHeight: 16 },
    primaryBtn: { backgroundColor: colors.accentStart, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
    primaryBtnText: { color: "white", fontSize: 13, fontWeight: "700" },
    themeRow: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
    themeCard: { alignItems: "center", gap: 8, padding: 6, borderRadius: 14, borderWidth: 2, borderColor: "transparent" },
    themeCardActive: { borderColor: colors.accentStart },
    themePreview: {
        width: 74,
        height: 50,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
        flexDirection: "row",
        gap: 6,
    },
    themePreviewAccent: { width: 22, height: 22, borderRadius: 11 },
    themePreviewAccent2: { width: 14, height: 14, borderRadius: 7, marginLeft: -10, opacity: 0.9 },
    themeCardLabel: { color: colors.textSecondary, fontSize: 11, fontWeight: "600" },
    themeCardLabelActive: { color: colors.text },
    radioRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 },
    radioOuter: {
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: colors.textMuted,
        alignItems: "center",
        justifyContent: "center",
    },
    radioOuterActive: { borderColor: colors.accentStart },
    radioInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accentStart },
    radioLabel: { color: colors.textSecondary, fontSize: 14 },
    logoutBtn: {
        marginTop: 28,
        backgroundColor: colors.danger,
        borderRadius: 12,
        paddingVertical: 14,
        alignItems: "center",
    },
    logoutBtnText: { color: "white", fontWeight: "800", fontSize: 14 },
    modalOverlay: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.6)",
        justifyContent: "center",
        alignItems: "center",
        padding: 24,
    },
    modalCard: {
        backgroundColor: colors.bgSidebar,
        borderRadius: 20,
        padding: 24,
        width: "100%",
        borderWidth: 1,
        borderColor: colors.border,
    },
    modalTitle: { color: colors.text, fontSize: 18, fontFamily: fonts.title, letterSpacing: 0.3, marginBottom: 16 },
    modalWarning: { color: colors.textMuted, fontSize: 13, lineHeight: 18, marginBottom: 16 },
    modalInput: {
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
        color: colors.text,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 11,
        fontSize: 14,
    },
    modalError: { color: colors.danger, fontSize: 12, marginTop: 8 },
    modalActions: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 18 },
    modalCancelBtn: { backgroundColor: colors.bgInput, borderRadius: 10, paddingHorizontal: 18, paddingVertical: 10 },
    modalCancelText: { color: colors.text, fontSize: 13, fontWeight: "600" },
    modalSaveBtn: { backgroundColor: colors.accentStart, borderRadius: 10, paddingHorizontal: 18, paddingVertical: 10 },
    modalSaveText: { color: "#fff", fontSize: 13, fontWeight: "700" },
});
