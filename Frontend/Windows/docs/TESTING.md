# Testing (`app/tests/`)

Unit tests for every renderer-side script in `js/` (Vitest + jsdom). Electron's
main-process code (`main.js`, `preload.js`) is deliberately **not** covered
here — see [Why `main.js`/`preload.js` are excluded](#why-mainjspreloadjs-are-excluded).

## Running

From `Frontend/Windows/app/`:

```bash
npm test          # one-off run (vitest run)
npm run test:watch  # watch mode (vitest)
npm run coverage   # one-off run + coverage report (text + html + json-summary)
```

The coverage command enforces a **90% global threshold** for lines,
statements, functions, and branches (`vitest.config.js`). A run that dips
below any of the four fails with a non-zero exit code, so `npm run coverage`
doubles as a CI-style gate.

## Layout

- `tests/*.test.js` — one file per `js/*.js` module, same base name (e.g.
  `js/compose.js` ↔ `tests/compose.test.js`).
- `tests/setup.js` — global polyfills registered via `vitest.config.js`'s
  `test.setupFiles`, applied before every test file (see below).
- `vitest.config.js` — jsdom environment, coverage provider/thresholds,
  include/exclude globs.

## How a browser-global script becomes testable under Node

Every script in `js/` is written the way it's actually loaded in production:
a plain `<script src="...">` tag, wrapped in an IIFE that hangs its API off
`window` (e.g. `window.ChronixTheme = { get, set, ... }`), with no `import`
or `export` anywhere. To let a Vitest test `require()` that same file and get
its internal functions back, each file ends with a guarded export:

```js
if (typeof module !== "undefined" && module.exports) {
    module.exports = { get, set, THEMES, ... };
}
```

`typeof module !== "undefined"` is `false` in a real browser `<script>` tag,
so this block is inert in production — the `window.ChronixTheme = {...}`
assignment right above it is still what the app actually runs on. Under
Node/Vitest, `module` exists, so the same functions are also returned from
`require("../js/theme.js")`, letting tests call them directly instead of only
poking at `window.ChronixTheme`.

Files that are plain top-level scripts (not wrapped in an IIFE — `shell.js`,
`settings.js`, `voice.js`, `directmessages.js`, `renderer.js`) get the same
`module.exports` block appended at the end instead, exporting internal
functions and, where the module holds private `let`-scoped state (e.g.
`activeConversationId` in `directmessages.js`), a handful of getter
functions/setters (`getActiveConversationId`, `setConversations`, ...) so
tests can read and drive that state without a real page navigation.

### The per-file test loader pattern

Every test file follows the same shape for loading the module under test:

```js
function loadXModule() {
    document.body.innerHTML = "...";       // fixture DOM the script's top-level
                                            // document.getElementById(...) calls expect
    delete window.ChronixX;                // defeat the module's own "already loaded" guard
    const modulePath = require.resolve("../js/x.js");
    delete require.cache[modulePath];      // force a fresh require()
    return require("../js/x.js");
}
```

This is necessary because most IIFE modules start with an early-return guard
(`if (window.ChronixX) return;`), and because jsdom's `window`/`document`
persist across every `it()` block within one test file (unlike a real page
load, nothing resets them between tests) — so each test has to reconstruct
the DOM fixture and re-run the module fresh itself.

**Ordering matters.** The loader helper resets `document.body.innerHTML` and
deletes several `window.*` globals as part of its own setup. Any global a
test wants to inject (`window.heic2any`, `window.ChronixI18n`, a fake
`window.signalR`, an in-test DOM fixture, etc.) must be set **after** calling
the loader, not before — otherwise the loader's own reset silently wipes it
out before the module ever reads it. Several bugs during development traced
back to exactly this ordering (see git history for `compose.test.js` /
`callui.test.js`); the fix is always to move the assignment below the
`loadXModule()` call, or add it as a parameter the loader installs at the
right point (e.g. `loadDmModule({ chronixCompose, chronixSearch, ... })` in
`directmessages.test.js`/`renderer.test.js`, which install those globals
after the loader's resets but before `require()`).

### Modules that auto-run on load

`settings.js`, `voice.js`, `directmessages.js`, and `renderer.js` all kick off
async work unconditionally at the bottom of the file (e.g. `renderer.js` ends
with `renderCurrentUser(); renderDirectMessages(); loadServers();
loadReceivedInvites();`) — this is real production behavior (the page starts
loading its data the moment the script runs), not something to work around.
Each of these files captures that startup work as a promise and exports it
(`getInitPromise: () => __initPromise`), and each test file's loader
`await`s it before returning, so tests see a settled starting state instead
of racing the module's own background fetches. The loaders also clear every
injected mock's call history right after that await, so assertions like
"X was not called" only see what the test itself triggered, not the
module's automatic startup calls.

## `tests/setup.js`: global polyfills

jsdom implements enough of the DOM to run these scripts, but not everything.
Three gaps come up repeatedly enough that they're patched once, globally,
instead of per-test:

1. **`window.location`** — jsdom logs a noisy "Not implemented: navigation"
   warning on every `window.location.href = "..."` assignment. Replaced with
   a plain assignable stub (`{ href: "" }`) so the real code path (and its
   side effects — localStorage writes, `postMessage` calls, ...) stays
   testable without the console noise.
2. **`window.crypto.subtle`** — jsdom's `window.crypto` only implements
   `getRandomValues`, not `SubtleCrypto`. `oauth.js`'s PKCE code-challenge
   hashing needs real SHA-256, so Node's own `webcrypto.subtle` is grafted
   onto `window.crypto` rather than mocking the hash itself.
3. **`HTMLMediaElement.play`/`.pause`** — jsdom doesn't implement media
   playback; stubbed to resolve/no-op so `notifications.js` and `callui.js`
   can exercise their real "play a sound" code paths.

## Notable per-module testing techniques

- **`document.currentScript` faking** (`notifications.js`, `callui.js`) — both
  compute a sound/ringtone URL once at module-load time via
  `new URL("../relative/path", document.currentScript.src)`. Since
  `document.currentScript` is only ever set by a real `<script>` tag
  execution (never under `require()`), tests fake it via
  `Object.defineProperty(document, "currentScript", { value: {...} })`
  immediately before `require()`-ing the module, so the real
  audio-URL/playback branch is exercised instead of always hitting the
  "no URL" fallback.
- **Fake timers** (`vi.useFakeTimers()` / `vi.advanceTimersByTime(ms)` /
  `vi.advanceTimersByTimeAsync(ms)`) drive every debounce/auto-dismiss/idle
  timeout in the app: GIF search debounce, toast auto-dismiss, typing
  indicators (channel and DM), the 5-minute away-on-idle timer, password-panel
  auto-close, and more.
- **WebRTC/SignalR mocking** (`voice.js`, `directmessages.js`, `renderer.js`)
  — a small `FakeRTCPeerConnection` class (tracks, ICE candidates, one-shot
  offer/answer) plus a `makeFakeHub()`/`installSignalR()` pair that captures
  every `hubConnection.on(event, handler)` registration into a
  `hub.__handlers` map, so tests can invoke `hub.__handlers.ReceiveMessage({...})`
  directly to simulate a server push without a real connection.
- **Canvas/Image faking** (`settings.js`, `directmessages.js`, `renderer.js`
  avatar/icon upload) — jsdom doesn't implement `HTMLCanvasElement.getContext`
  or real image decoding, so tests stub `getContext`/`toDataURL` and replace
  `window.Image` with a fake class whose `src` setter synchronously fires
  `onload`, letting the real resize-and-encode pipeline run end to end.
- **XSS-safety assertions** — anywhere user-controlled text (message content,
  display names, search results) reaches the DOM, tests assert it went in via
  `textContent`/DOM node creation, not `innerHTML` — checked by asserting the
  raw markup (`<script>...`) is *not* present in `element.innerHTML` while it
  *is* present verbatim in `element.textContent`.
- **i18n in tests** — rather than loading the real translation dictionaries,
  most test suites install a tiny fake `window.ChronixI18n.t(key, vars)` that
  returns the bare key (optionally with `vars`' values appended). Assertions
  then check for the *key* (e.g. `"error.couldNotRemoveFriend"`) rather than
  real English/German copy, so they don't need the full dictionary and don't
  break when translated strings change wording.

## Why `main.js`/`preload.js` are excluded

Both only run in Electron's main/preload process — `BrowserWindow`, `session`,
`Menu`, `ipcMain`, `contextBridge` — none of which jsdom simulates. Unit
testing them would mean mocking most of Electron's API surface for little
real signal; that's better covered by a manual or Playwright/Spectron-style
end-to-end pass against the packaged app, not a jsdom unit test. They're
excluded from the coverage `include` glob in `vitest.config.js` for this
reason, rather than being counted as untested gaps.
