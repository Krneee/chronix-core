import { Ionicons } from "@expo/vector-icons";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { getFocusedRouteNameFromRoute } from "@react-navigation/native";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { friendshipsApi } from "../api/friendships";
import { invitesApi } from "../api/servers";
import { useLanguage } from "../i18n/LanguageContext";
import { usePresence } from "../realtime/PresenceContext";
import { useVoice } from "../voice/VoiceContext";
import { useCall } from "../voice/CallContext";
import { navigate } from "./navigationRef";
import DirectMessagesScreen from "../screens/DirectMessagesScreen";
import FriendsScreen from "../screens/FriendsScreen";
import ServersScreen from "../screens/ServersScreen";
import ServerDetailScreen from "../screens/ServerDetailScreen";
import RolesScreen from "../screens/RolesScreen";
import ChatScreen from "../screens/ChatScreen";
import NotificationsScreen from "../screens/NotificationsScreen";
import SettingsScreen from "../screens/SettingsScreen";
import { useTheme } from "../theme/ThemeContext";
import { fonts } from "../theme/theme";

// The bottom tab bar (Servers, Messages, Friends, ...)
const Tabs = createBottomTabNavigator();
// A stack lets us push detail screens (like Chat) on top of a tab
const Stack = createNativeStackNavigator();

// Icon + translation key for each tab, looked up by the tab's name
const TAB_META = {
    Servers: { icon: "grid", labelKey: "tabServers" },
    "Direct Messages": { icon: "chatbubbles", labelKey: "tabMessages" },
    Friends: { icon: "people", labelKey: "tabFriends" },
    Notifications: { icon: "notifications", labelKey: "tabAlerts" },
    Settings: { icon: "settings", labelKey: "tabSettings" },
};

// Tabs that should show a red dot while there's something the user hasn't
// seen yet — incoming friend requests and server invites.
const BADGE_COUNT_KEYS = {
    Friends: "pendingFriends",
    Notifications: "pendingInvites",
};

// Poll the server for pending friend requests and invites every 15 seconds.
const BADGE_POLL_MS = 15000;

// Nested stack routes that take over the full screen — the tab bar hides for them
// so it never overlaps the chat input or member list.
const FULLSCREEN_ROUTES = ["Chat", "ServerDetail", "Roles"];

// Custom hook that keeps the badge numbers (friend requests, invites, mentions) up to date
function useBadgeCounts() {

    // Live list of unseen @mentions from the realtime connection
    const { mentions } = usePresence();
    // How many pending friend requests and server invites the user has (drives the red badge dots)
    const [counts, setCounts] = useState({ pendingFriends: 0, pendingInvites: 0 });

    useEffect(() => {
        // `active` guards against updating state after the component unmounts
        let active = true;

        const fetchCounts = async () => {
            // Fetch both counts in parallel, but if either fails just ignore it and keep the last known value
            try {
                const [pending, invites] = await Promise.all([
                    friendshipsApi.pending().catch(() => []),
                    invitesApi.received().catch(() => []),
                ]);
                if (active) {
                    setCounts({ pendingFriends: pending.length, pendingInvites: invites.length });
                }
            } catch {
                // ignore – badges just stay at their last known value
            }
        };

        fetchCounts(); // run once immediately
        const intervalId = setInterval(fetchCounts, BADGE_POLL_MS); // then re-check every 15s
        // Cleanup: stop the timer and ignore late responses when leaving
        return () => {
            active = false;
            clearInterval(intervalId);
        };
    }, []);

    // Unseen @mentions also light up the Notifications tab, on top of invites.
    return { ...counts, pendingInvites: counts.pendingInvites + mentions.length };
}

// Persistent call indicator, shown above the tab dock on every screen
// (including full-screen routes like Chat) so a call stays visible and
// controllable no matter where the user navigates — mirrors the desktop/web
// shell-bar in Frontend/Web/app/shell.html. Shows whichever kind of call is
// active — a server voice channel or a DM call — never both at once, since
// CallContext/VoiceContext enforce that only one can be joined at a time.
function ActiveCallBar() {
    const { colors } = useTheme();
    const voice = useVoice();
    const call = useCall();

    if (voice.currentChannelId) {
        return (
            <View style={[styles.voiceBar, { backgroundColor: colors.bgElevated, borderColor: colors.border }]}>
                <View style={[styles.voiceBarDot, { backgroundColor: colors.online }]} />
                <Ionicons name="volume-high" size={14} color={colors.text} />
                <Text style={[styles.voiceBarLabel, { color: colors.text }]} numberOfLines={1}>
                    {voice.currentChannelName}
                </Text>
                <Pressable onPress={() => voice.setMuted(!voice.isMuted)} style={styles.voiceBarBtn} hitSlop={6}>
                    <Text style={[styles.voiceBarBtnText, { color: colors.textMuted }]}>
                        {voice.isMuted ? "Unmute" : "Mute"}
                    </Text>
                </Pressable>
                <Pressable onPress={() => voice.leaveVoiceChannel()} style={styles.voiceBarBtn} hitSlop={6}>
                    <Text style={[styles.voiceBarBtnText, { color: colors.danger }]}>Leave</Text>
                </Pressable>
            </View>
        );
    }

    if (call.activeCall) {
        return (
            <Pressable
                style={[styles.voiceBar, { backgroundColor: colors.bgElevated, borderColor: colors.border }]}
                onPress={() => navigate("Call")}
            >
                <View style={[styles.voiceBarDot, { backgroundColor: colors.online }]} />
                <Ionicons name="call" size={14} color={colors.text} />
                <Text style={[styles.voiceBarLabel, { color: colors.text }]} numberOfLines={1}>
                    {call.activeCall.title || (call.activeCall.isGroup ? "Group Call" : "Call")}
                </Text>
                <Pressable onPress={() => call.setMuted(!call.isMuted)} style={styles.voiceBarBtn} hitSlop={6}>
                    <Text style={[styles.voiceBarBtnText, { color: colors.textMuted }]}>
                        {call.isMuted ? "Unmute" : "Mute"}
                    </Text>
                </Pressable>
                <Pressable onPress={() => call.endCall()} style={styles.voiceBarBtn} hitSlop={6}>
                    <Text style={[styles.voiceBarBtnText, { color: colors.danger }]}>Leave</Text>
                </Pressable>
            </Pressable>
        );
    }

    return null;
}

// Our custom-drawn bottom tab bar (replaces the default one)
function DockTabBar({ state, navigation }) {
    const { colors } = useTheme(); // current theme colors
    const { t } = useLanguage(); // translation function
    const insets = useSafeAreaInsets(); // safe area (e.g. home indicator) padding
    const badgeCounts = useBadgeCounts(); // numbers for the red dots
    const voice = useVoice();
    const call = useCall();

    // Figure out which screen is currently open, and hide the bar on full-screen ones
    const focusedRoute = state.routes[state.index];
    const nestedRouteName = getFocusedRouteNameFromRoute(focusedRoute);
    const hidden = nestedRouteName && FULLSCREEN_ROUTES.includes(nestedRouteName);
    // A fullscreen route still hides the tab dock, but not the call bar —
    // an active call must stay reachable from Chat/ServerDetail too.
    const wrapHidden = hidden && !voice.currentChannelId && !call.activeCall;

    // Keep the bar mounted and toggle `display` so it reappears instantly when
    // returning from Chat/ServerDetail instead of paying a full remount cost.
    return (
        <View style={[styles.wrap, { paddingBottom: insets.bottom + 10 }, wrapHidden && styles.hidden]}>
            <ActiveCallBar />
            <View style={[styles.dock, { backgroundColor: colors.bgElevated, borderColor: colors.border }, hidden && styles.hidden]}>
                {/* Draw one button for each tab */}
                {state.routes.map((route, index) => {
                    const isFocused = state.index === index; // is this the active tab?
                    const meta = TAB_META[route.name]; // its icon + label
                    const badgeKey = BADGE_COUNT_KEYS[route.name]; // which count belongs to this tab
                    const showBadge = badgeKey && badgeCounts[badgeKey] > 0; // show red dot?
                    const onPress = () => {
                        // Switch to this tab when tapped (unless it's already open)
                        const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
                        if (!isFocused && !event.defaultPrevented) navigation.navigate(route.name);
                    };

                    return (
                        <Pressable key={route.key} onPress={onPress} style={styles.item} hitSlop={6}>
                            <View
                                style={[
                                    styles.iconWrap,
                                    isFocused && { backgroundColor: colors.accentStart + "22" },
                                ]}
                            >
                                <Ionicons
                                    name={isFocused ? meta.icon : `${meta.icon}-outline`}
                                    color={isFocused ? colors.accentEnd : colors.textMuted}
                                    size={21}
                                />
                                {showBadge ? <View style={[styles.badgeDot, { borderColor: colors.bgElevated }]} /> : null}
                            </View>
                            <Text
                                numberOfLines={1}
                                adjustsFontSizeToFit
                                minimumFontScale={0.7}
                                style={[styles.label, { color: isFocused ? colors.text : colors.textMuted }]}
                            >
                                {t(meta.labelKey)}
                            </Text>
                        </Pressable>
                    );
                })}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        paddingHorizontal: 14,
        paddingTop: 6,
        backgroundColor: "transparent",
    },
    hidden: { display: "none" },
    dock: {
        flexDirection: "row",
        borderRadius: 22,
        borderWidth: 1,
        paddingVertical: 8,
        paddingHorizontal: 6,
    },
    item: { flex: 1, alignItems: "center", gap: 3 },
    iconWrap: {
        width: 40,
        height: 30,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
    },
    badgeDot: {
        position: "absolute",
        top: 2,
        right: 6,
        width: 9,
        height: 9,
        borderRadius: 5,
        backgroundColor: "#ff3b30",
        borderWidth: 1.5,
    },
    // width:"100%" + textAlign:"center" gives the Text an actual bounding box
    // to shrink against — without it, alignItems:"center" on the parent lets
    // the Text size to its own content instead of the tab's width, so
    // adjustsFontSizeToFit would never trigger (longer German labels like
    // "Benachrichtigungen" would just overflow instead of shrinking to fit).
    label: { fontSize: 10.5, fontWeight: "600", width: "100%", textAlign: "center" },
    voiceBar: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        borderRadius: 16,
        borderWidth: 1,
        paddingVertical: 8,
        paddingHorizontal: 12,
        marginBottom: 8,
    },
    voiceBarDot: { width: 8, height: 8, borderRadius: 4 },
    voiceBarLabel: { flex: 1, fontSize: 12.5, fontWeight: "700" },
    voiceBarBtn: { paddingHorizontal: 6, paddingVertical: 2 },
    voiceBarBtnText: { fontSize: 11.5, fontWeight: "700" },
});

// Shared header/background styling for the stack screens, based on the theme
function useScreenOptions() {
    const { colors } = useTheme();
    return {
        headerStyle: { backgroundColor: colors.bgTopbar },
        headerTintColor: colors.text,
        headerTitleStyle: { fontFamily: fonts.title, letterSpacing: 0.5 },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.bg },
    };
}

// Messages tab: list of DMs -> tap one to open the Chat screen
function DirectMessagesStack() {
    const screenOptions = useScreenOptions();
    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen name="DirectMessagesList" component={DirectMessagesScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Chat" component={ChatScreen} />
        </Stack.Navigator>
    );
}

// Friends tab: friends list -> can also open a Chat with a friend
function FriendsStack() {
    const screenOptions = useScreenOptions();
    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen name="FriendsList" component={FriendsScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Chat" component={ChatScreen} />
        </Stack.Navigator>
    );
}

// Servers tab: server list -> server detail -> roles or a channel chat
function ServersStack() {
    const screenOptions = useScreenOptions();
    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen name="ServersList" component={ServersScreen} options={{ headerShown: false }} />
            <Stack.Screen name="ServerDetail" component={ServerDetailScreen} />
            <Stack.Screen name="Roles" component={RolesScreen} options={{ title: "Roles" }} />
            <Stack.Screen name="Chat" component={ChatScreen} />
        </Stack.Navigator>
    );
}

// The main tab navigator shown after login — wires every tab to its stack
export default function AppTabs() {
    const screenOptions = useScreenOptions();
    return (
        <Tabs.Navigator
            // Use our custom bar instead of the default one
            tabBar={(props) => <DockTabBar {...props} />}
            screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: screenOptions.contentStyle.backgroundColor } }}
        >
            <Tabs.Screen name="Servers" component={ServersStack} />
            <Tabs.Screen name="Direct Messages" component={DirectMessagesStack} />
            <Tabs.Screen name="Friends" component={FriendsStack} />
            <Tabs.Screen name="Notifications" component={NotificationsScreen} />
            <Tabs.Screen name="Settings" component={SettingsScreen} options={{ headerShown: true, ...screenOptions }} />
        </Tabs.Navigator>
    );
}
