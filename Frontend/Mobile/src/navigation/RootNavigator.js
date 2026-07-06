import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { ActivityIndicator, View } from "react-native";
import { useAuth } from "../auth/AuthContext";
import LoginScreen from "../screens/LoginScreen";
import RegisterScreen from "../screens/RegisterScreen";
import CallScreen from "../screens/CallScreen";
import AppTabs from "./AppTabs";
import { useTheme } from "../theme/ThemeContext";

const Stack = createNativeStackNavigator();

// Decides what to show first: a loading spinner, the login/register screens, or the app
export default function RootNavigator() {
    const { user, isLoading } = useAuth(); // who is logged in, and are we still checking?
    const { colors } = useTheme();

    // While we check if the user is already logged in, show a loading spinner
    if (isLoading) {
        return (
            <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center" }}>
                <ActivityIndicator color={colors.accentStart} />
            </View>
        );
    }

    return (
        <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
            {user ? (
                // Logged in -> show the main app with its tabs
                <>
                    <Stack.Screen name="App" component={AppTabs} />
                    {/* Root-level (not nested in a tab stack) so an incoming DM
                        call can be accepted and shown no matter which tab the
                        user is currently on. */}
                    <Stack.Screen name="Call" component={CallScreen} options={{ presentation: "modal" }} />
                </>
            ) : (
                // Not logged in -> show the login and register screens
                <>
                    <Stack.Screen name="Login" component={LoginScreen} />
                    <Stack.Screen name="Register" component={RegisterScreen} />
                </>
            )}
        </Stack.Navigator>
    );
}
