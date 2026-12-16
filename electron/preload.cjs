const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('mistveilDesktop', {
  isDesktop: true,
  platform: process.platform,
  electron: process.versions.electron,
  roomServerUrl: process.env.MISTVEIL_ROOM_SERVER_URL || '',
});
