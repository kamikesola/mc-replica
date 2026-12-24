import type { NoiseParameters } from '../noise/NormalNoise'

/**
 * 数据包注册表：把一堆 JSON 文件按“资源 ID”收起来，供解析器按 ID 取用。
 *
 * 在整个流程中的位置：
 *
 *   JSON 文件 ──► 【Registry】 ──► DensityFunctionParser ──► RandomState(种子) ──► 求值
 *
 * 只收 worldgen 下的三类文件，其他（配方、战利品表、结构……）一律忽略：
 *
 *   worldgen/noise/<路径>.json            → 噪声参数   { firstOctave, amplitudes }
 *   worldgen/density_function/<路径>.json → 密度函数   数字 / 字符串 / { type, ... }
 *   worldgen/noise_settings/<路径>.json   → 噪声设置   含 noise_router 和世界高度等
 *
 * 文件路径决定 ID，支持两种目录结构：
 *
 *   标准数据包：  .../data/<命名空间>/worldgen/density_function/overworld/continents.json
 *                 → minecraft:overworld/continents（命名空间取目录名）
 *   省略外层：    .../worldgen/density_function/overworld/continents.json
 *                 → minecraft:overworld/continents（命名空间默认 minecraft）
 *
 * 第二种是直接把 jar 里的 data/minecraft 下的内容拷出来时常见的结构。
 */
export type WorldgenKind = 'noise' | 'density_function' | 'noise_settings' | 'biome' | 'configured_feature' | 'placed_feature' | 'configured_carver' | 'processor_list' | 'structure' | 'biome_modifier' | 'structure_set' | 'structure_def' | 'template_pool'

export interface ResourceLocation {
  kind: WorldgenKind
  /** 完整 ID，如 "minecraft:overworld/continents" */
  id: string
}

const KINDS = 'noise|density_function|noise_settings|biome_modifier|biome|configured_feature|placed_feature|configured_carver|processor_list|structure_set|template_pool|structure'
const WITH_NAMESPACE = new RegExp(`(?:^|/)data/([a-z0-9_.-]+)/worldgen/(${KINDS})/(.+)\\.json$`)
const WITHOUT_NAMESPACE = new RegExp(`(?:^|/)worldgen/(${KINDS})/(.+)\\.json$`)
/** 结构模板（v5.2，化石）：不在 worldgen 下面，是 data/<命名空间>/structure/…（我们存的是 tools/vanilla/structures-to-json.ts 转成的 JSON） */
const STRUCTURE_NS = /(?:^|\/)data\/([a-z0-9_.-]+)\/structure\/(.+)\.json$/
const STRUCTURE = /(?:^|\/)structure\/(.+)\.json$/

/** v29：worldgen/structure 是“结构”（哪些群系里有），和上面的结构模板不是一回事 */
const kindOf = (dir: string): WorldgenKind => (dir === 'structure' ? 'structure_def' : (dir as WorldgenKind))

/**
 * 文件路径 → 资源位置；不是这几类 worldgen 文件时返回 null。
 * 先匹配带 data/<命名空间>/ 的写法，匹配不到再按省略写法处理。
 */
export function resourceFromPath(path: string): ResourceLocation | null {
  const p = path.replace(/\\/g, '/')
  let m = WITH_NAMESPACE.exec(p)
  if (m) return { kind: kindOf(m[2]), id: `${m[1]}:${m[3]}` }
  m = WITHOUT_NAMESPACE.exec(p)
  if (m) return { kind: kindOf(m[1]), id: `minecraft:${m[2]}` }
  m = STRUCTURE_NS.exec(p)
  if (m) return { kind: 'structure', id: `${m[1]}:${m[2]}` }
  m = STRUCTURE.exec(p)
  if (m) return { kind: 'structure', id: `minecraft:${m[1]}` }
  return null
}

/** 补全命名空间："overworld/continents" → "minecraft:overworld/continents" */
export function normalizeId(id: string): string {
  return id.includes(':') ? id : `minecraft:${id}`
}

export class Registry {
  readonly noise = new Map<string, NoiseParameters>()
  readonly densityFunction = new Map<string, unknown>()
  readonly noiseSettings = new Map<string, Record<string, unknown>>()
  /** 生物群系（v4）：温度、湿度、颜色 */
  readonly biome = new Map<string, unknown>()
  /** 地物（v5）：configured_feature = 地物本身的参数，placed_feature = 放置规则 + 引用的地物 */
  readonly configuredFeature = new Map<string, unknown>()
  readonly placedFeature = new Map<string, unknown>()
  /** 洞穴雕刻器（v5.1） */
  readonly configuredCarver = new Map<string, unknown>()
  /** v5.2：结构处理器列表、结构模板（化石） */
  readonly processorList = new Map<string, unknown>()
  readonly structure = new Map<string, unknown>()
  /** v29：结构、结构集（要塞在哪些群系里、隔多远一座，见 structure/structures.ts） */
  readonly structureDef = new Map<string, unknown>()
  readonly structureSet = new Map<string, unknown>()
  /** v32：拼零件用的池子（见 structure/jigsaw.ts） */
  readonly templatePool = new Map<string, unknown>()
  /** v14：群系修改器（mod 往已有的群系里加地物，见 feature/biomeModifier.ts） */
  readonly biomeModifier = new Map<string, unknown>()
  /** "kind|id" → 来自哪个数据包。后加载的覆盖先加载的，与原版数据包的优先级规则一致 */
  private readonly source = new Map<string, string>()

  /**
   * 批量加入一个数据包的文件。
   * @param files 路径 → 已解析的 JSON（浏览器里来自 import.meta.glob，Node 里来自 fs）
   * @param packName 数据包名字，只用于显示“这个 ID 来自哪里”
   * @returns 实际收录的文件数
   */
  addFiles(files: Record<string, unknown>, packName: string): number {
    let count = 0
    for (const [path, json] of Object.entries(files)) {
      const res = resourceFromPath(path)
      if (!res) continue
      this.add(res.kind, res.id, json)
      this.source.set(`${res.kind}|${res.id}`, packName)
      count++
    }
    return count
  }

  add(kind: WorldgenKind, id: string, json: unknown): void {
    id = normalizeId(id)
    switch (kind) {
      case 'noise':
        this.noise.set(id, parseNoiseParameters(json, id))
        break
      case 'density_function':
        this.densityFunction.set(id, json)
        break
      case 'noise_settings':
        this.noiseSettings.set(id, json as Record<string, unknown>)
        break
      case 'biome':
        this.biome.set(id, json)
        break
      case 'configured_feature':
        this.configuredFeature.set(id, json)
        break
      case 'placed_feature':
        this.placedFeature.set(id, json)
        break
      case 'configured_carver':
        this.configuredCarver.set(id, json)
        break
      case 'processor_list':
        this.processorList.set(id, json)
        break
      case 'structure':
        this.structure.set(id, json)
        break
      case 'structure_def':
        this.structureDef.set(id, json)
        break
      case 'structure_set':
        this.structureSet.set(id, json)
        break
      case 'template_pool':
        this.templatePool.set(id, json)
        break
      case 'biome_modifier':
        this.biomeModifier.set(id, json)
        break
    }
  }

  getNoise(id: string): NoiseParameters {
    const p = this.noise.get(normalizeId(id))
    if (!p) throw new Error(`找不到噪声 ${id}（需要 worldgen/noise/<路径>.json）`)
    return p
  }

  sourceOf(kind: WorldgenKind, id: string): string | undefined {
    return this.source.get(`${kind}|${normalizeId(id)}`)
  }
}

/** 校验并读取 worldgen/noise/*.json */
export function parseNoiseParameters(json: unknown, where = 'noise'): NoiseParameters {
  const o = json as { firstOctave?: unknown; amplitudes?: unknown }
  if (typeof o !== 'object' || o === null || typeof o.firstOctave !== 'number' || !Array.isArray(o.amplitudes)) {
    throw new Error(`${where}: 噪声参数必须是 { "firstOctave": int, "amplitudes": [double…] }`)
  }
  return { firstOctave: o.firstOctave, amplitudes: o.amplitudes.map(Number) }
}
