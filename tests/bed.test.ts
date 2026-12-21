/**
 * v13：床、睡觉和梯子。
 *
 * 和原版服务端对照：
 *   tests/fixtures/climb13.json（tools/vanilla/make-climb-fixture.py）：盔甲架在梯子、藤蔓、活板门上 40 tick 的位置，一模一样；
 *   tests/fixtures/bed13.json（tools/vanilla/make-bed-fixture.py）：村民在 12 种床边起床，站的位置和脸的朝向一模一样。
 * 和原版字节码对过：睡觉的检查顺序、怪物范围、sleepCounter、跳到第二天早上的算法（见 src/player/bed.ts）。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { AABB } from '../src/control/physics'
import { climbableAt } from '../src/control/movement'
import { collisionBoxes } from '../src/control/shapes'
import Player from '../src/player'
import {
  bedAt,
  bedWorks,
  checkSleep,
  findStandUpPosition,
  lookAtYaw,
  nextMorning,
  PLAYER_BODY,
  sleepOverlayAlpha,
  tickSleepCounter,
  type BedWorld,
  type Facing
} from '../src/player/bed'
import { livingTick } from '../src/player/living'
import { Vitals } from '../src/player/vitals'
import { parseState } from '../src/terrain/blocks'
import { atan2 } from '../src/terrain/worldgen/math/Mth'
import { repoPath } from './loadDatapack'

const S = (s: string) => {
  const v = parseState(`minecraft:${s}`)
  if (v === undefined) throw new Error(s)
  return v
}
const AIR = S('air')
const GRASS = S('grass_block[snowy=false]')
const DIRT = S('dirt')
const BEDROCK = S('bedrock')

/** 超平坦世界（y = -64 基岩，-63、-62 泥土，-61 草方块）加上摆的方块 */
function flatWorld(blocks: [number, number, number, string][]) {
  const placed = new Map(blocks.map(([x, y, z, n]) => [`${x},${y},${z}`, S(n)]))
  const block = (x: number, y: number, z: number) => placed.get(`${x},${y},${z}`) ?? (y === -61 ? GRASS : y === -62 || y === -63 ? DIRT : y === -64 ? BEDROCK : AIR)
  return { block, shape: (x: number, y: number, z: number) => collisionBoxes(block(x, y, z)), minY: -64 }
}

const NO_INPUT = { forward: 0, left: 0, jump: false, sneak: false, sprint: false, yaw: 0, usingItem: false, canSprint: false }

// ---------------------------------------------------------------- 梯子

interface ClimbCase {
  name: string
  start: number[]
  motion: number[]
  path: number[][]
}
const CLIMB = JSON.parse(readFileSync(repoPath('tests/fixtures/climb13.json'), 'utf8')) as { blocks: [number, number, number, string][]; cases: ClimbCase[] }

for (const c of CLIMB.cases)
  test(`梯子（原版对照）：${c.name}，40 tick 的位置一模一样`, () => {
    const world = flatWorld(CLIMB.blocks)
    const p = new Player()
    p.fixedBody = { width: 0.5, height: 1.975, eye: 1.7775 } // 盔甲架
    p.pos = { x: c.start[0], y: c.start[1], z: c.start[2] }
    p.velocity = { x: c.motion[0], y: c.motion[1], z: c.motion[2] }
    const v = new Vitals()
    v.isPlayer = false
    c.path.forEach((want, i) => {
      livingTick(p, v, NO_INPUT, world)
      assert.deepEqual([p.pos.x, p.pos.y, p.pos.z], want, `第 ${i + 1} tick`)
    })
  })

test('能爬的：#climbable（梯子、藤蔓、垂泪藤……），还有梯子正上方同朝向打开的活板门', () => {
  const w = flatWorld([
    [0, -60, 0, 'ladder[facing=south,waterlogged=false]'],
    [0, -59, 0, 'oak_trapdoor[facing=south,half=bottom,open=true,powered=false,waterlogged=false]'],
    [1, -60, 0, 'ladder[facing=south,waterlogged=false]'],
    [1, -59, 0, 'oak_trapdoor[facing=north,half=bottom,open=true,powered=false,waterlogged=false]'],
    [2, -59, 0, 'oak_trapdoor[facing=south,half=bottom,open=false,powered=false,waterlogged=false]'],
    [3, -60, 0, 'weeping_vines_plant'],
    [4, -60, 0, 'scaffolding[bottom=false,distance=0,waterlogged=false]']
  ])
  assert.equal(climbableAt(w, { x: 0.5, y: -60, z: 0.5 }), 'ladder')
  assert.equal(climbableAt(w, { x: 0.5, y: -58.9, z: 0.5 }), 'ladder') // 活板门当梯子
  assert.equal(climbableAt(w, { x: 1.5, y: -58.9, z: 0.5 }), null) // 朝向不一样
  assert.equal(climbableAt(w, { x: 2.5, y: -58.9, z: 0.5 }), null) // 关着的
  assert.equal(climbableAt(w, { x: 3.5, y: -60, z: 0.5 }), 'weeping_vines_plant')
  assert.equal(climbableAt(w, { x: 4.5, y: -60, z: 0.5 }), 'scaffolding')
  assert.equal(climbableAt(w, { x: 5.5, y: -60, z: 0.5 }), null)
})

test('在梯子上不算摔落；摔死时记得是从梯子上摔下来的，落地以后忘掉', () => {
  const blocks: [number, number, number, string][] = []
  for (let y = -60; y <= -40; y++) blocks.push([0, y, -1, 'stone'], [0, y, 0, 'ladder[facing=south,waterlogged=false]'])
  const w = flatWorld(blocks)
  const p = new Player()
  p.pos = { x: 0.5, y: -30, z: 0.5 }
  const v = new Vitals()
  let onLadder = false
  for (let i = 0; i < 200 && !p.onGround; i++) {
    livingTick(p, v, NO_INPUT, w)
    if (p.pos.y < -41) {
      onLadder = true
      // 移动之前清零（handleOnClimbable），移动时又加上这一 tick 往下滑的 0.15
      assert.ok(v.fallDistance <= 0.15000001, String(v.fallDistance))
      assert.equal(v.lastClimbable, 'ladder')
    }
  }
  assert.ok(onLadder && p.onGround)
  livingTick(p, v, NO_INPUT, w)
  // 落地这一 tick 还在梯子那一格里，所以还是梯子；离开梯子以后、再次落地就忘了
  p.pos = { x: 3.5, y: -59, z: 0.5 }
  for (let i = 0; i < 20; i++) livingTick(p, v, NO_INPUT, w)
  assert.equal(v.lastClimbable, null)
  assert.equal(v.health, 20)
})

// ---------------------------------------------------------------- 起床

interface BedCase {
  name: string
  head: [number, number, number]
  facing: Facing
  yaw: number
  blocks: [number, number, number, string][]
  pos: number[]
  yRot: number
}
const BEDS = JSON.parse(readFileSync(repoPath('tests/fixtures/bed13.json'), 'utf8')) as { cases: BedCase[] }
const VILLAGER = { width: 0.6, height: 1.95, player: false }

for (const c of BEDS.cases)
  test(`起床站在哪（原版对照）：${c.name}`, () => {
    const w = flatWorld(c.blocks)
    const v = findStandUpPosition(w, VILLAGER, c.head, c.facing, c.yaw)
    assert.ok(v)
    assert.deepEqual([v.x, v.y, v.z], c.pos)
    // 原版存成 float，fixture 里是打印出来的（6~7 位有效数字）
    assert.ok(Math.abs(lookAtYaw(v, c.head) - c.yRot) <= 1e-5 * Math.max(1, Math.abs(c.yRot)), `${lookAtYaw(v, c.head)} vs ${c.yRot}`)
  })

test('玩家不会站进末地传送门里（#invalid_spawn_inside，只有玩家看）', () => {
  const w = flatWorld([
    [0, -60, 0, 'red_bed[facing=north,occupied=false,part=head]'],
    [0, -60, 1, 'red_bed[facing=north,occupied=false,part=foot]'],
    [1, -60, 0, 'end_portal']
  ])
  assert.deepEqual(findStandUpPosition(w, VILLAGER, [0, -60, 0], 'north', 0), { x: 1.5, y: -60, z: 0.5 })
  assert.deepEqual(findStandUpPosition(w, PLAYER_BODY, [0, -60, 0], 'north', 0), { x: 1.5, y: -60, z: 1.5 }) // 下一个位置：床脚旁边
})

test('Mth.atan2：查表的近似值，和 Math.atan2 只差一点点', () => {
  for (const [y, x] of [
    [1, 0],
    [0, -1],
    [-0.3, 0.7],
    [2, 2],
    [-5, -1e-3]
  ]) {
    assert.ok(Math.abs(atan2(y, x) - Math.atan2(y, x)) < 1e-6)
  }
  assert.notEqual(atan2(1, 2), Math.atan2(1, 2))
  // 起床后朝向是 89.99999° 而不是 90°，是因为原版换算成角度乘的是 57.2957763671875（不是 180 / π）
  assert.equal(Math.fround(atan2(0, -1) * 57.2957763671875 - 90), Math.fround(89.99999))
  assert.ok(Number.isNaN(atan2(NaN, 1)))
})

// ---------------------------------------------------------------- 能不能睡

const bedWorld = (extra: [number, number, number, string][] = []): BedWorld =>
  flatWorld([[0, -60, 0, 'red_bed[facing=east,occupied=false,part=head]'], [-1, -60, 0, 'red_bed[facing=east,occupied=false,part=foot]'], ...extra])
const night = { natural: true, isDay: false, creative: false, pos: { x: 0.5, y: -60, z: 2.5 }, monsters: [] }

test('点床脚也是这张床（换成床头）；床头、朝向、有没有人睡', () => {
  const w = bedWorld()
  assert.deepEqual(bedAt(w, -1, -60, 0), { head: [0, -60, 0], facing: 'east', occupied: false })
  assert.deepEqual(bedAt(w, 0, -60, 0), { head: [0, -60, 0], facing: 'east', occupied: false })
  assert.equal(bedAt(w, 1, -60, 0), null)
  assert.ok(bedWorks('') && bedWorks('amplified') && !bedWorks('nether') && !bedWorks('end'))
})

test('睡觉的检查顺序：维度 → 距离 → 被挡住 → （设重生点）→ 白天 → 怪物', () => {
  const b = bedAt(bedWorld(), 0, -60, 0)!
  assert.deepEqual(checkSleep(bedWorld(), b, night), { problem: null, setSpawn: true })
  assert.deepEqual(checkSleep(bedWorld(), b, { ...night, natural: false }), { problem: 'not_possible_here', setSpawn: false })
  // 距离：床头或床脚那一格底面中心，水平 3、竖直 2 以内
  assert.equal(checkSleep(bedWorld(), b, { ...night, pos: { x: 3.5, y: -60, z: 3.5 } }).problem, null)
  assert.equal(checkSleep(bedWorld(), b, { ...night, pos: { x: 3.6, y: -60, z: 0.5 } }).problem, 'too_far_away')
  assert.equal(checkSleep(bedWorld(), b, { ...night, pos: { x: -3.5, y: -60, z: 0.5 } }).problem, null) // 离床头 4 格，但离床脚 3 格
  assert.equal(checkSleep(bedWorld(), b, { ...night, pos: { x: 0.5, y: -57.9, z: 0.5 } }).problem, 'too_far_away')
  // 床上面：完整方块挡住了不能睡，台阶、玻璃不算
  assert.deepEqual(checkSleep(bedWorld([[-1, -59, 0, 'stone']]), b, night), { problem: 'obstructed', setSpawn: false })
  assert.equal(checkSleep(bedWorld([[-1, -59, 0, 'glass']]), b, night).problem, null)
  assert.equal(checkSleep(bedWorld([[0, -59, 0, 'stone_slab[type=top,waterlogged=false]']]), b, night).problem, null)
  // 白天睡不了，但重生点已经设上了
  assert.deepEqual(checkSleep(bedWorld(), b, { ...night, isDay: true }), { problem: 'not_possible_now', setSpawn: true })
  // 怪物：床头那一格底面中心水平 ±8、竖直 ±5 的盒子，碰到就不行；创造模式不管
  const zombie = (x: number, y: number, z: number) => AABB.body({ x, y, z }, 0.6, 1.95)
  assert.deepEqual(checkSleep(bedWorld(), b, { ...night, monsters: [zombie(8.5, -60, 0.5)] }), { problem: 'not_safe', setSpawn: true })
  assert.equal(checkSleep(bedWorld(), b, { ...night, monsters: [zombie(8.81, -60, 0.5)] }).problem, null)
  assert.equal(checkSleep(bedWorld(), b, { ...night, monsters: [zombie(0.5, -67, 0.5)] }).problem, null) // 头顶在盒子底面下面
  assert.equal(checkSleep(bedWorld(), b, { ...night, monsters: [zombie(0.5, -66.9, 0.5)] }).problem, 'not_safe')
  assert.equal(checkSleep(bedWorld(), b, { ...night, creative: true, monsters: [zombie(1.5, -60, 0.5)] }).problem, null)
})

test('睡满 100 tick 跳到第二天早上：(t + 24000) - (t + 24000) % 24000', () => {
  assert.equal(nextMorning(13000), 24000)
  assert.equal(nextMorning(23999), 24000)
  assert.equal(nextMorning(24000 * 5 + 18000), 24000 * 6)
})

test('sleepCounter：睡着 +1 到 100 为止；醒来从 100 数到 110 归零；屏幕变暗的透明度', () => {
  let c = 0
  for (let i = 0; i < 150; i++) c = tickSleepCounter(c, true)
  assert.equal(c, 100)
  const fade = []
  for (let i = 0; i < 11; i++) fade.push((c = tickSleepCounter(c, false)))
  assert.deepEqual(fade, [101, 102, 103, 104, 105, 106, 107, 108, 109, 0, 0])
  assert.equal(sleepOverlayAlpha(0), 0)
  assert.equal(sleepOverlayAlpha(50), 110 / 255)
  assert.equal(sleepOverlayAlpha(100), 220 / 255)
  assert.equal(sleepOverlayAlpha(105), 110 / 255)
})
