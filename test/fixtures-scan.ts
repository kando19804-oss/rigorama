import type { ScannedDevice } from '../src/shared/scan-result'

/** スキャンで見つかった機器。値はすべて架空。 */
export function scannedDevice(n: number, overrides: Partial<ScannedDevice> = {}): ScannedDevice {
  const hex = n.toString(16).toUpperCase().padStart(2, '0')
  const mac = `00:00:5E:00:53:${hex}`
  return {
    id: mac,
    ips: [`192.168.50.${n}`],
    mac,
    randomMac: false,
    vendor: null,
    name: null,
    hostnames: [],
    manufacturer: null,
    model: null,
    kind: 'unknown',
    confidence: null,
    evidence: [],
    isGateway: false,
    isSelf: false,
    foundBy: ['arp'],
    foundAt: n / 10,
    ...overrides
  }
}

export const gatewayDevice = scannedDevice(1, { kind: 'router', isGateway: true })
