import { BlockType, parseState } from '../blocks'
import { gatewayCells, gatewayTarget, type Cell, type GatewayWorld } from '../gateway'
import type { NoiseSettingsInfo } from '../worldgen'
import { endIsland } from '../worldgen/feature/end'
import type { WorldGenLevel } from '../worldgen/feature/core'
import { LegacyRandomSource } from '../worldgen/random/LegacyRandomSource'
import type { ChunkSource } from './pipeline'

/** 原版 BlockPos.asLong：现造小岛的随机数种子 */
const asLong = ([x, y, z]: Cell) => BigInt.asIntN(64, (BigInt(x & 0x3ffffff) << 38n) | (BigInt(z & 0x3ffffff) << 12n) | BigInt(y & 0xfff))

/**
 * 主岛的一座折跃门第一次有人走（v35）：在一千格外找地方、摆好那边的门。返回那边的门在哪、要改哪些方块。
 * 那里还没加载，所以在 Worker 里用生成器看（玩家在那边盖的东西看不到，第一次走的时候一般还没去过）
 */
export function linkGateway(src: ChunkSource, s: NoiseSettingsInfo, at: Cell): { door: Cell; cells: Int32Array } {
  const placed = new Map<string, number>()
  const chunks = new Map<string, { blocks: Uint16Array; empty: boolean }>()
  const chunk = (cx: number, cz: number) => {
    const k = `${cx},${cz}`
    let c = chunks.get(k)
    if (!c) {
      const blocks = src.hasFeatures ? src.withDecorations(cx, cz) : src.proto(cx, cz).blocks
      chunks.set(k, (c = { blocks, empty: blocks.every((b) => b === BlockType.air) }))
    }
    return c
  }
  const w: GatewayWorld = {
    minY: s.minY,
    maxY: s.minY + s.worldHeight - 1,
    empty: (cx, cz) => chunk(cx, cz).empty,
    block: (x, y, z) => {
      if (y < s.minY || y >= s.minY + s.worldHeight) return BlockType.air
      return placed.get(`${x},${y},${z}`) ?? chunk(x >> 4, z >> 4).blocks[(y - s.minY) * 256 + (z & 15) * 16 + (x & 15)]
    }
  }
  const to = gatewayTarget(w, at)
  const cells: number[] = []
  const put = (x: number, y: number, z: number, b: number) => {
    placed.set(`${x},${y},${z}`, b)
    cells.push(x, y, z, b)
  }
  if (to.island) {
    const level = { setBlock: (x: number, y: number, z: number, b: string) => (put(x, y, z, parseState(b)!), true) } as unknown as WorldGenLevel
    endIsland()(level, new LegacyRandomSource(asLong(to.island)), ...to.island)
  }
  const [x, y, z] = to.ground()
  const door: Cell = [x, y + 10, z]
  for (const c of gatewayCells(...door)) put(...c)
  return { door, cells: Int32Array.from(cells) }
}
