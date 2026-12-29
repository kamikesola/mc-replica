import { applyTable, ENCHANTMENTS, selectEnchantments, setEnchants, TRADEABLE, TREASURE, type TableRandom } from '../items/enchant'
import { isItem, maxStack, type ItemStack } from '../items/items'
import POTION_DATA from '../items/potions.json'
import { POTIONS } from '../items/potions'
import type { VillagerType } from './professions'
import RAW from './trades.json'

/**
 * 买卖（v40，原版 VillagerTrades、MerchantOffer）。
 *
 * 每种职业分 5 级，每级有一串“可能会挂出来的”（trades.json），升到这一级的时候随机挑 2 条挂上，以后不变。
 *
 * 一条买卖 Offer 的价钱：
 *   原价 base × (1 + 涨价系数 × 抢手程度) + 特价，最少 1，最多一叠
 *   抢手程度 demand：每次补货 += 卖掉几次 − 剩几次。老是买光就越来越贵，没人买就跌回去（最低还是原价）
 *   特价 special：对这个玩家的好恶（gossip.ts）、村庄英雄打折，开界面的时候算，关了就清掉
 */

export type Listing =
  | ['buy', string, number, number, number, number]
  | ['sell', string, number, number, number, number, number]
  | ['swap', string, number, number, string, number, number, number, number]
  | ['enchanted', string, number, number, number, number]
  | ['book', number]
  | ['dyed', string, number, number, number]
  | ['arrows', string, number, string, number, number, number, number]
  | ['stew', string, number, number, number]
  | ['boat', Partial<Record<VillagerType, string>>, number, number, number]
  | ['map', number, string, number, number]
  /** mod 写的：要什么、还要什么、给什么，都定死的 */
  | ['fixed', ItemStack, ItemStack | null, ItemStack, number, number, number]

const TABLE = RAW as unknown as Record<string, Listing[][]>

export const EMERALD = 'minecraft:emerald'
const f32 = Math.fround
const stack = (item: string, count = 1): ItemStack => ({ item, count })

/** 一条买卖 */
export interface Offer {
  /** 要什么（原价）；第二样可以没有 */
  a: ItemStack
  b: ItemStack | null
  sell: ItemStack
  uses: number
  max: number
  /** 村民得多少经验 */
  xp: number
  /** 涨价系数（priceMultiplier） */
  mult: number
  demand: number
  special: number
  /** 玩家得不得经验球（原版 rewardExp，村民的都给） */
  gives: boolean
}
export type OfferSave = Omit<Offer, 'special'>

export function offer(a: ItemStack, b: ItemStack | null, sell: ItemStack, max: number, xp: number, mult: number): Offer {
  return { a, b, sell, uses: 0, max, xp, mult: f32(mult), demand: 0, special: 0, gives: true }
}

/** 现在要几个（原版 getModifiedCostCount） */
export function price(o: Offer): number {
  const more = Math.max(0, Math.floor(f32(f32(o.a.count * o.demand) * o.mult)))
  return Math.min(Math.max(o.a.count + more + o.special, 1), maxStack(o.a.item))
}
export const soldOut = (o: Offer): boolean => o.uses >= o.max
/** 补货的时候算抢手程度（原版 updateDemand） */
export const updateDemand = (o: Offer): void => void (o.demand += o.uses - (o.max - o.uses))
/** 特价：好名声、村庄英雄 */
export const discount = (o: Offer, n: number): void => void (o.special += n)

/** 要的东西对不对（原版 ItemCost.test：看是不是那种物品；附魔、名字不管） */
const pays = (need: ItemStack, got: ItemStack | null): boolean => !!got && got.item === need.item
/** 放上来的两样够不够（原版 satisfiedBy） */
export function satisfied(o: Offer, a: ItemStack | null, b: ItemStack | null): boolean {
  if (!pays(o.a, a) || a!.count < price(o)) return false
  return o.b ? pays(o.b, b) && b!.count >= o.b.count : !b
}
/** 收钱：放上来的两样各扣掉多少（原版 take）；不够返回 false */
export function take(o: Offer, a: ItemStack | null, b: ItemStack | null): boolean {
  if (!satisfied(o, a, b)) return false
  a!.count -= price(o)
  if (o.b) b!.count -= o.b.count
  return true
}

// ---------------------------------------------------------------- 挂什么出来

export interface TradeRandom {
  nextInt(bound: number): number
  nextFloat(): number
}
/** 谁在挂：哪里人；找不找得到地图上那种地方 */
export interface Trader {
  type: VillagerType
  map?(where: string): ItemStack | null
}

/** 能酿出来的、有效果的药水（原版 TippedArrowForItemsAndEmeralds 从这里面挑） */
const BREWABLE: string[] = (() => {
  const made = new Set(Object.values(POTION_DATA.brew as Record<string, Record<string, string>>).flatMap((m) => Object.values(m)))
  return Object.keys(POTION_DATA.potions).filter((k) => made.has(k) && (POTIONS.get(`minecraft:${k}`)?.effects.length ?? 0) > 0)
})()

/** 16 种染料的颜色（原版 DyeColor.getTextureDiffuseColor），顺序和 mob.ts 的 DYE 一样 */
export const DYE_RGB = [16383998, 16351261, 13061821, 3847130, 16701501, 8439583, 15961002, 4673362, 10329495, 1481884, 8991416, 3949738, 8606770, 6192150, 11546150, 1908001]
/** 几种染料混在一起是什么颜色（原版 DyedItemColor.applyDyes） */
export function mixDyes(list: number[]): number {
  const sum = [0, 0, 0]
  let bright = 0
  for (const c of list) {
    const rgb = [(c >> 16) & 255, (c >> 8) & 255, c & 255]
    bright += Math.max(...rgb)
    rgb.forEach((v, i) => (sum[i] += v))
  }
  const avg = sum.map((v) => Math.trunc(v / list.length))
  const k = f32(bright / list.length)
  const top = Math.max(...avg)
  const [r, g, b] = avg.map((v) => Math.trunc(f32(f32(v * k) / top)))
  return (r << 16) | (g << 8) | b
}

/** 照着一条挂法开出一条买卖（原版 VillagerTrades 里那些 ItemListing.getOffer）；开不出来是 null */
export function open(l: Listing, who: Trader, r: TradeRandom): Offer | null {
  switch (l[0]) {
    case 'buy':
      return offer(stack(l[1], l[2]), null, stack(EMERALD), l[3], l[4], l[5])
    case 'sell':
      return offer(stack(EMERALD, l[3]), null, stack(l[1], l[2]), l[4], l[5], l[6])
    case 'swap':
      return offer(stack(EMERALD, l[3]), stack(l[1], l[2]), stack(l[4], l[5]), l[6], l[7], l[8])
    case 'enchanted': {
      const level = 5 + r.nextInt(15)
      const st = applyTable(stack(l[1]), selectEnchantments(r as TableRandom, stack(l[1]), level).map(([e, n]) => [e.id, n]))
      return offer(stack(EMERALD, Math.min(l[2] + level, 64)), null, st, l[3], l[4], l[5])
    }
    case 'book': {
      const id = TRADEABLE[r.nextInt(TRADEABLE.length)]
      const max = ENCHANTMENTS.get(id)!.maxLevel
      const level = max > 1 ? 1 + r.nextInt(max) : 1
      let cost = 2 + r.nextInt(5 + level * 10) + 3 * level
      if (TREASURE.has(id)) cost *= 2
      return offer(stack(EMERALD, Math.min(cost, 64)), stack('minecraft:book'), setEnchants(stack('minecraft:enchanted_book'), { [id]: level }), 12, l[1], 0.2)
    }
    case 'dyed': {
      const dye = () => DYE_RGB[r.nextInt(16)]
      const list = [dye()]
      if (r.nextFloat() > f32(0.7)) list.push(dye())
      if (r.nextFloat() > f32(0.8)) list.push(dye())
      return offer(stack(EMERALD, l[2]), null, { ...stack(l[1]), dye: mixDyes(list) }, l[3], l[4], 0.2)
    }
    case 'arrows':
      return offer(stack(EMERALD, l[5]), stack(l[1], l[2]), { ...stack(l[3], l[4]), potion: `minecraft:${BREWABLE[r.nextInt(BREWABLE.length)]}` }, l[6], l[7], 0.05)
    case 'stew':
      return offer(stack(EMERALD), null, { ...stack('minecraft:suspicious_stew'), stew: [l[1], l[2]] }, 12, l[3], l[4])
    case 'boat':
      return offer(stack(l[1][who.type]!, l[2]), null, stack(EMERALD), l[3], l[4], 0.05)
    case 'fixed':
      return offer({ ...l[1] }, l[2] && { ...l[2] }, structuredClone(l[3]), l[4], l[5], l[6])
    case 'map': {
      const map = who.map?.(l[2])
      return map ? offer(stack(EMERALD, l[1]), stack('minecraft:compass'), map, l[3], l[4], 0.2) : null
    }
  }
}

/** mod 加的：职业 → 级 → 挂法 */
const EXTRA = new Map<string, Listing[][]>()
export function addListing(profession: string, level: number, l: Listing): void {
  const all = EXTRA.get(profession) ?? [[], [], [], [], []]
  all[level - 1].push(l)
  EXTRA.set(profession, all)
}

export const listings = (profession: string, level: number): Listing[] => [...(TABLE[profession]?.[level - 1] ?? []), ...(EXTRA.get(profession)?.[level - 1] ?? [])]

/** 到了这一级，挂 2 条出来（原版 updateTrades → addOffersFromItemListings）：挑过的不再挑，开不出来的换一条 */
export function newOffers(profession: string, level: number, who: Trader, r: TradeRandom, n = 2): Offer[] {
  const left = listings(profession, level)
  const out: Offer[] = []
  while (out.length < n && left.length) {
    const o = open(left.splice(r.nextInt(left.length), 1)[0], who, r)
    if (o && isItem(o.sell.item) && isItem(o.a.item)) out.push(o)
  }
  return out
}

// ---------------------------------------------------------------- 存档

export const saveOffers = (list: Offer[]): OfferSave[] => list.map(({ special: _, ...o }) => structuredClone(o))
export const loadOffers = (list: OfferSave[] | undefined): Offer[] => (list ?? []).map((o) => ({ ...structuredClone(o), special: 0 }))
