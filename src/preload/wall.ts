import { contextBridge, ipcRenderer } from 'electron'
import { CHANNELS, type WallApi } from '../shared/ipc'
import { platformOf } from '../shared/platform'

const api: WallApi = {
  platform: platformOf(process.platform),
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
