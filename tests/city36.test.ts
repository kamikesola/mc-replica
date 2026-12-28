/**
 * v36：末地城怎么拼、放在哪、每一格是什么；潜影贝、导弹、鞘翅、烟花。
 *
 * 和原版逐个对照（tools/vanilla/make-city-fixture.py 让原版服务端跑出来的 tests/fixtures/city36.json）。
 * 拼法只看零件的尺寸，我们自己画的 20 块和原版一样大，所以没有原版数据也能对；“每一格”要有原版的零件才跑。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import CHESTS from '../src/items/chestLoot.json'
import { LootTables } from '../src/items/loot'
import { AABB, type ShapeFn } from '../src/control/physics'
import { Flight, ELYTRA, glides, ROCKET, type Flyer } from '../src/control/flight'
import { Frames } from '../src/control/frames'
import { tickPlayer, type MoveInput, type MoveWorld } from '../src/control/movement'
import { createBlockEntity } from '../src/items/containers'
import { CraftingGrid } from '../src/items/crafting'
import { dispense, type DispenseWorld } from '../src/items/dispenser'
import { view } from '../src/items/hopper'
import type { ItemStack } from '../src/items/items'
import { boxLines, packBox, unpackBox } from '../src/items/shulkerBox'
import type { ScriptHost } from '../src/mod/script'
import Player from '../src/player'
import type Terrain from '../src/terrain'
import { collisionBoxes } from '../src/control/shapes'
import { Shulker, ShulkerBullet, type Prey } from '../src/entity/shulker'
import { boost, flightOf, lifetime, Rocket } from '../src/entity/rocket'
import type { MobWorld } from '../src/entity/mob'
import { Monster } from '../src/entity/monster'
import type { ThrownTarget } from '../src/entity/thrown'
import { glideVelocity, viewVector, wallDamage } from '../src/player/glide'
import { Vitals } from '../src/player/vitals'
import { DIR_NAMES, type Dir } from '../src/terrain/placement'
import { BlockType, fullStateName, NAME_BY_STATE, parseState, propOf } from '../src/terrain/blocks'
import type { Rot } from '../src/terrain/turnState'
import { ChunkSource } from '../src/terrain/worker/pipeline'
import { Worldgen } from '../src/terrain/worldgen'
import type { PackInput } from '../src/terrain/worldgen/Worldgen'
import { FastLegacyRandom } from '../src/terrain/worldgen/random/FastLegacyRandom'
import { WorldgenRandom } from '../src/terrain/worldgen/random/WorldgenRandom'
import { cityArt } from '../src/terrain/worldgen/structure/cityArt'
import { CITY_PARTS, layEndCity, placeCity, type CityPiece } from '../src/terrain/worldgen/structure/endCity'
import { originOf } from '../src/terrain/worldgen/structure/jigsaw'
import { intersects } from '../src/terrain/worldgen/structure/piece'
import { Template } from '../src/terrain/worldgen/structure/template'
import { builtinPack, repoPath, vanillaPack } from './loadDatapack'

type Case = { in: string[]; out: string[] }
type Kind = 'city' | 'built' | 'site' | 'stick' | 'lid' | 'fire' | 'bullet' | 'glide' | 'rocket' | 'loot'
const F = JSON.parse(readFileSync(process.env.F36 ?? repoPath('tests/fixtures/city36.json'), 'utf8')) as Record<Kind, Record<string, Case>> & { world: string }
const rows = (s: string) => s.split(';').filter(Boolean)
const st = (s: string) => parseState(`minecraft:${s}`)!

const pack = vanillaPack()
const vanilla = new Worldgen(pack ? [builtinPack(), pack] : [builtinPack()])
const has = vanilla.registry.structure.has('minecraft:end_city/ship')
const skip = has ? false : '没有原版的末地城零件（datapacks/vanilla）'
const parts = (own: boolean) => {
  const m = new Map<string, Template>()
  return (n: string) => {
    let t = m.get(n)
    const id = `minecraft:end_city/${n}`
    if (!t) m.set(n, (t = new Template(own ? cityArt(id) : vanilla.registry.structure.get(id), id)))
    return t
  }
}
const boxOf = (b: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }) => [b.x0, b.y0, b.z0, b.x1, b.y1, b.z1].join()

function layouts(own: boolean) {
  const template = parts(own)
  const seen = new Map<string, number>()
  let n = 0
  for (const [name, c] of Object.entries(F.city)) {
    const l = layEndCity(template, +c.in[1], +c.in[2], +c.in[3], +c.in[4] as Rot, new FastLegacyRandom(BigInt(c.in[0])))
    const got = l.pieces.map((p) => [p.element.template!.id.slice(19), p.x, p.y, p.z, p.rot, boxOf(p.box)].join())
    const want = rows(c.out[0])
    for (let i = 0; i < Math.max(got.length, want.length); i++) assert.equal(got[i], want[i], `${name} 第 ${i} 块`)
    n += got.length
    for (const p of l.pieces) seen.set(p.element.template!.id, (seen.get(p.element.template!.id) ?? 0) + 1)
  }
  return { n, seen }
}
test('60 座末地城由哪些零件拼成：哪一块、在哪、转了多少（用我们自己画的零件）', () => {
  const { n, seen } = layouts(true)
  assert.ok(n > 3000, String(n))
  // tower_floor 原版有这块，可是没用上
  assert.deepEqual([...seen.keys()].map((k) => k.slice(19)).sort(), CITY_PARTS.filter((p) => p !== 'tower_floor').sort())
})
test('60 座末地城由哪些零件拼成（用原版的零件）', { skip }, () => assert.ok(layouts(false).n > 3000))

const hash = (x: number, y: number, z: number, n: number): number => {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  return (h >>> 0) % n
}

/** 整座放在一片乱七八糟的地形里，和原版那边（CityDump 的 built）一样 */
function build(pieces: CityPiece[], box: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }, seed: bigint, index: number, terrain = -1) {
  const cells = new Map<string, number>()
  const junk = ['stone', 'end_stone', 'glass', 'obsidian'].map(st)
  if (terrain >= 0)
    for (const { box: b } of pieces)
      for (let x = b.x0; x <= b.x1; x++) for (let y = b.y0; y <= b.y1; y++) for (let z = b.z0; z <= b.z1; z++) {
        const k = hash(x, terrain + y * 7, z, 40)
        if (k < 4) cells.set(`${x},${y},${z}`, junk[k])
      }
  const level = { minY: 0, get: (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? 0, set: (x: number, y: number, z: number, s: number) => void cells.set(`${x},${y},${z}`, s) }
  const chests = new Map<string, string>()
  const mobs: string[] = []
  for (let cx = box.x0 >> 4; cx <= box.x1 >> 4; cx++)
    for (let cz = box.z0 >> 4; cz <= box.z1 >> 4; cz++) {
      const r = new WorldgenRandom(0n)
      r.setFeatureSeed(r.setDecorationSeed(seed, cx * 16, cz * 16), index, 4)
      const limit = { x0: cx * 16, y0: 1, z0: cz * 16, x1: cx * 16 + 15, y1: 255, z1: cz * 16 + 15 }
      for (const p of pieces)
        if (intersects(p.box, limit))
          placeCity(p, level, limit, r, originOf({ pieces }), {
            chest: (x, y, z, table, s) => void chests.set(`${x},${y},${z}`, `${table.replace('minecraft:', '')},${s}`),
            spawner: () => {},
            block: () => {},
            mob: (m) => void mobs.push(m.type === 'minecraft:shulker' ? `shulker,${m.x.toFixed(1)},${m.y.toFixed(1)},${m.z.toFixed(1)}` : `frame,${m.x},${m.y},${m.z},${String(m.nbt.facing)},${String(m.nbt.item).replace('minecraft:', '')}`)
          })
      // 原版的小毛病：放完一个区块马上检查梯子、挂着的旗帜，后面的墙在还没生成的邻居里，它们就没了（跟着生成的先后变）。
      // 我们不学这个，都留着；这里为了对照，照原版那边的先后拿掉
      if (terrain >= 0)
        for (const [k, s] of [...cells]) {
          const [x, y, z] = k.split(',').map(Number)
          if (x >> 4 !== cx || z >> 4 !== cz || !/:(ladder|\w+_wall_banner)$/.test(NAME_BY_STATE[s])) continue
          const [dx, dz] = { north: [0, 1], south: [0, -1], west: [1, 0], east: [-1, 0] }[String(propOf(s, 'facing'))]!
          if (!cells.get(`${x + dx},${y},${z + dz}`)) cells.delete(k)
        }
    }
  return { cells, chests, mobs }
}
test('8 座末地城的每一格、箱子的种子、潜影贝和鞘翅在哪', { skip }, () => {
  let frames = 0
  for (const [name, c] of Object.entries(F.built)) {
    const l = layEndCity(parts(false), +c.in[1], +c.in[2], +c.in[3], +c.in[4] as Rot, new FastLegacyRandom(BigInt(c.in[0])))
    const { cells, chests, mobs } = build(l.pieces, l.box, BigInt(c.in[0]), +c.out[0], +c.in[5])
    const prints = new Map<string, [number, number]>()
    for (let cx = l.box.x0 >> 4; cx <= l.box.x1 >> 4; cx++) for (let cz = l.box.z0 >> 4; cz <= l.box.z1 >> 4; cz++) prints.set(`${cx},${cz}`, [0, 0x811c9dc5])
    const sorted = [...cells].map(([k, s]) => [...k.split(',').map(Number), s]).sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0])
    for (const [x, y, z, s] of sorted) {
      if (s === BlockType.air) continue
      const p = prints.get(`${x >> 4},${z >> 4}`)!
      const t = `${x},${y},${z},${fullStateName(s).replace('minecraft:', '')};`
      for (let k = 0; k < t.length; k++) p[1] = Math.imul(p[1] ^ t.charCodeAt(k), 16777619)
      p[0]++
    }
    assert.deepEqual([...prints].map(([k, [n, h]]) => `${k},${n},${(h >>> 0).toString(16)}`), rows(c.out[1]), name)
    assert.deepEqual([...chests].map(([k, v]) => `${k},${v}`).sort(), rows(c.out[2]).sort(), name)
    assert.deepEqual(mobs, rows(c.out[3]), name)
    frames += mobs.filter((m) => m.startsWith('frame')).length
  }
  assert.ok(frames > 0)
})

test('末地城在哪：171 个抽中的区块里哪些真的有，多高、朝哪、几块', { skip }, () => {
  const wg = new Worldgen([builtinPack(), pack!])
  wg.setSeed(F.world)
  const id = 'minecraft:end'
  const src = new ChunkSource(wg, id, wg.getSettings(id))
  let n = 0
  for (const [name, c] of Object.entries(F.site)) {
    assert.equal(c.out[0], F.world)
    const [cx, cz] = c.out[1].split(',').map(Number)
    const s = src.structures.startAt(cx, cz)
    const p = s?.pieces[0] as CityPiece | undefined
    assert.equal(p ? [s!.pieces.length, p.x, p.y, p.z, p.rot].join() : '-', c.out[2], name)
    if (!p) continue
    n++
    // 隔壁的区块不会也抽中
    assert.equal(src.structures.startAt(cx + 1, cz), null)
  }
  assert.ok(n > 10, String(n))
})

// ---------------------------------------------------------------- 潜影贝

/** 地板上面只有几块方块的世界 */
function blocks(list: string) {
  const m = new Map<string, number>()
  if (list !== '-') for (const t of list.split(';')) {
    const [x, y, z, ...b] = t.split(',')
    m.set(`${x},${y},${z}`, st(b.join(',')))
  }
  // 原版那边是超平坦世界：-61 往下是实心的
  const block = (x: number, y: number, z: number) => m.get(`${x},${y},${z}`) ?? (y <= -61 ? BlockType.stone : BlockType.air)
  const shape: ShapeFn = (x, y, z) => collisionBoxes(block(x, y, z))
  return { block, shape }
}
const at = (s: string) => s.split(',').map(Number) as [number, number, number]

test('潜影贝：贴得住哪一面；贴不住了挪到哪、贴着哪面', () => {
  let moved = 0
  for (const [name, c] of Object.entries(F.stick)) {
    const w = { ...blocks(c.in[2]), minY: -64 } as unknown as MobWorld
    const s = new Shulker('shulker', ...at(c.in[1]))
    const r = new FastLegacyRandom(BigInt(c.in[0]))
    const cell = () => [Math.floor(s.pos.x), s.pos.y, Math.floor(s.pos.z)] as [number, number, number]
    const d = s.surface(w, ...cell())
    const got = [d === null ? '-' : DIR_NAMES[d]]
    for (let i = 0; i < 6; i++) {
      const ok = s.teleportAway(w, (n) => r.nextInt(n))
      if (ok) moved++
      got.push(ok ? `${cell().join()},${DIR_NAMES[s.face]}` : '-')
    }
    assert.equal(got.join(';'), c.out[0], name)
  }
  assert.ok(moved > 20, String(moved))
})

test('潜影贝：壳每 tick 开多大、碰撞箱长到哪；六个面', () => {
  for (const [name, c] of Object.entries(F.lid)) {
    const s = new Shulker('shulker', 8.5, -50, 8.5)
    s.face = (DIR_NAMES as readonly string[]).indexOf(c.in[0]) as Dir
    const want = rows(c.out[0])
    c.in[1].split(',').forEach((p, i) => {
      s.setPeek(+p)
      s.moveLid()
      const b = s.box
      const [open, ...box] = want[i].split(',').map(Number)
      assert.equal(s.open, Math.fround(open), `${name} 第 ${i} tick`)
      const mine = [b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ]
      mine.forEach((v, k) => assert.ok(Math.abs(v - box[k]) < 1e-6, `${name} 第 ${i} tick 的碰撞箱：${mine} ≠ ${box}`))
    })
  }
})

test('潜影贝：盯上人以后每一颗导弹是第几 tick 发的；20 格以外就不打了', () => {
  for (const [name, c] of Object.entries(F.fire)) {
    const s = new Shulker('shulker', 8.5, -50, 8.5)
    const r = new FastLegacyRandom(BigInt(c.in[0]))
    const got: (number | string)[] = []
    let on = true
    s.takeAim()
    for (let i = 0; i < +c.in[2] && on; i++) {
      s.hasTarget = true
      // 原版放导弹的时候会用掉几个随机数（声音的高低），排在下一次之前
      const shot = s.aim(() => r.nextInt(10) / 10 + 0.01, { throwItem: () => {}, prey: () => null }, (+c.in[1]) ** 2)
      if (shot) {
        got.push(i)
        r.nextFloat()
        r.nextFloat()
      }
      on = s.hasTarget
    }
    got.push(s.peek, on ? 'keep' : 'lost')
    const want = c.out[0].split(';')
    if (!on) want[want.length - 2] = '100' // 原版收起来是目标系统叫停的，这里只看有没有开火
    assert.equal(got.join(';'), want.join(';'), name)
  }
})

test('导弹：每 tick 在哪、往哪拐、还走几步；打中的 4 点血、飘 10 秒', () => {
  let hits = 0
  let walls = 0
  for (const [name, c] of Object.entries(F.bullet)) {
    const w = blocks(c.in[4])
    const r = new FastLegacyRandom(BigInt(c.in[0]))
    const s = new Shulker('shulker', ...at(c.in[1]))
    const vitals = new Vitals()
    vitals.health = 10
    const pos = { x: at(c.in[3])[0], y: at(c.in[3])[1], z: at(c.in[3])[2] }
    const pig: ThrownTarget = { pos, width: 0.9, height: 0.9, hurtByThrown: () => (vitals.hurt('mob_projectile', 4), void vitals.addEffect('levitation', 0, 200)) }
    const prey: Prey = { at: () => pos, height: () => Math.fround(0.9) }
    const b = new ShulkerBullet(s, prey, c.in[2] as 'x', (n) => r.nextInt(n))
    const world = { shape: w.shape, block: w.block, inWater: () => false, targets: () => [pig], onHit: () => {} }
    const f = (v: number) => String(+v.toFixed(6))
    const show = () => `${f(b.pos.x)},${f(b.pos.y)},${f(b.pos.z)},${b.dir === null ? '-' : DIR_NAMES[b.dir]},${b.steps}`
    const want = rows(c.out[0])
    // 第一次挑方向在造出来的时候
    b.choose(c.in[2] as 'x', world)
    ;(b as unknown as { started: boolean }).started = true
    const got = [show()]
    for (let i = 0; i < +c.in[5] && !b.removed; i++) {
      b.tick(world)
      if (!b.removed) got.push(show())
    }
    const ended = want.pop()
    assert.equal(b.removed ? 'gone' : 'flying', ended, name)
    // 打中的那一 tick：原版没了以后还会再挑一次方向，不比
    if (b.removed) want.pop()
    got.forEach((g, i) => {
      const [p, q] = [g.split(','), want[i].split(',')]
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(+p[k] - +q[k]) < 2e-6, `${name} 第 ${i} tick：${g} ≠ ${want[i]}`)
      assert.equal(p.slice(3).join(), q.slice(3).join(), `${name} 第 ${i} tick`)
    })
    assert.equal(got.length, want.length, name)
    assert.equal(vitals.health, +c.out[1], name)
    const l = vitals.effects.get('levitation')
    assert.equal(l ? `${l.duration},${l.amplifier}` : '-', c.out[2], name)
    if (l) hits++
    else if (b.removed) walls++
  }
  assert.ok(hits > 10 && walls >= 0, `${hits} ${walls}`)
})

// ---------------------------------------------------------------- 鞘翅、烟花

test('滑翔：16 段，每段 200 tick，边飞边转头、放烟花，每 tick 的速度', () => {
  for (const [name, c] of Object.entries(F.glide)) {
    let v = (([x, y, z]) => ({ x, y, z }))(at(c.in[0]))
    const looks = new Map(c.in[2].split(';').map((t) => [+t.split(':')[0], t.split(':')[1].split(',').map(Number)]))
    const lit = new Map(c.in[3] === '-' ? [] : c.in[3].split(';').map((t) => t.split(',').map(Number) as [number, number]))
    let look = [0, 0]
    let rockets: number[] = []
    rows(c.out[0]).forEach((want, i) => {
      look = looks.get(i) ?? look
      if (lit.has(i)) rockets.push(lit.get(i)! + 1)
      v = glideVelocity(v, look[1], look[0], 0.08)
      for (const _ of rockets) v = boost(v, viewVector(look[1], look[0]))
      rockets = rockets.map((n) => n - 1).filter((n) => n > 0)
      const w = want.split(',').map(Number)
      ;[v.x, v.y, v.z].forEach((g, k) => assert.ok(Math.abs(g - w[k]) < 1e-7, `${name} 第 ${i} tick：${[v.x, v.y, v.z]} ≠ ${want}`))
    })
  }
})

test('烟花：能飞多久、每 tick 在哪、撞了墙怎么办', () => {
  for (const [name, c] of Object.entries(F.rocket)) {
    const [first, ...path] = rows(c.out[0])
    const [vx, vy, vz, life] = first.split(',').map(Number)
    const level = +c.in[0]
    assert.ok(life >= 10 * (1 + level) && life <= 10 * (1 + level) + 11, name)
    const r = new Rocket((([x, y, z]) => ({ x, y, z }))(at(c.in[1])), life)
    r.velocity = { x: vx, y: vy, z: vz }
    const w = { shape: blocks(c.in[2]).shape, targets: () => [] }
    path.forEach((want, i) => {
      assert.ok(!r.removed, `${name} 第 ${i} tick 还在`)
      r.tick(w)
      const q = want.split(',').map(Number)
      ;[r.pos.x, r.pos.y, r.pos.z].forEach((g, k) => assert.ok(Math.abs(g - q[k]) < 1e-6, `${name} 第 ${i} tick：${[r.pos.x, r.pos.y, r.pos.z]} ≠ ${want}`))
    })
    assert.ok(r.removed, name)
  }
  assert.equal(lifetime(3, (n) => n - 1), 51)
})

test('末地城的宝箱：同一个种子，每一格里是什么、几个、什么附魔', () => {
  const tables = new LootTables(new Map(Object.entries(CHESTS as Record<string, Record<string, unknown>>)))
  let magic = 0
  for (const [name, c] of Object.entries(F.loot)) {
    const got = tables.chest(`minecraft:chests/${c.in[0]}`, new FastLegacyRandom(BigInt(c.in[1])))!
    const text = got.flatMap((s, i) => {
      if (!s) return []
      const extra = [...(s.damage ? [`damage=${s.damage}`] : []), ...Object.entries(s.ench ?? {}).map(([k, v]) => `${k.replace('minecraft:', '')}=${v}`)].sort()
      if (s.ench) magic++
      return [[i, s.item.replace('minecraft:', ''), s.count, ...(extra.length ? [extra.join('&')] : [])].join()]
    })
    assert.deepEqual(text, rows(c.out[0]), name)
  }
  assert.ok(magic > 20, String(magic))
})

// ---------------------------------------------------------------- 不靠原版对照数据的：规则接到游戏里对不对

/** 一个什么都能记的小世界：y < 0 是地 */
function room(...rolls: number[]) {
  const cells = new Map<string, number>()
  const get = (x: number, y: number, z: number) => cells.get([x, y, z].join()) ?? (y < 0 ? BlockType.stone : BlockType.air)
  const shape: ShapeFn = (x, y, z) => collisionBoxes(get(x, y, z))
  const born: Shulker[] = []
  const near: Shulker[] = []
  let queue = [...rolls]
  const w = { shape, block: get, minY: -64, random: () => queue.shift() ?? 0.5, nearMobs: () => near, hostile: { teleport: () => true, adopt: (m: Shulker) => void born.push(m), friends: () => [] } } as unknown as MobWorld
  return { w, get, shape, born, near, set: (x: number, y: number, z: number, n: string) => void cells.set([x, y, z].join(), st(n)), roll: (...v: number[]) => void (queue = v) }
}
const shulkerIn = (w: MobWorld) => {
  const s = new Shulker('shulker', 0.5, 0, 0.5)
  Object.assign(s, { world: w })
  return s
}

test('潜影贝：关着箭打不动，别的只剩一点；开着才打得疼', () => {
  const { w } = room()
  const s = shulkerIn(w)
  s.setPeek(0)
  assert.equal(s.hurtBy('arrow', 9, { byPlayer: true }), false)
  assert.equal(s.vitals.health, 30)
  assert.equal(s.hurtBy('player_attack', 10, { byPlayer: true }), true)
  // 关着有 20 点盔甲：10 − 10×(20 − 10/2 …)/25，原版 CombatRules
  const closed = 30 - s.vitals.health
  const t = shulkerIn(w)
  t.setPeek(100)
  assert.equal(t.hurtBy('arrow', 9, { byPlayer: true }), true)
  assert.equal(t.vitals.health, 21)
  assert.ok(closed > 3 && closed < 4.5, String(closed))
  assert.equal(shulkerIn(w).hurtBy('on_fire', 1), false) // 不怕火
})

test('潜影贝：血不到一半，挨打四次里有一次会挪地方；被导弹打中会多出一只，附近越多越难', () => {
  const { w, born, near, roll } = room(0.3)
  // 掷到 0.7、0.48、0.7：往 +x、+z 各 3 格，同一层
  const hop = [0.7, 0.48, 0.7]
  const s = shulkerIn(w)
  s.setPeek(100)
  s.hurtBy('player_attack', 20, { byPlayer: true })
  assert.deepEqual([s.pos.x, s.pos.z], [0.5, 0.5]) // 0.3 × 4 = 1，没轮到
  s.vitals.invulnerableTime = 0
  roll(0.2, ...hop)
  s.hurtBy('player_attack', 1, { byPlayer: true })
  assert.deepEqual([s.pos.x, s.pos.y, s.pos.z, s.peek], [3.5, 0, 3.5, 0])

  const o = shulkerIn(w)
  o.color = 5
  o.setPeek(100)
  near.push(o)
  roll(...hop, 0.55)
  o.hurtBy('mob_projectile', 4, { bullet: true })
  assert.equal(born.length, 1)
  assert.deepEqual([born[0].pos.x, born[0].pos.y, born[0].pos.z, born[0].color], [0.5, 0, 0.5, 5])
  // 附近有 5 只：1 − 4/5，0.55 就不够了
  near.push(...[1, 2, 3, 4].map(() => shulkerIn(w)))
  const p = shulkerIn(w)
  p.setPeek(100)
  roll(...hop, 0.55)
  p.hurtBy('mob_projectile', 4, { bullet: true })
  assert.equal(born.length, 1)
  assert.equal(p.pos.x, 3.5) // 还是挪走了
})

const press = (o: Partial<MoveInput> = {}): MoveInput => ({ forward: 0, left: 0, jump: false, sneak: false, sprint: false, yaw: 0, pitch: 0, glider: true, ...o })
function flyer() {
  const p = new Player()
  p.pos = { x: 0.5, y: 100, z: 0.5 }
  const vitals = new Vitals()
  const slot = { item: ELYTRA, count: 1 } as ItemStack
  const heard: string[] = []
  let deny = false
  let far = Infinity
  const r = room()
  const scripts = { listens: (n: string) => n === 'glide', emit: (n: string) => (heard.push(n), { cancelled: deny }) } as unknown as ScriptHost
  const flight = new Flight({ shape: r.shape, scripts: () => scripts, targets: () => [], loaded: (_x, z) => z >= -far })
  const f: Flyer = { body: p, vitals, chest: () => slot, look: () => ({ xRot: 0, yRot: 0 }), spends: () => true }
  const step = (i: MoveInput) => {
    if (flight.waits(p)) return
    tickPlayer(p, i, { shape: r.shape, block: r.get } as MoveWorld)
    flight.fly(f)
  }
  return { p, f, vitals, slot, heard, flight, step, ...r, deny: () => void (deny = true), limit: (z: number) => void (far = z) }
}

test('鞘翅：空中再按一下跳才张开；每 20 tick 掉 1 点耐久，剩 1 点就收起来；mod 能不让飞', () => {
  const a = flyer()
  a.p.jumpHeld = true // 起跳时一直按着的不算
  a.step(press({ jump: true }))
  assert.equal(a.p.gliding, false)
  a.step(press())
  a.step(press({ jump: true }))
  assert.equal(a.p.gliding, true)
  assert.deepEqual(a.heard, ['glide'])
  for (let i = 0; i < 19; i++) a.step(press())
  assert.equal(a.slot.damage, 1)
  for (let i = 0; i < 20; i++) a.step(press())
  assert.equal(a.slot.damage, 2)
  assert.ok(glides({ item: ELYTRA, count: 1, damage: 430 }))
  assert.ok(!glides({ item: ELYTRA, count: 1, damage: 431 }))
  assert.ok(!glides(null))
  a.step(press({ glider: false }))
  assert.equal(a.p.gliding, false)

  const b = flyer()
  b.deny()
  b.step(press())
  b.step(press({ jump: true }))
  assert.equal(b.p.gliding, false)
})

test('鞘翅：撞墙按丢掉的速度疼；前面的区块还没生成就停在原地等，不会撞上去', () => {
  const a = flyer()
  for (let y = 80; y < 110; y++) for (let x = -1; x < 3; x++) a.set(x, y, -12, 'stone')
  a.p.gliding = true
  a.p.velocity = { x: 0, y: 0, z: -1.8 }
  for (let i = 0; i < 12 && a.vitals.health === 20; i++) a.step(press({ jump: true }))
  assert.ok(a.vitals.health < 20 && a.vitals.health > 1, String(a.vitals.health))

  const b = flyer()
  b.limit(16)
  b.p.gliding = true
  b.p.velocity = { x: 0, y: 0, z: -1.8 }
  for (let i = 0; i < 40; i++) b.step(press())
  assert.ok(b.p.pos.z > -16 && b.p.pos.z < -12, String(b.p.pos.z))
  assert.ok(b.p.gliding && b.vitals.health === 20 && b.p.velocity.z < -1)
  b.limit(Infinity)
  const was = b.p.pos.z
  b.step(press())
  assert.ok(b.p.pos.z < was - 1)
})

test('烟花：滑翔的时候推一把，站着的时候放到天上；一颗推 (10 或更多) tick', () => {
  const a = flyer()
  const st = { item: ROCKET, count: 1, flight: 1 } as ItemStack
  assert.equal(a.flight.ride(a.f, st), false)
  a.p.gliding = true
  assert.equal(a.flight.ride(a.f, st, () => 0), true)
  let n = 0
  for (; n < 100; n++) {
    a.p.velocity = { x: 0, y: 0, z: 0 }
    a.flight.tick()
    if (!a.p.velocity.z) break
  }
  assert.equal(n, lifetime(1, () => 0) + 1)
  a.flight.launch({ x: 0, y: 10, z: 0 }, st, () => 0)
  for (let i = 0; i < 100 && a.flight.rockets.length; i++) a.flight.tick()
  assert.equal(a.flight.rockets.length, 0)
})

test('展示框：挂在实心的墙上，放东西、转 8 下一圈、打两下拆掉；墙没了自己掉；存档', () => {
  const r = room()
  const drops: string[] = []
  const dim = { v: 'overworld' }
  const terrain = { get dimension() { return dim.v }, getBlock: r.get } as unknown as Terrain
  const make = () => new Frames({ terrain, shape: r.shape, scripts: () => null, drop: (_p, s) => void drops.push(s.item.replace('minecraft:', '')) })
  const f = make()
  r.set(0, 5, 0, 'stone')
  r.set(3, 5, 0, 'torch')
  assert.equal(f.put({ x: 0, y: 5, z: 0, nx: 0, ny: 0, nz: 1 }, 'minecraft:stick'), false)
  assert.equal(f.put({ x: 0, y: 5, z: 0, nx: 0, ny: 0, nz: 1 }, 'minecraft:item_frame'), true)
  assert.equal(f.put({ x: 0, y: 5, z: 0, nx: 0, ny: 0, nz: 1 }, 'minecraft:item_frame'), false) // 已经有一个
  assert.equal(f.put({ x: 3, y: 5, z: 0, nx: 0, ny: 0, nz: 1 }, 'minecraft:item_frame'), false) // 火把上挂不住
  assert.equal(f.put({ x: 0, y: 5, z: 0, nx: 0, ny: 1, nz: 0 }, 'minecraft:glow_item_frame'), true) // 平放在上面
  const one = f.list[0]
  assert.equal(f.use(one, null), null)
  assert.equal(f.use(one, { item: 'minecraft:apple', count: 5 }), 1)
  assert.deepEqual(one.item, { item: 'minecraft:apple', count: 1 })
  for (let i = 0; i < 9; i++) f.use(one, null)
  assert.equal(one.turn, 1)
  dim.v = 'end'
  assert.equal(f.list.length, 0) // 别的维度看不见
  dim.v = 'overworld'
  const g = make()
  g.load(JSON.parse(JSON.stringify(f.toJSON())))
  assert.deepEqual(g.toJSON(), f.toJSON())
  assert.equal(g.list[1].glow, true)
  f.hit(one, { player: true })
  assert.deepEqual(drops.splice(0), ['apple'])
  f.hit(one, { player: true })
  assert.deepEqual(drops.splice(0), ['item_frame'])
  assert.equal(f.list.length, 1)
  r.set(0, 5, 0, 'air')
  for (let i = 0; i < 100; i++) f.tick()
  assert.deepEqual([drops.splice(0), f.list.length], [['glow_item_frame'], 0])
})

test('潜影盒：东西跟着盒子走，换色也在；漏斗不往里塞盒子；发射器放得出去', () => {
  const be = createBlockEntity('minecraft:shulker_box')!
  be.items[3] = { item: 'minecraft:diamond', count: 5 }
  const held = packBox('minecraft:shulker_box', be)
  assert.deepEqual(held.contents![3], { item: 'minecraft:diamond', count: 5 })
  assert.equal(packBox('minecraft:shulker_box', createBlockEntity('minecraft:shulker_box')!).contents, undefined)
  const grid = new CraftingGrid(2)
  grid.slots[0] = held
  grid.slots[1] = { item: 'minecraft:red_dye', count: 1 }
  const red = grid.result()!
  assert.equal(red.item, 'minecraft:red_shulker_box')
  assert.deepEqual(red.contents, held.contents)
  const back = createBlockEntity('minecraft:red_shulker_box')!
  unpackBox(red, back)
  assert.deepEqual(back.items[3], { item: 'minecraft:diamond', count: 5 })
  assert.notEqual(back.items[3], held.contents![3]) // 各是各的

  const into = view([back], () => {})
  assert.equal(into.canPlace(0, { item: 'minecraft:blue_shulker_box', count: 1 }, 1), false)
  assert.equal(into.canPlace(0, { item: 'minecraft:stone', count: 1 }, 1), true)
  const chest = view([createBlockEntity('minecraft:chest')!], () => {})
  assert.equal(chest.canPlace(0, { item: 'minecraft:blue_shulker_box', count: 1 }, 1), true)

  const cells = new Map<string, number>()
  const filled: ItemStack[] = []
  const d = createBlockEntity('minecraft:dispenser')!
  d.items[0] = red
  const w = { random: { nextInt: () => 0, nextDouble: () => 0.5, nextFloat: () => 0.5 }, get: (x: number, y: number, z: number) => cells.get([x, y, z].join()) ?? BlockType.air, set: (x: number, y: number, z: number, s: number) => void cells.set([x, y, z].join(), s), filled: (_x: number, _y: number, _z: number, s: ItemStack) => void filled.push(s) } as unknown as DispenseWorld
  dispense(w, d, 0, 0, 0, st('dispenser[facing=east,triggered=false]'))
  assert.equal(fullStateName(cells.get('1,0,0')!), 'minecraft:red_shulker_box[facing=east]') // 底下是空的：朝发射器的方向
  assert.deepEqual([filled[0].contents![3], d.items[0]], [{ item: 'minecraft:diamond', count: 5 }, null])
})

test('烟花火箭：一张纸加一到三个火药，火药越多飞得越久', () => {
  const make = (n: number, extra?: string) => {
    const g = new CraftingGrid(3)
    g.slots[0] = { item: 'minecraft:paper', count: 1 }
    for (let i = 0; i < n; i++) g.slots[i + 1] = { item: 'minecraft:gunpowder', count: 1 }
    if (extra) g.slots[8] = { item: extra, count: 1 }
    return g.result()
  }
  assert.equal(make(0), null)
  assert.deepEqual([1, 2, 3].map((n) => [make(n)!.count, flightOf(make(n)!)]), [[3, 1], [3, 2], [3, 3]])
  assert.equal(make(4), null)
  assert.equal(make(1, 'minecraft:stone'), null)
})

test('潜影贝：存档；自己人打的不记仇；世界底下、别的潜影贝旁边不去；关着的被打中不会多一只', () => {
  const { w, born, roll } = room()
  const s = shulkerIn(w)
  Object.assign(s, { face: 3, color: 5 })
  s.setPeek(30)
  const t = Shulker.load(JSON.parse(JSON.stringify(s.toJSON())))
  assert.deepEqual([t.face, t.color, t.peek, t.pos], [3, 5, 30, s.pos])
  assert.equal(Shulker.load(JSON.parse(JSON.stringify(shulkerIn(w).toJSON()))).color, 16) // 没染色

  const o = shulkerIn(w)
  o.setPeek(100)
  s.hurtBy('mob_projectile', 4, { by: 'minecraft:shulker', byMob: o })
  assert.deepEqual([s.hasTarget, s.foe], [false, null])
  const skeleton = new Monster('skeleton', 5, 0, 5)
  o.hurtBy('arrow', 4, { by: 'minecraft:skeleton', byMob: skeleton })
  assert.equal(o.foe, skeleton)
  // 朝它发导弹，不是朝玩家
  const shots: ShulkerBullet[] = []
  const wide = { ...w, player: { x: -5, y: 0, z: -5, eyeY: 1.6, held: null, alive: true, targetable: true }, hostile: { ...w.hostile, difficulty: 'normal', throwItem: (b: ShulkerBullet) => void shots.push(b), prey: () => assert.fail('打错人了'), lineOfSight: () => true } } as unknown as MobWorld
  for (let i = 0; i < 30; i++) (o as unknown as { ai(w: MobWorld, i: object): void }).ai(wide, {})
  assert.deepEqual(shots[0]?.prey.at(), skeleton.pos)
  skeleton.removed = true
  assert.equal(shots[0].prey.at(), null)

  const hop = [0.7, 0.48, 0.7]
  const c = shulkerIn(w)
  c.setPeek(0)
  roll(...hop, 0.9)
  c.hurtBy('mob_projectile', 4, { bullet: true })
  assert.deepEqual([born.length, c.pos.x], [0, 0.5])

  const low = room()
  Object.assign(low.w, { minY: 0 })
  low.roll(...hop)
  const d = shulkerIn(low.w)
  d.teleportAway(low.w)
  assert.equal(d.pos.x, 0.5) // y = 0 是最底下一层

  const full = room()
  const taken = new AABB(3, 0, 3, 4, 1, 4)
  Object.assign(full.shape, { solids: (b: AABB) => (b.intersects(taken) ? [taken] : []) })
  full.roll(...hop)
  const e = shulkerIn(full.w)
  e.teleportAway(full.w)
  assert.equal(e.pos.x, 0.5)
})

test('导弹：刚发出来不打自己；要打的人没了就往下掉', () => {
  const r = room()
  const s = new Shulker('shulker', 0.5, 5, 0.5)
  let hit = 0
  const own = (b: ShulkerBullet): ThrownTarget => Object.assign(b.owner!, { hurtByThrown: () => void hit++ })
  let there: { x: number; y: number; z: number } | null = { x: 0.5, y: 5, z: 20 }
  const b = new ShulkerBullet(s, { at: () => there, height: () => 1.8 }, 'x', () => 0)
  const world = { shape: r.shape, block: r.get, inWater: () => false, targets: () => [own(b)], onHit: () => {} }
  for (let i = 0; i < 20; i++) b.tick(world)
  assert.deepEqual([hit, b.removed], [0, false])
  there = null
  const y = b.pos.y
  for (let i = 0; i < 10; i++) b.tick(world)
  assert.ok(b.pos.y < y - 1, `${b.pos.y} ${y}`)
})

test('撞墙的伤害、烟花撞墙撞人，飞的时候不算摔、创造模式不掉耐久', () => {
  assert.equal(wallDamage(1.5, 0), 12)
  assert.equal(wallDamage(0.3, 0), 0)
  const r = room()
  for (let y = 0; y < 60; y++) r.set(2, y, 0, 'stone')
  const w = { shape: r.shape, targets: () => [] as ThrownTarget[] }
  const k = new Rocket({ x: 1.8, y: 10, z: 0.5 }, 60)
  k.velocity = { x: 0.1, y: 0, z: 0.1 }
  k.tick(w) // 碰到墙了
  const z = k.velocity.z
  k.tick(w)
  assert.equal(k.velocity.z, z) // 不再越飞越快
  const m = new Rocket({ x: 0, y: 10, z: 0 }, 60)
  m.tick({ ...w, targets: () => [{ pos: { x: 0, y: 10, z: 0 }, width: 0.6, height: 1.8 } as ThrownTarget] })
  assert.equal(m.removed, true)

  const a = flyer()
  a.f.spends = () => false
  a.p.gliding = true
  a.vitals.fallDistance = 30
  for (let i = 0; i < 40; i++) a.step(press())
  assert.equal(a.slot.damage, undefined)
  a.p.velocity.y = -0.1
  a.vitals.fallDistance = 30
  a.flight.fly(a.f)
  assert.equal(a.vitals.fallDistance, 1)
  // 烟花点着以后收起来了，就不推了
  a.flight.ride(a.f, { item: ROCKET, count: 1 }, () => 0)
  a.p.gliding = false
  a.p.velocity = { x: 0, y: 0, z: 0 }
  a.flight.tick()
  assert.deepEqual(a.p.velocity, { x: 0, y: 0, z: 0 })
  // 飘着的时候、创造模式飞着的时候张不开
  for (const o of [{ levitation: 0 }, { flying: true }]) {
    const b = flyer()
    Object.assign(b.p, o)
    b.step(press())
    b.step(press({ jump: true }))
    assert.equal(b.p.gliding, false, JSON.stringify(o))
  }
})

test('展示框：中继器上也挂得住，被方块占了的地方不行，没加载的先留着；创造模式打掉、爆炸', () => {
  const r = room()
  const drops: string[] = []
  let gone = false
  const terrain = { dimension: 'overworld', getBlock: (x: number, y: number, z: number) => (gone && x >= 5 && y === 5 ? null : r.get(x, y, z)) } as unknown as Terrain
  const f = new Frames({ terrain, shape: r.shape, scripts: () => null, drop: (_p, s) => void drops.push(s.item.replace('minecraft:', '')) })
  const up = (x: number) => ({ x, y: 5, z: 0, nx: 0, ny: 1, nz: 0 })
  r.set(0, 5, 0, 'repeater')
  r.set(5, 5, 0, 'stone')
  r.set(7, 5, 0, 'stone')
  r.set(7, 6, 0, 'stone')
  assert.equal(f.put(up(0), 'minecraft:item_frame'), true)
  assert.equal(f.put(up(5), 'minecraft:item_frame'), true)
  assert.equal(f.put(up(7), 'minecraft:item_frame'), false)
  const far = f.list[1]
  f.use(far, { item: 'minecraft:apple', count: 1 })
  gone = true
  r.set(5, 5, 0, 'air')
  for (let i = 0; i < 100; i++) f.tick()
  assert.equal(f.list.length, 2) // 那边没加载，不知道墙还在不在
  gone = false
  for (let i = 0; i < 100; i++) f.tick()
  assert.deepEqual([f.list.length, drops.splice(0)], [1, ['item_frame', 'apple']])

  const one = f.list[0]
  f.use(one, { item: 'minecraft:apple', count: 1 })
  assert.equal(f.pick({ x: 0.5, y: 9, z: 0.5 }, { x: 0, y: -1, z: 0 }, 2), null)
  assert.equal(f.pick({ x: 0.5, y: 9, z: 0.5 }, { x: 0, y: -1, z: 0 }, 4)?.what, one)
  f.hit(one, { player: true, keep: true })
  assert.deepEqual([one.item, drops.splice(0)], [null, []])
  f.use(one, { item: 'minecraft:apple', count: 1 })
  f.blast({ x: 0.5, y: 7, z: 0.5 }, 4, () => false)
  assert.equal(f.list.length, 1) // 有东西挡着
  f.blast({ x: 0.5, y: 7, z: 0.5 }, 4, () => true)
  assert.deepEqual([f.list.length, drops.splice(0)], [0, ['item_frame', 'apple']])
})

test('潜影盒：说明里最多写五样；发射器前面有东西就吐出来', () => {
  const item = (n: number) => Array.from({ length: n }, (_, i) => ({ item: `minecraft:a${i}`, count: i + 1 }))
  const lines = (n: number) => boxLines({ item: 'minecraft:shulker_box', count: 1, contents: [null, ...item(n)] }, (s) => s.item.slice(10))
  assert.deepEqual(lines(2), ['a0 x1', 'a1 x2'])
  assert.equal(lines(5).length, 5)
  assert.equal(lines(6)[5], '还有 1 样……')
  const d = createBlockEntity('minecraft:dispenser')!
  d.items[0] = { item: 'minecraft:shulker_box', count: 1 }
  const spat: string[] = []
  const w = { random: { nextInt: () => 0, nextDouble: () => 0.5, nextFloat: () => 0.5 }, get: () => BlockType.stone, set: () => assert.fail('不该放'), item: (e: { stack: ItemStack }) => void spat.push(e.stack.item) } as unknown as DispenseWorld
  dispense(w, d, 0, 0, 0, st('dispenser[facing=east,triggered=false]'))
  assert.deepEqual(spat, ['minecraft:shulker_box'])
})

test('公开版的末地也有末地城：找得到、造得出来，箱子和潜影贝都在；mod 能换掉一块零件', () => {
  const source = (...extra: PackInput[]) => {
    const wg = new Worldgen([builtinPack(), ...extra])
    wg.setSeed(42n)
    return new ChunkSource(wg, 'demo:end_lite', wg.getSettings('demo:end_lite'))
  }
  const own = source()
  const at = own.structures.nearest(60, -1833, 'minecraft:end_city')
  assert.ok(at && Math.hypot(at.x - 55, at.z + 1833) < 24, JSON.stringify(at))
  const cells = (s: ChunkSource) => {
    const b = s.structures.buildAt('structure', 'minecraft:end_city', 1000, 80, 0)!
    const n = new Map<string, number>()
    for (let i = 3; i < b.cells.length; i += 4) n.set(NAME_BY_STATE[b.cells[i]], (n.get(NAME_BY_STATE[b.cells[i]]) ?? 0) + 1)
    return { n, mobs: b.mobs.length }
  }
  const a = cells(own)
  assert.ok((a.n.get('minecraft:purpur_block') ?? 0) > 100, JSON.stringify([...a.n]))
  assert.equal(a.n.get('minecraft:gold_block'), undefined)
  // 一个 mod 带自己的地基（每座楼的底层都是这一块）
  const blocks = [[0, 0, 0, 0]]
  const b = cells(source({ name: 'mod', files: { 'data/minecraft/structure/end_city/base_floor.json': { size: [10, 4, 10], palette: [{ Name: 'minecraft:gold_block' }], blocks, entities: [] } } }))
  assert.ok((b.n.get('minecraft:gold_block') ?? 0) >= 1)
})
