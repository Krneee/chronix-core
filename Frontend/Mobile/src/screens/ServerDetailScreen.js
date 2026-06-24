import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import Avatar from "../components/Avatar";
import { serversApi } from "../api/servers";
import { mockChannelList, channelInfo } from "../data/mockChannels";
import { colors } from "../theme/theme";

export default function ServerDetailScreen({ route, navigation }) {
    const { serverId, serverName } = route.params;
    const [members, setMembers] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        navigation.setOptions({ title: serverName });
    }, [navigation, serverName]);

    useEffect(() => {
        let active = true;
        (async () => {
            try {
                const data = await serversApi.members(serverId);
                if (active) setMembers(data);
            } catch (err) {
                if (active) setError(err.message || "Failed to load members");
            } finally {
                if (active) setIsLoading(false);
            }
        })();
        return () => {
            active = false;
        };
    }, [serverId]);

    return (
        <View style={styles.container}>
            <Text style={styles.sectionLabel}>Channels</Text>
            <View style={styles.channelList}>
                {mockChannelList.map((key) => (
                    <Pressable
                        key={key}
                        style={styles.channelRow}
                        onPress={() =>
                            navigation.navigate("Chat", {
                                mode: "channel",
                                channelKey: key,
                                title: `# ${key}`,
                                subtitle: channelInfo[key]?.subtitle,
                            })
                        }
                    >
                        <Text style={styles.hash}>#</Text>
                        <Text style={styles.channelName}>{key}</Text>
                    </Pressable>
                ))}
            </View>

            <Text style={[styles.sectionLabel, { marginTop: 8 }]}>Members — {members.length}</Text>
            {isLoading ? (
                <ActivityIndicator color={colors.accentStart} style={{ marginTop: 12 }} />
            ) : error ? (
                <Text style={styles.error}>{error}</Text>
            ) : (
                <FlatList
                    data={members}
                    keyExtractor={(item) => String(item.user.id)}
                    contentContainerStyle={styles.memberList}
                    renderItem={({ item }) => {
                        const name = item.nickname || item.user.displayName || item.user.username;
                        return (
                            <View style={styles.memberRow}>
                                <Avatar name={name} colorIndex={1} size={30} fontSize={12} status={item.user.status} />
                                <Text style={styles.memberName}>{name}</Text>
                            </View>
                        );
                    }}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    sectionLabel: {
        color: colors.textMuted,
        fontSize: 11,
        textTransform: "uppercase",
        letterSpacing: 0.5,
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 8,
    },
    channelList: { paddingHorizontal: 8 },
    channelRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 6 },
    hash: { color: colors.textMuted, fontSize: 14 },
    channelName: { color: colors.textSecondary, fontSize: 14 },
    memberList: { paddingHorizontal: 16, gap: 10 },
    memberRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
    memberName: { color: colors.text, fontSize: 13, fontWeight: "600" },
    error: { color: colors.danger, padding: 16, fontSize: 13 },
});
