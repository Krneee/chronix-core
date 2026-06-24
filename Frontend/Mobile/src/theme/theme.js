// Ported from Frontend/Windows/app/style.css so Mobile matches the desktop look.
export const colors = {
    bg: "#121218",
    bgTopbar: "#15151d",
    bgSidebar: "#181820",
    bgInput: "#1c1c26",
    border: "#232330",

    text: "#d9dae3",
    textSecondary: "#9a9bab",
    textMuted: "#6f7080",
    textBody: "#c9cad6",

    accentStart: "#7c5cff",
    accentEnd: "#a06bff",

    online: "#3fc66e",
    away: "#f6c343",
    offline: "#5b5f6b",
    danger: "#ff5c5c",
};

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

export function statusColor(status) {
    if (status === 1) return colors.online;
    if (status === 2) return colors.away;
    return colors.offline;
}
