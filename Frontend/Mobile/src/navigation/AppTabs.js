import { Ionicons } from "@expo/vector-icons";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import DirectMessagesScreen from "../screens/DirectMessagesScreen";
import FriendsScreen from "../screens/FriendsScreen";
import ServersScreen from "../screens/ServersScreen";
import ServerDetailScreen from "../screens/ServerDetailScreen";
import ChatScreen from "../screens/ChatScreen";
import SettingsScreen from "../screens/SettingsScreen";
import { colors } from "../theme/theme";

const Tabs = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const screenOptions = {
    headerStyle: { backgroundColor: colors.bgTopbar },
    headerTintColor: colors.text,
};

function DirectMessagesStack() {
    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen name="DirectMessagesList" component={DirectMessagesScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Chat" component={ChatScreen} />
        </Stack.Navigator>
    );
}

function FriendsStack() {
    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen name="FriendsList" component={FriendsScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Chat" component={ChatScreen} />
        </Stack.Navigator>
    );
}

function ServersStack() {
    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen name="ServersList" component={ServersScreen} options={{ headerShown: false }} />
            <Stack.Screen name="ServerDetail" component={ServerDetailScreen} />
            <Stack.Screen name="Chat" component={ChatScreen} />
        </Stack.Navigator>
    );
}

export default function AppTabs() {
    return (
        <Tabs.Navigator
            screenOptions={({ route }) => ({
                headerShown: false,
                tabBarStyle: { backgroundColor: colors.bgTopbar, borderTopColor: colors.border },
                tabBarActiveTintColor: colors.accentEnd,
                tabBarInactiveTintColor: colors.textMuted,
                tabBarIcon: ({ color, size }) => {
                    const icons = {
                        Servers: "grid-outline",
                        "Direct Messages": "chatbubbles-outline",
                        Friends: "people-outline",
                        Settings: "settings-outline",
                    };
                    return <Ionicons name={icons[route.name]} color={color} size={size} />;
                },
            })}
        >
            <Tabs.Screen name="Servers" component={ServersStack} />
            <Tabs.Screen name="Direct Messages" component={DirectMessagesStack} />
            <Tabs.Screen name="Friends" component={FriendsStack} />
            <Tabs.Screen name="Settings" component={SettingsScreen} options={{ headerShown: true, ...screenOptions }} />
        </Tabs.Navigator>
    );
}
