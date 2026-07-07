# Theme (Frontend)

Documents the color-theme switcher. File: [theme.js](../app/js/theme.js)
(`window.ChronixTheme`), colors defined in `theme.css` as CSS custom
properties per `data-theme` value, wired up from Settings → App Settings →
Appearance (`settings.js`'s `wireThemeCards()`).

Six palettes, kept in sync with `Frontend/Mobile/src/theme/theme.js`:

| key | label |
|---|---|
| `core` | Chronix Core |
| `violet` (default) | Midnight Violet |
| `ocean` | Deep Ocean |
| `emerald` | Emerald Forest |
| `rose` | Rosé Noir |
| `light` | Daylight |

`theme.js` itself holds no color values — it only ever picks/persists a
`key` and sets `document.documentElement`'s `data-theme` attribute; every
actual color comes from `theme.css`'s `[data-theme="..."] { --var: ...; }`
blocks.

## Avoiding a flash of the wrong theme on load

Before `theme.js` (or even the page's stylesheet) loads, an inline
`<script>` in each page's `<head>` sets `data-theme` synchronously, straight
from `localStorage`:

```html
<script>
    document.documentElement.setAttribute("data-theme", localStorage.getItem("chronix_theme") || "violet");
</script>
<link rel="stylesheet" href="style.css" />
```

This runs *before* the stylesheet is even parsed, so the very first paint
already uses the right palette — `theme.js` loading later doesn't need to
"fix" anything on a normal page load. `theme.js`'s job is exclusively
**live** changes: applying a new theme when the user picks one, without a
reload.

## Changing the theme

```mermaid
sequenceDiagram
    participant User
    participant Settings as settings.js
    participant Theme as theme.js (this frame)
    participant Shell as shell.js
    participant Other as other open frame

    User->>Settings: click a theme card
    Settings->>Theme: ChronixTheme.set("ocean")
    Theme->>Theme: localStorage.setItem("chronix_theme", "ocean")
    Theme->>Theme: applyLocally() — documentElement.dataset.theme = "ocean"
    Theme->>Shell: postMessage({type: "theme-changed", theme: "ocean"})
    Shell->>Other: relay to whichever frame didn't originate the change\n(posting to both main + overlay is harmless — a no-op if already applied)
    Other->>Other: on message → applyLocally("ocean")
```

Same relay mechanism [I18N.md](I18N.md) uses for language — see that doc's
[Changing the language](I18N.md#changing-the-language) section for why the
app relays through `shell.js` via `postMessage` rather than relying on a
`storage` event.

`set()` silently no-ops on an unknown key (not in `KEYS`, derived from
`THEMES`) rather than throwing — the same guard `get()` uses to fall back to
`DEFAULT_THEME` ("violet") if `localStorage` holds a stale/invalid value.

## Settings UI

`wireThemeCards()` in `settings.js` builds one card per entry in
`ChronixTheme.THEMES` (a small color swatch driven by the same `data-theme`
attribute, plus the label), marks whichever matches `ChronixTheme.get()` as
`.active`, and calls `ChronixTheme.set(key)` on click — the settings page
itself never hard-codes the theme list, so a theme added to `THEMES` shows
up in Settings automatically.

## Known gaps

- No "system theme" / OS dark-light-mode following — the six palettes are
  all manually selected, there's no `light`/`dark` auto-detection beyond the
  `light` palette itself being one manual option among the six.
- No per-server or per-conversation theme override — it's a single global
  setting for the whole app.
