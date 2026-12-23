import type { Vec3 } from '../control/physics'
import { fluidPush, moveEntity, slide, type MoverWorld, stuckIn } from './move'

/**
 * 点着的 TNT（v21，原版 PrimedTnt，1.21.4）。
 *
 * TNT 被点着以后方块就没了，变成一个会掉、会滚、会被水冲走的实体，80 tick（4 秒）以后炸开，4 级，比苦力怕（3 级）大。
 * 每 tick：重力 0.04 → 走一步 → 速度 × 0.98，在地上再 × 0.7 → 引线 −1，到 0 就炸 → 没炸的话被水推一下。
 * 轨迹用原版服务端对照过（tests/fixtures/fishing21.json 的 tnt）。
 *
 * 被别的爆炸炸到的 TNT 方块也会点着，引线短得多（10..29 tick），所以一堆 TNT 是一个接一个响的。
 */

export const TNT_FUSE = 80
export const TNT_POWER = 4
export const TNT_SIZE = { width: 0.98, height: Math.fround(0.98) }
const f32 = Math.fround

/** 被别的爆炸引燃时的引线（原版 TntBlock.wasExploded） */
export const chainFuse = (random: () => number = Math.random): number => Math.floor(random() * (TNT_FUSE / 4)) + TNT_FUSE / 8

export class PrimedTnt {
  pos: Vec3
  prevPos: Vec3
  velocity: Vec3
  onGround = false
  removed = false
  private stuck: Vec3 | null = null

  /** (x, y, z) 是底面中心；velocity 不写就是刚点着时往随便一个方向轻轻一跳 */
  constructor(
    x: number,
    y: number,
    z: number,
    public fuse = TNT_FUSE,
    velocity?: Vec3,
    /** 谁点的：死亡信息用 */
    readonly byPlayer = false
  ) {
    this.pos = { x, y, z }
    this.prevPos = { x, y, z }
    const a = Math.random() * 6.2831854820251465
    this.velocity = velocity ? { ...velocity } : { x: -Math.sin(a) * 0.02, y: f32(0.2), z: -Math.cos(a) * 0.02 }
  }

  /** 炸开的中心：比底面高 1/16 个身高 */
  get center(): Vec3 {
    return { x: this.pos.x, y: this.pos.y + TNT_SIZE.height * 0.0625, z: this.pos.z }
  }

  /** 返回 true：这一 tick 炸了 */
  tick(w: MoverWorld): boolean {
    this.prevPos = { ...this.pos }
    const v = this.velocity
    v.y -= 0.04
    moveEntity(this, TNT_SIZE, w, this.stuck)
    this.stuck = stuckIn(this.pos, TNT_SIZE, w)
    slide(this, TNT_SIZE, w)
    v.x *= 0.98
    v.y *= 0.98
    v.z *= 0.98
    if (this.onGround) {
      v.x *= 0.7
      v.y *= -0.5
      v.z *= 0.7
    }
    if (--this.fuse <= 0) {
      this.removed = true
      return true
    }
    fluidPush(this, TNT_SIZE, w)
    return false
  }

  /** 画的时候一闪一闪：每 5 tick 换一次（原版 TntRenderer：fuse / 5 是偶数时是白的） */
  get white(): boolean {
    return Math.floor(this.fuse / 5) % 2 === 0
  }

  /** 快炸的时候鼓起来（最后 10 tick，原版 1 + (1 − 剩下的 / 10)⁴ × 0.3） */
  swell(t: number): number {
    const f = this.fuse - t + 1
    if (f >= 10) return 1
    const g = Math.min(Math.max(1 - f / 10, 0), 1)
    return 1 + g * g * g * g * 0.3
  }
}
