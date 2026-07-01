import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeContext";
import { fonts } from "../theme/theme";

// Shared top-of-screen header: a small muted eyebrow above a bold title —
// no divider/accent bar next to the title, just spacing and weight to
// separate the two. `right` renders an optional action element (e.g. a
// "+ Create" button).
export default function ScreenHeader({ eyebrow, title, right }) {
    const { colors } = useTheme();
    const styles = createStyles(colors);
    return (
        <View style={styles.header}>
            <View style={styles.left}>
                {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
                <Text style={styles.title} numberOfLines={1}>{title}</Text>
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
        paddingTop: 14,
        paddingBottom: 16,
    },
    left: { flex: 1 },
    eyebrow: {
        color: colors.textMuted,
        fontSize: 13,
        fontFamily: fonts.medium,
        marginBottom: 2,
    },
    title: {
        color: colors.text,
        fontSize: 24,
        fontFamily: fonts.title,
    },
});
