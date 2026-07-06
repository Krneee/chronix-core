import { defineConfig } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { resolve } from "path";

export default defineConfig({
    server: { port: 5500 },
    plugins: [
        // signalr.min.js is loaded as a classic (non-module) <script> because
        // settings.js runs an IIFE that touches `signalR` synchronously at parse
        // time - a deferred ES module import would race it. Copy the browser
        // bundle out of node_modules so it can still be a plain <script src>.
        viteStaticCopy({
            targets: [
                { src: "node_modules/@microsoft/signalr/dist/browser/signalr.min.js", dest: "vendor" },
                // Same reasoning as signalr above - compose.js's HEIC->JPEG
                // attachment conversion loads this as a plain <script src>.
                { src: "node_modules/heic2any/dist/heic2any.min.js", dest: "vendor" },
                // All app scripts are plain (non-module) <script src> tags for the same
                // reason as signalr above - Vite doesn't bundle those, so without this
                // they'd be silently missing from `dist/` (the build succeeds either way).
                { src: "js/*.js", dest: "js" },
            ],
        }),
    ],
    build: {
        rollupOptions: {
            input: {
                shell: resolve(__dirname, "shell.html"),
                main: resolve(__dirname, "index.html"),
                login: resolve(__dirname, "html/login/login.html"),
                register: resolve(__dirname, "html/register/register.html"),
                settings: resolve(__dirname, "html/settings/settings.html"),
                directmessages: resolve(__dirname, "html/directmessages/directmessages.html"),
            },
        },
    },
});
