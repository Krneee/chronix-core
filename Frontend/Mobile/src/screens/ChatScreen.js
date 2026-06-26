import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
    ActivityIndicator,
    Alert,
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
import ProfileModal from "../components/ProfileModal";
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
    const [profileUserId, setProfileUserId] = useState(null);
    // When set, the input bar is in "edit mode" for this message id instead of sending a new message.
    const [editingMessageId, setEditingMessageId] = useState(null);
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
                      <Pressable onPress={() => setProfileUserId(friendId)} style={styles.headerBtn} hitSlop={8}>
                          <Avatar
                              name={friendProfile?.displayName || friendProfile?.username || title}
                              uri={friendProfile?.avatarUrl}
                              size={28}
                          />
                      </Pressable>
                  )
                : undefined,
        });
    }, [navigation, title, isDm, channelId, friendId, friendProfile, styles]);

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

        // If we're editing an existing message, save it instead of sending a new one.
        if (editingMessageId) {
            await saveEdit(text);
            return;
        }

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

    // Sends the PUT request for the message currently being edited and
    // updates it in place in the local message list.
    const saveEdit = async (text) => {
        const id = editingMessageId;
        try {
            const updated = isDm ? await dmApi.edit(id, text) : await messagesApi.edit(id, text);
            setMessages((prev) => prev.map((m) => (m.id === id ? updated : m)));
            setEditingMessageId(null);
            setInput("");
        } catch (err) {
            Alert.alert("Could not edit message", err.message);
        }
    };

    const cancelEdit = () => {
        setEditingMessageId(null);
        setInput("");
    };

    // Long-press on one of your own messages opens an Edit/Delete prompt.
    const openMessageActions = (item) => {
        if (item.authorId !== user?.id) return;
        Alert.alert("Message", undefined, [
            {
                text: "Edit",
                onPress: () => {
                    setEditingMessageId(item.id);
                    setInput(item.content);
                },
            },
            {
                text: "Delete",
                style: "destructive",
                onPress: () => deleteMessage(item.id),
            },
            { text: "Cancel", style: "cancel" },
        ]);
    };

    const deleteMessage = async (id) => {
        try {
            if (isDm) await dmApi.remove(id);
            else await messagesApi.remove(id);
            // Remove it from the local list right away instead of waiting for the next poll.
            setMessages((prev) => prev.filter((m) => m.id !== id));
            if (editingMessageId === id) cancelEdit();
        } catch (err) {
            Alert.alert("Could not delete message", err.message);
        }
    };

    const renderItem = ({ item }) => {
        const authorName = item.authorName;
        const time = new Date(item.createdAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
        const text = item.content;
        const isOwn = item.authorId === user?.id;

        // "(edited)" is shown next to the timestamp for messages that were changed after sending.
        const bubbleContent = (
            <>
                <View style={styles.messageHeader}>
                    {!isOwn ? <Text style={styles.author}>{authorName}</Text> : null}
                    <Text style={[styles.time, isOwn && styles.timeOwn]}>
                        {time}
                        {item.isEdited ? " · edited" : ""}
                    </Text>
                </View>
                <Text style={[styles.text, isOwn && styles.textOwn]}>{text}</Text>
            </>
        );

        // Only the author can long-press to edit/delete their own message.
        const bubble = isOwn ? (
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
        );

        return (
            <View style={[styles.message, isOwn && styles.messageOwn]}>
                {!isOwn ? (
                    <Pressable onPress={() => setProfileUserId(item.authorId)} hitSlop={6}>
                        <Avatar name={authorName} colorIndex={2} size={34} />
                    </Pressable>
                ) : null}
                {isOwn ? (
                    <Pressable onLongPress={() => openMessageActions(item)}>{bubble}</Pressable>
                ) : (
                    bubble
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

            {editingMessageId ? (
                // Small banner that shows up while editing, with a way to back out.
                <View style={styles.editBanner}>
                    <Text style={styles.editBannerText}>Editing message</Text>
                    <Pressable onPress={cancelEdit}>
                        <Text style={styles.editBannerCancel}>Cancel</Text>
                    </Pressable>
                </View>
            ) : null}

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
                    <Text style={styles.sendBtnText}>{editingMessageId ? "✓" : "➤"}</Text>
                </Pressable>
            </View>

            <ProfileModal
                visible={profileUserId != null}
                userId={profileUserId}
                fallbackName={isDm ? title : undefined}
                onClose={() => setProfileUserId(null)}
            />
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
    // Wider max width so a single long word has more room before it has to wrap.
    bubble: { maxWidth: "85%", borderRadius: 18, paddingHorizontal: 16, paddingVertical: 12, gap: 2 },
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
    // lineHeight close to fontSize so wrapped lines (e.g. one long word breaking
    // onto a second line) don't end up with an oversized gap between them.
    text: { color: colors.textBody, fontSize: 15, lineHeight: 19 },
    textOwn: { color: "#ffffff" },
    editBanner: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingHorizontal: 16,
        paddingVertical: 6,
        backgroundColor: colors.bgInput,
    },
    editBannerText: { color: colors.textMuted, fontSize: 12 },
    editBannerCancel: { color: colors.accentEnd, fontSize: 12, fontWeight: "700" },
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
        paddingVertical: 12,
        color: colors.text,
        fontSize: 15,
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
