/**
 * v11.1：怪物。
 *
 * 和原版逐个对照的（原版服务端跑出来的，tools/vanilla/make-explosion-fixture.py）：
 *   爆炸对生物的伤害：12 只生物，空地、隔着石墙、台阶、栅栏、玻璃（伤害一模一样，float）
 *   箭的飞行：5 支箭，每 tick 的位置（空中、进水、射中生物、撞墙、往下射），40 tick 完全一样；射中的伤害
 * 和原版字节码 / 原版已知的数对过的：
 *   天黑程度：床能睡的时间 12542..23459
 *   够不够暗（isDarkEnoughToSpawn）、难度对伤害的影响、护甲
 * 行为（AI 有随机数，和原版逐 tick 对不上，这里看结果）：
 *   晚上空地刷怪、离玩家 24 格以内不刷、有方块光的地方不刷、和平模式不刷、到上限不刷；离远了消失
 *   僵尸追上来打人、白天晒着火；骷髅射箭打中玩家；苦力怕靠近膨胀 30 tick 爆炸、人走远了缩回去；
 *   蜘蛛白天不主动打人、晚上打；撞墙往上爬
 */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { collisionBoxes } from '../src/control/shapes'
import { EntityManager } from '../src/entity'
import { Arrow } from '../src/entity/arrow'
import { lineOfSight } from '../src/entity/clip'
import { explodedBlocks, explosionHit } from '../src/entity/explosion'
import type { MobWorld } from '../src/entity/mob'
import { brightnessCurve, darkEnoughToSpawn, Monster, type HostileWorld } from '../src/entity/monster'
import { shouldDespawn, spawnMonsters, type NaturalWorld } from '../src/entity/natural'
import { ENTITY_TYPES, type MonsterKind } from '../src/entity/types'
import { LootTables } from '../src/items/loot'
import { scaleForDifficulty, Vitals, type Difficulty } from '../src/player/vitals'
import { serverSkyDarken } from '../src/sky/formulas'
import { parseState } from '../src/terrain/blocks'
import { DEFAULT_MONSTERS } from '../src/terrain/worldgen/biome/Biome'
import { cos } from '../src/terrain/worldgen/math/Mth'
import { repoPath } from './loadDatapack'

const S = (s: string) => parseState(s.includes(':') ? s : `minecraft:${s}`)!
const AIR = S('air')
const GRASS = S('grass_block[snowy=false]')
const STONE = S('stone')

// ---------------------------------------------------------------- 数据

test('原版数据：四种怪物的大小、血量、速度、攻击力、护甲、跟踪距离', () => {
  const t = ENTITY_TYPES
  const a = (k: MonsterKind) => t[k].attributes!
  assert.deepEqual([t.zombie.width, t.zombie.height, t.zombie.eyeHeight, a('zombie').max_health, a('zombie').attack_damage, a('zombie').armor, a('zombie').follow_range], [0.6, 1.95, 1.74, 20, 3, 2, 35])
  assert.equal(a('zombie').movement_speed, 0.23000000417232513)
  assert.deepEqual([t.skeleton.height, a('skeleton').movement_speed, a('skeleton').follow_range], [1.99, 0.25, 16])
  assert.deepEqual([t.creeper.height, t.creeper.eyeHeight, a('creeper').movement_speed], [1.7, 1.445, 0.25])
  assert.deepEqual([t.spider.width, t.spider.height, t.spider.eyeHeight, a('spider').max_health, a('spider').attack_damage], [1.4, 0.9, 0.65, 16, 2])
  assert.equal(t.zombie.rule.kind, 'monster')
})

// ---------------------------------------------------------------- 和原版服务端对照

interface Fixture {
  blocks: [number, number, number, string][]
  explosions: { center: [number, number, number]; radius: number; targets: { type: string; pos: [number, number, number]; width: number; height: number; eye: number; damage: number }[] }[]
  arrows: { start: [number, number, number]; motion: [number, number, number]; path: ([number, number, number] | null)[]; hit: { pos: [number, number, number]; width: number; height: number; damage: number } | null }[]
}
const FIX = JSON.parse(readFileSync(repoPath('tests/fixtures/explosion11.1.json'), 'utf8')) as Fixture

/** 超平坦世界（基岩、两层泥土、草方块，地面 y = -60）加上 fixture 里放的方块 */
function flatWorld() {
  const placed = new Map(FIX.blocks.map(([x, y, z, n]) => [`${x},${y},${z}`, S(n)]))
  const DIRT = S('dirt')
  const BEDROCK = S('bedrock')
  const block = (x: number, y: number, z: number) => placed.get(`${x},${y},${z}`) ?? (y === -61 ? GRASS : y === -62 || y === -63 ? DIRT : y === -64 ? BEDROCK : AIR)
  return { block, shape: (x: number, y: number, z: number) => collisionBoxes(block(x, y, z)) }
}

test('爆炸对生物的伤害和原版一样：12 只生物，空地、隔着石墙、台阶、栅栏、玻璃（getSeenPercent 的连线、距离、float）', () => {
  const w = flatWorld()
  let n = 0
  for (const e of FIX.explosions)
    for (const t of e.targets) {
      const c = { x: e.center[0], y: e.center[1], z: e.center[2] }
      const p = { x: t.pos[0], y: t.pos[1], z: t.pos[2] }
      const h = explosionHit(w.shape, c, e.radius, p, p.y + t.eye, t.width, t.height)
      // 原版 setHealth(200 - 伤害)，都是 float
      assert.equal(Math.fround(200 - (h?.damage ?? 0)), Math.fround(200 - t.damage), `${t.type} ${t.pos}`)
      n++
    }
  assert.equal(n, 12)
})

test('箭的飞行和原版一样：每 tick 的位置（空中、进水、射中生物、斜着撞墙、往下射），射中的伤害', () => {
  const w = flatWorld()
  for (const a of FIX.arrows) {
    const ar = new Arrow(a.start[0], a.start[1], a.start[2], null)
    ar.velocity = { x: a.motion[0], y: a.motion[1], z: a.motion[2] }
    let hit: number | null = null
    const target = a.hit && { pos: { x: a.hit.pos[0], y: a.hit.pos[1], z: a.hit.pos[2] }, width: a.hit.width, height: a.hit.height, hurtByArrow: (d: number) => ((hit = d), true) }
    const world = { ...w, targets: () => (target ? [target] : []) }
    a.path.forEach((want, i) => {
      if (!ar.removed) ar.tick(world)
      if (!want) return assert.ok(ar.removed, `${a.start} 第 ${i + 1} tick 应该没了`)
      assert.deepEqual([ar.pos.x, ar.pos.y, ar.pos.z], want, `${a.start} 第 ${i + 1} tick`)
    })
    if (a.hit) assert.equal(hit, a.hit.damage)
  }
})

test('连线贴着地面水平走（y 正好是整数）：不算被挡，也不会卡住（以前 Infinity × 0 = NaN 让循环停不下来）', () => {
  const shape = (_x: number, y: number) => collisionBoxes(y < 64 ? STONE : AIR)
  assert.equal(lineOfSight(shape, { x: 0.3, y: 64, z: 0.5 }, { x: 3.5, y: 64, z: 0.5 }), true)
  assert.equal(lineOfSight(shape, { x: 0.3, y: 64, z: 0.5 }, { x: 0.3, y: 64, z: 4 }), true)
  assert.equal(lineOfSight(shape, { x: 0.3, y: 66, z: 0.5 }, { x: 0.3, y: 60, z: 0.5 }), false)
})

// ---------------------------------------------------------------- 规则

test('天黑程度（原版 Level.skyDarken）：白天 0、半夜 11；“晚上”是 12542..23459（和原版能睡觉的时间一样）', () => {
  const d = (t: number) => serverSkyDarken(t, cos)
  assert.deepEqual([d(6000), d(18000), d(12541), d(12542), d(23459), d(23460)], [0, 11, 3, 4, 4, 3])
})

test('够不够暗（原版 Monster.isDarkEnoughToSpawn）：有方块光不行；露天晚上 = 天空光 > nextInt(32) 不行、4 ≤ nextInt(8) 才行', () => {
  const h = (sky: number, block: number, darken: number) => ({ light: () => ({ sky, block }), skyDarken: darken }) as unknown as HostileWorld
  const seq = (...v: number[]) => () => v.shift()!
  assert.equal(darkEnoughToSpawn(h(0, 1, 0), 0, 0, 0, seq(0, 7)), false) // 火把旁边
  assert.equal(darkEnoughToSpawn(h(15, 0, 11), 0, 0, 0, seq(14, 7)), false) // 15 > 14
  assert.equal(darkEnoughToSpawn(h(15, 0, 11), 0, 0, 0, seq(15, 4)), true) // 15 - 11 = 4 ≤ 4
  assert.equal(darkEnoughToSpawn(h(15, 0, 11), 0, 0, 0, seq(31, 3)), false) // 4 > 3
  assert.equal(darkEnoughToSpawn(h(15, 0, 0), 0, 0, 0, seq(31, 7)), false) // 白天：15 > 7
  assert.equal(darkEnoughToSpawn(h(0, 0, 0), 0, 0, 0, seq(0, 0)), true) // 洞里
  // 亮度值：白天露天 1，晚上露天（亮度 4）0.08，晒太阳要 > 0.5（亮度 13 起）
  assert.equal(brightnessCurve(15), 1)
  assert.ok(Math.abs(brightnessCurve(4) - 0.0833) < 1e-3)
  assert.ok(brightnessCurve(12) <= 0.5 + 1e-6 && brightnessCurve(13) > 0.5)
})

test('难度（原版 Player.hurtServer）：怪物打玩家简单 min(x/2+1, x)、困难 ×1.5、和平 0；护甲 2 的僵尸挨 7 点只少 1.6%', () => {
  assert.deepEqual((['peaceful', 'easy', 'normal', 'hard'] as Difficulty[]).map((d) => scaleForDifficulty(3, d)), [0, 2.5, 3, 4.5])
  assert.equal(scaleForDifficulty(1, 'easy'), 1)
  // 苦力怕贴脸 43：简单 22.5、困难 64.5（wiki 上的数）
  assert.deepEqual([scaleForDifficulty(43, 'easy'), scaleForDifficulty(43, 'hard')], [22.5, 64.5])
  const v = new Vitals()
  v.isPlayer = false
  v.armor = 2
  v.hurt('player_attack', 7)
  assert.equal(v.health, Math.fround(20 - Math.fround(7 * Math.fround(1 - Math.fround(0.4 / 25)))))
  const p = new Vitals()
  p.difficulty = 'easy'
  p.hurt('mob_attack', 3, '僵尸')
  assert.deepEqual([p.health, p.lastAttacker], [17.5, '僵尸'])
  p.invulnerableTime = 0
  p.hurt('fall', 3) // 摔落不看难度
  assert.equal(p.health, 14.5)
})

// ---------------------------------------------------------------- 行为

/** 平地（y < 0 是草方块）+ 放的方块；sky：y ≥ 0 的天空光（洞顶下面是 0），darken：天黑程度 */
function world(opts: { extra?: Record<string, number>; darken?: number; difficulty?: Difficulty; player?: { x: number; y: number; z: number } | null; seed?: number; blockLight?: (x: number, y: number, z: number) => number } = {}) {
  const extra = opts.extra ?? {}
  const block = (x: number, y: number, z: number) => extra[`${x},${y},${z}`] ?? (y < 0 ? GRASS : AIR)
  const shape = (x: number, y: number, z: number) => collisionBoxes(block(x, y, z))
  // 有确定种子的随机数，测试每次一样
  let s = opts.seed ?? 1
  const random = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 2 ** 32)
  const log = { attacks: [] as number[], explosions: [] as number[][], arrows: [] as Arrow[], ignited: 0 }
  const darken = opts.darken ?? 11
  const sky = (x: number, y: number, z: number) => {
    for (let yy = y; yy < y + 20; yy++) if (block(x, yy, z) !== AIR) return 0
    return 15
  }
  const hostile: HostileWorld = {
    difficulty: opts.difficulty ?? 'normal',
    skyDarken: darken,
    isDay: darken < 4,
    light: (x, y, z) => ({ sky: sky(x, y, z), block: opts.blockLight?.(x, y, z) ?? 0 }),
    lineOfSight: (a, b) => lineOfSight(shape, a, b),
    attackPlayer: (_m, d) => (log.attacks.push(d), true),
    ignitePlayer: () => void log.ignited++,
    shoot: (a) => void log.arrows.push(a),
    explode: (_m, x, y, z, r) => void log.explosions.push([x, y, z, r])
  }
  const p = opts.player === undefined ? { x: 0.5, y: 0, z: 0.5 } : opts.player
  const mw: MobWorld = {
    block,
    shape,
    minY: -64,
    player: p && { ...p, eyeY: p.y + 1.62, held: null, alive: true, targetable: true, width: 0.6, height: 1.8 },
    setBlock: (x, y, z, st) => void (extra[`${x},${y},${z}`] = st),
    grass: { tall: S('short_grass'), dirt: S('dirt') },
    drop: () => {},
    random,
    adultNear: () => null,
    hostile
  }
  return { mw, hostile, log, block, random }
}

test('刷怪：晚上空地上会刷僵尸、骷髅、苦力怕、蜘蛛，都在 24..128 格之间；白天、有方块光、和平模式、到上限都不刷', () => {
  const run = (o: NonNullable<Parameters<typeof world>[0]>, ticks = 200, mobs: Monster[] = []) => {
    const w = world({ ...o, player: { x: 0.5, y: 0, z: 0.5 } })
    const chunks: [number, number][] = []
    for (let cx = -6; cx <= 6; cx++) for (let cz = -6; cz <= 6; cz++) chunks.push([cx, cz])
    const nw: NaturalWorld = {
      hostile: w.hostile,
      difficulty: o.difficulty ?? 'normal',
      minY: -64,
      state: w.block,
      surface: () => -1,
      monsters: () => DEFAULT_MONSTERS,
      chunks: () => chunks,
      players: [{ x: 0.5, y: 0, z: 0.5 }],
      spawn: { x: 1000, z: 1000 },
      mobs: [...mobs],
      random: w.random
    }
    for (let t = 0; t < ticks; t++) spawnMonsters(nw)
    return nw.mobs.slice(mobs.length) as Monster[]
  }
  const night = run({ darken: 11 })
  assert.ok(night.length >= 20, `晚上刷了 ${night.length} 只`)
  const kinds = new Set(night.map((m) => m.kind))
  for (const k of ['zombie', 'skeleton', 'creeper', 'spider'] as const) assert.ok(kinds.has(k), k)
  // v27：偶尔有末影人、女巫；史莱姆要沼泽或者史莱姆区块（这里没给种子），不该有
  assert.ok(!kinds.has('slime'))
  for (const m of night) {
    const d = Math.hypot(m.pos.x - 0.5, m.pos.y, m.pos.z - 0.5)
    assert.ok(d > 24 && d <= 128, `${m.kind} 离玩家 ${d}`)
    assert.equal(m.pos.y, 0)
  }
  // 上限：13×13 个区块 → 70 × 169 / 289 = 40 只
  assert.ok(night.length <= 40 + 16, `没超上限太多：${night.length}`)
  assert.equal(run({ darken: 0 }).length, 0, '白天露天不刷')
  assert.equal(run({ darken: 11, blockLight: () => 1 }).length, 0, '有方块光不刷')
  assert.equal(run({ darken: 11, difficulty: 'peaceful' }).length, 0, '和平模式不刷')
  const full = Array.from({ length: 40 }, () => new Monster('zombie', 500, 0, 500))
  assert.equal(run({ darken: 11 }, 50, full).length, 0, '到上限了')
})

test('消失：离玩家 128 格以外马上消失；32 格以外闲太久偶尔消失；和平模式全部消失', () => {
  const p = { x: 0, y: 0, z: 0 }
  const z = new Monster('zombie', 129, 0, 0)
  assert.equal(shouldDespawn(z, p, 'normal', () => 0.5), true)
  const near = new Monster('zombie', 20, 0, 0)
  near.noActionTime = 1000
  assert.equal(shouldDespawn(near, p, 'normal', () => 0), false)
  assert.equal(near.noActionTime, 0, '32 格以内清零')
  const mid = new Monster('zombie', 50, 0, 0)
  mid.noActionTime = 601
  assert.equal(shouldDespawn(mid, p, 'normal', () => 0), true)
  assert.equal(shouldDespawn(mid, p, 'normal', () => 0.5), false)
  assert.equal(shouldDespawn(new Monster('creeper', 1, 0, 0), p, 'peaceful', () => 0.5), true)
})

test('僵尸：晚上看见玩家就追过来，够得着就打（3 点，冷却 20 tick），手往前伸', () => {
  const w = world({ player: { x: 8.5, y: 0, z: 0.5 } })
  const z = new Monster('zombie', 0.5, 0, 0.5)
  let first = -1
  for (let t = 0; t < 200 && w.log.attacks.length < 3; t++) {
    z.tick(w.mw)
    if (first < 0 && w.log.attacks.length) first = t
  }
  assert.ok(z.hasTarget)
  assert.ok(first > 0, `第 ${first} tick 打到`)
  assert.deepEqual(w.log.attacks, [3, 3, 3])
  assert.ok(Math.abs(z.pos.x - 8.5) < 2, '走到了玩家身边')
  assert.ok(z.aggressive || z.attackAnim >= 0)
})

test('僵尸：白天在太阳底下会着火，头顶有方块就不会', () => {
  const sun = world({ darken: 0, player: null })
  const z = new Monster('zombie', 0.5, 0, 0.5)
  for (let t = 0; t < 100 && !z.vitals.onFire; t++) z.tick(sun.mw)
  assert.ok(z.vitals.onFire)
  const roof: Record<string, number> = {}
  for (let x = -20; x <= 20; x++) for (let zz = -20; zz <= 20; zz++) roof[`${x},3,${zz}`] = STONE
  const shade = world({ darken: 0, player: null, extra: roof })
  const z2 = new Monster('zombie', 0.5, 0, 0.5)
  for (let t = 0; t < 300; t++) z2.tick(shade.mw)
  assert.ok(!z2.vitals.onFire)
})

test('骷髅：15 格内看见玩家，站住拉弓 20 tick 射一箭，箭打中玩家', () => {
  const w = world({ player: { x: 10.5, y: 0, z: 0.5 } })
  const s = new Monster('skeleton', 0.5, 0, 0.5, -90)
  for (let t = 0; t < 120 && !w.log.arrows.length; t++) s.tick(w.mw)
  assert.equal(w.log.arrows.length, 1)
  const a = w.log.arrows[0]
  assert.ok(a.baseDamage > 1.64 && a.baseDamage < 2.8, `基础伤害 ${a.baseDamage}（2 × 1 + 0.22 ± 0.57）`)
  let hit = 0
  const player = { pos: { x: 10.5, y: 0, z: 0.5 }, width: 0.6, height: 1.8, hurtByArrow: (d: number) => ((hit = d), true) }
  const aw = { block: w.mw.block, shape: w.mw.shape, targets: () => [player] }
  for (let t = 0; t < 40 && !a.removed; t++) a.tick(aw)
  assert.ok(hit >= 3 && hit <= 9, `射中 ${hit} 点`)
})

test('苦力怕：离玩家 3 格以内开始膨胀，30 tick 后爆炸；玩家跑远了就缩回去', () => {
  const w = world({ player: { x: 2.5, y: 0, z: 0.5 } })
  const c = new Monster('creeper', 0.5, 0, 0.5)
  let t = 0
  for (; t < 200 && !c.exploded; t++) c.tick(w.mw)
  assert.ok(c.exploded && c.removed)
  assert.equal(w.log.explosions.length, 1)
  assert.equal(w.log.explosions[0][3], 3)
  // 跑开：膨胀到一半，玩家到 10 格外 → 缩回 0
  const w2 = world({ player: { x: 2.5, y: 0, z: 0.5 } })
  const c2 = new Monster('creeper', 0.5, 0, 0.5)
  for (let i = 0; i < 200 && c2.swell < 15; i++) c2.tick(w2.mw)
  assert.ok(c2.swell >= 15)
  w2.mw.player = { ...w2.mw.player!, x: 12.5 }
  for (let i = 0; i < 40; i++) c2.tick(w2.mw)
  assert.ok(!c2.exploded)
  assert.ok(c2.swell < 15, `缩回去了：${c2.swell}`)
})

test('爆炸炸掉方块：泥土地面炸出一个坑；石头地面只炸掉脚下几块；黑曜石炸不动，水里炸不掉', () => {
  const at = (s: number) => ({ block: () => s, minY: -64, maxY: 320 })
  const floor = (st: number) => ({ block: (_x: number, y: number) => (y < 0 ? st : AIR), minY: -64, maxY: 320 })
  let s = 7
  const r = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 2 ** 32)
  const dirt = explodedBlocks(floor(S('dirt')), 0.5, 0, 0.5, 3, r).filter(([, y]) => y < 0)
  assert.ok(dirt.length > 15 && dirt.length < 80, `炸掉 ${dirt.length} 块泥土`)
  assert.ok(dirt.every(([x, y, z]) => Math.hypot(x, y + 0.5, z) < 4))
  // 石头抗性 6：每 0.3 格减 (6 + 0.3) × 0.3 = 1.89，最强 3.9 的射线也只能炸穿脚下第一块
  const stone = explodedBlocks(floor(STONE), 0.5, 0, 0.5, 3, r).filter(([, y]) => y < 0)
  assert.ok(stone.length >= 1 && stone.length <= 5, `炸掉 ${stone.length} 块石头`)
  assert.equal(explodedBlocks(at(S('obsidian')), 0.5, 0, 0.5, 3, r).length, 0)
  assert.equal(explodedBlocks(at(S('water')), 0.5, 0, 0.5, 3, r).length, 0)
})

test('蜘蛛：白天（亮）不主动打人，晚上打；贴着墙会往上爬', () => {
  const day = world({ darken: 0, player: { x: 4.5, y: 0, z: 0.5 } })
  const s = new Monster('spider', 0.5, 0, 0.5)
  for (let t = 0; t < 200; t++) s.tick(day.mw)
  assert.ok(!s.hasTarget)
  assert.equal(day.log.attacks.length, 0)
  const night = world({ player: { x: 4.5, y: 0, z: 0.5 } })
  const s2 = new Monster('spider', 0.5, 0, 0.5)
  for (let t = 0; t < 200 && !night.log.attacks.length; t++) s2.tick(night.mw)
  assert.deepEqual(night.log.attacks.slice(0, 1), [2])
  // 爬墙：玩家站在 3 格高的台子上（蜘蛛看得见他），蜘蛛走到墙边就往上爬
  const wall: Record<string, number> = {}
  for (let x = 3; x < 9; x++) for (let y = 0; y < 3; y++) for (let z = -5; z <= 5; z++) wall[`${x},${y},${z}`] = STONE
  const cl = world({ extra: wall, player: { x: 5.5, y: 3, z: 0.5 } })
  const s3 = new Monster('spider', -3.5, 0, 0.5)
  let maxY = 0
  for (let t = 0; t < 300; t++) {
    s3.tick(cl.mw)
    maxY = Math.max(maxY, s3.pos.y)
  }
  assert.ok(maxY >= 3, `爬到了 ${maxY}`)
})

test('存档：怪物存了再读回来还是怪物（小僵尸还是小的），被玩家打会还手', () => {
  const em = new EntityManager({ ready: () => true, world: () => world().mw, addDrop: () => {} })
  const z = em.summon('zombie', 0.5, 0, 0.5) as Monster
  z.age = -1
  z.syncBody()
  const saved = em.save('0,0')
  assert.equal(saved, undefined, '没放过动物的区块不存')
  em.onSpawns(0, 0, [])
  const list = em.save('0,0')!
  const em2 = new EntityManager({ ready: () => true, world: () => world().mw, addDrop: () => {} })
  em2.load(new Map([['0,0', list]]))
  em2.tick()
  const back = em2.mobs[0]
  assert.ok(back instanceof Monster)
  assert.equal(back.isBaby, true)
  assert.equal(back.body.body.height, 1.95 / 2)
  assert.ok(back.movementSpeed > 0.34, '小僵尸更快')
  back.hurtByPlayerAttack(1, { x: 5, z: 0.5 }, 0, 0)
  assert.ok(back.hasTarget)
})

const LOOT = repoPath('datapacks/vanilla/loot_table')
const skip = existsSync(`${LOOT}/entities/zombie.json`) ? false : '没有 datapacks/vanilla/loot_table/entities，跳过（tools/vanilla/extract-assets.py 会拷）'
function tables(random: () => number) {
  const m = new Map<string, Record<string, unknown>>()
  const walk = (dir: string, prefix: string) => {
    for (const f of readdirSync(dir)) {
      const p = `${dir}/${f}`
      if (statSync(p).isDirectory()) walk(p, `${prefix}${f}/`)
      else m.set(`minecraft:${prefix}${f.replace('.json', '')}`, JSON.parse(readFileSync(p, 'utf8')))
    }
  }
  for (const d of ['entities', 'blocks']) if (existsSync(`${LOOT}/${d}`)) walk(`${LOOT}/${d}`, `${d}/`)
  return new LootTables(m, random)
}

test('战利品表：僵尸腐肉 0~2、被玩家打死才有 2.5% 的铁锭；蜘蛛眼要被玩家打死；被炸掉的方块 1/半径 的概率掉', { skip }, () => {
  const lo = tables(() => 0.01)
  const zombie = lo.entityDrops('minecraft:entities/zombie', { kind: 'zombie', onFire: false, killedByPlayer: true })!
  assert.ok(zombie.some((s) => s.item === 'minecraft:iron_ingot' || s.item === 'minecraft:carrot' || s.item === 'minecraft:potato'))
  const sun = lo.entityDrops('minecraft:entities/zombie', { kind: 'zombie', onFire: true, killedByPlayer: false })!
  assert.deepEqual(sun.map((s) => s.item), ['minecraft:rotten_flesh'].slice(0, sun.length))
  const hi = tables(() => 0.99)
  assert.ok(hi.entityDrops('minecraft:entities/spider', { kind: 'spider', onFire: false, killedByPlayer: true })!.some((s) => s.item === 'minecraft:spider_eye'))
  assert.ok(!hi.entityDrops('minecraft:entities/spider', { kind: 'spider', onFire: false, killedByPlayer: false })!.some((s) => s.item === 'minecraft:spider_eye'))
  // 泥土被炸：随机数 0.2 ≤ 1/3 掉，0.5 不掉（要有方块的表）
  if (existsSync(`${LOOT}/blocks/dirt.json`)) {
    assert.equal(tables(() => 0.2).blockDrops(S('dirt'), undefined, 3)!.length, 1)
    assert.equal(tables(() => 0.5).blockDrops(S('dirt'), undefined, 3)!.length, 0)
  }
})
