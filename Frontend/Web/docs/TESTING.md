# Testing

**There is no automated test suite for the Web app.** There's no `tests/`
directory, no test runner installed, and no `test` script in
[package.json](../app/package.json) (only `dev`, `build`, `preview`). This is
a real gap, not an oversight this doc is glossing over. It's tracked here so
it doesn't get lost.

## What's actually covered today (indirectly)

[Windows' `app/tests/`](../../Windows/docs/TESTING.md) is a Vitest + jsdom
suite with one test file per `js/*.js` module and a 90% coverage floor. Since
almost every file under [Web/app/js](../app/js) is byte-for-byte identical to
its Windows counterpart (see [OVERVIEW.md](OVERVIEW.md)), running Windows'
suite is, today, the closest thing this app has to test coverage. A bug
Windows' tests would catch in `renderer.js`, `directmessages.js`,
`compose.js`, etc. is the same bug here, because it's the same file.

**This only covers what's actually shared.** Two files are genuinely
different in the Web app and are *not* exercised by Windows' tests at all:

- **`js/oauth.js`**: Windows' `tests/oauth.test.js` drives the
  Electron-loopback/embedded-window code path (`window.chronixOAuth`). The
  Web app's file is a different implementation (browser redirect + PKCE,
  `sessionStorage`, `consumeOAuthRedirect()`, see
  [AUTHENTICATION.md](AUTHENTICATION.md)) with no test of its own anywhere.
- **`js/shell.js`**: Windows' `tests/shell.test.js` covers the custom
  titlebar branch (`window.chronixWindow` present). The Web app's file skips
  that whole block; the remaining shared logic (overlay iframe
  show/hide, voice/call bar, `postMessage` routing) happens to be identical
  code, so it's covered by the same test file today, but only because
  nothing has diverged there yet. That's a coincidence of the current code,
  not a guarantee.

## What it would take to close the gap

Given the app has zero JS build/bundling (every script is a plain
`<script src>` that hangs its API off `window`, per
[OVERVIEW.md](OVERVIEW.md#tech-stack)), the same approach Windows uses would
carry over directly:

- Vitest + jsdom, same `module.exports` guard pattern at the bottom of each
  file (already present in every shared file, since they're the same files).
- A dedicated `tests/oauth.test.js` for the redirect/PKCE/`sessionStorage`
  flow. jsdom's `window.crypto.subtle` gap (used by the PKCE code
  challenge) already has a known fix documented in
  [Windows' TESTING.md](../../Windows/docs/TESTING.md#testssetupjs-global-polyfills).
- A dedicated `tests/shell.test.js` case (or a shared fixture toggled by
  presence/absence of `window.chronixWindow`) for the no-titlebar branch.

Nobody has done this yet. This section is a starting point for whoever
picks it up, not a description of work in progress.
