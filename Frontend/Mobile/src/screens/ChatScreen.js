import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
    ActivityIndicator,
    FlatList,
    KeyboardAvoidingView,
    Modal,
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
import { messagesApi } from "../api/messages";
import { usersApi } from "../api/users";
import { useAuth } from "../auth/AuthContext";
import { useTheme } from "../theme/ThemeContext";

const POLL_INTERVAL_MS = 3000;

export default function ChatScreen({ route, navigation }) {
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors, insets.bottom), [colors, insets.bottom]);
    const { mode, friendId, channelId, title, subtitle } = route.params;
    const isDm = mode === "dm";
    const { user } = useAuth();

    const [messages, setMessages] = useState([]);
    const [conversationId, setConversationId] = useState(null);
    // Ref keeps the conversationId readable inside the polling closure
    // without requiring the effect to re-run on every state update.
    const conversationIdRef = useRef(null);
    const [input, setInput] = useState("");
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [friendProfile, setFriendProfile] = useState(null);
    const [showProfile, setShowProfile] = useState(false);
    const listRef = useRef(null);
    const headerHeight = useHeaderHeight();

    useEffect(() => {
        if (!isDm) return;
        let active = true;
        (async () => {
            try {
                const profile = await usersApi.get(friendId);
                if (active) setFriendProfile(profile);
            } catch {
                // best-effort — header still works without the profile peek
            }
        })();
        return () => {
            active = false;
        };
    }, [isDm, friendId]);

    useEffect(() => {
        navigation.setOptions({
            title: title || (isDm ? "Direct Message" : `# ${channelId}`),
            headerRight: isDm
                ? () => (
                      <Pressable onPress={() => setShowProfile(true)} style={styles.headerBtn} hitSlop={8}>
                          <Avatar
                              name={friendProfile?.displayName || friendProfile?.username || title}
                              uri={friendProfile?.avatarUrl}
                              size={28}
                          />
                      </Pressable>
                  )
                : undefined,
        });
    }, [navigation, title, isDm, channelId, friendProfile, styles]);

    // Loads the conversation/channel history once, then keeps it in sync by
    // re-fetching on an interval while this screen is focused — no SignalR
    // client on the mobile side yet, so polling is the simplest way to make
    // incoming messages show up without having to leave and re-open the chat.
    useEffect(() => {
        let active = true;
        let intervalId;

        const fetchOnce = async (showSpinner) => {
            if (showSpinner) setIsLoading(true);
            try {
                if (isDm) {
                    // Use the ref so the closure always reads the latest value,
                    // even though conversationId is excluded from the effect deps.
                    let convo = conversationIdRef.current;
                    if (!convo) {
                        convo = (await dmApi.openConversation(friendId)).id;
                        if (!active) return;
                        conversationIdRef.current = convo;
                        setConversationId(convo);
                    }
                    const history = await dmApi.messages(convo);
                    if (active) setMessages(history.slice().reverse());
                } else {
                    const history = await messagesApi.channel(channelId);
                    if (active) setMessages(history.slice().reverse());
                }
                if (active) setError("");
            } catch (err) {
                if (active) setError(err.message || "Could not load conversation");
            } finally {
                if (active && showSpinner) setIsLoading(false);
            }
        };

        fetchOnce(true);
        intervalId = setInterval(() => fetchOnce(false), POLL_INTERVAL_MS);

        return () => {
            active = false;
            clearInterval(intervalId);
        };
        // conversationId intentionally excluded — it's set by this effect itself
        // and re-running on every update would restart the polling interval.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isDm, friendId, channelId]);

    const send = async () => {
        const text = input.trim();
        if (!text) return;

        try {
            if (isDm) {
                // Guard before clearing input so text is never lost
                if (!conversationId) return;
                setInput("");
                const msg = await dmApi.send(conversationId, text);
                setMessages((prev) => [...prev, msg]);
            } else {
                setInput("");
                const msg = await messagesApi.send(channelId, text);
                setMessages((prev) => [...prev, msg]);
            }
            requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
        } catch (err) {
            setError(err.message || "Could not send message");
            setInput(text);
        }
    };

    const renderItem = ({ item }) => {
        const authorName = item.authorName;
        const time = new Date(item.createdAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
        const text = item.content;
        const isOwn = item.authorId === user?.id;

        const bubbleContent = (
            <>
                <View style={styles.messageHeader}>
                    {!isOwn ? <Text style={styles.author}>{authorName}</Text> : null}
                    <Text style={[styles.time, isOwn && styles.timeOwn]}>{time}</Text>
                </View>
                <Text style={[styles.text, isOwn && styles.textOwn]}>{text}</Text>
            </>
        );

        return (
            <View style={[styles.message, isOwn && styles.messageOwn]}>
                {!isOwn ? <Avatar name={authorName} colorIndex={2} size={34} /> : null}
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
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}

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
                    placeholder={isDm ? "Message" : "Message"}
                    placeholderTextColor={colors.textMuted}
                    value={input}
                    onChangeText={setInput}
                    onSubmitEditing={send}
                />
                <Pressable style={styles.sendBtn} onPress={send}>
                    <Text style={styles.sendBtnText}>➤</Text>
                </Pressable>
            </View>

            {isDm ? (
                <Modal visible={showProfile} transparent animationType="fade" onRequestClose={() => setShowProfile(false)}>
                    <Pressable style={styles.modalBackdrop} onPress={() => setShowProfile(false)}>
                        <Pressable style={styles.profileCard} onPress={(e) => e.stopPropagation()}>
                            <Avatar
                                name={friendProfile?.displayName || friendProfile?.username || title}
                                uri={friendProfile?.avatarUrl}
                                size={72}
                                fontSize={26}
                            />
                            <Text style={styles.profileName}>{friendProfile?.displayName || title}</Text>
                            <Text style={styles.profileUsername}>
                                {friendProfile?.username ? `@${friendProfile.username}` : ""}
                            </Text>
                            {friendProfile?.pronouns ? (
                                <Text style={styles.profilePronouns}>{friendProfile.pronouns}</Text>
                            ) : null}
                            {friendProfile?.aboutMe ? (
                                <Text style={styles.profileAboutMe}>{friendProfile.aboutMe}</Text>
                            ) : null}
                            <Pressable style={styles.profileCloseBtn} onPress={() => setShowProfile(false)}>
                                <Text style={styles.profileCloseBtnText}>Close</Text>
                            </Pressable>
                        </Pressable>
                    </Pressable>
                </Modal>
            ) : null}
        </KeyboardAvoidingView>
    );
}

const createStyles = (colors, insetBottom) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    headerBtn: { paddingHorizontal: 12 },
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
    modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", alignItems: "center", padding: 24 },
    profileCard: {
        backgroundColor: colors.bgSidebar,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 24,
        alignItems: "center",
        gap: 4,
        minWidth: 220,
    },
    profileName: { color: colors.text, fontSize: 17, fontWeight: "800", marginTop: 12 },
    profileUsername: { color: colors.textMuted, fontSize: 13 },
    profilePronouns: { color: colors.textSecondary, fontSize: 12, fontStyle: "italic", marginTop: 6 },
    profileAboutMe: { color: colors.textBody, fontSize: 13, lineHeight: 18, marginTop: 10, textAlign: "center" },
    profileCloseBtn: { marginTop: 18, paddingVertical: 8, paddingHorizontal: 20, borderRadius: 10, backgroundColor: colors.bgInput },
    profileCloseBtnText: { color: colors.text, fontSize: 13, fontWeight: "600" },
});
