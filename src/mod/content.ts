/**
 * mod 的内容（v14）。
 *
 * 一个 mod 是 mods/<id>/ 下的一个文件夹：
 *   mod.json   声明：id（也是命名空间）、名字、版本，以及要注册的方块、物品、纹理（像素画）
 *   data/...   原版格式的数据包文件：配方、战利品表、方块标签、世界生成（configured_feature / placed_feature），
 *              外加我们自己的 worldgen/biome_modifier（往已有的群系里加地物）
 *
 * 启动顺序（main.ts、worker/generate.ts）：先 setMods()，再加载游戏的其他模块。
 * blocks.ts、items.ts、tags.ts…… 在模块加载时建表，建表时从这里读 mod 的内容，接在原版后面注册——
 * 所以这个文件不能 import 任何游戏模块，而且 setMods() 必须在它们加载之前调用（之后再调会报错）。
 *
 * 这里的东西都是纯数据（能 postMessage 给 Worker），不含函数。
 *
 * v16：mod 还可以带一个脚本（mod.json 的 script，默认没有）。脚本只在主线程、游戏加载好以后运行（mod/script.ts），
 * 这里只存它的源代码（字符串）。
 */

// ---------------------------------------------------------------- 格式

/** mod.json */
export interface ModManifest {
  /** mod 的 id，也是它的命名空间：rubies → rubies:ruby_ore。小写字母、数字、下划线 */
  id: string
  name: string
  version: string
  description?: string
  blocks?: ModBlockDef[]
  items?: ModItemDef[]
  /** 纹理 id → 像素画。方块、物品的纹理写这里的 id，或者游戏自带的程序纹理名（stone、deepslate_top……） */
  textures?: Record<string, ModTextureDef>
  /** v26：药水和酿造配方 */
  potions?: ModPotionDef[]
  brewing?: ModBrewDef[]
  /** v16：脚本文件（相对 mod 文件夹，比如 main.js）。能完全控制游戏，见 mods/README.md */
  script?: string
}

export interface ModBlockDef {
  /** 带命名空间：rubies:ruby_ore */
  id: string
  /** 显示的名字（中文），默认用 id */
  name?: string
  /** 一个名字：六个面都一样；或者分顶面 / 侧面 / 底面（底面默认和顶面一样） */
  textures: string | { top: string; side: string; bottom?: string }
  /** 方块状态的属性：{ lit: ["false", "true"] }；默认状态是每个属性的第一个值，或者 default 里写的 */
  properties?: Record<string, string[]>
  default?: Record<string, string>
  /** cube 完整方块（默认）、cross 两片交叉的面（花草）、slab 贴地的薄片（高度 height / 16） */
  shape?: 'cube' | 'cross' | 'slab'
  height?: number
  /** 破坏时间（原版 destroyTime：石头 1.5，矿石 3，黑曜石 50，-1 挖不动），默认 1.5 */
  hardness?: number
  /** 爆炸抗性（原版：石头 6，黑曜石 1200），默认 6 */
  resistance?: number
  /** 要用对的工具才掉东西（原版 requiresCorrectToolForDrops） */
  requiresTool?: boolean
  /** v18：用对工具挖掉给多少经验：一个数，或者 [最少, 最多]（钻石矿是 [3, 7]），默认 0 */
  experience?: number | [number, number]
  /** 发光亮度 0..15（萤石 15，火把 14） */
  light?: number
  /** 挡光：0..15，完整方块默认 15，其他默认 0 */
  lightBlock?: number
  /** v22：像沙子一样，脚下空了就往下掉（只有 cube 形状的） */
  falling?: boolean
  /** v23：发多少红石信号（0..15）；写属性名就拿那个属性当强度（"true" 是 15） */
  redstone?: number | string
  /** v23：比较器从它读到多少（0..15 或者属性名） */
  comparator?: number | string
  /** v24：活塞推它会怎样：normal 推得动、never 推不动、destroy 推碎、push_only 能推不能拉。默认：挖不动的推不动，cross 的推碎，其他推得动 */
  push?: PushKind
  /** v24：像粘液块（slime）或蜂蜜块（honey）那样，被活塞推拉时带着旁边的方块一起走；两种之间不粘 */
  sticky?: 'slime' | 'honey'
  /** v37：踩、挖、放是什么声音：原版 SoundType 的名字（stone、wood、glass、metal、amethyst_block……）。默认：cross 的像草，falling 的像沙子，别的像石头 */
  sound?: string
  /** 自动注册同名的方块物品（默认 true）；能写最大堆叠数 */
  item?: boolean | { maxStack?: number }
}

export type PushKind = 'normal' | 'never' | 'destroy' | 'push_only'

export interface ModItemDef {
  id: string
  name?: string
  /** 最大堆叠数，默认 64 */
  maxStack?: number
  /** 图标用哪张纹理（默认和物品 id 同名） */
  texture?: string
}

/** 一种药水（v26）：能装在瓶子、喷溅瓶、滞留瓶里，也能做成药箭 */
export interface ModPotionDef {
  /** 带命名空间：rubies:courage */
  id: string
  name?: string
  /** 效果用原版的 39 种：id（speed、minecraft:speed 都行）、等级（0 是 I 级，默认 0）、时长（tick，默认 600） */
  effects: { id: string; amplifier?: number; duration?: number }[]
  /** 颜色 #rrggbb；默认按效果的颜色混 */
  color?: string
}

/** 一条酿造配方（v26）：瓶子里是 potion，上面放 ingredient，酿出来是 result。三种瓶子都管用 */
export interface ModBrewDef {
  potion: string
  ingredient: string
  result: string
}

/**
 * 像素画纹理：16 行、每行 16 个字符，字符在 palette 里查颜色（#rrggbb 或 #rrggbbaa）。
 * '.' 和不在 palette 里的字符：有 base 时保留底图，没有 base 时是透明的（镂空）。
 *
 * v15：也可以是 PNG（mod 里的 assets/<命名空间>/textures/block|item/*.png，加载时解开成 rgba）
 */
export interface ModTextureDef {
  /** 底图：游戏自带的程序纹理（stone、deepslate_top……）或者另一张 mod 纹理 */
  base?: string
  palette?: Record<string, string>
  rows?: string[]
  /** v15：16×16 的 RGBA 像素（base64，1024 字节），来自 PNG。alpha 只分透明（< 128）和不透明 */
  rgba?: string
}

/** 一个加载好的 mod：mod.json + data/ 下的文件（路径相对 mod 文件夹：data/rubies/recipe/ruby_block.json） */
export interface ModPackage {
  manifest: ModManifest
  files: Record<string, unknown>
  /** v16：脚本的源代码（mod.json 写了 script 时） */
  script?: string
}

// ---------------------------------------------------------------- 当前加载的 mod

let MODS: ModPackage[] = []
let sealed = false

/** 启动时调一次，必须在游戏模块加载之前 */
export function setMods(mods: ModPackage[]): void {
  if (sealed) throw new Error('setMods() 要在游戏模块加载之前调用：方块表、物品表已经建好了')
  for (const m of mods) validateMod(m.manifest)
  const ids = new Set<string>()
  for (const m of mods) {
    if (ids.has(m.manifest.id)) throw new Error(`mod ${m.manifest.id} 加载了两次`)
    ids.add(m.manifest.id)
  }
  MODS = mods
}

/** 读 mod 列表（读过以后就不能再 setMods 了） */
export function mods(): readonly ModPackage[] {
  sealed = true
  return MODS
}

const ID = /^[a-z0-9_]+$/
const NAMESPACED = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/

/** 检查 mod.json：id、命名空间、纹理大小；不对就抛错（错误信息里有 mod 的 id） */
export function validateMod(m: ModManifest): void {
  if (!ID.test(m.id ?? '')) throw new Error(`mod 的 id 只能用小写字母、数字、下划线：${m.id}`)
  if (m.id === 'minecraft') throw new Error('mod 的 id 不能是 minecraft')
  for (const d of [...(m.blocks ?? []), ...(m.items ?? []), ...(m.potions ?? [])]) {
    if (!NAMESPACED.test(d.id)) throw new Error(`${m.id}：id 要带命名空间（${m.id}:名字）：${d.id}`)
    if (!d.id.startsWith(`${m.id}:`)) throw new Error(`${m.id}：只能注册自己命名空间下的东西：${d.id}`)
  }
  for (const b of m.blocks ?? [])
    for (const k of ['redstone', 'comparator'] as const) {
      const v = b[k]
      if (typeof v === 'string' ? !b.properties?.[v] : v !== undefined && !(Number.isInteger(v) && v >= 0 && v <= 15)) throw new Error(`${m.id}：${b.id} 的 ${k} 要是 0 到 15 的整数，或者 properties 里有的属性名`)
    }
  for (const b of m.blocks ?? []) {
    if (b.push !== undefined && !['normal', 'never', 'destroy', 'push_only'].includes(b.push)) throw new Error(`${m.id}：${b.id} 的 push 要是 normal、never、destroy、push_only 里的一个`)
    if (b.sticky !== undefined && b.sticky !== 'slime' && b.sticky !== 'honey') throw new Error(`${m.id}：${b.id} 的 sticky 要是 slime 或者 honey`)
    const x = b.experience
    if (x === undefined) continue
    const [lo, hi] = typeof x === 'number' ? [x, x] : x
    if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || hi < lo) throw new Error(`${m.id}：${b.id} 的 experience 要是整数，或者 [最少, 最多]`)
  }
  for (const p of m.potions ?? []) {
    if (!Array.isArray(p.effects)) throw new Error(`${m.id}：${p.id} 要写 effects（可以是空的 []）`)
    for (const e of p.effects) {
      if (typeof e.id !== 'string') throw new Error(`${m.id}：${p.id} 的每个效果要写 id`)
      if (e.amplifier !== undefined && !(Number.isInteger(e.amplifier) && e.amplifier >= 0 && e.amplifier <= 255)) throw new Error(`${m.id}：${p.id} 的 amplifier 要是 0 到 255 的整数`)
      if (e.duration !== undefined && !(Number.isInteger(e.duration) && (e.duration > 0 || e.duration === -1))) throw new Error(`${m.id}：${p.id} 的 duration 要是大于 0 的整数（tick），-1 是永远`)
    }
    if (p.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(p.color)) throw new Error(`${m.id}：${p.id} 的 color 要写成 #rrggbb`)
  }
  for (const b of m.brewing ?? []) for (const k of ['potion', 'ingredient', 'result'] as const) if (typeof b[k] !== 'string') throw new Error(`${m.id}：酿造配方要写 potion、ingredient、result`)
  if (m.script !== undefined && !/^(?!\/)(?!.*\.\.)[\w./-]+\.js$/.test(m.script)) throw new Error(`${m.id}：script 要是 mod 文件夹里的一个 .js 文件（比如 main.js）：${m.script}`)
  for (const [id, t] of Object.entries(m.textures ?? {})) {
    if (t.rgba !== undefined) {
      if (atob(t.rgba).length !== 16 * 16 * 4) throw new Error(`${m.id}：纹理 ${id} 的像素数据不是 16×16`)
      continue
    }
    if (!t.rows || t.rows.length !== 16 || t.rows.some((r) => [...r].length !== 16)) throw new Error(`${m.id}：纹理 ${id} 要是 16 行、每行 16 个字符`)
  }
}

// ---------------------------------------------------------------- 目录（v15，菜单用）

/** 能加载的每一个 mod：自带的（仓库 mods/ 下）和在游戏里装的，不管这次有没有加载 */
export interface ModCatalogEntry {
  id: string
  name: string
  version: string
  description: string
  /** bundled 仓库自带；installed 在游戏里装的（存在浏览器里） */
  source: 'bundled' | 'installed'
  /** 装的时候的文件名 */
  file?: string
  /** 开着（菜单里勾着） */
  enabled: boolean
  /** 这次启动真的加载了 */
  loaded: boolean
  /** 加载失败的原因 */
  error?: string
  /** 装的 mod 和自带的同名，替换了自带的 */
  overrides?: boolean
  /** v16：带脚本 */
  script?: boolean
  /** v16：脚本出错（加载时没运行完，或者后来哪个事件里出错） */
  scriptError?: string
}

let CATALOG: ModCatalogEntry[] = []
/** main.ts 启动时记下；之后菜单里装、删、开关会改它（要重新加载才生效） */
export function setModCatalog(c: ModCatalogEntry[]): void {
  CATALOG = c
}
export const modCatalog = (): ModCatalogEntry[] => CATALOG

// ---------------------------------------------------------------- 方块

/** 补全默认值以后的方块定义 */
export interface ModBlock {
  id: string
  name: string
  textures: { top: string; side: string; bottom: string }
  props: [string, string[]][]
  default: Record<string, string>
  shape: 'cube' | 'cross' | 'slab'
  height: number
  solid: boolean
  hardness: number
  resistance: number
  requiresTool: boolean
  experience: [number, number]
  light: number
  lightBlock: number
  falling: boolean
  redstone?: number | string
  comparator?: number | string
  push: PushKind
  sticky?: 'slime' | 'honey'
  item: { maxStack: number } | null
}

export function modBlocks(): ModBlock[] {
  return mods().flatMap((m) =>
    (m.manifest.blocks ?? []).map((d): ModBlock => {
      const t = typeof d.textures === 'string' ? { top: d.textures, side: d.textures } : d.textures
      const shape = d.shape ?? 'cube'
      const props = Object.entries(d.properties ?? {})
      return {
        id: d.id,
        name: d.name ?? d.id,
        textures: { top: t.top, side: t.side, bottom: ('bottom' in t && t.bottom) || t.top },
        props,
        default: Object.fromEntries(props.map(([k, v]) => [k, d.default?.[k] ?? v[0]])),
        shape,
        height: shape === 'slab' ? (d.height ?? 8) : 16,
        solid: shape === 'cube',
        hardness: d.hardness ?? 1.5,
        resistance: d.resistance ?? 6,
        requiresTool: d.requiresTool ?? false,
        experience: typeof d.experience === 'number' ? [d.experience, d.experience] : (d.experience ?? [0, 0]),
        light: d.light ?? 0,
        lightBlock: d.lightBlock ?? (shape === 'cube' ? 15 : 0),
        falling: shape === 'cube' && d.falling === true,
        redstone: d.redstone,
        comparator: d.comparator,
        push: d.push ?? ((d.hardness ?? 1.5) < 0 ? 'never' : shape === 'cross' ? 'destroy' : 'normal'),
        sticky: d.sticky,
        item: d.item === false ? null : { maxStack: (typeof d.item === 'object' && d.item.maxStack) || 64 }
      }
    })
  )
}

let blockCache: Map<string, ModBlock> | null = null
/** 名字 → mod 方块（原版方块返回 undefined） */
export function modBlock(name: string): ModBlock | undefined {
  blockCache ??= new Map(modBlocks().map((b) => [b.id, b]))
  return blockCache.get(name)
}

// ---------------------------------------------------------------- 物品

export interface ModItem {
  id: string
  name: string
  maxStack: number
  /** 图标的纹理；方块物品没有（用方块的样子） */
  texture: string | null
}

/** 所有 mod 物品：先是方块物品（item 没关掉的方块），再是 items 里写的 */
export function modItems(): ModItem[] {
  const out: ModItem[] = []
  for (const b of modBlocks()) if (b.item) out.push({ id: b.id, name: b.name, maxStack: b.item.maxStack, texture: null })
  for (const m of mods())
    for (const d of m.manifest.items ?? []) out.push({ id: d.id, name: d.name ?? d.id, maxStack: d.maxStack ?? 64, texture: d.texture ?? d.id })
  return out
}

// ---------------------------------------------------------------- 药水（v26）

export const modPotions = (): ModPotionDef[] => mods().flatMap((m) => m.manifest.potions ?? [])
export const modBrewing = (): ModBrewDef[] => mods().flatMap((m) => m.manifest.brewing ?? [])

// ---------------------------------------------------------------- 纹理

export function modTextures(): [string, ModTextureDef][] {
  return mods().flatMap((m) => Object.entries(m.manifest.textures ?? {}))
}

// ---------------------------------------------------------------- data/ 下的文件

/**
 * 某一类数据文件：data/<命名空间>/<dir>/<路径>.json → [资源 id "<命名空间>:<路径>", JSON]。
 * dir 例如 "recipe"、"loot_table"、"tags/block"、"worldgen/biome_modifier"
 */
export function modData(dir: string): [string, unknown][] {
  const re = new RegExp(`^data/([a-z0-9_.-]+)/${dir.replace(/\//g, '\\/')}/(.+)\\.json$`)
  const out: [string, unknown][] = []
  for (const m of mods())
    for (const [path, json] of Object.entries(m.files)) {
      const hit = re.exec(path)
      if (hit) out.push([`${hit[1]}:${hit[2]}`, json])
    }
  return out.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
}

/**
 * 方块标签（原版格式 data/<ns>/tags/block/<路径>.json：{ "values": [...] }），合并成 标签 → 方块名。
 * 值里的 #标签 原样留着，由用的地方展开（原版标签也是这样嵌套的）
 */
export function modBlockTags(): Map<string, string[]> {
  return modTags('block')
}
/** kind：block、worldgen/structure（v34） */
export function modTags(kind: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const [id, json] of modData(`tags/${kind}`)) {
    const values = ((json as { values?: (string | { id: string })[] }).values ?? []).map((v) => (typeof v === 'string' ? v : v.id))
    out.set(id, [...(out.get(id) ?? []), ...values])
  }
  return out
}

/** v33：物品标签 data/<ns>/tags/item/<路径>.json，合到 table 里（标签 → 物品）；#标签 展开 */
export function mergeModItemTags(table: Record<string, string[]>): Record<string, string[]> {
  const mod = new Map<string, string[]>()
  for (const [id, json] of modData('tags/item')) {
    const values = ((json as { values?: (string | { id: string })[] }).values ?? []).map((v) => (typeof v === 'string' ? v : v.id))
    mod.set(id, [...(mod.get(id) ?? []), ...values])
  }
  const expand = (values: string[], seen: Set<string>): string[] =>
    values.flatMap((v) => {
      if (!v.startsWith('#')) return [v]
      const t = v.slice(1)
      if (seen.has(t)) return []
      seen.add(t)
      return [...(table[t] ?? []), ...expand(mod.get(t) ?? [], seen)]
    })
  const out = { ...table }
  for (const [id, values] of mod) out[id] = [...new Set([...(table[id] ?? []), ...expand(values, new Set([id]))])]
  return out
}

/** 原版 1.21.4 里“哪些标签包含别的标签”：mod 往被包含的标签里加了方块，包含它的标签也要有 */
export const VANILLA_TAG_INCLUDES: Record<string, string[]> = {
  'minecraft:incorrect_for_wooden_tool': ['minecraft:needs_stone_tool', 'minecraft:needs_iron_tool', 'minecraft:needs_diamond_tool'],
  'minecraft:incorrect_for_gold_tool': ['minecraft:needs_stone_tool', 'minecraft:needs_iron_tool', 'minecraft:needs_diamond_tool'],
  'minecraft:incorrect_for_stone_tool': ['minecraft:needs_iron_tool', 'minecraft:needs_diamond_tool'],
  'minecraft:incorrect_for_iron_tool': ['minecraft:needs_diamond_tool']
}

/**
 * 把 mod 的方块标签合进一份 标签 → 方块名 的表（原地修改）：#标签 引用按表展开，
 * 再按 VANILLA_TAG_INCLUDES 传给包含它的标签
 */
export function mergeModBlockTags(table: Map<string, Set<string>>): void {
  const mod = modBlockTags()
  if (!mod.size) return
  const expand = (values: string[], seen = new Set<string>()): string[] =>
    values.flatMap((v) => {
      if (!v.startsWith('#')) return [v]
      const t = v.slice(1)
      if (seen.has(t)) return []
      seen.add(t)
      return [...(table.get(t) ?? []), ...expand(mod.get(t) ?? [], seen)]
    })
  for (const [tag, values] of mod) {
    const set = table.get(tag) ?? new Set<string>()
    for (const v of expand(values)) set.add(v)
    table.set(tag, set)
  }
  for (const [outer, inner] of Object.entries(VANILLA_TAG_INCLUDES)) {
    const added = inner.flatMap((t) => (mod.has(t) ? [...(table.get(t) ?? [])] : []))
    if (!added.length) continue
    const set = table.get(outer) ?? new Set<string>()
    for (const v of added) set.add(v)
    table.set(outer, set)
  }
}

// ---------------------------------------------------------------- 显示名字

/** mod 方块、物品的显示名字（原版的没有，用 id 拼英文名） */
export function modName(id: string): string | undefined {
  for (const m of mods()) {
    const d = [...(m.manifest.blocks ?? []), ...(m.manifest.items ?? [])].find((x) => x.id === id)
    if (d) return d.name
  }
  return undefined
}

// ---------------------------------------------------------------- 命名空间

/** "minecraft:stone" → ["minecraft", "stone"]；没有冒号的当成 minecraft */
export function splitId(id: string): [string, string] {
  const i = id.indexOf(':')
  return i < 0 ? ['minecraft', id] : [id.slice(0, i), id.slice(i + 1)]
}

/** 方块的战利品表：minecraft:stone → minecraft:blocks/stone，rubies:ruby_ore → rubies:blocks/ruby_ore */
export function blockLootTable(block: string): string {
  const [ns, path] = splitId(block)
  return `${ns}:blocks/${path}`
}
