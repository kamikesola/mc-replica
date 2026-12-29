import { modData, splitId } from '../mod/content'
import { damageHas } from '../player/vitals'
import DATA from './enchantments.json'
import type { ItemStack } from './items'
import { recipeBook } from './recipes'

/**
 * 附魔（v19，原版 1.21.4 的 Enchantment + EnchantmentHelper）。
 *
 * 1.21 起附魔是数据：每种一个 JSON（data/<命名空间>/enchantment/*.json），写着能附在什么上、多稀有、每级要多少经验，
 * 以及一串“效果”。效果是“在什么条件下，把某个数怎么改”，比如亡灵杀手：
 *
 *   "minecraft:damage": [{
 *     "effect": { "type": "add", "value": { "type": "linear", "base": 2.5, "per_level_above_first": 2.5 } },
 *     "requirements": { "condition": "entity_properties", "entity": "this", "predicate": { "type": "#sensitive_to_smite" } } }]
 *
 * 这里不认识任何一种具体的附魔，只解释这些效果和条件。所以 mod 用同样的格式写一个 JSON 就是一种新附魔（v14 的数据 mod）。
 * 原版的 42 种由 tools/vanilla/gen-enchantments.py 导出（enchantments.json）。
 * 加成、减伤、属性和原版服务端对照过（tests/fixtures/ench19.json）。
 *
 * 原版有、这里还不解释的：灵魂疾行、冰霜行者的走路效果（location_changed），弩、三叉戟、重锤、钓鱼竿的那些（没有这几样东西）。
 */

const f32 = Math.fround
type Json = Record<string, unknown>
type Random = () => number

const ns = (id: string) => (id.includes(':') ? id : `minecraft:${id}`)
const short = (x: unknown) => String(x).replace('minecraft:', '')

interface Cost {
  base: number
  per_level_above_first: number
}
interface RawEnchantment {
  supported_items: string | string[]
  primary_items?: string | string[]
  weight: number
  max_level: number
  min_cost: Cost
  max_cost: Cost
  anvil_cost: number
  slots: string[]
  exclusive_set?: string | string[]
  effects?: Json
  description?: string | { text?: string; fallback?: string; translate?: string }
}

export interface Enchantment {
  id: string
  name: string
  /** 能附在哪些物品上；primary：附魔台里能出的（荆棘只有胸甲能在附魔台出，别的盔甲要用铁砧） */
  supported: Set<string>
  primary: Set<string>
  weight: number
  maxLevel: number
  minCost(level: number): number
  maxCost(level: number): number
  anvilCost: number
  slots: string[]
  exclusive: Set<string>
  curse: boolean
  effects: Json
}

const data = DATA as unknown as {
  enchantments: Record<string, RawEnchantment>
  table: string[]
  curse: string[]
  order: string[]
  itemTags: Record<string, string[]>
  value: Record<string, number>
  repair: Record<string, string[]>
  entityTags: Record<string, string[]>
  transmitter: string[]
}

const NAMES: Record<string, string> = {
  protection: '保护', fire_protection: '火焰保护', feather_falling: '摔落缓冲', blast_protection: '爆炸保护', projectile_protection: '弹射物保护', respiration: '水下呼吸', aqua_affinity: '水下速掘',
  thorns: '荆棘', depth_strider: '深海探索者', frost_walker: '冰霜行者', binding_curse: '绑定诅咒', soul_speed: '灵魂疾行', swift_sneak: '迅捷潜行', sharpness: '锋利', smite: '亡灵杀手',
  bane_of_arthropods: '节肢杀手', knockback: '击退', fire_aspect: '火焰附加', looting: '抢夺', sweeping_edge: '横扫之刃', efficiency: '效率', silk_touch: '精准采集', unbreaking: '耐久', fortune: '时运',
  power: '力量', punch: '冲击', flame: '火矢', infinity: '无限', luck_of_the_sea: '海之眷顾', lure: '饵钓', loyalty: '忠诚', impaling: '穿刺', riptide: '激流', channeling: '引雷', multishot: '多重射击',
  quick_charge: '快速装填', piercing: '穿透', density: '致密', breach: '破甲', wind_burst: '风爆', mending: '经验修补', vanishing_curse: '消失诅咒'
}

// ---------------------------------------------------------------- 表

/** mod 往标签里加的东西（data/<ns>/tags/<kind>/…） */
function modTag(kind: string, tag: string): string[] {
  return modData(`tags/${kind}`).flatMap(([id, json]) => (id === tag ? ((json as { values?: (string | { id: string })[] }).values ?? []).map((v) => (typeof v === 'string' ? v : v.id)) : []))
}

function itemSet(x: string | string[] | undefined): Set<string> {
  const out = new Set<string>()
  const add = (v: string) => {
    if (!v.startsWith('#')) return void out.add(ns(v))
    const t = ns(v.slice(1))
    for (const i of data.itemTags[t] ?? recipeBook.itemTags[t] ?? []) out.add(i)
    for (const i of modTag('item', t)) if (i !== v) add(i)
  }
  for (const v of x === undefined ? [] : Array.isArray(x) ? x : [x]) add(v)
  return out
}

/** mod 附魔的互斥：一个标签、一个 id，或者一串 id */
function idSet(x: string | string[] | undefined): Set<string> {
  const out = new Set<string>()
  for (const v of x === undefined ? [] : Array.isArray(x) ? x : [x]) {
    if (!v.startsWith('#')) out.add(ns(v))
    else {
      const t = ns(v.slice(1))
      // 原版的互斥组：把里面有的那些找出来（enchantments.json 里已经展开了，这里按成员反查）
      const same = /^minecraft:exclusive_set\/(\w+)$/.exec(t)?.[1]
      const first = same && { armor: 'protection', boots: 'depth_strider', bow: 'infinity', crossbow: 'multishot', damage: 'sharpness', mining: 'fortune', riptide: 'riptide' }[same]
      if (first) for (const e of data.enchantments[`minecraft:${first}`].exclusive_set ?? []) out.add(e)
      for (const e of modTag('enchantment', t)) out.add(ns(e))
    }
  }
  return out
}

export const ENCHANTMENTS = new Map<string, Enchantment>()

function register(id: string, r: RawEnchantment): void {
  const supported = itemSet(r.supported_items)
  const cost = (c: Cost) => (level: number) => c.base + c.per_level_above_first * (level - 1)
  const d = r.description
  ENCHANTMENTS.set(id, {
    id,
    name: (typeof d === 'string' ? d : (d?.text ?? d?.fallback)) ?? NAMES[splitId(id)[1]] ?? splitId(id)[1],
    supported,
    primary: r.primary_items === undefined ? supported : itemSet(r.primary_items),
    weight: r.weight,
    maxLevel: r.max_level,
    minCost: cost(r.min_cost),
    maxCost: cost(r.max_cost),
    anvilCost: r.anvil_cost,
    slots: r.slots,
    exclusive: idSet(r.exclusive_set),
    curse: data.curse.includes(id) || modTag('enchantment', 'minecraft:curse').includes(id),
    effects: r.effects ?? {}
  })
}
for (const [id, r] of Object.entries(data.enchantments)) register(id, r)
for (const [id, json] of modData('enchantment')) {
  const r = json as RawEnchantment
  if (!r.supported_items || !r.weight || !r.max_level || !r.min_cost || !r.max_cost || !Array.isArray(r.slots)) throw new Error(`附魔 ${id} 少写了东西（要有 supported_items、weight、max_level、min_cost、max_cost、anvil_cost、slots）`)
  register(id, { ...r, anvil_cost: r.anvil_cost ?? 1 })
}

/** 附魔台里能出的，按原版的顺序；mod 的接在后面（放进 #minecraft:in_enchanting_table 或 #minecraft:non_treasure 标签才有） */
const TABLE = [...new Set([...data.table, ...modTag('enchantment', 'minecraft:non_treasure').map(ns), ...modTag('enchantment', 'minecraft:in_enchanting_table').filter((v) => !v.startsWith('#')).map(ns)])]
  .map((id) => ENCHANTMENTS.get(id))
  .filter((e): e is Enchantment => !!e)

/** 村民卖的附魔书上能有的（v40，原版 #tradeable）：附魔台里的，再加这几种宝藏附魔（贵一倍） */
export const TREASURE = new Set(['binding_curse', 'vanishing_curse', 'frost_walker', 'mending'].map((n) => ns(n)))
export const TRADEABLE = [...TABLE.map((e) => e.id), ...TREASURE]

/** 战利品里随机附魔能出的（原版 #on_random_loot，v21：钓上来的弓、鱼竿、附魔书）：附魔台里的那些，再加几种宝藏附魔 */
const LOOT_POOL = [...new Set([...TABLE, ...['binding_curse', 'vanishing_curse', 'frost_walker', 'mending', ...modTag('enchantment', 'minecraft:on_random_loot').filter((v) => !v.startsWith('#'))].map((id) => ENCHANTMENTS.get(ns(id)))])].filter((e): e is Enchantment => !!e)

/** 按 level 级随机附魔（原版 EnchantmentHelper.enchantItem）；书变成附魔书 */
export function enchantWithLevels(r: Omit<TableRandom, 'setSeed'>, st: ItemStack, level: number): ItemStack {
  return applyTable(st, selectEnchantments(r, st, level, LOOT_POOL).map(([e, l]) => [e.id, l]))
}

/** 随便来一种附魔（v29，原版 EnchantRandomlyFunction，战利品箱里的附魔书）：书什么都行，别的只要用得上的。options：只在这几种里挑（v31，猪灵换来的灵魂疾行） */
export function enchantRandomly(r: Pick<TableRandom, 'nextInt'>, st: ItemStack, options?: string | string[]): ItemStack {
  const from = options === undefined || String(options).startsWith('#') ? LOOT_POOL : [options].flat().map((id) => ENCHANTMENTS.get(ns(id))).filter((e): e is Enchantment => !!e)
  const pool = from.filter((e) => st.item === BOOK || e.supported.has(st.item))
  if (!pool.length) return st
  const e = pool[r.nextInt(pool.length)]
  const level = e.maxLevel > 1 ? 1 + r.nextInt(e.maxLevel) : 1
  return setEnchants(st.item === BOOK ? { ...st, item: ENCHANTED_BOOK } : st, { [e.id]: level })
}

export const BOOKSHELF_TRANSMITTER = new Set(data.transmitter)

/** 附魔能力（原版 minecraft:enchantable）：越高越容易出好的；0 上不了附魔台 */
export const enchantability = (item: string): number => data.value[item] ?? 0
/** 铁砧上能用 b 修 a 吗 */
export const repairsWith = (a: string, b: string): boolean => data.repair[a]?.includes(b) ?? false

// ---------------------------------------------------------------- 物品上的附魔

export const BOOK = 'minecraft:book'
export const ENCHANTED_BOOK = 'minecraft:enchanted_book'

/** 写在物品上的（附魔书是“存着的”） */
export const enchantsOf = (st: ItemStack | null | undefined): Record<string, number> => st?.ench ?? {}
export const isEnchanted = (st: ItemStack | null | undefined): boolean => !!st?.ench && Object.keys(st.ench).length > 0
/** 换掉附魔（空的就去掉这个字段） */
export function setEnchants(st: ItemStack, e: Record<string, number>): ItemStack {
  const out = { ...st }
  delete out.ench
  if (Object.keys(e).length) out.ench = { ...e }
  return out
}
/** 起作用的附魔：附魔书拿在手上不算 */
function* active(st: ItemStack | null | undefined): Iterable<[Enchantment, number]> {
  if (!st?.ench || st.item === ENCHANTED_BOOK) return
  for (const [id, level] of Object.entries(st.ench)) {
    const e = ENCHANTMENTS.get(id)
    if (e && level > 0) yield [e, level]
  }
}
export const enchantLevel = (st: ItemStack | null | undefined, id: string): number => (st?.item === ENCHANTED_BOOK ? 0 : (st?.ench?.[ns(id)] ?? 0))

export const compatible = (a: Enchantment, b: Enchantment): boolean => a !== b && !a.exclusive.has(b.id) && !b.exclusive.has(a.id)

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
/** “锋利 V”、“精准采集”（原版 Enchantment.getFullname：最高就一级的不写数字） */
export function enchantName(id: string, level: number): string {
  const e = ENCHANTMENTS.get(id)
  if (!e) return id
  return level === 1 && e.maxLevel === 1 ? e.name : `${e.name} ${ROMAN[level] ?? level}`
}
/** 说明文字的顺序（原版 #tooltip_order，不在里面的排最后） */
export const sortedEnchants = (st: ItemStack): [string, number][] => {
  const k = (id: string) => (data.order.indexOf(id) + 1 || 1000)
  return Object.entries(enchantsOf(st)).sort(([a], [b]) => k(a) - k(b))
}

// ---------------------------------------------------------------- 数和条件

/** 原版 LevelBasedValue：跟着等级变的数 */
function levelValue(v: unknown, level: number): number {
  if (typeof v === 'number') return f32(v)
  const o = v as Json
  switch (short(o.type)) {
    case 'constant':
      return f32(Number(o.value))
    case 'linear':
      return f32(f32(Number(o.base)) + f32(f32(Number(o.per_level_above_first)) * (level - 1)))
    case 'levels_squared':
      return f32(level * level + Number(o.added))
    case 'clamped':
      return Math.min(Math.max(levelValue(o.value, level), Number(o.min)), Number(o.max))
    case 'fraction': {
      const d = levelValue(o.denominator, level)
      return d === 0 ? 0 : f32(levelValue(o.numerator, level) / d)
    }
    case 'lookup': {
      const list = o.values as number[]
      return level <= list.length ? f32(list[level - 1]) : levelValue(o.fallback, level)
    }
    default:
      return 0
  }
}

/** 原版 EnchantmentValueEffect：把 x 怎么改 */
function valueEffect(e: Json, level: number, random: Random, x: number): number {
  switch (short(e.type)) {
    case 'add':
      return f32(x + levelValue(e.value, level))
    case 'multiply':
      return f32(x * levelValue(e.factor, level))
    case 'set':
      return levelValue(e.value, level)
    case 'remove_binomial': {
      // x 里的每一点各有 chance 的机会不算（耐久）
      const p = levelValue(e.chance, level)
      let n = 0
      for (let i = 0; i < x; i++) if (random() < p) n++
      return x - n
    }
    case 'all_of':
      return (e.effects as Json[]).reduce((a, y) => valueEffect(y, level, random, a), x)
    default:
      return x
  }
}

export interface EnchantContext {
  random?: Random
  /** 附魔所在的物品（match_tool） */
  tool?: string
  /** 伤害类型（"player_attack"）；direct：是不是亲手打的（箭、爆炸不是） */
  damage?: string
  direct?: boolean
  /** 挨打的、动手的、直接碰到的（箭） */
  victim?: string
  attacker?: string
  directAttacker?: string
}

const inEntityTag = (tag: string, kind: string) => (data.entityTags[ns(tag)] ?? modTag('entity_type', ns(tag))).includes(ns(kind))

/** 原版的战利品条件，附魔用到的那些；不认识的一律不满足 */
function condition(c: Json | undefined, level: number, ctx: EnchantContext): boolean {
  if (!c) return true
  switch (short(c.condition)) {
    case 'all_of':
      return (c.terms as Json[]).every((t) => condition(t, level, ctx))
    case 'any_of':
      return (c.terms as Json[]).some((t) => condition(t, level, ctx))
    case 'inverted':
      return !condition(c.term as Json, level, ctx)
    case 'random_chance': {
      const p = c.chance as number | Json
      return (ctx.random ?? Math.random)() < (typeof p === 'number' ? p : levelValue(short(p.type) === 'enchantment_level' ? p.amount : p, level))
    }
    case 'damage_source_properties': {
      const p = (c.predicate ?? {}) as { tags?: { id: string; expected: boolean }[]; is_direct?: boolean }
      if (ctx.damage === undefined) return false
      if (p.is_direct !== undefined && p.is_direct !== !!ctx.direct) return false
      return (p.tags ?? []).every((t) => damageHas(ctx.damage!, short(t.id)) === t.expected)
    }
    case 'entity_properties': {
      const p = (c.predicate ?? {}) as Json
      const kind = c.entity === 'this' ? ctx.victim : c.entity === 'direct_attacker' ? ctx.directAttacker : ctx.attacker
      if (!kind || Object.keys(p).some((k) => k !== 'type')) return false
      const list = p.type === undefined ? [] : Array.isArray(p.type) ? (p.type as string[]) : [String(p.type)]
      return !list.length || list.some((t) => (t.startsWith('#') ? inEntityTag(t.slice(1), kind) : ns(t) === ns(kind)))
    }
    case 'match_tool': {
      const p = (c.predicate ?? {}) as { items?: string | string[] }
      return !!ctx.tool && (p.items === undefined || itemSet(p.items).has(ctx.tool))
    }
    default:
      return false
  }
}

type Conditional = { effect: Json; requirements?: Json; enchanted?: string; affected?: string }
const list = (e: Enchantment, component: string) => (e.effects[`minecraft:${component}`] ?? []) as Conditional[]

/** 一件物品上的附魔把 x 改成多少（原版 runIterationOnItem + MutableFloat） */
function itemValue(component: string, st: ItemStack | null | undefined, x: number, ctx: EnchantContext): number {
  const c = { ...ctx, tool: ctx.tool ?? st?.item }
  let v = f32(x)
  for (const [e, level] of active(st)) for (const f of list(e, component)) if (condition(f.requirements, level, c)) v = valueEffect(f.effect, level, ctx.random ?? Math.random, v)
  return v
}

export type Slot = 'mainhand' | 'offhand' | 'feet' | 'legs' | 'chest' | 'head'
export type Equipment = Partial<Record<Slot, ItemStack | null>>
const matches = (e: Enchantment, slot: Slot) => e.slots.some((s) => s === 'any' || s === slot || (s === 'hand' && slot.endsWith('hand')) || (s === 'armor' && !slot.endsWith('hand')))
function* equipped(eq: Equipment): Iterable<[Enchantment, number, Slot, ItemStack]> {
  for (const [slot, st] of Object.entries(eq) as [Slot, ItemStack | null][]) for (const [e, level] of active(st)) if (matches(e, slot)) yield [e, level, slot, st!]
}

// ---------------------------------------------------------------- 游戏里问的问题

/** 加上附魔以后的伤害（锋利、亡灵杀手、节肢杀手；力量是箭射中时） */
export const enchantDamage = (weapon: ItemStack | null | undefined, x: number, ctx: EnchantContext): number => itemValue('damage', weapon, x, ctx)
/** 多击退几级（击退、冲击） */
export const enchantKnockback = (weapon: ItemStack | null | undefined, ctx: EnchantContext): number => itemValue('knockback', weapon, 0, ctx)
/** 掉 n 点耐久，耐久附魔以后真掉几点 */
export const durabilityLoss = (st: ItemStack, n: number, random: Random = Math.random): number => Math.trunc(itemValue('item_damage', st, n, { random }))
/** 射一箭用掉几支（无限：0） */
export const ammoUse = (bow: ItemStack | null | undefined, ammo: string): number => Math.trunc(itemValue('ammo_use', bow, 1, { tool: ammo }))
/** 挖矿给的经验（精准采集：0） */
export const enchantBlockXp = (tool: ItemStack | null | undefined, n: number): number => Math.trunc(itemValue('block_experience', tool, n, {}))
/** n 点经验能修几点耐久（经验修补：× 2） */
export const xpRepair = (st: ItemStack, n: number): number => Math.trunc(itemValue('repair_with_xp', st, n, {}))
/** 钓鱼（v21）：海之眷顾加几点运气；饵钓少等几 tick（每级 5 秒） */
export const fishingLuck = (rod: ItemStack | null | undefined): number => Math.trunc(itemValue('fishing_luck_bonus', rod, 0, {}))
export const fishingSpeed = (rod: ItemStack | null | undefined): number => Math.trunc(f32(itemValue('fishing_time_reduction', rod, 0, {}) * 20))
export const hasEnchantEffect = (st: ItemStack | null | undefined, component: string): boolean => [...active(st)].some(([e]) => `minecraft:${component}` in e.effects)

/** 射出去的箭要着火几秒（火矢） */
export function projectileFire(bow: ItemStack | null | undefined): number {
  let s = 0
  for (const [e, level] of active(bow)) for (const f of list(e, 'projectile_spawned')) if (short(f.effect.type) === 'ignite') s = Math.max(s, levelValue(f.effect.duration, level))
  return s
}

/** 身上穿的一共减几点伤（原版 getDamageProtection；CombatRules 里最多算 20，每点 4%） */
export function damageProtection(eq: Equipment, damage: string, direct = true): number {
  let v = 0
  for (const [e, level] of equipped(eq)) for (const f of list(e, 'damage_protection')) if (condition(f.requirements, level, { damage, direct })) v = valueEffect(f.effect, level, Math.random, v)
  return v
}
/** 完全不怕这种伤吗（冰霜行者：岩浆块） */
export function damageImmune(eq: Equipment, damage: string): boolean {
  for (const [e, level] of equipped(eq)) for (const f of list(e, 'damage_immunity')) if (condition(f.requirements, level, { damage })) return true
  return false
}

/** 附魔给的属性加成（原版 AttributeModifier）：[属性, 加多少, 怎么加] */
export function enchantAttributes(eq: Equipment): [string, number, string][] {
  const out: [string, number, string][] = []
  for (const [e, level] of equipped(eq)) for (const a of (e.effects['minecraft:attributes'] ?? []) as Json[]) out.push([short(a.attribute), levelValue(a.amount, level), short(a.operation)])
  return out
}
/** 某个属性加上附魔以后是多少（原版 AttributeInstance.calculateValue） */
export function attributeValue(mods: [string, number, string][], name: string, base: number): number {
  const of = (op: string) => mods.filter((m) => m[0] === name && m[2] === op).map((m) => m[1])
  const b = of('add_value').reduce((a, x) => a + x, base)
  return of('add_multiplied_total').reduce((a, x) => a * (1 + x), of('add_multiplied_base').reduce((a, x) => a + b * x, b))
}

/** 打中以后发生的事（原版 post_attack）：给谁、做什么 */
export type PostAttack =
  | { on: 'victim' | 'attacker'; do: 'ignite'; seconds: number }
  | { on: 'victim' | 'attacker'; do: 'effect'; id: string; amplifier: number; ticks: number }
  | { on: 'victim' | 'attacker'; do: 'damage'; type: string; amount: number }
  /** 附魔在的那件东西掉耐久（荆棘） */
  | { on: 'item'; do: 'wear'; slot: Slot; amount: number }

/** role：eq 是动手的那边（火焰附加）还是挨打的那边（荆棘） */
export function postAttack(eq: Equipment, role: 'attacker' | 'victim', ctx: EnchantContext): PostAttack[] {
  const random = ctx.random ?? Math.random
  const out: PostAttack[] = []
  for (const [e, level, slot, st] of equipped(eq))
    for (const f of list(e, 'post_attack')) {
      if (f.enchanted !== role || !condition(f.requirements, level, { ...ctx, tool: st.item })) continue
      const on = f.affected === 'attacker' || f.affected === 'damaging_entity' ? 'attacker' : 'victim'
      const between = (a: unknown, b: unknown) => {
        const lo = levelValue(a, level)
        return lo + random() * (levelValue(b, level) - lo)
      }
      const run = (x: Json): void => {
        const t = short(x.type)
        if (t === 'all_of') (x.effects as Json[]).forEach(run)
        else if (t === 'ignite') out.push({ on, do: 'ignite', seconds: levelValue(x.duration, level) })
        else if (t === 'apply_mob_effect') {
          const to = x.to_apply as string | string[]
          const id = Array.isArray(to) ? to[Math.floor(random() * to.length)] : to
          out.push({ on, do: 'effect', id: short(id), amplifier: Math.max(0, Math.round(between(x.min_amplifier, x.max_amplifier))), ticks: Math.round(between(x.min_duration, x.max_duration) * 20) })
        } else if (t === 'damage_entity') out.push({ on, do: 'damage', type: short(x.damage_type), amount: f32(between(x.min_damage, x.max_damage)) })
        else if (t === 'change_item_damage') out.push({ on: 'item', do: 'wear', slot, amount: Math.trunc(levelValue(x.amount, level)) })
      }
      run(f.effect)
    }
  return out
}

// ---------------------------------------------------------------- 附魔台（原版 EnchantmentMenu）

/** 原版 RandomSource 里用到的几个（LegacyRandomSource） */
export interface TableRandom {
  setSeed(seed: bigint): void
  nextInt(bound: number): number
  nextFloat(): number
}

/** 书架的位置：旁边 5 × 5 的一圈，和附魔台同高、高一格，一共 32 个 */
export const BOOKSHELF_OFFSETS: [number, number, number][] = []
for (let y = 0; y <= 1; y++) for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) if (Math.abs(x) === 2 || Math.abs(z) === 2) BOOKSHELF_OFFSETS.push([x, y, z])

/** 能用的书架数：中间那格要是空的（草、火把以外能替换的方块也行） */
export function countBookshelves(name: (x: number, y: number, z: number) => string, x: number, y: number, z: number): number {
  let n = 0
  for (const [dx, dy, dz] of BOOKSHELF_OFFSETS)
    if (name(x + dx, y + dy, z + dz) === 'minecraft:bookshelf' && BOOKSHELF_TRANSMITTER.has(name(x + Math.trunc(dx / 2), y + dy, z + Math.trunc(dz / 2)))) n++
  return n
}

export interface TableOption {
  /** 要多少级（0 = 这一格没有） */
  cost: number
  /** 真正会得到的（界面上只显示其中一个） */
  result: [string, number][]
  /** 显示哪一个 */
  clue: [string, number] | null
}

/** 能不能放上附魔台：有附魔能力，还没附过魔 */
export const canEnchant = (st: ItemStack | null): boolean => !!st && enchantability(st.item) > 0 && !isEnchanted(st)

/** 三个选项（原版 slotsChanged）：同一个种子、同一样东西、同样多的书架，永远是同样的三个 */
export function tableOptions(r: TableRandom, seed: number, st: ItemStack | null, shelves: number): TableOption[] {
  const none = { cost: 0, result: [], clue: null }
  if (!canEnchant(st)) return [none, none, none]
  r.setSeed(BigInt(seed))
  const costs = [0, 1, 2].map((slot) => {
    const c = optionCost(r, slot, shelves)
    return c < slot + 1 ? 0 : c
  })
  return costs.map((cost, slot): TableOption => {
    if (!cost) return none
    r.setSeed(BigInt((seed + slot) | 0))
    const result = selectEnchantments(r, st!, cost)
    if (st!.item === BOOK && result.length > 1) result.splice(r.nextInt(result.length), 1)
    const clue = result.length ? result[r.nextInt(result.length)] : null
    return { cost, result: result.map(([e, l]) => [e.id, l]), clue: clue && [clue[0].id, clue[1]] }
  })
}

/** 原版 EnchantmentHelper.getEnchantmentCost */
function optionCost(r: TableRandom, slot: number, shelves: number): number {
  const p = Math.min(shelves, 15)
  const i = r.nextInt(8) + 1 + (p >> 1) + r.nextInt(p + 1)
  if (slot === 0) return Math.max(Math.trunc(i / 3), 1)
  return slot === 1 ? Math.trunc((i * 2) / 3) + 1 : Math.max(i, p * 2)
}

/** 原版 selectEnchantment：先按附魔能力把等级晃一晃，抽一个，然后一次比一次难地再抽 */
export function selectEnchantments(r: Omit<TableRandom, 'setSeed'>, st: ItemStack, cost: number, from: readonly Enchantment[] = TABLE): [Enchantment, number][] {
  const v = enchantability(st.item)
  if (v <= 0) return []
  cost += 1 + r.nextInt(Math.trunc(v / 4) + 1) + r.nextInt(Math.trunc(v / 4) + 1)
  const f = f32(f32(f32(r.nextFloat() + r.nextFloat()) - 1) * f32(0.15))
  cost = Math.max(1, Math.floor(f32(cost + f32(cost * f)) + 0.5))
  // 每种附魔取这个等级够得着的最高一级
  let pool: [Enchantment, number][] = []
  for (const e of from) {
    if (!e.primary.has(st.item) && st.item !== BOOK) continue
    for (let l = e.maxLevel; l >= 1; l--)
      if (cost >= e.minCost(l) && cost <= e.maxCost(l)) {
        pool.push([e, l])
        break
      }
  }
  const out: [Enchantment, number][] = []
  const pick = () => {
    let k = r.nextInt(pool.reduce((a, [e]) => a + e.weight, 0))
    out.push(pool.find(([e]) => (k -= e.weight) < 0)!)
  }
  if (!pool.length) return out
  pick()
  while (r.nextInt(50) <= cost) {
    const last = out[out.length - 1][0]
    pool = pool.filter(([e]) => compatible(last, e))
    if (!pool.length) break
    pick()
    cost = Math.trunc(cost / 2)
  }
  return out
}

/** 附上去：书变成附魔书 */
export function applyTable(st: ItemStack, result: [string, number][]): ItemStack {
  return setEnchants({ ...st, item: st.item === BOOK ? ENCHANTED_BOOK : st.item, count: 1 }, Object.fromEntries(result))
}
