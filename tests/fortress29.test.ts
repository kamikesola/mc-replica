/**
 * 下界要塞、刷怪笼、烈焰人（v29）：和原版 1.21.4 的结果逐条对照（tools/vanilla/make-fortress-fixture.py 生成）
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { BlockType, fullStateName, parseState } from '../src/terrain/blocks'
import { fenceConnects, Dir } from '../src/terrain/placement'
import { withState, NAME_BY_STATE } from '../src/terrain/blocks'
import { FastLegacyRandom } from '../src/terrain/worldgen/random/FastLegacyRandom'
import { WorldgenRandom } from '../src/terrain/worldgen/random/WorldgenRandom'
import { setLargeFeatureSeed } from '../src/terrain/worldgen/carver/Carver'
import { layFortress, placePiece, type Fortress } from '../src/terrain/worldgen/structure/fortress'
import { intersects } from '../src/terrain/worldgen/structure/piece'
import { inFortress, structureBoxes, type StructureStart } from '../src/terrain/worldgen/structure/structures'
import { settleFences } from '../src/terrain/worldgen/feature/settle'
import { ChunkSource } from '../src/terrain/worker/pipeline'
import { chunkSource } from '../src/terrain/worker/surface'
import { Worldgen } from '../src/terrain/worldgen/Worldgen'
import { builtinPack, repoPath, vanillaPack } from './loadDatapack'
import { collisionBoxes } from '../src/control/shapes'
import { lineOfSight } from '../src/entity/clip'
import { createMob, loadMob } from '../src/entity/bestiary'
import { ThrownItem } from '../src/entity/thrown'
import { Blaze } from '../src/entity/blaze'
import { spawnerTick, type SpawnerWorld } from '../src/entity/spawner'
import type { HostileWorld } from '../src/entity/monster'
import type { MobPlayer, MobWorld } from '../src/entity/mob'
import type { SpawnerEntity } from '../src/items/containers'
import { LootTables } from '../src/items/loot'
import CHESTS from '../src/items/chestLoot.json'
import { decorationDeps } from '../src/terrain/worker/pipeline'
import { AROUND, assembleTask, decorateTask, protoTask } from '../src/terrain/worker/tasks'
import { generateChunk } from '../src/terrain/worker/surface'
import { BlockEntities, blockEntityFromNbt } from '../src/terrain/blockEntities'
import { spawnMonsters, type NaturalWorld } from '../src/entity/natural'
import { darkEnoughToSpawn, mobTarget } from '../src/entity/monster'
import { FORTRESS_MONSTERS } from '../src/terrain/worldgen/structure/structures'
import { monsterRoom } from '../src/terrain/worldgen/feature/terrain'
import type { WorldGenLevel } from '../src/terrain/worldgen/feature/core'

type Case = { in: string[]; out: string[] }
const F = JSON.parse(readFileSync(process.env.F29 ?? new URL('./fixtures/fortress29.json', import.meta.url), 'utf8')) as Record<string, Record<string, Case>>

/** 原版的类名 → 我们的 */
const KIND: Record<string, string> = {
  a: 'crossing', b: 'end', c: 'bridge', d: 'corridorStairs', e: 'balcony', f: 'entrance', g: 'corridorCrossing', h: 'corridorLeft', i: 'corridor', j: 'corridorRight', k: 'stalk', l: 'throne', o: 'room', p: 'stairs'
}
const start = (seed: string, cx: number, cz: number): Fortress => {
  const r = new FastLegacyRandom(0n)
  setLargeFeatureSeed(r, BigInt(seed), cx, cz)
  return layFortress(r, cx * 16 + 2, cz * 16 + 2)
}

test('要塞由哪些块拼成：种类、位置、朝向、第几块，断桥的种子，哪个拐角有箱子', () => {
  let n = 0
  for (const [name, c] of Object.entries(F.layout)) {
    const f = start(String(c.in[0]), +c.in[1], +c.in[2])
    const want = c.out[0].split(';').filter(Boolean).map((s) => {
      const [k, ...rest] = s.split(',')
      return [KIND[k], ...rest].join()
    })
    const got = f.pieces.map((p) => [p.kind, p.box.x0, p.box.y0, p.box.z0, p.box.x1, p.box.y1, p.box.z1, p.facing, p.depth, ...(p.seed !== undefined ? [p.seed] : p.chest !== undefined ? [p.chest] : [])].join())
    assert.deepEqual(got, want, name)
    n += got.length
  }
  assert.ok(n > 3000)
})

const hash = (x: number, y: number, z: number, n: number): number => {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  return (h >>> 0) % n
}

test('每一块的方块：整座放在高低不平的地上，每个区块和原版一格不差；箱子、刷怪笼也是', () => {
  const st = (s: string) => parseState(`minecraft:${s}`)!
  for (const [name, c] of Object.entries(F.blocks)) {
    const seed = BigInt(c.in[0])
    const f = start(String(c.in[0]), +c.in[1], +c.in[2])
    const T = +c.in[3]
    const [cx0, cx1, cz0, cz1] = [f.box.x0 >> 4, f.box.x1 >> 4, f.box.z0 >> 4, f.box.z1 >> 4]
    const W = (cx1 - cx0 + 1) * 16
    const D = (cz1 - cz0 + 1) * 16
    const cells = new Uint16Array(W * D * 256)
    const at = (x: number, y: number, z: number) => ((y + 64) * D + z - cz0 * 16) * W + x - cx0 * 16
    const ok = (x: number, y: number, z: number) => x >= cx0 * 16 && x < cx0 * 16 + W && z >= cz0 * 16 && z < cz0 * 16 + D && y >= -64 && y < 192
    // 原版那边是平坦世界：-61 草方块，下面是泥土、基岩（只看 0 以上的，下面会有村庄）
    const get = (x: number, y: number, z: number) => (!ok(x, y, z) ? BlockType.air : y <= -61 ? BlockType.dirt : cells[at(x, y, z)])
    for (let x = cx0 * 16; x < cx0 * 16 + W; x++)
      for (let z = cz0 * 16; z < cz0 * 16 + D; z++) {
        cells[at(x, 20 + hash(x >> 1, T, z >> 1, 40), z)] = st(['stone', 'netherrack', 'soul_sand'][hash(x, T + 2, z, 3)])
        const k = hash(x, T + 1, z, 12)
        if (k < 6) cells[at(x, 62 + hash(z, T, x, 14), z)] = st(['stone', 'lava', 'glowstone', 'glass', 'nether_brick_fence', 'chest'][k])
      }
    const notes: string[] = []
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cz = cz0; cz <= cz1; cz++) {
        const r = new WorldgenRandom(0n)
        r.setFeatureSeed(r.setDecorationSeed(seed, cx * 16, cz * 16), 1, 7)
        const limit = { x0: cx * 16, y0: 1, z0: cz * 16, x1: cx * 16 + 15, y1: 255, z1: cz * 16 + 15 }
        // 原版的世界最低 -64：桩子一直打到地面
        const level = { minY: -64, get, set: (x: number, y: number, z: number, s: number) => void (cells[at(x, y, z)] = s) }
        for (const p of f.pieces)
          if (intersects(p.box, limit))
            placePiece(p, level, limit, r, {
              chest: (x, y, z, _t, seed) => void notes.push(`${x},${y},${z},${/facing=(\w+)/.exec(fullStateName(get(x, y, z)))![1]},${seed}`),
              spawner: (x, y, z, mob) => void notes.push(`${x},${y},${z},spawner,${mob}`),
              block: () => {},
              mob: () => {}
            })
      }
    // 地形里撒的箱子没有战利品（种子 0）
    const want = c.out[1].split(';').filter((s) => s && !s.endsWith(',0'))
    assert.deepEqual(notes.sort(), want.sort(), `${name} 箱子和刷怪笼`)
    const fence = st('nether_brick_fence')
    const bad: string[] = []
    for (const s of c.out[0].split(';').filter(Boolean)) {
      const [cx, cz, count, print] = s.split(',')
      let h = 0x811c9dc5
      let n = 0
      for (let y = 0; y < 90; y++)
        for (let z = +cz * 16; z < +cz * 16 + 16; z++)
          for (let x = +cx * 16; x < +cx * 16 + 16; x++) {
            let b = get(x, y, z)
            if (b === BlockType.air) continue
            if (NAME_BY_STATE[b] === 'minecraft:nether_brick_fence')
              b = withState(fence, { north: fenceConnects(b, get(x, y, z - 1), Dir.north), south: fenceConnects(b, get(x, y, z + 1), Dir.south), west: fenceConnects(b, get(x - 1, y, z), Dir.west), east: fenceConnects(b, get(x + 1, y, z), Dir.east) })
            let t = NAME_BY_STATE[b].replace('minecraft:', '')
            if (/fence|stairs/.test(t)) t += fullStateName(b).replace(/.*?(\[.*)/, '$1')
            t = `${x},${y},${z},${t};`
            for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619)
            n++
          }
      if (n !== +count || (h >>> 0).toString(16) !== print) bad.push(`${cx},${cz} ${n}/${count}`)
    }
    assert.deepEqual(bad, [], name)
  }
})

// ---------------------------------------------------------------- 真的下界（要原版数据包）

const vanilla = vanillaPack()
const skip = vanilla && existsSync(repoPath('datapacks/vanilla/worldgen/placed_feature')) ? false : '没有 datapacks/vanilla/worldgen，跳过'
const world = (seed: string) => {
  const wg = new Worldgen([builtinPack(), vanilla!])
  wg.setSeed(seed)
  return wg
}

test('哪里有要塞：每个格子抽中的是要塞还是堡垒遗迹（要看群系）、多大', { skip }, () => {
  const c = F.starts.real
  const [x0, z0, n] = c.in.map(Number)
  const wg = world(c.out[0])
  const src = new ChunkSource(wg, 'minecraft:nether', wg.getSettings('minecraft:nether'))
  const want = c.out[1].split(';').filter(Boolean)
  const forts = new Set(want.filter((s) => s.includes(',fortress,')))
  let got = 0
  for (const s of want) {
    const [cx, cz, id, count, ...box] = s.split(',')
    const st = src.structures.startAt(+cx, +cz)
    // v32：有零件的话，堡垒遗迹也拼出来比；没有就空着
    if (id !== 'fortress' && !wg.registry.templatePool.has('minecraft:bastion/starts')) {
      assert.ok(!st, s)
      continue
    }
    assert.ok(st, s)
    assert.equal(st.id, `minecraft:${id}`)
    assert.deepEqual([st.pieces.length, st.box.x0, st.box.y0, st.box.z0, st.box.x1, st.box.y1, st.box.z1], [+count, ...box.map(Number)], s)
    if (id === 'fortress') got++
  }
  assert.equal(want.length, n * n) // 每个格子都有一个
  assert.equal(got, forts.size)
  // 最近的一座：和一个一个量的一样
  for (const [x, z] of [[0, 0], [5000, -3000], [-700, 12], [x0 * 100, z0 * 50]]) {
    const near = src.structures.nearest(x, z, 'minecraft:fortress')!
    assert.ok(forts.has([...forts].find((s) => s.startsWith(`${near.x / 16},${near.z / 16},`))!))
  }
})

test('生成好的下界区块：要塞占的格子和原版一样，刷哪张表里的怪也一样', { skip, timeout: 600_000 }, () => {
  const wg = world(F.starts.real.out[0])
  const s = wg.getSettings('minecraft:nether')
  let bricks = 0
  let listed = 0
  for (const [name, c] of Object.entries(F.real)) {
    const [cx, cz] = c.in.map(Number)
    const nine: Uint16Array[] = []
    const src = chunkSource(wg, 'minecraft:nether', s)
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) nine.push(src.withDecorations(cx + dx, cz + dz))
    settleFences(nine, s.height)
    const names = c.out[0].split(' ')
    const mine = nine[4]
    const PARTS = /^minecraft:(nether_brick|spawner|chest|nether_wart(?!_block))/
    let bad = 0
    let total = 0
    for (let i = 0; i < c.out[1].length; i++) {
      const want = `minecraft:${names[c.out[1].charCodeAt(i) - 48].replace('minecraft:', '')}`
      const got = fullStateName(mine[40 * 256 + i])
      if (!PARTS.test(want) && !PARTS.test(got)) continue
      total++
      if (want.replace(',waterlogged=false', '').replace('[waterlogged=false]', '') !== got.replace(',waterlogged=false', '')) bad++
    }
    bricks += total
    assert.ok(bad <= total * 0.003, `${name} 对不上 ${bad}/${total}`)
    // 刷哪张表：脚下是下界砖、又在整座的盒子里，或者在哪一块的盒子里
    const near = structureBoxes(src.structures.touching(cx, cz), cx, cz)
    let k = 0
    for (let y = 44; y < 86; y += 3)
      for (let z = cz * 16 + 1; z < cz * 16 + 16; z += 5)
        for (let x = cx * 16 + 1; x < cx * 16 + 16; x += 5) {
          const below = NAME_BY_STATE[mine[((y - 1) * 16 + (z & 15)) * 16 + (x & 15)]]
          assert.equal(inFortress(near, x, y, z, below === 'minecraft:nether_bricks') ? 'F' : '.', c.out[2][k++], `${name} ${x},${y},${z}`)
          listed++
        }
  }
  assert.ok(bricks > 5000 && listed > 500)
})

// ---------------------------------------------------------------- 刷怪笼、烈焰人

/** 循环着用的随机数，和 MonsterDump.java 的 Tape 一样 */
const tape = (s: string) => {
  const v = s.split(',').map(Number)
  let i = 0
  return () => v[i++ % v.length]
}
const cellsOf = (blocks: string) => {
  const m = new Map<string, number>()
  if (blocks !== '-')
    for (const b of blocks.split(';')) {
      const [x, y, z, s] = b.split(',')
      m.set(`${x},${y},${z}`, parseState(`minecraft:${s.replaceAll('&', ',')}`)!)
    }
  return (x: number, y: number, z: number) => m.get(`${x},${y},${z}`) ?? (y <= -61 ? BlockType.dirt : BlockType.air)
}
const calm: HostileWorld = { difficulty: 'normal', skyDarken: 0, isDay: true, light: () => ({ sky: 15, block: 0 }), lineOfSight: () => true, attackPlayer: () => true, ignitePlayer: () => {}, shoot: () => {}, explode: () => {} }

test('刷怪笼：什么时候刷、在哪、朝哪、下次等多久；太亮、太挤、太远、和平模式都不刷', () => {
  let born = 0
  for (const [name, c] of Object.entries(F.cage)) {
    const [kind, random, blocks, at, have, ticks, difficulty, dark] = c.in
    const [x, y, z] = at.split(',').map(Number)
    const base = cellsOf(blocks)
    const mobs = Array.from({ length: +have }, (_, i) => createMob(kind as 'blaze', 4.8 + i * 1.1, -34, 12.5))
    const r = tape(random)
    const first: string[] = []
    const w: SpawnerWorld = {
      hostile: { ...calm, skyDarken: +dark, difficulty: difficulty as 'normal' },
      difficulty: difficulty as 'normal',
      state: (a, b, d) => (a === 8 && b === -30 && d === 8 ? parseState('minecraft:spawner')! : base(a, b, d)),
      player: { x, y, z, width: 0.6, height: 1.8 },
      mobs,
      random: r,
      // 原版 Mob.finalizeSpawn：跟踪距离的随机加成（两个数）、是不是左撇子
      finish: () => void (r(), r(), r())
    }
    const be: SpawnerEntity = { kind: 'spawner', items: [], mob: kind, delay: 20 }
    const delays: number[] = []
    for (let t = 0; t < +ticks; t++) {
      for (const m of spawnerTick(w, 8, -30, 8, be)) first.push([m.pos.x, m.pos.y, m.pos.z, m.yaw].map((v) => +v.toFixed(3)).join())
      delays.push(be.delay)
    }
    const want = c.out[1].split(';').filter(Boolean).map((s) => s.split(',').map((v) => +(+v).toFixed(3)).join())
    // 僵尸、骷髅、蜘蛛刷出来以后还要抽拿什么、骑不骑（两边抽的个数不一样），所以只比第一只刷出来的那一下
    if (kind !== 'blaze') {
      const k = delays.findIndex((d, i) => i > 19 && d > 20)
      const j = c.out[0].split(',').findIndex((d, i) => i > 19 && +d > 20)
      assert.equal(k, j, name)
      if (first.length) assert.ok(want.includes(first[0]), `${name} ${first[0]} ${want}`)
    } else {
      assert.deepEqual(delays, c.out[0].split(',').filter(Boolean).map(Number), name)
      assert.deepEqual(first.sort(), want.sort(), name)
    }
    born += first.length
  }
  assert.ok(born > 40)
})

test('烈焰人开火：什么时候冒火、哪一 tick 射、往哪射；挡住了不射，凑近了改用手', () => {
  let shots = 0
  for (const [name, c] of Object.entries(F.blaze)) {
    const [at, to, random, ticks, blocks] = c.in
    const [x, y, z] = at.split(',').map(Number)
    const [px, py, pz] = to.split(',').map(Number)
    const m = new Blaze('blaze', x, y, z)
    const p: MobPlayer = { x: px, y: py, z: pz, eyeY: py + 1.62, held: null, alive: true, width: 0.6, height: 1.8 }
    const base = cellsOf(blocks)
    let out = ''
    const h: HostileWorld = {
      ...calm,
      lineOfSight: (a, b) => lineOfSight((i, j, k) => collisionBoxes(base(i, j, k)), a, b),
      throwItem: (t) => {
        shots++
        out += `[${[t.pos.x, t.pos.y, t.pos.z, t.velocity.x, t.velocity.y, t.velocity.z].map((v) => v.toFixed(6)).join()}]`
      }
    }
    const w = { random: tape(random) } as unknown as MobWorld
    for (let t = 0; t < +ticks; t++) {
      const n = out.length
      m.attack(w, h, p)
      const shot = out.slice(n)
      out = out.slice(0, n) + (m.charged ? '1' : '0') + shot
    }
    const num = /-?\d+(\.\d+)?(E-?\d+)?(?=[,\]])/g
    assert.equal(out.replace(num, '#'), c.out[0].replace(num, '#'), name)
    const want = c.out[0].match(num) ?? []
    out.match(num)?.forEach((v, i) => assert.ok(Math.abs(+v - +want[i]) < 1e-4, `${name} ${v} ${want[i]}`))
  }
  assert.ok(shots > 20)
})

test('烈焰人往上飞：玩家的眼睛高出一段才飞，这一段每 100 tick 换一次', () => {
  for (const [name, c] of Object.entries(F.rise)) {
    const [at, to, random, vy, ticks] = c.in
    const [x, y, z] = at.split(',').map(Number)
    const [px, py, pz] = to.split(',').map(Number)
    const m = new Blaze('blaze', x, y, z)
    m.body.velocity.y = +vy
    const p: MobPlayer = { x: px, y: py, z: pz, eyeY: py + 1.62, held: null, alive: true }
    const r = tape(random)
    const got = Array.from({ length: +ticks }, () => (m.rise(r, p), Math.abs(m.body.velocity.y)))
    c.out[0].split(',').filter(Boolean).forEach((v, i) => assert.ok(Math.abs(Math.abs(+v) - got[i]) < 1e-5, `${name} 第 ${i} tick ${v} ${got[i]}`))
  }
})

test('烈焰人飘下来、摔不死；水里掉血，岩浆里没事', () => {
  for (const [name, c] of Object.entries(F.fly)) {
    const [at, v, ticks, blocks] = c.in
    const [x, y, z] = at.split(',').map(Number)
    const [vx, vy, vz] = v.split(',').map(Number)
    const m = new Blaze('blaze', x, y, z)
    m.body.velocity = { x: vx, y: vy, z: vz }
    const base = cellsOf(blocks)
    const w = { block: base, shape: (a: number, b: number, d: number) => collisionBoxes(base(a, b, d)), minY: -64, player: null, hostile: calm, random: () => 0.5 } as unknown as MobWorld
    const want = c.out[0].split(';').filter(Boolean)
    for (let t = 0; t < +ticks; t++) {
      m.tick(w)
      const [wy, wh] = want[t].split(',').map(Number)
      assert.ok(Math.abs(m.pos.y - wy) < 2e-3, `${name} 第 ${t} tick y ${m.pos.y} ${wy}`)
      assert.equal(m.vitals.health, wh, `${name} 第 ${t} tick 血`)
    }
  }
  const [hp, attack, , range, xp] = (F.stats as unknown as string[]).map(Number)
  const m = new Blaze('blaze', 0, 0, 0)
  assert.deepEqual([m.type.attributes!.attack_damage, m.type.attributes!.follow_range, m.xpReward()], [attack, range, xp])
  assert.ok(hp >= 0)
})

test('战利品箱：同一个种子，每一格里是什么、几个都和原版一样', () => {
  const tables = new LootTables(new Map(Object.entries(CHESTS as Record<string, Record<string, unknown>>)))
  let n = 0
  for (const [name, c] of Object.entries(F.loot)) {
    const got = tables.chest(`minecraft:chests/${c.in[0]}`, new FastLegacyRandom(BigInt(c.in[1])))!
    const text = got.flatMap((st, i) => (st ? [`${i},${st.item.replace('minecraft:', '')},${st.count}`] : [])).join(';')
    assert.equal(text, c.out[0].split(';').filter(Boolean).join(';'), name)
    n += got.filter(Boolean).length
  }
  assert.ok(n > 200)
  assert.equal(tables.chest('minecraft:chests/none', new FastLegacyRandom(1n)), null)
})

// ---------------------------------------------------------------- 我们自己的部分

const lite = (mods: Record<string, unknown> = {}, seed: string | number = 42) => {
  const wg = new Worldgen([builtinPack(), { name: 'mod:test', files: mods }])
  wg.setSeed(String(seed))
  return wg
}
const NETHER_LITE = 'demo:nether_lite'

test('公开版的简化下界也有要塞：格子里都是要塞；三段任务拼出来的和一次算出来的一样，刷怪笼、箱子跟着区块走', () => {
  const wg = lite()
  const s = wg.getSettings(NETHER_LITE)
  const src = chunkSource(wg, NETHER_LITE, s)
  assert.ok(src.hasFeatures)
  const near = src.structures.nearest(0, 0, 'minecraft:fortress')!
  const start = src.structures.startAt(near.x / 16, near.z / 16)!
  assert.equal(src.structures.nearest(0, 0, 'minecraft:village'), null)
  // 27 × 27 个区块一格，每格都有
  for (let gx = -2; gx < 2; gx++) for (let gz = -2; gz < 2; gz++) assert.ok(src.structures.nearest(gx * 432 + 200, gz * 432 + 200, undefined, 1))
  const throne = start.pieces.find((p) => 'kind' in p && p.kind === 'throne') ?? start.pieces[0]
  const [cx, cz] = [throne.box.x0 >> 4, throne.box.z0 >> 4]
  const made: string[] = []
  const memo = <T>(f: (a: number, b: number) => T) => {
    const m = new Map<string, T>()
    return (a: number, b: number): T => {
      const k = `${a},${b}`
      if (!m.has(k)) m.set(k, f(a, b))
      return m.get(k)!
    }
  }
  type Deco = ReturnType<typeof decorateTask>
  const proto = memo((a, b) => protoTask(wg, NETHER_LITE, s, a, b))
  const decorate: (a: number, b: number) => Deco = memo((a, b) => decorateTask(wg, NETHER_LITE, s, a, b, AROUND.map(([dx, dz]) => proto(a + dx, b + dz)), decorationDeps(a, b).map(([ex, ez]) => [ex, ez, decorate(ex, ez)] as [number, number, Deco])))
  for (let x = cx; x <= cx + 1; x++)
    for (let z = cz; z <= cz + 1; z++) {
      const whole = generateChunk(wg, NETHER_LITE, s, x, z, { mesh: false })
      const parts = assembleTask(wg, NETHER_LITE, s, x, z, AROUND.map(([dx, dz]) => proto(x + dx, z + dz)), AROUND.map(([dx, dz]) => decorate(x + dx, z + dz)))
      assert.deepEqual(parts.blocks, whole.blocks)
      assert.deepEqual(parts.made, whole.made)
      for (const [a, b, c, be] of whole.made ?? []) {
        made.push(be.kind)
        assert.equal(NAME_BY_STATE[whole.blocks[(b * 16 + (c & 15)) * 16 + (a & 15)]], `minecraft:${be.kind}`)
        if (be.kind === 'spawner') assert.equal(be.mob, 'minecraft:blaze')
        if (be.kind === 'chest') assert.equal(be.loot!.table, 'minecraft:chests/nether_bridge')
      }
    }
  assert.ok(made.includes('spawner'))
  // 后来被别的方块盖掉的不算
  const later = new ChunkSource(wg, NETHER_LITE, s)
  let had = 0
  for (let x = cx; x <= cx + 1; x++)
    for (let z = cz; z <= cz + 1; z++) {
      const blocks = later.withDecorations(x, z)
      had += later.blockEntities(x, z, blocks).length
      assert.deepEqual(later.blockEntities(x, z, blocks.fill(0)), [])
    }
  assert.ok(had > 0)
})

test('数据包、mod 能改要塞：隔多远一座、长在哪个群系、里面刷什么', () => {
  const at = (files: Record<string, unknown>, settings = NETHER_LITE) => {
    const wg = lite(files)
    return new ChunkSource(wg, settings, wg.getSettings(settings)).structures
  }
  const dense = at({ 'data/minecraft/worldgen/structure_set/nether_complexes.json': { structures: [{ structure: 'fortress', weight: 1 }], placement: { type: 'random_spread', spacing: 10, separation: 9, salt: 1 } } })
  for (let i = -3; i < 3; i++) assert.ok(dense.startAt(i * 10, i * 10))
  assert.equal(dense.startAt(1, 0), null)
  const plains = {
    'data/test/worldgen/structure/keep.json': { type: 'minecraft:fortress', biomes: ['minecraft:plains', 'minecraft:desert', 'minecraft:forest', 'minecraft:ocean'], step: 'surface_structures', spawn_overrides: { monster: { bounding_box: 'piece', spawns: [{ type: 'minecraft:witch', weight: 1, minCount: 1, maxCount: 1 }] } } },
    'data/test/worldgen/structure_set/keeps.json': { structures: [{ structure: 'test:keep', weight: 1 }], placement: { type: 'minecraft:random_spread', spacing: 12, separation: 4, salt: 99 } }
  }
  assert.equal(at({}, 'demo:overworld_lite').nearest(0, 0, 'test:keep'), null)
  const keeps = at(plains, 'demo:overworld_lite')
  const k = keeps.nearest(0, 0, 'test:keep')!
  assert.equal(k.id, 'test:keep')
  assert.deepEqual([...keeps.stepsAt(k.x / 16, k.z / 16).keys()], [4])
  assert.deepEqual(keeps.monstersOf('test:keep')!.monsters.map((m) => m.type), ['minecraft:witch'])
  assert.equal(keeps.monstersOf('minecraft:fortress')!.monsters, FORTRESS_MONSTERS)
})

test('伸得最远的一块离起点 8 个区块：那个区块也要有它；再远的原版不管', () => {
  let far = 0
  for (let seed = 1; seed <= 12; seed++) {
    const wg = lite({}, seed)
    const st = new ChunkSource(wg, NETHER_LITE, wg.getSettings(NETHER_LITE)).structures
    for (let gx = -2; gx <= 2; gx++)
      for (let gz = -2; gz <= 2; gz++) {
        const s = st.nearest(gx * 432, gz * 432, 'minecraft:fortress')
        const f: StructureStart | null = s && st.startAt(s.x / 16, s.z / 16)
        if (!f) continue
        for (const dx of [-9, -8, 8, 9])
          for (let dz = -8; dz <= 8; dz++) {
            const cx: number = f.cx + dx
            const cz: number = f.cz + dz
            const box = { x0: cx * 16, y0: -1e3, z0: cz * 16, x1: cx * 16 + 15, y1: 1e3, z1: cz * 16 + 15 }
            const here = st.touching(cx, cz).some((q) => q === f)
            assert.equal(here, Math.abs(dx) <= 8 && intersects(f.box, box), `${seed} ${cx} ${cz}`)
            if (here) far++
          }
      }
  }
  assert.ok(far > 20, `${far}`)
})

test('战利品箱第一次有人碰才摇；存档带着没摇的；原版存档的战利品箱、刷怪笼读得进来', () => {
  const b = new BlockEntities(() => 0)
  let opened = 0
  b.unpack = (_x, _y, _z, be) => {
    opened++
    delete be.loot
    be.items[3] = { item: 'minecraft:saddle', count: 1 }
  }
  const loot = { table: 'minecraft:chests/nether_bridge', seed: '-5' }
  b.put(1, 60, 1, { kind: 'chest', items: new Array(27).fill(null), loot })
  assert.ok(b.has(1, 60, 1) && !b.has(1, 61, 1))
  assert.deepEqual((b.save('0,0')![0][1] as { loot?: unknown }).loot, loot)
  assert.equal(opened, 0)
  assert.equal(b.get(1, 60, 1)!.items[3]!.item, 'minecraft:saddle')
  b.get(1, 60, 1)
  assert.equal(opened, 1)
  b.put(2, 60, 1, { kind: 'chest', items: new Array(27).fill(null), loot })
  assert.equal(b.remove(2, 60, 1)!.items[3]!.item, 'minecraft:saddle') // 直接挖掉也有
  const chest = blockEntityFromNbt({ id: 'minecraft:chest', x: 1, y: 2, z: 3, LootTable: 'minecraft:chests/simple_dungeon', LootTableSeed: -77n })![3]
  assert.deepEqual(chest.kind === 'chest' && chest.loot, { table: 'minecraft:chests/simple_dungeon', seed: '-77' })
  const cage = blockEntityFromNbt({ id: 'minecraft:mob_spawner', x: 1, y: 2, z: 3, Delay: 333, SpawnData: { entity: { id: 'minecraft:spider' } } })![3]
  assert.deepEqual(cage, { kind: 'spawner', items: [], mob: 'minecraft:spider', delay: 333 })
})

test('地牢：刷怪笼刷僵尸、骷髅、蜘蛛（僵尸一半），两个箱子有战利品', () => {
  const mobs: Record<string, number> = {}
  let chests = 0
  for (let seed = 1n; seed < 400n; seed++) {
    // 一大块石头，中间一条过道
    const cells = new Map<string, string>()
    const get = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (z === 0 && x < 0 && (y === 30 || y === 31) ? 'minecraft:air' : 'minecraft:stone')
    const level = {
      minY: 0,
      height: 128,
      getBlock: (x: number, y: number, z: number) => get(x, y, z).split('[')[0],
      getState: get,
      setBlock: (x: number, y: number, z: number, s: string) => !!cells.set(`${x},${y},${z}`, s),
      notes: {
        spawner: (_x: number, _y: number, _z: number, m: string) => void (mobs[m] = (mobs[m] ?? 0) + 1),
        chest: (_x: number, _y: number, _z: number, t: string) => void (t === 'minecraft:chests/simple_dungeon' && chests++)
      }
    } as unknown as WorldGenLevel
    monsterRoom()(level, new FastLegacyRandom(seed) as never, 0, 30, 0)
  }
  const total = Object.values(mobs).reduce((a, b) => a + b, 0)
  assert.ok(total > 300 && chests > total)
  assert.deepEqual(Object.keys(mobs).sort(), ['minecraft:skeleton', 'minecraft:spider', 'minecraft:zombie'])
  assert.ok(mobs['minecraft:zombie'] > total * 0.4)
})

test('下界刷怪看亮度的规矩：方块光不拦，总亮度 7 以下就行；要塞里自己刷烈焰人', () => {
  const lit = (block: number, nether: boolean) => darkEnoughToSpawn({ ...calm, skyDarken: 11, light: () => ({ sky: 0, block }), ...(nether ? { ambient: 0.1, spawnLight: { block: 15, level: 7 } } : {}) }, 0, 0, 0, () => 0)
  assert.deepEqual([0, 1, 7, 8, 15].map((b) => lit(b, true)), [true, true, true, false, false])
  assert.deepEqual([0, 1, 7].map((b) => lit(b, false)), [true, false, false])
  const bricks = parseState('minecraft:nether_bricks')!
  const mobs: ReturnType<typeof createMob>[] = []
  const w: NaturalWorld = {
    hostile: { ...calm, skyDarken: 11, isDay: false, ambient: 0.1, spawnLight: { block: 15, level: 7 }, light: () => ({ sky: 0, block: 9 }) },
    difficulty: 'normal',
    minY: 0,
    state: (_x, y) => (y < 60 ? bricks : BlockType.air),
    surface: () => 60,
    monsters: () => FORTRESS_MONSTERS,
    chunks: () => Array.from({ length: 289 }, (_, i) => [(i % 17) - 8, Math.floor(i / 17) - 8] as [number, number]),
    players: [{ x: 0, y: 60, z: 0 }],
    spawn: { x: 9999, z: 0 },
    mobs,
    random: Math.random
  }
  for (let i = 0; i < 400; i++) spawnMonsters(w)
  // 亮度 9：骷髅、凋灵骷髅过不了（> 7），烈焰人可以；v30 起猪灵、岩浆怪也刷，它们不看亮度
  assert.ok(mobs.filter((m) => m.kind === 'blaze').length > 3)
  assert.ok(mobs.every((m) => /^(blaze|zombified_piglin|magma_cube)$/.test(m.kind)))
})

test('烈焰人挨了打，旁边的一起上；雪球打它 3 点；火烧不着；存档', () => {
  const [a, b] = [0, 5].map((x) => new Blaze('blaze', x, 0, 0))
  const w = { block: (_x: number, y: number) => (y < 0 ? BlockType.dirt : BlockType.air), shape: (_x: number, y: number) => collisionBoxes(y < 0 ? BlockType.dirt : BlockType.air), minY: -64, player: { x: 20, y: 0, z: 0, eyeY: 1.62, alive: true, targetable: true, held: null }, hostile: { ...calm, friends: () => [b] }, random: () => 0.9 } as unknown as MobWorld
  a.hurtBy('player_attack', 1, { byPlayer: true })
  a.tick(w)
  assert.ok(a.hasTarget && b.hasTarget)
  assert.equal(a.hurtBy('lava', 4), false)
  assert.equal(a.hurtBy('fireball', 5), false)
  const c = loadMob(JSON.parse(JSON.stringify(a.toJSON())))
  assert.ok(c instanceof Blaze && c.vitals.health === 19 && c.vitals.fireImmune)
  const t = new ThrownItem('snowball', 0, 0, 0, null)
  t.velocity = { x: 1, y: 0, z: 0 }
  mobTarget(b).hurtByThrown(t)
  assert.equal(b.vitals.health, 17)
})
