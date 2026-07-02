import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Image, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { giphyApi } from "../api/giphy";
import { useLanguage } from "../i18n/LanguageContext";
import { useTheme } from "../theme/ThemeContext";

const COLUMNS = 3;
// How long to wait after the user stops typing before firing a search — cuts
// down on a request per keystroke against Giphy's API.
const SEARCH_DEBOUNCE_MS = 400;

export default function GifPickerModal({ visible, onClose, onSelect }) {
    const { colors } = useTheme();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const styles = createStyles(colors, insets.top);
    const [query, setQuery] = useState("");
    const [gifs, setGifs] = useState([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState("");

    const load = async (q) => {
        setIsLoading(true);
        setError("");
        try {
            const data = q.trim() ? await giphyApi.search(q.trim()) : await giphyApi.trending();
            setGifs(data);
        } catch (err) {
            setError(err.message || "Could not load GIFs");
        } finally {
            setIsLoading(false);
        }
    };

    // Reset to trending GIFs fresh every time the picker opens.
    useEffect(() => {
        if (visible) {
            setQuery("");
            load("");
        }
    }, [visible]);

    useEffect(() => {
        if (!visible) return;
        const id = setTimeout(() => load(query), SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [query]);

    return (
        <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
            <View style={styles.container}>
                <View style={styles.header}>
                    <View style={styles.searchWrap}>
                        <Ionicons name="search" size={16} color={colors.textMuted} />
                        <TextInput
                            style={styles.input}
                            placeholder={t("chatGifSearchPlaceholder")}
                            placeholderTextColor={colors.textMuted}
                            value={query}
                            onChangeText={setQuery}
                            autoFocus
                            autoCapitalize="none"
                        />
                    </View>
                    <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8}>
                        <Text style={styles.closeBtnText}>{t("commonClose")}</Text>
                    </Pressable>
                </View>

                {error ? <Text style={styles.error}>{error}</Text> : null}

                {isLoading ? (
                    <ActivityIndicator color={colors.accentStart} style={{ marginTop: 24 }} />
                ) : (
                    <FlatList
                        data={gifs}
                        keyExtractor={(item) => item.id}
                        numColumns={COLUMNS}
                        contentContainerStyle={styles.grid}
                        ListEmptyComponent={<Text style={styles.empty}>{t("chatNoGifsFound")}</Text>}
                        renderItem={({ item }) => (
                            <Pressable style={styles.cell} onPress={() => onSelect(item)}>
                                <Image
                                    source={{ uri: item.images.fixed_width_small.url }}
                                    style={styles.thumb}
                                    resizeMode="cover"
                                />
                            </Pressable>
                        )}
                    />
                )}
            </View>
        </Modal>
    );
}

const createStyles = (colors, insetTop) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg, paddingTop: insetTop + 10 },
    header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingBottom: 10 },
    searchWrap: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 14,
        paddingHorizontal: 14,
    },
    input: { flex: 1, color: colors.text, paddingVertical: 11, fontSize: 14 },
    closeBtn: { paddingHorizontal: 6, paddingVertical: 8 },
    closeBtnText: { color: colors.accentEnd, fontSize: 14, fontWeight: "700" },
    grid: { padding: 8, gap: 8 },
    cell: { flex: 1 / COLUMNS, aspectRatio: 1, padding: 4 },
    thumb: { flex: 1, borderRadius: 10, backgroundColor: colors.bgInput },
    empty: { color: colors.textMuted, fontSize: 13, textAlign: "center", marginTop: 40 },
    error: { color: colors.danger, paddingHorizontal: 14, paddingBottom: 8, fontSize: 13 },
});
