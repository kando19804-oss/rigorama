/** テスト用の機器のJSON。値はすべて架空。 */
export function deviceJson(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'a',
    name: 'ルーター',
    kind: 'router',
    ip: '192.0.2.1',
    layer: 'gateway',
    parent: null,
    confirmed: true,
    link: '',
    position: { x: 0, z: 0 },
    size: { width: 1, height: 1, depth: 1 },
    labelPriority: 1,
    ...overrides
  }
}

export const networkJson = (...devices: unknown[]): unknown => ({ sample: true, devices })
