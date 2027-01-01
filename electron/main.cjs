const { app, BrowserWindow, clipboard, ipcMain, protocol, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Worker } = require('node:worker_threads');

const APP_SCHEME = 'app';
const APP_HOST = 'mychesscoach';

// Register app:// as a standard, secure origin so Dexie/IndexedDB persists cleanly
// in Electron userData and Web Workers (Stockfish) work without file:// origin restrictions.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};

const DIST_DIR = path.join(__dirname, '..', 'dist');

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, async (request) => {
    const reqUrl = new URL(request.url);
    let relPath = decodeURIComponent(reqUrl.pathname || '/');
    if (relPath === '/' || relPath === '') relPath = '/index.html';

    const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
    let fullPath = path.join(DIST_DIR, safePath);

    if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      fullPath = path.join(DIST_DIR, 'index.html');
    }

    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = await fs.promises.readFile(fullPath);

    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache',
      },
    });
  });
}

// Optional Node worker_threads Stockfish IPC fallback (in case renderer runs under file://)
let stockfishNodeWorker = null;

function stopNodeStockfish() {
  if (stockfishNodeWorker) {
    void stockfishNodeWorker.terminate();
    stockfishNodeWorker = null;
  }
}

function registerStockfishIpc() {
  ipcMain.handle('stockfish:start', async (event) => {
    stopNodeStockfish();
    const sfPath = path.join(DIST_DIR, 'stockfish', 'stockfish.js');
    if (!fs.existsSync(sfPath)) {
      return { ok: false, error: `Stockfish dosyası bulunamadı: ${sfPath}` };
    }

    try {
      const bootstrap = `
        const fs = require('node:fs');
        const vm = require('node:vm');
        const { parentPort, workerData } = require('node:worker_threads');
        const code = fs.readFileSync(workerData.sfPath, 'utf8');
        const ctx = {
          console, setTimeout, clearTimeout, setInterval, clearInterval,
          ArrayBuffer, Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array,
          Float32Array, Float64Array, DataView, Math, Date, TextDecoder, TextEncoder, performance,
          importScripts: () => {},
          location: { href: 'http://localhost/stockfish/stockfish.js' },
          postMessage: (m) => parentPort.postMessage(String(m)),
        };
        ctx.self = ctx;
        vm.runInNewContext(code, ctx);
        parentPort.on('message', (cmd) => {
          if (typeof ctx.onmessage === 'function') ctx.onmessage({ data: String(cmd) });
        });
      `;

      stockfishNodeWorker = new Worker(bootstrap, {
        eval: true,
        workerData: { sfPath },
      });

      stockfishNodeWorker.on('message', (line) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send('stockfish:message', String(line));
        }
      });

      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.on('stockfish:send', (_event, cmd) => {
    stockfishNodeWorker?.postMessage(String(cmd));
  });

  ipcMain.on('stockfish:stop', () => {
    stopNodeStockfish();
  });

  ipcMain.handle('clipboard:read-image', () => {
    try {
      const img = clipboard.readImage();
      if (!img || img.isEmpty()) return null;
      const pngBuffer = img.toPNG();
      if (pngBuffer && pngBuffer.length > 0) {
        return `data:image/png;base64,${pngBuffer.toString('base64')}`;
      }
      return img.toDataURL();
    } catch {
      return null;
    }
  });
}

let mainWindow = null;

function resolveAppIcon() {
  const candidates = app.isPackaged
    ? [
        path.join(process.resourcesPath, 'icons', 'icon.ico'),
        path.join(process.resourcesPath, 'icons', 'icon.png'),
      ]
    : [
        path.join(__dirname, '..', 'build', 'icon.ico'),
        path.join(__dirname, '..', 'build', 'icon.png'),
      ];

  return candidates.find((p) => fs.existsSync(p));
}

function createMainWindow() {
  const iconPath = resolveAppIcon();

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 720,
    minHeight: 620,
    title: 'MyChessCoach — Açılış Antrenörü',
    backgroundColor: '#05070d',
    icon: iconPath,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Open external URLs (lichess.org, chess.com, OAuth token page) in the system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const isInternal =
      url.startsWith(`${APP_SCHEME}://${APP_HOST}`) ||
      url.startsWith('http://localhost:') ||
      url.startsWith('http://127.0.0.1:');
    if (!isInternal && /^https?:\/\//i.test(url)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadURL(`${APP_SCHEME}://${APP_HOST}/index.html`);
  }

  mainWindow.on('closed', () => {
    stopNodeStockfish();
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.mychesscoach.app');
  }

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    registerAppProtocol();
    registerStockfishIpc();
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    stopNodeStockfish();
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
