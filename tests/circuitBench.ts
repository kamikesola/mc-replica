import assert from 'node:assert/strict'
import { createBlockEntity, type BlockEntity, type HopperEntity } from '../src/items/containers'
import { containerAt, hopperTick, type HopperWorld } from '../src/items/hopper'
import { maxStack } from '../src/items/items'
import { BLOCK_OF, BlockType, fullStateName, NAME_BY_BLOCK, parseState } from '../src/terrain/blocks'
import type { Cell, PushBody } from '../src/terrain/piston'
import { DIR_VEC, neighborUpdates, updateShape, useBlock, type Dir } from '../src/terrain/placement'
import STATE_DEFS from '../src/terrain/stateDefs.json'
import { fullnessOf, isConductor, Redstone, targetPower, useRedstone, type Pressing } from '../src/terrain/redstone'

/** 红石电路对照用的小世界（v23、v24 的测试都用），动作和先后跟 tools/vanilla/CircuitDump.java 的 circ 一样 */

export type Row = string[]
export const S = (s: string) => {
  const v = parseState(`minecraft:${s}`)
  assert.notEqual(v, undefined, s)
  return v!
}
export const AIR = BlockType.air
const GRASS = S('grass_block[snowy=false]')
export const stateName = (s: number) => fullStateName(s).replace('minecraft:', '')
export const nums = (s: string) => s.split(',').map(Number)

/** 一种方块的全部状态，按原版的顺序 */
function statesOf(name: string): number[] {
  const defs = STATE_DEFS as unknown as Record<string, { props: [string, string[]][] }>
  let list = ['']
  for (const [k, values] of defs[name]?.props ?? []) list = list.flatMap((t) => values.map((v) => `${t},${k}=${v}`))
  return list.map((t) => parseState(t ? `${name}[${t.slice(1)}]` : name)!)
}
/** 合在一起的那种行：[方块, "结果*几个;…"] → 每个状态一次 */
export function eachState(rows: Row[], f: (s: number, want: string, label: string) => void): number {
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

/** 一个小世界，按 make-circuit-fixture.py 的动作一步一步来，和 CircuitDump.circ 的先后一样 */
/** 场景里的实体。row：不写就只比位置；矿车还比朝向、装了几个；没了是 null */
export type Body = PushBody & { tick?(): void; row?(): number[] | null }

export class Bench {
  cells = new Map<string, number>()
  outputs = new Map<string, number>()
  store = new Map<string, BlockEntity>()
  live: { kind: string; at: string }[] = []
  time = 0
  /** 在世界里的哪个位置（地面在它下面一格）；红石线通知的先后和坐标有关，所以要和原版摆在一样的地方 */
  origin: [number, number, number] = [0, 0, 0]
  /** 探测铁轨上有几辆矿车（v25） */
  cartsOn: (x: number, y: number, z: number) => { count: number; fullness: number } = () => ({ count: 0, fullness: 0 })
  beforePiston: ((x: number, y: number, z: number, facing: Dir, extending: boolean, cells: Cell[]) => boolean) | null = null
  /** 会被活塞推的实体（v24） */
  bodies: Body[] = []
  makeBody: (kind: string, at: number[], velocity: number[]) => Body = () => assert.fail('没有实体')
  /** 骑上去、往矿车里放东西、加燃料（v25） */
  cartAct: (kind: string, a: string[]) => void = () => assert.fail('没有矿车')
  /** 掉下来的零件 */
  dropped: string[] = []
  rs: Redstone = new Redstone({
    get: (x, y, z) => this.get(x, y, z),
    set: (x, y, z, s) => this.set(x, y, z, s),
    output: (x, y, z) => this.outputs.get(`${x},${y},${z}`) ?? 0,
    setOutput: (x, y, z, p) => void this.outputs.set(`${x},${y},${z}`, p),
    beforePiston: (...a) => this.beforePiston?.(...a) ?? true,
    carts: (x, y, z) => this.cartsOn(x, y, z),
    near: (box) => this.bodies.filter((e) => e.box().intersects(box)),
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
    return this.cells.get(`${x},${y},${z}`) ?? (y < this.origin[1] ? GRASS : AIR)
  }
  set(x: number, y: number, z: number, s: number): void {
    const old = this.get(x, y, z)
    const k = `${x},${y},${z}`
    this.cells.set(k, s)
    if (BLOCK_OF[old] !== BLOCK_OF[s]) {
      this.outputs.delete(k)
      this.store.delete(k)
    }
    if (old !== s) this.rs.observed(x, y, z, old)
  }
  /** 和 Terrain.updateBlock 一样 */
  update(x: number, y: number, z: number, s: number): void {
    if (this.get(x, y, z) === s) return
    this.set(x, y, z, s)
    this.rs.changed(x, y, z)
    neighborUpdates(this, (a, b, c, t) => {
      this.set(a, b, c, t)
      this.rs.changed(a, b, c)
    }, x, y, z)
    this.rs.process()
  }
  act(kind: string, at: [number, number, number], a: string[]): void {
    const [x, y, z] = at.map((v, i) => v + this.origin[i])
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
      case 'ent': {
        const d = nums(a[1])
        this.bodies.push(this.makeBody(a[0], [x + d[0], y + d[1], z + d[2]], nums(a[2] ?? '0,0,0')))
        return
      }
      case 'ride':
      case 'load':
      case 'fuel':
        this.cartAct(kind, a)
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

export interface Scenes {
  scenes: Record<string, { ticks: number; box: number[]; acts: string[] }>
  circ: Row[]
}

/** 一个一个电路重放，每一 tick 每一格都比；返回不一样的（每个电路只报第一次）和一共比了多少 tick */
export function replay(F: Scenes, setup?: (b: Bench) => void, only = /./): { bad: string[]; ticks: number } {
  const bad: string[] = []
  let ticks = 0
  const index = new Map(Object.keys(F.scenes).map((n, i) => [n, i]))
  for (const [name, log] of F.circ) {
    if (!only.test(name)) continue
    const scene = F.scenes[name]
    const b = new Bench()
    // 和 circuits.py 里摆的位置一样
    const i = index.get(name)!
    const [ox, oy, oz] = (b.origin = [8 + (i % 14) * 24, -60, 8 + Math.floor(i / 14) * 24])
    setup?.(b)
    const acts = scene.acts.map((t) => t.split('/'))
    const [x0, y0, z0, x1, y1, z1] = scene.box
    const cells: [number, number, number][] = []
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) cells.push([ox + x, oy + y, oz + z])
    const want = new Map(cells.map(([x, y, z]) => [`${x - ox},${y - oy},${z - oz}`, stateName(AIR)]))
    const where = new Map<number, number[] | null>()
    const rows = new Map(log.split(';').filter(Boolean).map((t) => [Number(t.slice(0, t.indexOf('|'))), t.slice(t.indexOf('|') + 1)]))
    for (let t = 0; t <= scene.ticks; t++) {
      if (t > 0) {
        b.time++
        b.rs.tick()
        for (const e of b.bodies) e.tick?.()
      }
      for (const e of [...b.live]) {
        const [x, y, z] = nums(e.at)
        b.rs.touched(x, y, z, b.get(x, y, z))
      }
      for (const [x, y, z] of cells) {
        const s = b.get(x, y, z)
        if (NAME_BY_BLOCK[BLOCK_OF[s]] === 'minecraft:hopper') hopperTick(b.hoppers, x, y, z, s, b.hoppers.entity(x, y, z, 'minecraft:hopper') as HopperEntity)
      }
      if (t > 0)
        for (const [x, y, z] of cells) {
          const m = b.rs.moving(x, y, z)
          if (m) b.rs.tickMoving(x, y, z, m)
        }
      b.rs.process()
      for (const [at, kind, pos, ...rest] of acts) if (Number(at) === t) b.act(kind, nums(pos) as [number, number, number], rest)
      for (const c of rows.get(t)?.split(' ') ?? []) {
        const k = c.indexOf('=')
        if (c[0] === '@') where.set(Number(c.slice(1, k)), c.endsWith('gone') ? null : nums(c.slice(k + 1)))
        else want.set(c.slice(0, k), stateName(S(c.slice(k + 1))))
      }
      ticks++
      const off: string[] = []
      for (const [x, y, z] of cells) {
        const k = `${x - ox},${y - oy},${z - oz}`
        const got = stateName(b.get(x, y, z))
        if (got !== want.get(k)) off.push(`${k} 我们 ${got}，原版 ${want.get(k)}`)
      }
      b.bodies.forEach((e, i) => {
        const box = e.box()
        const more = e.row?.()
        const got = more === null ? null : [(box.minX + box.maxX) / 2 - ox, box.minY - oy, (box.minZ + box.maxZ) / 2 - oz, ...(more ?? [])]
        const w = where.get(i)!
        // 朝向差一整圈不算差
        const far = (v: number, j: number) => (j === 3 && more ? Math.abs(((((v - w![j]) % 360) + 540) % 360) - 180) > 0.01 : Math.abs(v - w![j]) > 1e-5)
        if (!got || !w ? got !== w : got.some(far)) off.push(`实体 ${i} 我们 ${got}，原版 ${w}`)
      })
      if (off.length) {
        bad.push(`${name} 第 ${t} tick：${off.slice(0, 3).join('；')}`)
        break
      }
    }
  }
  return { bad, ticks }
}
