import { PermissionsAndroid, Platform } from "react-native";
import { api } from "../api/api";

// Shared by VoiceContext (server voice channels) and CallContext (DM calls) —
// both need a mic grant and the same TURN credentials before starting a
// WebRTC engine session.

export async function requestMicPermission() {
    if (Platform.OS !== "android") return true;
    try {
        // Skip the request entirely if already granted — request() alone
        // should already no-op in that case, but some OEM permission
        // managers have been reported to re-show the dialog anyway if it's
        // called unconditionally. This doesn't help if the user picked
        // Android's "Only this time" option on the dialog itself, though —
        // that's an OS-level one-time grant that expires on its own and
        // nothing in app code can prevent it from re-prompting.
        const alreadyGranted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
        if (alreadyGranted) return true;

        const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
            title: "Mikrofonzugriff",
            message: "Chronix Core benötigt Zugriff auf dein Mikrofon, um an Anrufen teilzunehmen.",
            buttonPositive: "Erlauben",
            buttonNegative: "Ablehnen",
        });
        return granted === PermissionsAndroid.RESULTS.GRANTED;
    } catch {
        return false;
    }
}

export async function fetchIceServers() {
    try {
        const creds = await api.get("/voice/turn-credentials");
        return [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: creds.urls, username: creds.username, credential: creds.password },
        ];
    } catch {
        return [{ urls: "stun:stun.l.google.com:19302" }];
    }
}
