import { useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    FlatList,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { useHeaderHeight } from "@react-navigation/elements";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Avatar from "../components/Avatar";
import { dmApi } from "../api/dm";
import { useAuth } from "../auth/AuthContext";
import { mockChannels, channelInfo } from "../data/mockChannels";
import { useTheme } from "../theme/ThemeContext";

export default function ChatScreen({ route, navigation }) {
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors, insets.bottom), [colors, insets.bottom]);
    const { mode, friendId, channelKey, title, subtitle } = route.params;
    const isDm = mode === "dm";
    const { user } = useAuth();

    const [messages, setMessages] = useState(isDm ? [] : mockChannels[channelKey] || []);
    const [conversationId, setConversationId] = useState(null);
    const [input, setInput] = useState("");
    const [isLoading, setIsLoading] = useState(isDm);
    const [error, setError] = useState("");
    const listRef = useRef(null);
    const headerHeight = useHeaderHeight();

    useEffect(() => {
        navigation.setOptions({ title: title || (isDm ? "Direct Message" : `# ${channelKey}`) });
    }, [navigation, title, isDm, channelKey]);

    useEffect(() => {
        if (!isDm) return;
        let active = true;
        (async () => {
            try {
                const convo = await dmApi.openConversation(friendId);
                if (!active) return;
                setConversationId(convo.id);
                const history = await dmApi.messages(convo.id);
                if (active) setMessages(history.slice().reverse());
            } catch (err) {
                if (active) setError(err.message || "Could not load conversation");
            } finally {
                if (active) setIsLoading(false);
            }
        })();
        return () => {
            active = false;
        };
    }, [isDm, friendId]);

    const send = async () => {
        const text = input.trim();
        if (!text) return;
        setInput("");

        if (isDm) {
            if (!conversationId) return;
            try {
                const msg = await dmApi.send(conversationId, text);
                setMessages((prev) => [...prev, msg]);
            } catch (err) {
                setError(err.message || "Could not send message");
                setInput(text);
            }
        } else {
            setMessages((prev) => [
                ...prev,
                {
                    author: user?.displayName || user?.username || "You",
                    color: 1,
                    time: new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
                    text,
                },
            ]);
        }

        requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
    };

    const renderItem = ({ item }) => {
        const authorName = isDm ? item.authorName : item.author;
        const time = isDm
            ? new Date(item.createdAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })
            : item.time;
        const text = isDm ? item.content : item.text;
        const isOwn = isDm
            ? item.authorId === user?.id
            : authorName === (user?.displayName || user?.username || "You");

        const bubbleContent = (
            <>
                <View style={styles.messageHeader}>
                    {!isOwn ? <Text style={styles.author}>{authorName}</Text> : null}
                    {item.bot ? (
                        <View style={styles.botBadge}>
                            <Text style={styles.botBadgeText}>BOT</Text>
                        </View>
                    ) : null}
                    <Text style={[styles.time, isOwn && styles.timeOwn]}>{time}</Text>
                </View>
                <Text style={[styles.text, isOwn && styles.textOwn]}>{text}</Text>

                {item.code ? (
                    <View style={styles.codeBlock}>
                        <Text style={styles.codeLang}>{item.code.lang}</Text>
                        {item.code.lines.map((line, i) => (
                            <Text key={i} style={styles.codeLine}>
                                {line || " "}
                            </Text>
                        ))}
                    </View>
                ) : null}

                {item.reactions?.length ? (
                    <View style={styles.reactions}>
                        {item.reactions.map((r, i) => (
                            <View key={i} style={styles.reaction}>
                                <Text style={styles.reactionText}>
                                    {r.emoji} {r.count}
                                </Text>
                            </View>
                        ))}
                    </View>
                ) : null}
            </>
        );

        return (
            <View style={[styles.message, isOwn && styles.messageOwn]}>
                {!isOwn ? <Avatar name={authorName} colorIndex={item.color || 2} size={34} /> : null}
                {isOwn ? (
                    <LinearGradient
                        colors={[colors.accentStart, colors.accentEnd]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={[styles.bubble, styles.bubbleOwn]}
                    >
                        {bubbleContent}
                    </LinearGradient>
                ) : (
                    <View style={[styles.bubble, styles.bubbleOther]}>{bubbleContent}</View>
                )}
            </View>
        );
    };

    return (
        <KeyboardAvoidingView
            style={styles.container}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            keyboardVerticalOffset={Platform.OS === "ios" ? headerHeight : 0}
        >
            {!isDm && channelInfo[channelKey]?.subtitle ? (
                <Text style={styles.subtitle}>{channelInfo[channelKey].subtitle}</Text>
            ) : subtitle ? (
                <Text style={styles.subtitle}>{subtitle}</Text>
            ) : null}

            {error ? <Text style={styles.error}>{error}</Text> : null}

            {isLoading ? (
                <ActivityIndicator color={colors.accentStart} style={{ marginTop: 24 }} />
            ) : (
                <FlatList
                    ref={listRef}
                    data={messages}
                    keyExtractor={(item, index) => String(item.id ?? index)}
                    contentContainerStyle={styles.list}
                    renderItem={renderItem}
                    onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
                />
            )}

            <View style={styles.inputBar}>
                <TextInput
                    style={styles.input}
                    placeholder={isDm ? "Message" : `Message #${channelKey}`}
                    placeholderTextColor={colors.textMuted}
                    value={input}
                    onChangeText={setInput}
                    onSubmitEditing={send}
                />
                <Pressable style={styles.sendBtn} onPress={send}>
                    <Text style={styles.sendBtnText}>➤</Text>
                </Pressable>
            </View>
        </KeyboardAvoidingView>
    );
}

const createStyles = (colors, insetBottom) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    subtitle: { color: colors.textMuted, fontSize: 12, padding: 12, paddingBottom: 0 },
    error: { color: colors.danger, padding: 12, fontSize: 13 },
    list: { padding: 16, gap: 12 },
    message: { flexDirection: "row", gap: 10, alignItems: "flex-end" },
    messageOwn: { flexDirection: "row-reverse" },
    bubble: { maxWidth: "78%", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, gap: 2 },
    bubbleOther: {
        backgroundColor: colors.bgSidebar,
        borderWidth: 1,
        borderColor: colors.border,
        borderBottomLeftRadius: 4,
    },
    bubbleOwn: { borderBottomRightRadius: 4 },
    messageHeader: { flexDirection: "row", alignItems: "baseline", gap: 8, marginBottom: 2 },
    author: { color: colors.text, fontWeight: "700", fontSize: 13 },
    time: { color: colors.textMuted, fontSize: 11 },
    timeOwn: { color: "rgba(255,255,255,0.8)" },
    text: { color: colors.textBody, fontSize: 14, lineHeight: 20 },
    textOwn: { color: "#ffffff" },
    botBadge: { backgroundColor: colors.accentStart, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 1 },
    botBadgeText: { color: "white", fontSize: 10, fontWeight: "700" },
    codeBlock: {
        backgroundColor: "#0d0d12",
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        marginTop: 8,
        padding: 12,
    },
    codeLang: { color: colors.textMuted, fontSize: 10, marginBottom: 4 },
    codeLine: { color: "#c9cad6", fontSize: 13, fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace" },
    reactions: { flexDirection: "row", gap: 6, marginTop: 8 },
    reaction: {
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 12,
        paddingHorizontal: 9,
        paddingVertical: 3,
    },
    reactionText: { color: colors.text, fontSize: 12 },
    inputBar: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 14,
        paddingTop: 12,
        paddingBottom: insetBottom + 12,
        borderTopColor: colors.border,
        borderTopWidth: 1,
        backgroundColor: colors.bgTopbar,
    },
    input: {
        flex: 1,
        backgroundColor: colors.bgInput,
        borderRadius: 14,
        paddingHorizontal: 16,
        paddingVertical: 11,
        color: colors.text,
        fontSize: 14,
    },
    sendBtn: {
        width: 44,
        height: 44,
        borderRadius: 14,
        backgroundColor: colors.accentStart,
        alignItems: "center",
        justifyContent: "center",
    },
    sendBtnText: { color: "white", fontSize: 16 },
});
