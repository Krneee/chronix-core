const { defineConfig } = require("vitest/config");

module.exports = defineConfig({
    test: {
        environment: "jsdom",
        setupFiles: ["./tests/setup.js"],
        coverage: {
            provider: "v8",
            reporter: ["text", "html", "json-summary"],
            // Report on every file under js/, not just the ones a test happens to
            // require — otherwise untested files would simply be absent from the
            // report instead of dragging the percentage down.
            all: true,
            include: ["js/**/*.js"],
            exclude: ["js/**/*.test.js"],
            // main.js / preload.js (Electron main process + the renderer-side IPC
            // bridge) aren't included in `include` above at all — they only run in
            // Electron's main/preload context (BrowserWindow, session, Menu,
            // contextBridge, ...), not jsdom, so unit-testing them here would mean
            // mocking most of Electron's API surface for little real signal. They're
            // covered by the manual/Playwright end-to-end passes documented in
            // docs/TESTING.md instead.
            thresholds: {
                lines: 90,
                statements: 90,
                functions: 90,
                branches: 90,
            },
        },
    },
});
