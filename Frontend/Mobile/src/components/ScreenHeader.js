import { StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "../theme/ThemeContext";
import { fonts } from "../theme/theme";

// Shared top-of-screen header: small accent eyebrow above a bold Orbitron
// title (echoing the logo wordmark) with a gradient accent bar to its left.
// `right` renders an optional action element (e.g. a "+ Create" button).
export default function ScreenHeader({ eyebrow, title, right }) {
    const { colors } = useTheme();
    const styles = createStyles(colors);
    return (
        <View style={styles.header}>
            <View style={styles.left}>
                {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
                <View style={styles.titleRow}>
                    <LinearGradient
                        colors={[colors.accentStart, colors.accentEnd]}
                        style={styles.bar}
                    />
                    <Text style={styles.title} numberOfLines={1}>{title}</Text>
                </View>
            </View>
            {right ? <View>{right}</View> : null}
        </View>
    );
}

const createStyles = (colors) => StyleSheet.create({
    header: {
        flexDirection: "row",
        alignItems: "flex-end",
        justifyContent: "space-between",
        paddingHorizontal: 20,
        paddingTop: 12,
        paddingBottom: 14,
    },
    left: { flex: 1 },
    eyebrow: {
        color: colors.accentEnd,
        fontSize: 11,
        fontFamily: fonts.semibold,
        textTransform: "uppercase",
        letterSpacing: 2,
        marginBottom: 6,
    },
    titleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    bar: { width: 4, height: 24, borderRadius: 2 },
    title: {
        color: colors.text,
        fontSize: 22,
        fontFamily: fonts.brand,
        letterSpacing: 1,
        textTransform: "uppercase",
    },
});
