import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import Avatar from "../components/Avatar";
import { useCall } from "../voice/CallContext";
import { useLanguage } from "../i18n/LanguageContext";
import { useTheme } from "../theme/ThemeContext";

function formatElapsed(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
}

// Full-screen in-call UI, pushed via navigate("Call") from CallContext right
// after starting or accepting a DM call (see navigation/RootNavigator.js —
// registered as a root-level modal so it's reachable from any tab).
export default function CallScreen({ navigation }) {
    const { colors } = useTheme();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const { activeCall, isRinging, isMuted, isDeafened, setMuted, setDeafened, endCall } = useCall();
    const [elapsed, setElapsed] = useState(0);

    // The call ended (either side hung up, or the last other participant
    // left) while this screen was open — nothing left to show.
    useEffect(() => {
        if (!activeCall) navigation.goBack();
    }, [activeCall, navigation]);

    useEffect(() => {
        if (!activeCall || isRinging) return;
        setElapsed(Math.floor((Date.now() - activeCall.startedAt) / 1000));
        const id = setInterval(() => {
            setElapsed(Math.floor((Date.now() - activeCall.startedAt) / 1000));
        }, 1000);
        return () => clearInterval(id);
    }, [activeCall, isRinging]);

    const participants = useMemo(
        () => (activeCall ? Object.entries(activeCall.participants).filter(([id]) => id !== "self").map(([, p]) => p) : []),
        [activeCall],
    );

    if (!activeCall) return null;

    const hangUp = async () => {
        await endCall();
        navigation.goBack();
    };

    return (
        <View style={[styles.container, { backgroundColor: colors.bg, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
            <View style={styles.header}>
                <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
                    {activeCall.title || (activeCall.isGroup ? t("callGroupCall") : t("callOneOnOne"))}
                </Text>
                <Text style={[styles.status, { color: colors.textMuted }]}>
                    {isRinging ? t("callRinging") : formatElapsed(elapsed)}
                </Text>
            </View>

            <View style={styles.participants}>
                {participants.length === 0 ? (
                    <Avatar name={activeCall.title || "?"} colorIndex={2} size={96} fontSize={32} />
                ) : (
                    participants.map((p, idx) => (
                        <View key={idx} style={styles.participantTile}>
                            <Avatar name={p.name} colorIndex={idx + 1} size={80} fontSize={28} />
                            <Text style={[styles.participantName, { color: colors.text }]} numberOfLines={1}>
                                {p.name}
                            </Text>
                            {p.muted ? <Text style={[styles.mutedTag, { color: colors.textMuted }]}>{t("callMuted")}</Text> : null}
                        </View>
                    ))
                )}
            </View>

            <View style={styles.controls}>
                <Pressable
                    style={[styles.controlBtn, { backgroundColor: isMuted ? colors.danger : colors.bgElevated, borderColor: colors.border }]}
                    onPress={() => setMuted(!isMuted)}
                >
                    <Ionicons name={isMuted ? "mic-off" : "mic"} size={24} color={isMuted ? "#fff" : colors.text} />
                </Pressable>
                <Pressable
                    style={[styles.controlBtn, { backgroundColor: isDeafened ? colors.danger : colors.bgElevated, borderColor: colors.border }]}
                    onPress={() => setDeafened(!isDeafened)}
                >
                    <Ionicons name={isDeafened ? "volume-mute" : "volume-high"} size={24} color={isDeafened ? "#fff" : colors.text} />
                </Pressable>
                <Pressable style={[styles.controlBtn, styles.hangUpBtn, { backgroundColor: colors.danger }]} onPress={hangUp}>
                    <Ionicons name="call" size={26} color="#fff" style={{ transform: [{ rotate: "135deg" }] }} />
                </Pressable>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, alignItems: "center", justifyContent: "space-between", paddingHorizontal: 24 },
    header: { alignItems: "center", gap: 6 },
    title: { fontSize: 22, fontWeight: "800" },
    status: { fontSize: 14, fontWeight: "600" },
    participants: { flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 20 },
    participantTile: { alignItems: "center", gap: 6, width: 100 },
    participantName: { fontSize: 13, fontWeight: "700" },
    mutedTag: { fontSize: 11, fontStyle: "italic" },
    controls: { flexDirection: "row", alignItems: "center", gap: 20, paddingBottom: 12 },
    controlBtn: { width: 56, height: 56, borderRadius: 28, borderWidth: 1, alignItems: "center", justifyContent: "center" },
    hangUpBtn: { width: 64, height: 64, borderRadius: 32 },
});
