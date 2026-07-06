const { contextBridge, ipcRenderer } = require("electron");

// Runs the system-browser/embedded-window OAuth dance in the main process
// (only it can open a loopback server or a BrowserWindow) and resolves with
// the authorization code once the provider redirects back.
contextBridge.exposeInMainWorld("chronixOAuth", {
    authorize: (provider, clientId, codeChallenge, state) =>
        ipcRenderer.invoke("oauth-authorize", { provider, clientId, codeChallenge, state }),
});

// Drives the custom titlebar in shell.html — the window is created with
// `frame: false`, so minimize/maximize/close have no native buttons to click.
contextBridge.exposeInMainWorld("chronixWindow", {
    minimize: () => ipcRenderer.send("window-minimize"),
    maximizeToggle: () => ipcRenderer.send("window-maximize-toggle"),
    close: () => ipcRenderer.send("window-close"),
    isMaximized: () => ipcRenderer.invoke("window-is-maximized"),
    onMaximizedChange: (callback) => ipcRenderer.on("window-maximized-changed", (_event, isMaximized) => callback(isMaximized)),
});
