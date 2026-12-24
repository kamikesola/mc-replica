import type { ChunkEdits } from './store'
import { type Dimension, dimensionOf } from '../sky/formulas'

export { type Dimension, dimensionOf }

/**
 * 一个存档里的几个世界（v28）。以前一个存档只有一个维度（WorldMeta.settings）；现在能从传送门去下界，
 * 所以存档里多记一个“人现在在哪个维度”。建存档时的那个维度叫“老家”，它的区块还是存在原来的键下面，旧存档不用动；
 * 别的维度的区块键前面加上名字："nether:3,-2"。
 */
export const DIMENSION_NAMES: Record<Dimension, string> = { overworld: '主世界', nether: '下界', end: '末地' }

/** 某个维度用哪套 noise_settings：老家用存档里写的，别的用原版的（公开版没有，Worker 会换成简化的） */
export const settingsOf = (home: string, dim: Dimension): string => (dim === dimensionOf(home) ? home : `minecraft:${dim}`)

const prefixOf = (home: string, dim: Dimension): string => (dim === dimensionOf(home) ? '' : `${dim}:`)

/** 存储里的键（去掉存档 id 以后的那半截）→ 哪个维度的哪个区块 */
export const chunkKeyIn = (home: string, dim: Dimension, key: string): string => prefixOf(home, dim) + key

/** 从一个存档的全部区块里挑出这个维度的，键换回 "cx,cz" */
export function pickChunks(all: Map<string, ChunkEdits>, home: string, dim: Dimension): Map<string, ChunkEdits> {
  const p = prefixOf(home, dim)
  const out = new Map<string, ChunkEdits>()
  for (const [k, v] of all) if (p ? k.startsWith(p) : !k.includes(':')) out.set(k.slice(p.length), v)
  return out
}

/** 名字 → 维度："nether"、"minecraft:the_nether"、"下界" 都认 */
export function parseDimension(name: string): Dimension | null {
  const n = name.replace(/^minecraft:/, '').replace(/^the_/, '')
  if (n === 'overworld' || n === 'nether' || n === 'end') return n
  return (Object.keys(DIMENSION_NAMES) as Dimension[]).find((d) => DIMENSION_NAMES[d] === name) ?? null
}
