import type { Vec3 } from '../control/physics'
import { atan2 } from '../terrain/worldgen/math/Mth'

/**
 * 扔出去的末影之眼（v34，原版 EyeOfEnder，1.21.4）：往最近的要塞飞，看它往哪飞就知道要塞在哪边。
 *
 * 离得远（12 格以外）：往那个方向飞 12 格、升高 8 格，停在那里等着。离得近：直接飞过去——要塞在地下，所以会往下钻。
 * 不撞方块。飞 80 tick 以后掉下来，五次里有一次碎掉。
 */
const f32 = Math.fround
const lerp = (t: number, a: number, b: number) => a + t * (b - a)
export const EYE_LIFE = 80

export class EnderEye {
  readonly item = 'minecraft:ender_eye'
  // 画的时候和扔出去的东西一样（ThrownRenderer）；原版画它不管周围多黑，都是最亮的
  readonly kind = 'ender_eye'
  readonly stack = { item: this.item, count: 1 }
  readonly isFire = true
  pos: Vec3
  prevPos: Vec3
  velocity: Vec3 = { x: 0, y: 0, z: 0 }
  private target: Vec3 = { x: 0, y: 0, z: 0 }
  life = 0
  /** 时间到了：掉下来，还是碎了 */
  done: 'drop' | 'shatter' | null = null

  constructor(
    x: number,
    y: number,
    z: number,
    /** 会不会碎（原版 nextInt(5) > 0 就留得下） */
    readonly survives = Math.floor(Math.random() * 5) > 0
  ) {
    this.pos = { x, y, z }
    this.prevPos = { x, y, z }
  }

  /** 往哪飞（方块坐标） */
  aim(to: Vec3): void {
    const dx = to.x - this.pos.x
    const dz = to.z - this.pos.z
    const d = Math.sqrt(dx * dx + dz * dz)
    this.target = d > 12 ? { x: this.pos.x + (dx / d) * 12, y: this.pos.y + 8, z: this.pos.z + (dz / d) * 12 } : { ...to }
  }

  tick(): void {
    if (this.done) return
    const { pos, velocity: v } = this
    this.prevPos = { ...pos }
    const [x, y, z] = [pos.x + v.x, pos.y + v.y, pos.z + v.z]
    const [dx, dz] = [this.target.x - x, this.target.z - z]
    const left = f32(Math.sqrt(dx * dx + dz * dz))
    const way = f32(atan2(dz, dx))
    let speed = lerp(0.0025, Math.sqrt(v.x * v.x + v.z * v.z), left)
    let rise = v.y
    if (left < 1) {
      speed *= 0.8
      rise *= 0.8
    }
    const up = pos.y < this.target.y ? 1 : -1
    this.velocity = { x: Math.cos(way) * speed, y: rise + (up - rise) * f32(0.015), z: Math.sin(way) * speed }
    this.pos = { x, y, z }
    if (++this.life > EYE_LIFE) this.done = this.survives ? 'drop' : 'shatter'
  }
}
