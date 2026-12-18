'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const allowed = new Set(['vault-unlock','vault-lock','vault-list','vault-reveal','vault-copy','vault-save','vault-remove','vault-fill','vault-offer','navigate','new-tab','activate-tab','close-tab','move-tab','back','forward','reload','bookmark','show-page','window','menu','find','stop-find','zoom','toggle-sidebar','toggle-private','new-window','update-check','update-download','update-install','settings','clear-data','open-download','show-download','delete-bookmark','clear-history','open-external','set-profile','add-profile','extensions','install-extension','layout','overlay','address-suggest','address-pick','site-flyout','site-visibility','ui-auth','ready','reopen-tab','pin-tab','mute-tab','download-control','default-browser','export-bookmarks','set-profile-photo','dismiss-welcome','import-bookmarks','neo-submit','neo-contact-list','neo-gmail-connect','neo-gmail-recheck','neo-gmail-status','neo-connector-resolve','neo-cancel','neo-account','neo-history','neo-messages','neo-model','neo-login','neo-native-auth','sidebar-ready','neo-context-toggle','neo-select-screen']);
contextBridge.exposeInMainWorld('astra', {
  invoke(action, payload = {}) {
    if (!allowed.has(action)) return Promise.reject(new Error('Unknown browser action.'));
    return ipcRenderer.invoke('astra:command', action, payload);
  },
  onState(callback) {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('astra:state', handler);
    return () => ipcRenderer.removeListener('astra:state', handler);
  },
  onCommand(callback) {
    const handler = (_event, command) => callback(command);
    ipcRenderer.on('astra:ui', handler);
    return () => ipcRenderer.removeListener('astra:ui', handler);
  },
  onOverlay(callback) {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('astra:overlay', handler);
    return () => ipcRenderer.removeListener('astra:overlay', handler);
  },
});
