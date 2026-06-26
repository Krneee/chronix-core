import { NavigationContainer } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider } from "./src/auth/AuthContext";
import RootNavigator from "./src/navigation/RootNavigator";
import { ThemeProvider, useTheme } from "./src/theme/ThemeContext";
import { PresenceProvider } from "./src/realtime/PresenceContext";

function ThemedStatusBar() {
    const { colors } = useTheme();
    return <StatusBar style={colors.isDark ? "light" : "dark"} />;
}

export default function App() {
    return (
        <SafeAreaProvider>
            <ThemeProvider>
                <PresenceProvider>
                    <AuthProvider>
                        <NavigationContainer>
                            <RootNavigator />
                        </NavigationContainer>
                        <ThemedStatusBar />
                    </AuthProvider>
                </PresenceProvider>
            </ThemeProvider>
        </SafeAreaProvider>
    );
}
