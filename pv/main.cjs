// 1コマずつ描いて、ffmpegに渡す。使い方: electron pv/main.cjs --from=0 --to=600 --out=a.mp4 か --stills=1,2.5 --out=フォルダー。2本目は --movie=howto、3本目は --movie=city、4本目は --movie=tank、5本目は --movie=wall も付ける
const { app, BrowserWindow, ipcMain } = require('electron')
const { join } = require('node:path')

// 途中でGPUからCPUに切り替わると、光のにじみ方が変わり、つなぎ目が見えるので、初めからCPUで描く
app.commandLine.appendSwitch('disable-accelerated-2d-canvas')
app.setPath('userData', join(__dirname, 'out/profile', String(process.pid)))
ipcMain.on('log', (_event, text) => console.log(text))
ipcMain.on('done', (_event, code) => app.exit(code))
app.whenReady().then(() => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      nodeIntegration: true, // 手元で動画を作るときだけ使う。外のものは読み込まない
      contextIsolation: false,
      backgroundThrottling: false,
      additionalArguments: process.argv.filter((a) => /^--(movie|from|to|out|stills)=/.test(a))
    }
  })
  win.webContents.on('render-process-gone', () => app.exit(1))
  void win.loadFile(join(__dirname, 'out/app/index.html'))
})
