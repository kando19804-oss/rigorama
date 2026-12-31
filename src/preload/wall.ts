import { contextBridge, ipcRenderer } from 'electron'
import { CHANNELS, type WallApi } from '../shared/ipc'

const api: WallApi = {
  onScene: (listener) => {
    ipcRenderer.on(CHANNELS.wallScene, (_event, scene) => listener(scene))
    ipcRenderer.send(CHANNELS.wallReady)
  },
  onPcMetrics: (listener) => {
    ipcRenderer.on(CHANNELS.pcMetrics, (_event, metrics) => listener(metrics))
  },
  onProcessUpdate: (listener) => {
    ipcRenderer.on(CHANNELS.processUpdate, (_event, update) => listener(update))
  }
}

contextBridge.exposeInMainWorld('rigorama', api)
