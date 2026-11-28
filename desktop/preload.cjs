const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopApp", {
  startWindowAudio: () => ipcRenderer.invoke("desktop:start-window-audio"),
  stopWindowAudio: (id) => ipcRenderer.send("desktop:stop-window-audio", id),
  onWindowAudio: (callback) => {
    const listener = (_event, id, data) => callback(id, data);
    ipcRenderer.on("desktop:window-audio", listener);
    return () => ipcRenderer.off("desktop:window-audio", listener);
  },
  setBroadcasting: (active) => ipcRenderer.send("desktop:broadcasting", active === true),
  selectSource: (id) => ipcRenderer.send("desktop:source-selected", id),
  cancelSource: () => ipcRenderer.send("desktop:source-selected", null),
  refreshSources: () => ipcRenderer.invoke("desktop:refresh-sources"),
  onSources: (callback) => ipcRenderer.once("desktop:sources", (_event, sources) => callback(sources))
});
