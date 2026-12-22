import { NAME_BY_STATE, propOf } from '../terrain/blocks'
import type { ItemStack } from './items'

/**
 * 没有原版战利品表时（公开版不带原版数据包）庄稼、树叶、草掉什么（v17）。
 *
 * 别的方块没有表就掉自己，差不多；但种地离不开这几样：小麦熟了要掉小麦，树叶要掉树苗而不是整块树叶，割草要能得到种子。
 * 数值和原版的表一样（没有附魔）。不归这里管的返回 null
 */
export function builtinLoot(s: number, tool: string | undefined, random: () => number = Math.random): ItemStack[] | null {
  const n = NAME_BY_STATE[s].replace('minecraft:', '')
  const age = Number(propOf(s, 'age') ?? 0)
  const out: ItemStack[] = []
  const add = (item: string, count = 1) => void (count > 0 && out.push({ item: `minecraft:${item}`, count }))
  const between = (a: number, b: number) => a + Math.floor(random() * (b - a + 1))
  /** 试 k 次，每次 p 的机会 */
  const binomial = (k: number, p: number) => {
    let c = 0
    for (let i = 0; i < k; i++) if (random() < p) c++
    return c
  }
  const shears = tool === 'minecraft:shears'

  if (n === 'wheat' || n === 'beetroots') {
    const [crop, seeds, max] = n === 'wheat' ? ['wheat', 'wheat_seeds', 7] : ['beetroot', 'beetroot_seeds', 3]
    if (age < max) add(seeds as string)
    else {
      add(crop as string)
      add(seeds as string, 1 + binomial(3, 0.5714286))
    }
  } else if (n === 'carrots' || n === 'potatoes') {
    const item = n === 'carrots' ? 'carrot' : 'potato'
    add(item)
    if (age === 7) add(item, 1 + binomial(3, 0.5714286))
    if (age === 7 && n === 'potatoes' && random() < 0.02) add('poisonous_potato')
  } else if (/^(melon|pumpkin)_stem$/.test(n)) add(n.replace('_stem', '_seeds'), binomial(3, (age + 1) / 15))
  else if (/^attached_(melon|pumpkin)_stem$/.test(n)) add(n.replace('attached_', '').replace('_stem', '_seeds'), binomial(3, 8 / 15))
  else if (n === 'melon') add('melon_slice', between(3, 7))
  else if (n === 'nether_wart') add('nether_wart', age === 3 ? between(2, 4) : 1)
  else if (n === 'cocoa') add('cocoa_beans', age === 2 ? 3 : 1)
  else if (n === 'sweet_berry_bush') add('sweet_berries', age === 3 ? between(2, 3) : age === 2 ? between(1, 2) : 0)
  else if (n === 'farmland') add('dirt')
  else if (n === 'short_grass' || n === 'fern') {
    if (shears) add(n)
    else if (random() < 0.125) add('wheat_seeds')
  } else if (n === 'snow') return [] // 没有铲子的时候不掉（雪球要铲子，自己化掉、掉下来也不掉）
  else if (n.endsWith('_leaves')) {
    if (shears) add(n)
    else {
      const wood = n.replace('_leaves', '')
      if (/^(oak|spruce|birch|jungle|acacia|cherry|dark_oak|pale_oak)$/.test(wood) && random() < (wood === 'jungle' ? 0.025 : 0.05)) add(`${wood}_sapling`)
      if (random() < 0.02) add('stick', between(1, 2))
      if ((wood === 'oak' || wood === 'dark_oak') && random() < 0.005) add('apple')
    }
  } else return null
  return out
}
