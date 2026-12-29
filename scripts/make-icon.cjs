// アプリのアイコン(build/icon.ico)と、通知領域のアイコン(data/tray*.ico)を描いて書き出す。
// 使い方: npx electron scripts/make-icon.cjs
const { app, BrowserWindow } = require('electron')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')

const SIZES = [256, 128, 64, 48, 32, 24, 16]
/** 通知領域では、画面の拡大率に合わせた大きさが使われる(100%で16、125%で20、150%で24)。 */
const TRAY_SIZES = [48, 40, 32, 28, 24, 20, 16]

/** 通知領域のアイコンに重ねる印。ディスクの欄と同じく、色だけでなく形も変える。 */
const MARKS = {
  caution: '<path d="M178 108L250 244H106Z" fill="#ffd166" stroke="#07151a" stroke-width="16" paint-order="stroke" stroke-linejoin="round"/>',
  bad: '<rect x="128" y="128" width="116" height="116" fill="#ff5a45" stroke="#07151a" stroke-width="16" paint-order="stroke"/>'
}

/** 出入口、有線、無線の3つの階と、光る自分のPC。小さいほど線を太くし、細かい部分を省く。 */
function svg(size, mark = '') {
  const small = size <= 32
  const line = small ? 18 : 8
  const [halfWidth, halfHeight, gap] = small ? [100, 40, 58] : [90, 38, 52]
  const floor = (y, color) =>
    `<path d="M128 ${y - halfHeight}L${128 + halfWidth} ${y}L128 ${y + halfHeight}L${128 - halfWidth} ${y}Z"
      fill="${color}" fill-opacity=".22" stroke="${color}" stroke-width="${line}" stroke-linejoin="round"/>`
  const pc = small
    ? ''
    : `<circle cx="128" cy="128" r="46" fill="url(#glow)"/><circle cx="128" cy="128" r="13" fill="#ffd9d2"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 256 256">
    <defs>
      <radialGradient id="back"><stop offset="0" stop-color="#17434f"/><stop offset="1" stop-color="#07151a"/></radialGradient>
      <radialGradient id="glow"><stop offset="0" stop-color="#ff6a55"/><stop offset="1" stop-color="#ff6a55" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="256" height="256" rx="52" fill="url(#back)"/>
    ${floor(128 + gap, '#ff9678')}${floor(128, '#62def0')}${floor(128 - gap, '#ffffff')}${pc}${mark}
  </svg>`
}

/** PNGをそのまま並べた、ICO形式のファイルにする。 */
function toIco(images) {
  const header = Buffer.alloc(6 + images.length * 16)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = header.length
  images.forEach(({ size, png }, i) => {
    const at = 6 + i * 16
    header.writeUInt8(size % 256, at) // 256は0と書く決まり
    header.writeUInt8(size % 256, at + 1)
    header.writeUInt16LE(1, at + 4)
    header.writeUInt16LE(32, at + 6)
    header.writeUInt32LE(png.length, at + 8)
    header.writeUInt32LE(offset, at + 12)
    offset += png.length
  })
  return Buffer.concat([header, ...images.map((i) => i.png)])
}

process.on('unhandledRejection', (error) => {
  console.error(error)
  app.exit(1)
})

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false })
  await win.loadURL('data:text/html,<meta charset=utf-8>')
  const draw = async (sizes, mark) => {
    const images = []
    for (const size of sizes) {
      const source = `data:image/svg+xml;base64,${Buffer.from(svg(size, mark)).toString('base64')}`
      const url = await win.webContents.executeJavaScript(`(async () => {
        const image = new Image()
        image.src = ${JSON.stringify(source)}
        await image.decode()
        const canvas = Object.assign(document.createElement('canvas'), { width: ${size}, height: ${size} })
        canvas.getContext('2d').drawImage(image, 0, 0)
        return canvas.toDataURL('image/png')
      })()`)
      images.push({ size, png: Buffer.from(url.split(',')[1], 'base64') })
    }
    return images
  }
  const save = (file, images) => writeFileSync(join(__dirname, '..', file), toIco(images))
  const images = await draw(SIZES)
  save('build/icon.ico', images)
  save('data/tray.ico', await draw(TRAY_SIZES))
  for (const [name, mark] of Object.entries(MARKS)) {
    save(`data/tray-${name}.ico`, await draw(TRAY_SIZES, mark))
  }
  if (process.argv[2]) writeFileSync(process.argv[2], images[0].png)
  app.quit()
})
