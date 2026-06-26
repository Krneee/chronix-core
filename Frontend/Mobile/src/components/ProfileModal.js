import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { usersApi } from "../api/users";
import { usePresence } from "../realtime/PresenceContext";
import { statusColor, statusLabel } from "../theme/theme";
import { useTheme } from "../theme/ThemeContext";
import Avatar from "./Avatar";

// Shared profile peek used from chat (DM + channel messages) and the server
// member list — fetches the full user record so pronouns/about-me are always
// up to date, not just whatever fields the calling list happened to include.
export default function ProfileModal({ visible, userId, fallbackName, onClose }) {
    const { colors } = useTheme();
    const { presence } = usePresence();
    const styles = createStyles(colors);
    const [profile, setProfile] = useState(null);
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => {
        if (!visible || !userId) return;
        let active = true;
        setIsLoading(true);
        setProfile(null);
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

    const name = profile?.displayName || fallbackName || "";
    const liveStatus = profile ? presence[profile.id] ?? profile.status : null;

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
                                    <Text style={styles.statusText}>{statusLabel(liveStatus)}</Text>
                                </View>
                            ) : null}
                            {profile?.pronouns ? <Text style={styles.pronouns}>{profile.pronouns}</Text> : null}
                            {profile?.aboutMe ? <Text style={styles.aboutMe}>{profile.aboutMe}</Text> : null}
                        </>
                    )}
                    <Pressable style={styles.closeBtn} onPress={onClose}>
                        <Text style={styles.closeBtnText}>Close</Text>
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
});
