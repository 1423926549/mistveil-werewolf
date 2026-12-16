/**
 * 雾隐镇 · 多人桌 — Windows 桌面壳
 * 启动时在本机随机回环端口拉起 server.mjs（静态页面 + 每日本机 Magpie 代理 + 房间 API），
 * 窗口只加载本机 multi.html。联机服务器地址从 MISTVEIL_ROOM_SERVER_URL 或房间页右上角设置。
 */

const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let serverInfo = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const serverPath = path.join(__dirname, '..', 'server.mjs');
      const { startServer } = await import(pathToFileURL(serverPath).href);
      serverInfo = await startServer({ port: 0, host: '127.0.0.1' });
      Menu.setApplicationMenu(null);
      app.setAppUserModelId('com.mistveil.werewolf');
      createWindow(serverInfo.url);
      app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(serverInfo.url); });
    } catch (error) {
      dialog.showErrorBox('雾隐镇启动失败', String(error?.stack || error));
      app.quit();
    }
  });

  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}

function createWindow(localUrl) {
  mainWindow = new BrowserWindow({
    width: 1460,
    height: 960,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: '#07100f',
    title: '雾隐镇 · 多人桌',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(localUrl)) event.preventDefault();
  });
  mainWindow.loadURL(`${localUrl}/multi.html`);
  mainWindow.on('closed', () => { mainWindow = null; });
}
