import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { translations } from "./translations";

const DEFAULT_LANGUAGE = "en";

const LanguageContext = createContext({
    language: DEFAULT_LANGUAGE,
    setLanguage: () => {},
    t: (key) => key,
});

export function LanguageProvider({ children }) {
    const { user } = useAuth();
    const [language, setLanguageState] = useState(DEFAULT_LANGUAGE);

    // Same pattern as PresenceContext's notification settings — one saved
    // preference per account, so switching accounts on the same device
    // doesn't leak one user's language choice into another's.
    const languageKey = user?.id ? `chronix_language_${user.id}` : null;

    useEffect(() => {
        if (!languageKey) {
            setLanguageState(DEFAULT_LANGUAGE);
            return;
        }
        (async () => {
            const saved = await AsyncStorage.getItem(languageKey);
            setLanguageState(saved && translations[saved] ? saved : DEFAULT_LANGUAGE);
        })();
    }, [languageKey]);

    const setLanguage = (code) => {
        if (!translations[code]) return;
        setLanguageState(code);
        if (languageKey) AsyncStorage.setItem(languageKey, code).catch(() => {});
    };

    // Looks up `key` in the current language, falling back to English and
    // then the key itself, so a missing/typo'd key never renders blank.
    // `vars` fills in {{placeholders}} — e.g. t("kickBody", { name }) turns
    // "\"{{name}}\" will be removed" into the actual member's name.
    const t = useMemo(() => {
        const dict = translations[language] || translations[DEFAULT_LANGUAGE];
        return (key, vars) => {
            let str = dict[key] ?? translations[DEFAULT_LANGUAGE][key] ?? key;
            if (vars) {
                for (const [k, v] of Object.entries(vars)) {
                    str = str.replaceAll(`{{${k}}}`, v);
                }
            }
            return str;
        };
    }, [language]);

    return (
        <LanguageContext.Provider value={{ language, setLanguage, t }}>
            {children}
        </LanguageContext.Provider>
    );
}

export function useLanguage() {
    return useContext(LanguageContext);
}
