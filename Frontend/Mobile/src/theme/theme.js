// Theme palettes for the Mobile app. Each palette is a full set of colors so
// that switching the appearance restyles the entire app, not just the nav bar.
// The shared accent gradient is also part of each palette so cards, buttons and
// avatars pick up the active theme.

const base = {
    online: "#3fc66e",
    away: "#f6c343",
    offline: "#5b5f6b",
    danger: "#ff5c5c",
};

export const palettes = {
    core: {
        // Chronix Core brand theme — electric blue gradient on near-black,
        // taken straight from the logo.
        label: "Chronix Core",
        isDark: true,
        bg: "#04060b",
        bgTopbar: "#070a12",
        bgSidebar: "#090d16",
        bgInput: "#0e131d",
        bgElevated: "#111726",
        border: "#182234",
        text: "#e6eef8",
        textSecondary: "#93a6be",
        textMuted: "#5c6f86",
        textBody: "#c6d5e6",
        accentStart: "#3bb4f5",
        accentEnd: "#1667c0",
        ...base,
    },
    violet: {
        label: "Midnight Violet",
        isDark: true,
        bg: "#121218",
        bgTopbar: "#15151d",
        bgSidebar: "#181820",
        bgInput: "#1c1c26",
        bgElevated: "#1e1e2a",
        border: "#232330",
        text: "#d9dae3",
        textSecondary: "#9a9bab",
        textMuted: "#6f7080",
        textBody: "#c9cad6",
        accentStart: "#7c5cff",
        accentEnd: "#a06bff",
        ...base,
    },
    ocean: {
        label: "Deep Ocean",
        isDark: true,
        bg: "#0d141c",
        bgTopbar: "#101a24",
        bgSidebar: "#13202c",
        bgInput: "#172734",
        bgElevated: "#16242f",
        border: "#1f3242",
        text: "#dbe7f2",
        textSecondary: "#8fa6ba",
        textMuted: "#5f7488",
        textBody: "#c3d4e2",
        accentStart: "#2bb6ff",
        accentEnd: "#3f7bff",
        ...base,
    },
    emerald: {
        label: "Emerald Forest",
        isDark: true,
        bg: "#0e1714",
        bgTopbar: "#111d18",
        bgSidebar: "#13231d",
        bgInput: "#172b23",
        bgElevated: "#162a22",
        border: "#1f3a30",
        text: "#dceae3",
        textSecondary: "#8fb0a2",
        textMuted: "#5f7d70",
        textBody: "#c4dad0",
        accentStart: "#1fc98a",
        accentEnd: "#43b86b",
        ...base,
    },
    rose: {
        label: "Rosé Noir",
        isDark: true,
        bg: "#1a1216",
        bgTopbar: "#20151b",
        bgSidebar: "#24171e",
        bgInput: "#2c1c25",
        bgElevated: "#2a1a22",
        border: "#3a2530",
        text: "#f0dde5",
        textSecondary: "#bd97a6",
        textMuted: "#8a6675",
        textBody: "#dcc3cd",
        accentStart: "#ff5c8a",
        accentEnd: "#ff7c5c",
        ...base,
    },
    light: {
        label: "Daylight",
        isDark: false,
        bg: "#f4f5f8",
        bgTopbar: "#ffffff",
        bgSidebar: "#ffffff",
        bgInput: "#eceef3",
        bgElevated: "#ffffff",
        border: "#dfe2ea",
        text: "#1d1f29",
        textSecondary: "#5a5e6e",
        textMuted: "#8a8f9e",
        textBody: "#2c2f3a",
        accentStart: "#7c5cff",
        accentEnd: "#a06bff",
        ...base,
    },
};

export const DEFAULT_PALETTE_KEY = "core";

// Typography. Orbitron is the angular, futuristic display face that echoes the
// "CORE" wordmark in the logo — used for brand marks and titles. Rajdhani is a
// cleaner, slightly condensed techy sans used for everything else so body text
// stays readable while still matching the logo's vibe.
export const fonts = {
    brand: "Orbitron_800ExtraBold",
    brandBlack: "Orbitron_900Black",
    title: "Rajdhani_700Bold",
    semibold: "Rajdhani_600SemiBold",
    medium: "Rajdhani_500Medium",
    body: "Rajdhani_400Regular",
};

// Default colors export so any not-yet-themed module still resolves.
export const colors = palettes[DEFAULT_PALETTE_KEY];

// Same 7-color avatar gradient palette as the `.avatar[data-color]` rules.
export const avatarGradients = [
    ["#7c5cff", "#a06bff"],
    ["#ff6b8b", "#ff9b6b"],
    ["#3fc6c1", "#3f9fc6"],
    ["#6bcb77", "#3fa66b"],
    ["#f6c343", "#f68b43"],
    ["#c66bff", "#6b8bff"],
    ["#8a8f9b", "#5b5f6b"],
];

export function avatarColorFor(colorIndex = 1) {
    const idx = ((colorIndex - 1) % avatarGradients.length + avatarGradients.length) % avatarGradients.length;
    return avatarGradients[idx];
}

// Matches the backend UserStatus enum: 0 Offline, 1 Online, 2 Idle (Away), 3 DoNotDisturb (Busy)
export function statusColor(status, palette = colors) {
    if (status === 1) return palette.online;
    if (status === 2) return palette.away;
    if (status === 3) return palette.danger;
    return palette.offline;
}

// Returns a translation KEY (not display text) — this is a plain utility
// function with no access to useLanguage(), so callers must wrap it:
// t(statusLabel(status)).
export function statusLabel(status) {
    if (status === 1) return "statusOnline";
    if (status === 2) return "statusAway";
    if (status === 3) return "statusBusy";
    return "statusOffline";
}
