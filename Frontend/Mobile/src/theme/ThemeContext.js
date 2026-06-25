import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useContext, useEffect, useState } from "react";
import { DEFAULT_PALETTE_KEY, palettes } from "./theme";

const STORAGE_KEY = "chronix.paletteKey";

const ThemeContext = createContext({
    colors: palettes[DEFAULT_PALETTE_KEY],
    palettes,
    paletteKey: DEFAULT_PALETTE_KEY,
    setPaletteKey: () => {},
});

export function ThemeProvider({ children }) {
    const [paletteKey, setPaletteKeyState] = useState(DEFAULT_PALETTE_KEY);

    useEffect(() => {
        (async () => {
            try {
                const stored = await AsyncStorage.getItem(STORAGE_KEY);
                if (stored && palettes[stored]) setPaletteKeyState(stored);
            } catch {
                // ignore – fall back to default palette
            }
        })();
    }, []);

    const setPaletteKey = (key) => {
        if (!palettes[key]) return;
        setPaletteKeyState(key);
        AsyncStorage.setItem(STORAGE_KEY, key).catch(() => {});
    };

    const value = {
        colors: palettes[paletteKey] || palettes[DEFAULT_PALETTE_KEY],
        palettes,
        paletteKey,
        setPaletteKey,
    };

    return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
    return useContext(ThemeContext);
}
