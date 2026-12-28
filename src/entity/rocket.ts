import { AABB, collide, type ShapeFn, type Vec3 } from '../control/physics'
import type { ItemStack } from '../items/items'
import { boxContains, clipBlocks, segmentBox } from './clip'
import type { ThrownTarget } from './thrown'

/**
 * 烟花火箭（v36，原版 FireworkRocketEntity，1.21.4）。两种用法：
 *
 *   滑翔的时候用    跟着人飞，每 tick 把他的速度往“看的方向 × 1.5”拉一半，所以能一直往上飞
 *   对着方块用      放在那里，自己往上蹿：水平 × 1.15、竖直 +0.04
 * 都是飞完 10 ×（1 + 几级）+ 0..11 tick 就没了。带烟火之星的（会炸、会伤人）还没做。
 *
 * 和原版对过：tests/fixtures/city36.json 的 rocket、glide。
 */

const f32 = Math.fround

export interface RocketWorld {
  shape: ShapeFn
  targets(): ThrownTarget[]
}

/** 几级：火药放了几个（1..3）；没写是 1 */
export const flightOf = (st: ItemStack): number => st.flight ?? 1

/** 能飞多少 tick */
export const lifetime = (flight: number, nextInt: (n: number) => number): number => 10 * (1 + flight) + nextInt(6) + nextInt(7)

/** 滑翔的人被烟花推一下以后的速度 */
export const boost = (v: Vec3, look: Vec3): Vec3 => ({
  x: v.x + look.x * 0.1 + (look.x * 1.5 - v.x) * 0.5,
  y: v.y + look.y * 0.1 + (look.y * 1.5 - v.y) * 0.5,
  z: v.z + look.z * 0.1 + (look.z * 1.5 - v.z) * 0.5
})

export class Rocket {
  readonly kind = 'firework_rocket'
  prevPos: Vec3
  velocity: Vec3
  age = 0
  removed = false
  private hitWall = false

  constructor(
    public pos: Vec3,
    readonly life: number,
    /** 从弩里射出来的：不加速，直着飞 */
    readonly aimed: Vec3 | null = null,
    random: () => number = Math.random
  ) {
    this.prevPos = { ...pos }
    const tri = () => 0.002297 * (random() - random())
    this.velocity = aimed ? { ...aimed } : { x: tri(), y: 0.05, z: tri() }
  }

  tick(w: RocketWorld): void {
    this.prevPos = { ...this.pos }
    const v = this.velocity
    if (!this.aimed) {
      const k = this.hitWall ? 1 : 1.15
      v.x *= k
      v.y += 0.04
      v.z *= k
    }
    const from = this.pos
    const to = { x: from.x + v.x, y: from.y + v.y, z: from.z + v.z }
    const wall = clipBlocks(w.shape, from, to)
    const end = wall ?? to
    const hit = w.targets().some((t) => {
      const box = (t.box ?? AABB.body(t.pos, t.width, t.height)).inflate(0.3, 0.3, 0.3)
      return boxContains(box, from) || segmentBox(from, end.x - from.x, end.y - from.y, end.z - from.z, box) !== null
    })
    const d = collide(AABB.body(from, 0.25, 0.25), v, w.shape, 0, false)
    this.pos = { x: from.x + d.x, y: from.y + d.y, z: from.z + d.z }
    this.hitWall = Math.abs(d.x - v.x) > 1e-5 || Math.abs(d.z - v.z) > 1e-5
    if (hit) this.removed = true
    if (++this.age > this.life) this.removed = true
  }

  /** 没飞的时间按 float 算亮度这些用不到；画的时候朝着飞的方向 */
  get heading(): { yaw: number; pitch: number } {
    const v = this.velocity
    return { yaw: f32(Math.atan2(v.x, v.z)), pitch: f32(Math.atan2(v.y, Math.hypot(v.x, v.z))) }
  }
}
