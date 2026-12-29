import { createSocket, type Socket } from 'node:dgram'

/** 1回のスキャンの間に、1台の機器から受け取る数。 */
const MAX_PACKETS_PER_DEVICE = 500

/** acceptの条件に、数の上限を加える。大量に送りつける機器があっても、重くならないようにする。 */
export function limitPerDevice(accept: (ip: string) => boolean): (ip: string) => boolean {
  const counts = new Map<string, number>()
  return (ip) => {
    if (!accept(ip)) return false
    const count = (counts.get(ip) ?? 0) + 1
    counts.set(ip, count)
    return count <= MAX_PACKETS_PER_DEVICE
  }
}

interface UdpOptions {
  /** 一斉の問い合わせを、何台のルーターまで越えさせるか。 */
  multicastTtl?: number
  /** 打ち切られたら、すぐに閉じる。 */
  signal?: AbortSignal
}

/** 指定したネットワークだけで送受信するソケットを開く。 */
export function openUdp(
  interfaceAddress: string,
  { multicastTtl, signal }: UdpOptions = {}
): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createSocket({ type: 'udp4', signal })
    socket.once('error', reject)
    socket.once('close', () => reject(new Error('開く前に閉じた')))
    socket.bind(0, interfaceAddress, () => {
      try {
        if (multicastTtl !== undefined) {
          socket.setMulticastInterface(interfaceAddress)
          socket.setMulticastTTL(multicastTtl)
        }
      } catch (error) {
        socket.close()
        reject(error)
        return
      }
      socket.off('error', reject)
      socket.on('error', () => {}) // 途中で切断されても、集めた分は使う
      resolve(socket)
    })
  })
}
