/**
 * v17：随机刻的行为（作物、树苗、草、树叶……），和原版服务端用同一个种子逐格对照。
 *
 * tests/fixtures/growth17.json 由 tools/vanilla/make-growth-fixture.py 生成：原版服务端里摆好同样的场景，
 * 用 RandomSource.create(种子) 直接调方块的 randomTick / 骨粉 / 计划刻，记下变了的格子，以及调完以后随机数的下一个 nextInt()
 * （所以消耗了几个随机数也一起对了）。
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { BLOCK_OF, BlockType, fullStateName, NAME_BY_STATE, parseState, propOf } from '../src/terrain/blocks'
import { distanceAt, Growth, RANDOM_TICKING, type GrowthWorld } from '../src/terrain/growth'
import { survives } from '../src/terrain/plants'
import { TREES } from '../src/terrain/saplings'
import { Dir, neighborUpdates, placement } from '../src/terrain/placement'
import { builtinLoot } from '../src/items/builtinLoot'
import { FluidTicker } from '../src/terrain/fluid/FluidTicker'
import { LegacyRandomSource } from '../src/terrain/worldgen/random/LegacyRandomSource'
import { repoPath } from './loadDatapack'

type Scene = { pos: [number, number, number]; op: 'random' | 'bone' | 'tick'; blocks: [number, number, number, string][] }
const F = JSON.parse(readFileSync(repoPath('tests/fixtures/growth17.json'), 'utf8')) as {
  scenes: Record<string, Scene>
  survive: [string, string, boolean][]
  results: [string, number, number, string][]
}
const S = (n: string) => {
  const s = parseState(n.includes(':') ? n : `minecraft:${n}`)
  assert.ok(s !== undefined, n)
  return s
}
const FLOOR: Record<number, number> = { [-61]: S('grass_block'), [-62]: S('dirt'), [-63]: S('dirt'), [-64]: S('bedrock') }

/** 超平坦世界（y = -61 草方块）+ 改过的格子 */
function world(blocks: [number, number, number, number][] = [], light: (x: number, y: number, z: number) => { sky: number; block: number } = () => ({ sky: 15, block: 0 })) {
  const cells = new Map<string, number>()
  const drops: string[] = []
  const w: GrowthWorld & { cells: typeof cells; drops: string[]; darken: number } = {
    minY: -64,
    height: 384,
    cells,
    drops,
    darken: 0,
    get: (x, y, z) => cells.get(`${x},${y},${z}`) ?? FLOOR[y] ?? BlockType.air,
    set: (x, y, z, s) => void cells.set(`${x},${y},${z}`, s),
    light,
    skyDarken: () => w.darken,
    drop: (x, y, z, s) => void drops.push(`${x},${y},${z}=${fullStateName(s)}`)
  }
  for (const [x, y, z, s] of blocks) w.set(x, y, z, s)
  return w
}

/** 和原版存的写法一样：去掉 minecraft:，属性按名字排序 */
const norm = (state: string) => state.replaceAll('minecraft:', '').replace(/\[(.*)\]/, (_, p: string) => `[${p.split(',').sort().join(',')}]`)
const cellsOf = (b: string) => b.split(';').filter(Boolean).map(norm).sort()

/** 场景里的光：封起来的是 0，有萤石的按距离减，别的都是露天 */
function lightOf(name: string, sc: Scene) {
  const glow = sc.blocks.find((b) => b[3] === 'glowstone')
  return (x: number, y: number, z: number) => {
    if (name === 'sapling_dark') return { sky: 0, block: 0 }
    const block = glow ? Math.max(0, 15 - Math.abs(x - sc.pos[0] - glow[0]) - Math.abs(y - sc.pos[1] - glow[1]) - Math.abs(z - sc.pos[2] - glow[2])) : 0
    return { sky: 15, block }
  }
}

const LEVEL_RANDOM = new Set(['cocoa', 'bone_wheat', 'bone_wheat_max', 'bone_beet', 'bone_stem'])

test('随机刻、骨粉、计划刻：92 个场景 1661 次，和原版服务端同一个种子的结果逐格相同，消耗的随机数也相同', () => {
  const bad = new Map<string, string[]>()
  let trees = 0
  let runs = 0
  for (const [name, seed, after, want] of F.results) {
    const sc = F.scenes[name]
    // 用原版那边的绝对坐标：树的有些步骤按 Java HashSet<BlockPos> 的顺序走，和坐标有关
    const [x0, y0, z0] = sc.pos
    const w = world(sc.blocks.map(([x, y, z, s]) => [x0 + x, y0 + y, z0 + z, S(s)]), lightOf(name, sc))
    const before = new Map(w.cells)
    const g = new Growth(w)
    const r = new LegacyRandomSource(BigInt(seed))
    const s = w.get(x0, y0, z0)!
    // 原版的可可果、作物和茎的骨粉用的是 level.random，不是传进来的种子：这几个只对“可能的结果”（下一个测试）
    if (LEVEL_RANDOM.has(name)) continue
    runs++
    if (sc.op === 'random') g.randomTick(x0, y0, z0, s, r)
    else if (sc.op === 'bone') g.performBoneMeal(x0, y0, z0, s, r)
    else g.scheduledTick(x0, y0, z0, s)
    const got: string[] = []
    for (const [k, v] of w.cells) {
      const [x, y, z] = k.split(',').map(Number)
      if (v !== (before.get(k) ?? FLOOR[y] ?? BlockType.air)) got.push(norm(`${x - x0},${y - y0},${z - z0}=${fullStateName(v)}`))
    }
    got.sort()
    const text = want.startsWith('#') ? `#${got.length}:${createHash('sha1').update(got.join(';')).digest('hex').slice(0, 16)}` : got.join(';')
    const expect = want.startsWith('#') ? want : cellsOf(want).join(';')
    if (want.startsWith('#')) trees++
    const next = r.nextInt()
    if (text !== expect || next !== after) bad.set(name, [...(bad.get(name) ?? []), `种子 ${seed}: 得到 ${text.slice(0, 120)} 期望 ${expect.slice(0, 120)}${next !== after ? '（随机数不同步）' : ''}`])
  }
  assert.deepEqual([...bad].map(([k, v]) => `${k} ×${v.length} ${v[0]}`), [])
  assert.deepEqual([runs, trees], [1661, 612])
})

test('可可果、作物和茎的骨粉（原版用的是世界自己的随机数，种子对不上）：可能的结果一样，次数接近', () => {
  for (const name of LEVEL_RANDOM) {
    const sc = F.scenes[name]
    const [x0, y0, z0] = sc.pos
    const vanilla = new Set(F.results.filter((r) => r[0] === name).map((r) => cellsOf(r[3]).join(';')))
    const ours = new Map<string, number>()
    for (let seed = 0; seed < 400; seed++) {
      const w = world(sc.blocks.map(([x, y, z, s]) => [x0 + x, y0 + y, z0 + z, S(s)]))
      const before = new Map(w.cells)
      const g = new Growth(w, new LegacyRandomSource(BigInt(seed) * 7919n))
      if (sc.op === 'bone') g.performBoneMeal(x0, y0, z0, w.get(x0, y0, z0)!)
      else g.randomTick(x0, y0, z0, w.get(x0, y0, z0)!)
      const k = [...w.cells].filter(([k, v]) => v !== (before.get(k) ?? 0)).map(([k, v]) => {
        const [x, y, z] = k.split(',').map(Number)
        return norm(`${x - x0},${y - y0},${z - z0}=${fullStateName(v)}`)
      }).sort().join(';')
      ours.set(k, (ours.get(k) ?? 0) + 1)
    }
    for (const v of vanilla) assert.ok(ours.has(v), `${name}：原版有 ${v || '不变'}，我们没有`)
    for (const [k, n] of ours) assert.ok(vanilla.has(k) || n < 40, `${name}：我们有 ${k || '不变'} ×${n}，原版没有`)
  }
})

test('能不能待在这儿：29 种地面 × 31 种植物，和原版 canSurvive 相同', () => {
  const bad: string[] = []
  for (const [ground, plant, want] of F.survive) {
    const w = world([[0, -61, 0, S(ground.split('+')[0])]])
    if (ground === 'sand+water') w.set(1, -61, 0, S('water'))
    if (ground === 'sand+stone') w.set(1, -60, 0, S('stone'))
    // 原版的下界疣、蘑菇……都在露天（亮度 15）测的
    if (survives(w, 0, -60, 0, S(plant)) !== want) bad.push(`${plant} 在 ${ground} 上：期望 ${want}`)
  }
  assert.deepEqual(bad, [])
})

test('树的参数和原版数据包一样', { skip: !existsSync(repoPath('datapacks/vanilla/worldgen/configured_feature/oak.json')) }, () => {
  const strip = (v: unknown): unknown => JSON.parse(JSON.stringify(v).replaceAll('"minecraft:', '"'), (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x))
  for (const [id, cfg] of Object.entries(TREES)) {
    const json = JSON.parse(readFileSync(repoPath(`datapacks/vanilla/worldgen/configured_feature/${id}.json`), 'utf8')) as { config: unknown }
    assert.deepEqual(strip(cfg), strip(json.config), id)
  }
})

test('夜里：作物照样长（只看天空光），树苗和草不长；没点亮的区块什么都不长', () => {
  const y = -60
  const wheat = [[0, -61, 0, S('farmland[moisture=7]')], [0, y, 0, S('wheat[age=0]')]] as [number, number, number, number][]
  const grown = (w: ReturnType<typeof world>, at: number, n = 400) => {
    const g = new Growth(w, new LegacyRandomSource(1n))
    const s0 = w.get(0, at, 0)!
    for (let i = 0; i < n; i++) g.randomTick(0, at, 0, w.get(0, at, 0)!)
    return w.get(0, at, 0) !== s0
  }
  const night = (b: typeof wheat) => Object.assign(world(b), { darken: 11 })
  assert.ok(grown(night(wheat), y))
  assert.ok(!grown(night([[0, y, 0, S('oak_sapling')]]), y))
  assert.ok(grown(world([[0, y, 0, S('oak_sapling')]]), y))
  const patch = night([[1, -61, 0, S('dirt')]])
  grown(patch, -61)
  assert.equal(patch.get(1, -61, 0), S('dirt'))
  const dark = world(wheat, (() => null) as never)
  assert.ok(!grown(dark, y))
})

test('会随机刻的状态：长满的作物、连着原木的树叶、玩家放的树叶不会', () => {
  const t = (n: string) => RANDOM_TICKING[S(n)]
  assert.deepEqual(['wheat[age=6]', 'wheat[age=7]', 'beetroots[age=3]', 'melon_stem[age=7]', 'nether_wart[age=3]'].map(t), [1, 0, 0, 1, 0])
  assert.deepEqual(['oak_leaves[distance=7,persistent=false]', 'oak_leaves[distance=6,persistent=false]', 'oak_leaves[distance=7,persistent=true]'].map(t), [1, 0, 0])
  assert.deepEqual(['stone', 'dirt', 'grass_block', 'farmland', 'attached_melon_stem'].map(t), [0, 0, 1, 1, 0])
})

/** 带邻居更新的小世界（和 Terrain.updateBlock 一样的顺序） */
function live(blocks: [number, number, number, string][]) {
  const w = world(blocks.map(([x, y, z, s]) => [x, y, z, S(s)]))
  const g = new Growth(w, new LegacyRandomSource(5n))
  const raw = w.set
  const fallen: string[] = []
  w.set = (x, y, z, s) => {
    raw(x, y, z, s)
    g.changed(x, y, z)
    neighborUpdates(w, (nx, ny, nz, ns, old) => {
      if (ns === BlockType.air) fallen.push(NAME_BY_STATE[old].slice(10))
      raw(nx, ny, nz, ns)
      g.changed(nx, ny, nz)
    }, x, y, z)
  }
  return { w, g, fallen, at: (x: number, y: number, z: number) => norm(fullStateName(w.get(x, y, z)!)) }
}

test('砍掉树干：树叶的 distance 一层层变大，到 7 以后随机刻把它们全掉光', () => {
  const l = live([[0, -60, 0, 'oak_sapling[stage=1]']])
  l.g.performBoneMeal(0, -60, 0, l.w.get(0, -60, 0)!, new LegacyRandomSource(3n))
  const cells = () => [...l.w.cells].map(([k, s]) => [k.split(',').map(Number), s] as const)
  const leaves = () => cells().filter(([, s]) => /_leaves$/.test(NAME_BY_STATE[s]))
  const logs = cells().filter(([, s]) => /_log$/.test(NAME_BY_STATE[s]))
  assert.ok(leaves().length > 30 && logs.length >= 4)
  // 刚长好时有些树叶的 distance 偏大（原版的小毛病，见 tree.ts 的 updateLeaves），跑几 tick 就都是“离原木几格”了，之后不再变
  for (let i = 0; i < 20; i++) l.g.tick()
  const before = JSON.stringify(leaves())
  const near = (x: number, y: number, z: number) => Math.min(...[[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]].map(([a, b, c]) => distanceAt(l.w.get(x + a, y + b, z + c)!) + 1))
  for (const [[x, y, z], s] of leaves()) assert.equal(Number(propOf(s, 'distance')), Math.min(7, near(x, y, z)))
  for (let i = 0; i < 20; i++) l.g.tick()
  assert.equal(JSON.stringify(leaves()), before)
  for (const [[x, y, z]] of logs) l.w.set(x, y, z, BlockType.air)
  for (let i = 0; i < 20; i++) l.g.tick()
  assert.ok(leaves().every(([, s]) => propOf(s, 'distance') === '7'))
  const n = leaves().length
  for (const [[x, y, z], s] of leaves()) l.g.randomTick(x, y, z, s)
  assert.equal(leaves().length, 0)
  assert.equal(l.w.drops.length, n)
})

test('旁边变了：耕地没了作物掉、瓜没了茎变回来、甘蔗从断的地方往上全掉、花草没了土掉、耕地压住变泥土', () => {
  const l = live([
    [0, -61, 0, 'farmland[moisture=7]'], [0, -60, 0, 'wheat[age=5]'],
    [5, -61, 0, 'farmland[moisture=7]'], [5, -60, 0, 'attached_melon_stem[facing=east]'], [6, -60, 0, 'melon'],
    [10, -61, 0, 'sand'], [11, -61, 0, 'water'], [10, -60, 0, 'sugar_cane'], [10, -59, 0, 'sugar_cane'], [10, -58, 0, 'sugar_cane'],
    [15, -60, 0, 'poppy'], [20, -61, 0, 'farmland'], [25, -60, 0, 'sunflower[half=lower]'], [25, -59, 0, 'sunflower[half=upper]']
  ])
  l.w.set(0, -61, 0, S('dirt'))
  assert.equal(l.at(0, -60, 0), 'air')
  l.w.set(6, -60, 0, BlockType.air)
  assert.equal(l.at(5, -60, 0), 'melon_stem[age=7]')
  l.w.set(10, -60, 0, BlockType.air)
  assert.deepEqual([l.at(10, -59, 0), l.at(10, -58, 0)], ['air', 'air'])
  l.w.set(15, -61, 0, BlockType.air)
  assert.equal(l.at(15, -60, 0), 'air')
  l.w.set(20, -60, 0, S('stone'))
  assert.match(l.at(20, -61, 0), /^farmland/)
  l.g.tick()
  assert.equal(l.at(20, -61, 0), 'dirt')
  l.w.set(25, -61, 0, BlockType.air)
  assert.deepEqual([l.at(25, -60, 0), l.at(25, -59, 0)], ['air', 'air'])
  assert.deepEqual(l.fallen, ['wheat', 'sugar_cane', 'sugar_cane', 'poppy', 'sunflower', 'sunflower'])
})

test('仙人掌旁边挨着方块：长出一节，下一 tick 掉下来（仙人掌农场）', () => {
  const l = live([[0, -61, 0, 'sand'], [0, -60, 0, 'cactus[age=15]'], [1, -59, 0, 'stone']])
  l.g.randomTick(0, -60, 0, l.w.get(0, -60, 0)!)
  assert.equal(BLOCK_OF[l.w.get(0, -59, 0)!], BLOCK_OF[S('cactus')])
  l.g.tick()
  assert.equal(l.at(0, -59, 0), 'air')
  assert.equal(l.w.drops.length, 1)
  // 旁边种庄稼、放地毯没关系，放石头、台阶不行
  const w = world([[0, -61, 0, S('sand')]])
  for (const [n, ok] of [['wheat', true], ['white_carpet', true], ['stone', false], ['oak_slab', false], ['lava', false], ['water', true]] as const) {
    w.set(1, -60, 0, S(n))
    assert.equal(survives(w, 0, -60, 0, S('cactus')), ok, n)
  }
})

test('放植物：种子只能放在耕地上，花不能放在石头上，树叶放下去是 persistent、distance 按旁边的原木', () => {
  const w = world([[0, -61, 0, S('farmland')], [3, -61, 0, S('stone')], [7, -60, 0, S('oak_log')]])
  const put = (block: string, x: number, face = Dir.up) => placement(w, { block: S(block), clicked: [x, -61, 0], face, hit: [x + 0.5, -60, 0.5], yaw: 0, pitch: 0, sneaking: false })
  assert.equal(put('wheat', 0)?.length, 1)
  assert.equal(put('wheat', 1), null)
  assert.equal(put('nether_wart', 0), null)
  assert.equal(put('poppy', 3), null)
  assert.equal(put('poppy', 1)?.length, 1)
  assert.equal(put('sunflower', 3), null)
  assert.equal(put('sunflower', 1)?.length, 2)
  assert.equal(norm(fullStateName(put('oak_leaves', 6)![0][3])), 'oak_leaves[distance=1,persistent=true,waterlogged=false]')
  assert.equal(norm(fullStateName(put('oak_leaves', 1)![0][3])), 'oak_leaves[distance=7,persistent=true,waterlogged=false]')
})

test('可可果：只能放在丛林原木的侧面，朝着原木', () => {
  const w = world([[0, -60, 0, S('jungle_log')], [5, -60, 0, S('oak_log')]])
  const put = (x: number, face: Dir) => placement(w, { block: S('cocoa'), clicked: [x, -60, 0], face, hit: [x + 0.5, -59.5, 0.5], yaw: 0, pitch: 0, sneaking: false })
  assert.equal(norm(fullStateName(put(0, Dir.west)![0][3])), 'cocoa[age=0,facing=east]')
  assert.equal(norm(fullStateName(put(0, Dir.south)![0][3])), 'cocoa[age=0,facing=north]')
  assert.equal(put(0, Dir.up), null)
  assert.equal(put(5, Dir.west), null)
})

test('没有原版战利品表时：庄稼、树叶、草掉的东西和原版一样多（平均数）', () => {
  const r = new LegacyRandomSource(9n)
  const mean = (state: string, item: string, tool?: string) => {
    let n = 0
    for (let i = 0; i < 20000; i++) for (const st of builtinLoot(S(state), tool, () => r.nextDouble())!) if (st.item === `minecraft:${item}`) n += st.count
    return n / 20000
  }
  const near = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) < tol, `${a} ≈ ${b}`)
  assert.equal(mean('wheat[age=6]', 'wheat'), 0)
  assert.equal(mean('wheat[age=6]', 'wheat_seeds'), 1)
  assert.equal(mean('wheat[age=7]', 'wheat'), 1)
  near(mean('wheat[age=7]', 'wheat_seeds'), 1 + 3 * 0.5714286, 0.03)
  near(mean('carrots[age=7]', 'carrot'), 2 + 3 * 0.5714286, 0.03)
  near(mean('melon', 'melon_slice'), 5, 0.05)
  near(mean('melon_stem[age=3]', 'melon_seeds'), 0.8, 0.03)
  near(mean('oak_leaves', 'oak_sapling'), 0.05, 0.006)
  near(mean('jungle_leaves', 'jungle_sapling'), 0.025, 0.005)
  assert.equal(mean('oak_leaves', 'oak_leaves', 'minecraft:shears'), 1)
  near(mean('short_grass', 'wheat_seeds'), 0.125, 0.01)
  assert.equal(builtinLoot(S('oak_planks'), undefined), null)
  // v18：矿石掉矿物（给经验以后，掉矿石自己就能刷经验了）
  near(mean('redstone_ore[lit=true]', 'redstone'), 4.5, 0.03)
  near(mean('deepslate_lapis_ore', 'lapis_lazuli'), 6.5, 0.06)
  near(mean('gravel', 'flint'), 0.1, 0.01)
  assert.equal(mean('stone', 'cobblestone'), 1)
  assert.deepEqual(builtinLoot(S('deepslate_diamond_ore'), 'minecraft:iron_pickaxe'), [{ item: 'minecraft:diamond', count: 1 }])
  assert.deepEqual(builtinLoot(S('glass'), undefined), [])
  assert.deepEqual(builtinLoot(S('snow[layers=3]'), 'minecraft:iron_shovel'), [{ item: 'minecraft:snowball', count: 3 }])
  assert.deepEqual(builtinLoot(S('snow[layers=3]'), undefined), [])
})

test('水冲不掉耕地、台阶、楼梯，冲得掉庄稼', () => {
  const cells = new Map<string, number>()
  const k = (x: number, y: number, z: number) => `${x},${y},${z}`
  const w = { get: (x: number, y: number, z: number) => cells.get(k(x, y, z)) ?? (y < 0 ? S('stone') : BlockType.air), set: (x: number, y: number, z: number, s: number) => (cells.set(k(x, y, z), s), true) }
  const f = new FluidTicker(w)
  const around: [number, number, string][] = [[1, 0, 'farmland'], [-1, 0, 'oak_slab'], [0, 1, 'oak_stairs'], [0, -1, 'wheat[age=3]']]
  for (const [x, z, n] of around) w.set(x, 0, z, S(n))
  w.set(0, 0, 0, BlockType.water)
  f.blockChanged(0, 0, 0)
  for (let i = 0; i < 40; i++) f.tick()
  assert.deepEqual(around.slice(0, 3).map(([x, z]) => w.get(x, 0, z)), around.slice(0, 3).map(([, , n]) => S(n)))
  assert.match(fullStateName(w.get(0, 0, -1)), /^minecraft:water/)
})
