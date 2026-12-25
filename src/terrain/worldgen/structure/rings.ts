import { FastLegacyRandom } from '../random/FastLegacyRandom'

/**
 * 一圈一圈的摆法（v34，原版 ConcentricRingsStructurePlacement + ChunkGeneratorStructureState.generateRingPositions）：要塞就是这样放的。
 *
 * 整个世界一共 128 座。最里面一圈 3 座，角度均匀隔开，离原点 1280 到 2816 格；往外一圈比一圈多。
 * 定好大概的位置以后，在周围 112 格里找一个合适的群系挪过去（海里、河里不要）。
 *
 * 找群系要查三千多格，128 座都找一遍太慢，所以用到哪座才找哪座。挪的距离有限，拿没挪之前的位置就能先排除掉大部分。
 */
export interface RingPlacement {
  distance: number
  spread: number
  count: number
}

/** 找群系的范围：112 格 = 28 个 4×4 */
const REACH = 28
/** 挪完最多差几个区块 */
export const SHIFT = 8

export class Rings {
  private readonly spots: { x: number; z: number; seed: bigint; at?: [number, number] }[] = []

  /** @param search 开始找一片，返回：这个 1/4 坐标上（y = 0）的群系行不行。要按顺序问 */
  constructor(seed: bigint, p: RingPlacement, private readonly search: () => (qx: number, qz: number) => boolean) {
    const r = new FastLegacyRandom(seed)
    let angle = r.nextDouble() * Math.PI * 2
    let spread = p.spread
    let [inRing, ring] = [0, 0]
    for (let i = 0; i < p.count; i++) {
      const far = 4 * p.distance + p.distance * ring * 6 + (r.nextDouble() - 0.5) * (p.distance * 2.5)
      this.spots.push({ x: Math.round(Math.cos(angle) * far), z: Math.round(Math.sin(angle) * far), seed: r.nextLong() })
      angle += (Math.PI * 2) / spread
      if (++inRing !== spread) continue
      ring++
      inRing = 0
      spread = Math.min(spread + Math.trunc((2 * spread) / (ring + 1)), p.count - i)
      angle += r.nextDouble() * Math.PI * 2
    }
  }

  /** 第 i 座最后在哪个区块 */
  private settle(i: number): [number, number] {
    const s = this.spots[i]
    if (s.at) return s.at
    // 原版 BiomeSource.findBiomeHorizontal：范围里合适的格子每个机会一样大（蓄水池抽样）
    const r = new FastLegacyRandom(s.seed)
    const [qx, qz] = [s.x * 4 + 2, s.z * 4 + 2]
    const good = this.search()
    let n = 0
    let at: [number, number] = [s.x, s.z]
    for (let dz = -REACH; dz <= REACH; dz++)
      for (let dx = -REACH; dx <= REACH; dx++) {
        if (!good(qx + dx, qz + dz)) continue
        if (n === 0 || r.nextInt(n + 1) === 0) at = [(qx + dx) >> 2, (qz + dz) >> 2]
        n++
      }
    return (s.at = at)
  }

  /** 离区块 (cx, cz) 不超过 range 个区块的 */
  near(cx: number, cz: number, range: number): [number, number][] {
    const out: [number, number][] = []
    this.spots.forEach((s, i) => {
      if (Math.abs(s.x - cx) > range + SHIFT || Math.abs(s.z - cz) > range + SHIFT) return
      const at = this.settle(i)
      if (Math.abs(at[0] - cx) <= range && Math.abs(at[1] - cz) <= range) out.push(at)
    })
    return out
  }

  /** 离方块 (x, z) 从近到远；没走到的不用去找群系 */
  *byDistance(x: number, z: number): Generator<[number, number]> {
    const far = (cx: number, cz: number) => Math.hypot(cx * 16 + 8 - x, cz * 16 + 8 - z)
    const slack = SHIFT * 16 * Math.SQRT2
    const left = this.spots.map((s, i) => ({ i, d: far(s.x, s.z) - slack })).sort((a, b) => a.d - b.d)
    const ready: { at: [number, number]; d: number }[] = []
    for (let k = 0; k < left.length || ready.length; ) {
      ready.sort((a, b) => a.d - b.d)
      if (ready.length && (k >= left.length || ready[0].d <= left[k].d)) yield ready.shift()!.at
      else {
        const at = this.settle(left[k++].i)
        ready.push({ at, d: far(...at) })
      }
    }
  }
}
