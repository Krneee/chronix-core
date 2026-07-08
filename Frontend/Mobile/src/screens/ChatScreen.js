import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
    ActivityIndicator,
    Alert,
    Animated,
    FlatList,
    Image,
    KeyboardAvoidingView,
    Modal,
    PanResponder,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { useHeaderHeight } from "@react-navigation/elements";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Avatar from "../components/Avatar";
import GifPickerModal from "../components/GifPickerModal";
import ProfileModal from "../components/ProfileModal";
import { channelsApi } from "../api/channels";
import { dmApi } from "../api/dm";
import { gifToAttachment } from "../api/giphy";
import { messagesApi } from "../api/messages";
import { serversApi } from "../api/servers";
import { usersApi } from "../api/users";
import { useAuth } from "../auth/AuthContext";
import { useLanguage } from "../i18n/LanguageContext";
import { usePresence } from "../realtime/PresenceContext";
import { useCall } from "../voice/CallContext";
import { useTheme } from "../theme/ThemeContext";
import { captureImageAttachment, downloadDataUrlImage } from "../utils/pickImage";

// Matches an "@" plus whatever's been typed after it, only if it's the very
// end of the text — that's the part we offer autocomplete suggestions for.
const MENTION_QUERY_REGEX = /@([A-Za-z0-9_.\-]*)$/;
const REACTION_EMOJIS = ["👍","👎","❤️","😂","😮","😢","🎉","🔥","💯","😍","🙏","👀"];

const POLL_INTERVAL_MS = 3000; // How often to poll the server for new messages and reactions
const PAGE_SIZE = 20; // How many messages to load at a time (initial load, and each "load more" while scrolling up)


const SWIPE_REPLY_THRESHOLD = 46; // How far the user must drag a message bubble to the right before releasing it triggers a reply
const SWIPE_REPLY_MAX = 64; // The maximum distance the bubble can be dragged to the right before it stops moving (the reply icon is fully revealed at this point)

// Wraps a message so the user can swipe it right to reply to it
function SwipeToReplyRow({ onReply, children }) {
    // How far the row is currently dragged sideways
    const translateX = useRef(new Animated.Value(0)).current;

    const panResponder = useRef(
        PanResponder.create({
            // Don't grab the touch on a simple tap
            onStartShouldSetPanResponder: () => false,
            // Only start swiping on a clearly horizontal drag to the right (not a vertical scroll)
            onMoveShouldSetPanResponderCapture: (_evt, gesture) =>
                gesture.dx > 8 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
            // While dragging: move the row right, but never past the max distance
            onPanResponderMove: (_evt, gesture) => {
                const dx = Math.max(0, gesture.dx);
                translateX.setValue(Math.min(dx * 0.6, SWIPE_REPLY_MAX));
            },
            // On release: if dragged far enough, trigger the reply, then spring back to start
            onPanResponderRelease: (_evt, gesture) => {
                const dx = Math.max(0, gesture.dx);
                const traveled = Math.min(dx * 0.6, SWIPE_REPLY_MAX);
                if (traveled >= SWIPE_REPLY_THRESHOLD) onReply();
                Animated.spring(translateX, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
            },
            // If the gesture is cancelled, just snap back to start
            onPanResponderTerminate: () => {
                Animated.spring(translateX, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
            },
        })
    ).current;

    const iconOpacity = translateX.interpolate({
        inputRange: [0, SWIPE_REPLY_THRESHOLD],
        outputRange: [0, 1],
        extrapolate: "clamp",
    });

    return (
        <View style={swipeStyles.wrap}>
            <Animated.View style={[swipeStyles.icon, { opacity: iconOpacity }]} pointerEvents="none">
                <Text style={swipeStyles.iconText}>↩</Text>
            </Animated.View>
            <Animated.View style={{ transform: [{ translateX }] }} {...panResponder.panHandlers}>
                {children}
            </Animated.View>
        </View>
    );
}

const swipeStyles = StyleSheet.create({
    wrap: { justifyContent: "center" },
    icon: {
        position: "absolute",
        left: -30,
        width: 26,
        height: 26,
        borderRadius: 13,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "rgba(128,128,128,0.25)",
    },
    iconText: { fontSize: 14 },
});

// The main chat screen — used both for direct messages (DMs) and for server channels
export default function ChatScreen({ route, navigation }) {
    const { colors } = useTheme(); // theme colors
    const { t, language } = useLanguage(); // translations + current language
    const insets = useSafeAreaInsets(); // safe-area padding (notch, home bar)
    const styles = useMemo(() => createStyles(colors, insets.bottom), [colors, insets.bottom]);
    // Data passed in when opening the chat (who/what we're chatting with)
    const { mode, friendId, channelId, serverId: routeServerId, title, subtitle, conversationId: routeConversationId, isGroup } = route.params;
    const isDm = mode === "dm"; // true = private chat, false = server channel
    const { user } = useAuth(); // the logged-in user
    const { typingUsers, connectionRef, notification } = usePresence(); // realtime: who's typing, the live connection, push events
    const call = useCall();
    const typingTimeoutRef = useRef(null);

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
    // Resolved from routeServerId or looked up via the channel — lets
    // ProfileModal show/manage roles even when we only got a channelId.
    const [resolvedServerId, setResolvedServerId] = useState(routeServerId ?? null);
    // When set, the input bar is in "edit mode" for this message id instead of sending a new message.
    const [editingMessageId, setEditingMessageId] = useState(null);
    // The message being replied to (swipe-to-reply, or the "Reply" action),
    // or null. Sent as replyToId alongside the next message.
    const [replyTarget, setReplyTarget] = useState(null);
    // { [messageId]: [{ emoji, count, isMine }] }
    const [reactions, setReactions] = useState({});
    // messageId for which the emoji picker is open, or null
    const [emojiPicker, setEmojiPicker] = useState(null);
    // Image attachment picked but not yet sent, or null. Shape: AttachmentInput.
    const [pendingImage, setPendingImage] = useState(null);
    const [isSending, setIsSending] = useState(false);
    const [showGifPicker, setShowGifPicker] = useState(false);
    // True while the chosen GIF is being downloaded and base64-encoded into
    // an AttachmentInput (see gifToAttachment) — the picker is already closed
    // by then, so this drives the GIF button's own spinner instead.
    const [isAttachingGif, setIsAttachingGif] = useState(false);
    // dataUrl of an attachment opened full-screen, or null.
    const [imageViewer, setImageViewer] = useState(null);
    // All members of the channel's server, used to build @mention suggestions.
    const [serverMembers, setServerMembers] = useState([]);
    const listRef = useRef(null);
    const headerHeight = useHeaderHeight();
    // Whether the list is scrolled near its bottom edge — read inside the
    // polling effect via a ref (not state) so the 3s poll tick can check it
    // without re-subscribing. Starts true so the initial load lands at the
    // bottom like a normal chat.
    const isNearBottomRef = useRef(true);
    const [showScrollToBottom, setShowScrollToBottom] = useState(false);
    // Whether there's more (older) history to page in above what's currently
    // loaded — starts true, flips false once a page comes back shorter than
    // PAGE_SIZE (i.e. we've hit the start of the conversation).
    const hasMoreOlderRef = useRef(true);
    const [isLoadingOlder, setIsLoadingOlder] = useState(false);
    const isLoadingOlderRef = useRef(false);
    // Content height before/after prepending older messages, used to keep the
    // viewport steady instead of jumping when new rows are inserted above it.
    const prevContentHeightRef = useRef(0);
    const pendingScrollAdjustRef = useRef(false);
    const scrollOffsetRef = useRef(0);

    useEffect(() => {
        if (!isDm || isGroup || !friendId) return;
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
    }, [isDm, isGroup, friendId]);

    // Group members, loaded once the conversation resolves, so the header
    // can show a member count and the "view/leave" menu can list names.
    const [groupInfo, setGroupInfo] = useState(null);

    const showGroupMenu = () => {
        if (!groupInfo) return;
        const names = groupInfo.members.map((m) => m.displayName || m.username).join(", ");
        Alert.alert(title || t("dmNewGroup"), names, [
            {
                text: t("dmLeaveGroup"),
                style: "destructive",
                onPress: () => {
                    Alert.alert(
                        t("dmLeaveGroup"),
                        t("dmLeaveGroupConfirm", { name: title || t("dmNewGroup") }),
                        [
                            { text: t("commonCancel"), style: "cancel" },
                            {
                                text: t("dmLeaveGroup"),
                                style: "destructive",
                                onPress: async () => {
                                    try {
                                        await dmApi.leaveGroup(routeConversationId, user.id);
                                        navigation.goBack();
                                    } catch (err) {
                                        Alert.alert("Could not leave group", err.message);
                                    }
                                },
                            },
                        ]
                    );
                },
            },
            { text: t("commonCancel"), style: "cancel" },
        ]);
    };

    // Join the SignalR group for this channel so typing indicators are received.
    useEffect(() => {
        if (isDm) return;
        const conn = connectionRef.current;
        if (!conn) return;
        conn.invoke("JoinChannel", String(channelId)).catch(() => {});
        return () => {
            conn.invoke("LeaveChannel", String(channelId)).catch(() => {});
        };
    }, [isDm, channelId, connectionRef.current]);

    // Join the DM conversation group once the conversationId is known.
    useEffect(() => {
        if (!isDm || !conversationId) return;
        const conn = connectionRef.current;
        if (!conn) return;
        conn.invoke("JoinConversation", String(conversationId)).catch(() => {});
        return () => {
            conn.invoke("LeaveConversation", String(conversationId)).catch(() => {});
        };
    }, [isDm, conversationId, connectionRef.current]);

    // Loads the list of members in this channel's server, so we know who to
    // offer when the user types "@". If the caller already knows the
    // serverId (e.g. coming from ServerDetailScreen) we skip the extra
    // GET /channels/{id} lookup and go straight to the members list.
    useEffect(() => {
        if (isDm) return;
        let active = true;
        (async () => {
            try {
                const serverId = routeServerId ?? (await channelsApi.get(channelId)).serverId;
                const members = await serversApi.members(serverId);
                if (active) {
                    setServerMembers(members);
                    setResolvedServerId(serverId);
                }
            } catch {
                // best-effort — @mentions just won't autocomplete if this fails
            }
        })();
        return () => {
            active = false;
        };
    }, [isDm, channelId, routeServerId]);

    // If we get kicked/banned from this channel's server while we're reading it,
    // leave the screen instead of letting the poll keep failing with a 403.
    useEffect(() => {
        if (isDm) return;
        if (notification?.kind !== "server_removed") return;
        if (resolvedServerId != null && notification.serverId === resolvedServerId) {
            navigation.goBack();
        }
    }, [notification, isDm, resolvedServerId, navigation]);

    // Wipes the whole chat's message history server-side (see AttachmentStorage
    // for why old chats can be slow to load — this is the escape hatch until
    // that migration retroactively shrinks them). For DMs this deletes for
    // both participants; for channels it requires the delete_messages
    // permission and the backend 403s otherwise.
    const clearChatHistory = () => {
        if (isDm && !conversationId) return;
        Alert.alert(
            t("chatClearHistoryTitle"),
            t("chatClearHistoryBody"),
            [
                { text: t("commonCancel"), style: "cancel" },
                {
                    text: t("chatDeleteEverything"),
                    style: "destructive",
                    onPress: async () => {
                        try {
                            if (isDm) await dmApi.clear(conversationId);
                            else await messagesApi.clear(channelId);
                            setMessages([]);
                            setReactions({});
                        } catch (err) {
                            Alert.alert("Could not clear chat", err.message);
                        }
                    },
                },
            ]
        );
    };

    const openChatMenu = () => {
        Alert.alert(t("chatOptions"), undefined, [
            { text: t("chatClearHistory"), style: "destructive", onPress: clearChatHistory },
            { text: t("commonCancel"), style: "cancel" },
        ]);
    };

    // Starts a DM call for this conversation — works the same for 1:1s and
    // groups, since the backend rings every conversation member either way
    // (see Frontend/Windows/docs/VOICE_AND_CALLS.md).
    const canStartCall = isDm && !!conversationId && !call.activeCall && !call.incomingCall;
    const startDmCall = () => {
        if (!canStartCall) return;
        const targetUserIds = isGroup
            ? (groupInfo?.members || []).map((m) => m.id).filter((id) => id !== user?.id)
            : friendId != null ? [friendId] : [];
        if (targetUserIds.length === 0) return;
        call.startCall(conversationId, !!isGroup, targetUserIds, title);
    };

    useEffect(() => {
        navigation.setOptions({
            title: title || (isDm ? t("chatDirectMessage") : `# ${channelId}`),
            headerRight: () => (

                // The right side of the header shows either a group icon, the friend's avatar, or nothing, plus a call button and the "..." menu button
                <View style={styles.headerActions}>
                    {isDm ? (
                        <Pressable onPress={startDmCall} style={styles.headerBtn} hitSlop={8} disabled={!canStartCall}>
                            <Ionicons name="call" size={20} color={canStartCall ? colors.text : colors.textMuted} />
                        </Pressable>
                    ) : null}
                    {isDm && isGroup ? (
                        <Pressable onPress={showGroupMenu} style={styles.headerBtn} hitSlop={8}>
                            <Ionicons name="people" size={22} color={colors.text} />
                        </Pressable>
                    ) : isDm ? (
                        <Pressable onPress={() => setProfileUserId(friendId)} style={styles.headerBtn} hitSlop={8}>
                            <Avatar
                                name={friendProfile?.displayName || friendProfile?.username || title}
                                uri={friendProfile?.avatarUrl}
                                size={28}
                            />
                        </Pressable>
                    ) : null}
                    <Pressable onPress={openChatMenu} style={styles.headerBtn} hitSlop={8}>
                        <Ionicons name="ellipsis-horizontal" size={20} color={colors.text} />
                    </Pressable>
                </View>
            ),
        });
    }, [navigation, title, isDm, isGroup, channelId, conversationId, friendId, friendProfile, groupInfo, styles, colors, t, canStartCall, user]);

    // Groups a flat reaction list into { [messageId]: [{ emoji, count, isMine }] }
    const groupReactions = useCallback((list) => {
        const map = {};
        for (const r of list) {
            // Checks every reaction and counts how many of each emoji each message has
            if (!map[r.messageId]) map[r.messageId] = {};
            if (!map[r.messageId][r.emoji]) map[r.messageId][r.emoji] = { count: 0, isMine: false };
            map[r.messageId][r.emoji].count++;
            if (r.userId === user?.id) map[r.messageId][r.emoji].isMine = true;
        }
        const result = {};
        // Reformats so the emoji list for each message
        for (const [msgId, emojis] of Object.entries(map)) {
            result[msgId] = Object.entries(emojis).map(([emoji, data]) => ({ emoji, ...data }));
        }
        return result;
    }, [user?.id]);

    // Replaces the reaction entries for exactly `ids` with `fresh`, leaving
    // every other message's reactions (e.g. older pages already loaded) as-is.
    const mergeReactionsForIds = useCallback((prev, fresh, ids) => {
        const next = { ...prev };
        for (const id of ids) {
            if (fresh[id]) next[id] = fresh[id];
            else delete next[id];
        }
        return next;
    }, []);

    // Loads only the most recent page (PAGE_SIZE messages) once, then keeps it
    // in sync by re-fetching that same latest page on an interval while this
    // screen is focused — no SignalR client on the mobile side yet, so polling
    // is the simplest way to make incoming messages show up without having to
    // leave and re-open the chat. Older history is paged in separately via
    // loadOlderMessages() as the user scrolls up (see below).
    useEffect(() => {
        let active = true;
        let intervalId;

        const fetchLatestPage = async (convo) => isDm ? dmApi.messages(convo, { limit: PAGE_SIZE }) : messagesApi.channel(channelId, { limit: PAGE_SIZE });
        // Scoped to just the ids we currently care about — fetching every
        // reaction ever left in the whole history on every 3s poll is what
        // made chats with a lot of history slow to open.
        const fetchReactions = (convo, ids) => isDm ? dmApi.reactions(convo, ids) : messagesApi.reactions(channelId, ids);

        const fetchOnce = async (showSpinner) => {
            if (showSpinner) setIsLoading(true);
            try {
                let convo = null;
                if (isDm) {
                    // Use the ref so the closure always reads the latest value,
                    // even though conversationId is excluded from the effect deps.
                    convo = conversationIdRef.current;
                    if (!convo) {
                        convo = isGroup ? routeConversationId : (await dmApi.openConversation(friendId)).id;
                        if (!active) return;
                        conversationIdRef.current = convo;
                        setConversationId(convo);
                    }
                }

                // Reactions are scoped to this page's message ids, so the
                // messages have to come back first.
                const history = await fetchLatestPage(convo);
                if (!active) return;
                const ids = history.map((m) => m.id);
                const reactionList = await fetchReactions(convo, ids);
                if (!active) return;

                hasMoreOlderRef.current = history.length === PAGE_SIZE;
                const page = history.slice().reverse();
                if (showSpinner) {
                    // First load for this screen: the latest page is the whole list.
                    setMessages(page);
                } else {
                    // Poll tick: merge the latest page into what's already loaded
                    // (which may include older pages the user scrolled up to)
                    // instead of throwing that older history away every 3s.
                    setMessages((prev) => {
                        const byId = new Map(prev.map((m) => [m.id, m]));
                        for (const m of page) byId.set(m.id, m);
                        return Array.from(byId.values()).sort((a, b) => a.id - b.id);
                    });
                }
                // Only replace the reaction entries for messages this fetch
                // actually covered — leaves reactions for older, scrolled-up
                // pages (fetched separately by loadOlderMessages) untouched.
                setReactions((prev) => mergeReactionsForIds(prev, groupReactions(reactionList), ids));
                setError("");
            } catch (err) {
                if (active) setError(err.message || "Could not load conversation");
            } finally {
                if (active && showSpinner) {
                    setIsLoading(false);

                    isNearBottomRef.current = true;
                    setTimeout(() => listRef.current?.scrollToEnd({ animated: false }), 0);
                    setTimeout(() => listRef.current?.scrollToEnd({ animated: false }), 150);
                }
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
    }, [isDm, isGroup, friendId, routeConversationId, channelId]);

    // Pages in the next-older chunk of history once the user scrolls near the
    // top of what's currently loaded. Keeps the scroll position steady by
    // measuring the content height before/after the prepend (see
    // handleContentSizeChange) instead of letting the list jump.
    const loadOlderMessages = useCallback(async () => {
        if (isLoadingOlderRef.current || !hasMoreOlderRef.current) return;
        const oldest = messages[0];
        if (!oldest) return;

        isLoadingOlderRef.current = true;
        setIsLoadingOlder(true);
        try {
            const convo = conversationIdRef.current;
            const older = isDm
                ? await dmApi.messages(convo, { before: oldest.id, limit: PAGE_SIZE })
                : await messagesApi.channel(channelId, { before: oldest.id, limit: PAGE_SIZE });

            hasMoreOlderRef.current = older.length === PAGE_SIZE;
            if (older.length > 0) {
                pendingScrollAdjustRef.current = true;
                setMessages((prev) => {
                    const byId = new Map(prev.map((m) => [m.id, m]));
                    for (const m of older.slice().reverse()) byId.set(m.id, m);
                    return Array.from(byId.values()).sort((a, b) => a.id - b.id);
                });

                // This older page's reactions aren't covered by the latest-page
                // poll, so fetch them here once and merge them in.
                const olderIds = older.map((m) => m.id);
                const reactionList = isDm
                    ? await dmApi.reactions(convo, olderIds)
                    : await messagesApi.reactions(channelId, olderIds);
                setReactions((prev) => mergeReactionsForIds(prev, groupReactions(reactionList), olderIds));
            }
        } catch {
            // best-effort — the user can just scroll up again to retry
        } finally {
            isLoadingOlderRef.current = false;
            setIsLoadingOlder(false);
        }
    }, [isDm, channelId, messages, groupReactions, mergeReactionsForIds]);

    // Loads group member info (for the header title/menu) once we know the
    // conversation is a group — reuses the /dm/conversations list rather than
    // needing a dedicated single-conversation endpoint.
    useEffect(() => {
        if (!isDm || !isGroup || !routeConversationId) return;
        let active = true;
        (async () => {
            try {
                const conversations = await dmApi.list();
                const found = conversations.find((c) => c.id === routeConversationId);
                if (active && found) setGroupInfo(found);
            } catch {
                // best-effort — the "..." menu just won't have a member list
            }
        })();
        return () => {
            active = false;
        };
    }, [isDm, isGroup, routeConversationId]);

    const stopTyping = useCallback(() => {
        clearTimeout(typingTimeoutRef.current);
        const conn = connectionRef.current;
        if (!conn) return;
        if (isDm && conversationId) {
            conn.invoke("StopTypingDm", String(conversationId)).catch(() => {});
        } else if (!isDm) {
            conn.invoke("StopTyping", String(channelId)).catch(() => {});
        }
    }, [isDm, conversationId, channelId]);

    const handleInputChange = (text) => {
        setInput(text);
        const conn = connectionRef.current;
        if (!conn) return;
        if (isDm && conversationId) {
            conn.invoke("StartTypingDm", String(conversationId)).catch(() => {});
        } else if (!isDm) {
            conn.invoke("StartTyping", String(channelId)).catch(() => {});
        }
        clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = setTimeout(stopTyping, 2000);
    };

    // Lets the user shoot a photo or pick one from the library, then stashes
    // it as a pending attachment (shown as a preview above the input bar
    // until sent).
    const attachImage = () => {
        Alert.alert(t("chatAddImage"), undefined, [
            { text: t("commonTakePhoto"), onPress: () => pickAttachment("camera") },
            { text: t("commonChooseFromLibrary"), onPress: () => pickAttachment("library") },
            { text: t("commonCancel"), style: "cancel" },
        ]);
    };

    const pickAttachment = async (source) => {
        const { attachment, error: pickError } = await captureImageAttachment(source);
        if (pickError) {
            Alert.alert("Cannot attach image", pickError);
            return;
        }
        if (attachment) setPendingImage(attachment);
    };

    // Picking a GIF from the modal downloads it and stashes it as a pending
    // attachment the same way a camera/library image would be — it rides the
    // exact same send/preview path from there on.
    const handleSelectGif = async (gif) => {
        setShowGifPicker(false);
        setIsAttachingGif(true);
        try {
            const attachment = await gifToAttachment(gif);
            setPendingImage(attachment);
        } catch (err) {
            Alert.alert("Could not add GIF", err.message);
        } finally {
            setIsAttachingGif(false);
        }
    };

    // How close to the bottom (in px) still counts as "at the bottom" for
    // auto-follow purposes and for hiding the scroll-to-bottom button.
    const NEAR_BOTTOM_THRESHOLD = 120;

    // How close to the top (in px) triggers paging in the next-older chunk of history.
    const NEAR_TOP_THRESHOLD = 200;

    const handleScroll = (e) => {
        const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
        scrollOffsetRef.current = contentOffset.y;
        const distanceFromBottom = contentSize.height - contentOffset.y - layoutMeasurement.height;
        const nearBottom = distanceFromBottom < NEAR_BOTTOM_THRESHOLD;
        isNearBottomRef.current = nearBottom;
        setShowScrollToBottom(!nearBottom);

        if (contentOffset.y < NEAR_TOP_THRESHOLD) loadOlderMessages();
    };

    // Keeps the viewport steady when older messages are prepended above what's
    // currently visible: without this, inserting rows above the scroll
    // position would otherwise yank the content the user is reading upward
    // (the same pixel offset now points at a spot higher up in the content).
    const handleContentSizeChange = (_width, height) => {
        if (pendingScrollAdjustRef.current) {
            const delta = height - prevContentHeightRef.current;
            if (delta > 0) {
                listRef.current?.scrollToOffset({ offset: scrollOffsetRef.current + delta, animated: false });
            }
            pendingScrollAdjustRef.current = false;
        } else if (isNearBottomRef.current) {
            listRef.current?.scrollToEnd({ animated: false });
        }
        prevContentHeightRef.current = height;
    };

    const scrollToBottom = () => {
        listRef.current?.scrollToEnd({ animated: true });
        isNearBottomRef.current = true;
        setShowScrollToBottom(false);
    };

    const downloadViewerImage = async () => {
        const { error: saveError } = await downloadDataUrlImage(imageViewer);
        if (saveError) {
            Alert.alert("Could not save image", saveError);
        } else {
            Alert.alert(t("settingsSavedTitle"), t("chatImageSaved"));
        }
    };

    const send = async () => {
        const text = input.trim();
        stopTyping();

        // If we're editing an existing message, save it instead of sending a new one.
        if (editingMessageId) {
            if (!text) return;
            await saveEdit(text);
            return;
        }

        // A message needs either text or an image (backend enforces the same rule).
        if (!text && !pendingImage) return;
        if (isDm && !conversationId) return;

        const attachments = pendingImage ? [pendingImage] : undefined;
        const replyToId = replyTarget?.id;
        setIsSending(true);
        setInput("");
        setPendingImage(null);
        setReplyTarget(null);
        try {
            const msg = isDm
                ? await dmApi.send(conversationId, text, attachments, replyToId)
                : await messagesApi.send(channelId, text, attachments, replyToId);
            setMessages((prev) => [...prev, msg]);
            // Sending your own message should always jump to the bottom, even
            // if you'd scrolled up to read history first.
            isNearBottomRef.current = true;
            setShowScrollToBottom(false);
            requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
        } catch (err) {
            setError(err.message || "Could not send message");
            // Restore what the user had so nothing is silently lost.
            setInput(text);
            setPendingImage(attachments ? attachments[0] : null);
            setReplyTarget(replyToId ? replyTarget : null);
        } finally {
            setIsSending(false);
        }
    };

    // Swipe-to-reply and the "Reply" long-press action both land here.
    const startReply = (message) => {
        setEditingMessageId(null);
        setReplyTarget(message);
    };

    const cancelReply = () => setReplyTarget(null);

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

    const toggleReaction = async (messageId, emoji) => {
        setEmojiPicker(null);
        const msgReactions = reactions[messageId] || [];
        const existing = msgReactions.find((r) => r.emoji === emoji);
        const isMine = existing?.isMine ?? false;

        // Optimistic update
        setReactions((prev) => {
            const current = prev[messageId] || [];
            if (isMine) {
                const updated = current
                    .map((r) => r.emoji === emoji ? { ...r, count: r.count - 1, isMine: false } : r)
                    .filter((r) => r.count > 0);
                return { ...prev, [messageId]: updated };
            }
            const found = current.find((r) => r.emoji === emoji);
            if (found) {
                return { ...prev, [messageId]: current.map((r) => r.emoji === emoji ? { ...r, count: r.count + 1, isMine: true } : r) };
            }
            return { ...prev, [messageId]: [...current, { emoji, count: 1, isMine: true }] };
        });

        try {
            if (isMine) {
                if (isDm) await dmApi.removeReaction(messageId);
                else await messagesApi.removeReaction(messageId);
            } else {
                if (isDm) await dmApi.addReaction(messageId, emoji);
                else await messagesApi.addReaction(messageId, emoji);
            }
        } catch {
            // next poll will correct the optimistic state
        }
    };

    // Long-press opens the emoji picker for any message; own messages also get Edit/Delete.
    // Swiping right is the quicker path to the same "Reply" action for either.
    const openMessageActions = (item) => {
        if (item.authorId !== user?.id) {
            Alert.alert(t("chatMessageActionsTitle"), undefined, [
                { text: t("chatReply"), onPress: () => startReply(item) },
                { text: t("chatReact"), onPress: () => setEmojiPicker(item.id) },
                { text: t("commonCancel"), style: "cancel" },
            ]);
            return;
        }
        Alert.alert(t("chatMessageActionsTitle"), undefined, [
            { text: t("chatReply"), onPress: () => startReply(item) },
            { text: t("commonEdit"), onPress: () => { setReplyTarget(null); setEditingMessageId(item.id); setInput(item.content); } },
            { text: t("commonDelete"), style: "destructive", onPress: () => deleteMessage(item.id) },
            { text: t("chatReact"), onPress: () => setEmojiPicker(item.id) },
            { text: t("commonCancel"), style: "cancel" },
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

    // While typing, look at whatever comes after the last "@" to build the
    // mention suggestion list. Empty query (just "@") shows everyone.
    const mentionQuery = input.match(MENTION_QUERY_REGEX)?.[1] ?? null;
    const mentionSuggestions = useMemo(() => {
        if (mentionQuery === null) return [];
        return serverMembers
            .filter((m) => m.user.id !== user?.id)
            .filter((m) => (m.user.username || "").toLowerCase().startsWith(mentionQuery.toLowerCase()))
            .slice(0, 6);
    }, [mentionQuery, serverMembers, user?.id]);

    // Replaces the "@query" the user was typing with the picked username and a trailing space.
    const pickMention = (member) => {
        setInput((prev) => prev.replace(MENTION_QUERY_REGEX, `@${member.user.username} `));
    };

    // Turns "Jul 2, 2026" into "Today"/"Yesterday" where applicable, otherwise
    // a short date — used for the separators inserted between message groups.
    const formatDateLabel = (date) => {
        const now = new Date();
        const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86400000);
        if (diffDays === 0) return t("chatToday");
        if (diffDays === 1) return t("chatYesterday");
        return date.toLocaleDateString(language === "de" ? "de-DE" : "en-US", { month: "long", day: "numeric", year: date.getFullYear() !== now.getFullYear() ? "numeric" : undefined });
    };

    // Flattens messages into a single list with a date-separator item inserted
    // wherever the calendar day changes, so the FlatList can render both in
    // one pass without a nested list.
    const itemsWithDateSeparators = useMemo(() => {
        const out = [];
        let lastDateKey = null;
        for (const msg of messages) {
            const created = new Date(msg.createdAt);
            const dateKey = created.toDateString();
            if (dateKey !== lastDateKey) {
                out.push({ _type: "date", id: `date-${dateKey}`, label: formatDateLabel(created) });
                lastDateKey = dateKey;
            }
            out.push({ _type: "message", ...msg });
        }
        return out;
    }, [messages]);

    // Only the currently-loaded page (last 50) can be resolved for the quoted
    // reply preview — replies to older messages just won't show a snippet.
    const messagesById = useMemo(() => {
        const map = {};
        for (const m of messages) map[m.id] = m;
        return map;
    }, [messages]);

    // Draws one row in the list: either a date separator or a single message bubble.
    // Wrapped in useCallback so FlatList doesn't treat every render (e.g. a
    // typing-indicator update or an input keystroke) as a reason to re-render
    // every row — only actually-relevant state changes create a new function.
    const renderItem = useCallback(({ item }) => {
        if (item._type === "date") {
            return (
                <View style={styles.dateSeparatorRow}>
                    <View style={styles.dateSeparatorLine} />
                    <Text style={styles.dateSeparatorText}>{item.label}</Text>
                    <View style={styles.dateSeparatorLine} />
                </View>
            );
        }

        // Work out the pieces we need to draw this message
        const authorName = item.authorName;
        const time = new Date(item.createdAt).toLocaleTimeString(language === "de" ? "de-DE" : "en-US", { hour: "2-digit", minute: "2-digit" });
        const isOwn = item.authorId === user?.id; // did I send this? (own messages sit on the right)
        const msgReactions = reactions[item.id] || []; // emoji reactions on this message

        const images = (item.attachments || []).filter((a) => (a.mimeType || "").startsWith("image/")); // image attachments
        const hasText = !!(item.content && item.content.trim());
        const repliedTo = item.replyToId ? messagesById[item.replyToId] : null; // the message this one replies to, if any

        const bubbleContent = (
            <>
                <View style={styles.messageHeader}>
                    {!isOwn ? <Text style={styles.author}>{authorName}</Text> : null}
                    <Text style={[styles.time, isOwn && styles.timeOwn]}>
                        {time}{item.isEdited ? t("chatEditedSuffix") : ""}
                    </Text>
                </View>
                {repliedTo ? (
                    <View style={[styles.replyQuote, isOwn && styles.replyQuoteOwn]}>
                        <Text style={[styles.replyQuoteAuthor, isOwn && styles.replyQuoteAuthorOwn]} numberOfLines={1}>
                            {repliedTo.authorId === user?.id ? t("chatYou") : repliedTo.authorName}
                        </Text>
                        <Text style={[styles.replyQuoteText, isOwn && styles.replyQuoteTextOwn]} numberOfLines={1}>
                            {repliedTo.content?.trim() || t("chatPhoto")}
                        </Text>
                    </View>
                ) : null}
                {images.map((a) => (
                    <Pressable key={a.id} onPress={() => setImageViewer(a.fileUrl)}>
                        <Image
                            source={{ uri: a.fileUrl }}
                            style={styles.attachmentImage}
                            resizeMode="cover"
                        />
                    </Pressable>
                ))}
                {hasText ? (
                    <Text style={[styles.text, isOwn && styles.textOwn, images.length > 0 && styles.textWithImage]}>
                        {item.content}
                    </Text>
                ) : null}
            </>
        );

        const bubbleEl = isOwn ? (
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
                <View style={styles.bubbleCol}>
                    <SwipeToReplyRow onReply={() => startReply(item)}>
                        <Pressable onLongPress={() => openMessageActions(item)}>
                            {bubbleEl}
                        </Pressable>
                    </SwipeToReplyRow>
                    {msgReactions.length > 0 && (
                        <View style={[styles.reactionsRow, isOwn && styles.reactionsRowOwn]}>
                            {msgReactions.map((r) => (
                                <Pressable
                                    key={r.emoji}
                                    style={[styles.reactionPill, r.isMine && styles.reactionPillMine]}
                                    onPress={() => toggleReaction(item.id, r.emoji)}
                                >
                                    <Text style={styles.reactionEmoji}>{r.emoji}</Text>
                                    <Text style={[styles.reactionCount, r.isMine && styles.reactionCountMine]}>
                                        {r.count}
                                    </Text>
                                </Pressable>
                            ))}
                        </View>
                    )}
                </View>
            </View>
        );
    }, [styles, colors, language, user?.id, reactions, messagesById, t]);

    // The screen layout: message list on top, various banners, then the input bar and popups at the bottom.
    // KeyboardAvoidingView pushes everything up so the keyboard doesn't cover the input.
    return (
        <KeyboardAvoidingView
            style={styles.container}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            keyboardVerticalOffset={Platform.OS === "ios" ? headerHeight : 0}
        >
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}

            {error ? <Text style={styles.error}>{error}</Text> : null}

            {/* Show a spinner while loading, otherwise the scrollable list of messages */}
            {isLoading ? (
                <ActivityIndicator color={colors.accentStart} style={{ marginTop: 24 }} />
            ) : (
                <FlatList
                    ref={listRef}
                    style={styles.messageList}
                    data={itemsWithDateSeparators}
                    keyExtractor={(item, index) => String(item.id ?? index)}
                    contentContainerStyle={styles.list}
                    renderItem={renderItem}
                    onScroll={handleScroll}
                    scrollEventThrottle={100}
                    // Only auto-follow new content if the user was already at the
                    // bottom — otherwise every 3s poll tick would yank them back
                    // down while they're reading older messages further up. Also
                    // keeps the viewport steady when older history is prepended
                    // (see loadOlderMessages / handleContentSizeChange).
                    onContentSizeChange={handleContentSizeChange}
                    ListHeaderComponent={isLoadingOlder ? (
                        <ActivityIndicator color={colors.accentStart} style={{ marginVertical: 12 }} />
                    ) : null}
                />
            )}

            {showScrollToBottom ? (
                <Pressable style={styles.scrollToBottomBtn} onPress={scrollToBottom} hitSlop={6}>
                    <Text style={styles.scrollToBottomBtnText}>↓</Text>
                </Pressable>
            ) : null}

            {editingMessageId ? (
                // Small banner that shows up while editing, with a way to back out.
                <View style={styles.editBanner}>
                    <Text style={styles.editBannerText}>{t("chatEditingMessage")}</Text>
                    <Pressable onPress={cancelEdit}>
                        <Text style={styles.editBannerCancel}>{t("commonCancel")}</Text>
                    </Pressable>
                </View>
            ) : null}

            {replyTarget ? (
                // Shows up after a swipe-to-reply (or the "Reply" long-press
                // action) — the next message sent carries replyTarget.id as
                // its replyToId.
                <View style={styles.editBanner}>
                    <Text style={[styles.editBannerText, { flex: 1, marginRight: 8 }]} numberOfLines={1}>
                        {t("chatReplyingTo")} {replyTarget.authorId === user?.id ? t("chatYourself") : replyTarget.authorName}: {replyTarget.content?.trim() || t("chatPhoto")}
                    </Text>
                    <Pressable onPress={cancelReply}>
                        <Text style={styles.editBannerCancel}>{t("commonCancel")}</Text>
                    </Pressable>
                </View>
            ) : null}

            {mentionSuggestions.length > 0 ? (
                // Pops up right above the input bar while typing "@..." — tap a
                // name to drop it into the message in place of the partial query.
                <View style={styles.mentionList}>
                    {mentionSuggestions.map((m) => (
                        <Pressable key={m.user.id} style={styles.mentionRow} onPress={() => pickMention(m)}>
                            <Avatar name={m.user.displayName || m.user.username} uri={m.user.avatarUrl} size={26} fontSize={11} />
                            <Text style={styles.mentionName}>{m.user.displayName || m.user.username}</Text>
                            <Text style={styles.mentionHandle}>@{m.user.username}</Text>
                        </Pressable>
                    ))}
                </View>
            ) : null}

            {(() => {
                const key = isDm ? `dm-${conversationId}` : `channel-${channelId}`;
                const names = Object.values(typingUsers[key] || {});
                if (!names.length) return null;
                const label = names.length === 1
                    ? t("chatTypingOne", { name: names[0] })
                    : t("chatTypingMany", { names: names.slice(0, -1).join(", "), last: names.at(-1) });
                return <Text style={styles.typingIndicator}>{label}</Text>;
            })()}

            {pendingImage ? (
                // Preview of the image queued to send, with a way to remove it.
                <View style={styles.pendingImageBar}>
                    <Image source={{ uri: pendingImage.dataUrl }} style={styles.pendingImageThumb} />
                    <Text style={styles.pendingImageName} numberOfLines={1}>
                        {pendingImage.fileName}
                    </Text>
                    <Pressable onPress={() => setPendingImage(null)} hitSlop={8}>
                        <Ionicons name="close" size={16} color={colors.danger} />
                    </Pressable>
                </View>
            ) : null}

            {/* The bottom input bar: attach/GIF buttons, the text field, and the send button */}
            <View style={styles.inputBar}>
                {!editingMessageId ? (
                    <>
                        <Pressable style={styles.attachBtn} onPress={attachImage} hitSlop={6}>
                            <Text style={styles.attachBtnText}>＋</Text>
                        </Pressable>
                        <Pressable
                            style={styles.attachBtn}
                            onPress={() => setShowGifPicker(true)}
                            disabled={isAttachingGif}
                            hitSlop={6}
                        >
                            {isAttachingGif ? (
                                <ActivityIndicator size="small" color={colors.text} />
                            ) : (
                                <Text style={styles.gifBtnText}>GIF</Text>
                            )}
                        </Pressable>
                    </>
                ) : null}
                <TextInput
                    style={styles.input}
                    placeholder={t("chatMessagePlaceholder")}
                    placeholderTextColor={colors.textMuted}
                    value={input}
                    onChangeText={handleInputChange}
                    onSubmitEditing={send}
                />
                <Pressable style={styles.sendBtn} onPress={send} disabled={isSending}>
                    {isSending ? (
                        <ActivityIndicator color="white" size="small" />
                    ) : (
                        <Ionicons name={editingMessageId ? "checkmark" : "send"} size={16} color="white" />
                    )}
                </Pressable>
            </View>

            <ProfileModal
                visible={profileUserId != null}
                userId={profileUserId}
                fallbackName={isDm ? title : undefined}
                serverId={isDm ? undefined : resolvedServerId}
                onClose={() => setProfileUserId(null)}
            />

            <Modal visible={emojiPicker != null} transparent animationType="fade" onRequestClose={() => setEmojiPicker(null)}>
                <Pressable style={styles.emojiOverlay} onPress={() => setEmojiPicker(null)}>
                    <View style={styles.emojiSheet}>
                        <Text style={styles.emojiTitle}>{t("chatAddReaction")}</Text>
                        <View style={styles.emojiGrid}>
                            {REACTION_EMOJIS.map((emoji) => (
                                <Pressable
                                    key={emoji}
                                    style={styles.emojiBtn}
                                    onPress={() => toggleReaction(emojiPicker, emoji)}
                                >
                                    <Text style={styles.emojiBtnText}>{emoji}</Text>
                                </Pressable>
                            ))}
                        </View>
                    </View>
                </Pressable>
            </Modal>

            <Modal visible={imageViewer != null} transparent animationType="fade" onRequestClose={() => setImageViewer(null)}>
                <Pressable style={styles.viewerOverlay} onPress={() => setImageViewer(null)}>
                    {imageViewer ? (
                        <Image source={{ uri: imageViewer }} style={styles.viewerImage} resizeMode="contain" />
                    ) : null}
                    {imageViewer ? (
                        <Pressable style={styles.viewerDownloadBtn} onPress={downloadViewerImage}>
                            <Text style={styles.viewerDownloadBtnText}>{t("chatSaveToPhotos")}</Text>
                        </Pressable>
                    ) : null}
                </Pressable>
            </Modal>

            <GifPickerModal
                visible={showGifPicker}
                onClose={() => setShowGifPicker(false)}
                onSelect={handleSelectGif}
            />
        </KeyboardAvoidingView>
    );
}

const createStyles = (colors, insetBottom) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    headerActions: { flexDirection: "row", alignItems: "center" },
    headerBtn: { paddingHorizontal: 12 },
    subtitle: { color: colors.textMuted, fontSize: 12, padding: 12, paddingBottom: 0 },
    error: { color: colors.danger, padding: 12, fontSize: 13 },
    // Explicit flex so the list keeps a stable, independently-scrollable
    // height — without this, the space it gets is only whatever's left after
    // the sibling rows below it (typing indicator, mention list, edit/pending
    // banners), so it visibly resizes/jumps every time one of those toggles
    // (e.g. sending a message clears the pending image AND stops the typing
    // indicator at the same time).
    messageList: { flex: 1 },
    list: { padding: 16, gap: 12 },
    scrollToBottomBtn: {
        position: "absolute",
        right: 18,
        // Anchored above the (variable-height) input bar rather than a plain
        // guess — insetBottom alone matches the bar's own bottom padding, plus
        // roughly its content height so the button clears it instead of
        // sitting underneath it.
        bottom: insetBottom + 74,
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.bgElevated,
        borderWidth: 1,
        borderColor: colors.border,
        shadowColor: "#000",
        shadowOpacity: 0.15,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 3 },
        elevation: 6,
        // The input bar (and its optional banners) are later siblings in the
        // same flex container, so without an explicit zIndex they paint over
        // this absolutely-positioned button instead of the other way around.
        zIndex: 10,
    },
    scrollToBottomBtnText: { color: colors.text, fontSize: 18, fontWeight: "700" },
    dateSeparatorRow: { flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 4 },
    dateSeparatorLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
    dateSeparatorText: { color: colors.textMuted, fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5 },
    message: { flexDirection: "row", gap: 10, alignItems: "flex-end" },
    messageOwn: { flexDirection: "row-reverse" },
    bubble: {
        borderRadius: 20,
        paddingHorizontal: 16,
        paddingVertical: 12,
        gap: 2,
        shadowColor: "#000",
        shadowOpacity: 0.06,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 1,
    },
    bubbleOther: {
        backgroundColor: colors.bgSidebar,
        borderWidth: 1,
        borderColor: colors.border,
        borderBottomLeftRadius: 6,
    },
    bubbleOwn: { borderBottomRightRadius: 6 },
    messageHeader: { flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", gap: 4, marginBottom: 2 },
    author: { color: colors.text, fontWeight: "700", fontSize: 13 },
    time: { color: colors.textMuted, fontSize: 11 },
    timeOwn: { color: "rgba(255,255,255,0.8)" },
    // lineHeight close to fontSize so wrapped lines (e.g. one long word breaking
    // onto a second line) don't end up with an oversized gap between them.
    text: { color: colors.textBody, fontSize: 15, lineHeight: 19 },
    textOwn: { color: "#ffffff" },
    textWithImage: { marginTop: 8 },
    attachmentImage: { width: 220, height: 220, borderRadius: 12, backgroundColor: colors.bgInput },
    replyQuote: {
        borderLeftWidth: 3,
        borderLeftColor: colors.accentStart,
        backgroundColor: colors.bgInput,
        borderRadius: 6,
        paddingVertical: 4,
        paddingHorizontal: 8,
        marginBottom: 6,
    },
    replyQuoteOwn: { borderLeftColor: "rgba(255,255,255,0.8)", backgroundColor: "rgba(255,255,255,0.15)" },
    replyQuoteAuthor: { color: colors.accentStart, fontSize: 11, fontWeight: "700" },
    replyQuoteAuthorOwn: { color: "#ffffff" },
    replyQuoteText: { color: colors.textMuted, fontSize: 12, marginTop: 1 },
    replyQuoteTextOwn: { color: "rgba(255,255,255,0.85)" },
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
    mentionList: {
        borderTopWidth: 1,
        borderTopColor: colors.border,
        backgroundColor: colors.bgElevated,
        paddingVertical: 4,
    },
    mentionRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 16,
        paddingVertical: 8,
    },
    mentionName: { color: colors.text, fontSize: 13, fontWeight: "600" },
    mentionHandle: { color: colors.textMuted, fontSize: 12, marginLeft: "auto" },
    pendingImageBar: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 16,
        paddingVertical: 8,
        backgroundColor: colors.bgInput,
        borderTopWidth: 1,
        borderTopColor: colors.border,
    },
    pendingImageThumb: { width: 40, height: 40, borderRadius: 8 },
    pendingImageName: { flex: 1, color: colors.textMuted, fontSize: 12 },
    pendingImageRemove: { color: colors.danger, fontSize: 16, fontWeight: "700", paddingHorizontal: 4 },
    attachBtn: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
    },
    attachBtnText: { color: colors.text, fontSize: 24, lineHeight: 26 },
    gifBtnText: { color: colors.text, fontSize: 12, fontWeight: "800", letterSpacing: 0.3 },
    viewerOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.92)", justifyContent: "center", alignItems: "center" },
    viewerImage: { width: "100%", height: "80%" },
    viewerDownloadBtn: {
        position: "absolute",
        bottom: 40,
        backgroundColor: colors.accentStart,
        borderRadius: 20,
        paddingHorizontal: 20,
        paddingVertical: 12,
    },
    viewerDownloadBtnText: { color: "#fff", fontWeight: "700", fontSize: 13 },
    inputBar: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 14,
        paddingTop: 10,
        paddingBottom: insetBottom + 10,
        borderTopColor: colors.border,
        borderTopWidth: StyleSheet.hairlineWidth,
        backgroundColor: colors.bgTopbar,
    },
    input: {
        flex: 1,
        backgroundColor: colors.bgInput,
        borderRadius: 22,
        paddingHorizontal: 18,
        paddingVertical: 12,
        color: colors.text,
        fontSize: 15,
        borderWidth: 1,
        borderColor: colors.border,
    },
    sendBtn: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: colors.accentStart,
        alignItems: "center",
        justifyContent: "center",
        shadowColor: colors.accentStart,
        shadowOpacity: 0.35,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
    },
    sendBtnText: { color: "white", fontSize: 16 },
    typingIndicator: { color: colors.textMuted, fontSize: 12, fontStyle: "italic", paddingHorizontal: 16, paddingVertical: 4 },
    bubbleCol: { flexShrink: 1, maxWidth: "80%" },
    reactionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 4 },
    reactionsRowOwn: { justifyContent: "flex-end" },
    reactionPill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 3,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 12,
        backgroundColor: colors.bgInput,
        borderWidth: 1,
        borderColor: colors.border,
    },
    reactionPillMine: { borderColor: colors.accentStart, backgroundColor: colors.accentStart + "22" },
    reactionEmoji: { fontSize: 14 },
    reactionCount: { fontSize: 12, color: colors.textMuted, fontWeight: "600" },
    reactionCountMine: { color: colors.accentStart },
    emojiOverlay: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.5)",
        justifyContent: "flex-end",
    },
    emojiSheet: {
        backgroundColor: colors.bgSidebar,
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        padding: 20,
        paddingBottom: 36,
        borderTopWidth: 1,
        borderColor: colors.border,
    },
    emojiTitle: { color: colors.textMuted, fontSize: 12, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 14 },
    emojiGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    emojiBtn: {
        width: 52,
        height: 52,
        borderRadius: 14,
        backgroundColor: colors.bgInput,
        alignItems: "center",
        justifyContent: "center",
    },
    emojiBtnText: { fontSize: 26 },
});
