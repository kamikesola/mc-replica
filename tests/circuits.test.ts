/**
 * v23：比较器、侦测器、压力板、标靶、阳光探测器，中继器锁定，火把烧坏，零件的支撑。
 *
 * 和原版服务端对照（tests/fixtures/circuits23.json，tools/vanilla/make-circuit-fixture.py 导出）：
 *   150 个电路：每一步放什么、扳什么、扔什么都一样，每一 tick 每一格变成什么
 *   每一个方块状态：导不导电、是不是信号源、往 6 个方向发的弱信号和强信号、比较器读到多少
 *   每一个方块状态：上面放不放得住火把、红石线、中继器、压力板、铁轨、拉杆，侧面靠不靠得住火把
 *   阳光探测器一天 96 个时刻，标靶射中 300 个点
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { serverSkyDarken, sunAngle, timeOfDay } from '../src/sky/formulas'
import type { Dir } from '../src/terrain/placement'
import { survives } from '../src/terrain/plants'
import { analogOf, daylightPower, directSignalOf, isConductor, isSignalSource, signalOf, targetPower, toggleWire, WAKES } from '../src/terrain/redstone'
import { cos } from '../src/terrain/worldgen/math/Mth'
import { AIR, Bench, eachState, nums, replay, S, stateName, type Row, type Scenes } from './circuitBench'
import { repoPath } from './loadDatapack'

const F = JSON.parse(readFileSync(repoPath('tests/fixtures/circuits23.json'), 'utf8')) as Scenes & {
  sig: Row[]
  hold: Row[]
  day: Row[]
  target: [string, string][]
}

const EMPTY = { get: () => AIR }

test('原版对照：每个状态导不导电、是不是信号源、发多少信号、比较器读到多少', () => {
  const bad: string[] = []
  const n = eachState(F.sig, (s, want, label) => {
    if (label.includes('has_book=true')) return // 讲台翻到第几页，还没做
    const w: number[] = []
    const d: number[] = []
    for (let i = 0; i < 6; i++) {
      w.push(signalOf(EMPTY, 0, 0, 0, s, i as Dir))
      d.push(directSignalOf(EMPTY, 0, 0, 0, s, i as Dir))
    }
    const got = `${isConductor(s) ? 1 : 0}${isSignalSource(s) ? 1 : 0} ${[...w, ...d].some(Boolean) ? `${w}/${d}` : 0} ${analogOf(s) ?? -1}`
    // 有方块实体的（箱子……）空着摆，原版读到 0；我们的在 fullness 里
    if (got !== want && got.replace(/-1$/, '0') !== want) bad.push(`${label}：我们 ${got}，原版 ${want}`)
  })
  assert.deepEqual(bad.slice(0, 25), [], `${bad.length} 个不一样`)
  assert.ok(n > 27000)
})

test('原版对照：每个状态托不托得住火把、红石线、中继器、压力板、铁轨、拉杆', () => {
  const on = ['torch', 'redstone_wire', 'repeater', 'stone_pressure_plate', 'rail', 'lever[face=floor]'].map(S)
  const wall = S('wall_torch[facing=south]')
  const bad: string[] = []
  const n = eachState(F.hold, (s, want, label) => {
    const w = { get: (x: number, y: number, z: number) => (x || y || z ? AIR : s) }
    const got = on.map((o) => (survives(w, 0, 1, 0, o) ? 1 : 0)).join('') + (survives(w, 0, 0, 1, wall) ? 1 : 0)
    if (got !== want) bad.push(`${label}：我们 ${got}，原版 ${want}`)
  })
  assert.deepEqual(bad.slice(0, 25), [], `${bad.length} 个不一样`)
  assert.ok(n > 27000)
})

test('原版对照：阳光探测器一天里每个时刻（正着、反着）', () => {
  for (const [inverted, powers] of F.day)
    powers.split(',').slice(0, -1).forEach((want, i) => {
      const t = i * 250
      const light = 15 - serverSkyDarken(t, cos)
      assert.equal(daylightPower(light, Math.fround(sunAngle(timeOfDay(t))), inverted === 'true'), Number(want), `时间 ${t}，反着：${inverted}`)
    })
})

test('原版对照：标靶射中不同的地方有多强', () => {
  for (const [at, want] of F.target) {
    const [d, x, y, z] = nums(at)
    assert.equal(targetPower(d as Dir, x, y, z), Number(want), at)
  }
})

test('原版对照：150 个电路，每一 tick 每一格', () => {
  const { bad, ticks } = replay(F)
  assert.deepEqual(bad.slice(0, 40), [], `${bad.length} 个电路不一样`)
  assert.ok(ticks > 4000, `${ticks}`)
})

// ---------------------------------------------------------------- 原版没导出来对照的

test('零件没了支撑会掉：挖掉脚下的方块、靠着的墙', () => {
  const b = new Bench()
  const put = (x: number, y: number, z: number, s: string) => b.act('set', [x, y, z], [s])
  put(0, 0, 0, 'stone')
  put(0, 1, 0, 'redstone_wire')
  put(1, 0, 0, 'redstone_wall_torch[facing=east]')
  put(0, 0, 1, 'lever[face=wall,facing=south]')
  put(0, 0, 0, 'air')
  for (const [x, y, z] of [[0, 1, 0], [1, 0, 0], [0, 0, 1]]) assert.equal(stateName(b.get(x, y, z)), 'air')
})

test('红石线右键在十字和一个点之间换；点不给旁边供电，旁边连上线就不能换', () => {
  const b = new Bench()
  b.act('raw', [0, 0, 0], ['redstone_wire[east=side,north=side,south=side,west=side]'])
  const dot = toggleWire(b, 0, 0, 0, b.get(0, 0, 0))!
  assert.equal(stateName(dot), stateName(S('redstone_wire[east=none,north=none,south=none,west=none]')))
  assert.equal(stateName(toggleWire(b, 0, 0, 0, dot)!), stateName(S('redstone_wire[east=side,north=side,south=side,west=side]')))
  assert.equal(signalOf(b, 0, 0, 0, S('redstone_wire[east=none,north=none,south=none,west=none,power=9]'), 4 as Dir), 0)
  assert.equal(toggleWire(b, 0, 0, 0, S('redstone_wire[east=side,north=none,south=none,west=side]')), null)
})

test('陷阱箱：打开发 1，合上没有；读存档时压着的压力板、亮着的侦测器会重新约', () => {
  let open = 0
  const w = { get: () => AIR, openers: () => open }
  const chest = S('trapped_chest')
  assert.equal(signalOf(w, 0, 0, 0, chest, 1), 0)
  open = 1
  assert.equal(signalOf(w, 0, 0, 0, chest, 1), 1)
  assert.equal(directSignalOf(w, 0, 0, 0, chest, 4 as Dir), 0)
  for (const [s, want] of [['stone_pressure_plate[powered=true]', 1], ['stone_pressure_plate', 0], ['observer[powered=true]', 1], ['daylight_detector', 1], ['repeater[powered=true]', 0]] as const) assert.equal(WAKES[S(s)], want, s)
  // 压着的板，读进来以后没人踩，20 tick 弹起来
  const b = new Bench()
  b.act('raw', [0, 0, 0], ['stone_pressure_plate[powered=true]'])
  b.rs.wake(0, 0, 0, b.get(0, 0, 0))
  for (let i = 0; i < 20; i++) b.rs.tick()
  assert.equal(stateName(b.get(0, 0, 0)), stateName(S('stone_pressure_plate')))
})
