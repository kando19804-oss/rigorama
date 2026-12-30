import { describe, expect, it } from 'vitest'
import { MENU_WIDTH, MenuState } from '../src/renderer/src/menu'

describe('左のメニュー', () => {
  it('広い窓では、開け閉めした状態を覚えさせ、その分だけ図を寄せる', () => {
    const menu = new MenuState(true, true)
    expect([menu.open, menu.room]).toEqual([true, MENU_WIDTH])
    expect(menu.toggle()).toBe(false)
    expect([menu.open, menu.room]).toEqual([false, 0])
    expect(menu.toggle()).toBe(true)
  })

  it('狭い窓では、閉じて始まり、図に重ね、覚えさせない', () => {
    const menu = new MenuState(true, false)
    expect(menu.open).toBe(false)
    expect(menu.dismiss()).toBe(false)
    expect(menu.toggle()).toBeNull()
    expect([menu.open, menu.room]).toEqual([true, 0])
    expect(menu.dismiss()).toBe(true)
    expect(menu.open).toBe(false)
  })

  it('広げると広いときの状態に戻り、狭めると閉じて始まる', () => {
    const menu = new MenuState(false, false)
    menu.toggle()
    menu.setWide(true)
    expect(menu.open).toBe(false)
    menu.toggle()
    menu.setWide(false)
    expect(menu.open).toBe(false)
    menu.setWide(true)
    expect(menu.open).toBe(true)
  })

  it('広い窓では、Escやメニューの中のボタンでは閉じない', () => {
    const menu = new MenuState(true, true)
    expect(menu.dismiss()).toBe(false)
    expect(menu.open).toBe(true)
  })

  it('図の何もない所を押すと閉じ、広い窓ではそれも覚えさせる。もう一度押しても開かない', () => {
    const wide = new MenuState(true, true)
    expect(wide.close()).toBe(false)
    expect(wide.open).toBe(false)
    expect(wide.close()).toBeNull()
    expect(wide.open).toBe(false)

    const narrow = new MenuState(true, false)
    narrow.toggle()
    expect(narrow.close()).toBeNull()
    expect(narrow.open).toBe(false)
  })

  it('編集中は閉じられない。狭い窓で始めた編集の途中で広げても、終わらせるボタンが見える', () => {
    const menu = new MenuState(false, false)
    menu.setEditing(true)
    expect(menu.toggle()).toBeNull()
    menu.setWide(true)
    expect([menu.open, menu.room]).toEqual([true, MENU_WIDTH])
    expect(menu.toggle()).toBeNull()
    expect(menu.close()).toBeNull()
    expect(menu.open).toBe(true)
    menu.setEditing(false)
    expect(menu.open).toBe(false)
  })
})
