import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Desk, Page, Place, Press } from '../src/control/desk'
import type { Person } from '../src/control/person'
import { savePeople, saveAbsent } from '../src/control/puppet'
import { Boat } from '../src/entity/boat'
import type { Horse } from '../src/entity/horse'
import { newBeacon } from '../src/beacon/beacon'
import { encode } from '../src/net/codec'
import { Door } from '../src/net/door'
import { readPress } from '../src/net/messages'
import { EMERALD } from '../src/village/trades'
import type { Villager } from '../src/village/villager'
import type { ItemStack } from '../src/items/items'
import { S, open, type World } from './realm'
import { alike, FAST, visit } from './visit'

const it = (item: string, count = 1, more: Partial<ItemStack> = {}): ItemStack => ({ item: `minecraft:${item}`, count, ...more })
const names = (list: readonly (ItemStack | null)[]) => list.map((s) => (s ? `${s.item.slice(10)}*${s.count}` : '')).join()

/** 一个人和他的界面：主人自己点，或者客人隔着线点。每点一下都等到看得见结果 */
interface Hand {
  w: World
  /** 主人那边的这个人 */
  p: Person
  /** 他眼前看到的 */
  seen: Person
  desk: Desk
  press(p: Press): Promise<void>
  click(at: Place, i: number, how?: { right?: boolean; shift?: boolean }): Promise<void>
  wait(n?: number): Promise<void>
}
async function home(o: { mode?: 'survival' | 'creative' } = {}): Promise<Hand> {
  const w = open(o)
  w.me.desk.attach()
  const h: Hand = {
    w, p: w.me, seen: w.me, desk: w.me.desk,
    press: async (p) => (w.me.desk.press(p), w.realm.tick(), undefined),
    click: (at, i, how) => h.press({ do: 'click', at, i, ...how }),
    wait: async (n = 1) => void w.run(n)
  }
  return h
}
async function guest(o: { mode?: 'survival' | 'creative' } = {}): Promise<Hand & { v: Awaited<ReturnType<typeof visit>> }> {
  const v = await visit(o)
  const p = v.his()
  p.teleport(0.5, 0, 0.5)
  p.inventory.slots.fill(null)
  await v.go(2)
  const h = {
    v, w: v.a, p, seen: v.me, desk: v.me.desk,
    press: async (x: Press) => {
      v.me.desk.press(x)
      v.line.pass()
      await v.go(1)
      while (v.b.realm.tick());
    },
    click: (at: Place, i: number, how?: { right?: boolean; shift?: boolean }) => h.press({ do: 'click', at, i, ...how }),
    wait: async (n = 1) => {
      await v.go(n)
      while (v.b.realm.tick());
    }
  }
  return h
}
/** 右键这一格的顶上 */
function use(h: Hand, x: number, y: number, z: number): Promise<void> {
  h.p.aim.target = { x, y, z, nx: 0, ny: 1, nz: 0, distance: 1 } as never
  h.p.work.placeBlock()
  return h.wait()
}

/** 同一件事让主人做一遍、客人做一遍 */
function both(name: string, f: (h: Hand) => Promise<void>, o: { mode?: 'survival' | 'creative' } = {}): void {
  test(`主人自己：${name}`, async () => f(await home(o)))
  test(`来做客的：${name}`, async () => {
    const h = await guest(o)
    await f(h)
    alike(h.v)
    assert.deepEqual(h.seen.inventory.slots, h.p.inventory.slots)
    assert.deepEqual(h.seen.inventory.armor, h.p.inventory.armor)
  })
}

both('背包里合成、穿盔甲、换副手，合上以后手上和格子里的都回背包', async (h) => {
  const { p, desk } = h
  p.inventory.slots[0] = it('oak_log', 3)
  p.inventory.slots[1] = it('iron_helmet')
  p.inventory.slots[2] = it('torch', 5)
  await h.press({ do: 'open' })
  assert.equal(desk.page?.kind, 'inventory')
  assert.equal(desk.page?.title, '背包')
  assert.equal(desk.cells.length, 5)
  await h.click('bag', 0)
  assert.equal(names([h.seen.cursor]), 'oak_log*3')
  await h.click('craft', 0)
  assert.equal(names(desk.cells), 'oak_log*3,,,,oak_planks*4')
  await h.click('made', 0)
  assert.equal(names([h.seen.cursor]), 'oak_planks*4')
  await h.click('craft', 1)
  assert.equal(desk.cells[4], null) // 原木旁边摆木板，配不出东西
  await h.click('craft', 1)
  await h.click('bag', 20)
  await h.click('made', 0, { shift: true })
  assert.equal(names(h.seen.inventory.slots.slice(0, 1)), '')
  assert.equal(h.p.inventory.slots.reduce((n, s) => n + (s?.item === 'minecraft:oak_planks' ? s.count : 0), 0), 12)
  await h.click('bag', 1, { shift: true })
  assert.equal(names(h.seen.inventory.armor), ',,,iron_helmet*1')
  await h.click('armor', 3)
  await h.click('armor', 3)
  assert.equal(h.seen.inventory.armor[3]?.item, 'minecraft:iron_helmet')
  await h.press({ do: 'swap', i: 2 })
  assert.equal(names([h.seen.inventory.offhand]), 'torch*5')
  // 手上一个、格子里一叠，合上都还在
  await h.click('bag', 36, { right: true })
  await h.click('craft', 3)
  await h.click('bag', 36)
  await h.press({ do: 'close' })
  assert.equal(desk.page, null)
  assert.equal(h.seen.cursor, null)
  assert.equal(h.p.inventory.slots.reduce((n, s) => n + (s?.item === 'minecraft:torch' ? s.count : 0), 0), 5)
  assert.equal(h.w.realm.drops.length, 0)
})

both('工作台做镐，走远了自己合上', async (h) => {
  h.w.put(1, 0, 0, 'crafting_table')
  h.p.inventory.slots[0] = it('oak_planks', 3)
  h.p.inventory.slots[1] = it('stick', 2)
  await use(h, 1, 0, 0)
  assert.equal(h.desk.page?.title, '工作台')
  assert.equal(h.desk.cells.length, 10)
  await h.click('bag', 0)
  for (const i of [0, 1, 2]) await h.click('craft', i, { right: true })
  await h.click('bag', 1)
  for (const i of [4, 7]) await h.click('craft', i, { right: true })
  assert.equal(h.desk.cells[9]?.item, 'minecraft:wooden_pickaxe')
  await h.click('made', 0, { shift: true })
  assert.ok(h.seen.inventory.slots.some((s) => s?.item === 'minecraft:wooden_pickaxe'))
  h.p.teleport(12, 0, 0.5)
  await h.wait(2)
  assert.equal(h.desk.page, null)
})

both('大箱子：两半拼在一起，Shift 挪过去，右键拿一半；拆了就合上', async (h) => {
  const { w, desk } = h
  w.put(1, 0, 0, 'chest[facing=north,type=left]')
  w.put(2, 0, 0, 'chest[facing=north,type=right]')
  h.p.inventory.slots[9] = it('stone', 64)
  h.p.inventory.slots[3] = it('dirt', 10)
  await use(h, 1, 0, 0)
  assert.equal(desk.page?.title, '大型箱子')
  assert.equal(desk.cells.length, 54)
  assert.ok(w.t.isOpened(1, 0, 0) && w.t.isOpened(2, 0, 0))
  await h.click('bag', 9, { shift: true })
  await h.click('bag', 3, { right: true })
  await h.click('menu', 53)
  assert.equal(names([desk.cells[0], desk.cells[53], h.seen.inventory.slots[3]]), 'stone*64,dirt*5,dirt*5')
  const half = (x: number) => (w.t.blockEntities.get(x, 0, 0) as { items: (ItemStack | null)[] }).items
  assert.equal(names([half(2)[0], half(1)[26]]), 'stone*64,dirt*5') // 上面 27 格是右边那一半
  w.t.blockEntities.remove(1, 0, 0)
  w.put(1, 0, 0, 'air')
  await h.wait(2)
  assert.equal(desk.page, null)
  assert.ok(!w.t.isOpened(2, 0, 0))
})

both('熔炉：火苗和箭头在走，烧好了拿走给经验', async (h) => {
  const { w, desk } = h
  w.put(1, 0, 0, 'furnace')
  const be = w.t.blockEntities.getOrCreate(1, 0, 0, 'minecraft:furnace') as { litTimeRemaining: number; litTotalTime: number; cookingTimeSpent: number; cookingTotalTime: number; items: (ItemStack | null)[]; used?: Record<string, number> }
  Object.assign(be, { litTimeRemaining: 800, litTotalTime: 1600, cookingTimeSpent: 50, cookingTotalTime: 200 })
  be.items[2] = it('iron_ingot', 8)
  be.used = { 'minecraft:raw_iron': 8 }
  await use(h, 1, 0, 0)
  assert.equal(desk.page?.kind, 'furnace')
  assert.deepEqual(desk.dials, [0.5, 0.25])
  be.cookingTimeSpent = 100
  await h.wait(2)
  assert.equal(desk.dials[1], 0.5)
  await h.click('menu', 2, { shift: true })
  assert.equal(h.seen.inventory.slots.find((s) => s)?.count, 8)
  assert.equal(be.used, undefined)
  await h.wait(40)
  assert.ok(h.seen.xp.total > 0)
})

both('酿造台、木桶、末影箱、潜影盒', async (h) => {
  const { w, desk } = h
  w.put(1, 0, 0, 'brewing_stand')
  w.t.blockEntities.getOrCreate(1, 0, 0, 'minecraft:brewing_stand')
  h.p.inventory.slots[0] = it('blaze_powder', 2)
  await use(h, 1, 0, 0)
  await h.click('bag', 0, { shift: true })
  assert.equal(names(desk.cells), ',,,,blaze_powder*2')
  assert.equal(desk.dials.length, 3)
  await h.press({ do: 'close' })
  w.put(1, 0, 1, 'barrel[facing=up]')
  await use(h, 1, 0, 1)
  assert.equal(w.t.getBlock(1, 0, 1), S('barrel[facing=up,open=true]'))
  await h.press({ do: 'close' })
  assert.equal(w.t.getBlock(1, 0, 1), S('barrel[facing=up,open=false]'))
  w.put(1, 0, 2, 'ender_chest')
  h.p.inventory.slots[0] = it('diamond', 3)
  await use(h, 1, 0, 2)
  assert.equal(desk.page?.title, '末影箱')
  await h.click('bag', 0, { shift: true })
  assert.equal(names(h.p.enderChest.items.slice(0, 1)), 'diamond*3')
  await h.press({ do: 'close' })
  w.put(1, 0, 3, 'shulker_box')
  h.p.inventory.slots[0] = it('white_shulker_box')
  await use(h, 1, 0, 3)
  assert.equal(desk.page?.title, '潜影盒')
  await h.click('bag', 0)
  await h.click('menu', 0)
  assert.equal(h.seen.cursor?.item, 'minecraft:white_shulker_box') // 盒子里不能再放盒子
})

both('附魔台：三个选项看得见，真正会得到什么不说；选了就附上、扣级', async (h) => {
  const { w, desk, p } = h
  w.put(1, 0, 0, 'enchanting_table')
  p.enchantSeed = 7
  p.xp.addLevels(30)
  p.inventory.slots[0] = it('diamond_sword')
  p.inventory.slots[1] = it('lapis_lazuli', 5)
  await use(h, 1, 0, 0)
  assert.deepEqual(desk.page?.options, [null, null, null])
  await h.click('bag', 0, { shift: true })
  await h.click('bag', 1, { shift: true })
  const o = (desk.page as Page).options!
  assert.ok(o[0]?.can && o[0].cost > 0 && o[0].clue)
  assert.ok(o.every((x) => !x || Object.keys(x).sort().join() === 'can,clue,cost'))
  await h.press({ do: 'choose', i: 0 })
  assert.ok(desk.cells[0]?.ench)
  assert.equal(names([desk.cells[1]]), 'lapis_lazuli*4')
  assert.equal(h.seen.xp.level, 29)
  await h.press({ do: 'close' })
  assert.ok(h.seen.inventory.slots.some((s) => s?.ench))
})

both('铁砧改名、砂轮、锻造台', async (h) => {
  const { w, desk, p } = h
  w.put(1, 0, 0, 'chipped_anvil')
  p.xp.addLevels(3)
  p.inventory.slots[0] = it('diamond_sword')
  await use(h, 1, 0, 0)
  await h.click('bag', 0, { shift: true })
  assert.deepEqual(desk.page?.anvil, { cost: 0, dear: false, short: false })
  await h.press({ do: 'rename', name: '小' })
  await h.press({ do: 'rename', name: '小刀' })
  assert.equal(desk.cells[2]?.name, '小刀')
  assert.equal(desk.page?.anvil?.cost, 1)
  await h.press({ do: 'rename', name: '长'.repeat(80) })
  assert.equal(desk.cells[2]?.name?.length, 50)
  await h.press({ do: 'rename', name: '小刀' })
  await h.click('menu', 2, { shift: true })
  assert.equal(h.seen.xp.level, 2)
  assert.equal(h.seen.inventory.slots.find((s) => s)?.name, '小刀')
  await h.press({ do: 'close' })
  p.inventory.slots.fill(null)
  w.put(1, 0, 1, 'grindstone')
  p.inventory.slots[0] = it('iron_sword', 1, { ench: { 'minecraft:sharpness': 2 } })
  await use(h, 1, 0, 1)
  await h.click('bag', 0, { shift: true })
  assert.ok(desk.cells[2] && !desk.cells[2].ench)
  await h.click('menu', 2)
  assert.equal(h.seen.cursor?.item, 'minecraft:iron_sword')
  await h.press({ do: 'close' })
  p.inventory.slots.fill(null)
  w.put(1, 0, 2, 'smithing_table')
  p.inventory.slots.splice(0, 3, it('netherite_upgrade_smithing_template'), it('diamond_pickaxe'), it('netherite_ingot', 2))
  await use(h, 1, 0, 2)
  for (const i of [0, 1, 2]) await h.click('bag', i, { shift: true })
  assert.equal(desk.cells[3]?.item, 'minecraft:netherite_pickaxe')
  await h.click('menu', 3, { shift: true })
  assert.equal(names(desk.cells), ',,netherite_ingot*1,')
})

both('和村民做买卖：挑一条、拿货，走了他就不等了', async (h) => {
  const { w, desk, p } = h
  const m = w.mob<Villager>('villager', 2, 1)
  m.hire('minecraft:farmer', null)
  m.level = 2 // 一级的没有工作方块就不干了
  p.inventory.slots[0] = it(EMERALD.slice(10), 40)
  w.realm.entities.mobs.forEach((o) => ((o as unknown as { noAi: boolean }).noAi = true))
  assert.ok(p.village.use(m))
  await h.wait()
  assert.equal(desk.page?.kind, 'trade')
  assert.equal(desk.page?.title, '农民 - 学徒')
  const { offers } = desk.page!.trade!
  const i = offers.findIndex((o) => o.a.item === EMERALD)
  assert.ok(i >= 0)
  const was = p.inventory.slots.reduce((n, s) => n + (s?.count ?? 0), 0)
  await h.press({ do: 'offer', i })
  assert.equal(desk.page?.trade?.active, i)
  assert.equal(names([desk.cells[2]]), names([offers[i].sell]))
  await h.click('menu', 2)
  assert.equal(names([h.seen.cursor]), names([offers[i].sell]))
  assert.equal(desk.page?.trade?.offers[i].uses, 1)
  await h.press({ do: 'close' })
  assert.equal(m.customer, null)
  assert.equal(p.inventory.slots.reduce((n, s) => n + (s?.count ?? 0), 0), was - offers[i].a.count + offers[i].sell.count)
  // 他死了：摊子收起来
  assert.ok(p.village.use(m))
  await h.wait()
  assert.equal(desk.page?.kind, 'trade')
  m.removed = true
  await h.wait(2)
  assert.equal(desk.page, null)
})

both('信标：挑效果、放一个锭、确定', async (h) => {
  const { w, desk, p } = h
  w.put(1, 0, 0, 'beacon')
  const be = Object.assign(newBeacon(), { levels: 4 })
  w.t.blockEntities.put(1, 0, 0, be)
  p.inventory.slots[0] = it('diamond', 2)
  await use(h, 1, 0, 0)
  assert.deepEqual(desk.page?.beacon, { levels: 4, primary: null, secondary: null, ready: false })
  await h.press({ do: 'effect', effect: 'speed', second: false })
  await h.press({ do: 'effect', effect: 'regeneration', second: true })
  await h.press({ do: 'effect', effect: 'wither', second: false }) // 没有这种
  await h.click('bag', 0, { right: true })
  await h.click('menu', 0)
  assert.equal(desk.page?.beacon?.ready, true)
  await h.press({ do: 'confirm' })
  assert.equal(desk.page, null)
  assert.deepEqual([be.primary, be.secondary], ['speed', 'regeneration'])
})

both('坐着带箱子的船按 E、骑着马按 E', async (h) => {
  const { w, desk, p } = h
  assert.ok(p.vehicles.spawn('oak_chest_boat', 1, 0, 1))
  const boat = w.realm.entities.boats[0] as Boat
  p.inventory.slots[0] = it('apple', 4)
  p.vehicles.ride(boat)
  await h.press({ do: 'open' })
  assert.equal(desk.page?.title, '箱子船')
  await h.click('bag', 0, { shift: true })
  assert.equal(names(boat.items.slice(0, 1)), 'apple*4')
  await h.press({ do: 'close' })
  p.vehicles.leave()
  boat.removed = true
  p.teleport(0.5, 0, 0.5)
  const horse = w.mob<Horse>('donkey', 2, 2)
  horse.tamed = true
  ;(horse as unknown as { putChest(): void }).putChest()
  p.inventory.slots[1] = it('saddle')
  p.vehicles.ride(horse as never)
  await h.press({ do: 'open' })
  assert.deepEqual([desk.page?.kind, desk.page?.wears, desk.cells.length], ['horse', false, 17])
  await h.click('bag', 1, { shift: true })
  assert.ok(horse.saddle)
  assert.equal(desk.cells[0]?.item, 'minecraft:saddle')
})

both('没合上就开了别的：先把手上的还回去；背包满了就扔在地上', async (h) => {
  const { w, desk, p } = h
  w.put(1, 0, 0, 'chest[facing=west,type=right]')
  w.put(1, 0, 1, 'chest[facing=west,type=left]')
  w.put(1, 0, 3, 'anvil')
  p.inventory.slots[0] = it('stone', 7)
  await use(h, 1, 0, 0)
  assert.equal(desk.cells.length, 54) // 朝西的大箱子，另一半在南边
  await h.click('bag', 0)
  p.desk.openStation('anvil', 1, 0, 3)
  await h.wait()
  assert.equal(desk.page?.kind, 'anvil')
  assert.ok(!w.t.isOpened(1, 0, 0))
  assert.equal(names([h.seen.cursor, h.seen.inventory.slots[0]]), ',stone*7')
  await h.click('bag', 0)
  await h.click('menu', 0)
  // 站远了东西才不会马上捡回来
  p.inventory.slots.forEach((_, i) => i < 36 && (p.inventory.slots[i] = it('dirt', 64)))
  await h.press({ do: 'close' })
  assert.equal(names(w.realm.drops.map((d) => d.stack)), 'stone*7')
})

both('多远算远：八格还在，九格就合上；箱子船漂走了、碎了，末影箱没了，也合上', async (h) => {
  const { w, desk, p } = h
  // 眼睛和箱子差不多高：往两边各走 d 格
  for (const [d, on] of [[8, true], [-8, true], [9, false], [-9, false]] as const) {
    w.put(0, 1, 0, 'chest[facing=north,type=single]')
    p.teleport(0.5, 0, 2.5)
    await use(h, 0, 1, 0)
    assert.ok(desk.page)
    p.teleport(d > 0 ? 1 + d : d, 0, 0.5)
    await h.wait()
    assert.equal(!!desk.page, on, `${d} 格`)
    await h.press({ do: 'close' })
  }
  p.teleport(0.5, 0, 0.5)
  w.put(1, 0, 0, 'ender_chest')
  await use(h, 1, 0, 0)
  assert.ok(desk.page)
  w.put(1, 0, 0, 'air')
  await h.wait()
  assert.equal(desk.page, null)
  for (const how of ['漂走', '碎']) {
    p.teleport(0.5, 0, 0.5)
    assert.ok(p.vehicles.spawn('oak_chest_boat', 1.5, 0, 2.5))
    const boat = w.realm.entities.boats.at(-1) as Boat
    p.vehicles.onOpen!(boat)
    await h.wait()
    assert.ok(desk.page)
    if (how === '碎') boat.removed = true
    else p.teleport(1.5, 0, -5.8) // 船边上 7 格多
    await h.wait()
    assert.equal(desk.page, null, how)
    boat.removed = true
  }
})

both('酿造台的进度；附魔台三个选项各是各的；按 F 只换背包里的', async (h) => {
  const { w, desk, p } = h
  w.put(1, 0, 0, 'brewing_stand')
  const be = Object.assign(w.t.blockEntities.getOrCreate(1, 0, 0, 'minecraft:brewing_stand')!, { fuel: 10, brewTime: 100 })
  await use(h, 1, 0, 0)
  assert.deepEqual(desk.dials, [0.5, 0.75, 5])
  Object.assign(be, { brewTime: 1 })
  await h.wait()
  assert.deepEqual(desk.dials, [0.5, Math.fround(1 - 1 / 400), 1])
  Object.assign(be, { brewTime: 0 })
  await h.wait()
  assert.deepEqual(desk.dials, [0.5, 0, 0])
  p.inventory.slots[2] = it('torch')
  await h.press({ do: 'swap', i: 2 }) // 开着箱子之类的不行
  assert.equal(h.seen.inventory.offhand, null)
  await h.press({ do: 'close' })
  await h.press({ do: 'open' })
  for (const i of [-1, 36, 2]) await h.press({ do: 'swap', i })
  assert.equal(names([h.seen.inventory.offhand]), 'torch*1')
  await h.press({ do: 'close' })
  w.put(1, 0, 2, 'enchanting_table')
  for (let x = -1; x <= 3; x++) for (const y of [0, 1]) w.put(x, y, 4, 'bookshelf')
  p.xp.addLevels(40)
  p.inventory.slots[0] = it('diamond_pickaxe')
  await use(h, 1, 0, 2)
  await h.click('bag', 0, { shift: true })
  const inside = (p.desk as unknown as { menu: { options: { cost: number }[] } }).menu.options.map((o) => o.cost)
  assert.equal(new Set(inside).size, 3)
  assert.deepEqual(desk.page?.options?.map((o) => o?.cost), inside)
})

test('随便点几千下：主人自己点和客人隔着线点，每一步都一样；东西不多也不少', async () => {
  const [a, b] = [await home(), await guest()]
  let s = 12345 + Number(process.env.MC_SEED ?? 0)
  const roll = (n: number) => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0
    return (s >>> 8) % n
  }
  const things = [it('oak_planks', 64), it('stick', 30), it('stone', 64), it('iron_helmet'), it('shield'), it('ender_pearl', 9), it('rotten_flesh', 64), it('bucket', 3), it('diamond_sword', 1, { damage: 5 })]
  for (const h of [a, b]) {
    things.forEach((t, i) => (h.p.inventory.slots[i * 4] = { ...t }))
    h.w.put(1, 0, 0, 'chest[facing=north,type=single]')
    h.w.put(1, 0, 1, 'hopper')
    h.w.put(1, 0, 2, 'crafting_table')
    h.w.put(1, 0, 3, 'grindstone')
  }
  // 只数做不出来也做不掉的几样
  const count = (h: Hand) => {
    const all = [...h.p.inventory.slots, ...h.p.inventory.armor, ...h.p.desk.loose, ...[...h.w.t.blockEntities.chunks.values()].flatMap((m) => [...m.values()].flatMap((be) => be.items as (ItemStack | null)[])), ...h.w.realm.drops.map((d) => d.stack)]
    return ['ender_pearl', 'rotten_flesh', 'shield', 'iron_helmet'].map((n) => all.reduce((k, x) => k + (x?.item === `minecraft:${n}` ? x.count : 0), 0))
  }
  let opened = 0
  for (let n = 0; n < 1500; n++) {
    if (!a.p.desk.page || roll(40) === 0) {
      const z = roll(5)
      for (const h of [a, b]) {
        await h.press({ do: 'close' })
        if (z === 4) await h.press({ do: 'open' })
        else await use(h, 1, 0, z)
      }
      opened++
    }
    const at = (['menu', 'bag', 'bag', 'armor', 'craft', 'made'] as const)[roll(6)]
    const p: Press = roll(30) === 0 ? { do: 'swap', i: roll(36) } : { do: 'click', at, i: roll(at === 'bag' ? 37 : at === 'menu' ? 27 : 9), right: roll(3) === 0, shift: roll(5) === 0 }
    for (const h of [a, b]) await h.press(p)
    const what = `第 ${n} 下：${JSON.stringify(p)}`
    assert.deepEqual(b.p.inventory.toJSON(), a.p.inventory.toJSON(), what)
    assert.deepEqual(b.seen.inventory.toJSON(), a.p.inventory.toJSON(), what)
    assert.deepEqual([b.seen.cursor, b.desk.cells, b.desk.page?.kind], [a.p.cursor, a.desk.cells, a.desk.page?.kind], what)
    assert.deepEqual(count(a), [9, 64, 1, 1], what)
  }
  assert.ok(opened > 20)
  assert.equal(a.w.realm.drops.length, 0)
})

test('两个人开着同一个箱子：一个拿走，另一个马上看见；抢同一叠只有一个人拿到；木桶等两个人都合上才盖', async () => {
  const w = open()
  const door = new Door(w.realm, FAST)
  const [x, y] = [await visit({ host: w, door, name: '小红' }), await visit({ host: w, door, name: '小明' })]
  w.put(1, 0, 1, 'barrel[facing=up]')
  ;(w.t.blockEntities.getOrCreate(1, 0, 1, 'minecraft:barrel') as { items: (ItemStack | null)[] }).items[5] = it('diamond', 9)
  const go = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      w.realm.tick()
      for (const v of [x, y]) v.line.pass()
      await null
      await null
      for (const v of [x, y]) while (v.b.realm.tick());
      for (const v of [x, y]) v.line.pass()
    }
  }
  for (const v of [x, y]) {
    v.his().teleport(0.5, 0, 0.5)
    v.his().inventory.slots.fill(null)
    v.his().aim.target = { x: 1, y: 0, z: 1, nx: 0, ny: 1, nz: 0, distance: 1 } as never
    v.his().work.placeBlock()
  }
  await go(2)
  assert.equal(names([x.me.desk.cells[5], y.me.desk.cells[5]]), 'diamond*9,diamond*9')
  assert.notEqual(x.me.desk.page!.id, y.me.desk.page!.id)
  for (const v of [x, y]) v.me.desk.press({ do: 'click', at: 'menu', i: 5 })
  await go(3)
  assert.equal(names([x.me.cursor, y.me.cursor]), 'diamond*9,')
  assert.equal(x.me.desk.cells[5] ?? y.me.desk.cells[5], null)
  x.me.desk.press({ do: 'close' })
  await go(2)
  assert.equal(w.t.getBlock(1, 0, 1), S('barrel[facing=up,open=true]'))
  y.me.desk.press({ do: 'close' })
  await go(2)
  assert.equal(w.t.getBlock(1, 0, 1), S('barrel[facing=up,open=false]'))
  assert.equal(x.his().inventory.slots.find((s) => s)?.count, 9)
})

test('点晚了：箱子已经换成了别的界面，这一下不算', async () => {
  const h = await guest()
  h.w.put(1, 0, 0, 'chest[facing=north,type=single]')
  h.p.inventory.slots[0] = it('stone', 7)
  await use(h, 1, 0, 0)
  const old = h.desk.page!.id
  // 主人那边合上、又翻开背包
  h.p.desk.close()
  h.p.desk.openOwn()
  h.seen.desk.press({ do: 'click', at: 'bag', i: 0 }, old)
  await h.wait(3)
  assert.equal(h.p.cursor, null)
  assert.equal(h.seen.inventory.slots[0]?.count, 7)
})

test('捣乱的消息：不认识的当没说，格子编号乱写、没翻开就点、死了还点，都没事', async () => {
  assert.equal(readPress(null), null)
  assert.equal(readPress({ do: 'explode' }), null)
  assert.equal(readPress({ do: 'click', at: 'wallet', i: 0 }), null)
  assert.equal(readPress({ do: 'rename', name: 5 }), null)
  assert.deepEqual(readPress({ do: 'click', at: 'bag', i: 1.5, right: 'yes' }), { do: 'click', at: 'bag', i: -1, right: false, shift: false })
  const h = await guest()
  const send = (press: unknown, id: unknown = h.p.desk.page?.id ?? 0) => h.v.line.guest.send(encode({ t: 'press', id, press }))
  h.p.inventory.slots[0] = it('stone', 7)
  const before = JSON.stringify(h.p.inventory.toJSON())
  const nasty = () => {
    for (const at of ['menu', 'bag', 'armor', 'craft', 'made'])
      for (const i of [-1, 99, 1e9, 0.5, 'length', '__proto__', null]) {
        if (at === 'made') continue
        for (const shift of [true, false]) send({ do: 'click', at, i, shift })
      }
    for (const p of [{ do: 'choose', i: 0 }, { do: 'offer', i: -1 }, { do: 'swap', i: 36 }, { do: 'swap', i: -5 }, { do: 'confirm' }, { do: 'effect', effect: 'x' }, { do: 'rename', name: 'x' }, 5, [], { do: 'constructor' }]) send(p)
    send({ do: 'click', at: 'bag', i: 0 }, 'x')
  }
  nasty()
  await h.wait(3)
  await h.press({ do: 'open' })
  for (const [x, block] of [[0, ''], [1, 'chest[facing=north,type=single]'], [2, 'anvil'], [3, 'enchanting_table'], [4, 'crafting_table']] as const) {
    if (block) {
      h.w.put(1, 0, x, block)
      await use(h, 1, 0, x)
    }
    assert.ok(h.desk.page)
    for (let k = 0; k < 4; k++) {
      nasty()
      await h.wait(1)
    }
    assert.equal(h.p.desk.page?.id, h.desk.page?.id)
  }
  await h.press({ do: 'close' })
  assert.equal(JSON.stringify(h.p.inventory.toJSON()), before)
  assert.equal(h.v.ended(), '')
  // 一刻点几百下：只听前面几下
  await h.press({ do: 'open' })
  for (let i = 0; i < 300; i++) send({ do: 'click', at: 'bag', i: 0 })
  await h.wait(1)
  assert.ok((h.p.brain as unknown as { presses: unknown[] }).presses.length <= 32)
  await h.wait(3)
  // 死了
  h.p.vitals.hurt('fall', 100)
  await h.wait(2)
  assert.equal(h.desk.page, null)
  send({ do: 'open' })
  await h.wait(2)
  assert.equal(h.p.desk.page, null)
})

test('开着界面的时候死了、走了、存档：手上拿着的一个不少', async () => {
  const load = async () => {
    const h = await guest()
    h.w.put(1, 0, 0, 'anvil')
    h.p.inventory.slots[0] = it('stone', 7)
    h.p.inventory.slots[1] = it('diamond', 2)
    await use(h, 1, 0, 0)
    await h.click('bag', 1)
    await h.click('menu', 0)
    await h.click('bag', 0)
    assert.equal(names([h.p.cursor, ...h.desk.cells.slice(0, 1)]), 'stone*7,diamond*2')
    return h
  }
  const total = (list: readonly (ItemStack | null)[]) => names(list.filter(Boolean).sort((a, b) => a!.item.localeCompare(b!.item)))
  const all = 'diamond*2,stone*7'
  const dead = await load()
  dead.p.vitals.hurt('fall', 100)
  await dead.wait(1)
  assert.equal(total(dead.w.realm.drops.map((d) => d.stack)), all)
  // 正开着的时候存档
  const saved = await load()
  assert.equal(total(saveAbsent(saved.w.realm)[0].inventory!), all)
  assert.equal(savePeople(saved.w.realm).length, 0)
  assert.equal(saved.p.cursor?.count, 7) // 存一下不影响他接着玩
  // 直接断线
  const gone = await load()
  gone.v.line.guest.close()
  await gone.v.go(2)
  assert.equal(total(gone.w.realm.absent.get('小红')!.inventory!), all)
})

test('没有人看着的（/player 叫来的）不翻开；换个人操作，界面跟着走', () => {
  const w = open()
  const p = w.call('小刚', 2, 2)
  w.put(1, 0, 0, 'chest[facing=north,type=single]')
  assert.ok(!p.desk.openContainer(1, 0, 0) && !p.desk.openCrafting(1, 0, 0))
  p.desk.openOwn()
  assert.equal(p.desk.page, null)
  p.desk.attach()
  assert.ok(p.desk.openContainer(1, 0, 0))
  p.cursor = it('stone', 3)
  p.desk.detach()
  assert.equal(p.desk.page, null)
  assert.equal(names(p.inventory.slots.slice(0, 1)), 'stone*3')
  assert.ok(!w.t.isOpened(1, 0, 0))
  assert.ok(!p.desk.openContainer(1, 0, 0) && !p.desk.openStation('anvil', 1, 0, 0))
  assert.equal(p.vehicles.onOpen ?? p.vehicles.onOpenHorse ?? p.village.onOpen, null)
})

test('mod：openScreen 能拦、closeScreen 知道合上了；自己的界面客人也看得见、点得着', async () => {
  const h = await guest()
  const log: string[] = []
  const say = (t: string) => void log.push(t)
  h.w.on('openScreen', ((e: { screen: string; player: { name: string }; cancel(): void }) => (say(`开 ${e.screen} ${e.player.name}`), e.screen === 'crafting_table' && e.cancel())) as never)
  h.w.on('closeScreen', ((e: { screen: string }) => say(`合 ${e.screen}`)) as never)
  h.w.put(1, 0, 0, 'crafting_table')
  await use(h, 1, 0, 0)
  assert.equal(h.desk.page, null)
  await h.press({ do: 'open' })
  await h.press({ do: 'close' })
  assert.deepEqual(log.splice(0), ['开 crafting_table 小红', '开 inventory 小红', '合 inventory'])
  const script = `
    mc.on('useItem', (e) => {
      const m = mc.openMenu(e.player, {
        title: '商店', rows: 2,
        items: { 0: 'bread', 4: { item: 'diamond', count: 3, name: '买' } },
        onClick: (c) => {
          if (c.slot === 4) { e.player.give('diamond', 3); c.menu.set(4, null); c.menu.title = '卖完了' }
          if (c.slot === 0 && c.right) c.menu.close()
          if (c.slot === 1) throw new Error('坏了')
        },
        onClose: () => e.player.message('再来')
      })
      e.player.message(String(m.open) + e.player.screen)
      e.cancel()
    })`
  assert.deepEqual(h.w.host.load([{ manifest: { id: 'shop', name: 'shop', version: '1', script: 'main.js' }, script } as never]), ['shop'])
  const heard: string[] = []
  h.seen.onMessage = (t) => void heard.push(t)
  h.w.chat.length = 0
  const now = () => h.desk.page
  h.p.scripts!.emit('useItem', { item: null })
  await h.wait()
  assert.deepEqual([now()?.kind, now()?.title, names(h.desk.cells)], ['menu', '商店', `bread*1,,,,diamond*3${','.repeat(13)}`])
  await h.click('menu', 0) // 拿不走
  assert.equal(h.p.cursor, null)
  await h.click('menu', 4)
  assert.deepEqual([now()?.title, h.desk.cells[4], names(h.seen.inventory.slots.slice(0, 1))], ['卖完了', null, 'diamond*3'])
  await h.click('bag', 0)
  assert.equal(h.seen.cursor?.count, 3) // 自己的背包照样能理
  await h.click('menu', 1)
  assert.match(h.w.chat.join(), /坏了/)
  await h.click('menu', 0, { right: true })
  assert.equal(h.desk.page, null)
  assert.deepEqual(heard.filter((t) => !t.includes('脚本')), ['truemenu', '再来']) // 只说给他听，主人听不见
  assert.ok(!h.w.chat.includes('再来'))
  assert.throws(() => h.w.host.load([]) && (h.w.host as unknown as { api(m: unknown): { openMenu(p: unknown, o: unknown): void } }).api({ manifest: { id: 'x', name: 'x', version: '1' } }).openMenu({}, {}), /一个玩家/)
})

test('示例 mod「保镖」：客人拿着钟按右键，叫他跟着自己、守在原地、走吧', async () => {
  const h = await guest()
  const manifest = JSON.parse(readFileSync(new URL('../mods/buddy/mod.json', import.meta.url), 'utf8'))
  const script = readFileSync(new URL('../mods/buddy/main.js', import.meta.url), 'utf8')
  assert.deepEqual(h.w.host.load([{ manifest, script } as never]), ['buddy'])
  h.w.host.input('/buddy')
  await h.wait(3)
  const him = () => h.w.realm.everyone.find((p) => p.name === '保镖')
  const follows = () => (him()!.brain as unknown as { follow: Person | null }).follow?.name ?? null
  assert.equal(follows(), '玩家')
  h.p.inventory.slots[0] = it('clock')
  const order = async (i: number) => {
    h.seen.rightTap()
    await h.wait(3)
    assert.equal(h.desk.page?.kind, 'menu')
    await h.click('menu', i)
    await h.wait(2)
    assert.equal(h.desk.page, null)
  }
  await order(0)
  assert.equal(follows(), '小红')
  await order(1)
  assert.equal(follows(), null)
  await order(8)
  assert.equal(him(), undefined)
  assert.ok(!h.w.chat.some((t) => t.includes('脚本出错')))
})

test('客人坐在船上，准星对着一只牛：不出错（v43 起画面会停住）', async () => {
  const h = await guest()
  assert.ok(h.p.vehicles.spawn('oak_boat', 1, 0, 1) && h.p.vehicles.spawn('minecart', 1, 0, -2))
  h.p.vehicles.ride(h.w.realm.entities.boats[0])
  const cow = h.w.mob('cow', 1, 4)
  await h.wait(4)
  const e = h.seen.eyePosition
  h.seen.head.rotation.set(Math.atan2(cow.pos.y + 0.8 - e.y, Math.hypot(cow.pos.x - e.x, cow.pos.z - e.z)), Math.atan2(e.x - cow.pos.x, e.z - cow.pos.z), 0)
  h.seen.aim.update(1)
  assert.equal(h.seen.aim.mobTarget?.kind, 'cow')
})
