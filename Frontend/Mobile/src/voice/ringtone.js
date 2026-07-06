import { Vibration } from "react-native";
import { createAudioPlayer, setAudioModeAsync } from "expo-audio";

// Same file the Windows app uses (Frontend/Tunes/VoIP Ringtone.mp3), copied
// into assets/ so Metro can bundle it — Expo/Metro only resolves require()
// targets that live inside the project tree.
const RINGTONE_ASSET = require("../../assets/voip-ringtone.mp3");

// Buzz, pause, repeat — matches a typical incoming-call vibration cadence.
const VIBRATION_PATTERN = [0, 700, 500];

let player = null;

// Starts the incoming-call ring: vibration (always) plus the looped ringtone
// (best-effort — if audio setup fails for any reason, the vibration alone
// still signals the ring, so this never throws).
export async function start() {
    Vibration.vibrate(VIBRATION_PATTERN, true);
    try {
        await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: "mixWithOthers" });
        player = createAudioPlayer(RINGTONE_ASSET);
        player.loop = true;
        player.play();
    } catch {
        // Vibration alone is still a usable ring signal.
    }
}

export function stop() {
    Vibration.cancel();
    if (player) {
        try {
            player.pause();
            player.remove();
        } catch {
            // Already released or never finished loading — nothing to clean up.
        }
        player = null;
    }
}
