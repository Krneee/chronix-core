// Serves the voice-engine page over plain http on localhost, extracted
// live from src/voice/voiceEngineHtml.js (the single source of truth) so
// the served page can never drift from what iOS embeds inline.
//
// Why this exists: Android WebView cannot use getUserMedia from inline
// html (see the ANDROID_VOICE_ENGINE_URL comment in VoiceContext.js) —
// the engine must be served from a real https URL there. For testing:
//
//   1. node scripts/serve-voice-engine.mjs        (serves on :8788)
//   2. npx ngrok http 8788                        (needs your ngrok token)
//   3. paste the https ngrok URL into ANDROID_VOICE_ENGINE_URL
//      in src/voice/VoiceContext.js and reload the app
//
// The page is re-extracted on every request, so edits to
// voiceEngineHtml.js are picked up with a simple app reload — no restart
// of this server needed.

import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = 8788;
const ENGINE_SOURCE = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "voice", "voiceEngineHtml.js");

function extractEngineHtml() {
    const source = readFileSync(ENGINE_SOURCE, "utf8");
    const match = source.match(/<!DOCTYPE html>[\s\S]*<\/html>/);
    if (!match) throw new Error(`Could not find the engine HTML inside ${ENGINE_SOURCE}`);
    return match[0];
}

// Fail fast on startup if the extraction is broken, instead of on first request.
extractEngineHtml();

createServer((req, res) => {
    try {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(extractEngineHtml());
        console.log(`${new Date().toISOString()} served ${req.url} to ${req.socket.remoteAddress}`);
    } catch (err) {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end(String(err));
        console.error(err);
    }
}).listen(PORT, () => {
    console.log(`voice-engine page: http://localhost:${PORT}/`);
    console.log(`next: npx ngrok http ${PORT} — then put the https URL into ANDROID_VOICE_ENGINE_URL (src/voice/VoiceContext.js)`);
});
