import type { Box } from './piece'

/**
 * 地形给结构让位置（v34、v40，原版 Beardifier）。密度加一点就多长出地，减一点就挖掉，加在 final_density 上，再去问含水层。
 *
 *   bury（要塞）        周围 6 格以内加一点，洞穴、裂缝到了墙边就收住，所以要塞大部分是埋着的
 *   beard_thin（村庄）  地板下面垫土、上面削掉：每块零件和每个接口周围 12 格，越近推得越用力。房子就不会悬空，也不会埋进山里
 *
 * 原版还有两种（beard_box、encapsulate），是远古城市、试炼密室用的，还没有。
 */
export type Beard = (x: number, y: number, z: number) => number

/** 一块离区块多近才管（原版 isCloseToChunk 12） */
const NEAR = 12

/** 两块零件接着的地方（原版 JigsawJunction）：x、z 在哪，那里的地面多高 */
export interface Junction {
  x: number
  y: number
  z: number
}
/** 一块：盒子；地板比盒子底高多少；沿着地面铺的（路）不管，只看接口 */
export interface Bearded {
  box: Box
  delta?: number
  rigid?: boolean
  junctions?: readonly Junction[]
}

/** 原版 BEARD_KERNEL：离地板中心 (x, y + 0.5, z) 越远越小 */
let kernel: Float32Array | null = null
function kernelTable(): Float32Array {
  const k = new Float32Array(24 * 24 * 24)
  for (let z = 0; z < 24; z++) for (let x = 0; x < 24; x++) for (let y = 0; y < 24; y++) k[(z * 24 + x) * 24 + y] = Math.pow(Math.E, -((x - 12) ** 2 + (y - 12 + 0.5) ** 2 + (z - 12) ** 2) / 16)
  return k
}
const bits = new DataView(new ArrayBuffer(8))
/** 原版 Mth.fastInvSqrt（double） */
function fastInvSqrt(d: number): number {
  const half = 0.5 * d
  bits.setFloat64(0, d)
  bits.setBigInt64(0, 6910469410427058090n - (bits.getBigInt64(0) >> 1n))
  const e = bits.getFloat64(0)
  return e * (1.5 - half * e * e)
}
/** x、y、z 是离那一块多远（在里面是 0），up 是比地板高多少 */
function thin(x: number, y: number, z: number, up: number): number {
  const [i, j, k] = [x + 12, y + 12, z + 12]
  if (i < 0 || i >= 24 || j < 0 || j >= 24 || k < 0 || k >= 24) return 0
  const d = up + 0.5
  return ((-d * fastInvSqrt((x * x + d * d + z * z) / 2)) / 2) * (kernel ??= kernelTable())[(k * 24 + i) * 24 + j]
}

const close = (b: Box, x0: number, z0: number) => b.x1 >= x0 - NEAR && b.x0 <= x0 + 15 + NEAR && b.z1 >= z0 - NEAR && b.z0 <= z0 + 15 + NEAR

/** 这个区块里密度要加多少；周围没有就是 null。bury：要埋着的；thins：地面上的 */
export function beardAround(bury: Iterable<Bearded>, thins: Iterable<Bearded>, cx: number, cz: number): Beard | null {
  const [x0, z0] = [cx * 16, cz * 16]
  const deep = [...bury].map((p) => p.box).filter((b) => close(b, x0, z0))
  const near = [...thins].filter((p) => close(p.box, x0, z0))
  const floors = near.filter((p) => p.rigid !== false).map((p) => ({ ...p.box, floor: p.box.y0 + (p.delta ?? 0) }))
  const joints = near.flatMap((p) => p.junctions ?? []).filter((j) => j.x > x0 - NEAR && j.z > z0 - NEAR && j.x < x0 + 15 + NEAR && j.z < z0 + 15 + NEAR)
  if (!deep.length && !floors.length && !joints.length) return null
  return (x, y, z) => {
    let sum = 0
    for (const b of deep) {
      // 只看离底下那一层多高，不看房间有多高
      const dy = (y - b.y0) / 2
      if (dy >= 6 || dy <= -6) continue
      const dx = Math.max(0, b.x0 - x, x - b.x1)
      const dz = Math.max(0, b.z0 - z, z - b.z1)
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (d < 6) sum += 1 - d / 6
    }
    for (const b of floors) {
      const up = y - b.floor
      if (up < -12 || up >= 12) continue
      const [dx, dz] = [Math.max(0, b.x0 - x, x - b.x1), Math.max(0, b.z0 - z, z - b.z1)]
      if (dx < 12 && dz < 12) sum += thin(dx, up, dz, up) * 0.8
    }
    for (const j of joints) sum += thin(x - j.x, y - j.y, z - j.z, y - j.y) * 0.4
    return sum
  }
}
