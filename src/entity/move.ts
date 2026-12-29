import { AABB, collide, type ShapeFn, type Vec3 } from '../control/physics'
import { fluidFlow, fluidHeight } from '../control/movement'
import { frictionOf, honeySlide, speedFactor } from '../control/ground'
import { BLOCK_OF, FLUIDS, FluidKind, NAME_BY_BLOCK } from '../terrain/blocks'
import type { PushBody } from '../terrain/piston'

/**
 * 不是活物的东西（经验球、掉落物、点着的 TNT、浮标）怎么在世界里移动（v21，原版 Entity.move 里它们用得到的部分）。
 *
 * 玩家和生物走的是 control/movement.ts，那边多了抬步、潜行、爬梯子；这里只有：
 *   撞到方块就停 → 踩着粘液块弹起来 → 灵魂沙、蜂蜜块上走得慢 → 在水里、岩浆里被水流推着走
 */

const f32 = Math.fround

/** 会动的东西 */
export interface Mover {
  pos: Vec3
  velocity: Vec3
  onGround: boolean
}

export interface MoverWorld {
  /** v28：下界：岩浆流得快，冲得也快（原版 ultrawarm） */
  readonly hot?: boolean
  shape: ShapeFn
  block(x: number, y: number, z: number): number
}

/** 原版 EntityDimensions.makeBoundingBox：半宽是 float（0.98 的一半是 0.49000000953…） */
export const bodyBox = (p: Vec3, { width, height }: MoverSize): AABB => {
  const h = f32(f32(width) / 2)
  return new AABB(p.x - h, p.y, p.z - h, p.x + h, p.y + f32(height), p.z + h)
}

const nameAt = (w: Pick<MoverWorld, 'block'>, p: Vec3, dy: number) => NAME_BY_BLOCK[BLOCK_OF[w.block(Math.floor(p.x), Math.floor(p.y - dy), Math.floor(p.z))]]

/** 大小；below：往下多远那一格算“脚下”（原版 getBlockPosBelowThatAffectsMyMovement：掉落物、经验球 0.999999，别的 0.500001） */
export interface MoverSize {
  width: number
  height: number
  below?: number
}

/** 脚下的方块滑不滑（原版 Block.friction） */
export const frictionUnder = (w: MoverWorld, p: Vec3, below = 0.500001): number => frictionOf(w.block(Math.floor(p.x), Math.floor(p.y - below), Math.floor(p.z)))

/**
 * 按速度走一步（原版 Entity.move）。stuck：蜘蛛网之类让这一步变小多少（走完速度清零）。
 * 返回水平方向有没有撞到东西
 */
export function moveEntity(e: Mover, size: MoverSize, w: MoverWorld, stuck: Vec3 | null = null): boolean {
  const v = e.velocity
  let d: Vec3 = v
  if (stuck) {
    d = { x: v.x * stuck.x, y: v.y * stuck.y, z: v.z * stuck.z }
    v.x = v.y = v.z = 0
  }
  return moveBy(e, size, w, d)
}

/**
 * 走 d 这么远，撞到东西停下，速度跟着变（原版 Entity.move 去掉卡在蜘蛛网里的部分）。
 * 自己走的时候 d 就是速度；被活塞推的时候（v24）d 是推多远，和速度没关系。step：能迈上多高（生物、玩家 0.6）；
 * solid：另外还有哪些挡路的（v38：船被生物、矿车、别的船挡住）
 */
export function moveBy(e: Mover, size: MoverSize, w: MoverWorld, d: Vec3, step = 0, solid?: readonly AABB[]): boolean {
  const { pos: p, velocity: v } = e
  const m = collide(bodyBox(p, size), d, w.shape, step, e.onGround, solid)
  // 被挡住、剩下的又太短（长度² ≤ 1e-7）就干脆不动，所以贴地滑到最后会一下停住
  const moved = m.x * m.x + m.y * m.y + m.z * m.z
  if (moved > 1e-7 || d.x * d.x + d.y * d.y + d.z * d.z - moved < 1e-7) {
    p.x += m.x
    p.y += m.y
    p.z += m.z
  }
  const hitX = Math.abs(m.x - d.x) > 1e-5
  const hitZ = Math.abs(m.z - d.z) > 1e-5
  const hitY = m.y !== d.y
  e.onGround = hitY && d.y < 0
  if (hitX) v.x = 0
  if (hitZ) v.z = 0
  const under = nameAt(w, p, 0.2)
  if (hitY) {
    // 落地、撞头：竖直速度清零；粘液块、床把它弹回去（不是生物的 × 0.8）
    const back = under === 'minecraft:slime_block' ? 1 : /_bed$/.test(under) ? 0.66 : 0
    v.y = back && v.y < 0 ? -v.y * back * 0.8 : 0
  }
  sticky(e, w)
  // 灵魂沙、蜂蜜块上走得慢（原版 getBlockSpeedFactor）
  const at = (dy: number) => w.block(Math.floor(p.x), Math.floor(p.y - dy), Math.floor(p.z))
  const k = speedFactor(at(0), at(f32(size.below ?? 0.500001)))
  v.x *= k
  v.z *= k
  return hitX || hitZ
}

/** 踩在粘液块上、弹得很低的时候粘一下（原版 SlimeBlock.stepOn） */
export function sticky(e: Mover, w: Pick<MoverWorld, 'block'>): void {
  if (!e.onGround || nameAt(w, e.pos, 0.2) !== 'minecraft:slime_block') return
  const v = e.velocity
  const y = Math.abs(v.y)
  if (y >= 0.1) return
  v.x *= 0.4 + y * 0.2
  v.z *= 0.4 + y * 0.2
}

/** 能被活塞推的（v24） */
export const pushBody = (key: object, e: Mover, size: MoverSize, w: MoverWorld, step = 0): PushBody => ({
  key,
  box: () => bodyBox(e.pos, size),
  get velocity() {
    return e.velocity
  },
  get onGround() {
    return e.onGround
  },
  move: (x: number, y: number, z: number) => {
    moveBy(e, size, w, { x, y, z }, step)
    slide(e, size, w)
  },
  /** 站在哪一格上（原版 checkSupportingBlock：脚底薄薄一层碰到的方块里，中心离得最近的） */
  standsOn: (x: number, y: number, z: number) => {
    const b = bodyBox(e.pos, size)
    const feet = new AABB(b.minX, b.minY - 1e-6, b.minZ, b.maxX, b.minY, b.maxZ)
    let best = ''
    let bestD = Infinity
    for (let yy = Math.floor(feet.minY) - 1; yy <= Math.floor(feet.maxY); yy++)
      for (let zz = Math.floor(feet.minZ) - 1; zz <= Math.floor(feet.maxZ) + 1; zz++)
        for (let xx = Math.floor(feet.minX) - 1; xx <= Math.floor(feet.maxX) + 1; xx++) {
          if (!w.shape(xx, yy, zz).some((s) => s.move(xx, yy, zz).intersects(feet))) continue
          const d = (xx + 0.5 - e.pos.x) ** 2 + (yy + 0.5 - e.pos.y) ** 2 + (zz + 0.5 - e.pos.z) ** 2
          if (d < bestD) {
            bestD = d
            best = `${xx},${yy},${zz}`
          }
        }
    return best === `${x},${y},${z}`
  }
})

/** 贴着蜂蜜块往下滑（v24）；返回 true 就是在滑 */
export const slide = (e: Mover, size: MoverSize, w: MoverWorld): boolean => honeySlide(e.pos, e.velocity, e.onGround, size.width, size.height, (x, y, z) => w.block(x, y, z))

const STUCK: Record<string, Vec3> = {
  'minecraft:cobweb': { x: 0.25, y: f32(0.05), z: 0.25 },
  'minecraft:powder_snow': { x: f32(0.9), y: 1.5, z: f32(0.9) }
}

/** 碰到蜘蛛网、细雪：下一步变小多少（原版 makeStuckInBlock） */
export function stuckIn(p: Vec3, size: MoverSize, w: MoverWorld): Vec3 | null {
  const b = bodyBox(p, size).deflate(1e-5)
  for (let x = Math.floor(b.minX); x <= Math.floor(b.maxX); x++)
    for (let y = Math.floor(b.minY); y <= Math.floor(b.maxY); y++)
      for (let z = Math.floor(b.minZ); z <= Math.floor(b.maxZ); z++) {
        const s = STUCK[NAME_BY_BLOCK[BLOCK_OF[w.block(x, y, z)]]]
        if (s) return s
      }
  return null
}

/**
 * 水流、岩浆流推着走，返回泡了多深（原版 updateInWaterStateAndDoFluidPushing）：
 * 碰撞箱缩小一点，碰到的每格流体的方向取平均，水 × 0.014、岩浆 × 0.0023 加到速度上
 */
export function fluidPush(e: { pos: Vec3; velocity: Vec3 }, size: MoverSize, w: Pick<MoverWorld, 'block' | 'hot'>): { water: number; lava: number } {
  const bb = bodyBox(e.pos, size).deflate(0.001)
  const out = { water: 0, lava: 0 }
  for (const kind of [FluidKind.water, FluidKind.lava] as const) {
    let depth = 0
    let fx = 0
    let fy = 0
    let fz = 0
    let n = 0
    for (let x = Math.floor(bb.minX); x < Math.ceil(bb.maxX); x++)
      for (let y = Math.floor(bb.minY); y < Math.ceil(bb.maxY); y++)
        for (let z = Math.floor(bb.minZ); z < Math.ceil(bb.maxZ); z++) {
          if (FLUIDS[w.block(x, y, z)].kind !== kind) continue
          const top = f32(y + fluidHeight(w, x, y, z, kind))
          if (top < bb.minY) continue
          depth = Math.max(depth, top - bb.minY)
          const f = fluidFlow(w, x, y, z, kind)
          const k = depth < 0.4 ? depth : 1
          fx += f.x * k
          fy += f.y * k
          fz += f.z * k
          n++
        }
    const l = Math.hypot(fx, fy, fz)
    if (l / Math.max(1, n) >= 1e-5) {
      const scale = kind === FluidKind.water ? 0.014 : w.hot ? 0.007 : 0.0023333333333333335
      // 不是玩家的话，方向归一化（玩家取平均）
      fx = (fx / l) * scale
      fy = (fy / l) * scale
      fz = (fz / l) * scale
      const v = e.velocity
      if (Math.abs(v.x) < 0.003 && Math.abs(v.z) < 0.003 && scale < 0.0045) {
        fx = (fx / scale) * 0.0045
        fy = (fy / scale) * 0.0045
        fz = (fz / scale) * 0.0045
      }
      v.x += fx
      v.y += fy
      v.z += fz
    }
    if (kind === FluidKind.water) out.water = depth
    else out.lava = depth
  }
  return out
}

/** 卡在方块里：四面和上面，往最近的、没被整块堵住的那边挤（原版 moveTowardsClosestSpace） */
export function pushOut(p: Vec3, v: Vec3, b: AABB, w: Pick<MoverWorld, 'shape'> & { random(): number }): void {
  const y = (b.minY + b.maxY) / 2
  const [bx, by, bz] = [Math.floor(p.x), Math.floor(y), Math.floor(p.z)]
  const [fx, fy, fz] = [p.x - bx, y - by, p.z - bz]
  const full = (x: number, yy: number, z: number) => w.shape(x, yy, z).some((s) => s.minX <= 0 && s.minY <= 0 && s.minZ <= 0 && s.maxX >= 1 && s.maxY >= 1 && s.maxZ >= 1)
  let best: [number, number, number] = [0, 1, 0]
  let bd = Infinity
  for (const [d, dir] of [
    [fz, [0, 0, -1]],
    [1 - fz, [0, 0, 1]],
    [fx, [-1, 0, 0]],
    [1 - fx, [1, 0, 0]],
    [1 - fy, [0, 1, 0]]
  ] as [number, [number, number, number]][]) {
    if (d < bd && !full(bx + dir[0], by + dir[1], bz + dir[2])) {
      bd = d
      best = dir
    }
  }
  const s = w.random() * 0.2 + 0.1
  v.x = best[0] ? best[0] * s : v.x * 0.75
  v.y = best[1] ? best[1] * s : v.y * 0.75
  v.z = best[2] ? best[2] * s : v.z * 0.75
}
