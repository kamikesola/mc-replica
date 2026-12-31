/**
 * v49：猪、炽足兽在游戏里的那一层：装鞍、骑上去、甩杆子、摔疼、下来、存档、下界里刷、背着谁、联机、mod。
 * 和原版比数的在 mounts49.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { still, type Person } from '../src/control/person'
import { createMob, loadMob } from '../src/entity/bestiary'
import { emptyGear, type Mob } from '../src/entity/mob'
import { flick, isLured, isMount, LURES, type Lured } from '../src/entity/mount'
import type { NaturalWorld } from '../src/entity/natural'
import { ZombifiedPiglin } from '../src/entity/piglin'
import { findPath, onLava, standable } from '../src/entity/path'
import { Pig } from '../src/entity/pig'
import { type CreatureSpawner, spawnForChunk } from '../src/entity/spawn'
import { Strider } from '../src/entity/strider'
import { dressStrider, spawnStriders } from '../src/entity/striderSpawn'
import type { MobKind } from '../src/entity/types'
import { FLUID_KIND, FluidKind } from '../src/terrain/blocks'
import { defaultBiome } from '../src/terrain/worldgen/biome/Biome'
import { ears } from '../src/sound/bus'
import { subtitleOf } from '../src/sound/subtitles'
import { variants } from '../src/sound/synth'
import { far, flat, type Far } from './far'
import { hold, open, S, type World } from './realm'
import { OFFHAND } from '../src/items/inventory'

const STICK = { pig: 'carrot_on_a_stick', strider: 'warped_fungus_on_a_stick' } as const
type Kind = keyof typeof STICK
/** 装好鞍的一只 */
const steed = <T extends Mob & Lured>(w: World, kind: Kind, x = 0.5, z = 0.5): T => {
  const m = w.mob<T>(kind, x, z)
  m.saddle = { item: 'minecraft:saddle', count: 1 }
  return m
}
/** 一片岩浆海，底下是石头 */
const sea = (v: { put(x: number, y: number, z: number, n: string): void }, r = 24) => {
  for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) for (const y of [-1, -2]) v.put(x, y, z, 'lava')
}
const listen = <T>(f: () => T): string[] => {
  const got: string[] = []
  const { hear } = ears
  ears.hear = (s) => void got.push(s.id)
  f()
  ears.hear = hear
  return got
}
const go = (p: Person, deg = 0): void => {
  p.head.rotation.y = ((180 - deg) * Math.PI) / 180
}

test('装鞍、骑上去：手上没有杆子坐得上去，它不听；拿出来就往看的方向走，收起来就不听了', () => {
  for (const kind of ['pig', 'strider'] as const) {
    const w = open()
    const m = w.mob<Mob & Lured>(kind, 2.5, 0.5)
    const on = (): unknown => w.me.vehicles.riding
    assert.ok(isMount(m) && isLured(m))
    w.me.animals.use(m)
    assert.equal(on(), null, '没有鞍，坐不上去')
    hold(w.me, 'saddle')
    const heard = listen(() => w.me.animals.use(m))
    assert.deepEqual([m.saddle?.item, w.me.held], ['minecraft:saddle', null])
    assert.ok(heard.includes(`entity.${kind}.saddle`))
    assert.equal(on(), null, '装鞍的那一下不骑')
    w.me.animals.use(m)
    assert.equal(on() === m, true)
    assert.equal(w.me.vehicles.driving, null, '空着手，它不听')
    w.run(5)
    assert.equal(m.driven, false)

    hold(w.me, STICK[kind === 'pig' ? 'strider' : 'pig'])
    w.run(3)
    assert.equal(m.driven, false, '拿错了杆子')
    hold(w.me, STICK[kind])
    go(w.me, 0)
    const from = { ...m.pos }
    w.run(40)
    assert.ok(m.driven)
    assert.equal(w.me.vehicles.driving as unknown, m)
    assert.ok(m.pos.z - from.z > 1 && Math.abs(m.pos.x - from.x) < 0.5, `${kind} 往南走了 ${m.pos.z - from.z}`)
    assert.equal(w.me.player.pos.z, m.pos.z)
    go(w.me, 90)
    const turn = { ...m.pos }
    w.run(40)
    assert.ok(m.pos.x - turn.x < -1, '看西边就往西走')

    // 拿在左手也行
    w.me.inventory.slots[w.me.slot] = null
    w.run(2)
    assert.equal(m.driven, false)
    w.me.inventory.slots[OFFHAND] = { item: `minecraft:${STICK[kind]}`, count: 1 }
    w.run(2)
    assert.equal(m.driven, true)
    w.me.vehicles.getOff()
    assert.deepEqual([w.me.vehicles.riding, m.riders.length, m.reins, m.thuds.size], [null, 0, null, 0])
  }
})

test('甩杆子：跑得快一阵；掉的耐久是 7 和 1，用坏了剩一根钓鱼竿，附魔还在；创造模式不掉；已经在跑就不算', () => {
  assert.deepEqual({ ...LURES }, { 'minecraft:carrot_on_a_stick': 7, 'minecraft:warped_fungus_on_a_stick': 1 })
  for (const kind of ['pig', 'strider'] as const) {
    const w = open()
    flat({ a: w, b: w } as unknown as Far, -1, -24, 24, -24, 24, 'stone')
    const m = steed(w, kind)
    hold(w.me, STICK[kind])
    w.me.animals.use(m)
    go(w.me, 0)
    const walk = (n: number) => {
      const z = m.pos.z
      w.run(n)
      return m.pos.z - z
    }
    w.run(20)
    const slow = walk(40)
    assert.equal(w.me.vehicles.flick(), true)
    assert.equal(w.me.held!.damage, LURES[m.lure])
    assert.ok(m.boosting && m.boostTotal >= 140 && m.boostTotal <= 980)
    m.boostTotal = 140
    assert.equal(w.me.vehicles.flick(), false)
    assert.equal(w.me.held!.damage, LURES[m.lure])
    w.run(50)
    const fast = walk(40)
    assert.ok(fast > slow * 1.9 && fast < slow * 2.2, `${kind}：${slow} → ${fast}`)
    w.run(60)
    assert.equal(m.boosting, false)

    // 快坏了：杆子没了，钓鱼竿还在
    const last = { ...w.me.held!, damage: kind === 'pig' ? 18 : 99, enchantments: { 'minecraft:mending': 1 } }
    w.me.inventory.slots[w.me.slot] = last as never
    assert.equal(w.me.vehicles.flick(), true)
    assert.equal(w.me.held!.item, 'minecraft:fishing_rod')
    assert.equal(w.me.held!.damage, undefined)
    assert.deepEqual((w.me.held as unknown as typeof last).enchantments, last.enchantments)
    w.run(2)
    assert.equal(m.driven, false, '钓鱼竿它不认')
    m.boosting = false
    assert.deepEqual(flick(m, { item: m.lure, count: 1 }, () => 0, false), { item: m.lure, count: 1 })
    m.boosting = false
    m.saddle = null
    assert.equal(flick(m, { item: m.lure, count: 1 }, () => 0), null)
  }
})

test('喂它：猪吃萝卜不骑；炽足兽吃诡异菌；小的装不上鞍', () => {
  const w = open()
  const pig = steed(w, 'pig')
  hold(w.me, 'carrot', 3)
  w.me.animals.use(pig)
  assert.deepEqual([w.me.held!.count, w.me.vehicles.riding, pig.love > 0], [2, null, true])
  const s = steed(w, 'strider', 3.5, 0.5)
  hold(w.me, 'warped_fungus', 3)
  const heard = listen(() => w.me.animals.use(s))
  assert.deepEqual([w.me.held!.count, w.me.vehicles.riding, s.love > 0], [2, null, true])
  assert.ok(heard.includes('entity.strider.eat'))
  for (const kind of ['pig', 'strider'] as const) {
    const m = w.mob<Mob & Lured>(kind, -3.5, 0.5)
    m.age = -100
    m.syncBody()
    hold(w.me, 'saddle')
    w.me.animals.use(m)
    assert.deepEqual([m.saddle, w.me.held?.count], [null, 1])
  }
})

test('摔下去：猪背上的人按自己掉了多高算；炽足兽掉进岩浆海里谁也不疼', () => {
  const w = open()
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) for (let y = 0; y < 8; y++) w.put(x, y, z, 'stone')
  const pig = steed(w, 'pig')
  pig.body.pos = { x: 0.5, y: 8, z: 0.5 }
  hold(w.me, STICK.pig)
  w.me.animals.use(pig)
  go(w.me, 0)
  const [a, b] = [pig.vitals.health, w.me.vitals.health]
  let sore = b
  w.run(80, () => ((sore = Math.min(sore, w.me.vitals.health)), pig.body.onGround && pig.pos.y < 1))
  w.run(3)
  sore = Math.min(sore, w.me.vitals.health)
  assert.ok(pig.pos.y < 1)
  assert.deepEqual([a - pig.vitals.health, b - sore], [5, 5])

  const v = open()
  sea(v)
  const s = steed<Strider>(v, 'strider')
  s.body.pos = { x: 0.5, y: 12, z: 0.5 }
  hold(v.me, STICK.strider)
  v.me.animals.use(s)
  v.run(60)
  assert.ok(Math.abs(s.pos.y + 0.5) < 0.2, `浮在岩浆面上 ${s.pos.y}`)
})

test('炽足兽过岩浆海：人不着火；上了岸发抖、走得慢；自己会回岩浆里；脚步声不一样；水里、雨里疼', () => {
  const w = open()
  sea(w)
  for (let x = -24; x <= 24; x++) for (let z = 10; z <= 24; z++) for (const y of [-1, -2]) w.put(x, y, z, 'netherrack')
  const s = steed<Strider>(w, 'strider')
  s.body.pos = { x: 0.5, y: -0.5, z: 0.5 }
  hold(w.me, STICK.strider)
  w.me.animals.use(s)
  go(w.me, 0)
  w.run(8)
  assert.equal(s.cold, false)
  let z = s.pos.z
  const wading = listen(() => w.run(25))
  const hot = s.pos.z - z
  assert.ok(wading.includes('entity.strider.step_lava') && !wading.includes('entity.strider.step'))
  w.run(200, () => s.pos.z > 12)
  assert.ok(s.pos.z > 12, `${hot} ${JSON.stringify(s.pos)}`)
  assert.ok(s.cold)
  z = s.pos.z
  const ashore = listen(() => w.run(25))
  const cold = s.pos.z - z
  assert.ok(ashore.includes('entity.strider.step') && !ashore.includes('entity.strider.step_lava'))
  assert.ok(cold < hot * 0.6, `${hot} → ${cold}`)
  assert.deepEqual([w.me.vitals.health, w.me.vitals.fireTicks > 0], [20, false])

  w.me.vehicles.getOff()
  w.me.inventory.slots[w.me.slot] = null
  w.me.teleport(20.5, 0, 22.5)
  w.run(1500, () => !s.cold)
  assert.equal(s.cold, false, '自己走回岩浆里了')

  const wet = open()
  wet.put(3, 0, 3, 'water')
  const t = wet.mob<Strider>('strider', 3.5, 3.5)
  wet.run(3)
  assert.ok(t.vitals.health < 20)
  const rain = open()
  rain.t.weather.rainingAt = () => true
  const u = rain.mob<Strider>('strider', 3.5, 3.5)
  rain.run(3)
  assert.ok(u.vitals.health < 20)
  const pig = rain.mob<Pig>('pig', -3.5, 3.5)
  rain.run(3)
  assert.equal(pig.vitals.health, 10)
})

test('存档：鞍还在；骑在背上的一起存、一起回来；打死了掉鞍和线，背上的下来', () => {
  const w = open()
  const s = steed<Strider>(w, 'strider', 3.5, 3.5)
  const rider = createMob('zombified_piglin', 3.5, 0, 3.5)
  rider.gear = { ...emptyGear(), main: { item: s.lure, count: 1 } }
  const e = w.realm.entities
  e.mount(rider, s, true)
  w.run(3)
  assert.ok(rider.pos.y > 0.9, `坐在背上 ${rider.pos.y}`)
  ;(e as unknown as { spawned: Set<string> }).spawned.add('0,0')
  const saved = JSON.parse(JSON.stringify(e.save('0,0')))
  const mine = saved.find((m: { type: string }) => /strider/.test(JSON.stringify(m)) )
  assert.equal(saved.length, 1, '背上的只存一次')
  assert.deepEqual([mine.saddled, mine.riders.length], [true, 1])

  const v = open()
  const back = v.realm.entities as unknown as { revive(s: unknown): void; mobs: Mob[] }
  back.revive(mine)
  assert.deepEqual(back.mobs.map((m) => m.kind), ['strider', 'zombified_piglin'])
  const [m, r] = back.mobs as [Strider, Mob]
  assert.deepEqual([!!m.saddle, m.riders[0] === r, r.riding === m, r.gear?.main?.item], [true, true, true, s.lure])
  v.run(5)
  assert.ok(r.pos.y > 0.9)

  const pig = loadMob(JSON.parse(JSON.stringify(steed(open(), 'pig').toJSON()))) as Pig
  assert.equal(pig.saddle?.item, 'minecraft:saddle')

  s.hurtBy('player_attack', 100, {})
  w.run(25)
  const got = w.realm.drops.map((d) => d.stack.item)
  assert.ok(got.includes('minecraft:saddle') && got.includes('minecraft:string'), got.join())
  assert.equal(rider.riding, null)
  assert.ok(e.mobs.includes(rider))
})

test('读档的时候骑着猪：坐回去', () => {
  const w = open()
  const pig = steed(w, 'pig', 1.5, 0.5)
  w.me.vehicles.rideBack = 20
  w.run(3)
  assert.equal(w.me.vehicles.riding, pig)
})

// ---------------------------------------------------------------- 刷

/** 下界的一片：y 0 到 31 是岩浆（中间一根石柱），往上空着，y 120 起是顶 */
const deep = (x: number, y: number, z: number): number => (y < 0 ? S('bedrock') : y < 32 ? (Math.abs(x) % 16 < 3 && Math.abs(z) % 16 < 3 ? S('netherrack') : S('lava')) : y >= 120 && y < 128 ? S('netherrack') : 0)

test('区块生成：下界的动物表里只有炽足兽，一次一两只，都放在岩浆面上；没有顶的算法找不到地方', () => {
  const { creatures, creatureProbability: probability } = defaultBiome('minecraft:nether_wastes')
  assert.deepEqual(creatures, [{ type: 'minecraft:strider', weight: 60, minCount: 1, maxCount: 2 }] satisfies CreatureSpawner[])
  const level = { minY: 0, height: 256, seaLevel: 32, ceiling: true, state: deep, brightness: () => 15, biome: () => 'minecraft:nether_wastes', creatures: () => ({ spawners: creatures, probability }), biomeInTag: () => false }
  let n = 0
  let bare = 0
  for (let cx = 0; cx < 400; cx++) {
    for (const m of spawnForChunk(level, 42n, cx, 3)) {
      n++
      assert.deepEqual([m.type.replace('minecraft:', ''), m.y], ['strider', 31])
      assert.equal(FLUID_KIND[deep(Math.floor(m.x), m.y, Math.floor(m.z))], FluidKind.lava)
    }
    bare += spawnForChunk({ ...level, ceiling: false }, 42n, cx, 3).length
  }
  assert.ok(n > 30 && n < 120, `400 个区块放了 ${n} 只`)
  assert.equal(bare, 0)
})

test('背着谁：三十分之一是拿杆子的僵尸猪灵（自己带鞍），剩下的十分之一是小的；同一群后来的一半是小的', () => {
  let seed = 5
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const n = { piglin: 0, baby: 0, young: 0 }
  const N = 6000
  for (let i = 0; i < N; i++) {
    const s = createMob('strider', 0, 0, 0) as Strider
    const r = dressStrider(s, random, i % 2 === 0)
    if (r?.kind === 'zombified_piglin') {
      n.piglin++
      assert.deepEqual([r.gear?.main?.item, s.saddle?.item, s.isBaby], [s.lure, 'minecraft:saddle', false])
    } else if (r) {
      n.baby++
      assert.deepEqual([r.kind, r.isBaby, s.saddle, s.isBaby], ['strider', true, null, false])
    } else if (s.isBaby) {
      n.young++
      assert.equal(i % 2, 1)
    }
  }
  const near = (got: number, p: number) => assert.ok(Math.abs(got / N - p) < 0.012, `${got / N} 应该在 ${p} 左右`)
  near(n.piglin, 1 / 30)
  near(n.baby, 29 / 300)
  near(n.young, (0.5 * 0.5 * 29 * 9) / 300)
})

test('自己刷：下界、每 400 刻、离人 24 到 128 格、上限；灵魂沙峡谷更少；mod 拦得住', () => {
  let seed = 11
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const chunks: [number, number][] = []
  for (let x = -8; x <= 8; x++) for (let z = -8; z <= 8; z++) chunks.push([x, z])
  const world = (more: Partial<NaturalWorld> = {}) => {
    const mobs: Mob[] = []
    const w = { minY: 0, state: deep, surface: () => 40, players: [{ x: 0, y: 32, z: 0 }], spawn: { x: 9999, y: 0, z: 0 }, chunks: () => chunks, mobs, random, difficulty: 'normal', seed: 1n, moonPhase: 0, ...more } as unknown as NaturalWorld
    const run = (ticks: number) => {
      for (let t = 1; t <= ticks; t++) spawnStriders(w, t, (s, r) => void mobs.push(s, ...(r ? [r] : [])))
      return mobs.filter((m) => m.kind === 'strider' && !(m as Strider).riding)
    }
    return { w, mobs, run }
  }
  assert.equal(world().run(399).length, 0)
  const a = world().run(400 * 60)
  assert.ok(a.length >= 5, `刷了 ${a.length} 只`)
  for (const m of a) {
    const d = Math.hypot(m.pos.x, m.pos.y - 32, m.pos.z)
    assert.ok(d > 24 && d <= 129, `${d}`)
    assert.equal(FLUID_KIND[deep(Math.floor(m.pos.x), m.pos.y, Math.floor(m.pos.z))], FluidKind.lava)
  }
  // 9 倍的区块里最多十只上下（一群刷到一半不停）
  assert.ok(world().run(400 * 600).length <= 12)
  assert.equal(world({ allow: () => false }).run(400 * 60).length, 0)
  const one = world({ cost: () => ({ charge: 0.7, energy_budget: 0.0001 }) }).run(400 * 200)
  assert.equal(one.length, 1, '一个电荷都不让多，就只有第一只')
  assert.equal(world({ players: [] as never }).run(4000).length, 0)
})

// ---------------------------------------------------------------- 联机

/** 客人骑着 kind 在 n 刻里乱走 */
async function trip(kind: Kind, o: Parameters<typeof far>[0], land: (v: Far) => void, n: number) {
  const v = await far(o)
  land(v)
  const m = steed(v.a, kind)
  if (kind === 'strider') m.body.pos = { x: 0.5, y: -0.5, z: 0.5 }
  hold(v.p, STICK[kind])
  v.p.teleport(0.5, 0.5, 0.5)
  await v.go(12)
  v.p.vehicles.ride(m)
  await v.go(14)
  assert.equal(v.me.vehicles.driving?.constructor, m.constructor, '客人知道自己在骑')
  v.mine.clear()
  v.me.input = still()
  return { v, m, n }
}

test('隔着三百毫秒骑猪：台阶、水、蜘蛛网、灵魂沙，主人算到的每一步和客人先走的一位不差', async () => {
  const { v, m } = await trip('pig', { mode: 'creative' }, (v) => {
    for (const w of [v.a, v.b])
      for (let x = -24; x <= 24; x++)
        for (let z = -24; z <= 24; z++) {
          const k = Math.abs(x * 7 + z * 13)
          w.put(x, -1, z, k % 17 === 0 ? 'soul_sand' : k % 23 === 0 ? 'water' : k % 29 === 0 ? 'blue_ice' : 'stone')
          if (Math.abs(x) === 24 || Math.abs(z) === 24) for (let y = 0; y < 3; y++) w.put(x, y, z, 'stone')
          else if (k % 41 === 0) w.put(x, 0, z, 'stone_slab')
          else if (k % 47 === 0) w.put(x, 0, z, 'cobweb')
        }
  }, 0)
  const n = v.ahead.corrected
  await v.go(1500, () => {
    if (v.roll(5) === 0) v.me.head.rotation.y += (v.roll(100) - 50) / 50
  })
  assert.ok(v.agree() > 1400, `比了 ${v.agree()} 步`)
  assert.equal(v.ahead.corrected, n)
  assert.ok(m.driven)
  await v.same()
})

test('隔着三百毫秒骑炽足兽：岩浆、岸、台阶、沉下去又浮上来，一位不差', async () => {
  const { v, m } = await trip('strider', { mode: 'creative', jitter: 2 }, (v) => {
    for (const w of [v.a, v.b])
      for (let x = -24; x <= 24; x++)
        for (let z = -24; z <= 24; z++) {
          const k = Math.abs(x * 5 + z * 11)
          const wall = Math.abs(x) === 24 || Math.abs(z) === 24
          w.put(x, -2, z, 'lava')
          w.put(x, -1, z, wall || (x > 8 && z > 0) ? 'netherrack' : 'lava')
          if (wall) for (let y = 0; y < 3; y++) w.put(x, y, z, 'netherrack')
          else if (k % 43 === 0) w.put(x, 0, z, 'nether_brick_slab')
        }
  }, 0)
  const n = v.ahead.corrected
  const seen = new Set<boolean>()
  await v.go(1500, () => {
    if (v.roll(6) === 0) v.me.head.rotation.y += (v.roll(100) - 50) / 50
    seen.add((m as unknown as Strider).cold)
  })
  assert.ok(v.agree() > 1400, `比了 ${v.agree()} 步`)
  assert.equal(v.ahead.corrected, n)
  assert.equal(seen.size, 2, '岩浆里、岸上都走过')
  await v.same()
})

test('客人甩杆子：主人说了才跑快，跑起来以后两边还是一样；换到空手的格子，两边同一步不听了', async () => {
  const { v, m } = await trip('pig', {}, (v) => flat(v, -1, -24, 24, -24, 24, 'stone'), 0)
  await v.go(20)
  const his = v.me.vehicles.riding as unknown as Pig
  v.me.rightTap()
  await v.go(10)
  assert.ok(m.boosting && his.boosting, '主人收到了，客人也知道了')
  assert.equal(v.p.held?.damage, 7)
  m.boostTotal = 200
  await v.go(10)
  v.mine.clear()
  const n = v.ahead.corrected
  await v.go(40)
  assert.ok(v.agree() > 30)
  assert.equal(v.ahead.corrected, n)

  // 不听他的了：怎么走是主人的事，客人看着
  v.me.slot = 5
  await v.go(40)
  assert.deepEqual([m.driven, v.me.vehicles.driving], [false, null])
  assert.ok(Math.hypot(his.pos.x - m.pos.x, his.pos.z - m.pos.z) < 1, '客人看见的和主人的差不多')
  assert.equal(v.me.vehicles.riding, his)
  v.me.slot = 0
  await v.go(20)
  v.mine.clear()
  v.did.clear()
  await v.go(40)
  assert.ok(v.agree() > 30)
  assert.ok(m.driven)
  assert.equal(v.me.vehicles.driving, his)
  await v.same()
})

test('客人自己右键骑上去：当场就坐上了；空着手骑上去等主人说；下来站的地方两边一样', async () => {
  for (const kind of ['pig', 'strider'] as const) {
    const v = await far()
    const m = steed(v.a, kind, 2.5, 0.5)
    m.body.velocity = { x: 0, y: 0, z: 0 }
    hold(v.p, STICK[kind])
    v.p.teleport(0.5, 0, 0.5)
    await v.go(12)
    const his = v.b.realm.entities.mobs[0]
    const face = () => {
      const d = [his.pos.x - v.me.player.pos.x, his.pos.y + 0.5 - v.me.player.pos.y - v.me.eye, his.pos.z - v.me.player.pos.z]
      v.me.head.rotation.set(Math.atan2(d[1], Math.hypot(d[0], d[2])), Math.atan2(-d[0], -d[2]), 0)
    }
    face()
    v.me.input = still()
    await v.go(1)
    face()
    v.me.rightTap()
    assert.equal(v.me.vehicles.riding, his, `${kind}：没等主人`)
    await v.go(14)
    assert.equal(v.p.vehicles.riding, m)
    v.mine.clear()
    await v.go(30)
    assert.ok(v.agree() > 20)
    Object.assign(v.me.input, { sneak: true })
    await v.go(14)
    assert.deepEqual([v.me.vehicles.riding, v.p.vehicles.riding], [null, null])
    assert.deepEqual(v.me.player.pos, v.p.player.pos)
    await v.same()
  }
})

test('客人看得见炽足兽背着谁，鞍、发抖都看得见', async () => {
  const v = await far()
  const s = steed<Strider>(v.a, 'strider', 4.5, 4.5)
  const r = createMob('zombified_piglin', 4.5, 0, 4.5)
  v.a.realm.entities.mount(r, s, true)
  await v.go(14)
  const [his, on] = ['strider', 'zombified_piglin'].map((k) => v.b.realm.entities.mobs.find((m) => m.kind === (k as MobKind))!) as [Strider, Mob]
  assert.deepEqual([on.riding === his, his.riders[0] === on, !!his.saddle, his.cold], [true, true, true, true])
  assert.ok(on.pos.y > 0.9)
  await v.same()
})

// ---------------------------------------------------------------- mod、声音

test('mod：saddled、setSaddled；mount 拦得住；别的生物没有', () => {
  const w = open()
  const pig = w.mob<Pig>('pig', 2.5, 0.5)
  const [p, h, c] = [pig, w.mob('horse', 4.5, 0.5), w.mob('cow', 6.5, 0.5)].map((m) => w.me.animals.handle(m, () => true))
  assert.deepEqual([p.saddled, p.setSaddled(), p.saddled, pig.saddle?.item], [false, true, true, 'minecraft:saddle'])
  assert.deepEqual([h.setSaddled(), h.setTame(), h.setSaddled(), h.saddled], [false, true, true, true])
  assert.deepEqual([c.saddled, c.setSaddled()], [false, false])
  const got: unknown[] = []
  let stop = true
  w.on('mount', (e: { entity: string; cancel(): void }) => (got.push(e.entity), stop && e.cancel()))
  w.me.animals.use(pig)
  assert.equal(w.me.vehicles.riding, null)
  stop = false
  w.me.animals.use(pig)
  assert.equal(w.me.vehicles.riding, pig)
  assert.deepEqual(got, ['minecraft:pig', 'minecraft:pig'])
  assert.deepEqual([p.setSaddled(false), p.saddled, w.me.vehicles.driving], [true, false, null])
})

test('声音：每一样都有自己的声音和字幕', () => {
  const names = { strider: '炽足兽', pig: '猪' }
  for (const id of ['strider.ambient', 'strider.happy', 'strider.retreat', 'strider.hurt', 'strider.death', 'strider.eat', 'strider.saddle', 'strider.step', 'strider.step_lava', 'pig.saddle']) {
    assert.ok(variants(`entity.${id}`) > 0, id)
    assert.ok(subtitleOf(`entity.${id}`, names), id)
  }
})

test('僵尸猪灵骑着炽足兽：它带路，在岩浆海上到处走，掉不进去；惹毛了就骑着追过来', () => {
  const jockey = (x: number, z: number) => {
    const w = open()
    sea(w, 40)
    const s = steed<Strider>(w, 'strider', x, z)
    s.body.pos = { x, y: -0.5, z }
    const r = createMob('zombified_piglin', x, 1, z) as ZombifiedPiglin
    r.gear = { ...emptyGear(), main: { item: s.lure, count: 1 } }
    w.realm.entities.mount(r, s, true)
    w.me.teleport(-20.5, 0, -20.5)
    w.put(-21, -1, -21, 'netherrack')
    return { w, s, r }
  }
  const { w, s, r } = jockey(8.5, 8.5)
  assert.deepEqual([r.steers === s, s.led, s.steers], [true, true, null])
  let far = 0
  const from = { ...s.pos }
  w.run(3000, () => {
    far = Math.max(far, Math.hypot(s.pos.x - from.x, s.pos.z - from.z))
    assert.ok(s.pos.y > -1.2 && r.vitals.health === 20, `${s.pos.y}`)
    return false
  })
  assert.ok(far > 4, `走开过 ${far} 格`)
  assert.equal(r.riding, s)

  const b = jockey(-8.5, -20.5)
  b.w.run(5)
  b.r.provoke()
  const gap = () => Math.hypot(b.s.pos.x - b.w.me.player.pos.x, b.s.pos.z - b.w.me.player.pos.z)
  const n = b.w.run(300, () => b.w.me.vitals.health < 20)
  assert.ok(n < 300 && gap() < 4, `${n} 刻，还差 ${gap()} 格`)
})

test('骑着它、手上刚换成杆子：第一步就和主人的一样，不会先窜出去再拉回来', async () => {
  const v = await far()
  for (const w of [v.a, v.b]) sea(w)
  const s = steed<Strider>(v.a, 'strider')
  s.body.pos = { x: 0.5, y: -0.5, z: 0.5 }
  hold(v.p, STICK.strider)
  v.p.teleport(0.5, 0.5, 0.5)
  await v.go(12)
  v.p.vehicles.ride(s)
  v.me.input = still()
  // 先跑一阵，再把杆子收起来，等它停稳
  await v.go(25)
  s.goals.choose = () => {}
  v.me.slot = 5
  await v.go(200)
  assert.equal(v.me.vehicles.driving, null)
  assert.ok(v.me.vehicles.wheel)
  const from = s.pos.z
  v.mine.clear()
  v.did.clear()
  const n = v.ahead.corrected
  v.me.slot = 0
  await v.go(30)
  assert.ok(v.agree() > 25)
  assert.equal(v.ahead.corrected, n)
  assert.ok(Math.abs(s.pos.z - from) > 3)
})

test('上了岸找岩浆：先看近的，同样近先看同一层；盖住了的不算；找到了就走过去', () => {
  const look = (cells: [number, number, number, string?][]) => {
    const w = open()
    flat({ a: w, b: w } as unknown as Far, -1, -12, 12, -12, 12, 'stone')
    flat({ a: w, b: w } as unknown as Far, -2, -12, 12, -12, 12, 'stone')
    for (const [x, y, z, n] of cells) w.put(x, y, z, n ?? 'lava')
    const s = w.mob<Strider>('strider', 0.5, 0.5)
    w.run(1)
    const goal = (s.goals as unknown as { list: { goal: { find?(): { x: number; y: number; z: number } | null } }[] }).list.map((e) => e.goal).find((g) => g.find)!
    return { w, s, to: goal.find!() }
  }
  assert.deepEqual(look([[5, -1, 0], [0, -1, 3]]).to, { x: 0, y: -1, z: 3 })
  assert.deepEqual(look([[-4, -1, 2], [4, -1, 5]]).to, { x: -4, y: -1, z: 2 })
  // 同一层的远一点也先去；下一层的要敞着口
  assert.deepEqual(look([[2, -2, 0], [2, -1, 0, 'air'], [6, -1, 0]]).to, { x: 6, y: -1, z: 0 })
  assert.deepEqual(look([[2, -2, 0], [2, -1, 0, 'air']]).to, { x: 2, y: -2, z: 0 })
  assert.deepEqual(look([[3, 0, 0]]).to, { x: 3, y: 0, z: 0 })
  assert.equal(look([[3, -1, 0], [3, 0, 0, 'stone']]).to, null)
  assert.equal(look([[8, -1, 0]]).to, null, '只找 8 格以内')
  const { w, s } = look([[4, -1, 0], [4, -1, 1], [5, -1, 0], [5, -1, 1]])
  s.world = Object.create(s.world, { random: { value: () => 0 } })
  assert.ok(w.run(1200, () => s.body.inLava) < 1200)
})

test('下来以后它变回自己的样子：台阶、空中的速度、快跑不带到平时', () => {
  for (const kind of ['pig', 'strider'] as const) {
    const w = open()
    const m = steed(w, kind)
    hold(w.me, STICK[kind])
    w.me.animals.use(m)
    w.run(5)
    assert.deepEqual([m.body.stepHeight, m.body.airSpeed! > 0], [1, true])
    w.me.vehicles.getOff()
    w.run(1)
    assert.deepEqual([m.body.stepHeight, m.body.airSpeed], [m.type.attributes!.step_height, null])
  }
})

test('它走的路：岩浆、火、岩浆块随便踩，水绕开；普通的动物反过来', () => {
  const cells = new Map<string, number>()
  const w = { block: (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (y < 0 ? S('netherrack') : 0) }
  const put = (x: number, y: number, z: number, n: string) => void cells.set(`${x},${y},${z}`, S(n))
  const stands = (feet?: typeof onLava) => (n: string, y = -1) => {
    cells.clear()
    put(0, y, 0, n)
    return (feet?.standable ?? standable)(w, 0, 0, 0, 1.7)
  }
  assert.deepEqual(['netherrack', 'magma_block', 'water'].map((n) => stands(onLava)(n)), [true, true, false])
  assert.deepEqual(['fire', 'water', 'cactus', 'stone'].map((n) => stands(onLava)(n, 0)), [true, false, false, false])
  assert.deepEqual(['netherrack', 'magma_block', 'water'].map((n) => stands()(n)), [true, false, true])
  cells.clear()
  put(0, 0, 0, 'lava')
  assert.equal(onLava.standable(w, 0, 0, 0, 1.7), true, '脚踩在最上面那格岩浆里')
  assert.equal(onLava.standable(w, 0, 1, 0, 1.7), false, '面上那格不算')
  // 中间一条水沟，旁边有口子
  cells.clear()
  for (let z = -4; z <= 3; z++) for (const y of [-1, 0]) put(3, y, z, 'water')
  const path = findPath(w, { x: 0, y: 0, z: 0 }, { x: 6, y: 0, z: 0 }, 1.7, 600, { feet: onLava })!
  assert.deepEqual(path.at(-1), { x: 6, y: 0, z: 0 })
  assert.ok(path.every((n) => n.x !== 3 || n.z > 3), '绕过去的')
})

test('背着谁的、骑着谁的不走传送门：单独一只才算', () => {
  const [s, r] = [createMob('strider', 0, 0, 0) as Strider, createMob('zombified_piglin', 0, 0, 0)]
  assert.deepEqual([s.alone, r.alone], [true, true])
  s.riders.push(r)
  r.riding = s
  assert.deepEqual([s.alone, r.alone], [false, false])
  s.drop(r)
  r.riding = null
  assert.deepEqual([s.alone, r.alone], [true, true])
})
