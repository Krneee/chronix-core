import { NavigationContainer } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider } from "./src/auth/AuthContext";
import { PresenceProvider } from "./src/realtime/PresenceContext";
import NotificationToast from "./src/components/NotificationToast";
import { navigationRef } from "./src/navigation/navigationRef";
import RootNavigator from "./src/navigation/RootNavigator";
import { ThemeProvider, useTheme } from "./src/theme/ThemeContext";

function ThemedStatusBar() {
    const { colors } = useTheme();
    return <StatusBar style={colors.isDark ? "light" : "dark"} />;
}

export default function App() {
    return (
        <SafeAreaProvider>
            <ThemeProvider>
                <AuthProvider>
                    <PresenceProvider>
                        <NavigationContainer ref={navigationRef}>
                            <RootNavigator />
                            {/* Sits above every screen so DM/mention toasts show up app-wide */}
                            <NotificationToast />
                        </NavigationContainer>
                        <ThemedStatusBar />
                    </PresenceProvider>
                </AuthProvider>
            </ThemeProvider>
        </SafeAreaProvider>
    );
}
