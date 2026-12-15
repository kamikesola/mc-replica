/**
 * v10.3：箱子、木桶、熔炉。
 *
 *   箱子的放法、拼大箱子（原版 ChestBlock.getStateForPlacement / updateShape）
 *   大箱子两半的顺序、Shift + 点（原版 ChestMenu / AbstractFurnaceMenu.quickMoveStack、moveItemStackTo）
 *   熔炉每 tick 的结果：和原版服务端实际跑出来的逐 tick 对照（tests/fixtures/furnace10.3.json，tools/vanilla/make-furnace-fixture.py）
 *   方块实体的存档、读原版存档的 NBT
 */
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { test } from 'node:test'
import { BLOCK_BY_NAME, BlockType, propOf } from '../src/terrain/blocks'
import { chestPartnerDir, Dir, neighborUpdates, placement, type PlaceContext } from '../src/terrain/placement'
import { ContainerMenu, createBlockEntity, furnaceInputChanged, furnaceTick, moveItemStackTo, type ChestEntity, type FurnaceEntity } from '../src/items/containers'
import { cookingRecipe, fuelTicks, smeltingStats } from '../src/items/smelting'
import { BlockEntities, blockEntityFromNbt } from '../src/terrain/blockEntities'
import { MemoryStore } from '../src/save/store'
import { WorldSave } from '../src/save/WorldSave'

// ---------------------------------------------------------------- 一个小世界：地面 y=0 是石头，其余是空气
function world() {
  const m = new Map<string, number>()
  const k = (x: number, y: number, z: number) => `${x},${y},${z}`
  const w = {
    get: (x: number, y: number, z: number) => m.get(k(x, y, z)) ?? (y === 0 ? BLOCK_BY_NAME['minecraft:stone'] : BlockType.air),
    set: (x: number, y: number, z: number, s: number) => void m.set(k(x, y, z), s)
  }
  /** 像 Control.placeBlock 那样放：算状态、写进去、通知邻居 */
  const place = (name: string, x: number, z: number, yaw: number, opts: Partial<PlaceContext> = {}) => {
    const r = placement(w, { block: BLOCK_BY_NAME[name], clicked: [x, 0, z], face: Dir.up, hit: [x + 0.5, 1, z + 0.5], yaw, pitch: 0, ...opts })
    assert.ok(r, `${name} 放不下`)
    for (const [px, py, pz, s] of r) {
      w.set(px, py, pz, s)
      neighborUpdates(w, w.set, px, py, pz)
    }
  }
  return { w, place }
}

// 我们的 yaw：0 朝北（-z），逆时针增加。yaw = 0 → 玩家朝北，箱子脸朝南（朝玩家）
const NORTH = 0

test('箱子：两个并排、朝向一样 → 拼成大箱子（原版：type=left 的另一半在 facing 顺时针那边）', () => {
  const { w, place } = world()
  place('minecraft:chest', 0, 0, NORTH)
  const a0 = w.get(0, 1, 0)
  assert.equal(propOf(a0, 'facing'), 'south')
  assert.equal(propOf(a0, 'type'), 'single')
  // 第二个放在东边（+x）：新箱子 facing=south，顺时针是 west，西边正好是第一个 → 新的是 left，第一个变成 right
  place('minecraft:chest', 1, 0, NORTH)
  const a = w.get(0, 1, 0)
  const b = w.get(1, 1, 0)
  assert.equal(propOf(b, 'type'), 'left')
  assert.equal(propOf(a, 'type'), 'right')
  assert.equal(chestPartnerDir(b), Dir.west)
  assert.equal(chestPartnerDir(a), Dir.east)
})

test('箱子：按着 Shift 放不拼；朝向不一样不拼；第三个不会再拼', () => {
  const { w, place } = world()
  place('minecraft:chest', 0, 0, NORTH)
  place('minecraft:chest', 1, 0, NORTH, { sneaking: true })
  assert.equal(propOf(w.get(0, 1, 0), 'type'), 'single')
  assert.equal(propOf(w.get(1, 1, 0), 'type'), 'single')
  // 朝向不一样：玩家朝东放（脸朝西）
  place('minecraft:chest', 0, 1, -Math.PI / 2)
  assert.equal(propOf(w.get(0, 1, 1), 'facing'), 'west')
  assert.equal(propOf(w.get(0, 1, 1), 'type'), 'single')
  // 已经拼好的旁边再放：只能和单个的拼
  const { w: w2, place: p2 } = world()
  p2('minecraft:chest', 0, 0, NORTH)
  p2('minecraft:chest', 1, 0, NORTH)
  p2('minecraft:chest', 2, 0, NORTH)
  assert.equal(propOf(w2.get(2, 1, 0), 'type'), 'single')
  // 箱子和陷阱箱不拼
  const { w: w3, place: p3 } = world()
  p3('minecraft:chest', 0, 0, NORTH)
  p3('minecraft:trapped_chest', 1, 0, NORTH)
  assert.equal(propOf(w3.get(1, 1, 0), 'type'), 'single')
})

test('箱子：按着 Shift 点另一个箱子的侧面 → 强行和它拼，朝向跟它', () => {
  const { w, place } = world()
  place('minecraft:chest', 0, 0, NORTH) // 脸朝南
  // 站在东边朝西看，按着 Shift 点它的东侧面：新箱子在 (1, 1, 0)，跟着它脸朝南
  const r = placement(w, { block: BLOCK_BY_NAME['minecraft:chest'], clicked: [0, 1, 0], face: Dir.east, hit: [1, 1.5, 0.5], yaw: Math.PI / 2, pitch: 0, sneaking: true })!
  const [x, y, z, s] = r[0]
  assert.deepEqual([x, y, z], [1, 1, 0])
  assert.equal(propOf(s, 'facing'), 'south')
  assert.equal(propOf(s, 'type'), 'left')
})

test('箱子：挖掉一半，另一半变回单个', () => {
  const { w, place } = world()
  place('minecraft:chest', 0, 0, NORTH)
  place('minecraft:chest', 1, 0, NORTH)
  w.set(1, 1, 0, BlockType.air)
  neighborUpdates(w, w.set, 1, 1, 0)
  assert.equal(propOf(w.get(0, 1, 0), 'type'), 'single')
})

// ---------------------------------------------------------------- 界面
const inv = () => new Array<{ item: string; count: number } | null>(36).fill(null)

test('大箱子：上面 27 格是 type=right 的那一半；Shift + 点容器里的 → 从物品栏最后一格往前放', () => {
  const right = createBlockEntity('minecraft:chest') as ChestEntity
  const left = createBlockEntity('minecraft:chest') as ChestEntity
  right.items[0] = { item: 'minecraft:stone', count: 5 }
  left.items[0] = { item: 'minecraft:dirt', count: 7 }
  const slots = inv()
  const menu = new ContainerMenu('chest', [right, left], slots)
  assert.equal(menu.size, 54)
  assert.equal(menu.slots[0].items[menu.slots[0].index]?.item, 'minecraft:stone')
  assert.equal(menu.slots[27].items[menu.slots[27].index]?.item, 'minecraft:dirt')
  // 原版 moveItemStackTo(…, reverse = true)：菜单里背包在前、物品栏在后，倒着找 → 物品栏第 9 格（背包下标 8）
  menu.quickMove(0)
  assert.equal(right.items[0], null)
  assert.deepEqual(slots[8], { item: 'minecraft:stone', count: 5 })
  // 再 Shift 点回去：放进容器的第一个空格
  menu.quickMove(menu.menuIndexOfInventory(8))
  assert.deepEqual(right.items[0], { item: 'minecraft:stone', count: 5 })
})

test('moveItemStackTo：先塞同种没满的，再放第一个空格（只放一格）', () => {
  const items: ({ item: string; count: number } | null)[] = [{ item: 'minecraft:stone', count: 60 }, null, null, { item: 'minecraft:stone', count: 63 }]
  const slots = items.map((_, index) => ({ items, index, mayPlace: () => true, maxStack: () => 64 }))
  const st = { item: 'minecraft:stone', count: 70 }
  moveItemStackTo(st, slots, 0, 4, false)
  // 第一轮：第 0 格补 4 个、第 3 格补 1 个，还剩 65 个；第二轮只放第一个空格（第 1 格）64 个，剩 1 个留在手上
  assert.deepEqual(items, [{ item: 'minecraft:stone', count: 64 }, { item: 'minecraft:stone', count: 64 }, null, { item: 'minecraft:stone', count: 64 }])
  assert.equal(st.count, 1)
})

test('熔炉界面：Shift 点背包里能烧的进原料格，燃料进燃料格；产物格放不进去', () => {
  const f = createBlockEntity('minecraft:furnace') as FurnaceEntity
  const slots = inv()
  slots[0] = { item: 'minecraft:raw_iron', count: 10 }
  slots[1] = { item: 'minecraft:coal', count: 3 }
  slots[2] = { item: 'minecraft:stick', count: 4 }
  slots[3] = { item: 'minecraft:dirt', count: 5 }
  const menu = new ContainerMenu('furnace', [f], slots, (before) => furnaceInputChanged(f, before))
  menu.quickMove(menu.menuIndexOfInventory(0))
  menu.quickMove(menu.menuIndexOfInventory(1))
  assert.deepEqual(f.items[0], { item: 'minecraft:raw_iron', count: 10 })
  assert.deepEqual(f.items[1], { item: 'minecraft:coal', count: 3 })
  assert.equal(f.cookingTotalTime, 200) // 放进原料格时取配方的时间
  // 木棍是燃料，但燃料格里是煤炭：原版只试燃料格，放不进就不动（不会退而挪到背包里）
  menu.quickMove(menu.menuIndexOfInventory(2))
  assert.deepEqual(slots[2], { item: 'minecraft:stick', count: 4 })
  // 泥土既不能烧也不是燃料：物品栏 → 背包
  menu.quickMove(menu.menuIndexOfInventory(3))
  assert.equal(slots[3], null)
  assert.deepEqual(slots[9], { item: 'minecraft:dirt', count: 5 })
  // 产物格：手上拿着东西点，放不进去
  const left = menu.click(2, { item: 'minecraft:dirt', count: 1 }, false)
  assert.deepEqual(left, { item: 'minecraft:dirt', count: 1 })
  assert.equal(f.items[2], null)
})

test('烧炼配方和燃料表：数量、几个已知的值', () => {
  const s = smeltingStats()
  assert.ok(s.smelting > 50 && s.blasting > 10 && s.smoking > 5 && s.fuels > 100, JSON.stringify(s))
  assert.equal(cookingRecipe('smelting', 'minecraft:raw_iron')?.result, 'minecraft:iron_ingot')
  assert.equal(cookingRecipe('blasting', 'minecraft:raw_iron')?.time, 100)
  assert.equal(cookingRecipe('smoking', 'minecraft:raw_iron'), null) // 烟熏炉只烧食物
  assert.equal(cookingRecipe('smoking', 'minecraft:beef')?.result, 'minecraft:cooked_beef')
  assert.equal(fuelTicks('minecraft:lava_bucket'), 20000)
  assert.equal(fuelTicks('minecraft:coal'), 1600)
  assert.equal(fuelTicks('minecraft:oak_log'), 300)
  assert.equal(fuelTicks('minecraft:crimson_stem'), 0) // 下界木头不能当燃料（原版 remove(NON_FLAMMABLE_WOOD)）
  assert.equal(fuelTicks('minecraft:stick'), 100)
})

// ---------------------------------------------------------------- 熔炉：和原版逐 tick 对照
const FIXTURE = 'tests/fixtures/furnace10.3.json'
interface FurnaceCase {
  name: string
  block: string
  cookingTotalTime: number
  items: ({ item: string; count: number } | null)[]
  /** 原版每隔几 tick 读一次：[第几 tick, 方块实体的状态] */
  checkpoints: [number, { items: ({ item: string; count: number } | null)[]; litTimeRemaining: number; litTotalTime: number; cookingTimeSpent: number; cookingTotalTime: number; lit: boolean }][]
}

test('熔炉：和原版服务端逐 tick 跑出来的结果一样', { skip: existsSync(FIXTURE) ? false : `没有 ${FIXTURE}` }, () => {
  const cases = JSON.parse(readFileSync(FIXTURE, 'utf8')) as FurnaceCase[]
  for (const c of cases) {
    const f = createBlockEntity(c.block) as FurnaceEntity
    // 原版用 /setblock 带 NBT 放下去：这些东西 + 开始时的 cooking_total_time（多数场景是配方的时间，和玩家放进去的一样）
    c.items.forEach((st, i) => (f.items[i] = st ? { ...st } : null))
    f.cookingTotalTime = c.cookingTotalTime
    let t = 0
    let lit = false
    for (const [tick, want] of c.checkpoints) {
      while (t < tick) {
        const r = furnaceTick(f)
        if (r.litChanged) lit = f.litTimeRemaining > 0
        t++
      }
      const got: Record<string, unknown> = { items: f.items, litTimeRemaining: f.litTimeRemaining, litTotalTime: f.litTotalTime, cookingTimeSpent: f.cookingTimeSpent, cookingTotalTime: f.cookingTotalTime, lit }
      assert.deepEqual(got, want, `${c.name}：第 ${tick} tick`)
    }
  }
})

// ---------------------------------------------------------------- 存档
test('方块实体：保存 → 重新打开，内容不变；没改过的区块不存', async () => {
  const store = new MemoryStore()
  const meta = await WorldSave.ensure(store, { id: 'w', name: 'w', seed: '1', settings: 'minecraft:overworld' })
  const opened = await WorldSave.open(store, meta.id)
  const bes = new BlockEntities(() => -64)
  const f = bes.getOrCreate(5, 70, -3, 'minecraft:furnace') as FurnaceEntity
  f.items[0] = { item: 'minecraft:raw_iron', count: 3 }
  f.litTimeRemaining = 123
  const c = bes.getOrCreate(20, -10, 40, 'minecraft:chest') as ChestEntity
  c.items[26] = { item: 'minecraft:diamond_pickaxe', count: 1, damage: 7 } as never
  opened!.world.dirty.add('0,-1')
  opened!.world.dirty.add('1,2')
  await opened!.world.save(new Map(), { player: null, dayTime: 0, daylightCycle: true }, bes)
  const again = await WorldSave.open(store, meta.id)
  const loaded = new BlockEntities(() => -64)
  for (const [k, list] of again!.blockEntities) loaded.load(k, list)
  assert.deepEqual(loaded.get(5, 70, -3), f)
  assert.deepEqual(loaded.get(20, -10, 40), c)
  assert.equal(loaded.get(5, 71, -3), undefined)
})

test('读原版存档的方块实体：1.21.4 的箱子、熔炉，旧版的名字', () => {
  const chest = blockEntityFromNbt({
    id: 'minecraft:chest',
    x: 10,
    y: 64,
    z: -5,
    Items: [
      { Slot: 0, id: 'minecraft:torch', count: 12 },
      { Slot: 26, id: 'minecraft:iron_sword', count: 1, components: { 'minecraft:damage': 30 } }
    ]
  })!
  assert.deepEqual(chest.slice(0, 3), [10, 64, -5])
  assert.deepEqual(chest[3].items[0], { item: 'minecraft:torch', count: 12 })
  assert.deepEqual(chest[3].items[26], { item: 'minecraft:iron_sword', count: 1, damage: 30 })
  const furnace = blockEntityFromNbt({ id: 'minecraft:blast_furnace', x: 0, y: 0, z: 0, lit_time_remaining: 50, lit_total_time: 800, cooking_time_spent: 20, cooking_total_time: 100, Items: [] })!
  assert.deepEqual(furnace[3], { kind: 'furnace', cooking: 'blasting', items: [null, null, null], litTimeRemaining: 50, litTotalTime: 800, cookingTimeSpent: 20, cookingTotalTime: 100 })
  const old = blockEntityFromNbt({ id: 'minecraft:furnace', x: 0, y: 0, z: 0, BurnTime: 40, CookTime: 5, CookTimeTotal: 200, Items: [{ Slot: 1, id: 'minecraft:coal', Count: 2 }] })!
  assert.equal((old[3] as FurnaceEntity).litTimeRemaining, 40)
  assert.deepEqual(old[3].items[1], { item: 'minecraft:coal', count: 2 })
  assert.equal(blockEntityFromNbt({ id: 'minecraft:sign', x: 0, y: 0, z: 0 }), null)
})
