/**
 * v32：拼零件的结构（jigsaw）、堡垒遗迹。
 *
 * 和原版逐个对照（tools/vanilla/make-bastion-fixture.py 让原版服务端跑出来的 tests/fixtures/bastion32.json）。
 * 堡垒遗迹的零件是原版的，不在仓库里：没有 datapacks/vanilla 的时候那几条跳过。
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { BLOCK_OF, BlockType, fullStateName, parseState, STATES } from '../src/terrain/blocks'
import { stateAt } from '../src/terrain/states'
import { turned, type Rot } from '../src/terrain/turnState'
import { setLargeFeatureSeed } from '../src/terrain/worldgen/carver/Carver'
import { FastLegacyRandom } from '../src/terrain/worldgen/random/FastLegacyRandom'
import { WorldgenRandom } from '../src/terrain/worldgen/random/WorldgenRandom'
import { Registry } from '../src/terrain/worldgen/registry/Registry'
import { Jigsaw, originOf, placeJigsaw, type JigsawDef, type JigsawLayout } from '../src/terrain/worldgen/structure/jigsaw'
import { Structures } from '../src/terrain/worldgen/structure/structures'
import { intersects } from '../src/terrain/worldgen/structure/piece'
import { LootTables } from '../src/items/loot'
import CHESTS from '../src/items/chestLoot.json'
import { builtinPack, repoPath, vanillaPack } from './loadDatapack'

type Case = { in: string[]; out: string[] }
const F = JSON.parse(readFileSync(process.env.F32 ?? repoPath('tests/fixtures/bastion32.json'), 'utf8')) as Record<'lay' | 'fill' | 'turn' | 'loot', Record<string, Case>>
const rows = (s: string) => s.split(';').filter(Boolean)
const st = (s: string) => parseState(`minecraft:${s}`)!

const reg = new Registry()
reg.addFiles(builtinPack().files, 'builtin')
// 随机造的一堆零件，专门用来对照接口的先后、处理器这些
const PACK32 = repoPath('tests/fixtures/pack32')
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(`${d}/${n}`).isDirectory() ? walk(`${d}/${n}`) : [`${d}/${n}`]))
reg.addFiles(Object.fromEntries(walk(PACK32).map((f) => [`data${f.slice(PACK32.length)}`, JSON.parse(readFileSync(f, 'utf8'))])), 'pack32')
const pack = vanillaPack()
if (pack) reg.addFiles(pack.files, 'vanilla')
const has = reg.templatePool.has('minecraft:bastion/starts')
const skip = has ? false : '没有原版的堡垒遗迹零件（datapacks/vanilla）'
const jig = new Jigsaw({ pool: (id) => reg.templatePool.get(id), template: (id) => reg.structure.get(id), processors: (id) => reg.processorList.get(id) }, 0, 256, 128)
const structures = new Structures(1n, ['minecraft:nether_wastes'], () => 'minecraft:nether_wastes', { defs: reg.structureDef, sets: reg.structureSet, pools: reg.templatePool, templates: reg.structure, processors: reg.processorList })
const orderOf = (id: string) => (structures as unknown as { order: Map<string, { step: number; index: number }> }).order.get(id)!

const lay = (id: string, seed: string, cx: number, cz: number): JigsawLayout => {
  const r = new FastLegacyRandom(0n)
  setLargeFeatureSeed(r, BigInt(seed), cx, cz)
  return jig.lay(reg.structureDef.get(id.includes(':') ? id : `minecraft:${id}`) as JigsawDef, cx, cz, r, () => true) as JigsawLayout
}
const boxOf = (b: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }) => [b.x0, b.y0, b.z0, b.x1, b.y1, b.z1].join()

test('方块状态转 90°、180°、270°：全部方块的全部状态', () => {
  const want = new Map(rows(F.turn.all.out[0]).map((s) => s.split(',') as [string, string]))
  const bad: string[] = []
  let n = 0
  for (const [name, print] of want) {
    const s0 = parseState(`minecraft:${name}`)
    if (s0 === undefined) continue
    const b = BLOCK_OF[s0]
    const d = STATES.defs[b]
    if (/^(void|cave)_air$/.test(name)) continue // 我们都当成空气
    // 流体的 level、一直含水的方块，两边写法不一样
    if (Object.keys(d.fixed).length) continue
    let h = 0x811c9dc5
    for (let i = 0; i < d.count; i++) {
      const s = stateAt(STATES, b, i)
      for (const r of [0, 1, 2, 3] as Rot[]) {
        const t = `${fullStateName(turned(r)?.[s] ?? s).replace('minecraft:', '')};`
        for (let k = 0; k < t.length; k++) h = Math.imul(h ^ t.charCodeAt(k), 16777619)
      }
    }
    n += d.count
    if ((h >>> 0).toString(16) !== print) bad.push(name)
  }
  assert.deepEqual(bad, [])
  assert.ok(n > 20000, String(n))
})

function layouts(id: string): { n: number; starts: Set<string> } {
  let n = 0
  const starts = new Set<string>()
  for (const [name, c] of Object.entries(F.lay)) {
    if (c.in[0] !== id) continue
    const l = lay(c.in[0], c.in[1], +c.in[2], +c.in[3])
    const got = l.pieces.map((p) => [p.element.template!.id.replace('minecraft:', ''), p.x, p.y, p.z, p.rot, boxOf(p.box)].join())
    const want = rows(c.out[0])
    for (let i = 0; i < Math.max(got.length, want.length); i++) assert.equal(got[i], want[i], `${name} 第 ${i} 块`)
    n += got.length
    starts.add(l.pieces[0].element.template!.id)
  }
  return { n, starts }
}
test('堡垒遗迹由哪些零件拼成：哪一块、在哪、转了多少', { skip }, () => {
  const { n, starts } = layouts('bastion_remnant')
  assert.equal(starts.size, 4)
  assert.ok(n > 3000, String(n))
})
test('我们自己画的哨站：原版装上同一个数据包，拼出来一样', () => {
  const { n } = layouts('demo:outpost')
  assert.ok(n > 3000, String(n))
})

const hash = (x: number, y: number, z: number, n: number): number => {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  return (h >>> 0) % n
}

/** 整座放在一片乱七八糟的地形里，和原版那边（BastionDump 的 fill）一样 */
function fill(l: JigsawLayout, seed: bigint, terrain: number, index: number, step: number, mode = '') {
  const wet = mode === 'wet'
  const b = l.box
  const [cx0, cx1, cz0, cz1] = [b.x0 >> 4, b.x1 >> 4, b.z0 >> 4, b.z1 >> 4]
  const [W, D, H] = [(cx1 - cx0 + 1) * 16, (cz1 - cz0 + 1) * 16, b.y1 - b.y0 + 3]
  const cells = new Uint16Array(W * D * H)
  const at = (x: number, y: number, z: number) => ((y - b.y0 + 1) * D + z - cz0 * 16) * W + x - cx0 * 16
  const within = (x: number, y: number, z: number) => x >= cx0 * 16 && x < cx0 * 16 + W && z >= cz0 * 16 && z < cz0 * 16 + D && y >= b.y0 - 1 && y <= b.y1 + 1
  // 岩浆碰到水会变，两样不能一起撒
  const junk = (mode === 'calm' ? ['stone', 'netherrack', 'oak_log[axis=y]', 'glowstone', 'glass', 'glass', 'soul_sand', 'stone'] : ['stone', 'netherrack', wet ? 'water' : 'lava', wet ? 'water' : 'glowstone', 'glass', wet ? 'glass' : 'nether_brick_fence', 'soul_sand', wet ? 'water' : 'lava']).map(st)
  for (let y = b.y0; y <= b.y1; y++)
    for (let z = cz0 * 16; z < cz0 * 16 + D; z++)
      for (let x = cx0 * 16; x < cx0 * 16 + W; x++) {
        const k = hash(x, terrain + y * 7, z, 24)
        if (k < 8) cells[at(x, y, z)] = junk[k]
      }
  const things: string[] = []
  const mobs: string[] = []
  const level = { minY: 0, get: (x: number, y: number, z: number) => (within(x, y, z) ? cells[at(x, y, z)] : 0), set: (x: number, y: number, z: number, s: number) => void (cells[at(x, y, z)] = s) }
  const num = (v: number) => (Number.isInteger(v) ? `${v}.0` : String(Math.round(v * 1e6) / 1e6))
  for (let cx = cx0; cx <= cx1; cx++)
    for (let cz = cz0; cz <= cz1; cz++) {
      const r = new WorldgenRandom(0n)
      r.setFeatureSeed(r.setDecorationSeed(seed, cx * 16, cz * 16), index, step)
      const limit = { x0: cx * 16, y0: 1, z0: cz * 16, x1: cx * 16 + 15, y1: 255, z1: cz * 16 + 15 }
      for (const p of l.pieces)
        if (intersects(p.box, limit))
          placeJigsaw(p, level, limit, r, originOf(l), {
            chest: () => assert.fail(),
            spawner: () => assert.fail(),
            block: (x, y, z, be) => void things.push(be.kind === 'spawner' ? `${x},${y},${z},spawner,${be.mob}` : `${x},${y},${z},${be.kind === 'chest' ? be.loot?.table.replace('minecraft:', '') : be.kind},${be.kind === 'chest' ? be.loot?.seed : ''}`),
            mob: (m) => {
              const held = ((m.nbt.HandItems as { id?: string }[] | undefined)?.[0]?.id ?? '-').replace('minecraft:', '')
              const type = m.type.replace('minecraft:', '')
              // 蛮兵的斧子是放下的时候才给的
              mobs.push([type, num(m.x), num(m.y), num(m.z), num(m.yaw), false, type === 'piglin_brute' ? 'golden_axe' : held, !!m.nbt.PersistenceRequired, type !== 'piglin_brute' && !!(m.nbt.CannotHunt ?? m.nbt.CannotBeHunted)].join())
            }
          })
    }
  // 对照用的是活的世界，岩浆碰到水当场变黑曜石；生成地形的时候不会，所以有水的场景里岩浆都当黑曜石比
  const nameOf = (s: number): string => fullStateName(s).replace('minecraft:', '').replace(wet ? /^lava.*/ : /^$/, 'obsidian')
  const prints: string[] = []
  for (let cx = cx0; cx <= cx1; cx++)
    for (let cz = cz0; cz <= cz1; cz++) {
      let h = 0x811c9dc5
      let count = 0
      for (let y = b.y0 - 1; y <= b.y1 + 1; y++)
        for (let z = cz * 16; z < cz * 16 + 16; z++)
          for (let x = cx * 16; x < cx * 16 + 16; x++) {
            const s = cells[at(x, y, z)]
            if (s === BlockType.air) continue
            const t = `${x},${y},${z},${nameOf(s)};`
            for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619)
            count++
          }
      prints.push(`${cx},${cz},${count},${(h >>> 0).toString(16)}`)
    }
  return { prints, things: things.sort(), mobs: mobs.sort(), at: (x: number, y: number, z: number) => nameOf(cells[at(x, y, z)]) }
}

function places(id: string): { chests: number; mobs: number } {
  let [chests, mobs] = [0, 0]
  for (const [name, c] of Object.entries(F.fill)) {
    const [kind, seed, cx, cz, terrain, , mode] = c.in
    if (kind !== id) continue
    const [index, prints, things, live] = c.out
    const o = orderOf(id.includes(':') ? id : `minecraft:${id}`)
    assert.deepEqual(o, { step: 4, index: +index }, `${name} 在这一步里排第几`)
    const got = fill(lay(id, seed, +cx, +cz), BigInt(seed), +terrain, o.index, o.step, mode)
    if (process.env.FULL) {
      const bad: string[] = []
      for (const l of readFileSync(`${process.env.FULL}${name}.txt`, 'utf8').split('\n').filter(Boolean)) {
        const m = /^(-?\d+),(-?\d+),(-?\d+),(.*)$/.exec(l)!
        const mine = got.at(+m[1], +m[2], +m[3])
        if (mine !== m[4]) bad.push(`${l} 我们是 ${mine}`)
      }
      console.log(name, bad.length, bad.slice(0, 12))
    }
    assert.deepEqual(got.things, rows(things).sort(), `${name} 箱子`)
    // 疣猪兽是大是小用的是世界的随机数，不比；小的本来就不会被猎，原版那边最后一项总是 true，也不比
    const young = new Set(rows(live).filter((m) => /^hoglin,.*,true,-,/.test(m)).map((m) => m.split(',').slice(0, 4).join()))
    const plain = (m: string): string => (young.has(m.split(',').slice(0, 4).join()) ? m.replace(/,\w+,-,(\w+),\w+$/, ',小,$1') : m)
    assert.deepEqual(got.mobs.map(plain).sort(), rows(live).map(plain).sort(), `${name} 生物`)
    assert.deepEqual(got.prints, rows(prints), `${name} 方块`)
    chests += got.things.length
    mobs += got.mobs.length
  }
  return { chests, mobs }
}
test('堡垒遗迹的每一格、箱子和它们的种子、刷怪笼、站着的每一只猪灵', { skip }, () => {
  const { chests, mobs } = places('bastion_remnant')
  assert.ok(chests > 15 && mobs > 100, `${chests} ${mobs}`)
})
test('乱七八糟的零件：接口按先后接、从指定的接口开始、模板自己带的水不往外传、七种处理器', () => {
  assert.ok(layouts('t32:mess').n > 300)
  assert.ok(layouts('t32:named').n > 80)
  places('t32:mess')
  places('t32:named')
})
test('哨站的每一格、箱子、生物；放在水里的，能含水的方块含上水', () => {
  const { chests, mobs } = places('demo:outpost')
  assert.ok(chests > 20 && mobs > 50, `${chests} ${mobs}`)
})

test('四种战利品箱：同一个种子，每一格里是什么、几个、磨损多少、什么附魔', () => {
  const tables = new LootTables(new Map(Object.entries(CHESTS as Record<string, Record<string, unknown>>)))
  let [n, worn, magic] = [0, 0, 0]
  for (const [name, c] of Object.entries(F.loot)) {
    const got = tables.chest(`minecraft:chests/${c.in[0]}`, new FastLegacyRandom(BigInt(c.in[1])))!
    const text = got.flatMap((s, i) => {
      if (!s) return []
      const extra = [...(s.damage ? [`damage=${s.damage}`] : []), ...Object.entries(s.ench ?? {}).map(([k, v]) => `${k.replace('minecraft:', '')}=${v}`)].sort()
      if (s.damage) worn++
      if (s.ench) magic++
      return [[i, s.item.replace('minecraft:', ''), s.count, ...(extra.length ? [extra.join('&')] : [])].join()]
    })
    assert.deepEqual(text, rows(c.out[0]), name)
    n += text.length
  }
  assert.ok(n > 500 && worn > 10 && magic > 20, `${n} ${worn} ${magic}`)
})
