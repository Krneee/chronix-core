const { contextBridge, ipcRenderer } = require("electron");

// Runs the system-browser/embedded-window OAuth dance in the main process
// (only it can open a loopback server or a BrowserWindow) and resolves with
// the authorization code once the provider redirects back.
contextBridge.exposeInMainWorld("chronixOAuth", {
    authorize: (provider, clientId, codeChallenge, state) =>
        ipcRenderer.invoke("oauth-authorize", { provider, clientId, codeChallenge, state }),
});
