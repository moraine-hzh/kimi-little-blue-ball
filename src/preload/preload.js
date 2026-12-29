'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const isTestMode = process.argv.includes('--kimi-pet-test=1');
const api = {
  isTestMode,
  showMenu: () => ipcRenderer.send('menu:show'),
  dragStart: () => ipcRenderer.send('pet:drag-start'),
  dragEnd: () => ipcRenderer.send('pet:drag-end'),
  bubbleRect: (rect) => ipcRenderer.send('pet:bubble-rect', rect),
  wheelResize: (delta) => ipcRenderer.send('pet:wheel-resize', { delta: Number(delta) || 0 }),
  quotaClick: () => ipcRenderer.send('pet:quota-click'),
  ready: () => ipcRenderer.send('pet:renderer-ready'),
  interaction: () => ipcRenderer.send('pet:interaction'),
  logError: (message) => ipcRenderer.send('pet:renderer-error', String(message).slice(0, 500)),
  onSettings: (callback) => subscribe('pet:settings', callback),
  onCommand: (callback) => subscribe('pet:command', callback),
  onGaze: (callback) => subscribe('pet:gaze', callback),
  onFocus: (callback) => subscribe('pet:focus', callback),
  onTheme: (callback) => subscribe('pet:theme', callback),
  onQuota: (callback) => subscribe('pet:quota', callback),
};

if (isTestMode) {
  api.testAction = (action, payload) => ipcRenderer.invoke('test:action', action, payload);
  api.testState = () => ipcRenderer.invoke('test:state');
}
contextBridge.exposeInMainWorld('kimiPet', api);
