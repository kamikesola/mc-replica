import type { Box } from './piece'

/**
 * 地形给结构让位置（v34，原版 Beardifier 的 bury）：要塞周围 6 格以内的密度加一点，洞穴、裂缝到了墙边就收住，
 * 所以要塞大部分是埋着的。加在 final_density 上，再去问含水层。
 *
 * 原版还有三种（beard_thin、beard_box、encapsulate），是村庄、远古城市、试炼密室用的，还没有。
 */
export type Beard = (x: number, y: number, z: number) => number

/** 一块离区块多近才管（原版 isCloseToChunk 12） */
const NEAR = 12

/** 这个区块里密度要加多少；周围没有就是 null */
export function buryBeard(boxes: Iterable<Box>, cx: number, cz: number): Beard | null {
  const [x0, z0] = [cx * 16, cz * 16]
  const near: Box[] = []
  for (const b of boxes) if (b.x1 >= x0 - NEAR && b.x0 <= x0 + 15 + NEAR && b.z1 >= z0 - NEAR && b.z0 <= z0 + 15 + NEAR) near.push(b)
  if (!near.length) return null
  return (x, y, z) => {
    let sum = 0
    for (const b of near) {
      // 只看离底下那一层多高，不看房间有多高
      const dy = (y - b.y0) / 2
      if (dy >= 6 || dy <= -6) continue
      const dx = Math.max(0, b.x0 - x, x - b.x1)
      const dz = Math.max(0, b.z0 - z, z - b.z1)
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (d < 6) sum += 1 - d / 6
    }
    return sum
  }
}
