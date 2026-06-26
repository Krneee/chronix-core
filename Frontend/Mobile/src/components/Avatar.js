import { LinearGradient } from "expo-linear-gradient";
import { useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { avatarColorFor, statusColor } from "../theme/theme";
import { useTheme } from "../theme/ThemeContext";

export function initials(name) {
    return (name || "?").slice(0, 1).toUpperCase();
}

export default function Avatar({ name, uri, colorIndex = 1, size = 36, fontSize = 14, status, style }) {
    const { colors } = useTheme();
    const [start, end] = avatarColorFor(colorIndex);
    const [failed, setFailed] = useState(false);
    const showImage = uri && !failed;

    return (
        <View style={[{ width: size, height: size }, style]}>
            {showImage ? (
                <Image
                    source={{ uri }}
                    onError={() => setFailed(true)}
                    style={{ width: size, height: size, borderRadius: size / 2 }}
                />
            ) : (
                <LinearGradient
                    colors={[start, end]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={[styles.gradient, { width: size, height: size, borderRadius: size / 2 }]}
                >
                    <Text style={[styles.text, { fontSize }]}>{initials(name)}</Text>
                </LinearGradient>
            )}

            {status !== undefined ? (
                <View
                    style={[
                        styles.statusDot,
                        {
                            backgroundColor: statusColor(status, colors),
                            borderColor: colors.bg,
                            width: size * 0.28,
                            height: size * 0.28,
                            borderRadius: size * 0.14,
                        },
                    ]}
                />
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    gradient: { alignItems: "center", justifyContent: "center" },
    text: { color: "white", fontWeight: "700" },
    statusDot: {
        position: "absolute",
        right: -2,
        bottom: -2,
        borderWidth: 2,
    },
});
