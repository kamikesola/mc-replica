/**
 * v34：要塞、末影之眼、末地传送门、蠹虫。和原版 1.21.4 的结果逐条对照（tools/vanilla/make-end-fixture.py 生成）
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { EnderEye, EYE_LIFE } from '../src/entity/enderEye'
import { cured, hideout, infest, infested, wake } from '../src/entity/silverfish'
import { builtinLoot } from '../src/items/builtinLoot'
import { BlockType, fullStateName, NAME_BY_STATE, parseState } from '../src/terrain/blocks'
import { complete, emptyFrame, END_SPAWN, platform, podium, podiumSpot, withEye } from '../src/terrain/endPortal'
import { chunkSource } from '../src/terrain/worker/surface'
import { settleFences, settleLeaves } from '../src/terrain/worldgen/feature/settle'
import { LegacyRandomSource } from '../src/terrain/worldgen/random/LegacyRandomSource'
import { Worldgen } from '../src/terrain/worldgen/Worldgen'
import { spikesFor } from '../src/terrain/worldgen/feature/end'
import { setLargeFeatureSeed } from '../src/terrain/worldgen/carver/Carver'
import { FastLegacyRandom } from '../src/terrain/worldgen/random/FastLegacyRandom'
import { WorldgenRandom } from '../src/terrain/worldgen/random/WorldgenRandom'
import { intersects } from '../src/terrain/worldgen/structure/piece'
import { setModels, USE_MODEL } from '../src/terrain/models'
import { Rings } from '../src/terrain/worldgen/structure/rings'
import { layStronghold, placeStrongholdPiece, type Stronghold } from '../src/terrain/worldgen/structure/stronghold'
import { builtinPack, repoPath, vanillaPack } from './loadDatapack'

type Case = { in: string[]; out: string[] }
const F = JSON.parse(readFileSync(process.env.F34 ?? repoPath('tests/fixtures/end34.json'), 'utf8')) as Record<string, Record<string, Case>>
const rows = (s: string): string[] => s.split(';').filter(Boolean)

/** 原版的类名 → 我们的 */
const KIND: Record<string, string> = { n: 'straight', h: 'prison', d: 'left', i: 'right', j: 'room', o: 'stairs', l: 'spiral', c: 'five', a: 'chest', e: 'library', g: 'portal', b: 'filler', m: 'start' }
const DOOR: Record<string, string> = { a: 'opening', b: 'wood', c: 'grates', d: 'iron', OPENING: 'opening', WOOD_DOOR: 'wood', GRATES: 'grates', IRON_DOOR: 'iron' }

const lay = (seed: string, cx: number, cz: number, sea = 32, minY = 0): Stronghold =>
  layStronghold(
    (i) => {
      const r = new FastLegacyRandom(0n)
      setLargeFeatureSeed(r, BigInt(seed) + BigInt(i), cx, cz)
      return r
    },
    cx * 16 + 2,
    cz * 16 + 2,
    sea,
    minY
  )

test('要塞由哪些块拼成：种类、位置、朝向、第几块、什么门、哪边有口子', () => {
  let n = 0
  for (const [name, c] of Object.entries(F.layout)) {
    const s = lay(c.in[0], +c.in[1], +c.in[2])
    const want = rows(c.out[0]).map((l) => {
      const [k, x0, y0, z0, x1, y1, z1, facing, depth, rest] = l.split(',')
      const [door, ...flags] = rest.split(':')
      return [KIND[k], x0, y0, z0, x1, y1, z1, facing, depth, k === 'b' ? '' : DOOR[door], ...(k === 'a' ? [] : flags)].join()
    })
    const got = s.pieces.map((p) =>
      [p.kind, p.box.x0, p.box.y0, p.box.z0, p.box.x1, p.box.y1, p.box.z1, p.facing, p.depth, p.kind === 'filler' ? '' : p.door, ...(p.open ?? []), ...(p.type !== undefined ? [p.type] : []), ...(p.steps !== undefined ? [p.steps] : []), ...(p.tall !== undefined ? [p.tall] : [])].join()
    )
    assert.deepEqual(got, want, name)
    n += got.length
  }
  assert.ok(n > 3000, String(n))
})

const hash = (x: number, y: number, z: number, n: number): number => {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  return (h >>> 0) % n
}
const fnv = (h: number, t: string): number => {
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619)
  return h
}
/** 状态的名字，去掉 minecraft: */
const NAMES: string[] = []
const nameOf = (s: number): string => (NAMES[s] ??= fullStateName(s).replace('minecraft:', ''))

test('要塞的每一格：放进一片有洞的石头里，每个区块和原版一格不差；箱子、刷怪笼也是', () => {
  let chests = 0
  for (const [name, c] of Object.entries(F.blocks)) {
    const [seed, scx, scz, T] = c.in
    const s = lay(seed, +scx, +scz)
    const cells = new Map<string, number>()
    const key = (x: number, y: number, z: number) => `${x},${y},${z}`
    const stone = parseState('minecraft:stone')!
    for (const { box: b } of s.pieces) for (let x = b.x0; x <= b.x1; x++) for (let y = b.y0; y <= b.y1; y++) for (let z = b.z0; z <= b.z1; z++) if (hash(x >> 1, +T + (y >> 1) * 7, z >> 1, 6) > 0) cells.set(key(x, y, z), stone)
    const get = (x: number, y: number, z: number) => cells.get(key(x, y, z)) ?? BlockType.air
    const level = { minY: -64, get, set: (x: number, y: number, z: number, v: number) => void cells.set(key(x, y, z), v) }
    const things: string[] = []
    const notes = {
      chest: (x: number, y: number, z: number, t: string, seed: bigint) => void things.push(`${x},${y},${z},${t.replace('minecraft:', '')},${seed}`),
      spawner: (x: number, y: number, z: number, mob: string) => void things.push(`${x},${y},${z},spawner,${mob}`),
      block: () => {},
      mob: () => {}
    }
    const [cx0, cx1, cz0, cz1] = [s.box.x0 >> 4, s.box.x1 >> 4, s.box.z0 >> 4, s.box.z1 >> 4]
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cz = cz0; cz <= cz1; cz++) {
        const r = new WorldgenRandom(0n)
        r.setFeatureSeed(r.setDecorationSeed(BigInt(seed), cx * 16, cz * 16), +c.out[0], 4)
        const limit = { x0: cx * 16, y0: -60, z0: cz * 16, x1: cx * 16 + 15, y1: 255, z1: cz * 16 + 15 }
        for (const p of s.pieces) if (intersects(p.box, limit)) placeStrongholdPiece(p, level, limit, r, notes)
      }
    if (process.env.FULL) {
      const bad: string[] = []
      for (const l of readFileSync(`${process.env.FULL}${name}.txt`, 'utf8').split('\n').filter(Boolean)) {
        const m = /^(-?\d+),(-?\d+),(-?\d+),(.*)$/.exec(l)!
        const mine = nameOf(get(+m[1], +m[2], +m[3]))
        if (mine !== m[4]) bad.push(`${l} 我们是 ${mine}`)
      }
      console.log(name, bad.length, bad.slice(0, 12))
    }
    assert.deepEqual(things.sort(), rows(c.out[2]).sort(), `${name} 箱子和刷怪笼`)
    chests += things.length
    const prints: string[] = []
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cz = cz0; cz <= cz1; cz++) {
        let [h, n] = [0x811c9dc5, 0]
        for (let y = s.box.y0 - 1; y <= s.box.y1 + 1; y++)
          for (let z = cz * 16; z < cz * 16 + 16; z++)
            for (let x = cx * 16; x < cx * 16 + 16; x++) {
              const v = get(x, y, z)
              if (v === BlockType.air) continue
              h = fnv(h, `${x},${y},${z},${nameOf(v)};`)
              n++
            }
        prints.push(`${cx},${cz},${n},${(h >>> 0).toString(16)}`)
      }
    // 原版那边的盒子四面各大了 12 格（地形要给它让位置），多出来的区块是空的
    assert.deepEqual(prints.filter((p) => !p.includes(',0,811c9dc5')), rows(c.out[1]).filter((p) => !p.includes(',0,811c9dc5')), `${name} 方块`)
  }
  assert.ok(chests > 15, String(chests))
})

/** 有东西的格子：空气、草、藤蔓这些不算（不挡路的先后顺序和邻居区块有关） */
const solidAt = (s: number): boolean => s !== BlockType.air && !/air$|vein|lichen|vine|grass|leaves|flower|moss_carpet|bush|fern|mushroom$|torch$|water|lava|bubble|pointed_dripstone|cobweb|bud$|cluster$/.test(NAME_BY_STATE[s])

test('一圈一圈的摆法：128 座要塞各在哪；末影之眼找最近的一座', { skip: vanillaPack() ? false : '没有原版数据包' }, () => {
  const wg = new Worldgen([builtinPack(), vanillaPack()!])
  const c = F.rings.world
  wg.setSeed(c.out[0])
  const s = chunkSource(wg, 'minecraft:overworld', wg.getSettings('minecraft:overworld')).structures
  const mine = s.allSpots('minecraft:strongholds').map(String)
  const want = rows(c.out[1])
  assert.equal(mine.length, 128)
  assert.deepEqual([...mine].sort(), [...want].sort())
  for (const [name, n] of Object.entries(F.near)) {
    const at = s.nearest(Number(n.in[0]), Number(n.in[2]), '#minecraft:eye_of_ender_located')
    assert.equal(at && `${at.x},0,${at.z}`, n.out[0], name)
  }
})

test('真的主世界里的要塞：周围的地形给它让位置，哪些格子是空的和原版一样', { skip: vanillaPack() ? false : '没有原版数据包' }, () => {
  const wg = new Worldgen([builtinPack(), vanillaPack()!])
  for (const [name, c] of Object.entries(F.real)) {
    wg.setSeed(c.out[0])
    const [cx, cz] = c.in.map(Number)
    const s = wg.getSettings('minecraft:overworld')
    const src = chunkSource(wg, 'minecraft:overworld', s)
    const nine: Uint16Array[] = []
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) nine.push(src.withDecorations(cx + dx, cz + dz))
    settleLeaves(nine, s.height)
    settleFences(nine, s.height)
    const masks = c.out[2].split(';')
    let bad = 0
    let brick = 0
    // 每层 256 位，十六进制，1 是有东西；只比要塞在的那几层
    for (let y = -40; y < 40; y++) {
      const row = masks[y + 40]
      for (let i = 0; i < 256; i++) {
        const v = nine[4][(y + 64) * 256 + i]
        if (/stone_brick/.test(NAME_BY_STATE[v])) brick++
        if (((parseInt(row[i >> 2], 16) >> (3 - (i & 3))) & 1) !== (solidAt(v) ? 1 : 0)) bad++
      }
    }
    assert.ok(brick > 20, `${name} 没有要塞？${brick}`)
    // 剩下的几格是别的地物（紫晶、滴水石、火把）边上的先后
    assert.ok(bad <= 8, `${name} 有 ${bad} 格不一样`)
  }
})

test('十二个框架放满眼睛：哪种朝向算齐、哪九格变成传送门', () => {
  const FRAME = (face: string, eye: boolean) => parseState(`minecraft:end_portal_frame[eye=${eye},facing=${face}]`)!
  const RING: [number, number][] = []
  for (let i = 0; i < 12; i++) RING.push(([[i - 1, -2], [2, i - 4], [7 - i, 2], [-2, 10 - i]] as [number, number][])[Math.floor(i / 3)])
  let opened = 0
  for (const [name, c] of Object.entries(F.frames)) {
    const [lx, lz] = c.in[0].split(',').map(Number)
    const cells = new Map(RING.map(([x, z], i) => [`${x},0,${z}`, FRAME(c.in[1].split(',')[i], x !== lx || z !== lz)]))
    const get = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? BlockType.air
    const s = get(lx, 0, lz)
    assert.ok(emptyFrame(s), name)
    cells.set(`${lx},0,${lz}`, withEye(s))
    assert.equal(emptyFrame(withEye(s)), false)
    assert.equal(fullStateName(withEye(s)).replace('minecraft:', ''), c.out[1])
    const got = complete(get, lx, 0, lz)
    const sort = (l: string[]) => l.sort().join(';')
    // 填进去的传送门可能把框架自己盖掉：只比哪几格是传送门
    assert.equal(sort((got ?? []).map(([x, y, z]) => `${x},${y},${z}`)), sort(rows(c.out[2])), name)
    if (got) opened++
    // 少一个框架就不开
    const [gx, gz] = RING.find(([x, z]) => x !== lx && z !== lz)!
    cells.delete(`${gx},0,${gz}`)
    assert.equal(complete(get, lx, 0, lz), null, name)
  }
  assert.ok(opened > 20 && opened < 300, String(opened))
})

test('框架少一只眼睛不开门；装了资源包，传送门也还是用我们的星空画（原版的模型文件是空的）', () => {
  const RING: [number, number, string][] = [-1, 0, 1].flatMap((i): [number, number, string][] => [[i, -2, 'south'], [2, i, 'west'], [i, 2, 'north'], [-2, i, 'east']])
  for (let blind = -1; blind < 12; blind++) {
    const cells = new Map(RING.map(([x, z, f], i) => [`${x},0,${z}`, parseState(`minecraft:end_portal_frame[eye=${i !== blind},facing=${f}]`)!]))
    const got = complete((x, y, z) => cells.get(`${x},${y},${z}`) ?? BlockType.air, RING[3][0], 0, RING[3][1])
    assert.equal(got?.length ?? 0, blind < 0 ? 9 : 0, `少了第 ${blind} 只`)
  }
  const states: unknown[] = new Array(NAME_BY_STATE.length).fill(null)
  const [portal, stone] = [parseState('minecraft:end_portal')!, BlockType.stone]
  states[portal] = states[stone] = [{ choices: [] }]
  setModels({ states } as never)
  assert.deepEqual([USE_MODEL[portal], USE_MODEL[stone]], [0, 1])
  setModels(null)
})

test('回去的门、出生平台', () => {
  for (const [name, c] of Object.entries(F.podium)) {
    const cells = new Map(podium(0, 0, 0, c.in[0] === 'true').map(([x, y, z, s]) => [`${x},${y},${z}`, fullStateName(s).replace('minecraft:', '')]))
    const got = [...cells].filter(([k, s]) => !(s === 'air' && Number(k.split(',')[1]) > 5)).map(([k, s]) => `${k},${s}`)
    assert.deepEqual(got.sort(), rows(c.out[0]).sort(), name)
  }
  for (const [name, c] of Object.entries(F.arrive)) {
    const [, dy] = [0, name === 'player' ? 0 : 1]
    assert.equal(c.out[0], `(${END_SPAWN.x}, ${(END_SPAWN.y + dy).toFixed(1)}, ${END_SPAWN.z})`)
    assert.equal(Number(c.out[2]), END_SPAWN.yaw)
    const cells = new Map<string, number>()
    for (let x = 97; x <= 103; x++) for (let y = 46; y <= 53; y++) for (let z = -3; z <= 3; z++) if (hash(x, y, z, 3) === 0) cells.set(`${x},${y},${z}`, parseState('minecraft:cobblestone')!)
    const get = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? BlockType.air
    for (const [x, y, z, s] of platform(get)) cells.set(`${x},${y},${z}`, s)
    assert.deepEqual(platform(get), [], '再铺一遍什么都不用改')
    assert.deepEqual([...cells].filter(([, s]) => s !== BlockType.air).map(([k, s]) => `${k},${fullStateName(s).replace('minecraft:', '')}`).sort(), rows(c.out[3]).sort(), name)
  }
  // 门放在 (0, 0) 最上面的方块；已经有一座就放在原来的地方
  const col = (list: Record<number, number>) => (x: number, y: number, z: number) => (x === 0 && z === 0 ? (list[y] ?? BlockType.air) : BlockType.air)
  const [stone, bedrock] = [BlockType.end_stone, BlockType.bedrock]
  assert.deepEqual(podiumSpot(col({ 60: stone, 63: parseState('minecraft:fire')! }), 0, 127), { y: 60, open: false })
  assert.equal(podiumSpot(col({}), 0, 127), null)
  const pillar = { 59: bedrock, 60: bedrock, 61: bedrock, 62: bedrock, 63: bedrock, 70: stone } // 柱子上面又搭了一块
  assert.deepEqual(podiumSpot(col(pillar), 0, 127), { y: 60, open: false })
  assert.deepEqual(podiumSpot((x, y, z) => (x === 1 && y === 60 && z === 0 ? parseState('minecraft:end_portal')! : col(pillar)(x, y, z)), 0, 127), { y: 60, open: true })
})

test('末影之眼怎么飞：每 tick 的位置和原版一样，81 tick 停下', () => {
  for (const [name, c] of Object.entries(F.eye)) {
    const [x, y, z, tx, ty, tz] = c.in.map(Number)
    const e = new EnderEye(x, y, z, true)
    e.aim({ x: tx, y: ty, z: tz })
    const want = rows(c.out[0])
    want.forEach((p, i) => {
      e.tick()
      assert.equal(`${e.pos.x},${e.pos.y},${e.pos.z}`, p.split(',').map(Number).join(), `${name} 第 ${i} tick`)
    })
    assert.equal(e.done, 'drop')
    assert.equal(want.length, EYE_LIFE + 1)
  }
  const broken = new EnderEye(0, 0, 0, false)
  for (let i = 0; i <= EYE_LIFE; i++) broken.tick()
  assert.equal(broken.done, 'shatter')
})

test('蠹虫：叫醒哪几块石头、往哪面墙里钻', () => {
  const java = (seed: string) => new LegacyRandomSource(BigInt(seed))
  for (const [name, c] of Object.entries(F.friends)) {
    const cells = new Set(rows(c.in[1]))
    const r = java(c.in[0])
    const stone = parseState('minecraft:infested_stone')!
    const got = [...wake((x, y, z) => (cells.has(`${x},${y},${z}`) ? stone : BlockType.air), [0, 0, 0], () => r.nextBoolean())].map(String)
    assert.deepEqual(got.sort(), rows(c.out[1]).sort(), name)
    assert.equal(Number(c.out[0]) * 2, 20)
  }
  const SIX = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]].map(String)
  let hid = 0
  for (const [name, c] of Object.entries(F.hide)) {
    const walls = c.in[2].split(';')
    const get = (x: number, y: number, z: number) => {
      const i = SIX.indexOf(`${x},${y},${z}`)
      return i < 0 ? BlockType.air : parseState(`minecraft:${walls[i]}`)!
    }
    const r = java(c.in[0])
    const dy = Number(c.in[1])
    for (let i = 0; i < c.out[0].length; i++) {
      const hole = hideout(get, { x: 0.5, y: dy, z: 0.5 }, (n) => r.nextInt(n))
      if (hole) {
        assert.equal(c.out[0][i], 'm', name)
        const now = walls.map((w, k) => (SIX[k] === String(hole.at) ? fullStateName(hole.state).replace('minecraft:', '') : w))
        assert.deepEqual(now, rows(c.out[1]), name)
        hid++
        break
      }
      // 不钻就看要不要散步（五分之一）：要的话后面抽的随机数和找路有关，不比了
      if (r.nextInt(5) === 0) {
        assert.ok(c.out[0][i] !== 'm', name)
        break
      }
      assert.equal(c.out[0][i], '-', name)
    }
  }
  assert.ok(hid > 5, String(hid))
})

test('蠹虫叫同伴：一直不停的话，水平 10 格、上下 5 格里的全叫醒，从自己这一层开始', () => {
  const s = parseState('minecraft:infested_stone')!
  const all = [...wake(() => s, [100, 20, -30], () => false)]
  assert.equal(all.length, 21 * 11 * 21)
  assert.equal(new Set(all.map(String)).size, all.length)
  const off = all.map(([x, y, z]) => [x - 100, y - 20, z + 30])
  for (const [axis, r] of [[0, 10], [1, 5], [2, 10]]) assert.deepEqual([Math.min(...off.map((o) => o[axis])), Math.max(...off.map((o) => o[axis]))], [-r, r])
  assert.deepEqual(off.slice(0, 3), [[0, 0, 0], [0, 0, 1], [0, 0, -1]])
  assert.ok(off.slice(0, 441).every((o) => o[1] === 0))
})

test('虫蛀的石头和普通的一一对应', () => {
  for (const n of ['stone', 'cobblestone', 'stone_bricks', 'mossy_stone_bricks', 'cracked_stone_bricks', 'chiseled_stone_bricks', 'deepslate[axis=x]', 'deepslate[axis=y]']) {
    const s = parseState(`minecraft:${n}`)!
    const i = infest(s)!
    assert.equal(fullStateName(i), `minecraft:infested_${n}`)
    assert.ok(infested(i) && !infested(s))
    assert.equal(cured(i), s)
  }
  assert.equal(infest(parseState('minecraft:dirt')!), null)
  // 敲碎什么都不掉；精准采集掉没虫的
  const s = parseState('minecraft:infested_stone_bricks')!
  assert.deepEqual(builtinLoot(s, null), [])
  assert.deepEqual(builtinLoot(s, { item: 'minecraft:iron_pickaxe', count: 1, ench: { 'minecraft:silk_touch': 1 } }), [{ item: 'minecraft:stone_bricks', count: 1 }])
})

test('简化的末地（公开版）：一座圆的主岛，十根黑曜石柱和原版一样，出生平台挨着岛边，只刷末影人', () => {
  const wg = new Worldgen([builtinPack()])
  wg.setSeed('42')
  const id = 'demo:end_lite'
  const src = chunkSource(wg, id, wg.getSettings(id))
  assert.equal(src.hasFeatures, true)
  assert.deepEqual(wg.biomes(id).possible, ['the_end', 'end_highlands', 'end_midlands', 'small_end_islands', 'end_barrens'].map((b) => `minecraft:${b}`))
  const biome = wg.biome('minecraft:the_end')
  assert.deepEqual([biome.skyColor, biome.fogColor, biome.precipitation, biome.monsters.map((m) => m.type).join()], [0, 0xa080a0, false, 'minecraft:enderman'])
  const chunks = new Map<string, Uint16Array>()
  const at = (x: number, y: number, z: number): string => {
    const k = `${x >> 4},${z >> 4}`
    if (!chunks.has(k)) chunks.set(k, src.withDecorations(x >> 4, z >> 4))
    return NAME_BY_STATE[chunks.get(k)![y * 256 + (z & 15) * 16 + (x & 15)]]
  }
  const top = (x: number, z: number): number => {
    let y = 127
    while (y >= 0 && at(x, y, z) === 'minecraft:air') y--
    return y
  }
  for (const s of spikesFor(42n)) {
    assert.equal(at(s.x, s.height, s.z), 'minecraft:bedrock')
    assert.equal(at(s.x, s.height - 1, s.z), 'minecraft:obsidian')
    assert.equal(at(s.x + s.radius, s.height - 1, s.z), 'minecraft:obsidian')
  }
  assert.equal(at(0, top(0, 0), 0), 'minecraft:end_stone')
  assert.ok(top(0, 0) > 55 && top(0, 0) < 70, `中间高 ${top(0, 0)}`)
  assert.ok(Math.abs(top(94, 0) - 48) <= 2, `边上高 ${top(94, 0)}`) // 从平台（y = 49 站着）走得上去
  assert.equal(top(140, 0), -1) // 外面是虚空
  assert.equal(top(0, -140), -1)
})

test('从近到远找要塞：为了少算，先按没挪过的位置排，结果和全部挪完再排一样', () => {
  // 群系是 80 格宽的条纹，大部分要塞都要挪
  const make = () => new Rings(5n, { distance: 4, spread: 3, count: 60 }, () => (qx, qz) => Math.floor((qx + 2 * qz) / 20) % 4 === 0)
  const all = make().near(0, 0, 1e6)
  assert.equal(all.length, 60)
  const r = new LegacyRandomSource(9n)
  for (let i = 0; i < 200; i++) {
    const [x, z] = [r.nextInt(3000) - 1500, r.nextInt(3000) - 1500]
    const far = ([cx, cz]: [number, number]) => Math.hypot(cx * 16 + 8 - x, cz * 16 + 8 - z)
    const mine = [...make().byDistance(x, z)].slice(0, 8).map(far)
    assert.deepEqual(mine, all.map(far).sort((a, b) => a - b).slice(0, 8), `${x},${z}`)
  }
})
