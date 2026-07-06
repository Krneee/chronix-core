import { useEffect } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import Avatar from "./Avatar";
import { useCall } from "../voice/CallContext";
import * as ringtone from "../voice/ringtone";
import { useLanguage } from "../i18n/LanguageContext";
import { useTheme } from "../theme/ThemeContext";

// Always mounted at the app root (see App.js) so an incoming call rings no
// matter which screen the user is currently on — mirrors callui.js on
// desktop, just as a plain React component instead of a vanilla-JS overlay.
export default function IncomingCallOverlay() {
    const { colors } = useTheme();
    const { t } = useLanguage();
    const { incomingCall, acceptCall, declineCall } = useCall();

    useEffect(() => {
        if (!incomingCall) return;
        ringtone.start();
        return () => ringtone.stop();
    }, [incomingCall]);

    if (!incomingCall) return null;

    return (
        <Modal visible transparent animationType="fade" statusBarTranslucent>
            <View style={[styles.backdrop, { backgroundColor: "rgba(0,0,0,0.75)" }]}>
                <View style={[styles.card, { backgroundColor: colors.bgSidebar, borderColor: colors.border }]}>
                    <Avatar name={incomingCall.fromName} colorIndex={2} size={72} fontSize={26} />
                    <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
                        {incomingCall.fromName}
                    </Text>
                    <Text style={[styles.subtitle, { color: colors.textMuted }]}>{t("callIncoming")}</Text>
                    <View style={styles.actions}>
                        <Pressable style={[styles.actionBtn, { backgroundColor: colors.danger }]} onPress={declineCall}>
                            <Text style={styles.actionBtnText}>{t("callDecline")}</Text>
                        </Pressable>
                        <Pressable style={[styles.actionBtn, { backgroundColor: colors.online }]} onPress={acceptCall}>
                            <Text style={styles.actionBtnText}>{t("callAccept")}</Text>
                        </Pressable>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
    card: {
        width: "100%",
        maxWidth: 320,
        borderRadius: 24,
        borderWidth: 1,
        paddingVertical: 28,
        paddingHorizontal: 20,
        alignItems: "center",
        gap: 6,
    },
    name: { fontSize: 18, fontWeight: "800", marginTop: 12 },
    subtitle: { fontSize: 13, fontWeight: "600" },
    actions: { flexDirection: "row", gap: 14, marginTop: 20, width: "100%" },
    actionBtn: { flex: 1, borderRadius: 14, paddingVertical: 13, alignItems: "center" },
    actionBtnText: { color: "#fff", fontWeight: "800", fontSize: 14 },
});
