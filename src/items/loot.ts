import { BLOCK_OF, NAME_BY_BLOCK, propOf } from '../terrain/blocks'
import { blockLootTable } from '../mod/content'
import { enchantLevel, enchantRandomly, enchantWithLevels } from './enchant'
import { maxDamage } from './tools'
import { withCount } from './inventory'
import type { ItemStack } from './items'
import { inItemTag } from './recipes'
import { cookingRecipe } from './smelting'

/** 掉东西的那只生物（v11，实体的战利品表用）：着火了吗（掉熟肉）、羊的颜色和剪没剪过 */
export interface LootEntity {
  kind: string
  onFire: boolean
  color?: string
  sheared?: boolean
  /** v27：史莱姆多大 */
  size?: number
  /** v11.1：是被玩家打死的吗（原版 killed_by_player：最后一次被玩家打在 100 tick 以内）；不写当作是 */
  killedByPlayer?: boolean
  /** v19：玩家手上拿的（抢夺看它）；melee：是用它亲手打死的（火焰附加的剑打死的猪掉熟肉） */
  weapon?: ItemStack | null
  melee?: boolean
}

/** v19：挖方块用的东西：带附魔的一组，或者只是物品名 */
/** v21：钓鱼的表要看的：海之眷顾几级、是不是开阔水面（宝藏）、什么群系（丛林里能钓到竹子） */
export interface FishingContext {
  luck: number
  open: boolean
  biome?: string
}

/** 原版 RandomSource 里战利品表用到的 */
export interface LootRandom {
  nextInt(bound: number): number
  nextFloat(): number
}

export type LootTool = ItemStack | string | undefined | null

/**
 * 战利品表（v10，原版 LootTable）：方块被挖掉时掉什么。原版每种方块一个 JSON（data/minecraft/loot_table/blocks/），比如：
 *
 *   石头      → 圆石（要用镐，见 blocks.NEEDS_TOOL）
 *   草方块    → 泥土（用精准采集的工具才掉草方块）
 *   矮草      → 用剪刀掉矮草，否则 1/8 的概率掉小麦种子
 *   橡树树叶  → 用剪刀或精准采集掉树叶，否则 1/20 掉树苗、1/50 掉木棍、1/200 掉苹果
 *
 * 一个表有几个“池”（pool），每个池抽 rolls 次，每次从满足条件的条目里按权重抽一个，再按函数改数量。
 * 这里实现了方块表里常用的那些条件、条目、函数。v10.1 起有了工具：match_tool 会看手上拿的是什么（剪刀剪树叶掉树叶、
 * 剪草掉草）。v19 起有了附魔：精准采集、时运（apply_bonus、table_bonus）、抢夺（enchanted_count_increase、random_chance_with_enchanted_bonus）。
 */

type Json = Record<string, unknown>
const f32 = Math.fround
type NumberProvider = number | { type?: string; min?: NumberProvider; max?: NumberProvider; n?: NumberProvider; p?: NumberProvider; value?: NumberProvider }

export class LootTables {
  constructor(
    /** 表名（"minecraft:blocks/stone"）→ JSON */
    private readonly tables: Map<string, Json>,
    private readonly random: () => number = Math.random
  ) {}

  get size(): number {
    return this.tables.size
  }

  /** 挖的时候手上拿的物品（v10.1，match_tool 用） */
  private tool: string | undefined
  /** v19：看附魔的那件东西（挖的工具，或者打死它时手上拿的） */
  private enchanted: ItemStack | null = null
  /** v11：实体的表——是谁掉的 */
  private entity: LootEntity | undefined
  /** v11.1：被爆炸炸掉的方块——爆炸的半径（每个掉落物 1 / 半径 的概率留下来） */
  private explosionRadius: number | undefined

  /**
   * 生物死了 / 被剪毛时掉的东西（v11）：table 是表名（"minecraft:entities/pig"、"minecraft:shearing/sheep"），没有表返回 null。
   * 表里引用别的表（羊按颜色引用 entities/sheep/white……）要先读进来（lootLoader.loadLootTable 会顺着引用读）
   */
  entityDrops(table: string, entity: LootEntity): ItemStack[] | null {
    this.tool = undefined
    this.enchanted = entity.killedByPlayer === false ? null : (entity.weapon ?? null)
    this.explosionRadius = undefined
    this.entity = entity
    const out = this.roll(table, -1)
    this.entity = undefined
    if (out === null) return null
    const merged = new Map<string, number>()
    for (const st of out) if (st.count > 0) merged.set(st.item, (merged.get(st.item) ?? 0) + st.count)
    return [...merged].map(([item, count]) => ({ item, count }))
  }

  /** v21：钓鱼（"minecraft:gameplay/fishing"） */
  private hook: FishingContext | undefined
  /** 原版的随机数（只有和原版对照的测试给） */
  private rng: LootRandom | undefined

  /** 钓上来什么（v21）：一次一样，带着磨损和附魔。没有表返回 null */
  fishing(ctx: FishingContext, rng?: LootRandom, table = 'minecraft:gameplay/fishing'): ItemStack[] | null {
    this.tool = 'minecraft:fishing_rod'
    this.enchanted = null
    this.explosionRadius = undefined
    this.entity = undefined
    this.hook = ctx
    this.rng = rng ?? { nextInt: (n) => Math.floor(this.random() * n), nextFloat: () => this.random() }
    const out = this.roll(table, -1)
    this.hook = undefined
    this.rng = undefined
    return out && out.filter((st) => st.count > 0)
  }

  /**
   * 战利品箱里有什么（v29，原版 LootTable.fill）：种子定了就定了。返回每一格；没有这张表返回 null。
   *   摇出来的东西 → 个数多的随机拆成几份（空格够的话）→ 打乱 → 随机放进空格里
   */
  chest(table: string, rng: LootRandom, slots = 27): (ItemStack | null)[] | null {
    this.tool = undefined
    this.enchanted = null
    this.explosionRadius = undefined
    this.entity = undefined
    this.rng = rng
    const rolled = this.roll(table, -1)?.filter((st) => st.count > 0)
    this.rng = undefined
    if (!rolled) return null
    const shuffle = <T>(l: T[]) => {
      for (let i = l.length; i > 1; i--) {
        const j = rng.nextInt(i)
        ;[l[i - 1], l[j]] = [l[j], l[i - 1]]
      }
    }
    const free = Array.from({ length: slots }, (_, i) => i)
    shuffle(free)
    const between = (a: number, b: number) => (a >= b ? a : a + rng.nextInt(b - a + 1))
    const items = rolled.filter((st) => st.count === 1)
    const big = rolled.filter((st) => st.count > 1)
    while (slots - items.length - big.length > 0 && big.length) {
      const st = big.splice(between(0, big.length - 1), 1)[0]
      const n = between(1, Math.floor(st.count / 2))
      for (const part of [withCount(st, st.count - n), withCount(st, n)]) (part.count > 1 && rng.nextInt(2) === 1 ? big : items).push(part)
    }
    items.push(...big)
    shuffle(items)
    const out: (ItemStack | null)[] = new Array(slots).fill(null)
    for (const st of items) {
      if (!free.length) break
      out[free.pop()!] = st
    }
    return out
  }

  /** 摇一张普通的表（v31：和猪灵换东西）。没有表返回 null */
  gift(table: string, rng?: LootRandom): ItemStack[] | null {
    this.tool = undefined
    this.enchanted = null
    this.explosionRadius = undefined
    this.entity = undefined
    this.rng = rng ?? { nextInt: (n) => Math.floor(this.random() * n), nextFloat: () => this.random() }
    const out = this.roll(table, -1)
    this.rng = undefined
    return out && out.filter((st) => st.count > 0)
  }

  private roll(table: string, s: number): ItemStack[] | null {
    const t = this.tables.get(table)
    if (!t) return null
    const out: ItemStack[] = []
    for (const pool of (t.pools as Json[] | undefined) ?? []) this.pool(pool, s, out)
    return out
  }

  /** 方块状态 s 被挖掉时掉的东西；没有表返回 null（调用的一方决定怎么办）。tool：手上拿的物品 */
  blockDrops(s: number, tool?: LootTool, explosionRadius?: number): ItemStack[] | null {
    this.tool = typeof tool === 'string' ? tool : tool?.item
    this.enchanted = tool && typeof tool !== 'string' ? tool : null
    this.explosionRadius = explosionRadius
    const name = NAME_BY_BLOCK[BLOCK_OF[s]]
    const t = this.tables.get(blockLootTable(name))
    if (!t) return null
    const out: ItemStack[] = []
    for (const pool of (t.pools as Json[] | undefined) ?? []) this.pool(pool, s, out)
    // 同种物品合在一起
    const merged = new Map<string, number>()
    for (const st of out) if (st.count > 0) merged.set(st.item, (merged.get(st.item) ?? 0) + st.count)
    return [...merged].map(([item, count]) => ({ item, count }))
  }

  private pool(pool: Json, s: number, out: ItemStack[]): void {
    if (!this.conditions(pool.conditions as Json[] | undefined, s)) return
    const rolls = this.int(pool.rolls as NumberProvider)
    for (let r = 0; r < rolls; r++) {
      // 展开条目（alternatives 取第一个满足条件的，group 全要），按权重抽一个
      const choices: { entry: Json; weight: number }[] = []
      for (const e of (pool.entries as Json[]) ?? []) this.expand(e, s, choices)
      if (!choices.length) continue
      const total = choices.reduce((a, c) => a + c.weight, 0)
      let k = !this.rng ? this.random() * total : choices.length > 1 ? this.rng.nextInt(total) : 0
      const pick = choices.find((c) => (k -= c.weight) < 0) ?? choices[choices.length - 1]
      this.create(pick.entry, s, out)
    }
    this.functions(pool.functions as Json[] | undefined, s, out)
  }

  /** 原版 LootPoolEntryContainer.expand：条件不满足的不要；组合条目展开成具体的“掉一个物品” */
  private expand(e: Json, s: number, out: { entry: Json; weight: number }[]): boolean {
    if (!this.conditions(e.conditions as Json[] | undefined, s)) return false
    const type = String(e.type).replace('minecraft:', '')
    const children = (e.children as Json[] | undefined) ?? []
    if (type === 'alternatives') {
      for (const c of children) if (this.expand(c, s, out)) return true
      return false
    }
    if (type === 'group') {
      for (const c of children) this.expand(c, s, out)
      return true
    }
    if (type === 'sequence') {
      for (const c of children) if (!this.expand(c, s, out)) break
      return true
    }
    if (type === 'item' || type === 'empty' || type === 'loot_table') {
      // v21：运气改变权重（原版 getWeight：权重 + 品质 × 运气）；减到 0 就抽不到
      const weight = this.hook ? Math.max(Math.floor(Number(e.weight ?? 1) + Number(e.quality ?? 0) * this.hook.luck), 0) : Number(e.weight ?? 1)
      if (weight > 0) out.push({ entry: e, weight })
      return true
    }
    return false // tag、dynamic（潜影盒的内容……）：不支持
  }

  private create(e: Json, s: number, out: ItemStack[]): void {
    if (String(e.type).endsWith('empty')) return
    if (String(e.type).endsWith('loot_table')) {
      // v11：引用别的表（羊的毛按颜色）
      const sub = typeof e.value === 'string' ? this.roll(e.value, s) : null
      if (sub) {
        this.functions(e.functions as Json[] | undefined, s, sub)
        out.push(...sub)
      }
      return
    }
    const stack = [{ item: String(e.name), count: 1 }]
    this.functions(e.functions as Json[] | undefined, s, stack)
    out.push(...stack)
  }

  private functions(fns: Json[] | undefined, s: number, stacks: ItemStack[]): void {
    for (const f of fns ?? []) {
      if (!this.conditions(f.conditions as Json[] | undefined, s)) continue
      const name = String(f.function).replace('minecraft:', '')
      for (const [i, st] of stacks.entries()) {
        if (name === 'set_damage') {
          // v21：磨损：还剩多少耐久（0..1）
          const max = maxDamage(st.item)
          const left = Math.min(Math.max(this.float(f.damage as NumberProvider), 0), 1)
          const lost = Math.floor(f32(f32(1 - left) * max))
          if (lost > 0) st.damage = lost
        } else if (name === 'enchant_with_levels') {
          const rng = this.rng ?? { nextInt: (n: number) => Math.floor(this.random() * n), nextFloat: () => this.random() }
          stacks[i] = enchantWithLevels(rng, st, this.int(f.levels as NumberProvider))
        } else if (name === 'enchant_randomly') {
          // v29：随便一种附魔、随便几级；书变成附魔书
          const rng = this.rng ?? { nextInt: (n: number) => Math.floor(this.random() * n), nextFloat: () => this.random() }
          stacks[i] = enchantRandomly(rng, st, f.options as string | string[] | undefined)
        } else if (name === 'set_potion') {
          // v31：是哪种药水
          st.potion = String(f.id)
        } else if (name === 'set_count') {
          const n = this.int(f.count as NumberProvider)
          st.count = f.add ? st.count + n : n
        } else if (name === 'limit_count') {
          const lim = f.limit as NumberProvider | { min?: NumberProvider; max?: NumberProvider }
          if (typeof lim === 'number') st.count = Math.min(st.count, lim)
          else {
            if (lim.min !== undefined) st.count = Math.max(st.count, this.num(lim.min as NumberProvider))
            if (lim.max !== undefined) st.count = Math.min(st.count, this.num(lim.max as NumberProvider))
          }
        } else if (name === 'apply_bonus') {
          // 时运（v19）：矿石 × 1..等级+1（偏向少的）；均匀多掉 0..等级×倍数；作物的种子每级多试一次
          const level = enchantLevel(this.enchanted, String(f.enchantment ?? 'minecraft:fortune'))
          const formula = String(f.formula).replace('minecraft:', '')
          if (formula === 'binomial_with_bonus_count') {
            const p = f.parameters as { extra: number; probability: number }
            for (let i = 0; i < level + p.extra; i++) if (this.random() < p.probability) st.count++
          } else if (formula === 'uniform_bonus_count') st.count += Math.floor(this.random() * ((f.parameters as { bonusMultiplier: number }).bonusMultiplier * level + 1))
          else if (formula === 'ore_drops' && level > 0) st.count *= Math.max(0, Math.floor(this.random() * (level + 2)) - 1) + 1
        }
        else if (name === 'enchanted_count_increase') {
          // v19：抢夺：每级多掉 0..1 个（表里写的数 × 等级，四舍五入），可能有上限
          const level = enchantLevel(this.enchanted, String(f.enchantment))
          if (level > 0) {
            st.count += Math.round(level * this.num(f.count as NumberProvider))
            const lim = Number(f.limit ?? 0)
            if (lim > 0) st.count = Math.min(st.count, lim)
          }
        }
        else if (name === 'furnace_smelt') {
          // v11：着火的猪掉熟猪排（按熔炉配方换成产物）
          const r = cookingRecipe('smelting', st.item)
          if (r) st.item = r.result
        }
        else if (name === 'explosion_decay') {
          // v11.1：被炸掉的方块，每一个物品 1 / 半径 的概率留下来（原版 ApplyExplosionDecay：nextFloat() <= 1 / 半径）
          const r = this.explosionRadius
          if (r) {
            let n = 0
            for (let i = 0; i < st.count; i++) if (this.random() <= 1 / r) n++
            st.count = n
          }
        }
        // copy_components、copy_state、set_components……不影响数量，跳过
      }
    }
  }

  /** 附魔条件（v19，原版 EnchantmentsPredicate）：每一条都要有一种附魔的等级在范围里 */
  private enchantPredicate(p: Json | undefined): boolean {
    const want = p?.['minecraft:enchantments'] as { enchantments?: string | string[]; levels?: { min?: number; max?: number } | number }[] | undefined
    if (!want || Object.keys(p!).length > 1) return false
    return want.every((w) => {
      const ids = w.enchantments === '#minecraft:smelts_loot' ? ['minecraft:fire_aspect'] : Array.isArray(w.enchantments) ? w.enchantments : [String(w.enchantments)]
      const { min = 1, max = Infinity } = typeof w.levels === 'number' ? { min: w.levels, max: w.levels } : (w.levels ?? {})
      return ids.some((id) => {
        const l = enchantLevel(this.enchanted, id)
        return l >= min && l <= max && l > 0
      })
    })
  }

  private conditions(cs: Json[] | undefined, s: number): boolean {
    return (cs ?? []).every((c) => this.condition(c, s))
  }

  private condition(c: Json, s: number): boolean {
    const type = String(c.condition).replace('minecraft:', '')
    switch (type) {
      case 'survives_explosion':
        // v11.1：被炸掉时 1 / 半径 的概率掉（原版 ExplosionCondition）
        return this.explosionRadius ? this.random() <= 1 / this.explosionRadius : true
      case 'random_chance':
        return this.random() < Number(this.num(c.chance as NumberProvider))
      case 'table_bonus':
        {
          const chances = c.chances as number[]
          return this.random() < chances[Math.min(enchantLevel(this.enchanted, String(c.enchantment ?? 'minecraft:fortune')), chances.length - 1)]
        }
      case 'inverted':
        return !this.condition(c.term as Json, s)
      case 'any_of':
        return (c.terms as Json[]).some((t) => this.condition(t, s))
      case 'all_of':
        return (c.terms as Json[]).every((t) => this.condition(t, s))
      case 'block_state_property': {
        const props = (c.properties as Record<string, string | { min?: string; max?: string }>) ?? {}
        return Object.entries(props).every(([k, v]) => {
          const have = propOf(s, k)
          if (typeof v === 'string') return have === v
          const n = Number(have)
          return (v.min === undefined || n >= Number(v.min)) && (v.max === undefined || n <= Number(v.max))
        })
      }
      case 'entity_properties': {
        const p = (c.predicate as Json) ?? {}
        const e = this.entity
        // v21：浮标在不在开阔水面
        const hook = p.type_specific as Json | undefined
        if (this.hook && String(hook?.type) === 'minecraft:fishing_hook') return hook!.in_open_water === undefined || hook!.in_open_water === this.hook.open
        // 方块表：挖方块的那个实体（玩家）存在；带具体条件的不支持
        if (!e) return c.entity === 'this' && Object.keys(p).length === 0
        // v11：生物的表。this = 死掉的生物：着火了吗、羊的颜色和剪没剪过；v19：direct_attacker 主手的附魔（火焰附加的剑）
        if (c.entity === 'direct_attacker' && e.melee) {
          const hand = (p.equipment as { mainhand?: Json } | undefined)?.mainhand
          return !!hand && this.enchantPredicate(hand.predicates as Json | undefined)
        }
        if (c.entity !== 'this') return false
        const flags = p.flags as Json | undefined
        if (flags?.is_on_fire !== undefined && flags.is_on_fire !== e.onFire) return false
        const ts = p.type_specific as Json | undefined
        if (ts) {
          if (String(ts.type) !== `minecraft:${e.kind}`) return false
          if (ts.color !== undefined && ts.color !== e.color) return false
          if (ts.sheared !== undefined && ts.sheared !== e.sheared) return false
          if (ts.size !== undefined && ts.size !== e.size) return false // v27：只有最小的史莱姆掉黏液球
        }
        return !p.equipment && !p.effects
      }
      case 'killed_by_player':
        // v11.1：怪物会被太阳晒死、被箭射死、被炸死，这些不算
        return this.entity !== undefined && this.entity.killedByPlayer !== false
      case 'random_chance_with_enchanted_bonus':
        // v11.1：僵尸的稀有掉落（2.5%）；v19：抢夺每级多 1%
        {
          const level = enchantLevel(this.enchanted, String(c.enchantment))
          const e = c.enchanted_chance as { base?: number; per_level_above_first?: number } | number
          return this.random() < (level > 0 ? (typeof e === 'number' ? e : (e.base ?? 0) + (e.per_level_above_first ?? 0) * (level - 1)) : Number(c.unenchanted_chance ?? 0))
        }
      case 'match_tool': {
        // v10.1：{"items": "minecraft:shears"} / {"items": "#minecraft:cluster_max_harvestables"}；
        // v19：{"predicates": {"minecraft:enchantments": [{ enchantments: "minecraft:silk_touch", levels: { min: 1 } }]}}（精准采集）
        const p = (c.predicate as Json) ?? {}
        if (p.predicates && !this.enchantPredicate(p.predicates as Json)) return false
        if (p.items === undefined) return true
        const tool = this.tool
        if (!tool) return false
        const list = Array.isArray(p.items) ? (p.items as string[]) : [String(p.items)]
        return list.some((i) => (i.startsWith('#') ? inItemTag(i.slice(1), tool) : i === tool))
      }
      case 'location_check': {
        // v21：只认群系（丛林里钓得到竹子）
        const p = (c.predicate as Json) ?? {}
        const want = Array.isArray(p.biomes) ? (p.biomes as string[]) : p.biomes === undefined ? null : [String(p.biomes)]
        return !!want && Object.keys(p).length === 1 && !!this.hook?.biome && want.includes(this.hook.biome)
      }
      // entity_properties 里别的条件……：方块表里很少用到，当作不满足
      default:
        return false
    }
  }

  /**
   * 整数（原版 NumberProvider.getInt）：uniform 是 [round(min), round(max)] 里的整数，每个一样可能。
   * v10 时这里用的是 floor(浮点数)，最大值几乎抽不到（1..3 只会出 1、2），v11 改对
   */
  private int(p: NumberProvider | undefined): number {
    if (p !== undefined && typeof p === 'object' && String(p.type ?? 'minecraft:uniform').replace('minecraft:', '') === 'uniform') {
      const min = Math.round(this.num(p.min))
      const max = Math.round(this.num(p.max))
      if (this.rng) return min >= max ? min : min + this.rng.nextInt(max - min + 1) // v29：和原版一样抽（Mth.nextInt）
      return min + Math.floor(this.random() * (max - min + 1))
    }
    return Math.floor(this.num(p))
  }

  /** 原版 UniformGenerator.getFloat（全程 float） */
  private float(p: NumberProvider): number {
    if (typeof p === 'number' || !this.rng || p.min === undefined) return f32(this.num(p))
    const min = f32(this.num(p.min))
    return f32(f32(this.rng.nextFloat() * f32(f32(this.num(p.max)) - min)) + min)
  }

  private num(p: NumberProvider | undefined): number {
    if (p === undefined) return 1
    if (typeof p === 'number') return p
    const type = String(p.type ?? 'minecraft:uniform').replace('minecraft:', '')
    if (type === 'constant') return this.num(p.value)
    if (type === 'binomial') {
      const n = this.num(p.n)
      const prob = this.num(p.p)
      let k = 0
      for (let i = 0; i < n; i++) if (this.random() < prob) k++
      return k
    }
    // uniform：[min, max] 之间的浮点数（原版 UniformGenerator.getFloat；整数用的时候再向下取整）
    const min = this.num(p.min)
    const max = this.num(p.max)
    return min + this.random() * (max - min)
  }
}
