import { NavigationContainer } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import {
    Orbitron_700Bold,
    Orbitron_800ExtraBold,
    Orbitron_900Black,
} from "@expo-google-fonts/orbitron";
import {
    Rajdhani_400Regular,
    Rajdhani_500Medium,
    Rajdhani_600SemiBold,
    Rajdhani_700Bold,
} from "@expo-google-fonts/rajdhani";
import { ActivityIndicator, Text, TextInput, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider } from "./src/auth/AuthContext";
import { LanguageProvider } from "./src/i18n/LanguageContext";
import { PresenceProvider } from "./src/realtime/PresenceContext";
import { VoiceProvider } from "./src/voice/VoiceContext";
import { CallProvider } from "./src/voice/CallContext";
import NotificationToast from "./src/components/NotificationToast";
import IncomingCallOverlay from "./src/components/IncomingCallOverlay";
import { navigationRef } from "./src/navigation/navigationRef";
import RootNavigator from "./src/navigation/RootNavigator";
import { ThemeProvider, useTheme } from "./src/theme/ThemeContext";


let fontPatched = false; // Prevents patching the font multiple times, which can cause issues with text rendering
// This function patches the default font for Text and TextInput components to use Rajdhani_500Medium
function applyDefaultFont() {
    if (fontPatched) return;
    fontPatched = true;
    const base = { fontFamily: "Rajdhani_500Medium" };
    const patch = (Component) => {
        const originalRender = Component.render;
        if (typeof originalRender !== "function") return;
        Component.render = function (...args) { // 
            const element = originalRender.apply(this, args);
            return { ...element, props: { ...element.props, style: [base, element.props.style] } };
        };
    };
    patch(Text); // Patch the Text component
    patch(TextInput); // Patch the TextInput component
}

function ThemedStatusBar() {
    // This component sets the status bar style based on the current theme (light or dark)
    const { colors } = useTheme();
    return <StatusBar style={colors.isDark ? "light" : "dark"} />;
}

export default function App() {
    // Load custom fonts using the useFonts hook from expo-font. The app will wait for the fonts to load before rendering the main content.
    const [fontsLoaded] = useFonts({
        Orbitron_700Bold,
        Orbitron_800ExtraBold,
        Orbitron_900Black,
        Rajdhani_400Regular,
        Rajdhani_500Medium,
        Rajdhani_600SemiBold,
        Rajdhani_700Bold,
    });

    if (!fontsLoaded) {
        // While fonts are loading, display a loading indicator to the user
        return (
            <View style={{ flex: 1, backgroundColor: "#04060b", alignItems: "center", justifyContent: "center" }}>
                <ActivityIndicator color="#3bb4f5" />
            </View>
        );
    }

    applyDefaultFont();

    return (
        <SafeAreaProvider>
            <ThemeProvider>
                <AuthProvider>
                    <LanguageProvider>
                        <PresenceProvider>
                            <VoiceProvider>
                                <CallProvider>
                                    <NavigationContainer ref={navigationRef}>
                                        <RootNavigator />
                                        {/* Sits above every screen so DM/mention toasts show up app-wide */}
                                        <NotificationToast />
                                        {/* Rings app-wide regardless of which screen is open, mirrors callui.js on desktop */}
                                        <IncomingCallOverlay />
                                    </NavigationContainer>
                                    <ThemedStatusBar />
                                </CallProvider>
                            </VoiceProvider>
                        </PresenceProvider>
                    </LanguageProvider>
                </AuthProvider>
            </ThemeProvider>
        </SafeAreaProvider>
    );
}
