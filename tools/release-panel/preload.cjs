// 预加载脚本：只把发布需要的四个接口暴露给界面，不开放 require 与远程模块。

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('releaser', {
  info: () => ipcRenderer.invoke('release:info'),
  pickRepo: () => ipcRenderer.invoke('repo:pick'),
  reselectRepo: (dir) => ipcRenderer.invoke('repo:reselect', dir),
  preview: (kind) => ipcRenderer.invoke('release:preview', kind),
  start: (payload) => ipcRenderer.invoke('release:start', payload),
  retry: (payload) => ipcRenderer.invoke('release:retry', payload),
  market: () => ipcRenderer.invoke('release:market'),
  cancel: () => ipcRenderer.invoke('release:cancel'),
  onPlan: (handler) => ipcRenderer.on('release:plan', (_event, payload) => handler(payload)),
  onStep: (handler) => ipcRenderer.on('release:step', (_event, payload) => handler(payload)),
  onStepState: (handler) => ipcRenderer.on('release:step-state', (_event, payload) => handler(payload)),
  onLine: (handler) => ipcRenderer.on('release:line', (_event, payload) => handler(payload))
})
