/**
 * v41：凋灵和信标在游戏里的那一层：叫出来、炸开、三个头打谁、头颅砸中、玫瑰、下界之星、血条、存档；信标亮灭、付钱、给效果、mod 事件。
 * 和原版比数的在 wither41.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as THREE from 'three'
import { baseLevels, beaconTick, beamOf, newBeacon, TIERS, type BeaconEntity, type BeaconWorld } from '../src/beacon/beacon'
import { Beacons } from '../src/control/beacons'
import { Blast, type Blasted } from '../src/control/blast'
import { Bosses } from '../src/control/bosses'
import type { Me } from '../src/control/me'
import { EMPTY, type ShapeFn, type Vec3 } from '../src/control/physics'
import { Projectiles, type Shooter } from '../src/control/projectiles'
import { collisionBoxes } from '../src/control/shapes'
import { EntityManager } from '../src/entity'
import { createMob, loadMob } from '../src/entity/bestiary'
import { lineOfSight } from '../src/entity/clip'
import type { Mob, MobPlayer, MobWorld } from '../src/entity/mob'
import { mobTarget, type Monster } from '../src/entity/monster'
import { ThrownItem } from '../src/entity/thrown'
import type { MobKind } from '../src/entity/types'
import { BeaconMenu } from '../src/items/beaconMenu'
import type { ItemEntity } from '../src/items/entities'
import { ItemEntity as Dropped } from '../src/items/entities'
import { Inventory } from '../src/items/inventory'
import type { ItemStack } from '../src/items/items'
import Player from '../src/player'
import { Vitals } from '../src/player/vitals'
import { ears } from '../src/sound/bus'
import { BlockEntities, blockEntityFromNbt } from '../src/terrain/blockEntities'
import { BLOCK_OF, NAME_BY_BLOCK, parseState } from '../src/terrain/blocks'
import type { Wither } from '../src/wither/wither'

const S = (n: string): number => parseState(`minecraft:${n}`)!
const st = (item: string, count = 1): ItemStack => ({ item: `minecraft:${item}`, count })
const heard: string[] = []
ears.hear = (s) => void heard.push(s.id)
const F = JSON.parse(readFileSync(new URL('./fixtures/wither41.json', import.meta.url), 'utf8')) as Record<string, { in: string[]; out: string[] }[]>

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
  on?: (name: string, e: Record<string, unknown>) => boolean | Record<string, unknown>
  mode?: 'survival' | 'creative'
  difficulty?: 'peaceful' | 'easy' | 'normal' | 'hard'
  griefing?: boolean
}
/** y < 0 全是石头，(0.5, 0, 0.5) 站着一个人 */
function setup(o: Opts = {}) {
  Math.random = dice(1)
  const at = new Map<string, number>()
  const opts = { difficulty: 'normal' as NonNullable<Opts['difficulty']>, griefing: true, mode: 'survival' as const, ...o }
  const block = (x: number, y: number, z: number) => at.get(`${x},${y},${z}`) ?? (y < 0 ? S('stone') : 0)
  const shape: ShapeFn = (x, y, z) => (block(x, y, z) ? collisionBoxes(block(x, y, z)) : EMPTY)
  const blockEntities = new BlockEntities(() => -64)
  const put = (x: number, y: number, z: number, n: string | number) => void at.set(`${x},${y},${z}`, typeof n === 'number' ? n : S(n))
  const top = (x: number, z: number) => {
    for (let y = 40; y >= -64; y--) if (block(x, y, z)) return y
    return null
  }
  const terrain = {
    info: { minY: -64, height: 384 }, gameTick: 0, getBlock: block, updateBlock: put, blockEntities, topNonAirY: top, blockEntityChanged: () => {}, getChunk: () => ({ light: true }),
    placeWorld: { get: block, set: put }
  }
  const player = new Player()
  player.pos = { x: 0.5, y: 0, z: 0.5 }
  const vitals = new Vitals()
  vitals.difficulty = opts.difficulty
  const inventory = new Inventory()
  const events: [string, Record<string, unknown>][] = []
  const scripts = o.on
    ? {
        listens: () => true,
        emit: (n: string, e: Record<string, unknown>) => {
          events.push([n, e])
          const r = o.on!(n, e)
          return typeof r === 'object' ? { ...e, cancelled: false, ...r } : { ...e, cancelled: r }
        }
      }
    : null
  const boxes = { drops: [] as ItemEntity[] }
  const seen = (): MobPlayer => ({ ...player.pos, eyeY: player.pos.y + 1.62, held: null, off: null, alive: !vitals.dead, targetable: opts.mode === 'survival' && opts.difficulty !== 'peaceful', width: 0.6, height: 1.8 })
  const entities: EntityManager = new EntityManager({ ready: () => true, world: () => world(), addDrop: (d) => void boxes.drops.push(d) })
  entities.load(new Map())
  const me = {
    player, vitals, inventory, head: new THREE.Object3D(), entities, eye: 1.62, mode: opts.mode, slot: 0, scripts, terrain,
    get leader() {
      return me
    },
    get living() {
      return vitals.dead ? [] : [me]
    },
    hurtByMob: (by: { name: string }, type: string, n: number) => vitals.hurt(type, n, by.name || undefined),
    playerArrowTarget: () => target,
    enchantMods: [],
    get drops() {
      return boxes.drops
    }
  } as unknown as Me & Blasted & Shooter & { leader: Me; living: Me[] }
  const bosses = new Bosses(me, { difficulty: () => opts.difficulty, griefing: () => opts.griefing, dragon: () => null, puff: () => {}, swirl: () => {} })
  const beacons = new Beacons(me)
  const none = { blast: () => {}, targets: () => [], fireball: () => {} }
  const blast = new Blast({
    terrain: terrain as never,
    world: { block, shape },
    entities,
    people: () => [me],
    get drops() {
      return boxes.drops
    },
    set drops(l) {
      boxes.drops = l
    },
    dragons: () => none as never,
    frames: () => none as never,
    vehicles: () => none as never,
    set: put,
    loot: () => Promise.resolve(null),
    dropFurnaceXp: () => {},
    seen: () => {}
  })
  const target = { pos: player.pos, width: 0.6, height: 1.8, kind: 'player', hurtByArrow: () => true, hurtByThrown: () => {} }
  const projectiles = new Projectiles({
    terrain: terrain as never, entities, dragons: () => none as never, scripts: () => null, shape, block, inWater: () => false, living: () => (vitals.dead ? [] : [me]), personOf: (o) => (o === target ? me : null),
    difficulty: () => opts.difficulty, griefing: () => opts.griefing, others: () => [], drenched: () => [],
    explode: (x, y, z, r, more) => blast.explode(null, x, y, z, r, more),
    set: put, prime: () => {}, bullseye: () => {}, swirl: () => {}
  })
  const world = (): MobWorld =>
    ({
      block, shape, minY: -64, player: seen(), random: Math.random, setBlock: put, grass: { tall: 0, dirt: 0 }, drop: () => {}, adultNear: () => null, rainingAt: () => false, griefing: opts.griefing,
      nearMobs: (box: { intersects(b: unknown): boolean }) => entities.mobs.filter((m) => !m.dead && box.intersects(m.box)),
      boom: bosses.boom, grave: bosses.grave,
      spill: (s: ItemStack, p: Vec3, lasting?: boolean) => {
        const d = new Dropped(s, p, { x: 0, y: 0, z: 0 }, 10)
        if (lasting) d.age = -6000
        boxes.drops.push(d)
      },
      hostile: {
        difficulty: opts.difficulty, skyDarken: 0, isDay: false, light: () => ({ sky: 15, block: 0 }), lineOfSight: (a: Vec3, b: Vec3) => lineOfSight(shape, a, b), friends: () => [],
        attackPlayer: () => true, push: () => {}, shoot: () => {}, ignitePlayer: () => {},
        explode: (m: Monster, x: number, y: number, z: number, r: number) => blast.explode(m, x, y, z, r, { keepBlocks: !opts.griefing }),
        throwItem: (t: ThrownItem) => void entities.thrown.push(t),
        breakAt: (x: number, y: number, z: number) => put(x, y, z, 0)
      }
    }) as unknown as MobWorld
  const add = <T extends Mob>(kind: MobKind, x = 1.5, y = 0, z = 1.5): T => {
    const m = createMob(kind, x, y, z) as T
    entities.mobs.push(m)
    return m
  }
  const tick = (n = 1, each?: (i: number) => boolean | void): number => {
    for (let i = 0; i < n; i++) {
      if (each?.(i)) return i
      terrain.gameTick++
      entities.tick()
      const pw = projectiles.world()
      for (const t of entities.thrown) if (!t.removed) t.tick(pw)
      entities.thrown = entities.thrown.filter((t) => !t.removed)
      for (const [x, y, z, be] of [...blockEntities.entries()]) if (be.kind === 'beacon') beacons.tick(x, y, z, be)
    }
    return n
  }
  const items = () => boxes.drops.map((d) => d.stack.item.slice(10))
  const name = (x: number, y: number, z: number) => NAME_BY_BLOCK[BLOCK_OF[block(x, y, z)]].slice(10)
  return { opts, put, block, name, player, vitals, inventory, entities, bosses, beacons, blast, projectiles, world, add, tick, events, items, terrain, blockEntities, boxes }
}
type World = ReturnType<typeof setup>

/** 搭好凋灵，只差最后一个头 */
function altar(w: World, x = 10, y = 0, z = 0): void {
  for (const a of [-1, 0, 1]) w.put(x + a, y + 1, z, a ? 'soul_sand' : 'soul_soil')
  w.put(x, y, z, 'soul_sand')
  w.put(x - 1, y + 2, z, 'wither_skeleton_skull')
  w.put(x, y + 2, z, 'wither_skeleton_skull')
}
const crown = (w: World): Wither | null => {
  w.put(11, 2, 0, 'wither_skeleton_skull')
  return w.bosses.summon(11, 2, 0)
}

test('叫凋灵：最后放上一个头就出来，搭的那些没了；和平难度、头不够、mod 拦着就不出来', () => {
  const w = setup()
  altar(w)
  assert.equal(w.bosses.summon(10, 2, 0), null, '还差一个头')
  const m = crown(w)!
  assert.ok(m)
  assert.deepEqual([m.pos, m.invul, m.vitals.health], [{ x: 10.5, y: 0.55, z: 0.5 }, 220, 100])
  for (const [x, y] of [[9, 1], [10, 1], [11, 1], [10, 0], [9, 2], [10, 2], [11, 2]]) assert.equal(w.name(x, y, 0), 'air')
  assert.deepEqual(w.bosses.bars.map((b) => [b.text, b.color, b.progress]), [['凋灵', 'purple', 0]])
  assert.ok(w.bosses.gloomy)

  const calm = setup({ difficulty: 'peaceful' })
  altar(calm)
  assert.equal(crown(calm), null)
  assert.equal(calm.name(10, 1, 0), 'soul_soil')

  const modded = setup({ on: () => true })
  altar(modded)
  assert.equal(crown(modded), null)
  assert.deepEqual(modded.events[0], ['witherSummon', { x: 10.5, y: 0.55, z: 0.5 }])
  assert.equal(modded.name(11, 2, 0), 'wither_skeleton_skull')
})

test('刚出来 11 秒：伤不到、血一直长、不动；然后炸一下，全世界都听得见', () => {
  const w = setup({ mode: 'creative' })
  altar(w)
  const m = crown(w)!
  heard.length = 0
  w.tick(219)
  assert.equal(m.invul, 1)
  assert.equal(m.hurtBy('player_attack', 50, { byPlayer: true }), false)
  assert.ok(m.vitals.health >= 300, String(m.vitals.health))
  assert.ok(Math.abs(m.pos.x - 10.5) < 1e-6)
  assert.ok(!heard.includes('entity.wither.spawn'))
  assert.equal(w.name(10, -1, 0), 'stone')
  w.tick(1)
  assert.equal(m.invul, 0)
  assert.ok(heard.includes('entity.wither.spawn'))
  assert.equal(w.name(10, -1, 0), 'air', '炸了一个坑')
  assert.equal(m.vitals.health, 300, '自己炸不疼自己')
  assert.equal(w.bosses.bars[0].progress, 1)
})

test('打谁：最近的活物，亡灵不算；三个头都吐；弄死的原地一朵玫瑰', () => {
  const w = setup({ mode: 'creative' })
  const m = w.add<Wither>('wither', 0.5, 3, 0.5)
  const z = w.add('zombie', 3.5, 0, 0.5)
  const near = w.add('cow', 6.5, 0, 0.5)
  const far = w.add('cow', 0.5, 0, 14.5)
  w.put(6, -1, 0, 'grass_block')
  w.put(0, -1, 14, 'grass_block')
  let skulls = 0
  let sawZombie = false
  let graves = 0
  const { grave } = w.bosses
  w.bosses.grave = (at) => {
    graves++
    grave(at)
  }
  w.tick(3)
  assert.equal(m.prey[0], near)
  const shot = w.tick(200, () => {
    skulls = Math.max(skulls, w.entities.thrown.length)
    sawZombie ||= m.prey.includes(z)
    return near.dead && far.dead
  })
  assert.ok(shot < 200, '200 tick 还没打死两头牛')
  assert.ok(skulls > 0)
  w.tick(5)
  assert.ok(!sawZombie, '亡灵不打')
  // 开了的花可能又被下一颗头颅炸掉，所以数开了几次
  assert.equal(graves, 2)
})

test('中间的头：看见以后 41 tick 吐第一颗，以后每 40 tick 一颗；玩家是创造模式就不理', () => {
  const w = setup()
  const m = w.add<Wither>('wither', 0.5, 4, 8.5)
  m.next[0] = m.next[1] = 1e9
  w.vitals.maxHealth = w.vitals.health = 1e6
  const at: number[] = []
  let last = 0
  w.tick(170, (i) => {
    const n = w.entities.thrown.filter((t) => !Object.hasOwn(t, 'counted')).length
    if (n) at.push(i)
    for (const t of w.entities.thrown) Object.assign(t, { counted: true })
    last = i
  })
  assert.equal(last, 169)
  assert.ok(at.length >= 3, at.join())
  assert.ok(at[0] >= 40 && at[0] <= 46, `第一颗在 ${at[0]}`)
  assert.ok(at.slice(1).every((t, i) => t - at[i] === 40), at.join())
  assert.ok(w.vitals.health < 1e6)
  assert.ok(w.vitals.effects.has('wither'))
  // 两边的头也会挑上玩家；离开 30 格就算了
  m.next[0] = m.next[1] = 0
  w.tick(12)
  assert.deepEqual(m.prey, ['player', 'player', 'player'])
  w.player.pos = { x: 60.5, y: 0, z: 8.5 }
  w.tick(70)
  assert.deepEqual(m.prey, [null, null, null])

  const c = setup({ mode: 'creative' })
  const n = c.add<Wither>('wither', 0.5, 4, 8.5)
  c.tick(100)
  assert.deepEqual(n.prey, [null, null, null])
})

test('没人打的时候：到处慢慢飘，不钻地、也不飞上天；目标没了就换一个', () => {
  // 简单难度：两边的头不会往四周乱吐，地面不会被炸出坑
  const w = setup({ mode: 'creative', difficulty: 'easy' })
  const m = w.add<Wither>('wither', 0.5, 3, 0.5)
  let far = 0
  let high = 0
  w.tick(1500, () => {
    far = Math.max(far, Math.hypot(m.pos.x - 0.5, m.pos.z - 0.5))
    high = Math.max(high, m.pos.y)
  })
  assert.ok(far > 4, `最远飘了 ${far} 格`)
  assert.ok(high < 9 && m.pos.y >= 0, `最高 ${high}`)
  const cow = w.add('cow', m.pos.x + 6, 0, m.pos.z)
  const pig = w.add('pig', m.pos.x + 9, 0, m.pos.z)
  w.tick(3)
  assert.equal(m.prey[0], cow)
  cow.removed = true
  w.tick(4)
  assert.equal(m.prey[0], pig)
  // 谁打了它就先打谁
  const golem = w.add('iron_golem', m.pos.x + 20, 0, m.pos.z)
  assert.ok(m.hurtBy('mob_attack', 5, { by: '铁傀儡', byMob: golem }))
  w.tick(1)
  assert.equal(m.prey[0], golem)
})

test('血剩一半：箭射不中；亡灵伤不到它；挨了打 20 tick 以后把身边的方块撞碎', () => {
  const w = setup({ mode: 'creative' })
  const m = w.add<Wither>('wither', 0.5, 0, 0.5)
  for (let x = -2; x <= 2; x++) for (let y = 0; y < 5; y++) for (let z = -2; z <= 2; z++) if (Math.abs(x) + Math.abs(z)) w.put(x, y, z, 'obsidian')
  w.put(1, 0, 0, 'bedrock')
  w.put(0, 1, 1, 'water')
  assert.equal(m.hurtBy('arrow', 5, { byPlayer: true }), true)
  w.tick(19)
  assert.equal(w.name(-1, 0, 0), 'obsidian')
  w.tick(1)
  assert.equal(w.name(-1, 0, 0), 'air')
  assert.equal(w.name(1, 0, 0), 'bedrock')
  assert.equal(w.name(0, 1, 1), 'water')
  assert.equal(w.name(2, 0, 0), 'obsidian')
  assert.ok(heard.includes('entity.wither.break_block'))
  m.vitals.health = 150
  m.vitals.invulnerableTime = 0
  assert.ok(m.shielded)
  assert.equal(m.hurtBy('arrow', 5, { byPlayer: true }), false)
  assert.equal(m.hurtBy('player_attack', 5, { byPlayer: true }), true)
  const zombie = w.add('zombie', 3, 0, 0)
  assert.equal(m.hurtBy('mob_attack', 5, { by: '僵尸', byMob: zombie }), false)
  // 不经过 hurtBy 的也一样（卡在墙里、掉出世界）
  m.invul = 50
  m.vitals.invulnerableTime = 0
  assert.equal(m.vitals.hurt('in_wall', 1), false)
  assert.equal(m.vitals.hurt('out_of_world', 1), true)
  // 药水、坐船、传送门
  assert.equal(m.vitals.addEffect('slowness', 0, 100), false)
  assert.ok(m.aloof && !zombie.aloof)
})

test('头颅砸中：伤害、凋零多久、凋灵回多少血，和原版一样', () => {
  for (const c of F.hit) {
    const [kind, difficulty, health, left] = c.in
    const w = setup({ difficulty: difficulty as Opts['difficulty'], griefing: false })
    w.player.pos.x = 100
    const boss = createMob('wither', 40, 0, 40) as Wither
    boss.vitals.health = Number(health)
    const m = createMob(kind as MobKind, 20.5, 0, 20.5)
    if (left) m.vitals.health = Number(left)
    const t = new ThrownItem('wither_skull', 20.5, 0.5, 20.5, mobTarget(boss))
    // 原版那边只量砸中的那一下，炸的那一下不算：m 不在世界里，炸不到它
    w.projectiles.world().onHit(t, { target: mobTarget(m) })
    const [hp, fx, back] = /^([\d.]+),(.*),([\d.]+)$/.exec(c.out[0])!.slice(1)
    const what = c.in.join(' ')
    assert.ok(Math.abs(m.vitals.health - Number(hp)) < 1e-4, `${what}：${m.vitals.health}，原版 ${hp}`)
    assert.equal(boss.vitals.health, Number(back), what)
    const e = m.vitals.effects.get('wither')
    assert.equal(e ? `${e.amplifier} ${e.duration}` : '-', fx === '-' ? '-' : `${/amplifier:(\d+)/.exec(fx)![1]} ${/duration:(\d+)/.exec(fx)![1]}`, what)
  }
})

test('蓝头颅炸得开黑曜石，黑的不行；基岩都不行；关了 mobGriefing 只伤人', () => {
  const crater = (blue: boolean, griefing = true) => {
    const w = setup({ griefing, mode: 'creative' })
    for (let x = 18; x < 24; x++) for (let z = 18; z < 24; z++) for (let y = -4; y < 0; y++) w.put(x, y, z, x === 21 ? 'bedrock' : 'obsidian')
    const t = new ThrownItem('wither_skull', 20.5, 0.05, 20.5, mobTarget(createMob('wither', 40, 0, 40) as Monster))
    t.blue = blue
    w.projectiles.world().onHit(t, { x: 20, y: -1, z: 20, nx: 0, ny: 1, nz: 0 })
    let gone = 0
    for (let x = 18; x < 24; x++) for (let z = 18; z < 24; z++) for (let y = -4; y < 0; y++) if (!w.block(x, y, z)) gone++
    assert.equal(w.name(21, -1, 20), 'bedrock')
    return gone
  }
  assert.equal(crater(false), 0)
  assert.ok(crater(true) > 0)
  assert.equal(crater(true, false), 0)
})

test('凋灵玫瑰：最后是玩家打的就不算凋灵弄死的；种不下、关了 mobGriefing 掉一朵；碰着凋零', () => {
  const kill = (o: Opts, player: boolean, soil = 'grass_block') => {
    const w = setup({ mode: 'creative', ...o })
    w.put(5, -1, 5, soil)
    const boss = w.add<Wither>('wither', 20.5, 10, 20.5)
    const pig = w.add('pig', 5.5, 0, 5.5)
    pig.vitals.health = 5
    pig.hurtBy('wither_skull', 1, { by: '凋灵', byMob: boss })
    if (player) pig.hurtByPlayer = 0
    pig.vitals.invulnerableTime = 0
    pig.vitals.hurt('wither', 50)
    w.tick(4)
    return { w, planted: w.name(5, 0, 5) === 'wither_rose', dropped: w.items().includes('wither_rose') }
  }
  assert.deepEqual((({ planted, dropped }) => [planted, dropped])(kill({}, false)), [true, false])
  assert.deepEqual((({ planted, dropped }) => [planted, dropped])(kill({}, true)), [false, false])
  assert.deepEqual((({ planted, dropped }) => [planted, dropped])(kill({}, false, 'stone')), [false, true])
  assert.deepEqual((({ planted, dropped }) => [planted, dropped])(kill({ griefing: false }, false)), [false, true])
  const { w } = kill({}, false)
  const cow = w.add('cow', 5.5, 0, 5.5)
  w.tick(1)
  assert.ok([39, 40].includes(cow.vitals.effects.get('wither')?.duration ?? 0))
})

test('打死凋灵：一颗下界之星，在地上放得久；玩家打死的给 50 点经验', () => {
  const w = setup({ mode: 'creative' })
  const m = w.add<Wither>('wither', 5.5, 0, 5.5)
  m.vitals.health = 1
  assert.ok(m.hurtBy('player_attack', 20, { byPlayer: true }))
  assert.ok(m.dead)
  w.tick(1)
  assert.deepEqual(w.boxes.drops.map((d) => d.stack), [st('nether_star')])
  assert.equal(w.boxes.drops[0].age, -6000)
  assert.equal(w.entities.orbs.reduce((n, o) => n + (o as unknown as { value: number }).value, 0), 50)
  w.tick(30)
  assert.deepEqual(w.bosses.bars, [])
})

test('存档：还有几 tick 伤不到、多少血；和平难度下没了', () => {
  const m = createMob('wither', 1, 2, 3) as Wither
  m.arrive()
  m.invul = 77
  const back = loadMob(JSON.parse(JSON.stringify(m.toJSON()))) as Wither
  assert.deepEqual([back.kind, back.invul, back.vitals.health, back.persistent], ['wither', 77, 100, true])
  const w = setup({ difficulty: 'peaceful' })
  w.add('wither', 5, 0, 5)
  w.tick(2)
  assert.equal(w.entities.mobs.length, 0)
})

// ---------------------------------------------------------------- 信标

function pyramid(w: World, n: number, x = 5, y = 4, z = 5): BeaconEntity {
  for (let i = 1; i <= n; i++) for (let a = -i; a <= i; a++) for (let c = -i; c <= i; c++) w.put(x + a, y - i, z + c, 'iron_block')
  w.put(x, y, z, 'beacon')
  return w.blockEntities.getOrCreate(x, y, z, 'minecraft:beacon') as BeaconEntity
}

test('信标：搭好 4 秒之内亮，响一声；选好了才给效果；拆一块少一层，挡住了灭', () => {
  const w = setup()
  heard.length = 0
  const be = pyramid(w, 3)
  w.tick(79)
  assert.ok(!heard.includes('block.beacon.deactivate'), '没亮过就没有灭')
  w.tick(2)
  assert.equal(be.levels, 3)
  assert.ok(beamOf(be).length === 1)
  w.tick(20)
  assert.equal(heard.filter((h) => h === 'block.beacon.activate').length, 1, '只响一次')
  assert.equal(w.vitals.effects.size, 0)
  be.primary = 'speed'
  be.secondary = 'speed'
  w.tick(80)
  assert.deepEqual([w.vitals.effects.get('speed')?.amplifier, w.vitals.effects.get('speed')?.duration], [0, 300], '3 层没有第二个')
  assert.ok(heard.includes('block.beacon.ambient'))
  w.put(8, 1, 5, 'stone')
  w.tick(80)
  assert.equal(be.levels, 2)
  // 走出 30 格
  w.vitals.effects.clear()
  w.player.pos.x = 5 + 1 + 30 + 0.31
  w.tick(80)
  assert.equal(w.vitals.effects.size, 0)
  w.player.pos.x -= 0.02
  w.tick(80)
  assert.equal(w.vitals.effects.size, 1)
  // 头顶挡住：光柱没了，也不给效果了
  w.vitals.effects.clear()
  w.put(5, 9, 5, 'stone')
  w.tick(90)
  assert.deepEqual(beamOf(be), [])
  assert.equal(w.vitals.effects.size, 0)
  w.put(5, 9, 5, 'red_stained_glass')
  w.tick(90)
  assert.equal(beamOf(be)[1]?.color, 0xb02e26)
  assert.equal(w.vitals.effects.size, 1)
  // 底座全没了
  for (const x of [4, 5, 6]) w.put(x, 3, 5, 0)
  heard.length = 0
  w.tick(81)
  assert.equal(be.levels, 0)
  assert.ok(heard.includes('block.beacon.deactivate'))
})

test('一 tick 往上看 10 格：天越高，亮得越慢', () => {
  const be = newBeacon()
  const world = (top: number): BeaconWorld => ({ block: (_x, y) => (y === 0 ? S('beacon') : 0), name: (_x, y) => (y < 0 ? 'minecraft:iron_block' : 'minecraft:air'), minY: -64, height: 384, top: () => top, time: 1 })
  let n = 0
  for (; !beamOf(be).length; n++) beaconTick(be, 0, 0, 0, world(95), () => {})
  assert.equal(n, 10)
  assert.equal(baseLevels((_x, y) => (y >= -4 && y < 0 ? 'minecraft:gold_block' : 'minecraft:air'), 0, 0, 0, -64), 4)
})

test('信标的界面：够层数才能选，放一个绿宝石、点确定才换；4 层能升到 II 或者加生命恢复', () => {
  const inv: (ItemStack | null)[] = new Array(36).fill(null)
  inv[0] = st('emerald', 3)
  inv[1] = st('diamond')
  inv[9] = st('dirt', 5)
  const be = newBeacon()
  be.levels = 2
  let paid: ItemStack | null = null
  const m = new BeaconMenu(be, inv, (_a, _b, s) => ((paid = s), true))
  assert.deepEqual(TIERS.flat().map((e) => m.allows(e)), [true, true, true, true, false, false])
  m.pick('strength')
  assert.equal(m.primary, null)
  m.pick('haste')
  assert.ok(!m.ready && !m.confirm(), '还没付')
  // 别的放不进去；一叠也只放得下一个
  assert.deepEqual(m.click(0, st('dirt'), false), st('dirt'))
  assert.deepEqual(m.click(0, st('emerald', 3), false), st('emerald', 2))
  assert.ok(m.ready)
  assert.deepEqual(m.close(), [st('emerald')])
  // Shift + 点：单个的矿锭直接去付钱，一叠的只在背包里挪
  m.quickMove(m.menuIndexOfInventory(1))
  assert.equal(inv[1], null)
  assert.ok(m.ready)
  m.quickMove(m.menuIndexOfInventory(0))
  assert.equal(inv[0], null)
  assert.deepEqual(inv[10], st('emerald', 3))
  assert.ok(m.confirm())
  assert.deepEqual([paid, be.primary, be.secondary], [st('diamond'), 'haste', null])
  assert.ok(!m.ready, '付掉了')
  // 4 层
  be.levels = 4
  assert.ok(m.allows('haste', true) && m.allows('regeneration', true) && !m.allows('speed', true))
  m.pick('haste', true)
  assert.deepEqual(m.preview.map((g) => [g.effect, g.amplifier, g.ticks]), [['haste', 1, 340]])
  m.pick('speed')
  assert.equal(m.secondary, 'speed', '升到 II 跟着第一个走')
  m.pick('regeneration', true)
  m.pick('strength')
  assert.deepEqual(m.preview.map((g) => [g.effect, g.amplifier]), [['strength', 0], ['regeneration', 0]])
})

test('右键信标打开界面；mod：beacon 事件能改效果、能拦；不用付钱直接换', () => {
  const w = setup({ on: (n, e) => (n === 'beacon' ? { effects: [...(e.effects as object[]), { id: 'minecraft:night_vision', amplifier: 0, seconds: 20 }] } : false) })
  const be = pyramid(w, 1)
  let menu: BeaconMenu | null = null
  w.beacons.onOpen = (m) => void (menu = m)
  assert.ok(!w.beacons.use(5, 3, 5, w.inventory))
  assert.ok(w.beacons.use(5, 4, 5, w.inventory))
  assert.ok(menu!.be === be)
  assert.ok(w.beacons.set(5, 4, 5, 'speed', null) && !w.beacons.set(5, 3, 5, 'speed', null))
  w.tick(161)
  assert.deepEqual([...w.vitals.effects.keys()].sort(), ['night_vision', 'speed'])
  assert.deepEqual(w.events.at(-1), ['beacon', { x: 5, y: 4, z: 5, levels: 1, effects: [{ id: 'minecraft:speed', amplifier: 0, seconds: 11 }] }])
  const no = setup({ on: () => true })
  pyramid(no, 1).primary = 'speed'
  heard.length = 0
  no.tick(161)
  assert.ok(heard.includes('block.beacon.activate'), '一层也会亮')
  assert.equal(no.vitals.effects.size, 0)
})

test('原版存档里的信标：选了什么、几层都读得出来', () => {
  const [x, y, z, be] = blockEntityFromNbt({ id: 'minecraft:beacon', x: 1, y: 70, z: -3, primary_effect: 'minecraft:haste', secondary_effect: 'minecraft:regeneration', Levels: 4 } as never)!
  assert.deepEqual([x, y, z, be], [1, 70, -3, { kind: 'beacon', items: [], levels: 4, primary: 'haste', secondary: 'regeneration' }])
  assert.deepEqual(blockEntityFromNbt({ id: 'minecraft:beacon', x: 0, y: 0, z: 0 } as never)![3], newBeacon())
})

test('信标界面里 Shift + 点：付钱那格的回背包，单个的才去付钱，别的只在背包和快捷栏之间挪；放不下的留着', () => {
  const inv: (ItemStack | null)[] = new Array(36).fill(null)
  const be = { ...newBeacon(), levels: 4 }
  const m = new BeaconMenu(be, inv, () => true)
  const at = (i: number) => m.menuIndexOfInventory(i)
  assert.deepEqual([at(9), at(35), at(0), at(8)], [1, 27, 28, 36])
  assert.equal(m.slots.length, 37)
  inv[9] = st('gold_ingot')
  m.quickMove(at(9))
  assert.ok(m.ready === false && m.primary === null && inv[9] === null, '还没挑效果')
  m.quickMove(0)
  assert.deepEqual(inv[8], st('gold_ingot'), '从快捷栏最后一格开始放')
  assert.deepEqual(m.close(), [])
  // 单个的石头不会去付钱
  inv[10] = st('stone')
  m.quickMove(at(10))
  assert.deepEqual([inv[0], inv[10]], [st('stone'), null])
  // 生命恢复只能放在右边
  m.pick('regeneration')
  assert.equal(m.primary, null)
  // 快捷栏满了，叠得下几个就挪几个
  for (let i = 0; i < 9; i++) inv[i] = st('dirt', 64)
  inv[3] = st('dirt', 60)
  inv[20] = st('dirt', 10)
  m.quickMove(at(20))
  assert.deepEqual([inv[3], inv[20]], [st('dirt', 64), st('dirt', 6)])
})

test('mod 改过的信标效果：几级、几秒照它写的；不付正经东西付不了', () => {
  const w = setup({ on: (n) => (n === 'beacon' ? { effects: [{ id: 'minecraft:haste', amplifier: 3, seconds: 7 }, { id: 'speed', seconds: 5 }, { id: 'strength', amplifier: 0, seconds: 0 }] } : false) })
  const be = pyramid(w, 1)
  be.primary = 'speed'
  w.tick(160)
  assert.deepEqual([...w.vitals.effects].map(([id, e]) => [id, e.amplifier, e.duration]), [['haste', 3, 140], ['speed', 0, 100]])
  let menu: BeaconMenu | null = null
  w.beacons.onOpen = (m) => void (menu = m)
  w.beacons.use(5, 4, 5, w.inventory)
  menu!.slots[0].items[0] = st('stick')
  menu!.pick('haste')
  assert.ok(!menu!.confirm())
  assert.equal(be.primary, 'speed')
  assert.deepEqual(menu!.close(), [st('stick')])
})

test('爆炸（从主控类搬出来的）：点火只点在空了的、下面是实心的格子；掉的东西一叠最多 16 个；地上的东西炸没、推开', async () => {
  const w = setup({ mode: 'creative' })
  w.boxes.drops.push(new Dropped(st('apple'), { x: 20.5, y: 0.5, z: 20.5 }, { x: 0, y: 0, z: 0 }, 0), new Dropped(st('stick'), { x: 20.5, y: 0.1, z: 27.9 }, { x: 0, y: 0, z: 0 }, 0))
  w.blast.explode(null, 20.5, 0.5, 20.5, 4, { fire: true, decay: false })
  await new Promise((r) => setTimeout(r, 5))
  let holes = 0
  let fires = 0
  for (let x = 12; x < 30; x++)
    for (let y = -8; y < 8; y++)
      for (let z = 12; z < 30; z++) {
        if (y < 0 && w.name(x, y, z) !== 'stone') holes++
        if (w.name(x, y, z) !== 'fire') continue
        fires++
        assert.equal(w.name(x, y - 1, z), 'stone', '火下面要实心')
      }
  assert.ok(holes > 30 && fires > 3 && fires < holes, `${holes} 格，${fires} 团火`)
  const left = w.boxes.drops.map((d) => d.stack)
  assert.ok(!left.some((s) => s.item === 'minecraft:apple'))
  const stick = w.boxes.drops.find((d) => d.stack.item === 'minecraft:stick')!
  assert.ok(stick.vel.z > 0, '远一点的被推开')
  const stones = left.filter((s) => s.item !== 'minecraft:stick')
  assert.equal(stones.reduce((n, s) => n + s.count, 0), holes, 'decay: false 一个都不少')
  assert.ok(stones.length > 1 && stones.every((s) => s.count <= 16))
  assert.equal(stones.length, Math.ceil(holes / 16))
})
