/**
 * v40：村子在游戏里的那一层：找床找工作、上班睡觉、开门、做买卖的界面、升级补货、生孩子、敲钟、铁傀儡、变僵尸和治好、存档、mod 事件。
 * 和原版比数的在 village40.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { Animals, PLAYER_ID } from '../src/control/animals'
import type { Me } from '../src/control/me'
import { EMPTY, type ShapeFn, type Vec3 } from '../src/control/physics'
import { collisionBoxes } from '../src/control/shapes'
import { Village } from '../src/control/village'
import { EntityManager } from '../src/entity'
import { createMob, loadMob } from '../src/entity/bestiary'
import { lineOfSight } from '../src/entity/clip'
import type { Mob, MobPlayer, MobWorld } from '../src/entity/mob'
import type { Monster } from '../src/entity/monster'
import { MOB_NAMES, type MobKind } from '../src/entity/types'
import { ItemEntity } from '../src/items/entities'
import { Inventory, sameItem, withCount } from '../src/items/inventory'
import type { ItemStack } from '../src/items/items'
import type { TradeMenu } from '../src/items/tradeMenu'
import Player from '../src/player'
import { Vitals } from '../src/player/vitals'
import { ears } from '../src/sound/bus'
import { BLOCK_OF, NAME_BY_BLOCK, parseState, propOf } from '../src/terrain/blocks'
import { golemAt, IronGolem } from '../src/village/golem'
import { Poi } from '../src/village/poi'
import type { Villager } from '../src/village/villager'
import type { ZombieVillager } from '../src/village/zombieVillager'
import { Shop } from '../src/village/shop'
import { price } from '../src/village/trades'

const S = (n: string) => parseState(`minecraft:${n}`)!
const st = (item: string, count = 1, more: Partial<ItemStack> = {}): ItemStack => ({ item: `minecraft:${item}`, count, ...more })
const heard: string[] = []
ears.hear = (s) => void heard.push(s.id)

/** 可以重来的随机数 */
function dice(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Opts {
  on?: (name: string, e: Record<string, unknown>) => boolean
  mode?: 'survival' | 'creative'
  day?: number
  difficulty?: 'easy' | 'normal' | 'hard'
  seed?: number
}
/** 草地上的一个人；(-48..48) 里的床、工作方块都记着 */
function setup(opts: Opts = {}) {
  const at = new Map<string, number>()
  const random = (Math.random = dice(opts.seed ?? 1))
  const block = (x: number, y: number, z: number) => at.get(`${x},${y},${z}`) ?? (y < 0 ? S('grass_block') : 0)
  const shape: ShapeFn = (x, y, z) => (block(x, y, z) ? collisionBoxes(block(x, y, z)) : EMPTY)
  const poi = new Poi()
  for (let cx = -4; cx < 4; cx++) for (let cz = -4; cz < 4; cz++) poi.scan({ cx, cz, minY: 0, sections: [] } as never)
  const put = (x: number, y: number, z: number, n: string | number) => {
    const s = typeof n === 'number' ? n : S(n)
    const old = block(x, y, z)
    at.set(`${x},${y},${z}`, s)
    poi.changed(x, y, z, old, s)
  }
  const player = new Player()
  player.pos = { x: 0.5, y: 0, z: 0.5 }
  const vitals = new Vitals()
  const inventory = new Inventory()
  const drops: ItemEntity[] = []
  const events: [string, Record<string, unknown>][] = []
  const scripts = opts.on ? { listens: () => true, emit: (n: string, e: Record<string, unknown>) => (events.push([n, e]), { ...e, cancelled: opts.on!(n, e) }) } : null
  const sparks: string[] = []
  const mode = opts.mode ?? 'survival'
  const grown: string[] = []
  const terrain = {
    poi, gameTick: 1000, dayTime: opts.day ?? 1000, getBlock: block, updateBlock: put, climateAt: () => ({ id: 'minecraft:savanna' }),
    growth: { boneMeal: (x: number, y: number, z: number) => !!grown.push(`${x},${y},${z}`) }
  }
  const seen = (): MobPlayer => ({ ...player.pos, eyeY: player.pos.y + 1.62, held: inventory.slots[0]?.item ?? null, off: null, alive: !vitals.dead, targetable: mode === 'survival', id: PLAYER_ID, look: { x: 0, y: 0, z: 1 }, width: 0.6, height: 1.8 })
  const entities: EntityManager = new EntityManager({ ready: () => true, world: () => world(), addDrop: (d) => void drops.push(d), biome: () => 'minecraft:savanna' })
  entities.load(new Map())
  const toPlayer: number[] = []
  // eslint-disable-next-line prefer-const
  let village: Village
  const world = (): MobWorld =>
    ({
      block, shape, minY: -64, player: seen(), random, setBlock: put, grass: { tall: 0, dirt: 0 }, drop: () => {}, adultNear: () => null, rainingAt: () => false, village,
      nearMobs: (box: { intersects(b: unknown): boolean }) => entities.mobs.filter((m) => !m.dead && box.intersects(m.box)),
      items: (box: { intersects(b: unknown): boolean }) => drops.filter((d) => !d.removed && box.intersects(d.box)),
      toss: (s: ItemStack, from: Vec3, v: Vec3) => void drops.push(new ItemEntity(s, from, v, 10)),
      sparkle: (_m: Mob, k: string) => void sparks.push(k),
      hostile: {
        difficulty: opts.difficulty ?? 'normal', skyDarken: 0, isDay: false, light: (_x: number, y: number) => ({ sky: y >= 0 ? 15 : 0, block: 0 }), lineOfSight: (a: Vec3, b: Vec3) => lineOfSight(shape, a, b),
        attackPlayer: (_m: Mob, d: number) => (toPlayer.push(d), true), push: () => {}, shoot: () => {}, explode: () => {}, ignitePlayer: () => {}, throwItem: () => {},
        breakAt: (x: number, y: number, z: number) => {
          drops.push(new ItemEntity(st('wheat'), { x: x + 0.5, y, z: z + 0.5 }, { x: 0, y: 0, z: 0 }, 0), new ItemEntity(st('wheat_seeds', 2), { x: x + 0.5, y, z: z + 0.5 }, { x: 0, y: 0, z: 0 }, 0))
          put(x, y, z, 0)
        }
      }
    }) as unknown as MobWorld
  const me = {
    player, vitals, inventory, drops, head: new THREE.Object3D(), entities, eye: 1.62, mode, slot: 0, useDelay: 0, attackTicker: 100, scripts, terrain,
    get held() {
      return inventory.slots[me.slot]
    },
    heldInfo: () => null,
    spend: () => {}
  }
  village = new Village(me as unknown as Me, { id: PLAYER_ID, world, shape })
  const menus: TradeMenu[] = []
  village.onOpen = (m) => void menus.push(m)
  const animals = new Animals(me as unknown as Me, { world, sneaking: () => false, useUpIgniter: () => {}, swap: () => {}, mount: () => {}, open: () => {}, folk: (m) => village.use(m) })
  const add = <T extends Mob>(kind: MobKind, x = 1.5, z = 1.5, y = 0): T => {
    const m = createMob(kind, x, y, z) as T
    m.body.onGround = true
    entities.mobs.push(m)
    return m
  }
  const run = (n: number, each?: (i: number) => boolean | void): number => {
    for (let i = 0; i < n; i++) {
      if (each?.(i)) return i
      terrain.gameTick++
      terrain.dayTime++
      entities.tick()
      for (const d of drops) if (!d.removed) d.tick({ block, shape, minY: -64 } as never)
    }
    return n
  }
  /** 床头朝北 */
  const bed = (x: number, z: number, y = 0) => {
    put(x, y, z, 'red_bed[facing=north,part=foot]')
    put(x, y, z - 1, 'red_bed[facing=north,part=head]')
  }
  return { at, put, block, poi, me: me as unknown as Me & { slot: number }, player, vitals, inventory, drops, entities, village, animals, events, sparks, menus, add, run, world, terrain, bed, toPlayer, grown }
}
type World = ReturnType<typeof setup>
const name = (w: World, x: number, y: number, z: number) => NAME_BY_BLOCK[BLOCK_OF[w.block(x, y, z)]].slice(10)
/** 开了张的农民 */
function farmer(w: World, x = 1.5): Villager {
  const v = w.add<Villager>('villager', x)
  v.hire('minecraft:farmer', null)
  v.offers(dice(5))
  return v
}

// ---------------------------------------------------------------- 过日子

test('没工作的找到工作方块、床：上班去工作方块旁边，天黑了回家躺下，天亮起来', () => {
  const w = setup({ day: 100 })
  w.put(8, 0, 0, 'composter')
  w.bed(-6, 4)
  const v = w.add<Villager>('villager')
  assert.ok(w.run(1200, () => v.job !== 'minecraft:none' && v.brain.has('home')) < 1200)
  assert.equal(v.job, 'minecraft:farmer')
  assert.deepEqual(v.brain.get('home'), { x: -6, y: 0, z: 3 })
  assert.equal(w.poi.at({ x: 8, y: 0, z: 0 })!.free, 0)
  w.terrain.dayTime = 3000
  w.run(600)
  assert.equal(v.brain.activity, 'work')
  assert.ok(Math.hypot(v.pos.x - 8.5, v.pos.z - 0.5) < 12)
  w.terrain.dayTime = 12100
  assert.ok(w.run(1200, () => v.asleep) < 1200)
  assert.equal(propOf(w.block(-6, 0, 3), 'occupied'), 'true')
  assert.ok(Math.abs(v.pos.y - 0.5625) < 0.01, String(v.pos.y))
  w.terrain.dayTime = 24010
  assert.ok(w.run(100, () => !v.asleep) < 100)
  assert.equal(propOf(w.block(-6, 0, 3), 'occupied'), 'false')
})

test('工作方块、床拆了：没做过买卖的失业，做过的留着职业；傻子和小孩不找工作', () => {
  const w = setup({ day: 3000 })
  w.put(3, 0, 0, 'loom')
  const v = w.add<Villager>('villager')
  const nit = w.add<Villager>('villager', 2.5)
  nit.hire('minecraft:nitwit', null)
  const kid = w.add<Villager>('villager', 0.5)
  kid.age = -24000
  w.run(400)
  assert.equal(v.job, 'minecraft:shepherd')
  w.put(3, 0, 0, 0)
  w.run(300)
  assert.equal(v.job, 'minecraft:none')
  w.put(4, 0, 0, 'lectern')
  w.run(500)
  assert.equal(v.job, 'minecraft:librarian')
  v.shop.xp = 1
  w.put(4, 0, 0, 0)
  w.put(5, 0, 0, 'loom')
  w.run(500)
  assert.equal(v.job, 'minecraft:librarian')
  assert.equal(nit.job, 'minecraft:nitwit')
  assert.equal(kid.job, 'minecraft:none')
})

test('关着的木门：推开、进去，身后关上；铁门过不去', () => {
  for (const door of ['oak_door', 'iron_door']) {
    const w = setup({ day: 12500 })
    for (let x = -3; x <= 3; x++) for (let z = 4; z <= 10; z++) for (let y = 0; y < 3; y++) if (Math.abs(x) === 3 || z === 4 || z === 10 || y === 2) w.put(x, y, z, 'oak_planks')
    w.put(0, 0, 4, `${door}[facing=south,half=lower]`)
    w.put(0, 1, 4, `${door}[facing=south,half=upper]`)
    w.bed(1, 9)
    const v = w.add<Villager>('villager', 0.5, -3)
    const got = w.run(1500, () => v.asleep)
    if (door === 'iron_door') {
      assert.equal(got, 1500)
      continue
    }
    assert.ok(got < 1500, '没睡上')
    assert.equal(propOf(w.block(0, 0, 4), 'open'), 'false')
    assert.equal(propOf(w.block(0, 1, 4), 'open'), 'false')
  }
})

test('农民：收麦子、捡起来、补种、做面包', () => {
  // 今天勤快还是老在闲逛是抽签的，看三个人加起来
  let [young, bread] = [0, 0]
  for (const seed of [6, 7, 8]) {
    const w = setup({ day: 2500, seed })
    w.put(0, 0, 0, 'composter')
    for (let x = 1; x <= 4; x++) for (let z = 1; z <= 4; z++) {
      w.put(x, -1, z, 'farmland')
      w.put(x, 0, z, 'wheat[age=7]')
    }
    const v = w.add<Villager>('villager', 2.5, 2.5)
    w.run(6000)
    assert.equal(v.job, 'minecraft:farmer')
    for (let x = 1; x <= 4; x++) for (let z = 1; z <= 4; z++) if (name(w, x, 0, z) === 'wheat' && propOf(w.block(x, 0, z), 'age') === '0') young++
    bread += v.count('minecraft:bread')
  }
  assert.ok(young >= 10, `补种了 ${young} 格`)
  assert.ok(bread >= 3, `面包 ${bread} 个`)
})

test('吃饱了、有空床就生孩子；没有空床生不出来', () => {
  for (const spare of [true, false]) {
    const w = setup({ day: 100, seed: 7 })
    w.bed(4, 4)
    w.bed(6, 4)
    if (spare) w.bed(8, 4)
    const [a, b] = [w.add<Villager>('villager', 1.5), w.add<Villager>('villager', 3.5)]
    for (const v of [a, b]) v.bag = [st('bread', 6)]
    w.run(300)
    assert.ok(a.brain.has('home') && b.brain.has('home'))
    w.run(4000, () => {
      if (w.terrain.dayTime > 1900) w.terrain.dayTime = 100
      return w.entities.mobs.length > 2
    })
    if (!spare) {
      assert.equal(w.entities.mobs.length, 2)
      assert.ok(w.sparks.includes('angry'))
      continue
    }
    const kid = w.entities.mobs[2] as Villager
    assert.ok(kid?.isBaby)
    assert.deepEqual(kid.brain.get('home'), { x: 8, y: 0, z: 3 })
    assert.equal(a.age > 5000 && b.age > 5000, true)
    assert.ok(a.count('minecraft:bread') < 6)
    kid.age = -1
    w.run(3)
    assert.equal(kid.isBaby, false)
  }
})

test('敲钟：32 格以内的都躲回屋里，过一阵出来；架子上、正上方敲不响', () => {
  const w = setup({ day: 3000 })
  w.put(0, 0, 3, 'bell[attachment=floor,facing=north]')
  w.bed(9, 9)
  const v = w.add<Villager>('villager', 1.5)
  w.run(300)
  assert.equal(w.village.useBell(0, 0, 3, { nx: 1, ny: 0, nz: 0 }, 0.5), false)
  assert.equal(w.village.useBell(0, 0, 3, { nx: 0, ny: 1, nz: 0 }, 0.5), false)
  assert.equal(w.village.useBell(0, 0, 3, { nx: 0, ny: 0, nz: -1 }, 0.9), false)
  heard.length = 0
  assert.equal(w.village.useBell(0, 0, 3, { nx: 0, ny: 0, nz: -1 }, 0.5), true)
  assert.deepEqual(heard, ['block.bell.use'])
  w.run(5)
  assert.equal(v.brain.activity, 'hide')
  w.run(200)
  assert.ok(Math.hypot(v.pos.x - 9.5, v.pos.z - 8.5) < 4)
  assert.ok(w.run(400, () => v.brain.activity !== 'hide') < 400)
})

test('看见僵尸就跑；3 个人都怕了、昨晚睡过觉，就叫来一只铁傀儡，把僵尸打死', () => {
  const w = setup({ day: 3000, difficulty: 'easy', seed: 11, mode: 'creative' })
  // 三个人关在栅栏里，僵尸在外面
  for (let x = -1; x <= 5; x++) for (let z = -1; z <= 3; z++) if (x === -1 || x === 5 || z === -1 || z === 3) w.put(x, 0, z, 'oak_fence')
  const list = [0.5, 2.5, 4.5].map((x) => w.add<Villager>('villager', x, 1.5))
  for (const v of list) v.brain.set('last_slept', w.terrain.gameTick - 5000)
  const z = w.add<Monster>('zombie', 2.5, 7.5)
  z.vitals.fireImmune = true
  w.run(30)
  assert.ok(list.some((v) => v.brain.activity === 'panic'))
  assert.ok(w.run(400, () => w.entities.mobs.some((m) => m.kind === 'iron_golem')) < 400)
  assert.ok(list.some((v) => v.brain.has('golem_detected_recently')))
  assert.ok(w.run(1200, () => z.dead) < 1200)
  // 最近见过了，不再叫
  w.run(300)
  assert.equal(w.entities.mobs.filter((m) => m.kind === 'iron_golem').length, 1)
})

// ---------------------------------------------------------------- 做买卖

test('做买卖：选一条自动凑钱，拿走出货口的，扣钱、给经验、记一次；卖光了换不了；关上还给我', () => {
  const w = setup({ day: 3000 })
  const v = farmer(w)
  const i = v.shop.offers!.findIndex((o) => o.sell.item === 'minecraft:emerald')
  const o = v.shop.offers![i]
  w.inventory.slots[3] = withCount(o.a, 64)
  w.inventory.slots[20] = withCount(o.a, 30)
  assert.equal(w.animals.use(v), true)
  const m = w.menus[0]
  assert.equal(v.customer, PLAYER_ID)
  m.pick(i)
  assert.equal(m.slots[0].items[0]!.count, 64)
  assert.deepEqual(m.slots[2].items[2], st('emerald'))
  const cur = m.click(2, null, false)
  assert.deepEqual(cur, st('emerald'))
  assert.equal(m.slots[0].items[0]!.count, 64 - o.a.count)
  assert.equal(o.uses, 1)
  assert.equal(v.shop.xp, o.xp)
  assert.ok(w.entities.orbs.length > 0)
  // Shift：一直换到换不动
  m.quickMove(2)
  assert.equal(o.uses, Math.floor(64 / o.a.count))
  const got = w.inventory.slots.reduce((n, s) => n + (s?.item === 'minecraft:emerald' ? s.count : 0), 0)
  assert.equal(got, o.uses - 1)
  o.uses = o.max
  m.pick(i)
  assert.equal(m.slots[2].items[2], null)
  assert.equal(m.active, o)
  const before = w.inventory.slots.reduce((n, s) => n + (s?.item === o.a.item ? s.count : 0), 0) + m.slots[0].items[0]!.count
  assert.deepEqual(m.close(), [])
  assert.equal(w.inventory.slots.reduce((n, s) => n + (s?.item === o.a.item ? s.count : 0), 0), before)
  assert.equal(v.customer, null)
})

test('要两样东西的：放反了也认；不够不给', () => {
  const w = setup()
  const v = w.add<Villager>('villager')
  v.hire('minecraft:fletcher', null)
  v.shop.offers = [{ a: st('emerald'), b: st('gravel', 10), sell: st('flint', 10), uses: 0, max: 12, xp: 1, mult: 0.05, demand: 0, special: 0, gives: true }]
  assert.ok(w.animals.use(v))
  const m = w.menus[0]
  assert.equal(m.click(0, st('gravel', 10), false), null)
  assert.equal(m.slots[2].items[2], null)
  assert.equal(m.click(1, st('emerald', 2), false), null)
  assert.deepEqual(m.slots[2].items[2], st('flint', 10))
  assert.deepEqual(m.click(2, null, false), st('flint', 10))
  assert.equal(m.slots[0].items[0], null)
  assert.deepEqual(m.slots[1].items[1], st('emerald', 1))
  assert.equal(m.slots[2].items[2], null)
})

test('经验够了升级：关上界面 2 秒以后多出两条，冒绿心、回血', () => {
  const w = setup()
  const v = farmer(w)
  assert.equal(v.shop.offers!.length, 2)
  w.animals.use(v)
  v.shop.xp = 9
  const o = v.shop.offers![0]
  o.xp = 1
  v.sold(o, w.world())
  w.run(60)
  assert.equal(v.level, 1) // 还开着张
  w.menus[0].close()
  w.run(39)
  assert.equal(v.level, 1)
  w.run(2)
  assert.equal(v.level, 2)
  assert.equal(v.shop.offers!.length, 4)
  assert.ok(v.vitals.effects.has('regeneration'))
  assert.ok(w.sparks.includes('happy'))
})

test('没东西卖的摇头；小孩、睡着的、正忙的不开张；mod 能拦、能知道做成了什么', () => {
  const w = setup({ on: (n, e) => n === 'tradeOpen' && e.profession === 'minecraft:cleric' })
  const v = w.add<Villager>('villager')
  assert.equal(w.animals.use(v), true)
  assert.equal(v.unhappy, 40)
  assert.equal(w.menus.length, 0)
  const f = farmer(w)
  f.age = -100
  w.animals.use(f)
  assert.equal(w.menus.length, 0)
  f.age = 0
  w.animals.use(f)
  assert.equal(w.menus.length, 1)
  w.animals.use(f)
  assert.equal(w.menus.length, 1)
  f.hire('minecraft:cleric', w.world())
  f.stopTrading()
  w.animals.use(f)
  assert.equal(w.menus.length, 1)
  const m = w.menus[0]
  f.hire('minecraft:farmer', w.world())
  f.offers(dice(5))
  f.customer = PLAYER_ID
  w.inventory.slots[0] = withCount(f.shop.offers![0].a, 64)
  m.pick(0)
  m.click(2, null, false)
  const e = w.events.find(([n]) => n === 'trade')![1] as { paid: { id: string; count: number }[]; got: { id: string } }
  assert.equal(e.paid[0].id, f.shop.offers![0].a.item)
  assert.equal(e.got.id, f.shop.offers![0].sell.item)
  assert.ok(w.events.some(([n, x]) => n === 'hire' && x.profession === 'minecraft:cleric'))
})

test('名声：打他一下涨价，村庄英雄打折；关上就恢复原价', () => {
  const w = setup()
  const v = farmer(w)
  const o = v.shop.offers![0]
  o.a = st('emerald', 20)
  o.mult = 0.2
  v.shop.xp = 1 // 做过买卖，没有工作方块也不失业
  w.run(1)
  v.hurtByPlayerAttack(1, { x: 0, z: 0 }, 0, 0)
  assert.equal(v.gossip.reputation(PLAYER_ID) <= -25, true)
  w.animals.use(v)
  assert.equal(price(o), 20 + Math.ceil(-v.gossip.reputation(PLAYER_ID) * 0.2))
  w.menus[0].close()
  assert.equal(price(o), 20)
  v.gossip.load([])
  w.vitals.addEffect('hero_of_the_village', 0, 1000)
  w.animals.use(v)
  assert.equal(price(o), 20 - 6)
})

test('在工作方块旁边补货：卖光的又能买了', () => {
  const w = setup({ day: 2100, seed: 5 })
  w.put(3, 0, 0, 'composter')
  const v = w.add<Villager>('villager')
  w.run(500)
  assert.equal(v.job, 'minecraft:farmer')
  const o = v.offers(dice(2))[0]
  o.uses = o.max
  w.run(3000)
  assert.equal(o.uses, 0)
  assert.equal(o.demand, o.max)
})

// ---------------------------------------------------------------- 铁傀儡、僵尸村民

test('搭铁傀儡：四块铁、一个南瓜；胳膊下面有东西不行；自己搭的不打我', () => {
  const w = setup()
  const iron = [[0, 1, 5], [0, 0, 5], [1, 1, 5], [-1, 1, 5]]
  for (const [x, y, z] of iron) w.put(x, y, z, 'iron_block')
  w.put(0, 2, 5, 'carved_pumpkin')
  w.put(1, 0, 5, 'dirt')
  assert.equal(w.village.build(0, 2, 5), false)
  w.put(1, 0, 5, 0)
  assert.ok(golemAt((x, y, z) => NAME_BY_BLOCK[BLOCK_OF[w.block(x, y, z)]], 0, 2, 5))
  assert.equal(w.village.build(0, 2, 5), true)
  for (const [x, y, z] of iron) assert.equal(w.block(x, y, z), 0)
  const g = w.entities.mobs[0] as IronGolem
  assert.equal(g.made, true)
  g.hurtByPlayerAttack(30, { x: 0, z: 0 }, 0, 0)
  w.run(100)
  assert.equal(w.toPlayer.length, 0)
  assert.equal(g.crack, 'low')
  w.inventory.slots[0] = st('iron_ingot', 3)
  assert.equal(w.animals.use(g), true)
  assert.equal(g.vitals.health, 95)
  w.animals.use(g)
  assert.equal(g.vitals.health, 100)
  assert.equal(w.animals.use(g), false)
  assert.equal(w.inventory.slots[0]!.count, 1)
})

test('村里的铁傀儡：打了它、或者名声到了 −100，它就打我；名声还行不管', () => {
  const w = setup()
  const g = w.add<IronGolem>('iron_golem', 4.5, 0.5)
  const v = w.add<Villager>('villager', 3.5, 4.5)
  v.gossip.load([[PLAYER_ID, 'minor_negative', 99]])
  w.run(60)
  assert.equal(w.toPlayer.length, 0)
  v.gossip.load([[PLAYER_ID, 'minor_negative', 100]])
  assert.ok(w.run(200, () => w.toPlayer.length > 0) < 200)
  assert.ok(w.toPlayer[0] >= 7.5 && w.toPlayer[0] < 22)
  assert.ok(g.smash > 0)
})

test('被僵尸咬死变成僵尸村民；虚弱 + 金苹果治好，职业买卖都在，价钱更便宜', () => {
  const w = setup({ difficulty: 'hard' })
  const v = farmer(w)
  v.level = 3
  v.shop.xp = 80
  const offers = v.shop.offers!
  const z = w.add<Monster>('zombie', 3.5)
  v.hurtBy('mob_attack', 100, { from: z.pos, by: '僵尸', byMob: z })
  w.run(1)
  const o = w.entities.mobs.find((m) => m.kind === 'zombie_villager') as ZombieVillager
  assert.ok(o)
  assert.equal(w.entities.mobs.includes(v), false)
  assert.equal(o.job, 'minecraft:farmer')
  w.entities.take(z)
  w.inventory.slots[0] = st('golden_apple', 2)
  w.animals.use(o)
  assert.equal(o.curing, 0)
  assert.equal(w.inventory.slots[0]!.count, 2)
  o.vitals.addEffect('weakness', 0, 1000)
  w.animals.use(o)
  assert.ok(o.curing >= 3600 && o.curing <= 6000)
  assert.equal(w.inventory.slots[0]!.count, 1)
  assert.ok(o.vitals.effects.has('strength') && !o.vitals.effects.has('weakness'))
  const back = loadMob(JSON.parse(JSON.stringify(o.toJSON()))) as ZombieVillager
  assert.equal(back.curing, o.curing)
  assert.equal(back.healer, PLAYER_ID)
  o.curing = 1
  w.run(2)
  const c = w.entities.mobs.find((m) => m.kind === 'villager') as Villager
  assert.equal(c.level, 3)
  assert.equal(c.shop.xp, 80)
  assert.equal(c.offers().length, offers.length)
  assert.equal(c.gossip.reputation(PLAYER_ID), 125)
})

test('普通难度一半的机会变，简单难度不变；雷劈变女巫', () => {
  for (const [difficulty, most, least] of [['easy', 0, 0], ['normal', 28, 12]] as const) {
    const w = setup({ difficulty })
    for (let i = 0; i < 40; i++) {
      const v = w.add<Villager>('villager', i)
      const z = createMob('zombie', i, 0, 0)
      v.hurtBy('mob_attack', 100, { byMob: z })
    }
    w.run(1)
    const n = w.entities.mobs.filter((m) => m.kind === 'zombie_villager').length
    assert.ok(n >= least && n <= most, `${difficulty} ${n}`)
  }
  const w = setup()
  const v = w.add<Villager>('villager')
  w.run(1)
  v.thunderHit()
  w.run(1)
  assert.equal(w.entities.mobs[0].kind, 'witch')
})

// ---------------------------------------------------------------- 存档、别的

test('存档再读：职业、挂着的买卖、兜里的、名声、床和工作都还在，占着的位子重新占上', () => {
  const w = setup({ day: 100 })
  w.put(8, 0, 0, 'composter')
  w.bed(-6, 4)
  const v = w.add<Villager>('villager')
  w.run(800)
  v.offers()[0].uses = 3
  v.shop.offers![0].demand = 7
  v.bag = [st('bread', 5)]
  v.gossip.add(PLAYER_ID, 'trading', 10)
  w.terrain.dayTime = 12100
  w.run(1200, () => v.asleep)
  w.run(20)
  const s = JSON.parse(JSON.stringify(v.toJSON()))
  const w2 = setup({ day: 13000 })
  w2.terrain.gameTick = 5
  w2.put(8, 0, 0, 'composter')
  w2.put(-6, 0, 4, w.block(-6, 0, 4))
  w2.put(-6, 0, 3, w.block(-6, 0, 3))
  const u = loadMob(s) as Villager
  assert.deepEqual(JSON.parse(JSON.stringify(u.toJSON())).villager, s.villager)
  w2.entities.mobs.push(u)
  w2.run(2)
  assert.equal(u.asleep, true)
  assert.equal(u.job, 'minecraft:farmer')
  assert.equal(u.offers()[0].uses, 3)
  assert.equal(u.offers()[0].demand, 7)
  assert.deepEqual(u.bag, [st('bread', 5)])
  assert.equal(u.gossip.reputation(PLAYER_ID), 10)
  assert.equal(w2.poi.at({ x: 8, y: 0, z: 0 })!.free, 0)
  assert.equal(w2.poi.at({ x: -6, y: 0, z: 3 })!.free, 0)
  assert.ok(u.brain.get('last_slept')! < 5)
  w2.terrain.dayTime = 24010
  assert.ok(w2.run(100, () => !u.asleep) < 100)
})

test('名字：村民按职业叫，刷出来的穿当地的衣服；染的颜色、炖菜的效果不一样就不能叠', () => {
  const w = setup()
  const v = w.entities.summon('villager', 0, 0, 0) as Villager
  assert.equal(v.type_, 'savanna')
  assert.equal(v.name, '村民')
  v.hire('minecraft:mason', null)
  assert.equal(v.name, '石匠')
  assert.equal(MOB_NAMES.iron_golem, '铁傀儡')
  assert.equal(sameItem(st('leather_boots', 1, { dye: 5 }), st('leather_boots', 1, { dye: 6 })), false)
  assert.equal(sameItem(st('suspicious_stew', 1, { stew: ['minecraft:poison', 280] }), st('suspicious_stew')), false)
  assert.deepEqual(withCount(st('leather_boots', 1, { dye: 5 }), 1).dye, 5)
})

// ---------------------------------------------------------------- 一件件单独看

test('记地方：按区块翻出来，负坐标也对；近的在前；名额占了要还；拆了、换了、区块卸了就没有', () => {
  const p = new Poi()
  const cells = new Map([[(3 << 8) | (5 << 4) | 15, S('red_bed[facing=north,part=head]')], [(3 << 8) | (4 << 4) | 15, S('red_bed[facing=north,part=foot]')], [0, S('bell')]])
  const section = (palette: number[]) => ({ blocks: { palette, get: (i: number) => cells.get(i) ?? 0 } })
  p.scan({ cx: -1, cz: -2, minY: -64, sections: [section([0, S('stone')]), section([0, ...cells.values()])] } as never)
  assert.equal(p.count, 2) // 只认床头；第一段的调色板里没有要找的，连翻都不翻
  assert.deepEqual(p.at({ x: -1, y: -45, z: -27 }), { x: -1, y: -45, z: -27, kind: 'home', max: 1, free: 1 })
  assert.deepEqual(p.near({ x: 2, y: -46, z: -28 }, 20).map((q) => q.kind), ['home', 'meeting'])
  assert.deepEqual(p.near({ x: -15, y: -46, z: -31 }, 20).map((q) => q.kind), ['meeting', 'home'])
  assert.equal(p.near({ x: 2, y: -46, z: -28 }, 3).length, 0)
  const bed = { x: -1, y: -45, z: -27 }
  assert.equal(p.inVillage({ x: 0, y: -45, z: 0 }), false)
  assert.equal(p.take(bed), true)
  assert.equal(p.take(bed), false)
  assert.equal(p.inVillage({ x: 0, y: -45, z: -20 }), true)
  p.give(bed)
  p.give(bed)
  assert.equal(p.at(bed)!.free, 1)
  const bell = { x: -16, y: -48, z: -32 }
  for (let i = 0; i < 32; i++) assert.equal(p.take(bell), true)
  assert.equal(p.take(bell), false)
  p.changed(bed.x, bed.y, bed.z, S('red_bed[facing=north,part=head]'), S('lectern'))
  assert.equal(p.at(bed)!.kind, 'minecraft:librarian')
  p.changed(bed.x, bed.y, bed.z, S('lectern'), 0)
  assert.equal(p.at(bed), null)
  p.drop(-1, -2)
  assert.equal(p.at(bell), undefined)
})

test('吃的：攒够 12 分才生得出来，生一次吃掉 12 分；农民 3 个麦子一个面包，够 36 个就不做了', () => {
  const w = setup()
  const v = farmer(w)
  v.bag = [st('bread', 2), st('carrot', 3)]
  assert.equal(v.foodPoints, 11)
  assert.equal(v.canBreed, false)
  v.bag = [st('bread', 2), st('carrot', 2), st('potato', 1), st('beetroot', 4)]
  assert.equal(v.foodPoints, 15)
  assert.equal(v.canBreed, true)
  v.eatAndDigest()
  assert.equal(v.food, 0)
  assert.equal(v.foodPoints, 3)
  v.food = 5
  assert.equal((JSON.parse(JSON.stringify(v.toJSON())) as { villager: { food: number } }).villager.food, 5)
  v.bag = [st('wheat', 20)]
  v.bakeBread(w.world())
  assert.deepEqual([v.count('minecraft:bread'), v.count('minecraft:wheat')], [3, 11])
  v.bag = [st('bread', 37), st('wheat', 9)]
  v.bakeBread(w.world())
  assert.equal(v.count('minecraft:wheat'), 9)
})

test('名声一天淡一点；敲钟只管 32 格', () => {
  const w = setup()
  const v = farmer(w)
  w.run(1)
  v.gossip.add(PLAYER_ID, 'minor_negative', 50)
  assert.equal(v.gossip.reputation(PLAYER_ID), -50)
  w.terrain.gameTick += 23990
  w.run(5)
  assert.equal(v.gossip.reputation(PLAYER_ID), -50)
  w.run(10)
  assert.equal(v.gossip.reputation(PLAYER_ID), -30)
  const far = w.add<Villager>('villager', 34.6)
  w.village.ring({ x: 1, y: 0, z: 1 })
  assert.ok(v.brain.has('heard_bell_time'))
  assert.equal(far.brain.has('heard_bell_time'), false)
})

test('铁傀儡：谁打它就打谁，苦力怕和自己人除外；四个角都得空着；读档还记得是谁搭的', () => {
  const w = setup()
  const g = w.add<IronGolem>('iron_golem')
  const hit = (kind: MobKind) => {
    const m = w.add<Mob>(kind, 4)
    g.hurtBy('mob_attack', 1, { from: m.pos, by: '', byMob: m })
    return m
  }
  hit('creeper')
  assert.equal(g.foe, null)
  const g2 = w.add<IronGolem>('iron_golem')
  const wolf = w.add<Mob>('wolf', 4)
  g2.hurtBy('mob_attack', 1, { from: wolf.pos, by: '', byMob: wolf })
  assert.equal(g2.foe, wolf)
  assert.equal((loadMob(JSON.parse(JSON.stringify({ ...g.toJSON(), golem: undefined }))) as IronGolem).made, false)
  g.made = true
  assert.equal((loadMob(JSON.parse(JSON.stringify(g.toJSON()))) as IronGolem).made, true)
  const shape = new Map([['0,1,0', 'iron_block'], ['0,0,0', 'iron_block'], ['0,1,1', 'iron_block'], ['0,1,-1', 'iron_block']])
  const look = (x: number, y: number, z: number) => `minecraft:${shape.get(`${x},${y},${z}`) ?? 'air'}`
  assert.deepEqual(golemAt(look, 0, 2, 0)!.at.map((v) => v.toFixed(2)), ['0.50', '0.05', '0.50'])
  for (const k of ['0,2,1', '0,2,-1', '0,0,1', '0,0,-1']) {
    shape.set(k, 'dirt')
    assert.equal(golemAt(look, 0, 2, 0), null, k)
    shape.delete(k)
  }
  for (const k of ['0,1,0', '0,0,0', '0,1,1', '0,1,-1']) {
    shape.delete(k)
    assert.equal(golemAt(look, 0, 2, 0), null, k)
    shape.set(k, 'iron_block')
  }
})

test('治僵尸村民：旁边的床和铁栏杆最多数 14 个，全抽中一 tick 顶 15 tick；没在治的读档以后还是没在治', () => {
  const w = setup()
  for (let x = -2; x < 2; x++) for (let z = 2; z < 6; z++) for (const y of [0, 1]) w.put(x, y, z, 'iron_bars')
  const z = w.add<ZombieVillager>('zombie_villager', 1.5, 1.5)
  assert.equal((loadMob(JSON.parse(JSON.stringify(z.toJSON()))) as ZombieVillager).curing, 0)
  const world = { ...w.world(), random: () => 0 } as MobWorld
  z.curing = 1000
  ;(z as unknown as { beforeAi(w: MobWorld): void }).beforeAi(world)
  assert.equal(z.curing, 985)
  ;(z as unknown as { beforeAi(w: MobWorld): void }).beforeAi({ ...world, random: () => 0.5 })
  assert.equal(z.curing, 984)
})

test('交易界面里 Shift + 点：背包和快捷栏之间挪，放着的钱回背包；出货口放不进东西；背包满了就不换', () => {
  const w = setup()
  const v = w.add<Villager>('villager')
  v.hire('minecraft:fletcher', null)
  v.shop.offers = [{ a: st('stick', 2), b: null, sell: st('emerald'), uses: 0, max: 12, xp: 1, mult: 0.05, demand: 0, special: 0, gives: true }]
  w.animals.use(v)
  const [m, inv] = [w.menus[0], w.inventory.slots]
  inv.fill(null)
  inv[9] = st('stick', 6)
  m.quickMove(3)
  assert.deepEqual([inv[9], inv[0]], [null, st('stick', 6)])
  m.quickMove(m.menuIndexOfInventory(0))
  assert.deepEqual([inv[9], inv[0]], [st('stick', 6), null])
  assert.deepEqual(m.click(2, st('dirt'), false), st('dirt'))
  m.pick(0)
  assert.deepEqual([inv[9], m.slots[0].items[0]], [null, st('stick', 6)])
  m.quickMove(0)
  assert.deepEqual([inv[9], m.slots[0].items[0], m.slots[2].items[2]], [st('stick', 6), null, null])
  m.pick(0)
  for (let i = 0; i < 36; i++) inv[i] = st('dirt', 64)
  m.quickMove(2)
  assert.equal(v.shop.offers![0].uses, 0)
  assert.deepEqual(m.slots[2].items[2], st('emerald'))
  // 从后往前找空的地方放
  inv[8] = null
  inv[20] = null
  m.quickMove(2)
  assert.deepEqual([inv[8], inv[20], v.shop.offers![0].uses, m.slots[0].items[0]], [st('emerald', 3), null, 3, null])
  // 关上的时候还不回去的，交给外面扔在地上
  m.click(0, st('stick', 2), false)
  inv[8] = inv[20] = st('dirt', 64)
  assert.deepEqual(m.close(), [st('stick', 2)])
})

test('选一条要两样的，两样都自己摆好；手上已经拿着的，一叠放得下才接着拿；铺子存了读回来，过了多久接着算', () => {
  const w = setup()
  const v = w.add<Villager>('villager')
  v.hire('minecraft:fletcher', null)
  v.shop.offers = [{ a: st('emerald'), b: st('gravel', 10), sell: st('flint', 10), uses: 0, max: 12, xp: 1, mult: 0.05, demand: 0, special: 0, gives: true }]
  w.animals.use(v)
  const [m, inv] = [w.menus[0], w.inventory.slots]
  inv.fill(null)
  inv[4] = st('gravel', 40)
  inv[5] = st('emerald', 9)
  m.pick(0)
  assert.deepEqual(m.slots.slice(0, 2).map((s) => s.items[s.index]), [st('emerald', 9), st('gravel', 40)])
  assert.deepEqual(m.click(2, st('dirt'), false), st('dirt'))
  assert.deepEqual(m.click(2, st('flint', 54), false), st('flint', 64))
  assert.deepEqual(m.click(2, st('flint', 55), false), st('flint', 55))
  assert.equal(v.shop.offers![0].uses, 1)
  const a = new Shop()
  a.load({ offers: [], xp: 7, since: 100, times: 1, day: 30 }, 5000)
  assert.deepEqual({ ...a.save(5600), offers: 0 }, { offers: 0, xp: 7, since: 700, times: 1, day: 30 })
})

test('哪里人：村庄里的照模板写的；刚生出来还问不到群系的，问到了再换衣服；读档的不换', () => {
  const w = setup()
  const em = new EntityManager({ ready: () => true, world: () => w.world(), addDrop: () => {}, biome: () => null })
  em.load(new Map())
  const made = (type: string) => ({ x: 0, y: 0, z: 0, yaw: 0, type: `minecraft:${type}`, nbt: { VillagerData: { type: 'minecraft:taiga', profession: 'minecraft:none', level: 1 } } })
  em.onSpawns(0, 0, [], [made('villager'), made('zombie_villager')] as never)
  const [v, z] = em.mobs as [Villager, ZombieVillager]
  const egg = em.summon('villager', 3, 0, 3) as Villager
  assert.deepEqual([v.type_, z.type_, egg.type_], ['taiga', 'taiga', 'plains'])
  em.tick()
  assert.deepEqual([v.type_, z.type_, egg.type_], ['taiga', 'savanna', 'savanna'])
  const old = loadMob(JSON.parse(JSON.stringify(v.toJSON()))) as Villager
  em.mobs.push(old)
  em.tick()
  assert.equal(old.type_, 'taiga')
})
