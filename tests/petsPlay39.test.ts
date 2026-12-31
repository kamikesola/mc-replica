/**
 * v39：马、狼、猫在游戏里的那一层：右键扣东西、骑着走、跳跃条、马背上的格子、认主以后跟着打、谁怕谁、mod 事件、声音。
 * 和原版比数的在 pets39.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { Animals, PLAYER_ID } from '../src/control/animals'
import type { Me } from '../src/control/me'
import type { MoveInput } from '../src/control/movement'
import { EMPTY, type ShapeFn, type Vec3 } from '../src/control/physics'
import { collisionBoxes } from '../src/control/shapes'
import { lineOfSight } from '../src/entity/clip'
import { Vehicles } from '../src/control/vehicles'
import { EntityManager } from '../src/entity'
import { Arrow } from '../src/entity/arrow'
import { createMob, loadMob } from '../src/entity/bestiary'
import { Cat, catOn, Ocelot } from '../src/entity/cat'
import { Goal, Goals, LOOK, MOVE } from '../src/entity/goals'
import { inherit } from '../src/entity/bronco'
import { Horse } from '../src/entity/horse'
import type { Ridden } from '../src/entity/ridden'
import type { Mob, MobPlayer, MobWorld } from '../src/entity/mob'
import { mobTarget, type Monster } from '../src/entity/monster'
import { spawnMonsters, type NaturalWorld } from '../src/entity/natural'
import { MOB_NAMES, type MobKind } from '../src/entity/types'
import { cracks, Wolf } from '../src/entity/wolf'
import type { ItemEntity } from '../src/items/entities'
import { HorseMenu } from '../src/items/horseMenu'
import { Inventory } from '../src/items/inventory'
import type { ItemStack } from '../src/items/items'
import Player from '../src/player'
import { Vitals } from '../src/player/vitals'
import { ears } from '../src/sound/bus'
import { subtitleOf } from '../src/sound/subtitles'
import { variants } from '../src/sound/synth'
import { BlockType, parseState } from '../src/terrain/blocks'
import { defaultBiome } from '../src/terrain/worldgen/biome/Biome'

const S = (n: string) => parseState(`minecraft:${n}`)!
const st = (item: string, more: Partial<ItemStack> = {}): ItemStack => ({ item: `minecraft:${item}`, count: 1, ...more })
const heard: string[] = []
ears.hear = (s) => void heard.push(s.id)
const listen = <T>(f: () => T): string[] => ((heard.length = 0), f(), [...heard])

interface Opts {
  on?: (name: string, e: Record<string, unknown>) => boolean
  mode?: 'survival' | 'creative'
  floor?: string
}
/** 平地上的一个人；y < 0 是石头 */
function setup(opts: Opts = {}) {
  const at = new Map<string, number>()
  const floor = S(opts.floor ?? 'stone')
  const block = (x: number, y: number, z: number) => at.get(`${x},${y},${z}`) ?? (y < 0 ? floor : BlockType.air)
  const shape: ShapeFn = (x, y, z) => (block(x, y, z) ? collisionBoxes(block(x, y, z)) : EMPTY)
  const player = new Player()
  player.pos = { x: 0.5, y: 0, z: 0.5 }
  player.onGround = true
  const vitals = new Vitals()
  const inventory = new Inventory()
  const drops: ItemEntity[] = []
  const head = new THREE.Object3D()
  head.rotation.order = 'YXZ'
  const events: [string, Record<string, unknown>][] = []
  const scripts = opts.on ? { listens: () => true, emit: (n: string, e: Record<string, unknown>) => (events.push([n, e]), { ...e, cancelled: opts.on!(n, e) }) } : null
  const keys = { sneaking: false, input: { forward: 0, left: 0, jump: false, sneak: false, sprint: false, yaw: 0 } as MoveInput }
  const sparks: string[] = []
  const mode = opts.mode ?? 'survival'
  // eslint-disable-next-line prefer-const
  let vehicles: Vehicles
  // eslint-disable-next-line prefer-const
  let animals: Animals | undefined
  const seen = (): MobPlayer => ({
    ...player.pos, eyeY: player.pos.y + 1.62, held: inventory.slots[0]?.item ?? null, off: null, alive: true, targetable: mode === 'survival', id: PLAYER_ID, look: { x: 0, y: 0, z: 1 },
    attacker: animals?.attacker, struck: animals?.struck
  })
  const entities: EntityManager = new EntityManager({
    ready: () => true,
    world: () => world(),
    addDrop: (d) => void drops.push(d),
    cartWorld: () => vehicles.world(),
    arrowWorld: () => ({ shape, block, targets: () => [] })
  })
  const world = (): MobWorld =>
    ({
      block, shape, minY: -64, player: seen(), random: Math.random, setBlock: () => {}, grass: { tall: 0, dirt: 0 }, drop: () => {}, adultNear: () => null, rainingAt: () => false,
      nearMobs: (box: { intersects(b: unknown): boolean }) => entities.mobs.filter((m) => !m.dead && box.intersects(m.box)),
      sparkle: (_m: Mob, k: string) => void sparks.push(k),
      mayTame: (m: Mob) => animals!.mayTame(m),
      love: { mate: (m: Mob) => entities.findMate(m), breed: (a: Mob, b: Mob) => animals!.breed(a, b) },
      hostile: { difficulty: 'normal', skyDarken: 0, isDay: false, light: () => ({ sky: 0, block: 0 }), lineOfSight: (a: Vec3, b: Vec3) => lineOfSight(shape, a, b), attackPlayer: (_m: Mob, d: number) => vitals.hurt('mob_attack', d), shoot: () => {}, explode: () => {}, ignitePlayer: () => {}, throwItem: () => {} }
    }) as unknown as MobWorld
  entities.load(new Map())
  const terrain = { getBlock: block, gameTick: 0, hopperWorld: undefined, redstone: { touched: () => {} } }
  const me = {
    player, vitals, inventory, drops, head, entities, eye: 1.62, mode, slot: 0, useDelay: 0, attackTicker: 100, scripts, terrain,
    get held() {
      return inventory.slots[me.slot]
    },
    heldInfo: () => null,
    spend: (n = 1) => {
      const h = inventory.slots[me.slot]
      if (h && mode === 'survival') h.damage = (h.damage ?? 0) + n
    }
  }
  const opened: Ridden[] = []
  vehicles = new Vehicles(me as unknown as Me, { world: world() as never, get sneaking() { return keys.sneaking }, sleeping: false, input: () => keys.input, reach: () => 5, outline: () => 1, explode: () => {}, annoy: () => {}, crush: () => {}, say: () => {} })
  vehicles.onOpenHorse = (h) => void opened.push(h)
  animals = new Animals(me as unknown as Me, {
    world, sneaking: () => keys.sneaking, useUpIgniter: () => {}, swap: (to) => {
      inventory.take(me.slot, 1)
      inventory.add(to, 1)
    }, mount: (h) => vehicles.mount(h), open: (h) => void vehicles.openHorse(h)
  })
  const add = <T extends Mob>(kind: MobKind, x = 1.5, z = 1.5): T => {
    const m = createMob(kind, x, 0, z) as T
    m.body.onGround = true
    entities.mobs.push(m)
    return m
  }
  /** 过 n tick：和 Control 里一个顺序：按键 → 生物 → 坐着的跟上 */
  const run = (n: number, each?: (i: number) => void) => {
    for (let i = 0; i < n; i++) {
      each?.(i)
      terrain.gameTick++
      vehicles.steer()
      const w = world()
      for (const m of [...entities.mobs]) if (!m.removed) m.tick(w)
      vehicles.sit()
    }
  }
  return { at, me: me as unknown as Me & { slot: number }, player, vitals, inventory, drops, head, entities, vehicles, animals, keys, events, sparks, opened, add, run, world }
}
const lucky = { nextInt: () => 0, nextDouble: () => 0, nextFloat: () => 0, nextBoolean: () => false }

// ---------------------------------------------------------------- 右键

test('右键：骨头喂狼一次少一根，创造模式不少；认了主再点就坐下、站起来；别人的狼不听', () => {
  const g = setup()
  const w = g.add<Wolf>('wolf')
  g.inventory.slots[0] = st('bone', { count: 3 })
  w.dice = { ...lucky, nextInt: () => 1 }
  assert.equal(g.animals.use(w), true)
  assert.deepEqual([w.tame, g.inventory.slots[0]?.count, g.sparks.at(-1)], [false, 2, 'smoke'])
  w.dice = lucky
  g.animals.use(w)
  assert.deepEqual([w.owner, w.ordered, g.inventory.slots[0]?.count, g.sparks.at(-1), w.vitals.health], [PLAYER_ID, true, 1, 'heart', 40])
  g.inventory.slots[0] = null
  g.animals.use(w)
  assert.equal(w.ordered, false)
  w.owner = 'someone'
  assert.equal(g.animals.use(w), false)
  assert.equal(w.ordered, false)

  const c = setup({ mode: 'creative' })
  const k = c.add<Cat>('cat')
  k.dice = lucky
  c.inventory.slots[0] = st('cod', { count: 2 })
  c.animals.use(k)
  assert.deepEqual([k.tame, c.inventory.slots[0]?.count], [true, 2])
})

test('兔肉煲喂完还你一个碗；狼铠穿上、剪下来；剪刀掉耐久', () => {
  const g = setup()
  const w = g.add<Wolf>('wolf')
  w.tameTo(PLAYER_ID)
  w.vitals.health = 10
  g.inventory.slots[0] = st('rabbit_stew')
  g.animals.use(w)
  assert.equal(g.inventory.slots.find((s) => s)?.item, 'minecraft:bowl')
  g.inventory.slots.fill(null)
  g.inventory.slots[0] = st('wolf_armor')
  assert.deepEqual(listen(() => g.animals.use(w)), ['item.armor.equip_wolf'])
  assert.deepEqual([w.armor?.item, g.inventory.slots[0]], ['minecraft:wolf_armor', null])
  assert.equal(w.hurtBy('mob_attack', 5), true)
  assert.deepEqual([w.vitals.health, w.armor?.damage], [12, 5])
  // 死了掉下来
  assert.deepEqual(w.belongings, [w.armor])
  g.inventory.slots[0] = st('shears')
  g.animals.use(w)
  assert.deepEqual([w.armor, g.inventory.slots[0]?.damage], [null, 1])
})

test('mod：tame、mount 事件拦得住；setTame、sit、setStats', () => {
  let stop = true
  const g = setup({ on: (n) => stop && (n === 'tame' || n === 'mount') })
  const w = g.add<Wolf>('wolf')
  w.dice = lucky
  g.inventory.slots[0] = st('bone', { count: 9 })
  g.animals.use(w)
  assert.equal(w.tame, false)
  assert.deepEqual(g.events.at(-1), ['tame', { entity: 'minecraft:wolf', x: 1.5, y: 0, z: 1.5 }])
  const h = g.add<Horse>('horse')
  g.inventory.slots[0] = null
  g.animals.use(h)
  assert.equal(g.vehicles.riding, null)
  assert.equal(g.events.at(-1)![1].tame, false)
  stop = false
  g.animals.use(h)
  assert.equal(g.vehicles.riding, h)
  g.vehicles.leave()

  const [wh, hh, cow] = [w, h, g.add('cow')].map((m) => g.animals.handle(m, () => true))
  assert.deepEqual([wh.tame, wh.variant, wh.stats, hh.stats, wh.sit()], [false, 'pale', null, { ...h.stats }, false])
  assert.deepEqual([wh.setTame(), wh.tame, wh.sit(), wh.sitting, wh.sit(false), wh.sitting], [true, true, true, true, true, false])
  assert.equal(wh.provoke(), false, '认了主的不会被惹毛')
  assert.deepEqual([hh.setStats({ speed: 0.4 }), h.stats.speed, hh.setStats({ jump: -1 }), hh.setStats({ health: NaN }), hh.setTame(), h.tamed], [true, 0.4, false, false, true, true])
  assert.deepEqual([cow.tame, cow.variant, cow.setTame(), cow.sit(), cow.setStats({ speed: 1 })], [false, null, false, false, false])
})

// ---------------------------------------------------------------- 骑

function rider(opts: Opts = {}) {
  const g = setup(opts)
  const h = g.add<Horse>('horse')
  h.tameTo(PLAYER_ID)
  h.putSaddle(st('saddle'))
  g.animals.use(h)
  assert.equal(g.vehicles.riding, h)
  return { ...g, h }
}

test('骑着走：按前就往看的方向跑，人坐在背上跟着；下来站在旁边', () => {
  const g = rider()
  g.keys.input.forward = 1
  g.head.rotation.y = 0 // 朝北（−z）
  g.run(30)
  assert.ok(g.h.pos.z < -3, `跑了 ${g.h.pos.z}`)
  assert.ok(Math.abs(g.h.pos.x - 1.5) < 0.01)
  assert.ok(Math.abs(g.player.pos.y - 0.84375) < 1e-4 && Math.abs(g.player.pos.z - g.h.pos.z) < 1e-9)
  g.vehicles.leave()
  assert.deepEqual([g.h.riders.length, g.player.pos.y, g.player.riding], [0, 0, false])
  assert.ok(Math.hypot(g.player.pos.x - g.h.pos.x, g.player.pos.z - g.h.pos.z) > 0.9)
})

test('没装鞍的马不听人的，也没有跳跃条', () => {
  const g = setup()
  const h = g.add<Horse>('horse')
  h.tameTo(PLAYER_ID)
  g.animals.use(h)
  assert.equal(g.vehicles.riding, h)
  g.keys.input.forward = 1
  h.goals.add = () => h.goals
  ;(h.goals as unknown as { choose(): void }).choose = () => {}
  g.run(20)
  assert.ok(Math.abs(h.pos.z - 1.5) < 0.01)
  assert.equal(g.vehicles.jumper, null)
})

test('按住空格攒力气，10 tick 最满，松开才跳；攒得越满跳得越高', () => {
  const height = (hold: number) => {
    const g = rider()
    g.h.retrain({ jump: 0.7 })
    g.run(1)
    assert.equal(g.vehicles.jumper, g.h)
    g.keys.input.jump = true
    g.run(hold + 1)
    const full = g.vehicles.charge
    assert.equal(g.h.pos.y, 0, '按着的时候不跳')
    g.keys.input.jump = false
    let top = 0
    g.run(30, () => void (top = Math.max(top, g.h.pos.y)))
    return [full, top]
  }
  const [a, b, c] = [height(3), height(10), height(40)]
  assert.ok(Math.abs(height(11)[0] - 0.9) < 1e-9, '过了头就往下掉')
  assert.ok(Math.abs(a[0] - 0.3) < 1e-9 && Math.abs(b[0] - 1) < 1e-9 && c[0] > 0.8 && c[0] < 0.82, `${a[0]} ${b[0]} ${c[0]}`)
  assert.ok(b[1] > c[1] && c[1] > a[1] && b[1] > 2.5, `${a[1]} ${b[1]} ${c[1]}`)
})

test('抬着前腿走不动；停一下再跑蹄声从头来；改本事不会把血补满；mod 不让就永远驯不服；骑着野马按 E 没反应', () => {
  const g = rider()
  g.run(3)
  g.keys.input.forward = 1
  g.h.whinny()
  g.run(10)
  assert.ok(Math.abs(g.h.pos.z - 1.5) < 0.01, `${g.h.pos.z}`)
  g.run(60)
  assert.ok(g.h.pos.z < 0)
  const wood = { step: 'block.stone.step' } as never
  for (let i = 0; i < 9; i++) g.h.hoofs(wood)
  assert.notEqual(g.h.hoofs(wood)[0]?.[0], 'entity.horse.step_wood')
  g.keys.input.forward = 0
  g.run(1)
  assert.equal(g.h.hoofs(wood)[0][0], 'entity.horse.step_wood')
  g.h.vitals.health = 10
  g.h.retrain({ speed: 0.3 })
  assert.equal(g.h.vitals.health, 10)

  const n = setup({ on: (e) => e === 'tame' })
  const h = n.add<Horse>('horse')
  h.temper = 100
  n.animals.use(h)
  assert.equal(n.vehicles.openOwn(), false)
  assert.equal(n.opened.length, 0)
  n.run(1500)
  assert.deepEqual([h.tamed, n.vehicles.riding], [false, null])
})

test('马摔疼了，背上的人也疼；野马把人甩下来，脾气加 5；甩多了就服了', () => {
  const g = rider()
  g.vitals.food.saturation = 0
  g.h.vitals.causeFallDamage(20, 1)
  assert.deepEqual([g.h.vitals.maxHealth - g.h.vitals.health, 20 - g.vitals.health], [7, 7])

  const w = setup()
  const h = w.add<Horse>('horse')
  let falls = 0
  for (let i = 0; i < 60 && !h.tamed; i++) {
    w.animals.use(h)
    const t = h.temper
    w.run(2000, () => {
      // 每 tick 看一眼：下来了就停
    })
    if (h.tamed) break
    falls++
    assert.equal(w.vehicles.riding, null)
    assert.equal(h.temper, t + 5)
    w.player.pos = { x: h.pos.x + 1, y: 0, z: h.pos.z }
  }
  assert.ok(h.tamed, `甩了 ${falls} 次`)
  assert.equal(h.owner, PLAYER_ID)
  assert.equal(w.vehicles.riding, h, '服了就还坐着')
})

test('准星、箭：骑着的时候不会射到自己的马，别人的箭射得到', () => {
  const g = rider()
  const target = mobTarget(g.h)
  const owner = { pos: g.player.pos, width: 0.6, height: 1.8, ride: g.h, hurtByArrow: () => false }
  const shot = (o: unknown) => {
    const a = new Arrow(1.5, 1.2, 1.5, o as never, 2)
    a.velocity = { x: 0, y: 0, z: 1 }
    const before = g.h.vitals.health
    a.tick({ shape: () => EMPTY, block: () => BlockType.air, targets: () => [target] })
    g.h.vitals.invulnerableTime = 0
    return g.h.vitals.health < before
  }
  assert.equal(shot(owner), false)
  assert.equal(shot({ ...owner, ride: null }), true)
})

test('存档：骑着马存的，读回来还坐在那匹马上', () => {
  const g = rider()
  const back = loadMob(JSON.parse(JSON.stringify(g.h))) as Horse
  const n = setup()
  n.player.pos = { ...g.player.pos }
  n.vehicles.rideBack = 20
  n.vehicles.sitBack()
  assert.equal(n.vehicles.riding, null)
  n.entities.mobs.push(back)
  n.vehicles.sitBack()
  assert.equal(n.vehicles.riding, back)
  assert.deepEqual([back.saddle?.item, back.owner], ['minecraft:saddle', PLAYER_ID])
})

// ---------------------------------------------------------------- 马背上的格子

test('马背上的格子：鞍、马铠放得对地方，马没有箱子，驴有 15 格；Shift 点去该去的地方', () => {
  const inv: (ItemStack | null)[] = Array(41).fill(null)
  const h = createMob('horse', 0, 0, 0) as Horse
  h.tameTo(PLAYER_ID)
  const m = new HorseMenu(h, inv)
  assert.equal(m.size, 2)
  const wild = new HorseMenu(createMob('horse', 0, 0, 0) as Horse, inv)
  assert.equal(wild.click(0, st('saddle'), false)?.item, 'minecraft:saddle', '没驯服的装不上')
  assert.equal(m.click(0, st('saddle', { count: 2 }), false)?.count, 1, '只放得下一个')
  m.quickMove(0)
  assert.deepEqual([h.saddle, inv[8]?.item], [null, 'minecraft:saddle'], '从最后一格往前放')
  inv[8] = null
  inv[0] = st('saddle')
  inv[1] = st('iron_horse_armor')
  inv[2] = st('wolf_armor')
  for (const i of [0, 1, 2]) m.quickMove(m.menuIndexOfInventory(i))
  assert.deepEqual([h.saddle?.item, h.armor?.item, h.vitals.armor], ['minecraft:saddle', 'minecraft:iron_horse_armor', 5])
  assert.deepEqual([inv[0], inv[1], inv.findIndex((s) => s?.item === 'minecraft:wolf_armor')], [null, null, 9], '没处放的在快捷栏和背包之间挪')
  // 手上拿着的：不对的放不上去，马铠换一副
  assert.equal(m.click(0, st('dirt'), false)?.item, 'minecraft:dirt')
  assert.equal(m.click(1, st('diamond_horse_armor'), false)?.item, 'minecraft:iron_horse_armor')
  assert.deepEqual([h.vitals.armor, h.vitals.toughness], [11, 2])
  assert.equal(m.click(0, null, false)?.item, 'minecraft:saddle')
  assert.equal(h.saddle, null)
  m.quickMove(1)
  assert.deepEqual([h.armor, h.vitals.armor], [null, 0])

  const d = createMob('donkey', 0, 0, 0) as Horse
  d.tameTo(PLAYER_ID)
  d.use({ ...({} as MobWorld), sparkle: () => {} }, { item: 'minecraft:chest', sneaking: false, by: PLAYER_ID })
  const k = new HorseMenu(d, inv)
  assert.deepEqual([k.size, k.wears], [17, null])
  inv[3] = st('apple', { count: 40 })
  k.quickMove(k.menuIndexOfInventory(3))
  assert.deepEqual([d.items[0]?.count, inv[3]], [40, null])
  inv[4] = st('golden_horse_armor')
  k.quickMove(k.menuIndexOfInventory(4))
  assert.deepEqual([d.armor, d.items[1]?.item], [null, 'minecraft:golden_horse_armor'], '驴穿不了马铠，当成东西放进箱子')
  k.quickMove(2)
  assert.equal(d.items[0], null)
  // 死了全掉出来，箱子也掉
  assert.deepEqual(d.belongings.map((s) => s.item).sort(), ['minecraft:chest', 'minecraft:golden_horse_armor'])
})

test('蹲着右键打开马背；没驯服的打不开', () => {
  const g = setup()
  const h = g.add<Horse>('horse')
  g.keys.sneaking = true
  g.animals.use(h)
  assert.deepEqual([g.opened.length, g.vehicles.riding], [0, h], '野马蹲着点也是骑上去')
  g.vehicles.leave()
  h.tameTo(PLAYER_ID)
  g.animals.use(h)
  assert.deepEqual([g.opened, g.vehicles.riding], [[h], null])
})

// ---------------------------------------------------------------- 狼

test('主人打谁狼咬谁，谁打主人狼咬谁；坐着的不动；咬死的算主人的；苦力怕不碰', () => {
  const g = setup()
  const w = g.add<Wolf>('wolf', 2.5, 0.5)
  w.tameTo(PLAYER_ID)
  const cow = g.add('cow', 4.5, 0.5)
  cow.hurtByPlayer = 0
  let last = 0
  let credited = false
  g.run(100, () => {
    credited ||= cow.vitals.health < 10 && cow.hurtByPlayer < last
    last = cow.hurtByPlayer
  })
  assert.ok(credited && cow.vitals.health < 10)

  const s = setup()
  const d = s.add<Wolf>('wolf', 2.5, 0.5)
  d.tameTo(PLAYER_ID)
  const z = s.add<Monster>('zombie', 5.5, 0.5)
  s.animals.attackedBy(z)
  s.run(20)
  assert.equal(d.foe, z)
  const c = s.add<Monster>('creeper', 5.5, 3.5)
  d.foe = null
  z.removed = true
  s.entities.mobs.splice(s.entities.mobs.indexOf(z), 1)
  s.animals.attackedBy(c)
  s.run(20)
  assert.equal(d.foe, null)
  // 坐着的不去
  d.order(true)
  s.run(4)
  s.animals.attackedBy(s.add<Monster>('zombie', 6.5, 0.5))
  s.run(10)
  assert.equal(d.foe, null)
})

test('野狼：打一只，附近的一起上；自己的狼不会跟着打主人', () => {
  const g = setup()
  const pack = [0, 1, 2].map((i) => g.add<Wolf>('wolf', 4.5 + i, 4.5))
  const mine = g.add<Wolf>('wolf', 6.5, 6.5)
  mine.tameTo(PLAYER_ID)
  pack[0].hurtBy('player_attack', 1, { byPlayer: true })
  g.run(4)
  assert.deepEqual(pack.map((w) => w.foe), ['player', 'player', 'player'])
  assert.ok(pack[0].angry && pack[0].tail > 1.5)
  assert.notEqual(mine.foe, 'player') // 它去咬主人刚打的那只
  g.run(100)
  assert.ok(g.vitals.health < 20)
})

test('走远了狼传送过来；坐着的留在原地', () => {
  const g = setup()
  const [a, b] = [g.add<Wolf>('wolf', 2.5, 0.5), g.add<Wolf>('wolf', 2.5, 2.5)]
  for (const w of [a, b]) w.tameTo(PLAYER_ID)
  b.order(true)
  g.run(4)
  assert.equal(b.sitting, true)
  g.player.pos = { x: 60.5, y: 0, z: 0.5 }
  g.run(40)
  assert.ok(Math.abs(a.pos.x - 60.5) < 12, `${a.pos.x}`) // 落地以后可能又闲逛了几步
  assert.ok(Math.abs(b.pos.x - 2.5) < 1)
})

test('主人失手打到自己的狼，它不还手；坐着的挨了打会站起来；野的和认了主的不生宝宝', () => {
  const g = setup()
  const w = g.add<Wolf>('wolf')
  w.tameTo(PLAYER_ID)
  w.hurtBy('player_attack', 1, { byPlayer: true })
  g.run(20)
  assert.equal(w.foe, null)

  const s = setup()
  const d = s.add<Wolf>('wolf')
  d.tameTo(PLAYER_ID)
  d.order(true)
  s.run(4)
  assert.equal(d.sitting, true)
  d.hurtBy('on_fire', 1)
  s.run(4)
  assert.deepEqual([d.ordered, d.sitting], [false, false])

  const [a, b] = [createMob('wolf', 0, 0, 0), createMob('wolf', 0, 0, 0)] as Wolf[]
  a.tameTo(PLAYER_ID)
  assert.deepEqual([a.matches(b), b.matches(a)], [false, false])
  b.tameTo(PLAYER_ID)
  assert.equal(a.matches(b), true)
  b.sitting = true
  assert.equal(a.matches(b), false, '坐着的不行')
})

test('边边角角：狼铠裂几道、修多少、虚空挡不住；半空中坐不下；宝宝的本事出了界弹回来；猫的几样', () => {
  const armor = (damage: number) => cracks({ item: 'minecraft:wolf_armor', count: 1, damage })
  assert.deepEqual([0, 3, 4, 19, 20, 43, 44, 63].map(armor), [0, 0, 1, 1, 2, 2, 3, 3])
  const g = setup()
  const w = g.add<Wolf>('wolf')
  w.tameTo(PLAYER_ID)
  w.armor = { item: 'minecraft:wolf_armor', count: 1, damage: 40 }
  g.inventory.slots[0] = st('armadillo_scute', { count: 2 })
  w.order(true)
  g.run(4)
  g.animals.use(w)
  assert.deepEqual([w.armor.damage, g.inventory.slots[0]?.count], [32, 1])
  w.vitals.invulnerableTime = 0
  w.hurtBy('generic_kill', 6)
  assert.deepEqual([w.vitals.health, w.armor.damage], [34, 32])

  const air = setup()
  const f = air.add<Wolf>('wolf')
  f.body.pos.y = 20
  f.body.onGround = false
  f.tameTo(PLAYER_ID)
  f.order(true)
  air.run(3)
  assert.equal(f.sitting, false)

  const d = (v: number) => ({ nextInt: () => 0, nextDouble: () => v, nextFloat: () => v, nextBoolean: () => false })
  assert.ok(Math.abs(inherit(15, 15, [15, 30], d(0)) - 17.25) < 1e-9, '低到 12.75，弹回 17.25')
  assert.ok(Math.abs(inherit(30, 30, [15, 30], d(1)) - 27.75) < 1e-9)

  const pair = (a: MobKind, b: MobKind) => {
    const [p, q] = [createMob(a, 0, 0, 0), createMob(b, 0, 0, 0)] as Horse[]
    for (const h of [p, q]) {
      h.tameTo(PLAYER_ID)
      h.love = 600
    }
    return p.matches(q)
  }
  assert.deepEqual([pair('horse', 'donkey'), pair('mule', 'mule'), pair('horse', 'mule'), pair('mule', 'donkey')], [true, false, false, false])

  let no = true
  const c = setup({ on: (n) => n === 'tame' && no })
  const k = c.add<Cat>('cat')
  k.ticks = 3000
  assert.equal(k.fades, true)
  k.dice = lucky
  c.inventory.slots[0] = st('cod', { count: 9 })
  c.animals.use(k)
  assert.equal(k.tame, false)
  no = false
  c.animals.use(k)
  assert.deepEqual([k.tame, k.fades], [true, false])
  k.vitals.health = 2
  c.animals.use(k)
  assert.equal(k.vitals.health, 4)
  c.inventory.slots[0] = st('cod')
  c.animals.use(k)
  assert.equal(k.vitals.health, 5, '手上最后一条只算 1')
})

test('湿了上岸抖水', () => {
  const g = setup()
  const w = g.add<Wolf>('wolf')
  w.tameTo(PLAYER_ID)
  w.order(true)
  g.run(3)
  w.wet = true
  const ids = listen(() => g.run(50))
  assert.ok(ids.includes('entity.wolf.shake'))
  assert.deepEqual([w.wet, w.shaking], [false, false])
})

// ---------------------------------------------------------------- 猫

test('野猫见人就跑，拿着鱼站着不动它自己过来，人一动又跑', () => {
  const g = setup()
  const c = g.add<Cat>('cat', 5.5, 0.5)
  g.run(60)
  assert.ok(Math.hypot(c.pos.x - 0.5, c.pos.z - 0.5) > 7, `${c.pos.x},${c.pos.z}`)
  const n = setup()
  const k = n.add<Cat>('cat', 6.5, 0.5)
  k.goals.remove((k as unknown as { shy: never }).shy)
  n.inventory.slots[0] = st('salmon')
  n.run(160)
  assert.ok(Math.hypot(k.pos.x - 0.5, k.pos.z - 0.5) < 3.2, `${k.pos.x},${k.pos.z}`)
  // 它偶尔会信任这个人（原版每 600 tick 抽一次），这里不要
  const { tempt } = k as unknown as { tempt: { running: boolean; trusts: boolean } }
  tempt.trusts = false
  n.player.pos.x += 0.5
  n.run(2)
  assert.equal(tempt.running, false)
})

test('猫、豹猫、鸡一样摔不疼；豹猫喂熟了只是不怕人，不认主；不熟的久了会消失', () => {
  const g = setup()
  const o = g.add<Ocelot>('ocelot')
  o.vitals.causeFallDamage(30, 1)
  assert.equal(o.vitals.health, 10)
  o.ticks = 3000
  assert.equal(o.fades, true)
  g.inventory.slots[0] = st('cod', { count: 5 })
  o.dice = lucky
  g.player.pos = { x: 2.5, y: 0, z: 1.5 }
  for (let i = 0; i < 3 && !o.trusting; i++) {
    g.run(3)
    g.animals.use(o)
  }
  assert.deepEqual([o.trusting, o.fades], [true, false])
})

test('苦力怕躲猫，骷髅躲狼；别的怪物不躲', () => {
  const away = (kind: MobKind, from: MobKind) => {
    const g = setup({ mode: 'creative' })
    const pet = g.add<Wolf | Cat>(from, 10.5, 10.5)
    pet.tameTo('nobody')
    pet.order(true)
    g.run(3)
    const m = g.add<Monster>(kind, 13.5, 10.5) as Monster & { goal: string }
    let [far, flee] = [3, 0]
    g.run(80, () => {
      far = Math.max(far, Math.hypot(m.pos.x - pet.pos.x, m.pos.z - pet.pos.z))
      flee += Number(m.goal === 'flee')
    })
    return flee > 5 ? far : 0
  }
  assert.ok(away('creeper', 'cat') > 6)
  assert.ok(away('skeleton', 'wolf') > 6)
  const g = setup()
  const z = g.add<Monster>('zombie', 13.5, 10.5) as Monster & { goal: string }
  g.add<Cat>('cat', 12.5, 10.5)
  g.run(10, () => assert.notEqual(z.goal, 'flee'))
})

test('生宝宝：两只认了主的狼，小狼也认主，项圈是两种颜色混的', () => {
  const g = setup()
  const [a, b] = [g.add<Wolf>('wolf', 1.5, 1.5), g.add<Wolf>('wolf', 2.5, 1.5)]
  for (const w of [a, b]) {
    w.tameTo(PLAYER_ID)
    w.love = 600
    w.variant = 'snowy'
  }
  a.collar = 0 // 白
  b.collar = 11 // 蓝
  g.run(120)
  const kid = g.entities.mobs.find((m) => m.isBaby) as Wolf
  assert.deepEqual([kid?.kind, kid?.owner, kid?.variant, kid?.collar], ['wolf', PLAYER_ID, 'snowy', 3], '白 + 蓝 = 淡蓝')
  assert.ok(a.age > 0 && a.love === 0)
})

// ---------------------------------------------------------------- 刷出来

test('豹猫：丛林的怪物表里抽到，只在海平面以上的草地、树叶上，第一只大的、后面都是小的', () => {
  const spawn = (floor: string, y = 70) => {
    const F = S(floor)
    const w: NaturalWorld = {
      hostile: { skyDarken: 0, light: () => ({ sky: 15, block: 15 }) } as unknown as NaturalWorld['hostile'],
      difficulty: 'normal', minY: y - 1, state: (_x, h) => (h < y ? F : BlockType.air), surface: () => y - 1, seaLevel: 63,
      monsters: () => [{ type: 'minecraft:ocelot', weight: 2, minCount: 3, maxCount: 3 }], chunks: () => Array.from({ length: 25 }, (_, i): [number, number] => [(i % 5) + 2, Math.floor(i / 5) - 2]), players: [{ x: 0, y, z: 0 }], spawn: { x: 1000, z: 1000 }, mobs: [], random: Math.random
    }
    for (let i = 0; i < 400; i++) spawnMonsters(w)
    return w.mobs
  }
  const got = spawn('grass_block[snowy=false]')
  assert.ok(got.length > 10 && got.every((m) => m instanceof Ocelot))
  const kids = got.filter((m) => m.isBaby).length
  assert.ok(kids > 0 && kids < got.length)
  assert.ok(spawn('jungle_leaves').length > 0)
  assert.equal(spawn('stone').length, 0)
  assert.equal(spawn('grass_block[snowy=false]', 50).length, 0)
})

// ---------------------------------------------------------------- 目标

test('目标系统：小的先、占着同样东西的被挤掉、blocked 的不许用、不能挤的挤不掉', () => {
  const log: string[] = []
  class G extends Goal {
    want = false
    constructor(readonly n: string, readonly uses: number, override readonly yields = true, override readonly everyTick = false) {
      super()
    }
    canUse() {
      return this.want
    }
    override start() {
      log.push(`+${this.n}`)
    }
    override stop() {
      log.push(`-${this.n}`)
    }
    override tick() {
      log.push(this.n)
    }
  }
  const got = (f: () => void) => ((log.length = 0), f(), log.join(' '))
  const [run, look, stroll, firm] = [new G('跑', MOVE), new G('看', LOOK, true, true), new G('逛', MOVE | LOOK), new G('硬', MOVE, false)]
  const g = new Goals().add(1, run).add(5, stroll).add(6, look).add(7, firm)
  stroll.want = look.want = true
  assert.equal(got(() => g.choose()), '+逛 逛')
  run.want = true
  assert.equal(got(() => g.choose()), '-逛 +跑 +看 跑 看', '跑挤掉了逛，空出来的看给别人')
  assert.equal(got(() => g.run(false)), '看', '中间那一 tick 只跑每 tick 都要的')
  g.blocked = MOVE
  look.want = false
  assert.equal(got(() => g.choose()), '-跑 -看')
  g.blocked = 0
  run.want = stroll.want = false
  firm.want = true
  got(() => g.choose())
  run.want = true
  assert.equal(got(() => g.choose()), '硬')
  assert.equal(g.running(firm), true)
  g.remove(firm)
  assert.equal(got(() => g.choose()), '+跑 跑')
  assert.equal(got(() => g.clear()), '-跑')
})

test('猫：主人睡觉它过来趴着，早上叼来东西；自己趴床上、坐在箱子上，箱子开着就不坐', () => {
  const g = setup({ floor: 'stone' })
  const c = g.add<Cat>('cat', 3.5, 0.5)
  c.tameTo(PLAYER_ID)
  g.at.set('0,0,0', S('red_bed[facing=north,part=head]'))
  g.at.set('0,0,1', S('red_bed[facing=north,part=foot]'))
  const gifts: Vec3[] = []
  const w = { ...g.world(), gift: (p: Vec3) => void gifts.push(p), timeOfDay: 0.78, random: () => 0.5 } as MobWorld
  const bed = { x: 0.5, y: 0.6, z: 0.5 }
  const sleep = (sleeping: number | undefined, slept: number) => ({ ...w, player: { ...w.player!, ...bed, sleeping, slept } })
  let i = 0
  for (; i < 200 && !c.lying; i++) c.tick(sleep(i, i))
  assert.ok(c.lying, '趴下了')
  for (; i < 220; i++) c.tick(sleep(i, i))
  for (let k = 0; k < 4; k++) c.tick(sleep(undefined, 120))
  assert.deepEqual([c.relaxed, gifts.length], [false, 1])
  // 没睡够不送
  const lazy = (n: number) => {
    gifts.length = 0
    for (let k = 0; k < 60; k++) c.tick(sleep(k, k))
    for (let k = 0; k < 4; k++) c.tick(sleep(undefined, n))
    return gifts.length
  }
  assert.equal(lazy(50), 0)

  const onto = (block: string, opened = false) => {
    const s = setup()
    const k = s.add<Cat>('cat', 3.5, 0.5)
    k.tameTo(PLAYER_ID)
    s.player.pos = { x: 5.5, y: 0, z: 0.5 }
    s.at.set('6,0,3', S(block))
    const o = { ...s.world(), opened: () => opened } as MobWorld
    let [sat, lay, shut] = [false, false, false]
    for (let t = 0; t < 900; t++) {
      k.tick(o)
      if (k.pos.y > 0.4 && Math.floor(k.pos.x) === 6 && Math.floor(k.pos.z) === 3) [sat, lay] = [sat || k.sitting, lay || k.lying]
      shut ||= catOn(s.entities.mobs, 6, 0, 3)
    }
    return [sat, lay, shut]
  }
  assert.deepEqual(onto('chest[facing=north]'), [true, false, true], '猫坐着箱子就打不开')
  assert.deepEqual(onto('chest[facing=north]', true)[0], false)
  assert.deepEqual(onto('red_bed[facing=north,part=foot]')[1], true)
})

test('自己找吃的：野狼咬羊、狼见了骷髅就咬（认了主的也咬），豹猫抓鸡；认了主的狼不咬羊', () => {
  const chase = (kind: MobKind, prey: MobKind, tame = false) => {
    const g = setup({ mode: 'creative' })
    const m = g.add<Wolf | Ocelot>(kind, 10.5, 10.5)
    if (tame) (m as Wolf).tameTo(PLAYER_ID)
    g.player.pos = { x: 12.5, y: 0, z: 14.5 }
    const p = g.add(prey, 14.5, 10.5)
    // 骷髅怕狼，会跑掉：只看这段时间里盯上过没有
    let once = false
    g.run(100, () => void (once ||= m.foe === p))
    return once || p.vitals.health < p.vitals.maxHealth
  }
  assert.deepEqual([chase('wolf', 'sheep'), chase('wolf', 'sheep', true), chase('wolf', 'skeleton', true), chase('wolf', 'cow'), chase('ocelot', 'chicken')], [true, false, true, false, true])
})

test('公开版：主世界也有动物了，下界只有炽足兽（v49），末地没有', () => {
  assert.deepEqual(defaultBiome('demo:plains').creatures.map((c) => c.type.slice(10)), ['sheep', 'pig', 'chicken', 'cow', 'horse', 'donkey', 'wolf'])
  assert.deepEqual([defaultBiome('minecraft:nether_wastes'), defaultBiome('minecraft:the_end')].map((b) => b.creatures.map((c) => c.type.slice(10))), [['strider'], []])
})

test('刷出来的一群马一个毛色，五匹里大约一匹小马；狼看群系', () => {
  const g = setup()
  const list = Array.from({ length: 40 }, (_, i) => ({ type: 'horse', x: 1 + (i % 8) * 2, y: 0, z: 1 + Math.floor(i / 8) * 2, yaw: 0 }))
  g.entities.onSpawns(0, 0, list)
  const horses = g.entities.mobs as Horse[]
  assert.equal(horses.length, 40)
  assert.equal(new Set(horses.map((h) => h.coat)).size, 1)
  assert.ok(new Set(horses.map((h) => h.marks)).size > 1 && new Set(horses.map((h) => h.stats.speed)).size > 30)
  // 小马是抽签的，多放几群再数
  for (const cx of [2, 3, 4]) g.entities.onSpawns(cx, 0, list)
  const kids = horses.filter((h) => h.isBaby).length
  assert.ok(kids > 5 && kids < 80, `160 匹里有 ${kids}`)
  g.entities.onSpawns(1, 0, [{ type: 'wolf', x: 20, y: 0, z: 3, yaw: 0, biome: 'minecraft:snowy_taiga' }])
  assert.equal((g.entities.mobs.at(-1) as Wolf).variant, 'ashen')
})

// ---------------------------------------------------------------- 声音

test('马狼猫用到的每个声音都合得出来、有字幕', () => {
  const ids = [
    ...['horse', 'donkey', 'mule'].flatMap((k) => ['ambient', 'angry', 'hurt', 'death', 'eat', 'jump'].map((v) => `entity.${k}.${v}`)),
    ...['land', 'saddle', 'armor', 'breathe', 'gallop', 'step', 'step_wood'].map((v) => `entity.horse.${v}`),
    'entity.donkey.chest', 'entity.mule.chest',
    ...['ambient', 'growl', 'whine', 'pant', 'shake', 'hurt', 'death', 'step'].map((v) => `entity.wolf.${v}`),
    ...['ambient', 'stray_ambient', 'purr', 'purreow', 'beg_for_food', 'eat', 'hurt', 'death'].map((v) => `entity.cat.${v}`),
    ...['ambient', 'hurt', 'death'].map((v) => `entity.ocelot.${v}`),
    ...['damage', 'crack', 'break', 'repair'].map((v) => `item.wolf_armor.${v}`),
    'item.armor.equip_wolf', 'item.armor.unequip_wolf'
  ]
  for (const id of ids) {
    assert.ok(variants(id) > 0, id)
    assert.ok(subtitleOf(id, MOB_NAMES), id)
  }
  assert.equal(subtitleOf('entity.horse.step_wood', MOB_NAMES), '脚步声')
})
