import { translations } from "./translations";

describe("translations", () => {
    const languages = Object.keys(translations);

    test("has at least English and German", () => {
        expect(languages).toEqual(expect.arrayContaining(["en", "de"]));
    });

    test.each(languages)("%s has no empty/missing values", (lang) => {
        for (const [key, value] of Object.entries(translations[lang])) {
            expect(typeof value).toBe("string");
            expect(value.length).toBeGreaterThan(0);
        }
    });

    // Every language must expose exactly the same keys as English, otherwise
    // a screen looks fully translated in English but silently falls back to
    // English text for a subset of strings in every other language.
    test.each(languages.filter((l) => l !== "en"))("%s has the same key set as en", (lang) => {
        const enKeys = Object.keys(translations.en).sort();
        const langKeys = Object.keys(translations[lang]).sort();

        const missing = enKeys.filter((k) => !langKeys.includes(k));
        const extra = langKeys.filter((k) => !enKeys.includes(k));

        expect(missing).toEqual([]);
        expect(extra).toEqual([]);
    });

    // {{placeholder}} tokens are filled in via string replacement at runtime
    // (see LanguageContext.t) — if a translation drops or renames a
    // placeholder relative to English, interpolation silently leaves the
    // literal "{{name}}" in the rendered text instead of the real value.
    test.each(languages.filter((l) => l !== "en"))("%s uses the same {{placeholders}} as en", (lang) => {
        const placeholderPattern = /\{\{(\w+)\}\}/g;
        for (const [key, enValue] of Object.entries(translations.en)) {
            const enPlaceholders = [...enValue.matchAll(placeholderPattern)].map((m) => m[1]).sort();
            if (enPlaceholders.length === 0) continue;

            const langValue = translations[lang][key];
            const langPlaceholders = [...(langValue?.matchAll(placeholderPattern) ?? [])].map((m) => m[1]).sort();

            expect({ key, placeholders: langPlaceholders }).toEqual({ key, placeholders: enPlaceholders });
        }
    });
});
