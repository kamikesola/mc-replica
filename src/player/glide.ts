import type { Vec3 } from '../control/physics'
import { cos, sin } from '../terrain/worldgen/math/Mth'

/**
 * 滑翔（v36，原版 LivingEntity 的 fall flying，1.21.4）：穿着鞘翅，在空中再按一下跳就张开。
 *
 * 没有“升力”这种东西，每 tick 就是四步，全看往哪边看：
 *   1. 重力照样往下拉，看得越平拉得越少（只剩 1/4）
 *   2. 正在往下掉：掉的速度有一成变成往前的速度，越平变得越多
 *   3. 抬头：往前的速度换成往上的（所以俯冲再拉起来能飞高，但是会慢下来）
 *   4. 速度的方向慢慢转到看的方向上，每 tick 一成
 * 最后乘一点阻力。和原版对过：tests/fixtures/city36.json 的 glide。
 */

const RAD = Math.fround(0.017453292)
const f32 = Math.fround

/** 看的方向（原版 calculateViewVector）：角度，xRot 低头是正的，yRot 0 朝南 */
export function viewVector(xRot: number, yRot: number): Vec3 {
  const f = f32(f32(xRot) * RAD)
  const g = f32(f32(-yRot) * RAD)
  const [c, s, k] = [cos(g), sin(g), cos(f)]
  return { x: f32(s * k), y: -sin(f), z: f32(c * k) }
}

/** 这一 tick 的速度变成多少（原版 updateFallFlyingMovement） */
export function glideVelocity(v: Vec3, xRot: number, yRot: number, gravity: number): Vec3 {
  const look = viewVector(xRot, yRot)
  const pitch = f32(f32(xRot) * RAD)
  const flat = Math.sqrt(look.x * look.x + look.z * look.z)
  const speed = Math.sqrt(v.x * v.x + v.z * v.z)
  const lift = Math.cos(pitch) ** 2
  let { x, y, z } = v
  y += gravity * (-1 + lift * 0.75)
  if (y < 0 && flat > 0) {
    const k = y * -0.1 * lift
    x += (look.x * k) / flat
    y += k
    z += (look.z * k) / flat
  }
  if (pitch < 0 && flat > 0) {
    const k = speed * -sin(pitch) * 0.04
    x += (-look.x * k) / flat
    y += k * 3.2
    z += (-look.z * k) / flat
  }
  if (flat > 0) {
    x += ((look.x / flat) * speed - x) * 0.1
    z += ((look.z / flat) * speed - z) * 0.1
  }
  return { x: x * f32(0.99), y: y * f32(0.98), z: z * f32(0.99) }
}

/** 撞墙多疼（原版 handleFallFlyingCollisions）：这一下丢了多少水平速度；0 是不疼 */
export const wallDamage = (before: number, after: number): number => Math.max(0, f32((before - after) * 10 - 3))
