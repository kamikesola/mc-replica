import { recipeBook } from '../items/recipes'
import { DYE } from './mob'

/**
 * 小羊的颜色（v18，原版 DyeColor.getMixedColor）：把爸妈颜色的两种染料放进合成格，能合成别的染料就是那个颜色（蓝 + 白 → 淡蓝），
 * 合不出来就随便像一个。用的就是合成表，所以 mod 加了染料配方也会跟着变。256 种搭配都和原版对照过
 */
export function mixWool(a: number, b: number, random: () => number = Math.random): number {
  const st = (c: number) => ({ item: `minecraft:${DYE[c]}_dye`, count: 1 })
  const out = recipeBook.find([st(a), st(b)], 2)?.result.item.match(/^minecraft:(\w+)_dye$/)?.[1]
  const i = out ? DYE.indexOf(out as (typeof DYE)[number]) : -1
  return i >= 0 ? i : random() < 0.5 ? a : b
}
