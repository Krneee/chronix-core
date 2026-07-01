const { app, BrowserWindow, session } = require("electron");
const path = require("path");

function createWindow() {
    const win = new BrowserWindow({
        width: 1200,
        height: 800,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
        },
    });

    win.loadFile("shell.html");
}

app.whenReady().then(() => {
    // Chromium checks multiple internal permission names (media, microphone, audioCapture, …)
    // when resolving getUserMedia in subframes. Returning false for any unknown name aborts
    // the whole check, so we grant all permissions for this local desktop app.
    session.defaultSession.setPermissionCheckHandler(() => true);
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(true));
    createWindow();
});