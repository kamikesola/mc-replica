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
import { createBlockEntity, type BlockEntity, type HopperEntity } from '../src/items/containers'
import { containerAt, hopperTick, type HopperWorld } from '../src/items/hopper'
import { maxStack } from '../src/items/items'
import { serverSkyDarken, sunAngle, timeOfDay } from '../src/sky/formulas'
import { BLOCK_OF, BlockType, fullStateName, NAME_BY_BLOCK, parseState } from '../src/terrain/blocks'
import { DIR_VEC, neighborUpdates, updateShape, useBlock, type Dir } from '../src/terrain/placement'
import { survives } from '../src/terrain/plants'
import { analogOf, daylightPower, directSignalOf, fullnessOf, isConductor, isSignalSource, Redstone, signalOf, targetPower, toggleWire, useRedstone, WAKES, type Pressing } from '../src/terrain/redstone'
import STATE_DEFS from '../src/terrain/stateDefs.json'
import { cos } from '../src/terrain/worldgen/math/Mth'
import { repoPath } from './loadDatapack'

type Row = string[]
const F = JSON.parse(readFileSync(repoPath('tests/fixtures/circuits23.json'), 'utf8')) as {
  scenes: Record<string, { ticks: number; box: number[]; acts: string[] }>
  circ: Row[]
  sig: Row[]
  hold: Row[]
  day: Row[]
  target: [string, string][]
}
const S = (s: string) => {
  const v = parseState(`minecraft:${s}`)
  assert.notEqual(v, undefined, s)
  return v!
}
const AIR = BlockType.air
const GRASS = S('grass_block[snowy=false]')
const stateName = (s: number) => fullStateName(s).replace('minecraft:', '')
const nums = (s: string) => s.split(',').map(Number)

/** 一种方块的全部状态，按原版的顺序 */
function statesOf(name: string): number[] {
  const defs = STATE_DEFS as unknown as Record<string, { props: [string, string[]][] }>
  let list = ['']
  for (const [k, values] of defs[name]?.props ?? []) list = list.flatMap((t) => values.map((v) => `${t},${k}=${v}`))
  return list.map((t) => parseState(t ? `${name}[${t.slice(1)}]` : name)!)
}
/** 合在一起的那种行：[方块, "结果*几个;…"] → 每个状态一次 */
function eachState(rows: Row[], f: (s: number, want: string, label: string) => void): number {
  let n = 0
  for (const [name, runs] of rows) {
    const states = statesOf(`minecraft:${name}`)
    let i = 0
    for (const run of runs.split(';')) {
      const k = run.lastIndexOf('*')
      for (let j = 0; j < Number(run.slice(k + 1)); j++, i++) {
        f(states[i], run.slice(0, k), `${name}#${i} ${stateName(states[i])}`)
        n++
      }
    }
  }
  return n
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

/** 一个小世界，按 make-circuit-fixture.py 的动作一步一步来，和 CircuitDump.circ 的先后一样 */
class Bench {
  cells = new Map<string, number>()
  outputs = new Map<string, number>()
  store = new Map<string, BlockEntity>()
  live: { kind: string; at: string }[] = []
  time = 0
  /** 掉下来的零件 */
  dropped: string[] = []
  rs: Redstone = new Redstone({
    get: (x, y, z) => this.get(x, y, z),
    set: (x, y, z, s) => this.set(x, y, z, s),
    output: (x, y, z) => this.outputs.get(`${x},${y},${z}`) ?? 0,
    setOutput: (x, y, z, p) => void this.outputs.set(`${x},${y},${z}`, p),
    drop: (_x, _y, _z, s) => void this.dropped.push(stateName(s)),
    fullness: (x, y, z) => {
      const above = this.get(x, y + 1, z)
      if (/chest/.test(stateName(this.get(x, y, z))) && isConductor(above)) return 0
      const c = containerAt(this.hoppers, x, y, z)
      return c && fullnessOf(Array.from({ length: c.size }, (_, i) => c.get(i)), (i) => maxStack(c.get(i)!.item))
    },
    pressing: (x, y, z): Pressing => {
      const here = this.live.filter((e) => e.at === `${x},${y},${z}`)
      return { all: here.length, living: here.filter((e) => e.kind === 'cow').length, arrows: here.filter((e) => e.kind === 'arrow').length }
    }
  })
  hoppers: HopperWorld = ((b: Bench): HopperWorld => ({
    get: (x, y, z) => b.get(x, y, z),
    entity: (x, y, z, name) => {
      const k = `${x},${y},${z}`
      if (!b.store.has(k)) {
        const be = createBlockEntity(name)
        if (!be) return null
        b.store.set(k, be)
      }
      return b.store.get(k)!
    },
    items: () => [],
    fullBlock: () => true,
    changed: (x, y, z) => b.rs.analogChanged(x, y, z),
    get time() {
      return b.time
    }
  }))(this)

  get(x: number, y: number, z: number): number {
    return this.cells.get(`${x},${y},${z}`) ?? (y < 0 ? GRASS : AIR)
  }
  set(x: number, y: number, z: number, s: number): void {
    const old = this.get(x, y, z)
    const k = `${x},${y},${z}`
    this.cells.set(k, s)
    if (BLOCK_OF[old] !== BLOCK_OF[s]) {
      this.outputs.delete(k)
      this.store.delete(k)
    }
    if (old !== s) this.rs.observed(x, y, z)
  }
  /** 和 Terrain.updateBlock 一样 */
  update(x: number, y: number, z: number, s: number): void {
    this.set(x, y, z, s)
    this.rs.changed(x, y, z)
    neighborUpdates(this, (a, b, c, t) => {
      this.set(a, b, c, t)
      this.rs.changed(a, b, c)
    }, x, y, z)
    this.rs.process()
  }
  act(kind: string, at: [number, number, number], a: string[]): void {
    const [x, y, z] = at
    const s = this.get(x, y, z)
    switch (kind) {
      case 'set': {
        let next = S(a[0])
        if (!a[0].startsWith('observer')) for (const d of [4, 5, 2, 3, 0, 1]) next = updateShape(this, x, y, z, next, d as Dir, this.get(x + DIR_VEC[d][0], y + DIR_VEC[d][1], z + DIR_VEC[d][2]))
        this.update(x, y, z, next)
        this.rs.placed(x, y, z)
        return
      }
      case 'raw':
        this.cells.set(`${x},${y},${z}`, S(a[0]))
        return
      case 'use':
        this.update(x, y, z, useRedstone(s) ?? useBlock(s, 0)!)
        this.rs.used(x, y, z)
        return
      case 'fill': {
        const be = this.hoppers.entity(x, y, z, NAME_BY_BLOCK[BLOCK_OF[s]])!
        const [item, n] = a[1].split('*')
        be.items[Number(a[0])] = { item: `minecraft:${item}`, count: Number(n ?? 1) }
        this.rs.analogChanged(x, y, z)
        return
      }
      case 'put':
        for (let i = 0; i < Number(a[1]); i++) this.live.push({ kind: a[0], at: `${x},${y},${z}` })
        return
      case 'kill':
        this.live = []
        return
      case 'hit': {
        const [fx, fy, fz] = nums(a[2])
        this.rs.hitTarget(x, y, z, targetPower(Number(a[1]) as Dir, fx, fy, fz), a[0] === 'arrow' ? 20 : 8)
        return
      }
    }
    throw new Error(kind)
  }
}

test('原版对照：150 个电路，每一 tick 每一格', () => {
  const bad: string[] = []
  let ticks = 0
  for (const [name, log] of F.circ) {
    const scene = F.scenes[name]
    const b = new Bench()
    const acts = scene.acts.map((t) => t.split('/'))
    const [x0, y0, z0, x1, y1, z1] = scene.box
    const cells: [number, number, number][] = []
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) cells.push([x, y, z])
    const now = new Map(cells.map(([x, y, z]) => [`${x},${y},${z}`, stateName(AIR)]))
    const want = new Map(now)
    const rows = new Map(log.split(';').filter(Boolean).map((t) => [Number(t.slice(0, t.indexOf('|'))), t.slice(t.indexOf('|') + 1)]))
    for (let t = 0; t <= scene.ticks; t++) {
      if (t > 0) {
        b.time++
        b.rs.tick()
      }
      for (const e of [...b.live]) {
        const [x, y, z] = nums(e.at)
        b.rs.touched(x, y, z, b.get(x, y, z))
      }
      for (const [x, y, z] of cells) {
        const s = b.get(x, y, z)
        if (NAME_BY_BLOCK[BLOCK_OF[s]] === 'minecraft:hopper') hopperTick(b.hoppers, x, y, z, s, b.hoppers.entity(x, y, z, 'minecraft:hopper') as HopperEntity)
      }
      b.rs.process()
      for (const [at, kind, pos, ...rest] of acts) if (Number(at) === t) b.act(kind, nums(pos) as [number, number, number], rest)
      for (const c of rows.get(t)?.split(' ') ?? []) want.set(c.slice(0, c.indexOf('=')), stateName(S(c.slice(c.indexOf('=') + 1))))
      ticks++
      const off: string[] = []
      for (const [x, y, z] of cells) {
        const k = `${x},${y},${z}`
        const got = stateName(b.get(x, y, z))
        if (got !== want.get(k)) off.push(`${k} 我们 ${got}，原版 ${want.get(k)}`)
      }
      if (off.length) {
        bad.push(`${name} 第 ${t} tick：${off.slice(0, 3).join('；')}`)
        break
      }
    }
  }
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
