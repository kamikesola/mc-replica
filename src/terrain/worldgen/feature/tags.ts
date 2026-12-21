/**
 * 地物要用到的方块标签（原版 data/minecraft/tags/block/*.json，1.21.4）。
 * blockTags.json 由 tools/vanilla/gen-tags.py 从原版 jar 展开生成（嵌套的 #标签 已经展开）；方块名省略 minecraft: 前缀。
 */
import RAW from './blockTags.json'
import { mergeModBlockTags } from '../../../mod/content'

const table = new Map<string, Set<string>>(Object.entries(RAW as Record<string, string[]>).map(([k, v]) => [`minecraft:${k}`, new Set(v.map((n) => `minecraft:${n}`))]))
// v14：mod 的方块标签（data/<命名空间>/tags/block/），往原版标签里加方块或者定义新标签
mergeModBlockTags(table)

export const TAGS: Record<string, Set<string>> = Object.fromEntries(table)

/** 方块是否在标签里；不认识的标签当成空的 */
export function inTag(block: string, tag: string): boolean {
  const t = TAGS[tag.startsWith('#') ? tag.slice(1) : tag.includes(':') ? tag : `minecraft:${tag}`]
  if (!t) return false
  const i = block.indexOf('[') // v7：带属性的状态也按方块名查
  return t.has(i < 0 ? block : block.slice(0, i))
}
