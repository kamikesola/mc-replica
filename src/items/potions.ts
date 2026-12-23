import DATA from './potions.json'
import { modBrewing, modPotions, splitId } from '../mod/content'
import { effectName, effectTime, isEffect, isInstant, mixColor, type EffectSpec } from '../player/effects'
import type { ItemStack } from './items'

/**
 * 药水（v26，原版 Potion / PotionContents / PotionBrewing，1.21.4）。
 *
 * 物品只有四种：药水、喷溅药水、滞留药水、药箭；是哪种药水写在 ItemStack.potion 里（"minecraft:swiftness"）。
 * 瓶子没写就是水瓶——v21 装水的瓶子本来就没有这一项，老存档里的照样能用。
 *
 * 酿造只有两类配方：
 *   换药水  粗制的药水 + 糖 → 迅捷药水（三种瓶子都一样）
 *   换瓶子  药水 + 火药 → 喷溅药水，喷溅药水 + 龙息 → 滞留药水
 * 数据（46 种药水、所有配方、颜色）由 tools/vanilla/make-brew-fixture.py 从原版服务端里导出（potions.json）。
 */

export interface PotionInfo {
  /** 名字用的（long_swiftness 和 strong_swiftness 都叫 swiftness） */
  base: string
  color: number
  effects: EffectSpec[]
  /** mod 的药水写的名字 */
  name?: string
}

const ns = (id: string) => (id.includes(':') ? id : `minecraft:${id}`)
const raw = DATA as unknown as { potions: Record<string, PotionInfo>; bottle: Record<string, string>; brew: Record<string, Record<string, string>> }

/** 药水的 id → 是什么 */
export const POTIONS = new Map<string, PotionInfo>(Object.entries(raw.potions).map(([k, v]) => [ns(k), v]))
/** 材料 → 药水 → 变成什么药水 */
const BREW = new Map<string, Map<string, string>>(Object.entries(raw.brew).map(([k, v]) => [ns(k), new Map(Object.entries(v).map(([a, b]) => [ns(a), ns(b)]))]))
/** "瓶子+材料" → 瓶子 */
const BOTTLE = new Map(Object.entries(raw.bottle).map(([k, v]) => [k.split('+').map(ns).join('+'), ns(v)]))

for (const p of modPotions()) {
  if (POTIONS.has(p.id)) throw new Error(`药水 ${p.id} 注册了两次`)
  const effects = p.effects.map((e): EffectSpec => {
    const id = e.id.replace(/^minecraft:/, '')
    if (!isEffect(id)) throw new Error(`${p.id}：没有这种效果：${e.id}`)
    return [id, e.amplifier ?? 0, isInstant(id) ? 1 : (e.duration ?? 600)]
  })
  POTIONS.set(p.id, { base: splitId(p.id)[1], name: p.name ?? p.id, effects, color: p.color ? parseInt(p.color.slice(1), 16) : (mixColor(effects) ?? raw.potions.water.color) })
}
for (const b of modBrewing()) {
  for (const id of [ns(b.potion), ns(b.result)]) if (!POTIONS.has(id)) throw new Error(`酿造配方里没有这种药水：${id}`)
  const i = ns(b.ingredient)
  if (!BREW.has(i)) BREW.set(i, new Map())
  BREW.get(i)!.set(ns(b.potion), ns(b.result))
}

export const WATER = 'minecraft:water'
const BOTTLES = new Set(['minecraft:potion', 'minecraft:splash_potion', 'minecraft:lingering_potion'])
export const GLASS_BOTTLE = 'minecraft:glass_bottle'
export const TIPPED_ARROW = 'minecraft:tipped_arrow'

/** 装着药水的三种瓶子 */
export const isBottle = (item: string | undefined): boolean => !!item && BOTTLES.has(item)
export const isPotionItem = (item: string | undefined): boolean => isBottle(item) || item === TIPPED_ARROW

/** 这一组里是哪种药水；不是药水返回 null（没写种类的药箭也是 null：什么效果都没有） */
export const potionOf = (st: ItemStack | null | undefined): string | null => (!st ? null : isBottle(st.item) ? (st.potion ?? WATER) : st.item === TIPPED_ARROW ? (st.potion ?? null) : null)

/** 一瓶药水。水瓶不写种类，这样和以前存档里的能叠在一起 */
export function potionStack(item: string, potion: string, count = 1): ItemStack {
  const id = ns(potion)
  return id === WATER && isBottle(item) ? { item, count } : { item, count, potion: id }
}

/** 里面的效果 */
export const potionEffects = (st: ItemStack | null | undefined): EffectSpec[] => POTIONS.get(potionOf(st) ?? '')?.effects ?? []

const DEFAULT_COLOR = raw.potions.water.color
/** 瓶子里、箭头上的颜色 */
export const potionColor = (st: ItemStack | null | undefined): number => POTIONS.get(potionOf(st) ?? '')?.color ?? DEFAULT_COLOR

/** 能放进酿造台上面那一格（原版 PotionBrewing.isIngredient） */
export const isIngredient = (item: string): boolean => BREW.has(item) || [...BOTTLE.keys()].some((k) => k.endsWith(`+${item}`))

/** 酿一下变成什么；没有这个配方返回 null（原版 hasMix + mix） */
export function brew(bottle: ItemStack | null, ingredient: string): ItemStack | null {
  if (!bottle || !isBottle(bottle.item)) return null
  const potion = potionOf(bottle)!
  const to = BOTTLE.get(`${bottle.item}+${ingredient}`)
  if (to) return potionStack(to, potion)
  const next = BREW.get(ingredient)?.get(potion)
  return next ? potionStack(bottle.item, next) : null
}

// ---------------------------------------------------------------- 名字、说明

/** 名字里不是 “… of X” 的那几种 */
const PLAIN: Record<string, [string, string]> = {
  water: ['Water Bottle', 'Splashing'],
  mundane: ['Mundane Potion', ''],
  thick: ['Thick Potion', ''],
  awkward: ['Awkward Potion', '']
}
const PREFIX: Record<string, [string, string]> = { 'minecraft:potion': ['', ''], 'minecraft:splash_potion': ['Splash ', '喷溅型'], 'minecraft:lingering_potion': ['Lingering ', '滞留型'] }

/** 药水、药箭的名字（原版 item.minecraft.potion.effect.*）；不是药水返回 undefined */
export function potionName(st: ItemStack): string | undefined {
  const id = potionOf(st)
  if (!id) return undefined
  const p = POTIONS.get(id)
  if (!p) return undefined
  const arrow = st.item === TIPPED_ARROW
  if (p.name) return arrow ? `${p.name}之箭` : PREFIX[st.item][1] + p.name
  const plain = PLAIN[p.base]
  const title = p.base === 'turtle_master' ? 'the Turtle Master' : p.base.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
  if (arrow) return plain ? (plain[1] ? `Arrow of ${plain[1]}` : 'Tipped Arrow') : `Arrow of ${title}`
  return PREFIX[st.item][0] + (plain ? plain[0] : `Potion of ${title}`)
}

/** 滞留药水只有 1/4 的时间，药箭 1/8（原版 TooltipContext 用的 durationScale） */
export const durationScale = (item: string): number => (item === 'minecraft:lingering_potion' ? 0.25 : item === TIPPED_ARROW ? 0.125 : 1)

/** 说明里的一行一行：迅捷 II (1:30)。bad：有害的用红字 */
export function potionLines(st: ItemStack): { id: string; text: string }[] {
  if (!isPotionItem(st.item)) return []
  const k = durationScale(st.item)
  return potionEffects(st).map(([id, amp, ticks]) => ({ id, text: effectName(id, amp) + (ticks > 20 ? ` (${effectTime(Math.floor(ticks * k))})` : '') }))
}
