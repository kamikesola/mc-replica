import { mergeModItemTags, modData } from '../mod/content'
import { isEffect } from '../player/effects'
import { inTag } from '../terrain/worldgen/feature/tags'
import { beamSegments, type Segment } from './beam'

/**
 * 信标（v41，原版 BeaconBlockEntity，1.21.4）。这里只有规则：几层、给谁什么效果。光柱怎么算在 beam.ts，付钱的界面在 items/beaconMenu.ts。
 *
 *   脚下垒铁块、金块、钻石块、绿宝石块、下界合金块（混着也行）：3×3 是 1 层，再往下 5×5、7×7、9×9，最多 4 层
 *   头顶一直到天上不能有挡光的方块（基岩不算），玻璃、树叶、水都行
 *   每 4 秒看一遍：离它 层数 × 10 + 10 格以内的人（往上一直到天顶，往下也是这么远），给 9 + 层数 × 2 秒的效果
 *   1 层能选速度、急迫；2 层加上抗性提升、跳跃提升；3 层加上力量；4 层还能再要一个：生命恢复，或者把第一个升到 II
 */
export interface BeaconEntity {
  kind: 'beacon'
  items: never[]
  levels: number
  /** 效果的名字，不带 minecraft: */
  primary: string | null
  secondary: string | null
}
export const newBeacon = (): BeaconEntity => ({ kind: 'beacon', items: [], levels: 0, primary: null, secondary: null })

/** 从几层起能选什么；最后一排（第 4 层）是第二个效果 */
export const TIERS: string[][] = [['speed', 'haste'], ['resistance', 'jump_boost'], ['strength'], ['regeneration']]
export const isBase = (name: string): boolean => inTag(name, 'minecraft:beacon_base_blocks')
/** 能付的（物品标签 #minecraft:beacon_payment_items，mod 能往里加） */
const PAY = 'minecraft:beacon_payment_items'
const payments = new Set(mergeModItemTags({ [PAY]: ['netherite_ingot', 'emerald', 'diamond', 'gold_ingot', 'iron_ingot'].map((n) => `minecraft:${n}`) })[PAY])
export const isPayment = (item: string): boolean => payments.has(item)

/**
 * mod 加的效果（v41）：data/<ns>/beacon_effect/<名字>.json   { "effect": "minecraft:night_vision", "level": 2 }
 * 原版选哪些效果写死在代码里，这个格式是自己定的。能垫在下面的方块是方块标签 beacon_base_blocks
 */
export function readEffect(raw: unknown): { effect: string; level: number } {
  const { effect, level } = raw as { effect?: unknown; level?: unknown }
  const id = String(effect ?? '').replace('minecraft:', '')
  if (!isEffect(id)) throw new Error(`effect 要是一种药水效果，写的是 ${JSON.stringify(effect)}`)
  if (!Number.isInteger(level) || (level as number) < 1 || (level as number) > 4) throw new Error(`level 要是 1–4 的整数，写的是 ${JSON.stringify(level)}`)
  return { effect: id, level: level as number }
}
for (const [file, raw] of modData('beacon_effect'))
  try {
    const { effect, level } = readEffect(raw)
    if (!TIERS.flat().includes(effect)) TIERS[level - 1].push(effect)
  } catch (e) {
    console.error(`mod 的信标效果 ${file} 没装上：${(e as Error).message}`)
  }

/** 脚下有几层（原版 updateBase）：从上往下一层层看，哪一层缺一块就到上一层为止 */
export function baseLevels(name: (x: number, y: number, z: number) => string, x: number, y: number, z: number, minY: number): number {
  let n = 0
  for (let i = 1; i <= 4 && y - i >= minY; n = i++) for (let a = x - i; a <= x + i; a++) for (let c = z - i; c <= z + i; c++) if (!isBase(name(a, y - i, c))) return n
  return n
}

export interface Gift {
  effect: string
  amplifier: number
  ticks: number
}
/** 这么多层、选了这两个，给什么（原版 applyEffects） */
export function gifts(levels: number, primary: string | null, secondary: string | null): Gift[] {
  if (!primary) return []
  const ticks = (9 + levels * 2) * 20
  const out = [{ effect: primary, amplifier: levels >= 4 && primary === secondary ? 1 : 0, ticks }]
  if (levels >= 4 && secondary && secondary !== primary) out.push({ effect: secondary, amplifier: 0, ticks })
  return out
}
export const beaconRange = (levels: number): number => levels * 10 + 10
/** 这个人够得着吗：信标那一格往外胀 range，再往上加一个世界那么高 */
export function within(at: { x: number; y: number; z: number }, levels: number, height: number, p: { x: number; y: number; z: number }, width = 0.6, tall = 1.8): boolean {
  const r = beaconRange(levels)
  const w = width / 2
  return p.x + w > at.x - r && p.x - w < at.x + 1 + r && p.z + w > at.z - r && p.z - w < at.z + 1 + r && p.y + tall > at.y - r && p.y < at.y + 1 + r + height
}

// ---------------------------------------------------------------- 每 tick

export interface BeaconWorld {
  block(x: number, y: number, z: number): number
  name(x: number, y: number, z: number): string
  minY: number
  height: number
  /** 这一列最高的方块（不是空气的）上面一格 */
  top(x: number, z: number): number
  time: number
}
/** 正在算的光柱，和现在亮着的（不用存档，一下就算回来了） */
export interface Beam {
  segments: Segment[]
  /** 正在往上看：看到第几格了，攒了几段 */
  y: number
  draft: Segment[]
}
const beams = new WeakMap<BeaconEntity, Beam>()
export const beamOf = (be: BeaconEntity): Segment[] => beams.get(be)?.segments ?? []
export type BeaconNews = 'on' | 'off' | null

/** 原版 tick。give：这时候该给效果了。返回亮了、灭了没有 */
export function beaconTick(be: BeaconEntity, x: number, y: number, z: number, w: BeaconWorld, give: () => void): BeaconNews {
  let b = beams.get(be)
  if (!b) beams.set(be, (b = { segments: [], y: w.minY - 1, draft: [] }))
  if (b.y < y) {
    b.draft = []
    b.y = y - 1
  }
  const top = w.top(x, z)
  // 一 tick 往上看 10 格
  const r = beamSegments(b.draft, (i) => w.block(x, i, z), b.y + 1, Math.min(b.y + 10, top))
  if (r === null) {
    b.draft = []
    b.y = top
  } else b.y = Math.max(b.y, r)
  const was = be.levels
  if (w.time % 80 === 0) {
    if (b.segments.length) be.levels = baseLevels(w.name, x, y, z, w.minY)
    if (be.levels > 0 && b.segments.length) give()
  }
  if (b.y < top) return null
  b.y = w.minY - 1
  b.segments = b.draft
  return was <= 0 && be.levels > 0 ? 'on' : was > 0 && be.levels <= 0 ? 'off' : null
}
