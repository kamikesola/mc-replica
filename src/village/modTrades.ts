import { ENCHANTMENTS, setEnchants } from '../items/enchant'
import { isItem, type ItemStack } from '../items/items'
import { modData } from '../mod/content'
import { addProfession, PROFESSIONS } from './professions'
import { addListing } from './trades'

/**
 * mod 加的职业和买卖（v40）：数据文件，不用写脚本。
 *   data/<ns>/villager_profession/<名字>.json   { "name": "珠宝匠", "station": "rubies:ruby_lamp", "color": "#b02038" }
 *   data/<ns>/villager_trade/<随便>.json        一条，或者一个列表：
 *     { "profession": "rubies:jeweler", "level": 1, "want": {"id","count"}, "and": …, "give": {"id","count","enchantments"}, "max_uses": 12, "xp": 2, "price_multiplier": 0.05 }
 * 原版没有这两种文件（它的职业、买卖写死在代码里），格式是自己定的，字段名照着原版存档里的叫法。
 * 写错的那一条跳过，在控制台里说是哪个文件、错在哪。
 */
interface RawStack {
  id: string
  count?: number
  enchantments?: Record<string, number>
}

const count = (n: unknown, what: string, min: number, max: number, normal: number): number => {
  if (n === undefined) return normal
  if (!Number.isInteger(n) || (n as number) < min || (n as number) > max) throw new Error(`${what} 要是 ${min}–${max} 的整数，写的是 ${JSON.stringify(n)}`)
  return n as number
}
function stack(raw: unknown, what: string): ItemStack {
  const r = (typeof raw === 'string' ? { id: raw } : raw) as RawStack | undefined
  if (!r || !isItem(r.id)) throw new Error(`${what} 没有 ${r?.id ?? '写'} 这种物品`)
  const s: ItemStack = { item: r.id, count: count(r.count, `${what}.count`, 1, 64, 1) }
  if (!r.enchantments) return s
  for (const e of Object.keys(r.enchantments)) if (!ENCHANTMENTS.has(e)) throw new Error(`${what} 没有 ${e} 这种附魔`)
  return setEnchants(s, r.enchantments)
}

export function readProfession(id: string, json: unknown): void {
  const r = json as { name?: string; station?: string; color?: string }
  if (!r.station) throw new Error('没写 station（工作方块）')
  const hex = r.color === undefined ? undefined : /^#[0-9a-f]{6}$/i.test(r.color) ? parseInt(r.color.slice(1), 16) : NaN
  if (Number.isNaN(hex)) throw new Error(`color 要写成 #rrggbb，写的是 ${r.color}`)
  addProfession({ id, name: r.name ?? id, station: r.station, color: hex })
}
export function readTrade(json: unknown): void {
  const r = json as Record<string, unknown>
  const who = r.profession as string
  if (!PROFESSIONS.has(who)) throw new Error(`没有 ${who} 这种职业`)
  const mult = r.price_multiplier ?? 0.05
  if (typeof mult !== 'number' || !(mult >= 0)) throw new Error('price_multiplier 要是不小于 0 的数')
  addListing(who, count(r.level, 'level', 1, 5, 1), ['fixed', stack(r.want, 'want'), r.and === undefined ? null : stack(r.and, 'and'), stack(r.give, 'give'), count(r.max_uses, 'max_uses', 1, 9999, 12), count(r.xp, 'xp', 0, 1000, 1), mult])
}

const tell = (what: string, id: string, f: () => void): void => {
  try {
    f()
  } catch (e) {
    console.warn(`${what} ${id}：${(e as Error).message}`)
  }
}
for (const [id, json] of modData('villager_profession')) tell('村民职业', id, () => readProfession(id, json))
for (const [id, json] of modData('villager_trade')) for (const one of Array.isArray(json) ? json : [json]) tell('村民买卖', id, () => readTrade(one))
