import type { Vec3 } from '../control/physics'
import { atan2, wrapDegrees } from '../terrain/worldgen/math/Mth'

/**
 * 玩家的身子（v33）：第三人称、背包里的人像要知道身子朝哪、腿走到哪一步、手挥到哪。只是样子，不影响别的。
 *
 * 照原版 LivingEntity：
 *   身子  往走的方向转，每 tick 转差距的 30%；倒着走时屁股朝着走的方向；挥手时对准看的方向。
 *         和头最多差 50°，头再转就把身子带过去（tickHeadTurn）
 *   腿    走得越快摆得越大（calculateEntityAnimation：每 tick 走的距离 × 4，最多 1，再慢慢靠过去）
 *   手    挥一下 6 tick（updateSwingTime）；挥到一半以后又挥，从头来
 * 角度是原版的：度，0 朝南，顺时针变大。
 */
const f32 = Math.fround
const SWING = 6

export class Figure {
  bodyYaw = 0
  prevBodyYaw = 0
  headYaw = 0
  prevHeadYaw = 0
  pitch = 0
  prevPitch = 0
  walkPos = 0
  walkSpeed = 0
  prevWalkSpeed = 0
  /** 手挥到哪了：0..1 */
  attack = 0
  prevAttack = 0
  private swinging = false
  private swingTime = 0
  ticks = 0

  /** 挥手（原版 LivingEntity.swing） */
  swing(): void {
    if (this.swinging && this.swingTime < SWING / 2 && this.swingTime >= 0) return
    this.swingTime = -1
    this.swinging = true
  }

  /** 换了地方、换了世界：不要转着圈过去 */
  face(yaw: number): void {
    this.bodyYaw = this.prevBodyYaw = this.headYaw = this.prevHeadYaw = yaw
    this.walkSpeed = this.prevWalkSpeed = 0
  }

  /**
   * 每 tick 一次。from → to：这一 tick 走了多远；yaw、pitch：看着哪
   * @param climbs 上下动也算走路（创造模式飞着）
   */
  tick(from: Vec3, to: Vec3, yaw: number, pitch: number, climbs = false, sitting = false): void {
    this.ticks++
    this.prevBodyYaw = this.bodyYaw
    this.prevHeadYaw = this.headYaw
    this.prevPitch = this.pitch
    this.prevWalkSpeed = this.walkSpeed
    this.prevAttack = this.attack
    this.headYaw = yaw
    this.pitch = pitch
    if (this.swinging && ++this.swingTime >= SWING) {
      this.swingTime = 0
      this.swinging = false
    }
    this.attack = Math.max(0, this.swingTime) / SWING
    const [dx, dz] = [to.x - from.x, to.z - from.z]
    this.turn(dx, dz, yaw, this.attack > 0)
    const far = sitting ? 0 : Math.hypot(dx, climbs ? to.y - from.y : 0, dz)
    this.walkSpeed += (Math.min(far * 4, 1) - this.walkSpeed) * 0.4
    this.walkPos += this.walkSpeed
    // 转过了 ±180°：上一 tick 的跟着挪一整圈，插值才不会绕远路
    for (const [now, prev] of [['bodyYaw', 'prevBodyYaw'], ['headYaw', 'prevHeadYaw']] as const) {
      while (this[now] - this[prev] < -180) this[prev] -= 360
      while (this[now] - this[prev] >= 180) this[prev] += 360
    }
  }

  /** 身子往哪转（原版 LivingEntity.tick 里那一段 + tickHeadTurn） */
  turn(dx: number, dz: number, yaw: number, swinging: boolean): void {
    let want = this.bodyYaw
    if (f32(dx * dx + dz * dz) > f32(0.0025000002)) {
      const go = f32(f32(f32(atan2(dz, dx)) * f32(57.295776)) - 90)
      const off = Math.abs(f32(f32(wrapDegrees(f32(yaw))) - go))
      want = off > 95 && off < 265 ? f32(go - 180) : go
    }
    if (swinging) want = f32(yaw)
    this.bodyYaw = f32(this.bodyYaw + f32(f32(wrapDegrees(f32(want - this.bodyYaw))) * f32(0.3)))
    const left = f32(wrapDegrees(f32(f32(yaw) - this.bodyYaw)))
    if (Math.abs(left) > 50) this.bodyYaw = f32(this.bodyYaw + f32(left - Math.sign(left) * 50))
  }
}
