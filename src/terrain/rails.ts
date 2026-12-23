import { BLOCK_OF, NAME_BY_BLOCK, propOf, withState } from './blocks'

/**
 * 铁轨（v25）：移植自原版 1.21.4 的 RailState、BaseRailBlock、PoweredRailBlock。
 * 放下、拆掉的时候通知谁在 redstone.ts；矿车怎么走在 entity/cart.ts。
 */

/** 形状：两头各通向哪（x, y, z）。y = -1：那一头要往下走一格 */
export type RailShape = 'north_south' | 'east_west' | 'ascending_east' | 'ascending_west' | 'ascending_north' | 'ascending_south' | 'south_east' | 'south_west' | 'north_west' | 'north_east'
type Off = readonly [number, number, number]
export const EXITS: Record<RailShape, readonly [Off, Off]> = {
  north_south: [[0, 0, -1], [0, 0, 1]],
  east_west: [[-1, 0, 0], [1, 0, 0]],
  ascending_east: [[-1, -1, 0], [1, 0, 0]],
  ascending_west: [[-1, 0, 0], [1, -1, 0]],
  ascending_north: [[0, 0, -1], [0, -1, 1]],
  ascending_south: [[0, -1, -1], [0, 0, 1]],
  south_east: [[0, 0, 1], [1, 0, 0]],
  south_west: [[0, 0, 1], [-1, 0, 0]],
  north_west: [[0, 0, -1], [-1, 0, 0]],
  north_east: [[0, 0, -1], [1, 0, 0]]
}
/** 连着的两格（坡的高那一头在上面一格）。弯道先东西、后南北（原版 updateConnections 的先后：谁先转过来会影响结果） */
const LINKS = Object.fromEntries(
  Object.entries(EXITS).map(([k, v]) => {
    const at = v.map(([x, y, z]) => (k.startsWith('ascending') ? [x, y + 1, z] : [x, y, z]))
    return [k, /_(east|west)$/.test(k) && !/^(ascending|east)/.test(k) ? at.reverse() : at]
  })
) as unknown as Record<RailShape, Off[]>

const RAIL = new Set(['rail', 'powered_rail', 'detector_rail', 'activator_rail'].map((n) => NAME_BY_BLOCK.indexOf(`minecraft:${n}`)))
const PLAIN = NAME_BY_BLOCK.indexOf('minecraft:rail')
export const POWERED_RAIL = NAME_BY_BLOCK.indexOf('minecraft:powered_rail')
export const ACTIVATOR_RAIL = NAME_BY_BLOCK.indexOf('minecraft:activator_rail')
export const DETECTOR_RAIL = NAME_BY_BLOCK.indexOf('minecraft:detector_rail')

export const isRail = (s: number | null): s is number => s !== null && RAIL.has(BLOCK_OF[s])
export const shapeOf = (s: number) => propOf(s, 'shape') as RailShape
export const isSlope = (shape: string) => shape.startsWith('ascending')
/** 只有普通铁轨会拐弯 */
export const isStraight = (s: number) => BLOCK_OF[s] !== PLAIN

export interface RailWorld {
  get(x: number, y: number, z: number): number | null
  /** 写一格，照常通知周围 */
  set(x: number, y: number, z: number, s: number): void
}

const N: Off = [0, 0, -1]
const SOUTH: Off = [0, 0, 1]
const W: Off = [-1, 0, 0]
const E: Off = [1, 0, 0]
type P3 = [number, number, number]

/** 一格铁轨和它连着谁（原版 RailState） */
class Rail {
  links: P3[] = []
  constructor(
    private readonly w: RailWorld,
    readonly pos: P3,
    public state: number
  ) {
    this.relink(shapeOf(state))
  }

  private relink(shape: RailShape): void {
    const [x, y, z] = this.pos
    this.links = LINKS[shape].map(([dx, dy, dz]) => [x + dx, y + dy, z + dz])
  }

  /** (x, z) 那边的铁轨：同一层、高一层、低一层 */
  private find([x, y, z]: P3): Rail | null {
    for (const dy of [0, 1, -1]) {
      const s = this.w.get(x, y + dy, z)
      if (isRail(s)) return new Rail(this.w, [x, y + dy, z], s)
    }
    return null
  }
  private at(o: Off): P3 {
    return [this.pos[0] + o[0], this.pos[1] + o[1], this.pos[2] + o[2]]
  }
  private linksTo(x: number, z: number): boolean {
    return this.links.some((l) => l[0] === x && l[2] === z)
  }
  private links4(): [boolean, boolean, boolean, boolean] {
    return [N, SOUTH, W, E].map((o) => this.linksTo(this.pos[0] + o[0], this.pos[2] + o[2])) as [boolean, boolean, boolean, boolean]
  }

  /** 只是挨着、对方并没有连回来的，不算连着 */
  private dropLoose(): void {
    const kept: P3[] = []
    for (const l of this.links) {
      const r = this.find(l)
      if (r && r.linksTo(this.pos[0], this.pos[2])) kept.push(r.pos)
    }
    this.links = kept
  }
  private accepts(r: Rail): boolean {
    return this.linksTo(r.pos[0], r.pos[2]) || this.links.length !== 2
  }
  /** 四面有几处可能的铁轨 */
  around(): number {
    return [N, SOUTH, W, E].filter((o) => this.find(this.at(o))).length
  }
  private canJoin(o: Off): boolean {
    const r = this.find(this.at(o))
    if (!r) return false
    r.dropLoose()
    return r.accepts(this)
  }
  private slope(shape: RailShape): RailShape {
    const up = (o: Off) => isRail(this.w.get(this.pos[0] + o[0], this.pos[1] + 1, this.pos[2] + o[2]))
    if (shape === 'north_south') return up(SOUTH) ? 'ascending_south' : up(N) ? 'ascending_north' : shape
    if (shape === 'east_west') return up(W) ? 'ascending_west' : up(E) ? 'ascending_east' : shape
    return shape
  }

  /** 别的铁轨要连过来 */
  private join(r: Rail): void {
    this.links.push(r.pos)
    const [n, s, w, e] = this.links4()
    let shape: RailShape | null = null
    if (n || s) shape = 'north_south'
    if (w || e) shape = 'east_west'
    if (!isStraight(this.state)) {
      if (s && e && !n && !w) shape = 'south_east'
      if (s && w && !n && !e) shape = 'south_west'
      if (n && w && !s && !e) shape = 'north_west'
      if (n && e && !s && !w) shape = 'north_east'
    }
    this.state = withState(this.state, { shape: shape ? this.slope(shape) : 'north_south' })
    this.w.set(...this.pos, this.state)
  }

  /** 原版 RailState.place：看四周决定形状，再让连上的那几块也转过来。powered：有信号，三岔口往另一边拐 */
  place(powered: boolean, always: boolean): number {
    const [n, s, w, e] = [N, SOUTH, W, E].map((o) => this.canJoin(o))
    const old = shapeOf(this.state)
    const [ns, we] = [n || s, w || e]
    let shape: RailShape | null = null
    if (ns && !we) shape = 'north_south'
    if (we && !ns) shape = 'east_west'
    const curve = !isStraight(this.state)
    if (curve) {
      if (s && e && !n && !w) shape = 'south_east'
      if (s && w && !n && !e) shape = 'south_west'
      if (n && w && !s && !e) shape = 'north_west'
      if (n && e && !s && !w) shape = 'north_east'
    }
    if (!shape) {
      if (ns && we) shape = old
      else if (ns) shape = 'north_south'
      else if (we) shape = 'east_west'
      if (curve) {
        const pick: [boolean, RailShape][] = [
          [s && e, 'south_east'],
          [s && w, 'south_west'],
          [n && e, 'north_east'],
          [n && w, 'north_west']
        ]
        for (const [ok, v] of powered ? pick : pick.reverse()) if (ok) shape = v
      }
    }
    shape = shape ? this.slope(shape) : old
    this.relink(shape)
    this.state = withState(this.state, { shape })
    if (always || this.w.get(...this.pos) !== this.state) {
      this.w.set(...this.pos, this.state)
      for (const l of this.links) {
        const r = this.find(l)
        if (!r) continue
        r.dropLoose()
        if (r.accepts(this)) r.join(this)
      }
    }
    return this.state
  }
}

/** 重新看一眼该是什么形状，返回新的状态 */
export const placeRail = (w: RailWorld, x: number, y: number, z: number, s: number, powered: boolean, always: boolean): number => new Rail(w, [x, y, z], s).place(powered, always)
/** 四面有几条铁轨（三岔口才听信号换道） */
export const railsAround = (w: RailWorld, x: number, y: number, z: number, s: number): number => new Rail(w, [x, y, z], s).around()
/** 连着的两格（探测铁轨变了要通知它们） */
export const railLinks = (s: number, x: number, y: number, z: number): P3[] => LINKS[shapeOf(s)].map(([dx, dy, dz]) => [x + dx, y + dy, z + dz])

/** 坡：高的那一头朝哪（要有东西托着） */
export const slopeSide = (shape: string): Off | null => (({ ascending_east: E, ascending_west: W, ascending_north: N, ascending_south: SOUTH }) as Record<string, Off>)[shape] ?? null

/** 动力铁轨、激活铁轨：顺着 forward 那边找，8 格以内有没有同类的正收着信号（原版 findPoweredRailSignal） */
export function railPower(get: RailWorld['get'], signal: (x: number, y: number, z: number) => boolean, x: number, y: number, z: number, s: number, forward: boolean, distance = 0): boolean {
  if (distance >= 8) return false
  const shape = shapeOf(s)
  const ns = shape === 'north_south' || shape === 'ascending_north' || shape === 'ascending_south'
  let flat = true
  const f = forward ? 1 : -1
  if (ns) z += f
  else x -= f
  if ((shape === 'ascending_east' && !forward) || (shape === 'ascending_west' && forward) || (shape === 'ascending_north' && !forward) || (shape === 'ascending_south' && forward)) {
    y++
    flat = false
  }
  const same = (yy: number): boolean => {
    const t = get(x, yy, z)
    if (t === null || BLOCK_OF[t] !== BLOCK_OF[s]) return false
    const o = shapeOf(t)
    if (ns !== (o === 'north_south' || o === 'ascending_north' || o === 'ascending_south')) return false
    if (propOf(t, 'powered') !== 'true') return false
    return signal(x, yy, z) || railPower(get, signal, x, yy, z, t, forward, distance + 1)
  }
  return same(y) || (flat && same(y - 1))
}
