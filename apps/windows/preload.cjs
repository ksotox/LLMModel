// All the game's page can ask of the window. (The page is sandboxed: no files, no Node, no Electron.)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gameWindow', { quit: () => ipcRenderer.send('quit') });
