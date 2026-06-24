import { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Avatar from "../components/Avatar";
import { friendshipsApi } from "../api/friendships";
import { colors } from "../theme/theme";

export default function DirectMessagesScreen({ navigation }) {
    const [friends, setFriends] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");

    useFocusEffect(
        useCallback(() => {
            let active = true;
            (async () => {
                setIsLoading(true);
                try {
                    const data = await friendshipsApi.list();
                    if (active) setFriends(data);
                } catch (err) {
                    if (active) setError(err.message || "Failed to load direct messages");
                } finally {
                    if (active) setIsLoading(false);
                }
            })();
            return () => {
                active = false;
            };
        }, [])
    );

    return (
        <SafeAreaView style={styles.container} edges={["top"]}>
            <Text style={styles.title}>Direct Messages</Text>

            {isLoading ? (
                <ActivityIndicator color={colors.accentStart} style={{ marginTop: 24 }} />
            ) : error ? (
                <Text style={styles.error}>{error}</Text>
            ) : (
                <FlatList
                    data={friends}
                    keyExtractor={(item) => String(item.id)}
                    contentContainerStyle={styles.list}
                    ListEmptyComponent={<Text style={styles.empty}>Add a friend to start a conversation.</Text>}
                    renderItem={({ item }) => {
                        const name = item.friend.displayName || item.friend.username;
                        const isOnline = item.friend.status === 1;
                        return (
                            <Pressable
                                style={styles.row}
                                onPress={() =>
                                    navigation.navigate("Chat", { mode: "dm", friendId: item.friend.id, title: name })
                                }
                            >
                                <Avatar name={name} colorIndex={1} status={item.friend.status} />
                                <View style={styles.rowInfo}>
                                    <Text style={styles.rowName}>{name}</Text>
                                    <Text style={styles.rowSub}>{isOnline ? "Online" : "Offline"}</Text>
                                </View>
                            </Pressable>
                        );
                    }}
                />
            )}
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    title: {
        color: colors.text,
        fontSize: 18,
        fontWeight: "700",
        paddingHorizontal: 20,
        paddingTop: 16,
        paddingBottom: 12,
        borderBottomColor: colors.border,
        borderBottomWidth: 1,
    },
    list: { padding: 12, gap: 4 },
    row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 10, borderRadius: 8 },
    rowInfo: { flex: 1 },
    rowName: { color: colors.text, fontSize: 14, fontWeight: "600" },
    rowSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
    empty: { color: colors.textMuted, fontSize: 13, padding: 12 },
    error: { color: colors.danger, padding: 12, fontSize: 13 },
});
