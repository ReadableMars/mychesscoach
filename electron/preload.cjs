const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('myChessCoachDesktop', {
  isElectron: true,
  stockfish: {
    start: () => ipcRenderer.invoke('stockfish:start'),
    send: (cmd) => ipcRenderer.send('stockfish:send', String(cmd)),
    stop: () => ipcRenderer.send('stockfish:stop'),
    onMessage: (cb) => {
      const listener = (_event, line) => cb(String(line));
      ipcRenderer.on('stockfish:message', listener);
      return () => ipcRenderer.removeListener('stockfish:message', listener);
    },
  },
  clipboard: {
    readImageDataUrl: () => ipcRenderer.invoke('clipboard:read-image'),
  },
});
