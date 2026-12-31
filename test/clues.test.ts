import { describe, expect, it } from 'vitest'
import { followDevices } from '../src/shared/clues'
import { emptySaved, parseSaved, type SavedNetwork } from '../src/shared/saved'

const at = (address: string, ...hostnames: string[]) => ({ id: `ip:${address}`, hostnames })
/** スキャンを何回か続けた後の、保存する内容。 */
const follow = (saved: SavedNetwork, ...scans: ReturnType<typeof at>[][]): SavedNetwork =>
  scans.reduce((kept, devices) => followDevices(kept, devices).saved, saved)

const PHONE = at('10.0.0.5', 'dads-phone.local')
const named = (): SavedNetwork => {
  const saved = follow(emptySaved(), [PHONE, at('10.0.0.6', 'tv.local')])
  return { ...saved, edits: { 'ip:10.0.0.5': { name: '父のスマホ' }, 'ip:10.0.0.9': { parent: 'ip:10.0.0.5' } }, known: ['ip:10.0.0.5'] }
}

describe('IPアドレスで見分けている機器', () => {
  it('IPが変わったら、名前と印と、つながりの相手を、同じ機器に付け直す', () => {
    const { edits, known } = follow(named(), [at('10.0.0.20', 'dads-phone.local')])
    expect(edits).toEqual({ 'ip:10.0.0.20': { name: '父のスマホ' }, 'ip:10.0.0.9': { parent: 'ip:10.0.0.20' } })
    expect(known).toEqual(['ip:10.0.0.20'])
  })

  it('同じIPに別の機器が来たら、名前を付けない。前の機器が戻ったら、また付ける', () => {
    const taken = follow(named(), [at('10.0.0.5', 'guest.local')])
    expect(taken.edits['ip:10.0.0.5']).toBeUndefined()
    expect(taken.known).not.toContain('ip:10.0.0.5')
    const back = follow(taken, [at('10.0.0.5', 'guest.local'), at('10.0.0.30', 'dads-phone.local')])
    expect(back.edits['ip:10.0.0.30']).toEqual({ name: '父のスマホ' })
  })

  it('2台のIPが入れ替わっても、取り違えない', () => {
    const swapped = follow(named(), [at('10.0.0.5', 'tv.local'), at('10.0.0.6', 'dads-phone.local')])
    expect(swapped.edits['ip:10.0.0.6']).toEqual({ name: '父のスマホ' })
    expect(swapped.edits['ip:10.0.0.5']).toBeUndefined()
  })

  it('今回は名乗らなくても、IPが同じなら、同じ機器と見なす', () => {
    const quiet = follow(named(), [at('10.0.0.5')], [PHONE])
    expect(quiet.edits['ip:10.0.0.5']).toEqual({ name: '父のスマホ' })
  })

  it('同じ名前をいくつもの機器が名乗ったり、ありふれた名前だったりすれば、手がかりにしない', () => {
    const { edits } = follow(named(), [at('10.0.0.5'), at('10.0.0.7', 'dads-phone.local'), at('10.0.0.8', 'dads-phone.local')])
    expect(edits['ip:10.0.0.5']).toEqual({ name: '父のスマホ' })
  })

  it('名前の一部しか届かない回が続いても、大文字と小文字が違っても、同じ機器と見なす', () => {
    const nas = (...names: string[]) => [at('10.0.0.5', ...names)]
    const first = follow(emptySaved(), nas('MyNAS', 'nas.local'))
    const saved = { ...first, edits: { 'ip:10.0.0.5': { name: '写真置き場' } } }
    expect(follow(saved, nas('nas.local'), nas('MYNAS')).edits).toEqual(saved.edits)
  })

  it('名乗らない機器に付けた名前と、移ってきた機器の名前を混ぜない', () => {
    const saved = named()
    const taken = follow({ ...saved, edits: { ...saved.edits, 'ip:10.0.0.7': { name: '古い時計' } } }, [at('10.0.0.7', 'dads-phone.local')])
    const { edits } = taken
    expect(edits['ip:10.0.0.7']).toEqual({ name: '父のスマホ' })
    // 名乗らない機器が戻れば、本人が付けた名前も戻る
    const back = follow(taken, [at('10.0.0.7'), at('10.0.0.5', 'dads-phone.local')], [at('10.0.0.7'), at('10.0.0.5', 'dads-phone.local')])
    expect(back.edits).toMatchObject({ 'ip:10.0.0.7': { name: '古い時計' }, 'ip:10.0.0.5': { name: '父のスマホ' } })
  })

  it('つなぐ相手に選んだだけの機器も、追いかける', () => {
    const first = follow(emptySaved(), [at('10.0.0.5', 'hub.local'), at('10.0.0.6', 'pc.local')])
    const saved = { ...first, edits: { 'ip:10.0.0.6': { parent: 'ip:10.0.0.5' } }, known: ['ip:10.0.0.6'] }
    const moved = follow(saved, [at('10.0.0.6', 'pc.local')], [at('10.0.0.6', 'pc.local'), at('10.0.0.9', 'hub.local'), at('10.0.0.5', 'guest.local')])
    expect(moved.edits['ip:10.0.0.6']).toEqual({ parent: 'ip:10.0.0.9' })
  })

  it.each(['iPhone.local', 'iPad-2.local', 'MacBook-Air.local', 'android-1234'])('初めから付いている名前(%s)では、来客の機器に付け替えない', (name) => {
    const first = follow(emptySaved(), [at('10.0.0.5', name)])
    const saved = { ...first, edits: { 'ip:10.0.0.5': { name: '母のスマホ' } } }
    expect(follow(saved, [at('10.0.0.20', name)]).edits).toEqual(saved.edits)
  })

  it('初めから付いている名前しか名乗らない機器が、同じIPに来ても、前の機器の名前を付けない', () => {
    const { edits, known } = follow(named(), [at('10.0.0.5', 'iPhone.local')])
    expect(edits['ip:10.0.0.5']).toBeUndefined()
    expect(known).not.toContain('ip:10.0.0.5')
  })

  it('初めから付いている名前しか名乗らない機器も、同じIPに戻れば、付けた名前が戻る', () => {
    const saved = follow(emptySaved(), [at('10.0.0.7', 'iPhone.local'), PHONE])
    const mother = { ...saved, edits: { 'ip:10.0.0.7': { name: '母のスマホ' } } }
    const taken = follow(mother, [at('10.0.0.7', 'dads-phone.local')])
    expect(taken.edits['ip:10.0.0.7']).toBeUndefined()
    expect(follow(taken, [at('10.0.0.7', 'iPhone.local'), PHONE]).edits).toEqual({ 'ip:10.0.0.7': { name: '母のスマホ' } })
  })

  it('書き方だけが違う名前は、同じ機器と見なす', () => {
    const first = follow(emptySaved(), [at('10.0.0.5', 'photo-nas.lan')])
    const saved = { ...first, edits: { 'ip:10.0.0.5': { name: '写真置き場' } } }
    expect(follow(saved, [at('10.0.0.5', 'PHOTO-NAS')], [at('10.0.0.9', 'photo-nas.local')]).edits).toEqual({ 'ip:10.0.0.9': { name: '写真置き場' } })
  })

  it('いなくなった機器の手がかりは、直したか「知っている」にしたものだけを残す', () => {
    const guests = Array.from({ length: 50 }, (_, i) => [at('10.0.0.40', `guest${i}.local`)])
    expect(follow(named(), ...guests).clues).toEqual({ 'ip:10.0.0.5': ['dads-phone'], 'ip:10.0.0.40': ['guest49'] })
  })

  it('MACアドレスで見分けている機器には、触らない', () => {
    const device = { id: '00:00:5E:00:53:01', hostnames: ['dads-phone.local'] }
    expect(followDevices(emptySaved(), [device])).toEqual({ saved: { ...emptySaved(), clues: {} }, moves: [] })
  })

  it('手がかりは保存でき、前の版で保存した内容も読める', () => {
    const saved = named()
    expect(parseSaved(JSON.parse(JSON.stringify(saved)))).toEqual(saved)
    expect(parseSaved(emptySaved())).toEqual(emptySaved())
    expect(() => parseSaved({ ...emptySaved(), clues: { a: 'b' } })).toThrow()
  })
})

it('IPの変化と出入りをくり返しても、固有の名前を名乗る機器どうしで、付けた名前を取り違えず、見失わない', () => {
  let seed = 1
  const random = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const pick = (count: number): number => Math.floor(random() * count)
  const owners = Array.from({ length: 6 }, (_, i) => `own${i}`)
  const everyone = [...owners, 'iphone', 'silent']
  for (let home = 0; home < 60; home++) {
    let saved = emptySaved()
    const addresses = new Map(everyone.map((who, i) => [who, i]))
    const labelled = new Set<string>()
    for (let scan = 0; scan < 40; scan++) {
      const [who, to] = [everyone[pick(everyone.length)]!, pick(12)]
      const other = [...addresses].find(([, address]) => address === to)
      if (other) addresses.set(other[0], addresses.get(who)!) // 2台が入れ替わる
      addresses.set(who, to)
      const here = everyone.filter(() => random() < 0.85)
      const idOf = (name: string): string => `ip:10.0.0.${addresses.get(name)}`
      saved = followDevices(saved, here.map((name) => ({ id: idOf(name), hostnames: name === 'silent' ? [] : [`${name}.local`] }))).saved
      for (const name of here.filter((one) => owners.includes(one))) {
        const label = saved.edits[idOf(name)]?.name
        if (label && owners.includes(label)) expect(label).toBe(name)
        if (labelled.has(name)) expect(label).toBe(name)
      }
      const chosen = here[pick(here.length)]
      if (!chosen || saved.edits[idOf(chosen)]) continue
      labelled.add(chosen)
      saved = { ...saved, edits: { ...saved.edits, [idOf(chosen)]: { name: chosen } }, known: [...new Set([...saved.known, idOf(chosen)])] }
    }
  }
})
