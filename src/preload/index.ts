import { contextBridge, ipcRenderer } from 'electron'
import { CHANNELS, type RigoramaApi } from '../shared/ipc'
import { platformOf } from '../shared/platform'

const api: RigoramaApi = {
  platform: platformOf(process.platform),
  loadSample: () => ipcRenderer.invoke(CHANNELS.loadSample),
  hasConsent: () => ipcRenderer.invoke(CHANNELS.hasConsent),
  giveConsent: () => ipcRenderer.invoke(CHANNELS.giveConsent),
  listTargets: () => ipcRenderer.invoke(CHANNELS.listTargets),
  startScan: (targetId) => ipcRenderer.invoke(CHANNELS.startScan, targetId),
  onScanUpdate: (listener) => {
    ipcRenderer.on(CHANNELS.scanUpdate, (_event, devices) => listener(devices))
  },
  loadSaved: (key) => ipcRenderer.invoke(CHANNELS.loadSaved, key),
  save: (key, saved) => ipcRenderer.invoke(CHANNELS.save, key, saved),
  saveExport: (format, data) => ipcRenderer.invoke(CHANNELS.saveExport, format, data),
  onPcMetrics: (listener) => {
    ipcRenderer.on(CHANNELS.pcMetrics, (_event, metrics) => listener(metrics))
  },
  onDisks: (listener) => {
    ipcRenderer.on(CHANNELS.disks, (_event, disks) => listener(disks))
    ipcRenderer.send(CHANNELS.watchDisks) // 受け取り始める前に届いた分を、もう一度もらう
  },
  onShowPc: (listener) => {
    ipcRenderer.on(CHANNELS.showPc, () => listener())
  },
  startCity: (volumeId, wake) => ipcRenderer.invoke(CHANNELS.startCity, volumeId, wake),
  stopCity: () => ipcRenderer.invoke(CHANNELS.stopCity),
  onCityUpdate: (listener) => {
    ipcRenderer.on(CHANNELS.cityUpdate, (_event, update) => listener(update))
  },
  startProcesses: (place) => ipcRenderer.invoke(CHANNELS.startProcesses, place),
  stopProcesses: () => ipcRenderer.invoke(CHANNELS.stopProcesses),
  onProcessUpdate: (listener) => {
    ipcRenderer.on(CHANNELS.processUpdate, (_event, update) => listener(update))
  },
  describeProcesses: (ids) => ipcRenderer.invoke(CHANNELS.describeProcesses, ids),
  loadCase: () => ipcRenderer.invoke(CHANNELS.loadCase),
  saveCase: (config) => ipcRenderer.invoke(CHANNELS.saveCase, config),
  loadView: () => ipcRenderer.invoke(CHANNELS.loadView),
  saveView: (view) => ipcRenderer.invoke(CHANNELS.saveView, view),
  startSensors: () => ipcRenderer.invoke(CHANNELS.startSensors),
  stopSensors: () => ipcRenderer.invoke(CHANNELS.stopSensors),
  isMeasuring: () => ipcRenderer.invoke(CHANNELS.isMeasuring),
  onSensorsLost: (listener) => {
    ipcRenderer.on(CHANNELS.sensorsLost, () => listener())
  },
  openDriverSite: () => ipcRenderer.invoke(CHANNELS.openDriverSite),
  openProjectSite: () => ipcRenderer.invoke(CHANNELS.openProjectSite),
  getAutoStart: () => ipcRenderer.invoke(CHANNELS.getAutoStart),
  setAutoStart: (on) => ipcRenderer.invoke(CHANNELS.setAutoStart, on),
  loadNotices: () => ipcRenderer.invoke(CHANNELS.loadNotices),
  loadWall: () => ipcRenderer.invoke(CHANNELS.loadWall),
  changeWall: (change) => ipcRenderer.invoke(CHANNELS.changeWall, change),
  onWall: (listener) => {
    ipcRenderer.on(CHANNELS.wallState, (_event, state) => listener(state))
  },
  seeWallFailure: () => ipcRenderer.invoke(CHANNELS.seeWallFailure)
}

contextBridge.exposeInMainWorld('rigorama', api)
