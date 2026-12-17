const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('mistveilDesktop', {
  isDesktop: true,
  platform: process.platform,
  electron: process.versions.electron,
  roomServerUrl: process.env.MISTVEIL_ROOM_SERVER_URL || 'https://xiaolihua.xyz/werewolf',
  magpieUrl: process.env.MAGPIE_GATEWAY_URL || 'http://127.0.0.1:3425',
});
