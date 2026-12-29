/**
 * v38：副手、举盾、扔三叉戟、坐船在游戏里的那一层（control/hands.ts、guard.ts、spear.ts、vehicles.ts，entity/fleet.ts）。
 * 和原版比数的在 boat38.test.ts；这里是我们自己的规则：按什么会怎样、存档、mod 事件
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { Archery } from '../src/control/archery'
import { Guard, SHIELD, type Blow } from '../src/control/guard'
import { Hands, type HandsHost } from '../src/control/hands'
import type { Me } from '../src/control/me'
import { updateFluids, type MoveInput, type MoveWorld, moveTick } from '../src/control/movement'
import { EMPTY, type ShapeFn, type Vec3 } from '../src/control/physics'
import { collisionBoxes } from '../src/control/shapes'
import { Spear, TRIDENT } from '../src/control/spear'
import { Vehicles } from '../src/control/vehicles'
import { EntityManager } from '../src/entity'
import { crowd } from '../src/entity/crowd'
import { Arrow } from '../src/entity/arrow'
import { Boat, type BoatSave } from '../src/entity/boat'
import { Minecart } from '../src/entity/cart'
import type { Mob, MobWorld } from '../src/entity/mob'
import { mobTarget } from '../src/entity/monster'
import { Trident, type TridentSave } from '../src/entity/trident'
import { dispense, type DispenseWorld } from '../src/items/dispenser'
import type { ItemEntity } from '../src/items/entities'
import { attributeValue, damageProtection, enchantAttributes, hasEnchantEffect } from '../src/items/enchant'
import { Inventory, OFFHAND } from '../src/items/inventory'
import type { ItemStack } from '../src/items/items'
import Player from '../src/player'
import { Vitals } from '../src/player/vitals'
import { MemoryStore } from '../src/save/store'
import { WorldSave } from '../src/save/WorldSave'
import { ears } from '../src/sound/bus'
import { BlockType, parseState } from '../src/terrain/blocks'
import { LegacyRandomSource } from '../src/terrain/worldgen/random/LegacyRandomSource'

const S = (n: string) => parseState(`minecraft:${n}`)!
const st = (item: string, more: Partial<ItemStack> = {}): ItemStack => ({ item: `minecraft:${item}`, count: 1, ...more })
const heard: string[] = []
ears.hear = (s) => void heard.push(s.id)
const listen = <T>(f: () => T): string[] => ((heard.length = 0), f(), [...heard])

/** 平地：y < 0 是石头；cells 里另外摆 */
function ground(cells: Record<string, string> = {}) {
  const at = new Map(Object.entries(cells).map(([k, v]) => [k, S(v)]))
  const block = (x: number, y: number, z: number) => at.get(`${x},${y},${z}`) ?? (y < 0 ? S('stone') : BlockType.air)
  return { at, block, shape: ((x: number, y: number, z: number) => (block(x, y, z) ? collisionBoxes(block(x, y, z)) : EMPTY)) as ShapeFn }
}
/** 8×8 的池子：y = -1 是水 */
const pool = () => Object.fromEntries(Array.from({ length: 256 }, (_, i) => [`${(i % 16) - 8},-1,${(i >> 4) - 8}`, 'water']))

type Handler = (name: string, e: Record<string, unknown>) => boolean
function setup(cells: Record<string, string> = {}, opts: { on?: Handler; mode?: 'survival' | 'creative'; ready?: () => boolean } = {}) {
  const w = ground(cells)
  const player = new Player()
  player.pos = { x: 0.5, y: 0, z: 0.5 }
  player.prevPos = { ...player.pos }
  player.onGround = true
  const vitals = new Vitals()
  const inventory = new Inventory()
  const drops: ItemEntity[] = []
  const head = new THREE.Object3D()
  head.rotation.order = 'YXZ'
  const said: string[] = []
  const events: [string, Record<string, unknown>][] = []
  const keys = { sneaking: false, input: { forward: 0, left: 0, jump: false, sneak: false, sprint: false, yaw: 0 } as MoveInput }
  const scripts = opts.on ? { listens: () => true, emit: (n: string, e: Record<string, unknown>) => (events.push([n, e]), { ...e, cancelled: opts.on!(n, e) }) } : null
  const world = Object.assign({ shape: w.shape, block: w.block, minY: -64, rainingAt: () => false }) as MoveWorld & { minY: number }
  const spent = { n: 0 }
  // eslint-disable-next-line prefer-const
  let vehicles: Vehicles
  // eslint-disable-next-line prefer-const
  let spear: Spear
  const entities: EntityManager = new EntityManager({
    ready: opts.ready ?? (() => true),
    world: () => ({ ...world, player: null, random: Math.random, setBlock: () => {}, grass: { tall: 0, dirt: 0 }, drop: () => {}, adultNear: () => null }) as unknown as MobWorld,
    addDrop: () => {},
    cartWorld: () => vehicles.world(),
    arrowWorld: () => ({ shape: w.shape, block: w.block, targets: () => entities.mobs.filter((m) => !m.dead).map(mobTarget) }),
    trident: (s) => spear.load(s)
  })
  entities.load(new Map())
  const me = {
    player, vitals, inventory, drops, head, entities, eye: 1.62, mode: opts.mode ?? 'survival', slot: 0, useDelay: 0, attackTicker: 100, scripts,
    terrain: { getBlock: w.block, hopperWorld: undefined, redstone: { touched: () => {} }, weather: { isThundering: false } },
    get held() {
      return inventory.slots[me.slot]
    },
    get yaw() {
      return head.rotation.y
    },
    heldInfo: () => null,
    spend: (n = 1) => {
      spent.n += n
      const h = inventory.slots[me.slot]
      if (h && me.mode === 'survival') h.damage = (h.damage ?? 0) + n
    },
    playerArrowTarget: () => ({ pos: player.pos, width: 0.6, height: 1.8, hurtByArrow: () => false })
  }
  const log = { opened: [] as string[], annoyed: 0, crushed: [] as number[][], booms: 0 }
  vehicles = new Vehicles(me as unknown as Me, {
    world: world as never,
    get sneaking() {
      return keys.sneaking
    },
    sleeping: false,
    input: () => keys.input,
    reach: () => 5,
    outline: () => 1,
    explode: () => void log.booms++,
    annoy: () => void log.annoyed++,
    crush: (x, y, z) => void (log.crushed.push([x, y, z]), w.at.delete(`${x},${y},${z}`)),
    say: (t) => void said.push(t)
  })
  vehicles.onOpen = (v) => void log.opened.push(v.kind)
  const wet = { rain: false, sky: true, bolts: [] as number[][], hits: [] as [string, number][] }
  spear = new Spear(me as unknown as Me, { shape: w.shape, raining: () => wet.rain, seesSky: () => wet.sky, strike: (...p) => void wet.bolts.push(p), attack: (m, n) => void wet.hits.push([m.kind, n]) })
  return { w, me: me as unknown as Me & { slot: number }, storm: me.terrain.weather, player, vitals, inventory, drops, head, entities, vehicles, spear, keys, said, events, log, wet, spent, world }
}

// ---------------------------------------------------------------- 副手

test('副手：盾牌 Shift 点进副手，F 换手，存档最后一格；捡东西只往里叠、不会放进空的副手', () => {
  const inv = new Inventory()
  inv.slots[3] = st('shield', { damage: 7 })
  inv.quickMove(3)
  assert.deepEqual([inv.slots[3], inv.offhand], [null, st('shield', { damage: 7 })])
  inv.slots[4] = st('shield')
  inv.quickMove(4)
  assert.equal(inv.slots[4], null, '副手有了就像别的东西一样挪到背包里')
  assert.equal(inv.slots[9]?.item, 'minecraft:shield')
  inv.quickMove(OFFHAND)
  assert.deepEqual([inv.offhand, inv.slots[10]?.damage], [null, 7])
  inv.slots[0] = st('torch', { count: 5 })
  inv.swapHands(0)
  assert.deepEqual([inv.slots[0], inv.offhand?.count], [null, 5])
  assert.equal(inv.add('minecraft:torch', 60), 0)
  assert.deepEqual([inv.offhand?.count, inv.slots[0]?.count], [64, 1])
  const saved = inv.toJSON()
  assert.deepEqual([saved.length, saved[40]?.count], [41, 64])
  const back = new Inventory()
  back.load(saved)
  assert.equal(back.offhand?.count, 64)
  back.load(saved.slice(0, 40)) // v37 的存档
  assert.equal(back.offhand, null)
  // 满了：空的副手不算地方，副手里同样的能接着叠
  for (let i = 0; i < 36; i++) back.slots[i] = st('dirt', { count: 64 })
  assert.equal(back.canAdd(st('stone')), false)
  back.slots[OFFHAND] = st('stone', { count: 60 })
  assert.deepEqual([back.canAdd(st('stone', { count: 4 })), back.canAdd(st('stone', { count: 5 }))], [true, false])
})

test('副手的附魔：经验修补照样修；拿在手上的盔甲类附魔不算穿着', () => {
  const eq = { mainhand: null, offhand: st('shield', { ench: { 'minecraft:mending': 1 } }) }
  assert.ok(hasEnchantEffect(eq.offhand, 'repair_with_xp'))
  const boots = st('diamond_boots', { ench: { 'minecraft:depth_strider': 3 } })
  assert.ok(attributeValue(enchantAttributes({ feet: boots }), 'water_movement_efficiency', 0) > 0.9)
  assert.equal(attributeValue(enchantAttributes({ offhand: boots, mainhand: boots }), 'water_movement_efficiency', 0), 0)
  const plate = st('diamond_chestplate', { ench: { 'minecraft:protection': 4 } })
  assert.deepEqual([damageProtection({ chest: plate }, 'mob_attack'), damageProtection({ offhand: plate, mainhand: plate }, 'mob_attack')], [4, 0])
})

// ---------------------------------------------------------------- 两只手

function handsOf(g: ReturnType<typeof setup>, more: Partial<HandsHost> = {}) {
  const s = { down: true, target: false, bows: [] as number[], loaded: 0, thrown: [] as number[], eaten: [] as [string, number][], cooling: new Set<string>(), instant: [] as (string | null)[] }
  const h = new Hands(g.me, {
    archery: { arrowSlot: () => 5, releaseBow: (n: number) => s.bows.push(n), loadCrossbow: () => s.loaded++, charging: () => {}, shootCrossbow: () => {} } as never,
    spear: { ready: () => true, release: (_st: ItemStack, n: number) => s.thrown.push(n) } as never,
    holding: () => s.down,
    idle: () => !s.target,
    instant: () => (s.instant.push(g.me.held?.item ?? null), false),
    repeats: () => false,
    edible: (x) => (x?.item === 'minecraft:bread' ? { nutrition: 5, saturation: 6, ticks: 32 } : undefined),
    cooling: (i) => s.cooling.has(i),
    eaten: (x, _f, slot) => void s.eaten.push([x.item, slot]),
    withHand: (slot, f) => {
      const old = g.me.slot
      g.me.slot = slot
      try {
        return f()
      } finally {
        g.me.slot = old
      }
    },
    ...more
  })
  return { h, s }
}

test('右键先用主手，主手没用处才用副手；按住不放接着用；换格子、松手就停', () => {
  const g = setup()
  const { h, s } = handsOf(g)
  g.inventory.slots[0] = st('iron_sword')
  g.inventory.slots[OFFHAND] = st('shield')
  assert.equal(h.both(() => h.start()), true)
  assert.deepEqual([h.using?.kind, h.using?.slot, g.me.slot], ['block', OFFHAND, 0])
  assert.deepEqual(s.instant, ['minecraft:iron_sword', 'minecraft:shield'], '两只手都问过')
  for (let i = 0; i < 6; i++) h.tick()
  assert.equal(h.using?.ticks, 6)
  g.me.slot = 1 // 副手举着盾，换主手的格子不影响
  h.tick()
  assert.equal(h.using?.ticks, 7)
  s.down = false
  h.tick()
  assert.equal(h.using, null)
  // 主手能用就轮不到副手
  s.down = true
  g.me.slot = 0
  g.inventory.slots[0] = st('bow')
  h.both(() => h.start())
  const now = () => h.using
  assert.deepEqual([now()?.kind, now()?.slot], ['bow', 0])
  h.tick()
  g.me.slot = 2
  h.tick()
  assert.deepEqual([h.using, s.bows], [null, []], '换了格子：放下，不射')
  g.me.slot = 0
  h.tick() // 一直按着：重新拉
  for (let i = 0; i < 3; i++) h.tick()
  s.down = false
  h.tick()
  assert.deepEqual(s.bows, [3])
  // 换到另一格一样的弓也算换了
  s.down = true
  h.start()
  g.inventory.slots[2] = st('bow')
  g.me.slot = 2
  h.tick()
  assert.equal(h.using, null)
  // 弩：没拉满松手就白拉
  g.inventory.slots[2] = st('crossbow')
  for (const [n, loaded] of [[10, 0], [25, 1]]) {
    s.down = true
    h.start()
    for (let i = 0; i < n; i++) h.tick()
    s.down = false
    h.tick()
    assert.equal(s.loaded, loaded)
  }
})

test('三叉戟举了几 tick 松手告诉 spear；对着方块按住也接着举盾；歇着的举不起来；吃副手的面包', () => {
  const g = setup()
  const { h, s } = handsOf(g)
  g.inventory.slots[0] = st('trident')
  h.start()
  assert.equal(h.start(), false, '已经在用了')
  for (let i = 0; i < 12; i++) h.tick()
  s.down = false
  h.tick()
  assert.deepEqual(s.thrown, [12])
  s.down = s.target = true
  g.inventory.slots[0] = st('stick')
  h.tick()
  assert.equal(h.using, null)
  g.inventory.slots[OFFHAND] = st('shield')
  s.cooling.add(SHIELD)
  h.tick()
  assert.equal(h.using, null)
  s.cooling.clear()
  h.tick()
  assert.equal((h.using as { kind?: string } | null)?.kind, 'block')
  h.swap()
  assert.deepEqual([h.using, g.inventory.slots[0]?.item, g.inventory.offhand?.item], [null, 'minecraft:shield', 'minecraft:stick'])
  g.inventory.slots[0] = null
  g.inventory.slots[OFFHAND] = st('bread')
  g.vitals.food.foodLevel = 10
  h.tick()
  for (let i = 0; i < 32; i++) h.tick()
  assert.deepEqual(s.eaten, [['minecraft:bread', OFFHAND]])
})

// ---------------------------------------------------------------- 盾牌

function guarded(opts: Parameters<typeof setup>[1] = {}) {
  const g = setup({}, opts)
  g.inventory.slots[OFFHAND] = st('shield')
  const s = { up: { slot: OFFHAND, ticks: 20 } as { slot: number; ticks: number } | null, rest: new Map<string, number>() }
  const guard = new Guard(g.me, { raised: () => s.up, lower: () => void (s.up = null), cooldown: (i, n) => void s.rest.set(i, n) })
  g.vitals.shield = (t, n, b) => guard.block(t, n, b)
  g.vitals.onBlocked = () => guard.clang()
  // 朝北（−z）看
  const hit = (n: number, blow: Partial<Blow> = {}, type = 'mob_attack') => g.vitals.hurt(type, n, '僵尸', { at: { x: 0.5, z: -2 }, ...blow })
  return { ...g, s, guard, hit }
}

test('举盾挡住：不掉血，盾掉耐久，响一声；从背后来的、刚举起来的挡不住', () => {
  const g = guarded()
  assert.ok(g.guard.blocking)
  assert.deepEqual(listen(() => assert.equal(g.hit(5), false)), ['item.shield.block'])
  assert.deepEqual([g.vitals.health, g.inventory.offhand?.damage, g.vitals.invulnerableTime, g.vitals.hurtTime], [20, 6, 20, 0])
  assert.deepEqual(listen(() => g.hit(5)), [], '无敌时间里又一下：不响，盾照掉')
  assert.equal(g.inventory.offhand?.damage, 12)
  g.vitals.invulnerableTime = 0
  g.hit(2)
  assert.equal(g.inventory.offhand?.damage, 12, '不到 3 点不掉')
  g.vitals.invulnerableTime = 0
  assert.equal(g.hit(5, { at: { x: 0.5, z: 3 } }), true)
  assert.equal(g.vitals.health, 15)
  g.vitals.invulnerableTime = 0
  assert.equal(g.hit(5, { at: null }), true, '不知道从哪来的')
  g.vitals.invulnerableTime = 0
  assert.equal(g.hit(5, {}, 'magic'), true, '魔法挡不住')
  g.vitals.invulnerableTime = 0
  assert.equal(g.guard.block('mob_attack', 0, { at: { x: 0.5, z: -2 } }), false, '没有伤害')
  g.s.up!.ticks = 4
  assert.equal(g.guard.blocking, false)
  assert.equal(g.hit(1), true)
})

test('盾被斧头打掉：歇 5 秒，放下来；用坏了就没了；创造模式不掉耐久；mod 能让它挡不住', () => {
  const g = guarded()
  const by = { kind: 'piglin_brute', mainHand: 'minecraft:golden_axe' } as never
  assert.deepEqual(listen(() => g.hit(7, { by })), ['item.shield.break', 'item.shield.block'])
  assert.deepEqual([g.s.up, g.s.rest.get(SHIELD), g.vitals.health], [null, 100, 20])
  const arrow = guarded()
  arrow.hit(7, { by, projectile: true })
  assert.equal(arrow.s.rest.size, 0, '拿斧头的射来的箭不算')
  const old = guarded()
  old.inventory.slots[OFFHAND]!.damage = 332
  old.hit(3)
  assert.deepEqual([old.inventory.offhand, old.s.up, old.vitals.health], [null, null, 20])
  const rich = guarded({ mode: 'creative' })
  rich.hit(9)
  assert.equal(rich.inventory.offhand?.damage, undefined)
  const mod = guarded({ on: (n, e) => n === 'shield' && e.damage === 5 })
  assert.equal(mod.hit(5), true)
  assert.deepEqual(mod.events.at(-1), ['shield', { damage: 5, type: 'mob_attack', attacker: null }])
})

// ---------------------------------------------------------------- 三叉戟

test('扔三叉戟：掉 1 点耐久，手上没了，飞出去一支能捡的；举不够 10 tick、快坏了不行；创造模式不少', () => {
  const g = setup()
  g.inventory.slots[0] = st('trident', { damage: 3 })
  assert.equal(g.spear.release(g.me.held!, 9), false)
  assert.deepEqual(listen(() => assert.equal(g.spear.release(g.me.held!, 10), true)), ['item.trident.throw'])
  const [t] = g.entities.tridents
  assert.deepEqual([g.inventory.slots[0], t.item.damage, t.pickup, t.fromPlayer], [null, 4, 'allowed', true])
  assert.ok(t.velocity.z < -2.3 && Math.abs(t.pos.y - 1.52) < 1e-9)
  assert.equal(g.spear.ready(st('trident', { damage: 249 })), false)
  assert.equal(g.spear.ready(st('trident', { damage: 248 })), true)
  const c = setup({}, { mode: 'creative' })
  c.inventory.slots[0] = st('trident')
  c.spear.release(c.me.held!, 20)
  assert.deepEqual([c.inventory.slots[0]?.count, c.entities.tridents[0].pickup], [1, 'creative'])
  const m = setup({}, { on: (n) => n === 'trident' })
  m.inventory.slots[0] = st('trident')
  assert.equal(m.spear.release(m.me.held!, 20), false)
  assert.deepEqual([m.entities.tridents.length, m.events[0]], [0, ['trident', { item: null, riptide: false }]])
})

test('忠诚的飞回来，捡得到；主人死了掉在地上；没有忠诚的一分钟后消失，有忠诚的不会', () => {
  const g = setup()
  g.inventory.slots[0] = st('trident', { ench: { 'minecraft:loyalty': 3 } })
  g.head.rotation.x = -0.3
  g.spear.release(g.me.held!, 20)
  const [t] = g.entities.tridents
  let n = 0
  while (!t.returning && n++ < 60) g.entities.tick()
  for (let i = 0; i < 5; i++) g.entities.tick() // 刚扎进去抖的那几下捡不了
  assert.ok(t.returning && t.pickable)
  for (let i = 0; i < 60; i++) g.entities.tick()
  assert.ok(Math.hypot(t.pos.x - 0.5, t.pos.y - 1.62, t.pos.z - 0.5) < 1.5, JSON.stringify(t.pos))
  g.vitals.dead = true
  g.entities.tick()
  assert.deepEqual([g.entities.tridents.length, g.drops.map((d) => d.stack.item)], [0, [TRIDENT]])

  const world = { block: g.w.block, shape: g.w.shape, targets: () => [] }
  const lie = (item: ItemStack) => {
    const o = new Trident(item, 2.5, 0.3, 2.5, null)
    o.pickup = 'allowed'
    o.velocity = { x: 0, y: -1, z: 0 }
    for (let i = 0; i < 1300 && !o.removed; i++) o.tick(world)
    return o.removed
  }
  assert.deepEqual([lie(st('trident')), lie(st('trident', { ench: { 'minecraft:loyalty': 1 } }))], [true, false])
})

test('激流：在水里、雨里才举得起来，把人推出去、转 20 tick；碰到生物打一下弹回来，撞墙就停', () => {
  const g = setup()
  const riptide = st('trident', { ench: { 'minecraft:riptide': 2 } })
  g.inventory.slots[0] = riptide
  assert.equal(g.spear.ready(riptide), false)
  assert.equal(g.spear.release(riptide, 15), false, '举起来以后离开了水')
  g.wet.rain = true
  assert.equal(g.spear.ready(riptide), true)
  assert.deepEqual(listen(() => g.spear.release(riptide, 15)), ['item.trident.riptide_2'])
  assert.ok(Math.abs(g.player.velocity.z + 2.25) < 1e-3)
  assert.deepEqual([g.player.spinTicks, g.inventory.slots[0]?.damage, g.entities.tridents.length], [20, 1, 0])
  assert.ok(Math.abs(g.player.pos.y - 1.2) < 1e-6, '站着的话先抬起来一截')
  g.spear.tick()
  assert.equal(g.player.spinTicks, 19)
  g.entities.summon('cow', 0.5, 1, -1, 0)
  g.player.prevPos = { ...g.player.pos }
  g.player.pos = { x: 0.5, y: 1.2, z: -1.5 }
  g.spear.tick()
  assert.deepEqual([g.wet.hits, g.player.spinTicks], [[['cow', 8]], 0])
  assert.ok(Math.abs(g.player.velocity.z - 0.45) < 1e-3)
  g.player.spinTicks = 9
  g.player.pos = { x: 6, y: 1, z: 6 }
  g.player.prevPos = { ...g.player.pos }
  g.player.horizontalCollision = true
  g.spear.tick()
  assert.equal(g.player.spinTicks, 0)
  // 转着的时候身子只有 0.6 高
  g.player.spinTicks = 5
  moveTick(g.player, g.keys.input, g.world)
  assert.equal(g.player.body.height, 0.6)
})

test('引雷：雷暴天、看得见天才劈；扎在避雷针上也劈', () => {
  const g = setup()
  const t = new Trident(st('trident', { ench: { 'minecraft:channeling': 1 } }), 0, 0, 0, null)
  const cow = g.entities.summon('cow', 3, 0, -4, 0)
  const thrown = g.spear.load({ ...t.save(), mine: true })
  const strike = () => thrown.onStrike!(thrown, { ...cow.pos }, mobTarget(cow))
  strike()
  assert.equal(g.wet.bolts.length, 0)
  g.storm.isThundering = true
  assert.deepEqual(listen(strike), ['item.trident.thunder'])
  assert.deepEqual(g.wet.bolts, [[3, 0, -4]])
  g.spear.stuck(thrown, 5, 2, 5, 'minecraft:lightning_rod')
  g.spear.stuck(thrown, 5, 2, 5, 'minecraft:stone')
  assert.deepEqual(g.wet.bolts[1], [5.5, 3, 5.5])
  assert.equal(g.wet.bolts.length, 2)
  g.wet.sky = false
  strike()
  assert.equal(g.wet.bolts.length, 2)
})

// ---------------------------------------------------------------- 船

/** 疣猪兽有两成是幼崽，这里只要大的 */
const grown = (m: Mob) => {
  m.age = 0
  m.syncBody()
}

const settle = (g: ReturnType<typeof setup>, n = 30) => {
  for (let i = 0; i < n; i++) {
    g.vehicles.steer()
    g.entities.tick()
    g.vehicles.sit()
  }
}

test('放船、坐上去、划、下来：水面上放得下，朝着人看的方向；A D 转船也带着头转，最多偏 105°', () => {
  const g = setup({ ...pool() })
  g.player.pos = { x: 0.5, y: 0, z: 7.5 }
  g.inventory.slots[0] = st('oak_boat')
  g.head.rotation.x = -0.6
  assert.equal(g.vehicles.placeBoat(), true)
  const [b] = g.entities.boats
  assert.deepEqual([g.inventory.slots[0], Math.round(b.yaw)], [null, 180])
  assert.ok(Math.abs(b.pos.y + 1 - Math.fround(8 / 9)) < 1e-6 && b.pos.z < 7, JSON.stringify(b.pos))
  assert.equal(g.vehicles.interact(b), true)
  assert.deepEqual([g.vehicles.riding, b.riders, g.said], [b, [g.player], ['按左 Shift 键下船']])
  settle(g, 40)
  assert.equal(b.status, 'in_water')
  assert.ok(g.player.afloat)
  updateFluids(g.player, g.world)
  assert.equal(g.player.inWater, false, '坐在船里不算在水里')
  assert.equal(g.vehicles.rowing, false)
  g.keys.input = { ...g.keys.input, forward: 1 }
  const z = b.pos.z
  settle(g, 20)
  assert.ok(b.pos.z < z - 1.5 && g.vehicles.rowing, `${z} → ${b.pos.z}`)
  assert.ok(Math.abs(g.player.pos.z - b.pos.z) < 1e-9)
  // 左转：船和头一起转
  g.keys.input = { ...g.keys.input, forward: 0, left: 1 }
  const [yaw, look] = [b.yaw, g.head.rotation.y]
  settle(g, 10)
  g.vehicles.frame(1)
  assert.ok(b.yaw < yaw - 5)
  assert.ok(Math.abs(((g.head.rotation.y - look) * 180) / Math.PI - (yaw - b.yaw)) < 1.5)
  g.head.rotation.y += Math.PI // 往后看：最多偏 105°
  g.vehicles.frame(0)
  const off = ((((180 - (g.head.rotation.y * 180) / Math.PI - b.yaw + 180) % 360) + 360) % 360) - 180
  assert.ok(Math.abs(Math.abs(off) - 105) < 1e-6, String(off))
  g.vehicles.leave()
  assert.deepEqual([g.vehicles.riding, b.riders.length, b.oars, g.player.riding, g.player.afloat], [null, 0, null, false, false])
})

test('放不下的地方不放；看着天不放；蹲着、坐满了坐不上去；带箱子的坐满了开箱子', () => {
  const g = setup({ '0,1,-1': 'stone', '0,0,-1': 'stone' })
  g.inventory.slots[0] = st('birch_boat')
  assert.equal(g.vehicles.placeBoat(), false, '贴着墙')
  g.head.rotation.x = 1.2
  assert.equal(g.vehicles.placeBoat(), false, '看着天')
  assert.equal(g.inventory.slots[0]?.count, 1)
  g.vehicles.spawn('spruce_chest_boat', 3, 0, 3)
  const [b] = g.entities.boats
  g.keys.sneaking = true
  assert.equal(g.vehicles.interact(b), true)
  assert.deepEqual([g.log.opened, g.log.annoyed, g.vehicles.riding], [['spruce_chest_boat'], 1, null])
  g.keys.sneaking = false
  g.vehicles.interact(b)
  assert.equal(g.vehicles.riding, b)
  assert.equal(g.vehicles.openOwn(), true)
  assert.equal(g.log.opened.length, 2)
  g.vehicles.leave()
  b.riders.push({})
  g.vehicles.interact(b)
  assert.deepEqual([g.vehicles.riding, g.log.opened.length], [null, 3])
  g.vehicles.spawn('oak_boat', 6, 0, 6)
  const plain = g.entities.boats[1]
  g.keys.sneaking = true
  assert.equal(g.vehicles.interact(plain), false)
  assert.equal(g.vehicles.openOwn(), false)
  assert.equal(g.vehicles.spawn('horse', 0, 0, 0), false)
})

test('船捎上碰到的生物，坐满为止；玩家坐上来排在前面；大的坐不下；mod 能拦', () => {
  const g = setup(pool())
  g.vehicles.spawn('oak_boat', 0.5, -0.4, 0.5)
  const [b] = g.entities.boats
  const [cow, pig, sheep] = (['cow', 'pig', 'sheep'] as const).map((k) => g.entities.summon(k, 0.9, -0.3, 0.6, 0))
  for (const m of [pig, sheep]) m.body.pos = { x: 1.4, y: -0.3, z: 0.6 }
  grown(g.entities.summon('hoglin', 0.2, -0.3, 0.2, 0))
  g.entities.tick()
  assert.equal(b.riders.length, 2)
  assert.equal(cow.riding, b)
  assert.ok(cow.body.afloat)
  assert.ok(!b.riders.some((r) => (r as { kind: string }).kind === 'hoglin'))
  assert.equal(g.vehicles.interact(b), false, '没位子了')
  b.drop(b.riders[1])
  const first = b.riders[0]
  g.vehicles.ride(b)
  assert.deepEqual([b.riders[0], b.riders[1]], [g.player, first])
  g.vehicles.steer()
  assert.ok(b.oars)
  assert.equal(g.entities.fleet.pick({ x: 0.5, y: 3, z: 0.5 }, { x: 0, y: -1, z: 0 }, 5, g.player), null, '自己坐着的点不到')
  g.vehicles.leave()
  assert.equal(g.entities.fleet.pick({ x: 0.5, y: 3, z: 0.5 }, { x: 0, y: -1, z: 0 }, 5, g.player)?.what, b)

  const no = setup(pool(), { on: (n) => n === 'board' })
  no.vehicles.spawn('oak_boat', 0.5, -0.4, 0.5)
  no.entities.summon('cow', 0.9, -0.3, 0.6, 0)
  no.entities.tick()
  assert.equal(no.entities.boats[0].riders.length, 0)
  assert.equal(no.events[0][1].entity, 'minecraft:cow')
})

test('船打坏了掉船和里面的东西，坐着的人站起来；创造模式不掉；压碎睡莲；在水下待 3 秒赶下来', () => {
  const g = setup({ ...pool(), '2,0,0': 'lily_pad' })
  g.vehicles.spawn('oak_chest_boat', 0.5, -0.4, 0.5)
  const [b] = g.entities.boats
  b.items[3] = st('diamond', { count: 2 })
  g.vehicles.ride(b)
  for (let i = 0; i < 4; i++) g.entities.hurtCart(b, 1)
  assert.equal(b.removed, false)
  g.entities.hurtCart(b, 1)
  g.vehicles.sit()
  assert.deepEqual([b.removed, g.entities.boats.length, g.vehicles.riding, g.player.riding], [true, 0, null, false])
  assert.deepEqual(g.drops.map((d) => d.stack.item).filter((v, i, a) => a.indexOf(v) === i), ['minecraft:oak_chest_boat', 'minecraft:diamond'])
  g.vehicles.spawn('oak_boat', 0.5, -0.45, 0.5)
  g.drops.length = 0
  g.entities.hurtCart(g.entities.boats[0], 1, { creative: true })
  assert.deepEqual([g.entities.boats.length, g.drops.length], [0, 0])

  g.vehicles.spawn('oak_boat', 0.5, -0.45, 0.5)
  g.entities.boats[0].velocity.x = 0.6
  for (let i = 0; i < 10; i++) g.entities.tick()
  assert.deepEqual(g.log.crushed, [[2, 0, 0]])

  const deep = setup(Object.fromEntries(Array.from({ length: 5 * 5 * 6 }, (_, i) => [`${(i % 5) - 2},${Math.floor(i / 25) - 1},${(Math.floor(i / 5) % 5) - 2}`, 'water'])))
  deep.vehicles.spawn('oak_boat', 0.5, 1, 0.5)
  const d = deep.entities.boats[0]
  deep.vehicles.ride(d)
  let n = 0
  while (deep.vehicles.riding && n++ < 100) settle(deep, 1)
  assert.ok(n >= 59 && n <= 61, String(n))
  assert.equal(deep.vehicles.interact(d), false, '沉在水下坐不上去')
})

test('存档：船、坐在上面的、箱子里的、插着的三叉戟都跟着区块存；没加载的时候收起来', async () => {
  let ready = true
  const g = setup(pool(), { ready: () => ready })
  g.vehicles.spawn('jungle_chest_boat', 3.5, -0.45, 3.5, 30)
  g.vehicles.spawn('oak_boat', 6.5, -0.45, 6.5)
  const [a, b] = g.entities.boats
  a.items[0] = st('apple', { count: 9 })
  for (const k of ['cow', 'pig'] as const) b.riders.push(g.entities.summon(k, 6.5, 0, 6.5, 0))
  g.spear.load({ kind: 'trident', item: st('trident', { ench: { 'minecraft:loyalty': 2 } }), x: 9.5, y: 0, z: 9.5, yaw: 10, pitch: -80, pickup: 'allowed', mine: true })
  g.entities.tick()
  const store = new MemoryStore()
  await WorldSave.ensure(store, { id: 'w', name: 'w', seed: '1', settings: '' })
  const { world } = (await WorldSave.open(store, 'w'))!
  await world.save(new Map(), { player: null, dayTime: 0, daylightCycle: true }, undefined, g.entities)
  const back = (await WorldSave.open(store, 'w'))!
  const saved = back.carts.get('0,0')!
  assert.deepEqual(saved.map((s) => s.kind), ['jungle_chest_boat', 'oak_boat', 'trident'])
  assert.deepEqual([(saved[0] as BoatSave).items?.[0]?.count, (saved[1] as BoatSave).riders?.map((r) => r.kind), (saved[2] as TridentSave).mine], [9, ['cow', 'pig'], true])
  const two = setup(pool())
  two.entities.load(back.entities, back.strays, back.carts)
  two.entities.tick()
  assert.deepEqual([two.entities.boats.length, two.entities.boats[1].riders.length, two.entities.mobs.length, two.entities.tridents[0]?.loyalty], [2, 2, 2, 2])
  assert.ok(two.entities.tridents[0].thrower)
  ready = false
  g.entities.tick()
  assert.deepEqual([g.entities.boats.length, g.entities.mobs.length], [0, 0])
  ready = true
  g.entities.tick()
  assert.deepEqual([g.entities.boats.length, g.entities.boats[1].riders.length, g.entities.mobs.length], [2, 2, 2])
})

test('读档坐回船上；矿车还是老样子：坐上去、按着往前慢慢推、下来', () => {
  const g = setup({ ...pool(), '-6,0,-6': 'rail[shape=east_west]' })
  g.vehicles.spawn('oak_boat', 0.5, -0.45, 0.5)
  g.vehicles.rideBack = 20
  g.player.pos = { x: 0.5, y: -0.4, z: 0.5 }
  g.vehicles.sitBack()
  assert.ok(Object.is(g.vehicles.riding, g.entities.boats[0]))
  g.vehicles.spawn('oak_boat', g.player.pos.x, g.player.pos.y, g.player.pos.z)
  g.vehicles.rideBack = 5
  g.vehicles.sitBack()
  assert.ok(Object.is(g.vehicles.riding, g.entities.boats[0]), '已经坐着了')
  g.entities.boats.pop()
  g.vehicles.spawn('minecart', -5.5, 0.0625, -5.5)
  const [c] = g.entities.carts
  g.vehicles.interact(c)
  assert.ok(Object.is(g.vehicles.riding, c) && c.rider === g.player && !g.entities.boats[0].riders.length)
  assert.equal(g.said.at(-1), '按左 Shift 键下车')
  g.keys.input = { ...g.keys.input, forward: 1 }
  g.vehicles.steer()
  assert.deepEqual([c.steer?.x === 0 || Object.is(c.steer?.x, -0), c.steer?.z], [true, -1])
  assert.equal(g.vehicles.rowing, false)
  g.vehicles.leave()
  assert.deepEqual([c.rider, c.steer], [null, null])
})

test('射中、炸到、劈到船：攒够伤害碎掉；船挡路，自己坐着的不算目标', () => {
  const g = setup()
  g.vehicles.spawn('oak_boat', 3.5, 0, 0.5)
  g.vehicles.spawn('oak_boat', 8.5, 0, 0.5)
  const [a, b] = g.entities.boats
  g.vehicles.ride(a)
  assert.deepEqual(g.vehicles.targets().map((t) => t.kind), ['oak_boat'])
  g.vehicles.targets()[0].hurtByArrow(6, { velocity: { x: 0, y: 0, z: 0 }, burning: false } as never)
  assert.ok(b.removed)
  g.vehicles.leave()
  assert.equal(g.entities.fleet.solids(a.box).length, 1)
  g.vehicles.struck(a.box)
  assert.ok(a.removed)
  g.vehicles.spawn('oak_boat', 3.5, 0, 0.5)
  g.vehicles.blast({ x: 4.5, y: 0.3, z: 0.5 }, 4)
  assert.equal(g.entities.boats.length, 0)
  g.vehicles.spawn('oak_boat', 6.5, 0, 0.5)
  g.vehicles.blast({ x: 4.5, y: 0.3, z: 0.5 }, 1.2)
  assert.ok(g.entities.boats[0].velocity.x > 0.01, '远一点的只是推开')
})

test('给 mod 的：读得到位置、坐着谁，能推、能赶下来', () => {
  const g = setup(pool())
  g.vehicles.spawn('oak_boat', 0.5, -0.45, 0.5)
  const [b] = g.entities.boats
  const h = g.vehicles.handle(b)
  assert.deepEqual([h.type, h.rider, h.riders], ['minecraft:oak_boat', null, []])
  b.riders.push(g.entities.summon('pig', 0.5, 0, 0.5, 0))
  g.vehicles.ride(b)
  assert.deepEqual([h.rider, h.riders], ['minecraft:player', ['minecraft:player', 'minecraft:pig']])
  h.setVelocity(0.3, 0, NaN)
  assert.equal(b.velocity.x, 0)
  h.setVelocity(0.3, 0, 0.1)
  assert.equal(h.vx, 0.3)
  h.eject()
  assert.deepEqual([b.riders.length, g.vehicles.riding], [0, null])
  assert.ok(new Minecart('minecart', 0, 0, 0).riders.length === 0 && new Boat('oak_boat', 0, 0, 0).seats === 2)
})

test('发射器：船放在水面上、水上面的空气里，别的地方吐出来；盾牌递给前面的人', () => {
  const run = (cells: Record<string, string>, item: string, given = true) => {
    const w = ground({ ...cells, '0,0,0': 'dispenser[facing=east]' })
    const out: (string | number)[] = []
    const be = { kind: 'chest' as const, items: [st(item)] as (ItemStack | null)[] }
    const pos = (v: Vec3) => [v.x, v.y, v.z]
    const dw = { get: w.block, random: new LegacyRandomSource(1n), item: () => void out.push('吐'), vehicle: (k: string, x: number, y: number, z: number, yaw: number) => void out.push(k, ...pos({ x, y, z }), yaw), equip: () => given && !!out.push('拿上') } as unknown as DispenseWorld
    dispense(dw, be, 0, 0, 0, w.block(0, 0, 0))
    return [...out, be.items[0]?.count ?? 0]
  }
  assert.deepEqual(run({ '1,0,0': 'water' }, 'oak_boat'), ['oak_boat', 1.75, 1.5, 0.5, 270, 0])
  assert.deepEqual(run({ '1,-1,0': 'water' }, 'bamboo_chest_raft'), ['bamboo_chest_raft', 1.75, 0.5, 0.5, 270, 0])
  assert.deepEqual(run({}, 'oak_boat'), ['吐', 0])
  assert.deepEqual(run({}, 'shield'), ['拿上', 0])
  assert.deepEqual(run({}, 'shield', false), ['吐', 0])
})

test('生物、人挤在一起会散开：举着盾的时候怪物走不进身子里；坐着的、潜影贝不管', () => {
  const g = setup()
  const a = g.entities.summon('cow', 0.8, 0, 0.5, 0)
  const b = g.entities.summon('cow', 1.2, 0, 0.6, 0)
  for (let i = 0; i < 60; i++) {
    g.entities.tick()
    g.player.pos.x += g.player.velocity.x
    g.player.pos.z += g.player.velocity.z
    g.player.velocity.x *= 0.5
    g.player.velocity.z *= 0.5
  }
  const far = (p: Vec3, q: Vec3) => Math.max(Math.abs(p.x - q.x), Math.abs(p.z - q.z))
  assert.ok(far(a.pos, b.pos) > 0.85, `两头牛 ${far(a.pos, b.pos)}`)
  assert.ok(far(a.pos, g.player.pos) > 0.7, `牛和人 ${far(a.pos, g.player.pos)}`)
  const s = setup()
  const m = s.entities.summon('cow', 0.7, 0, 0.5, 0)
  s.vehicles.spawn('minecart', 0.5, 0, 0.5)
  s.vehicles.ride(s.entities.carts[0])
  crowd([m], s.vehicles.world().player())
  assert.equal(m.body.velocity.x, 0, '坐着的人不挤')
  crowd([m, s.entities.summon('shulker', 0.5, 0, 0.5, 0)], null)
  assert.equal(m.body.velocity.x, 0)
  // 两只生物一 tick 互相推两次；坐一条船的不推
  const [p, q] = [s.entities.summon('cow', 5, 0, 5, 0), s.entities.summon('cow', 5.25, 0, 5, 0)]
  crowd([p, q], null)
  assert.ok(Math.abs(q.body.velocity.x - 0.05) < 1e-6 && Math.abs(p.body.velocity.x + 0.05) < 1e-6, String(q.body.velocity.x))
  p.riding = q.riding = new Boat('oak_boat', 5, 0, 5)
  p.body.velocity.x = 0
  crowd([p, q], null)
  assert.equal(p.body.velocity.x, 0)
})

test('弓先用副手的箭；副手的面包也能引来牛；和射手坐一条船的不会被刚射出的箭打到；漏斗能吸船上的箱子', () => {
  const g = setup(pool())
  const bow = new Archery(g.me)
  g.inventory.slots[0] = st('bow')
  g.inventory.slots[7] = st('arrow', { count: 3 })
  assert.equal(bow.arrowSlot(), 7)
  g.inventory.slots[OFFHAND] = st('arrow', { count: 3 })
  assert.equal(bow.arrowSlot(), OFFHAND)

  const dry = setup()
  const cow = dry.entities.summon('cow', 5, 0, 5, 0)
  const at = { x: 5, y: 0, z: 1, eyeY: 1.62, held: null, alive: true, targetable: true, width: 0.6, height: 1.8 }
  const w = { ...dry.world, player: { ...at, off: 'minecraft:wheat' }, random: () => 0.5, setBlock: () => {}, grass: { tall: 0, dirt: 0 }, drop: () => {}, adultNear: () => null } as unknown as MobWorld
  for (let i = 0; i < 120; i++) cow.tick(w)
  assert.ok(cow.pos.z < 4.5, `牛没过来 ${cow.pos.z}`)

  const boat = {}
  const shot = (ride: object | null, mine: object | null = boat) => {
    let hit = 0
    const owner = { pos: { x: 0, y: 0, z: 0 }, width: 0.6, height: 1.8, ride: mine, hurtByArrow: () => false }
    const mate = { pos: { x: 0, y: 0, z: 0.8 }, width: 0.9, height: 1.4, ride, hurtByArrow: () => !!++hit }
    const a = new Arrow(0, 1.2, 0, owner)
    a.velocity = { x: 0, y: 0, z: 1 }
    a.tick({ block: () => BlockType.air, shape: () => EMPTY, targets: () => [owner, mate] })
    return hit
  }
  assert.deepEqual([shot(boat), shot(null), shot({}), shot(null, null)], [0, 1, 1, 1])

  g.vehicles.spawn('oak_chest_boat', 0.5, -0.4, 0.5)
  const [b] = g.entities.boats
  b.items[2] = st('apple', { count: 4 })
  const v = b.view(() => {})
  assert.deepEqual([v.size, v.get(2)?.count], [27, 4])
})

test('岩浆、火、仙人掌、陆地上划船的声音；玩家在划的船不捎生物；宽的坐不下；下来以后 3 秒内不会又被捎上', () => {
  const broken = (cells: Record<string, string>, ticks: number) => {
    const g = setup(cells)
    g.vehicles.spawn('oak_boat', 0.5, 0, 0.5)
    for (let i = 0; i < ticks; i++) g.entities.tick()
    return g.entities.boats.length === 0
  }
  assert.deepEqual([broken({}, 40), broken({ '0,0,0': 'fire' }, 10), broken({ '1,0,0': 'cactus' }, 10), broken({ '0,0,0': 'lava' }, 10)], [false, true, true, true])

  const g = setup()
  g.vehicles.spawn('oak_boat', 0.5, 0, 0.5)
  const [b] = g.entities.boats
  g.vehicles.ride(b)
  g.keys.input = { ...g.keys.input, forward: 1 }
  const ids = listen(() => settle(g, 20))
  assert.ok(ids.includes('entity.boat.paddle_land') && !ids.includes('entity.boat.paddle_water'))
  const cow = g.entities.summon('cow', b.pos.x, 0, b.pos.z - 1.1, 0)
  g.vehicles.steer()
  g.entities.tick()
  assert.deepEqual(b.riders, [g.player])
  g.vehicles.leave()
  cow.body.pos = { x: b.pos.x, y: 0, z: b.pos.z - 1.05 }
  g.entities.tick()
  assert.deepEqual(b.riders, [cow])
  const yaw = cow.yaw
  b.spin = 8
  g.entities.tick()
  assert.ok(cow.yaw !== yaw, '跟着船转')
  g.vehicles.handle(b).eject()
  g.entities.tick()
  cow.body.pos = { x: b.pos.x, y: 0, z: b.pos.z - 1.05 }
  g.entities.tick()
  assert.deepEqual([b.riders.length, cow.riding, cow.boardingCooldown > 50], [0, null, true])

  const h = setup()
  h.vehicles.spawn('oak_boat', 0.5, 0, 0.5)
  Object.assign(h.entities.summon('cow', 0.5, 0, 0.5, 0), { kind: 'squid', tick: () => {} }) // 水里的动物还没做，先拿一只不动的牛顶名字
  grown(h.entities.summon('hoglin', 1.2, 0, 0.5, 0))
  h.entities.tick()
  assert.equal(h.entities.boats[0].riders.length, 0)
})

test('三叉戟真的飞过去打中：引雷、飞回来只响一声、末影人躲开了接着飞', () => {
  const g = setup()
  g.storm.isThundering = true
  const cow = g.entities.summon('cow', 0.5, 0, -4, 0)
  g.inventory.slots[0] = st('trident', { ench: { 'minecraft:channeling': 1, 'minecraft:loyalty': 1 } })
  g.head.rotation.x = -0.12
  const ids = listen(() => {
    g.spear.release(g.me.held!, 20)
    for (let i = 0; i < 25; i++) g.entities.tick()
  })
  assert.ok(cow.vitals.health < 10)
  assert.equal(g.wet.bolts.length, 1)
  assert.equal(ids.filter((s) => s === 'item.trident.return').length, 1)
  const t = new Trident(st('trident'), 0, 1, 0, null)
  t.velocity = { x: 0, y: 0, z: 2 }
  t.tick({ block: () => BlockType.air, shape: () => EMPTY, targets: () => [{ pos: { x: 0, y: 0, z: 1 }, width: 0.6, height: 2.9, hurtByArrow: () => 'missed' }] })
  assert.ok(t.dealt && t.velocity.z > 1.9)
})

test('区块卸载了：船连坐着的牛一起收起来，不会在外面多留一头；再加载又都在', () => {
  let ready = true
  const g = setup({}, { ready: () => ready })
  g.vehicles.spawn('oak_boat', 0.5, 0, 0.5)
  const cow = g.entities.summon('cow', 0.5, 0, 0.5, 0)
  g.player.pos = { x: 100, y: 0, z: 100 }
  g.entities.tick()
  assert.ok(cow.riding)
  ready = false
  g.entities.tick()
  assert.deepEqual([g.entities.boats.length, g.entities.mobs.length], [0, 0])
  ready = true
  g.entities.tick()
  g.entities.tick()
  assert.deepEqual([g.entities.boats.length, g.entities.mobs.length, g.entities.boats[0]?.riders.length], [1, 1, 1])
})
