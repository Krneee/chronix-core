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

const Tabs = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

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

const BADGE_POLL_MS = 15000;

// Nested stack routes that take over the full screen — the tab bar hides for them
// so it never overlaps the chat input or member list.
const FULLSCREEN_ROUTES = ["Chat", "ServerDetail", "Roles"];

function useBadgeCounts() {
    const { mentions } = usePresence();
    const [counts, setCounts] = useState({ pendingFriends: 0, pendingInvites: 0 });

    useEffect(() => {
        let active = true;

        const fetchCounts = async () => {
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

        fetchCounts();
        const intervalId = setInterval(fetchCounts, BADGE_POLL_MS);
        return () => {
            active = false;
            clearInterval(intervalId);
        };
    }, []);

    // Unseen @mentions also light up the Notifications tab, on top of invites.
    return { ...counts, pendingInvites: counts.pendingInvites + mentions.length };
}

function DockTabBar({ state, navigation }) {
    const { colors } = useTheme();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const badgeCounts = useBadgeCounts();

    const focusedRoute = state.routes[state.index];
    const nestedRouteName = getFocusedRouteNameFromRoute(focusedRoute);
    const hidden = nestedRouteName && FULLSCREEN_ROUTES.includes(nestedRouteName);

    // Keep the bar mounted and toggle `display` so it reappears instantly when
    // returning from Chat/ServerDetail instead of paying a full remount cost.
    return (
        <View style={[styles.wrap, { paddingBottom: insets.bottom + 10 }, hidden && styles.hidden]}>
            <View style={[styles.dock, { backgroundColor: colors.bgElevated, borderColor: colors.border }]}>
                {state.routes.map((route, index) => {
                    const isFocused = state.index === index;
                    const meta = TAB_META[route.name];
                    const badgeKey = BADGE_COUNT_KEYS[route.name];
                    const showBadge = badgeKey && badgeCounts[badgeKey] > 0;
                    const onPress = () => {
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
});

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

function DirectMessagesStack() {
    const screenOptions = useScreenOptions();
    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen name="DirectMessagesList" component={DirectMessagesScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Chat" component={ChatScreen} />
        </Stack.Navigator>
    );
}

function FriendsStack() {
    const screenOptions = useScreenOptions();
    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen name="FriendsList" component={FriendsScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Chat" component={ChatScreen} />
        </Stack.Navigator>
    );
}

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

export default function AppTabs() {
    const screenOptions = useScreenOptions();
    return (
        <Tabs.Navigator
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
