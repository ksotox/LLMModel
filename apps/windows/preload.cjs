// All the game's page can ask of the window. (The page is sandboxed: no files, no Node, no Electron.)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gameWindow', {
  quit: () => ipcRenderer.send('quit'),
  /** { version, update }: this version, and the newer one that installs when the game closes (or null). */
  about: () => ipcRenderer.invoke('about'),
  onUpdate: (fn) => { ipcRenderer.on('update-ready', (_event, version) => fn(String(version))); },
});
