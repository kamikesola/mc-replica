import { MOTION_BLOCKING } from '../weather/precipitation'
import { BLOCK_BY_NAME, BLOCK_OF, BlockType, FLUIDS, FluidKind, NAME_BY_STATE, stateOf } from './blocks'
import { isSolidBlock } from './plants'
import { inTag } from './worldgen/feature/tags'

/**
 * 下界传送门（v28，移植自原版 1.21.4 的 PortalShape / PortalForcer / NetherPortalBlock）：只有规则，不碰画面和存档。
 *
 *   1. 门框：黑曜石围出 2×3 到 21×21 的空洞（四个角不用），里面点一把火就填满传送门方块（findPortal / fill）
 *   2. 拆了门框，里面的传送门方块跟着没（portalHolds）
 *   3. 走进去：坐标 ÷8（去下界）或 ×8（回主世界），高度不变；附近有门就用最近的（nearest），没有就造一座（placeFor / build）
 *   4. 从门的哪个位置进去，就从那边门的同一个位置出来（enterAt / leaveAt）
 *
 * tests/portals28.test.ts 逐条对照原版。
 */
export type Axis = 'x' | 'z'
export interface PortalWorld {
  /** 没加载的返回 null，当空气看 */
  get(x: number, y: number, z: number): number | null
  minY: number
  /** 最高能放方块的 y（含） */
  maxY: number
}
type Get = Pick<PortalWorld, 'get'> & { minY?: number }
export type Pos = [number, number, number]
type Put = (x: number, y: number, z: number, s: number) => void

const OBSIDIAN = BLOCK_BY_NAME['minecraft:obsidian']
const PORTAL = BLOCK_BY_NAME['minecraft:nether_portal']
const AIR = BlockType.air

export const PORTAL_STATE: Record<Axis, number> = { x: stateOf(PORTAL, { axis: 'x' }), z: stateOf(PORTAL, { axis: 'z' }) }
export const isPortal = (s: number | null): boolean => s !== null && BLOCK_OF[s] === PORTAL
export const portalAxis = (s: number): Axis => (s === PORTAL_STATE.z ? 'z' : 'x')

/** 主世界和下界之间的比例（原版 dimension_type 的 coordinate_scale：下界 8、别的 1） */
export const SCALE = 8
/** 找现成的门：下界找周围 16 格，主世界 128 格（都是正方形，不看高度） */
export const searchRadius = (toNether: boolean): number => (toNether ? 16 : 128)
/** 站在门里多少 tick 才走（原版游戏规则 playersNetherPortalDefaultDelay / CreativeDelay） */
export const PORTAL_DELAY = { survival: 80, creative: 0 }
/** 走完以后多久不能再走：玩家 10 tick，别的 300 */
export const PORTAL_COOLDOWN = { player: 10, other: 300 }

/** 去那边对应的坐标（原版 getPortalDestination 里乘的比例，夹在世界边界里） */
export function scaled(x: number, z: number, toNether: boolean): [number, number] {
  const k = toNether ? 1 / SCALE : SCALE
  const clamp = (v: number) => Math.min(29999983, Math.max(-29999983, v))
  return [Math.floor(clamp(x * k)), Math.floor(clamp(z * k))]
}

// ------------------------------------------------------------------ 门框（PortalShape）

const MAX = 21
const at = (w: Get, x: number, y: number, z: number) => w.get(x, y, z) ?? AIR
const isFrame = (s: number) => BLOCK_OF[s] === OBSIDIAN
/** 门框里允许有的东西：空气、火、已经有的传送门 */
const isHole = (s: number) => s === AIR || BLOCK_OF[s] === PORTAL || inTag(NAME_BY_STATE[s], 'minecraft:fire')

export interface PortalFrame {
  axis: Axis
  /** 左下角的洞；宽往 (dx, dz) 方向数 */
  x: number
  y: number
  z: number
  dx: number
  dz: number
  width: number
  height: number
  /** 里面已经有几格传送门 */
  filled: number
}

/** (x, y, z) 这个洞外面是不是一圈完整的门框（原版 PortalShape.findAnyShape）；不是返回 null */
export function findFrame(w: Get, x: number, y: number, z: number, axis: Axis): PortalFrame | null {
  // “右边”：X 轴的门朝西，Z 轴的朝南
  const dx = axis === 'x' ? -1 : 0
  const dz = axis === 'x' ? 0 : 1
  const hole = (x: number, y: number, z: number) => isHole(at(w, x, y, z))
  const frame = (x: number, y: number, z: number) => isFrame(at(w, x, y, z))
  // 往下找到底
  const lowest = Math.max(w.minY ?? -64, y - MAX)
  while (y > lowest && hole(x, y - 1, z)) y--
  /** 往一边数几格碰到门框：路上每一格都得是空的、脚下都得是门框 */
  const reach = (x: number, z: number, sign: number): number => {
    for (let i = 0; i <= MAX; i++) {
      const px = x + dx * sign * i
      const pz = z + dz * sign * i
      if (!hole(px, y, pz)) return frame(px, y, pz) ? i : 0
      if (!frame(px, y - 1, pz)) return 0
    }
    return 0
  }
  const left = reach(x, z, -1) - 1
  if (left < 0) return null
  x -= dx * left
  z -= dz * left
  const width = reach(x, z, 1)
  if (width < 2 || width > MAX) return null
  // 往上数高度：两边是门框、里面全空
  let height = 0
  let filled = 0
  rows: for (; height < MAX; height++) {
    const py = y + height
    if (!frame(x - dx, py, z - dz) || !frame(x + dx * width, py, z + dz * width)) break
    let n = 0
    for (let i = 0; i < width; i++) {
      const s = at(w, x + dx * i, py, z + dz * i)
      if (!isHole(s)) break rows
      if (BLOCK_OF[s] === PORTAL) n++
    }
    filled += n
  }
  if (height < 3) return null
  for (let i = 0; i < width; i++) if (!frame(x + dx * i, y + height, z + dz * i)) return null
  return { axis, x, y, z, dx, dz, width, height, filled }
}

/** 能点着的门框（完整、里面一格传送门都没有）：先试给的方向，再试另一个 */
export function findPortal(w: Get, x: number, y: number, z: number, axis: Axis = 'x'): PortalFrame | null {
  for (const a of axis === 'x' ? (['x', 'z'] as const) : (['z', 'x'] as const)) {
    const f = findFrame(w, x, y, z, a)
    if (f && f.filled === 0) return f
  }
  return null
}

/** 洞里的每一格 */
export function* cellsOf(f: PortalFrame): Generator<Pos> {
  for (let j = 0; j < f.height; j++) for (let i = 0; i < f.width; i++) yield [f.x + f.dx * i, f.y + j, f.z + f.dz * i]
}

/** 填满（原版 createPortalBlocks） */
export function fill(f: PortalFrame, put: Put): void {
  for (const [x, y, z] of cellsOf(f)) put(x, y, z, PORTAL_STATE[f.axis])
}

/**
 * 旁边一格变了，这格传送门还在不在（原版 NetherPortalBlock.updateShape）：
 * 变的是门的正面背面、或者旁边还是传送门，不用管；否则重新数一遍门框
 */
export function portalHolds(w: Get, x: number, y: number, z: number, s: number, from: 'x' | 'y' | 'z', n: number): boolean {
  const axis = portalAxis(s)
  if ((from !== axis && from !== 'y') || BLOCK_OF[n] === PORTAL) return true
  const f = findFrame(w, x, y, z, axis)
  return !!f && f.filled === f.width * f.height
}

/** 能不能在这一格点火来开门（原版 BaseFireBlock.isPortal）：挨着黑曜石，而且外面是完整的门框 */
export function lightable(w: Get, x: number, y: number, z: number, facing: Axis): boolean {
  if (![[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]].some(([a, b, c]) => isFrame(at(w, x + a, y + b, z + c)))) return false
  // 人朝着哪边，就先试和视线垂直的门
  return findPortal(w, x, y, z, facing === 'x' ? 'z' : 'x') !== null
}

// ------------------------------------------------------------------ 找门、造门（PortalForcer）

/** 一扇门：最小的角、宽（沿着 axis）、高 */
export interface PortalRect {
  x: number
  y: number
  z: number
  axis: Axis
  width: number
  height: number
}

/** 最近的传送门方块（原版 findClosestPortalPosition）：正方形范围里直线距离最近的，一样近的选低的 */
export function nearest(list: Iterable<Pos>, x: number, y: number, z: number, radius: number): Pos | null {
  let best: Pos | null = null
  let bd = Infinity
  for (const p of list) {
    if (Math.abs(p[0] - x) > radius || Math.abs(p[2] - z) > radius) continue
    const d = (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2
    if (d < bd || (d === bd && best && p[1] < best[1])) {
      bd = d
      best = p
    }
  }
  return best
}

/** 从一格传送门找整扇门（原版 BlockUtil.getLargestRectangleAround）：同样状态、包含这一行的最大矩形 */
export function rectangleAt(w: PortalWorld, x: number, y: number, z: number): PortalRect | null {
  const s = w.get(x, y, z)
  if (!isPortal(s)) return null
  const axis = portalAxis(s!)
  const ax = axis === 'x' ? 1 : 0
  const az = 1 - ax
  /** 从 (第 i 列, 第 j 行) 往 (di, dj) 走，最多走几格还是同一种 */
  const run = (i: number, di: number, dj: number, max: number) => {
    let n = 0
    while (n < max && w.get(x + ax * (i + di * (n + 1)), y + dj * (n + 1), z + az * (i + di * (n + 1))) === s) n++
    return n
  }
  const left = run(0, -1, 0, MAX)
  const right = run(0, 1, 0, MAX)
  // 每一列往下、往上能到哪（不会超过靠里那一列）
  const cols: { down: number; up: number }[] = []
  cols[left] = { down: run(0, 0, -1, MAX), up: run(0, 0, 1, MAX) }
  for (let k = 1; k <= left; k++) cols[left - k] = { down: run(-k, 0, -1, cols[left - k + 1].down), up: run(-k, 0, 1, cols[left - k + 1].up) }
  for (let k = 1; k <= right; k++) cols[left + k] = { down: run(k, 0, -1, cols[left + k - 1].down), up: run(k, 0, 1, cols[left + k - 1].up) }
  const down = cols[left].down
  let best = { i: 0, j: 0, width: 0, height: 0 }
  // 从中间那一行往下，每一行当底边，算柱状图里最大的矩形
  for (let j = down; j >= 0; j--) {
    const heights = cols.map((c) => (j >= down - c.down && j <= down + c.up ? down + c.up + 1 - j : 0))
    const r = largest(heights)
    if (r.width * r.height > best.width * best.height) best = { i: r.from, j, width: r.width, height: r.height }
  }
  return { x: x + ax * (best.i - left), y: y + best.j - down, z: z + az * (best.i - left), axis, width: best.width, height: best.height }
}

/** 柱状图里最大的矩形（单调栈；一样大的取先找到的，和原版 getMaxRectangleLocation 一致） */
function largest(h: number[]): { from: number; width: number; height: number } {
  let best = { from: 0, width: 0, height: 0 }
  const stack = [0]
  for (let i = 1; i <= h.length; i++) {
    const cur = i === h.length ? 0 : h[i]
    while (stack.length) {
      const top = h[stack[stack.length - 1]]
      if (cur >= top) {
        stack.push(i)
        break
      }
      stack.pop()
      const from = stack.length ? stack[stack.length - 1] + 1 : 0
      if (top * (i - from) > best.height * best.width) best = { from, width: i - from, height: top }
    }
    if (!stack.length) stack.push(i)
  }
  return best
}

/** 造门时可以占掉的格子：能被替换、没有液体 */
const free = (s: number) => s === AIR || (inTag(NAME_BY_STATE[s], 'minecraft:replaceable') && FLUIDS[s].kind === FluidKind.none)

/** 造门的地方要用到的方块往外多少格（要先等这些区块加载好） */
export const BUILD_REACH = 18

/**
 * 给新门找地方（原版 PortalForcer.createPortal 的前半）：周围 33×33 列由近到远地看，每列从上往下找
 * “脚下 4 格宽是实的、上面 4 高是空的”；前后各多一排也空着的最好，找到最近的那个；都没有就硬造一个（带平台）。
 * ceiling：最高造到哪（下界的基岩顶下面：minY + 127）
 */
export function placeFor(w: PortalWorld, x: number, y: number, z: number, axis: Axis, ceiling = w.maxY): { x: number; y: number; z: number; platform: boolean } | null {
  const dx = axis === 'x' ? 1 : 0
  const dz = 1 - dx
  // 垂直于门的方向（原版 Direction.getClockWise：东 → 南，南 → 西）
  const nx = axis === 'x' ? 0 : -1
  const nz = axis === 'x' ? 1 : 0
  const top = Math.min(w.maxY, ceiling)
  const host = (x: number, y: number, z: number, off: number): boolean => {
    for (let i = -1; i < 3; i++)
      for (let j = -1; j < 4; j++) {
        const s = at(w, x + dx * i + nx * off, y + j, z + dz * i + nz * off)
        if (j < 0 ? !isSolidBlock(s) : !free(s)) return false
      }
    return true
  }
  let best: Pos | null = null
  let bestD = -1
  let spare: Pos | null = null
  let spareD = -1
  for (const [cx, cz] of spiral(x, z, 16)) {
    let py = Math.min(top, surface(w, cx, cz))
    for (; py >= w.minY; py--) {
      if (!free(at(w, cx, py, cz))) continue
      const from = py
      while (py > w.minY && free(at(w, cx, py - 1, cz))) py--
      if (py + 4 > top) continue
      const room = from - py
      if (room > 0 && room < 3) continue
      if (!host(cx, py, cz, 0)) continue
      const d = (cx - x) ** 2 + (py - y) ** 2 + (cz - z) ** 2
      if (host(cx, py, cz, -1) && host(cx, py, cz, 1) && (bestD === -1 || bestD > d)) {
        bestD = d
        best = [cx, py, cz]
      }
      if (bestD === -1 && (spareD === -1 || spareD > d)) {
        spareD = d
        spare = [cx, py, cz]
      }
    }
  }
  const p = best ?? spare
  if (p) return { x: p[0], y: p[1], z: p[2], platform: false }
  const low = Math.max(w.minY + 1, 70)
  const high = top - 9
  if (high < low) return null
  return { x: x - dx, y: Math.min(high, Math.max(low, y)), z: z - dz, platform: true }
}

/** 造门（原版 createPortal 的后半）：要平台的先铺平台、清出地方，再放门框和传送门 */
export function build(at: { x: number; y: number; z: number; platform: boolean }, axis: Axis, put: Put): PortalRect {
  const dx = axis === 'x' ? 1 : 0
  const dz = 1 - dx
  const nx = axis === 'x' ? 0 : -1
  const nz = axis === 'x' ? 1 : 0
  const { x, y, z } = at
  if (at.platform) for (let k = -1; k < 2; k++) for (let i = 0; i < 2; i++) for (let j = -1; j < 3; j++) put(x + dx * i + nx * k, y + j, z + dz * i + nz * k, j < 0 ? OBSIDIAN : AIR)
  for (let i = -1; i < 3; i++) for (let j = -1; j < 4; j++) if (i === -1 || i === 2 || j === -1 || j === 3) put(x + dx * i, y + j, z + dz * i, OBSIDIAN)
  for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) put(x + dx * i, y + j, z + dz * i, PORTAL_STATE[axis])
  return { x, y, z, axis, width: 2, height: 3 }
}

/** 由近到远的一圈圈（原版 BlockPos.spiralAround(中心, 半径, 东, 南)） */
export function* spiral(x: number, z: number, radius: number): Generator<[number, number]> {
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]]
  yield [x, z]
  let leg = 0
  for (let len = 1; ; leg++) {
    const [dx, dz] = dirs[leg % 4]
    // 最后一条边走完 2×radius 格就停
    const last = len > radius * 2
    for (let i = 0; i < (last ? radius * 2 : len); i++) yield [(x += dx), (z += dz)]
    if (last) return
    if (leg % 2 === 1) len++
  }
}

/** 这一列最高的挡路方块或者液体上面那一格（原版高度图 MOTION_BLOCKING） */
function surface(w: PortalWorld, x: number, z: number): number {
  for (let y = w.maxY; y >= w.minY; y--) if (MOTION_BLOCKING[at(w, x, y, z)]) return y + 1
  return w.minY
}

// ------------------------------------------------------------------ 从哪进、从哪出

interface Body {
  width: number
  height: number
}
type Vec = { x: number; y: number; z: number }

/**
 * 人在门里的相对位置（原版 PortalShape.getRelativePosition）：x 沿着门 0..1，y 高度 0..1，z 离门中间多远。
 * 生物和玩家（living）出来时总在门的正中间（原版 LivingEntity.getRelativePortalPosition 把 z 清零），掉落物保持原样
 */
export function enterAt(r: PortalRect, p: Vec, b: Body, living = true): Vec {
  const w = r.width - b.width
  const h = r.height - b.height
  const along = r.axis === 'x' ? p.x - r.x : p.z - r.z
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  return {
    x: w > 0 ? clamp((along - b.width / 2) / w) : 0.5,
    y: h > 0 ? clamp((p.y - r.y) / h) : 0,
    z: living ? 0 : r.axis === 'x' ? p.z - (r.z + 0.5) : p.x - (r.x + 0.5)
  }
}

/** 那边门的同一个位置，和人要转多少度（两扇门方向不一样时转 90°） */
export function leaveAt(r: PortalRect, from: Axis, rel: Vec, b: Body): { pos: Vec; turn: number } {
  const along = b.width / 2 + (r.width - b.width) * rel.x
  const y = r.y + (r.height - b.height) * rel.y
  const off = 0.5 + rel.z
  return {
    pos: r.axis === 'x' ? { x: r.x + along, y, z: r.z + off } : { x: r.x + off, y, z: r.z + along },
    turn: from === r.axis ? 0 : 90
  }
}

/** 一个方块的碰撞箱（世界坐标） */
export type Box = [number, number, number, number, number, number]

/**
 * 出来的地方要是卡在方块里，往旁边挪一点点（原版 findCollisionFreePosition）：
 * 左右各半个身子、往上 1 格的范围里，离原来最近的、站得下的位置；没有就算了
 */
export function squeezeOut(pos: Vec, b: Body, boxes: (region: Box) => Iterable<Box>): Vec {
  if (b.width > 4 || b.height > 4) return pos
  const half = b.height / 2
  const c = { x: pos.x, y: pos.y + half, z: pos.z }
  const e = 1e-6
  const range: Box = [c.x - b.width / 2 - e, c.y - e, c.z - b.width / 2 - e, c.x + b.width / 2 + e, c.y + 1 + e, c.z + b.width / 2 + e]
  const region: Box = [range[0] - b.width, range[1] - b.height, range[2] - b.width, range[3] + b.width, range[4] + b.height, range[5] + b.width]
  // 人缩成一个点，方块各边胀出半个身子
  const solid: Box[] = [...boxes(region)].map((o) => [o[0] - b.width / 2, o[1] - half, o[2] - b.width / 2, o[3] + b.width / 2, o[4] + half, o[5] + b.width / 2])
  const cuts = [0, 1, 2].map((i) => {
    const v = [range[i], range[i + 3]]
    for (const o of solid) for (const k of [o[i], o[i + 3]]) if (k > range[i] + 1e-7 && k < range[i + 3] - 1e-7) v.push(k)
    return [...new Set(v)].sort((a, b) => a - b)
  })
  let best: Vec | null = null
  let bd = Infinity
  for (let i = 0; i + 1 < cuts[0].length; i++)
    for (let j = 0; j + 1 < cuts[1].length; j++)
      for (let k = 0; k + 1 < cuts[2].length; k++) {
        const m = [(cuts[0][i] + cuts[0][i + 1]) / 2, (cuts[1][j] + cuts[1][j + 1]) / 2, (cuts[2][k] + cuts[2][k + 1]) / 2]
        if (solid.some((o) => m[0] > o[0] && m[0] < o[3] && m[1] > o[1] && m[1] < o[4] && m[2] > o[2] && m[2] < o[5])) continue
        const q = {
          x: Math.min(cuts[0][i + 1], Math.max(cuts[0][i], c.x)),
          y: Math.min(cuts[1][j + 1], Math.max(cuts[1][j], c.y)),
          z: Math.min(cuts[2][k + 1], Math.max(cuts[2][k], c.z))
        }
        const d = (q.x - c.x) ** 2 + (q.y - c.y) ** 2 + (q.z - c.z) ** 2
        if (d < bd) {
          bd = d
          best = q
        }
      }
  return best ? { x: best.x, y: best.y - half, z: best.z } : pos
}

// ------------------------------------------------------------------ 站在门里多久

/** 一个实体和传送门（原版 PortalProcessor + Entity.portalCooldown） */
export class PortalTimer {
  /** 刚走过来：还要多久才能再走。站在门里不出来的话一直是满的 */
  cooldown = 0
  /** 在门里站了多少 tick；走出来每 tick 减 4 */
  time = 0
  /** 从哪一格进去的 */
  entry: Pos | null = null
  /** 这一 tick 碰到门了没有 */
  inside = false

  constructor(readonly delay: number) {}

  /** 碰到了门的一格（原版 setAsInsidePortal，每 tick 移动完以后） */
  touch(x: number, y: number, z: number): void {
    if (this.cooldown > 0) {
      this.cooldown = this.delay
      return
    }
    if (!this.entry) this.time = 0
    if (!this.entry || !this.inside) this.entry = [x, y, z]
    this.inside = true
  }

  /** 每 tick 开头（原版 handlePortal）：要走了返回 true。wait：要站多久；able：骑着东西、死了不能走 */
  tick(wait: number, able = true): boolean {
    if (this.cooldown > 0) this.cooldown--
    if (!this.entry) return false
    if (this.inside) {
      this.inside = false
      if (!able || this.time++ < wait) return false
      this.cooldown = this.delay
      return true
    }
    this.time = Math.max(0, this.time - 4)
    if (this.time === 0) this.entry = null
    return false
  }
}

/**
 * v30：传送门自己会走出僵尸猪灵（原版 NetherPortalBlock.randomTick，只在主世界）：门的一格被随机刻挑中，
 * 难度 / 2000 的概率（简单 1、普通 2、困难 3；和平没有）→ 从这一格往下找到门底，底下能站就放在门的最下面一格。
 * nextInt 只抽一次。返回放在哪一格，不放返回 null。standable：这种方块上面能刷它吗
 */
export function portalSpawn(w: Get, x: number, y: number, z: number, difficulty: number, nextInt: (n: number) => number, standable: (s: number) => boolean): Pos | null {
  if (nextInt(2000) >= difficulty) return null
  while (isPortal(w.get(x, y, z))) y--
  const s = w.get(x, y, z)
  return s !== null && standable(s) ? [x, y + 1, z] : null
}
