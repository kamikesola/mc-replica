import type Chunk from './chunk/Chunk'

/**
 * 随机刻（v16，原版 ServerLevel.tickChunk 的 randomTick 部分）。
 *
 * 每个游戏 tick，玩家周围每个区块的每个 section 随机挑 randomTickSpeed（默认 3）格；
 * 挑到的方块如果“会随机刻”，就调它的 randomTick（原版：作物长大、草蔓延、树叶腐烂、冰融化……）。
 * 一格方块平均 4096 / 3 ≈ 1365 tick（68 秒）被挑中一次。
 *
 * “会随机刻”的方块：v17 起是原版的那些（growth.ts 的 RANDOM_TICKING），加上 mod 脚本用 mc.onRandomTick 登记过的。
 *
 * 挑格子用原版的 LCG（ServerLevel.getBlockRandomPos）：randValue = randValue × 3 + 1013904223，
 * 取 k = randValue >> 2，x = k & 15，y = k >> 16 & 15，z = k >> 8 & 15。
 * 哪些区块：区块中心离玩家水平距离小于 128 格（原版 ChunkMap.anyPlayerCloseEnoughForSpawning，16384 = 128²）。
 */
export class RandomTicker {
  /** 原版 gamerule randomTickSpeed，默认 3；0 关掉随机刻 */
  speed = 3
  private randValue: number

  constructor(seed = (Math.random() * 2 ** 32) | 0) {
    this.randValue = seed | 0
  }

  /** 下一个随机位置（section 内的 0..15） */
  nextPos(): [number, number, number] {
    this.randValue = (Math.imul(this.randValue, 3) + 1013904223) | 0
    const k = this.randValue >> 2
    return [k & 15, (k >> 16) & 15, (k >> 8) & 15]
  }

  /**
   * 跑一个 tick 的随机刻。near 是人在哪（v47 起每个人周围都算，以前只有带头的）。ticking[状态] = 1 表示这个状态会随机刻；onTick 在挑中的格子上调用（可以改方块）。
   * 返回调用了几次 onTick（测试、F3 用）
   */
  tick(chunks: Iterable<Chunk>, near: readonly { x: number; z: number }[], ticking: Uint8Array, onTick: (x: number, y: number, z: number, state: number) => void): number {
    if (this.speed <= 0) return 0
    let n = 0
    for (const c of chunks) {
      if (!near.some((p) => (c.cx * 16 + 8 - p.x) ** 2 + (c.cz * 16 + 8 - p.z) ** 2 < 16384)) continue
      for (let sy = 0; sy < c.sections.length; sy++) {
        if (!mayTick(c.sections[sy].blocks, ticking)) continue
        const y0 = c.minY + sy * 16
        for (let i = 0; i < this.speed; i++) {
          const [lx, ly, lz] = this.nextPos()
          const s = c.get(lx, y0 + ly, lz)
          if (ticking[s]) {
            n++
            onTick(c.cx * 16 + lx, y0 + ly, c.cz * 16 + lz, s)
          }
        }
      }
    }
    return n
  }
}

/**
 * 这个 section 里可能有会随机刻的方块吗（原版 LevelChunkSection.isRandomlyTicking 数的是个数；
 * 我们看调色板：调色板只增不减，所以是“可能有”，挑中以后还会再看一次那一格）
 */
function mayTick(blocks: { bits: number; palette: number[] }, ticking: Uint8Array): boolean {
  // 直接模式没有调色板：每格存的就是状态，只能当成可能有
  if (blocks.palette.length === 0) return true
  for (const s of blocks.palette) if (ticking[s]) return true
  return false
}
