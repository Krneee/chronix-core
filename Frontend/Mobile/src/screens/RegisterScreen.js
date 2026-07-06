import { useMemo, useState } from "react";
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useAuth } from "../auth/AuthContext";
import { useTheme } from "../theme/ThemeContext";

export default function RegisterScreen({ navigation }) {
    const { colors } = useTheme();
    const styles = useMemo(() => createStyles(colors), [colors]);
    const { register } = useAuth();
    const [username, setUsername] = useState("");
    const [displayName, setDisplayName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);

    const handleRegister = async () => {
        setError("");
        setIsSubmitting(true);
        try {
            await register(username.trim(), displayName.trim(), email.trim(), password);
        } catch (err) {
            setError(err.message || "Registration failed");
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <KeyboardAvoidingView
            style={styles.flex}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
            <ScrollView
                contentContainerStyle={styles.container}
                keyboardShouldPersistTaps="handled"
            >
                <View style={styles.brand}>
                    <Image
                        source={require("../../assets/ChronixCore_V1.jpg")}
                        style={styles.logo}
                        resizeMode="contain"
                    />
                    <Text style={styles.title}>Create account</Text>
                    <Text style={styles.subtitle}>Join the community</Text>
                </View>

                <TextInput
                    style={styles.input}
                    placeholder="Username"
                    placeholderTextColor={colors.textMuted}
                    autoCapitalize="none"
                    value={username}
                    onChangeText={setUsername}
                />
                <TextInput
                    style={styles.input}
                    placeholder="Display name"
                    placeholderTextColor={colors.textMuted}
                    value={displayName}
                    onChangeText={setDisplayName}
                />
                <TextInput
                    style={styles.input}
                    placeholder="Email"
                    placeholderTextColor={colors.textMuted}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    value={email}
                    onChangeText={setEmail}
                />
                <TextInput
                    style={styles.input}
                    placeholder="Password"
                    placeholderTextColor={colors.textMuted}
                    secureTextEntry
                    value={password}
                    onChangeText={setPassword}
                />

                {error ? <Text style={styles.error}>{error}</Text> : null}

                <Pressable onPress={handleRegister} disabled={isSubmitting} style={styles.buttonWrap}>
                    <LinearGradient
                        colors={[colors.accentStart, colors.accentEnd]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 0 }}
                        style={styles.button}
                    >
                        {isSubmitting ? (
                            <ActivityIndicator color="#fff" />
                        ) : (
                            <Text style={styles.buttonText}>Register</Text>
                        )}
                    </LinearGradient>
                </Pressable>

                <Pressable onPress={() => navigation.navigate("Login")}>
                    <Text style={styles.link}>
                        Already have an account? <Text style={styles.linkAccent}>Log in</Text>
                    </Text>
                </Pressable>
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

const createStyles = (colors) => StyleSheet.create({
    flex: { flex: 1, backgroundColor: "#000000" },
    container: { flexGrow: 1, justifyContent: "center", padding: 24, backgroundColor: "#000000" },
    brand: { alignItems: "center", marginBottom: 28 },
    logo: { width: 240, height: 160 },
    title: { fontSize: 22, fontWeight: "700", color: colors.text, letterSpacing: 0.5 },
    subtitle: { color: colors.textMuted, fontSize: 13, marginTop: 2, letterSpacing: 0.3 },
    input: {
        backgroundColor: colors.bgInput,
        color: colors.text,
        borderRadius: 14,
        paddingHorizontal: 16,
        paddingVertical: 14,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: colors.border,
        fontSize: 15,
    },
    buttonWrap: { marginTop: 8, borderRadius: 14, overflow: "hidden" },
    button: { paddingVertical: 15, alignItems: "center" },
    buttonText: { color: "#fff", fontWeight: "700", fontSize: 15, letterSpacing: 0.3 },
    error: { color: colors.danger, marginBottom: 12 },
    link: { color: colors.textSecondary, textAlign: "center", marginTop: 20, fontSize: 14 },
    linkAccent: { color: colors.accentStart, fontWeight: "700" },
});
