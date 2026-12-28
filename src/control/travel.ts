import type { MobSave } from '../entity/mob'
import type { Dimension } from '../sky/formulas'
import { type Axis, type Box, build, BUILD_REACH, enterAt, isPortal, leaveAt, nearest, placeFor, type PortalRect, type PortalWorld, type Pos, rectangleAt, scaled, searchRadius, squeezeOut } from '../terrain/portal'

/**
 * 从一个维度走到另一个（v28）。我们同时只开着一个维度，所以“走过去”是：存好这边 → 关掉 → 打开那边 → 等门附近的区块生成好 →
 * 找到或者造一座门 → 把人放出来。这里是最后几步（不用 three.js，测试能直接跑）；前几步在 game.ts 的 travel()。
 */
type Vec = { x: number; y: number; z: number }
type Body = { width: number; height: number }

/** 从门的哪里进去的 */
export interface Entry {
  /** 进去时的位置（原来那边的坐标） */
  x: number
  y: number
  z: number
  axis: Axis
  rel: Vec
}

/** 走进了传送门、还没出来的生物：那边的世界没开着，等玩家过去的时候再放出来 */
export interface Traveler extends Entry {
  to: Dimension
  /** v34：走的是末地传送门；v35：折跃门 */
  by?: 'end' | 'gateway'
  /** v35：折跃门通到哪 */
  exit?: Pos
  exact?: boolean
  mob: MobSave
}

/** 到了那边怎么出现：从门里出来、去重生点、在对应的坐标附近找地方站、去某个坐标 */
/** v35：gateway：从折跃门出来，pearl：是珍珠先进去的 */
export type Arrival = { kind: 'gateway'; exit: Pos; exact: boolean; pearl: boolean } | { kind: 'portal'; entry: Entry } | { kind: 'spawn' } | { kind: 'near' } | { kind: 'at'; x: number; y: number; z: number; yaw?: number; /** v34：先铺好末地的出生平台 */ platform?: boolean }

/** 主世界 ↔ 下界；末地没有这种门 */
export const otherSide = (d: Dimension): Dimension | null => (d === 'overworld' ? 'nether' : d === 'nether' ? 'overworld' : null)

/** 站在 (x, y, z) 这格传送门里的东西是从门的哪里进去的；门没了返回 null */
export function entryOf(w: PortalWorld, at: Pos, pos: Vec, body: Body, living = true): Entry | null {
  const r = rectangleAt(w, ...at)
  return r && { ...pos, axis: r.axis, rel: enterAt(r, pos, body, living) }
}

export interface ArrivalWorld extends PortalWorld {
  /** 这个区块生成好了没有 */
  loaded(cx: number, cz: number): boolean
  /** 放一格，邻居跟着变 */
  put(x: number, y: number, z: number, s: number): void
  /** 放传送门方块，不通知邻居 */
  fill(cells: Pos[], s: number): void
  /** 这个范围里方块的碰撞箱 */
  boxes(region: Box): Iterable<Box>
}

export class PortalArrival {
  /** 那边对应的坐标 */
  readonly target: Pos
  /** 找到的门（没有就要造） */
  private found: Pos | null

  constructor(
    private readonly w: ArrivalWorld,
    readonly to: Dimension,
    readonly entry: Entry,
    portals: Iterable<Pos>
  ) {
    const [x, z] = scaled(entry.x, entry.z, to === 'nether')
    this.target = [x, Math.floor(entry.y), z]
    this.found = nearest(portals, ...this.target, searchRadius(to === 'nether'))
  }

  /** 镜头先放在哪，让那边的区块加载起来 */
  get where(): Pos {
    return this.found ?? this.target
  }

  /** 要用到的区块都好了没有：现成的门最宽 21 格，造门要看 18 格 */
  private get ready(): boolean {
    const [x, , z] = this.where
    const r = this.found ? 21 : BUILD_REACH
    for (let cx = (x - r) >> 4; cx <= (x + r) >> 4; cx++) for (let cz = (z - r) >> 4; cz <= (z + r) >> 4; cz++) if (!this.w.loaded(cx, cz)) return false
    return true
  }

  /** 区块还没好返回 null；好了就找到（造好）门，返回人出来的位置、要转多少度。made：新造的门 */
  finish(body: Body): { pos: Vec; turn: number; rect: PortalRect; made: boolean } | null {
    if (!this.ready) return null
    let rect = this.found && rectangleAt(this.w, ...this.found)
    const made = !rect
    if (!rect) {
      const spot = placeFor(this.w, ...this.target, this.entry.axis, this.w.minY + (this.to === 'nether' ? 127 : 383)) ?? { x: this.target[0], y: Math.max(this.w.minY + 2, Math.min(this.w.maxY - 8, this.target[1])), z: this.target[2], platform: true }
      const cells: [Pos, number][] = []
      rect = build(spot, this.entry.axis, (x, y, z, s) => {
        if (isPortal(s)) cells.push([[x, y, z], s])
        else this.w.put(x, y, z, s)
      })
      this.w.fill(cells.map(([c]) => c), cells[0][1])
    }
    return { ...comeOut(this.w, rect, this.entry, body), rect, made }
  }
}

/** 从这扇门的哪里出来 */
export function comeOut(w: Pick<ArrivalWorld, 'boxes'>, rect: PortalRect, entry: Entry, body: Body): { pos: Vec; turn: number } {
  const { pos, turn } = leaveAt(rect, entry.axis, entry.rel, body)
  return { pos: squeezeOut(pos, body, (r) => w.boxes(r)), turn }
}
