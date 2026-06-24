import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import Avatar from "../components/Avatar";
import { useAuth } from "../auth/AuthContext";
import { colors } from "../theme/theme";

const SECTIONS = [
    { key: "account", label: "My Account" },
    { key: "profile", label: "Profile" },
    { key: "privacy", label: "Privacy & Safety" },
    { key: "appearance", label: "Appearance" },
    { key: "notifications", label: "Notifications" },
    { key: "language", label: "Language" },
];

export default function SettingsScreen() {
    const { user, logout } = useAuth();
    const [panel, setPanel] = useState("account");
    const [theme, setTheme] = useState("dark");
    const [density, setDensity] = useState("standard");
    const [friendRequests, setFriendRequests] = useState(true);
    const [dmsFromMembers, setDmsFromMembers] = useState(true);
    const [desktopNotifs, setDesktopNotifs] = useState(true);
    const [notifSounds, setNotifSounds] = useState(true);
    const [mentionsOnly, setMentionsOnly] = useState(false);

    const name = user?.displayName || user?.username || "";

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
                        <Text style={styles.h1}>My Account</Text>

                        <View style={styles.accountCard}>
                            <Avatar name={name} colorIndex={1} size={56} fontSize={20} />
                            <View style={{ flex: 1 }}>
                                <Text style={styles.accountName}>{name}</Text>
                                <Text style={styles.accountTag}>{user?.username ? `@${user.username}` : ""}</Text>
                            </View>
                        </View>

                        <Field label="Username" value={user?.username || ""} />
                        <Field label="Email" value={user?.email ? maskEmail(user.email) : "—"} />
                        <Field label="Password" value="••••••••" actionLabel="Change" />

                        <Text style={styles.dangerTitle}>Danger Zone</Text>
                        <DangerField label="Disable Account" sub="Your account will be temporarily hidden." actionLabel="Disable" />
                        <DangerField label="Delete Account" sub="This action cannot be undone." actionLabel="Delete" danger />
                    </View>
                )}

                {panel === "profile" && (
                    <View>
                        <Text style={styles.h1}>Profile</Text>
                        <Text style={styles.label}>Display Name</Text>
                        <TextInput style={styles.input} defaultValue={name} placeholderTextColor={colors.textMuted} />
                        <Text style={styles.label}>Pronouns</Text>
                        <TextInput style={styles.input} placeholder="e.g. he/him" placeholderTextColor={colors.textMuted} />
                        <Text style={styles.label}>About Me</Text>
                        <TextInput
                            style={[styles.input, styles.textarea]}
                            placeholder="Tell us about yourself..."
                            placeholderTextColor={colors.textMuted}
                            multiline
                        />
                    </View>
                )}

                {panel === "privacy" && (
                    <View>
                        <Text style={styles.h1}>Privacy & Safety</Text>
                        <ToggleRow
                            label="Allow friend requests from anyone"
                            sub="Even from users who aren't on any of your servers."
                            value={friendRequests}
                            onValueChange={setFriendRequests}
                        />
                        <ToggleRow
                            label="Direct messages from server members"
                            sub="Allows DMs from members of shared servers."
                            value={dmsFromMembers}
                            onValueChange={setDmsFromMembers}
                        />
                        <View style={styles.toggleRow}>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.toggleLabel}>Two-Factor Authentication</Text>
                                <Text style={styles.toggleSub}>Extra protection for your account.</Text>
                            </View>
                            <Pressable style={styles.primaryBtn}>
                                <Text style={styles.primaryBtnText}>Enable</Text>
                            </Pressable>
                        </View>
                    </View>
                )}

                {panel === "appearance" && (
                    <View>
                        <Text style={styles.h1}>Appearance</Text>
                        <Text style={styles.label}>Theme</Text>
                        <View style={styles.themeRow}>
                            <ThemeCard label="Dark" active={theme === "dark"} onPress={() => setTheme("dark")} swatch="#15151d" />
                            <ThemeCard label="Light" active={theme === "light"} onPress={() => setTheme("light")} swatch="#f2f3f5" />
                        </View>

                        <Text style={styles.label}>Message Display</Text>
                        <RadioRow label="Standard" active={density === "standard"} onPress={() => setDensity("standard")} />
                        <RadioRow label="Compact" active={density === "compact"} onPress={() => setDensity("compact")} />
                    </View>
                )}

                {panel === "notifications" && (
                    <View>
                        <Text style={styles.h1}>Notifications</Text>
                        <ToggleRow label="Push Notifications" value={desktopNotifs} onValueChange={setDesktopNotifs} />
                        <ToggleRow label="Notification Sounds" value={notifSounds} onValueChange={setNotifSounds} />
                        <ToggleRow label="Only notify on mentions" value={mentionsOnly} onValueChange={setMentionsOnly} />
                    </View>
                )}

                {panel === "language" && (
                    <View>
                        <Text style={styles.h1}>Language</Text>
                        <Text style={styles.label}>App Language</Text>
                        <View style={styles.input}>
                            <Text style={{ color: colors.text }}>English</Text>
                        </View>
                    </View>
                )}
            </ScrollView>

            <Pressable style={styles.logoutBtn} onPress={logout}>
                <Text style={styles.logoutBtnText}>Log Out</Text>
            </Pressable>
        </View>
    );
}

function maskEmail(email) {
    const [user, domain] = email.split("@");
    if (!domain) return email;
    return `${user.slice(0, 1)}${"•".repeat(Math.max(user.length - 1, 4))}@${domain}`;
}

function Field({ label, value, actionLabel = "Edit" }) {
    return (
        <View style={styles.fieldRow}>
            <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>{label}</Text>
                <Text style={styles.fieldValue}>{value}</Text>
            </View>
            <Pressable style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>{actionLabel}</Text>
            </Pressable>
        </View>
    );
}

function DangerField({ label, sub, actionLabel, danger }) {
    return (
        <View style={styles.fieldRow}>
            <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>{label}</Text>
                <Text style={styles.toggleSub}>{sub}</Text>
            </View>
            <Pressable style={danger ? styles.dangerBtn : styles.dangerOutlineBtn}>
                <Text style={danger ? styles.dangerBtnText : styles.dangerOutlineBtnText}>{actionLabel}</Text>
            </Pressable>
        </View>
    );
}

function ToggleRow({ label, sub, value, onValueChange }) {
    return (
        <View style={styles.toggleRow}>
            <View style={{ flex: 1 }}>
                <Text style={styles.toggleLabel}>{label}</Text>
                {sub ? <Text style={styles.toggleSub}>{sub}</Text> : null}
            </View>
            <Switch
                value={value}
                onValueChange={onValueChange}
                trackColor={{ false: colors.bgInput, true: colors.accentStart }}
                thumbColor="white"
            />
        </View>
    );
}

function ThemeCard({ label, active, onPress, swatch }) {
    return (
        <Pressable style={[styles.themeCard, active && styles.themeCardActive]} onPress={onPress}>
            <View style={[styles.themePreview, { backgroundColor: swatch }]} />
            <Text style={styles.themeCardLabel}>{label}</Text>
        </Pressable>
    );
}

function RadioRow({ label, active, onPress }) {
    return (
        <Pressable style={styles.radioRow} onPress={onPress}>
            <View style={[styles.radioOuter, active && styles.radioOuterActive]}>
                {active ? <View style={styles.radioInner} /> : null}
            </View>
            <Text style={styles.radioLabel}>{label}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    nav: { flexGrow: 0, flexShrink: 0, height: 52, borderBottomColor: colors.border, borderBottomWidth: 1 },
    navContent: { paddingHorizontal: 12, alignItems: "center", gap: 6 },
    navItem: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, justifyContent: "center" },
    navItemActive: { backgroundColor: "#2a2740" },
    navItemText: { color: colors.textSecondary, fontSize: 13, fontWeight: "600" },
    navItemTextActive: { color: colors.text },
    content: { flex: 1 },
    contentInner: { padding: 20, paddingBottom: 32 },
    h1: { color: colors.text, fontSize: 18, fontWeight: "700", marginBottom: 16 },
    accountCard: {
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        backgroundColor: colors.bgSidebar,
        borderRadius: 10,
        padding: 14,
        marginBottom: 20,
    },
    accountName: { color: colors.text, fontSize: 15, fontWeight: "700" },
    accountTag: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
    fieldRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 12,
        borderBottomColor: colors.border,
        borderBottomWidth: 1,
    },
    fieldLabel: { color: colors.textMuted, fontSize: 11, textTransform: "uppercase" },
    fieldValue: { color: colors.text, fontSize: 14, marginTop: 4 },
    secondaryBtn: { backgroundColor: colors.bgInput, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 },
    secondaryBtnText: { color: colors.text, fontSize: 12, fontWeight: "600" },
    dangerTitle: { color: colors.danger, fontSize: 12, fontWeight: "700", textTransform: "uppercase", marginTop: 16, marginBottom: 4 },
    dangerBtn: { backgroundColor: colors.danger, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 },
    dangerBtnText: { color: "white", fontSize: 12, fontWeight: "600" },
    dangerOutlineBtn: { borderWidth: 1, borderColor: colors.danger, borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6 },
    dangerOutlineBtnText: { color: colors.danger, fontSize: 12, fontWeight: "600" },
    label: { color: colors.textMuted, fontSize: 12, textTransform: "uppercase", marginTop: 16, marginBottom: 8 },
    input: {
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
        color: colors.text,
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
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
    toggleLabel: { color: colors.text, fontSize: 14, fontWeight: "600" },
    toggleSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
    primaryBtn: { backgroundColor: colors.accentStart, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
    primaryBtnText: { color: "white", fontSize: 13, fontWeight: "600" },
    themeRow: { flexDirection: "row", gap: 12 },
    themeCard: { alignItems: "center", gap: 8, padding: 4, borderRadius: 8, borderWidth: 2, borderColor: "transparent" },
    themeCardActive: { borderColor: colors.accentStart },
    themePreview: { width: 64, height: 44, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
    themeCardLabel: { color: colors.textSecondary, fontSize: 12 },
    radioRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 },
    radioOuter: {
        width: 18,
        height: 18,
        borderRadius: 9,
        borderWidth: 2,
        borderColor: colors.textMuted,
        alignItems: "center",
        justifyContent: "center",
    },
    radioOuterActive: { borderColor: colors.accentStart },
    radioInner: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.accentStart },
    radioLabel: { color: colors.textSecondary, fontSize: 14 },
    logoutBtn: {
        margin: 16,
        backgroundColor: colors.danger,
        borderRadius: 8,
        paddingVertical: 12,
        alignItems: "center",
    },
    logoutBtnText: { color: "white", fontWeight: "700", fontSize: 14 },
});
