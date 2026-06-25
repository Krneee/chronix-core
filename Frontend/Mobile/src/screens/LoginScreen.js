import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useAuth } from "../auth/AuthContext";

export default function LoginScreen({ navigation }) {
    const { login } = useAuth();
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);

    const handleLogin = async () => {
        setError("");
        setIsSubmitting(true);
        try {
            await login(email.trim(), password);
        } catch (err) {
            setError(err.message || "Login failed");
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <View style={styles.container}>
            <Text style={styles.title}>ChronixCore</Text>

            <TextInput
                style={styles.input}
                placeholder="Email"
                placeholderTextColor="#888"
                autoCapitalize="none"
                keyboardType="email-address"
                value={email}
                onChangeText={setEmail}
            />
            <TextInput
                style={styles.input}
                placeholder="Password"
                placeholderTextColor="#888"
                secureTextEntry
                value={password}
                onChangeText={setPassword}
            />

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Pressable style={styles.button} onPress={handleLogin} disabled={isSubmitting}>
                {isSubmitting ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Log in</Text>}
            </Pressable>

            <Pressable onPress={() => navigation.navigate("Register")}>
                <Text style={styles.link}>No account yet? Register</Text>
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, justifyContent: "center", padding: 24, backgroundColor: "#1e1f22" },
    title: { fontSize: 28, fontWeight: "700", color: "#fff", marginBottom: 32, textAlign: "center" },
    input: {
        backgroundColor: "#2b2d31",
        color: "#fff",
        borderRadius: 8,
        paddingHorizontal: 14,
        paddingVertical: 12,
        marginBottom: 12,
    },
    button: { backgroundColor: "#5865f2", borderRadius: 8, paddingVertical: 14, alignItems: "center", marginTop: 8 },
    buttonText: { color: "#fff", fontWeight: "600" },
    error: { color: "#f87171", marginBottom: 12 },
    link: { color: "#a1a1aa", textAlign: "center", marginTop: 16 },
});
