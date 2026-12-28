import * as Mth from '../../terrain/worldgen/math/Mth'

/**
 * 末影龙的 24 个路口（v35，原版 EnderDragon.findClosestNode / findPath，1.21.4）。
 *
 * 不是普通生物那种一格一格的寻路：天上固定有 24 个点，围着主岛中间排成三圈：
 *   外圈 12 个，离中间 60 格    中圈 8 个，40 格（比地面高 15 格）    里圈 4 个，20 格
 * 高度是那一列地面往上 5 格，至少 73。哪个点能飞到哪个点写死在一张表里（LINKS，一位一个点）。
 * 水晶全炸了，外圈就不去了，只在中圈和里圈转，所以后半场龙飞得近。
 *
 * 和原版对过（tests/fixtures/dragon35.json 的 nodes、path）。
 */

const f32 = Math.fround
export const NODES = 24

const LINKS = [
  6146, 8197, 8202, 16404, 32808, 32848, 65696, 131392, 131712, 263424, 526848, 525313, 1581057, 3166214, 2138120, 6373424, 4358208, 12910976, 9044480, 9706496, 15216640, 13688832, 11763712,
  8257536
]

export interface DragonNode {
  x: number
  y: number
  z: number
}

/** 24 个路口在哪。top(x, z)：这一列最上面挡路的方块再往上一格的 y */
export function dragonNodes(top: (x: number, z: number) => number): DragonNode[] {
  const out: DragonNode[] = []
  for (let i = 0; i < NODES; i++) {
    const [r, step, k, up] = i < 12 ? [60, 0.2617994, i, 5] : i < 20 ? [40, 0.3926991, i - 12, 15] : [20, 0.7853982, i - 20, 5]
    const a = f32(2 * f32(f32(-Math.PI) + f32(f32(step) * k)))
    const x = Math.floor(f32(r * Mth.cos(a)))
    const z = Math.floor(f32(r * Mth.sin(a)))
    out.push({ x, y: Math.max(73, top(x, z) + up), z })
  }
  return out
}

/** 离这里最近的路口；inner：只看中圈和里圈 */
export function closestNode(nodes: readonly DragonNode[], x: number, y: number, z: number, inner: boolean): number {
  const p = { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) }
  let best = 10000
  let out = 0
  for (let i = inner ? 12 : 0; i < NODES; i++) {
    const n = nodes[i]
    const d = f32((n.x - p.x) ** 2 + (n.y - p.y) ** 2 + (n.z - p.z) ** 2)
    if (d < best) {
      best = d
      out = i
    }
  }
  return out
}

/** 一条路：第一个点是出发的路口 */
export class DragonPath {
  private next = 0
  constructor(readonly nodes: readonly DragonNode[]) {}
  get done(): boolean {
    return this.next >= this.nodes.length
  }
  get to(): DragonNode {
    return this.nodes[this.next]
  }
  advance(): void {
    this.next++
  }
}

interface Open extends DragonNode {
  /** 走了多远、离终点多远、加起来 */
  g: number
  h: number
  f: number
  closed: boolean
  /** 在堆里的位置，-1 是不在 */
  at: number
  from: Open | null
}

/** 原版 BinaryHeap：一样远的谁先出来，要和它一样 */
class Heap {
  private list: Open[] = []
  get empty(): boolean {
    return this.list.length === 0
  }
  push(n: Open): void {
    n.at = this.list.length
    this.list.push(n)
    this.up(n.at)
  }
  pop(): Open {
    const out = this.list[0]
    const last = this.list.pop()!
    if (this.list.length) {
      this.list[0] = last
      last.at = 0
      this.down(0)
    }
    out.at = -1
    return out
  }
  change(n: Open, f: number): void {
    const old = n.f
    n.f = f
    if (f < old) this.up(n.at)
    else this.down(n.at)
  }
  private put(i: number, n: Open): void {
    this.list[i] = n
    n.at = i
  }
  private up(i: number): void {
    const n = this.list[i]
    while (i > 0) {
      const j = (i - 1) >> 1
      if (!(n.f < this.list[j].f)) break
      this.put(i, this.list[j])
      i = j
    }
    this.put(i, n)
  }
  private down(i: number): void {
    const n = this.list[i]
    for (;;) {
      const j = 1 + (i << 1)
      if (j >= this.list.length) break
      const [a, b] = [this.list[j], this.list[j + 1]]
      const fb = b ? b.f : Infinity
      const next = a.f < fb ? j : j + 1
      if (!(Math.min(a.f, fb) < n.f)) break
      this.put(i, this.list[next])
      i = next
    }
    this.put(i, n)
  }
}

const far = (a: DragonNode, b: DragonNode) => f32(Math.sqrt(f32((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2)))
const same = (a: DragonNode, b: DragonNode) => a.x === b.x && a.y === b.y && a.z === b.z

/** 从 from 飞到 to；extra：最后再去这一点（冲着玩家去）。from 和 to 是同一个、又没有 extra：也是一条只有一个点的路 */
export function findDragonPath(nodes: readonly DragonNode[], from: number, to: number, inner: boolean, extra: DragonNode | null = null): DragonPath | null {
  const all: Open[] = nodes.map((n) => ({ ...n, g: 0, h: 0, f: 0, closed: false, at: -1, from: null }))
  const [start, end] = [all[from], all[to]]
  start.f = start.h = far(start, end)
  const open = new Heap()
  open.push(start)
  let best = start
  const trace = (last: DragonNode, prev: Open | null): DragonPath => {
    const out = [last]
    for (let n = prev; n; n = n.from) out.unshift(n)
    return new DragonPath(out.map(({ x, y, z }) => ({ x, y, z })))
  }
  while (!open.empty) {
    const n = open.pop()
    if (same(n, end)) return extra ? trace(extra, end) : trace(end, end.from)
    if (far(n, end) < far(best, end)) best = n
    n.closed = true
    for (let i = inner ? 12 : 0; i < NODES; i++) {
      if (!(LINKS[n === all[i] ? i : all.indexOf(n)] & (1 << i))) continue
      const o = all[i]
      if (o.closed) continue
      const g = f32(n.g + far(n, o))
      if (o.at >= 0 && !(g < o.g)) continue
      o.from = n
      o.g = g
      o.h = far(o, end)
      if (o.at >= 0) open.change(o, f32(g + o.h))
      else {
        o.f = f32(g + o.h)
        open.push(o)
      }
    }
  }
  if (best === start) return null
  return extra ? trace(extra, best) : trace(best, best.from)
}
