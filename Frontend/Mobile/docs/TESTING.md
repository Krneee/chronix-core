# Testing (Mobile)

Unit tests for the app's pure-logic modules, run with **Jest** via the
`jest-expo` preset. Unlike the Windows app (Vitest + jsdom with a 90% coverage
gate over every renderer script), the mobile suite deliberately covers only the
**framework-independent logic** — the API wrappers and the translation
dictionaries — not screen/component rendering.

## Running

From `Frontend/Mobile/`:

```bash
npm test        # jest (one-off run)
```

The Jest config is a single line in [package.json](../package.json)
(`"jest": { "preset": "jest-expo" }`) — no custom coverage threshold or CI gate
is wired up.

## What's covered

| Test file | Module under test | Focus |
|---|---|---|
| [dm.test.js](../src/api/dm.test.js) | [api/dm.js](../src/api/dm.js) | conversation resolution + the per-recipient id cache, group create/add/leave, send/clear payload shapes |
| [giphy.test.js](../src/api/giphy.test.js) | [api/giphy.js](../src/api/giphy.js) | `gifToAttachment` rendition fallback + base64/`fileSize` derivation |
| [translations.test.js](../src/i18n/translations.test.js) | [i18n/translations.js](../src/i18n/translations.js) | every language has the same keys + placeholders as English |

## Approach: test the logic, mock the platform

The tested modules are the ones with real branching logic that doesn't need a
rendered component tree. The trick in each case is to mock the one platform
dependency so the module's own logic runs unchanged under Node:

### API wrappers — mock the `fetch` layer

`dm.test.js` mocks `./api` entirely (`api.get/post/put/delete` become
`jest.fn()`), so the test asserts on the **request each wrapper builds** without
any network. This is where the non-obvious logic lives — e.g. that
`openConversation` caches the resolved conversation id per recipient and skips
the second `POST`:

```js
api.post.mockResolvedValueOnce({ id: 42 });
await dmApi.openConversation(7);   // POSTs
await dmApi.openConversation(7);   // cache hit — no second POST
expect(api.post).toHaveBeenCalledTimes(1);
```

### Giphy — mock `expo-file-system`

`giphy.test.js` mocks `expo-file-system` (`downloadAsync`/`readAsStringAsync` →
`jest.fn()`, plus a fake `cacheDirectory` and `EncodingType`), then drives
`gifToAttachment` with fake Giphy `images` objects to prove the
`downsized_medium → downsized → original` rendition preference and that
`fileSize` is derived from the decoded base64 length (4 base64 chars → 3 bytes).

### Translations — a data-integrity guard, no mocks

`translations.test.js` needs no mocks — it treats the dictionaries as data and
enforces three invariants across every language:

1. every value is a non-empty string;
2. every non-English language has **exactly** the same key set as English
   (no missing keys → no silent English fallback for a subset of strings, no
   stray extra keys);
3. every translation uses the **same `{{placeholders}}`** as its English
   counterpart, so runtime interpolation (`LanguageContext.t(key, vars)`) never
   leaves a literal `{{name}}` in the rendered UI.

This is the mobile counterpart to the Windows suite's i18n-key checks, and it's
the main reason a mistyped or forgotten German string is caught before it ships
rather than showing up as mixed-language UI.

## What's intentionally not covered

- **Screens & components** — rendering, navigation, gestures (swipe-to-reply),
  and the SignalR/WebView voice engines aren't unit-tested. They depend on native
  modules (`react-native-webview`, `expo-image-picker`, the SignalR socket) and
  device behavior (mic permissions, WebRTC) that a Node/Jest environment can't
  meaningfully exercise — that's better covered by manual testing on a real
  device/emulator. See [VOICE_AND_CALLS.md](VOICE_AND_CALLS.md) for why the voice
  path in particular is device-dependent.
- **No coverage threshold** — there's no `npm run coverage` gate; the suite is a
  fast correctness check on the logic most likely to break silently (request
  shapes, the id cache, translation parity), not a completeness metric.
