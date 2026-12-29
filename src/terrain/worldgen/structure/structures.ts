import { setLargeFeatureSeed } from '../carver/Carver'
import { FastLegacyRandom } from '../random/FastLegacyRandom'
import { toLong } from '../random/RandomSource'
import { WorldgenRandom } from '../random/WorldgenRandom'
import { getSeed } from '../math/Mth'
import type { BlockEntity } from '../../../items/containers'
import type { Rot } from '../../turnState'
import { parseState } from '../../blocks'
import { cityArt } from './cityArt'
import { END_CITY_KEEP, layEndCity, placeCity, type CityPiece } from './endCity'
import { layFortress, placePiece, type FortressPiece } from './fortress'
import { Jigsaw, originOf, placeJigsaw, type JigsawDef, type JigsawPiece } from './jigsaw'
import { inside, intersects, type Box, type MadeMob, type StructureLevel, type StructureNotes } from './piece'
import { beardAround, type Beard } from './beard'
import { Rings, type RingPlacement } from './rings'
import { layStronghold, placeStrongholdPiece, type StrongholdPiece } from './stronghold'
import { placeTemplate } from './template'

/**
 * 结构放在哪（v29，原版 ChunkGenerator.createStructures / RandomSpreadStructurePlacement，1.21.4）。
 *
 *   结构集（worldgen/structure_set）  一组结构共用一张网格。下界的 nether_complexes：每 27×27 个区块里抽一个区块，
 *                                    在那里按权重挑一种：要塞 2、堡垒遗迹 3
 *   结构（worldgen/structure）        是哪一种（type）、只在哪些群系里有（biomes）
 *
 * 要塞里伸得最远的一块离起点 8 个多区块。原版一个区块只看周围 8 个区块以内的起点，更远的就断在那里，这里一样。
 *
 * v36 有了末地城（endCity.ts）：在末地外面的岛上，贴着地面。
 *
 * 会造两类：下界要塞（fortress.ts），拼零件的（type 是 minecraft:jigsaw，jigsaw.ts；v32 起，堡垒遗迹就是）。
 * 堡垒遗迹的零件在原版数据里。没有这些数据的时候它也占着位置：抽到它、群系也合适的地方，原版没有要塞，我们也就空着
 * （玄武岩三角洲里没有遗迹，会改抽要塞——所以要算出原版的遗迹从哪个群系开始）。
 * v34 有了主世界的要塞（stronghold.ts）：它不用网格，一圈一圈地放（rings.ts），周围的地形给它让位置（beard.ts）。
 * 主世界的村庄这些还没有，它们的结构集直接跳过。
 *
 * mod 可以用 data/<命名空间>/worldgen/structure_set/*.json 改疏密、加新的网格，用 worldgen/structure/*.json
 * 让要塞长在别的群系（type 写 minecraft:fortress），或者加自己拼的结构（type 写 minecraft:jigsaw）。
 */

/** 凭空造出来的一座（v32）：cells 是 x, y, z, 状态，四个一组 */
export interface Built {
  cells: Int32Array
  /** 桥墩：从上往下，碰到实心的就停。造的时候看不见世界，停在哪由放的人决定 */
  legs: Int32Array
  blocks: [number, number, number, BlockEntity][]
  mobs: MadeMob[]
}

interface StructureDef extends Partial<JigsawDef> {
  type: string
  biomes: string | string[]
  step?: string
  spawn_overrides?: { monster?: { bounding_box?: 'piece' | 'full'; spawns?: { type: string; weight: number; minCount: number; maxCount: number }[] } }
}
interface StructureSetDef {
  structures: { structure: string; weight: number }[]
  placement: GridPlacement | (RingPlacement & { type: 'minecraft:concentric_rings'; salt?: number; preferred_biomes: string | string[] })
}
interface GridPlacement {
  type: string
  spacing: number
  separation: number
  salt: number
  spread_type?: string
  exclusion_zone?: { other_set: string; chunk_count: number }
}
/** 一个结构集：放在格子里，或者一圈一圈放（v34） */
interface Placed {
  id: string
  structures: StructureSetDef['structures']
  grid?: GridPlacement
  rings?: Rings
}

const NETHER = ['nether_wastes', 'crimson_forest', 'warped_forest', 'soul_sand_valley', 'basalt_deltas'].map((b) => `minecraft:${b}`)
/** 要塞喜欢的群系（原版标签 stronghold_biased_to）：陆地上的 */
const LAND = (
  'plains sunflower_plains snowy_plains ice_spikes desert forest flower_forest birch_forest dark_forest pale_garden old_growth_birch_forest ' +
  'old_growth_pine_taiga old_growth_spruce_taiga taiga snowy_taiga savanna savanna_plateau windswept_hills windswept_gravelly_hills windswept_forest ' +
  'windswept_savanna jungle sparse_jungle bamboo_jungle badlands eroded_badlands wooded_badlands meadow grove snowy_slopes frozen_peaks jagged_peaks ' +
  'stony_peaks mushroom_fields dripstone_caves lush_caves'
).split(' ').map((n) => `minecraft:${n}`)
/** 主世界的全部群系：陆地，加上海、河、沼泽这些 */
const OVERWORLD = [...LAND, ...(
  'deep_frozen_ocean frozen_ocean deep_cold_ocean cold_ocean deep_ocean ocean deep_lukewarm_ocean lukewarm_ocean warm_ocean stony_shore swamp ' +
  'mangrove_swamp snowy_beach beach frozen_river river cherry_grove deep_dark'
).split(' ').map((n) => `minecraft:${n}`)]
/** 用得到的群系标签 */
const BIOME_TAGS: Record<string, string[]> = {
  'minecraft:is_overworld': OVERWORLD,
  'minecraft:has_structure/stronghold': OVERWORLD,
  'minecraft:stronghold_biased_to': LAND,
  'minecraft:is_end': ['the_end', 'end_highlands', 'end_midlands', 'small_end_islands', 'end_barrens'].map((b) => `minecraft:${b}`),
  'minecraft:has_structure/end_city': ['minecraft:end_highlands', 'minecraft:end_midlands'],
  'minecraft:has_structure/village_plains': ['minecraft:plains', 'minecraft:meadow'],
  'minecraft:has_structure/village_desert': ['minecraft:desert'],
  'minecraft:has_structure/village_savanna': ['minecraft:savanna'],
  'minecraft:has_structure/village_snowy': ['minecraft:snowy_plains'],
  'minecraft:has_structure/village_taiga': ['minecraft:taiga'],
  'minecraft:is_nether': NETHER,
  'minecraft:has_structure/nether_fortress': NETHER,
  'minecraft:has_structure/bastion_remnant': NETHER.filter((b) => b !== 'minecraft:basalt_deltas')
}
/** 末影之眼找哪些结构（原版的结构标签；mod 能往里加） */
export const EYE_TARGETS = '#minecraft:eye_of_ender_located'
const STRUCTURE_TAGS: Record<string, string[]> = {
  'minecraft:eye_of_ender_located': ['minecraft:stronghold'],
  // v40：五种村庄；公开版里是自己盖的那座
  'minecraft:village': [...['plains', 'desert', 'savanna', 'snowy', 'taiga'].map((k) => `minecraft:village_${k}`), 'demo:village']
}
const FORTRESS = 'minecraft:fortress'
const BASTION = 'minecraft:bastion_remnant'
const JIGSAW = 'minecraft:jigsaw'
/** 零件拼得起来，可是里面住的、埋的还没做（掠夺者、可疑的沙子）：先不造 */
const LATER = /^(minecraft:)?(pillager_outpost|trail_ruins)\//
const STRONGHOLD = 'minecraft:stronghold'
const END_CITY = 'minecraft:end_city'
const BRICKS = parseState('minecraft:nether_bricks')!

const BUILTIN: Record<string, StructureDef> = {
  [STRONGHOLD]: { type: STRONGHOLD, biomes: '#minecraft:has_structure/stronghold', step: 'surface_structures', terrain_adaptation: 'bury' },
  [END_CITY]: { type: END_CITY, biomes: '#minecraft:has_structure/end_city', step: 'surface_structures' },
  [FORTRESS]: { type: 'minecraft:fortress', biomes: '#minecraft:has_structure/nether_fortress', step: 'underground_decoration' },
  [BASTION]: { type: JIGSAW, biomes: '#minecraft:has_structure/bastion_remnant', step: 'surface_structures', start_pool: 'minecraft:bastion/starts', size: 6, start_height: { absolute: 33 }, max_distance_from_center: 80 }
}
const BUILTIN_SETS: Record<string, StructureSetDef> = {
  'minecraft:strongholds': {
    structures: [{ structure: STRONGHOLD, weight: 1 }],
    placement: { type: 'minecraft:concentric_rings', distance: 32, spread: 3, count: 128, preferred_biomes: '#minecraft:stronghold_biased_to', salt: 0 }
  },
  'minecraft:end_cities': {
    structures: [{ structure: END_CITY, weight: 1 }],
    placement: { type: 'minecraft:random_spread', spacing: 20, separation: 11, salt: 10387313, spread_type: 'triangular' }
  },
  'minecraft:nether_complexes': {
    structures: [
      { structure: FORTRESS, weight: 2 },
      { structure: BASTION, weight: 3 }
    ],
    placement: { type: 'minecraft:random_spread', spacing: 27, separation: 4, salt: 30084232 }
  }
}
/**
 * 要塞里刷什么（原版 NetherFortressStructure.FORTRESS_ENEMIES）：种类、权重、一群几只
 */
export const FORTRESS_MONSTERS = [
  { type: 'minecraft:blaze', weight: 10, minCount: 2, maxCount: 3 },
  { type: 'minecraft:zombified_piglin', weight: 5, minCount: 4, maxCount: 4 },
  { type: 'minecraft:wither_skeleton', weight: 8, minCount: 5, maxCount: 5 },
  { type: 'minecraft:skeleton', weight: 2, minCount: 5, maxCount: 5 },
  { type: 'minecraft:magma_cube', weight: 3, minCount: 4, maxCount: 4 }
]

/** 生成的步骤（原版 GenerationStep.Decoration）；结构在同一步的地物之前放 */
const STEPS = ['raw_generation', 'lakes', 'local_modifications', 'underground_structures', 'surface_structures', 'strongholds', 'underground_ores', 'underground_decoration', 'fluid_springs', 'vegetal_decoration', 'top_layer_modification']
/** 原版自带的全部结构在哪一步：放的时候按这一步里第几个取随机数种子，所以我们不会造的也要数进去 */
const VANILLA: Record<string, string> = {
  underground_structures: 'buried_treasure mineshaft mineshaft_mesa trail_ruins trial_chambers',
  surface_structures:
    'bastion_remnant desert_pyramid end_city igloo jungle_pyramid mansion monument ocean_ruin_cold ocean_ruin_warm pillager_outpost ruined_portal ruined_portal_desert ruined_portal_jungle ruined_portal_mountain ruined_portal_nether ruined_portal_ocean ruined_portal_swamp shipwreck shipwreck_beached stronghold swamp_hut village_desert village_plains village_savanna village_snowy village_taiga',
  underground_decoration: 'ancient_city fortress nether_fossil'
}

/** 堡垒遗迹四种开头的长、宽（原版模板的尺寸）：只用来算它看哪个群系 */
const BASTION_STARTS = [
  [46, 46],
  [30, 48],
  [38, 38],
  [16, 32]
]

export interface StructureStart {
  /** 结构的名字（minecraft:fortress，或者 mod 起的） */
  id: string
  /** 是要塞的块，还是拼起来的零件 */
  pieces: (FortressPiece | JigsawPiece | StrongholdPiece | CityPiece)[]
  box: Box
  cx: number
  cz: number
}

/** 起点在 8 个区块以内的才管 */
export const RANGE = 8

/** 装着数据包里这几类 JSON 的表（worldgen/registry 里的） */
export interface StructureData {
  defs: Iterable<[string, unknown]>
  sets: Iterable<[string, unknown]>
  pools?: ReadonlyMap<string, unknown>
  templates?: ReadonlyMap<string, unknown>
  processors?: ReadonlyMap<string, unknown>
  minY?: number
  height?: number
  /** 按原版的先后查 y = 0 的群系（v34） */
  scanBiomes?(): (qx: number, qz: number) => string
  /** 结构标签（mod 的 data/<ns>/tags/worldgen/structure/*.json，v34） */
  tags?: ReadonlyMap<string, string[]>
  /** 海平面：要塞要埋在它下面（v34） */
  seaLevel?: number
  /** 地形有多高（下界 128），不写就是 height */
  ground?: number
  /** 地面有多高（第一格空的）：贴着地面的结构要用 */
  surface?: (x: number, z: number) => number
}

const full = (id: string) => (id.includes(':') ? id : `minecraft:${id}`)

export class Structures {
  private readonly sets: Placed[] = []
  private readonly defs = new Map<string, StructureDef & { allowed: Set<string> }>()
  /** 结构 → 它那一步、在那一步里排第几 */
  private readonly order = new Map<string, { step: number; index: number }>()
  private readonly starts = new Map<string, StructureStart | null>()
  readonly jigsaw: Jigsaw
  /** 每个结构集的格子（random_spread 的），给 exclusion_zone 查 */
  private readonly placements = new Map<string, GridPlacement>()
  /** mod 加的结构标签 */
  private readonly tags: ReadonlyMap<string, string[]>
  private readonly seaLevel: number
  private readonly minY: number
  private readonly surface: ((x: number, z: number) => number) | undefined

  /**
   * @param biomes 这个维度可能出现的群系：一个都对不上的结构集不用看
   * @param biomeAt 一格（1/4 坐标）的群系
   */
  constructor(
    private readonly seed: bigint,
    biomes: readonly string[],
    private readonly biomeAt: (qx: number, qy: number, qz: number) => string,
    json: StructureData = { defs: [], sets: [] },
    /** 公开版的简化世界：下界没有堡垒遗迹的零件，它的位置都改成要塞；末地外面的岛矮几格，末地城的门槛也低几格 */
    private readonly lite = false
  ) {
    const minY = json.minY ?? 0
    this.minY = minY
    this.tags = json.tags ?? new Map()
    this.seaLevel = json.seaLevel ?? 63
    this.surface = json.surface
    this.jigsaw = new Jigsaw({ pool: (id) => json.pools?.get(id), template: (id) => json.templates?.get(id) ?? cityArt(id), processors: (id) => json.processors?.get(id) }, minY, minY + (json.height ?? 256), minY + (json.ground ?? json.height ?? 256))
    const defs = new Map<string, StructureDef>(Object.entries(BUILTIN))
    for (const [id, d] of json.defs) defs.set(id, d as StructureDef)
    const biomeSet = (b: string | string[] | undefined) => new Set((typeof b === 'string' ? (b.startsWith('#') ? (BIOME_TAGS[full(b.slice(1))] ?? []) : [b]) : (b ?? [])).map(full))
    for (const [id, d] of defs) this.defs.set(id, { ...d, type: full(d.type), allowed: biomeSet(d.biomes) })
    const possible = new Set(biomes)
    const known = (id: string) => {
      const d = this.defs.get(full(id))
      return !!d && (d.type === FORTRESS || d.type === STRONGHOLD || d.type === END_CITY || (d.type === JIGSAW && this.canBuild(d))) && [...d.allowed].some((b) => possible.has(b))
    }
    const sets = new Map<string, StructureSetDef>(Object.entries(BUILTIN_SETS))
    for (const [id, d] of json.sets) sets.set(id, d as StructureSetDef)
    for (const [id, def] of sets) {
      const p = def.placement
      const type = full(p?.type ?? '')
      if (type === 'minecraft:random_spread') this.placements.set(full(id), p as GridPlacement)
      if (!def.structures?.some((s) => known(s.structure))) continue
      const structures = lite ? def.structures.filter((s) => known(s.structure)) : def.structures
      if (type === 'minecraft:random_spread') this.sets.push({ id, structures, grid: p as GridPlacement })
      else if (type === 'minecraft:concentric_rings') {
        const liked = biomeSet((p as { preferred_biomes?: string | string[] }).preferred_biomes)
        this.sets.push({ id, structures, rings: new Rings(seed, p as RingPlacement, () => {
          const at = json.scanBiomes?.() ?? ((qx: number, qz: number) => this.biomeAt(qx, 0, qz))
          return (qx, qz) => liked.has(at(qx, qz))
        }) })
      }
    }
    // 同一步里的顺序：按名字排（原版注册表的顺序：先比路径、再比命名空间）
    const steps = new Map<number, string[]>()
    for (const [id, d] of this.defs) {
      const step = Math.max(0, STEPS.indexOf(d.step ?? 'surface_structures'))
      steps.set(step, [...(steps.get(step) ?? []), id])
    }
    const key = (id: string) => [id.slice(id.indexOf(':') + 1), id].join('|')
    for (const [step, list] of steps)
      [...new Set([...list, ...(VANILLA[STEPS[step]] ?? '').split(' ').filter(Boolean).map(full)])].sort((a, b) => (key(a) < key(b) ? -1 : 1)).forEach((id, index) => this.order.set(id, { step, index }))
  }

  /** 这个维度有没有我们会造的结构 */
  get any(): boolean {
    return this.sets.length > 0
  }

  /** 拼得出来：有第一块的池子 */
  private canBuild(d: StructureDef): boolean {
    if (LATER.test(d.start_pool ?? '')) return false
    // 用到了还没做的（远古城市、试炼密室），造出来也是错的，不如不造
    if (d.pool_aliases?.length || !/^(none|beard_thin|bury)$/.test(d.terrain_adaptation ?? 'none')) return false
    return !!d.start_pool && !!this.jigsaw.pool(full(d.start_pool))?.list.some((e) => e.template)
  }

  /** 这种结构里刷什么怪（数据包、mod 的 spawn_overrides 优先）；没有自己的表（堡垒遗迹）返回 null */
  monstersOf(id: string): { monsters: typeof FORTRESS_MONSTERS; rule: StructureBoxes['rule'] } | null {
    const d = this.defs.get(id)
    const own = d?.spawn_overrides?.monster
    if (d?.type === FORTRESS) return { monsters: own?.spawns ?? FORTRESS_MONSTERS, rule: 'fortress' }
    return own?.spawns ? { monsters: own.spawns, rule: own.bounding_box === 'full' ? 'full' : 'piece' } : null
  }

  /** (cx, cz) 所在的格子里，抽中的是哪个区块（原版 getPotentialStructureChunk） */
  private spot(p: GridPlacement, gx: number, gz: number): [number, number] {
    // 原版 setLargeFeatureWithSalt
    const r = new FastLegacyRandom(toLong(BigInt(gx) * 341873128712n + BigInt(gz) * 132897987541n + this.seed + BigInt(p.salt)))
    const n = p.spacing - p.separation
    const tri = p.spread_type === 'triangular'
    const one = () => (tri ? Math.floor((r.nextInt(n) + r.nextInt(n)) / 2) : r.nextInt(n))
    const x = one()
    return [gx * p.spacing + x, gz * p.spacing + one()]
  }

  /** 从区块 (cx, cz) 开始的结构；没有返回 null */
  startAt(cx: number, cz: number): StructureStart | null {
    const k = `${cx},${cz}`
    const have = this.starts.get(k)
    if (have !== undefined) return have
    let out: StructureStart | null = null
    for (const s of this.sets) if (this.candidates(s, cx, cz, 0).length && !(s.grid && this.excluded(s.grid, cx, cz)) && (out = this.choose(s, cx, cz))) break
    if (this.starts.size > 4000) this.starts.clear()
    this.starts.set(k, out)
    return out
  }

  /** 一个结构集抽中的区块里，离 (cx, cz) 不超过 range 个区块的（不管最后放没放成） */
  private candidates(s: Placed, cx: number, cz: number, range: number): [number, number][] {
    if (s.rings) return s.rings.near(cx, cz, range)
    const p = s.grid!
    const out: [number, number][] = []
    const g = (c: number) => Math.floor(c / p.spacing)
    for (let gx = g(cx - range); gx <= g(cx + range); gx++)
      for (let gz = g(cz - range); gz <= g(cz + range); gz++) {
        const [x, z] = this.spot(p, gx, gz)
        if (Math.abs(x - cx) <= range && Math.abs(z - cz) <= range) out.push([x, z])
      }
    return out
  }

  /** 离另一种结构太近，让开（原版 StructurePlacement.ExclusionZone；看的是格子里抽中的区块，不管那里最后放没放成） */
  private excluded(p: GridPlacement, cx: number, cz: number): boolean {
    const e = p.exclusion_zone
    const o = e && this.placements.get(full(e.other_set))
    if (!e || !o) return false
    return this.candidates({ id: '', structures: [], grid: o }, cx, cz, e.chunk_count).length > 0
  }

  /** 按权重挑一种；群系不对就去掉它再挑（原版 createStructures） */
  private choose(def: Placed, cx: number, cz: number): StructureStart | null {
    const left = def.structures.map((s) => ({ id: full(s.structure), weight: s.weight }))
    if (left.length === 1) return this.generate(left[0].id, cx, cz) || null
    const r = new FastLegacyRandom(0n)
    setLargeFeatureSeed(r, this.seed, cx, cz)
    let total = left.reduce((s, e) => s + e.weight, 0)
    while (left.length) {
      let n = r.nextInt(total)
      let i = 0
      while ((n -= left[i].weight) >= 0) i++
      const got = this.generate(left[i].id, cx, cz)
      if (got !== false) return got
      total -= left[i].weight
      left.splice(i, 1)
    }
    return null
  }

  /** 要塞怎么拼：试第 i 次用世界种子 + i */
  private stronghold(cx: number, cz: number) {
    return layStronghold(
      (i) => {
        const r = new FastLegacyRandom(0n)
        setLargeFeatureSeed(r, this.seed + BigInt(i), cx, cz)
        return r
      },
      cx * 16 + 2,
      cz * 16 + 2,
      this.seaLevel,
      this.minY
    )
  }

  /** 末地城（v36）：从 (x, y, z) 往上拼 */
  private city(r: FastLegacyRandom, x: number, y: number, z: number, rot: Rot) {
    return layEndCity((n) => this.jigsaw.template(`minecraft:end_city/${n}`)!, x, y, z, rot, r)
  }

  /** false：这里放不了；null：放得了，但是我们不会造（位置还是它的） */
  private generate(id: string, cx: number, cz: number): StructureStart | null | false {
    const d = this.defs.get(id)
    if (!d) return false
    const r = new FastLegacyRandom(0n)
    setLargeFeatureSeed(r, this.seed, cx, cz)
    const ok = (x: number, y: number, z: number) => d.allowed.has(this.biomeAt(x >> 2, y >> 2, z >> 2))
    if (d.type === FORTRESS) {
      if (!ok(cx * 16, 64, cz * 16)) return false
      return { id, cx, cz, ...layFortress(r, cx * 16 + 2, cz * 16 + 2) }
    }
    if (d.type === END_CITY) {
      // 地板嵌在四个角里最低的那块地上；低于 60 就是岛边、空的
      const rot = r.nextInt(4) as Rot
      const dx = rot === 1 || rot === 2 ? -5 : 5
      const dz = rot === 2 || rot === 3 ? -5 : 5
      const x = cx * 16 + 7
      const z = cz * 16 + 7
      const top = (a: number, b: number) => (this.surface?.(a, b) ?? END_CITY_KEEP + 1) - 1
      const y = Math.min(top(x, z), top(x, z + dz), top(x + dx, z), top(x + dx, z + dz))
      return y >= END_CITY_KEEP - (this.lite ? 4 : 0) && ok(x, y, z) && { id, cx, cz, ...this.city(r, x, y, z, rot) }
    }
    if (d.type === STRONGHOLD) return ok(cx * 16, 0, cz * 16) ? { id, cx, cz, ...this.stronghold(cx, cz) } : false
    if (d.type === JIGSAW && this.canBuild(d)) {
      const l = this.jigsaw.lay(d as JigsawDef, cx, cz, r, ok, this.surface)
      return l && { id, cx, cz, ...l }
    }
    if (id === BASTION) {
      // 没有零件：开头那一块随便转一个方向，看它正中间的群系
      const turn = r.nextInt(4)
      const [w, l] = BASTION_STARTS[r.nextInt(4)]
      const x = [w - 1, 1 - l, 1 - w, l - 1][turn]
      const z = [l - 1, w - 1, 1 - l, 1 - w][turn]
      return ok(Math.trunc((cx * 32 + x) / 2), 33, Math.trunc((cz * 32 + z) / 2)) ? null : false
    }
    return false
  }

  /**
   * 不管种子、群系，就在这里造一座（v32，/place structure、/place template）。看不见真正的世界，都当放在空气里
   * @returns 改了哪些格子（x, y, z, 状态，四个一组，按放的顺序）、箱子和刷怪笼、生物；没有这个结构、拼不出来返回 null
   */
  buildAt(kind: 'structure' | 'template', id: string, x: number, y: number, z: number, rot: Rot = 0): Built | null {
    const cells = new Map<string, number>()
    const level: StructureLevel = { minY: this.jigsaw.minY, get: (a, b, c) => cells.get(`${a},${b},${c}`) ?? 0, set: (a, b, c, s) => void cells.set(`${a},${b},${c}`, s), ground: (a, c) => this.surface?.(a, c) ?? y }
    const out: Built = { cells: new Int32Array(0), legs: new Int32Array(0), blocks: [], mobs: [] }
    let boxes: Box[] | null = null
    const notes: StructureNotes = {
      chest: (a, b, c, table, seed) => void out.blocks.push([a, b, c, { kind: 'chest', items: new Array(27).fill(null), loot: { table, seed: seed.toString() } }]),
      spawner: (a, b, c, mob) => void out.blocks.push([a, b, c, { kind: 'spawner', items: [], mob, delay: 20 }]),
      block: (a, b, c, be) => void out.blocks.push([a, b, c, be]),
      mob: (m) => void out.mobs.push(m)
    }
    const r = new WorldgenRandom(0n)
    if (kind === 'template') {
      const t = this.jigsaw.template(id)
      if (!t) return null
      r.setSeed(this.seed ^ BigInt(getSeed(x, y, z)))
      placeTemplate(t, x, y, z, rot, [], level, t.box(x, y, z, rot), r, { x, y, z }, notes)
    } else {
      const d = this.defs.get(id)
      const [cx, cz] = [x >> 4, z >> 4]
      const g = new FastLegacyRandom(0n)
      setLargeFeatureSeed(g, this.seed, cx, cz)
      const s = !d ? null : d.type === FORTRESS ? { id, cx, cz, ...layFortress(g, cx * 16 + 2, cz * 16 + 2) } : d.type === STRONGHOLD ? { id, cx, cz, ...this.stronghold(cx, cz) } : d.type === END_CITY ? { id, cx, cz, ...this.city(g, cx * 16 + 7, y, cz * 16 + 7, g.nextInt(4) as Rot) } : d.type === JIGSAW && this.canBuild(d) ? this.jigsaw.lay(d as JigsawDef, cx, cz, g, () => true, this.surface) : null
      if (!s) return null
      const start = { id, cx, cz, ...s } as StructureStart
      if (d!.type === FORTRESS) boxes = start.pieces.map((p) => p.box)
      for (let i = start.box.x0 >> 4; i <= start.box.x1 >> 4; i++)
        for (let j = start.box.z0 >> 4; j <= start.box.z1 >> 4; j++) this.place([start], i, j, this.jigsaw.top - this.jigsaw.minY, level, r, r.setDecorationSeed(this.seed, i * 16, j * 16), notes)
    }
    const [body, legs]: number[][] = [[], []]
    for (const [k, s] of cells) {
      const [a, b, c] = k.split(',').map(Number)
      ;(boxes && s === BRICKS && !boxes.some((q) => inside(q, a, b, c)) ? legs : body).push(a, b, c, s)
    }
    out.cells = Int32Array.from(body)
    out.legs = Int32Array.from(legs)
    return out
  }

  /** 伸到区块 (cx, cz) 里来的结构（起点在 8 个区块以内的） */
  touching(cx: number, cz: number): StructureStart[] {
    const box: Box = { x0: cx * 16, y0: -Infinity, z0: cz * 16, x1: cx * 16 + 15, y1: Infinity, z1: cz * 16 + 15 }
    const out: StructureStart[] = []
    for (const set of this.sets)
      for (const [x, z] of this.candidates(set, cx, cz, RANGE)) {
        const s = this.startAt(x, z)
        if (!s || out.includes(s)) continue
        // 会推开地形的，盒子四面各大 12 格（原版 Structure.adjustBoundingBox）
        const grow = this.adapts(s) !== 'none' ? 12 : 0
        if (intersects(s.box, { ...box, x0: box.x0 - grow, z0: box.z0 - grow, x1: box.x1 + grow, z1: box.z1 + grow })) out.push(s)
      }
    return out
  }

  /** 一圈一圈放的结构集全部的位置（区块坐标），对照原版用 */
  allSpots(set: string): [number, number][] {
    return this.sets.find((s) => full(s.id) === set)?.rings?.near(0, 0, 1e6) ?? []
  }

  private adapts(s: StructureStart): string {
    return this.defs.get(s.id)?.terrain_adaptation ?? 'none'
  }

  /** 这个区块的地形要给结构让多少（v34）；大部分区块是 null */
  beardAt(cx: number, cz: number): Beard | null {
    if (!this.sets.length) return null
    const near = this.touching(cx, cz)
    const of = (how: string) => near.filter((s) => this.adapts(s) === how).flatMap((s) => s.pieces.map((p) => ('element' in p ? { box: p.box, delta: p.delta, rigid: p.element.rigid, junctions: p.junctions } : p)))
    return near.length ? beardAround(of('bury'), of('beard_thin'), cx, cz) : null
  }

  /** 这个区块里放得下哪些结构、在哪一步（没有返回空的） */
  stepsAt(cx: number, cz: number): Map<number, StructureStart[]> {
    const out = new Map<number, StructureStart[]>()
    for (const s of this.touching(cx, cz)) {
      const { step } = this.order.get(s.id)!
      out.set(step, [...(out.get(step) ?? []), s])
    }
    return out
  }

  /** 把这一步的结构落在区块 (cx, cz) 里的部分放进世界（原版 applyBiomeDecoration 里、放这一步的地物之前） */
  place(starts: readonly StructureStart[], cx: number, cz: number, height: number, level: StructureLevel, r: WorldgenRandom, decorationSeed: bigint, notes: StructureNotes, feature?: (id: string, r: WorldgenRandom, x: number, y: number, z: number) => void): void {
    const limit: Box = { x0: cx * 16, y0: level.minY + 1, z0: cz * 16, x1: cx * 16 + 15, y1: level.minY + height - 1, z1: cz * 16 + 15 }
    const byIndex = [...starts].sort((a, b) => this.order.get(a.id)!.index - this.order.get(b.id)!.index)
    let last = ''
    for (const s of byIndex) {
      const { step, index } = this.order.get(s.id)!
      if (s.id !== last) r.setFeatureSeed(decorationSeed, index, step)
      last = s.id
      const origin = originOf(s)
      for (const p of s.pieces) if (intersects(p.box, limit)) 'city' in p ? placeCity(p, level, limit, r, origin, notes) : 'element' in p ? placeJigsaw(p, level, limit, r, origin, notes, feature && ((f, x, y, z) => feature(f, r, x, y, z))) : 'door' in p ? placeStrongholdPiece(p, level, limit, r, notes) : placePiece(p, level, limit, r, notes)
    }
  }

  /** 写的是标签（"#minecraft:eye_of_ender_located"）就是里面的随便哪种（v34） */
  private wanted(id: string | undefined): ((structure: string) => boolean) | null {
    if (!id) return null
    if (!id.startsWith('#')) return (s) => full(s) === id
    const list = new Set([...(STRUCTURE_TAGS[full(id.slice(1))] ?? []), ...(this.tags.get(full(id.slice(1))) ?? [])].map(full))
    return (s) => list.has(full(s))
  }

  /**
   * 离 (x, z) 最近的结构（原版 /locate：一圈一圈往外找格子，这一圈里有就取最近的）。返回起点区块的角，没有返回 null
   * @param id 不写就是随便哪种；# 开头是结构标签
   */
  nearest(x: number, z: number, id?: string, rings = 100): { id: string; x: number; z: number } | null {
    const want = this.wanted(id)
    let best: { id: string; x: number; z: number } | null = null
    let bestD = Infinity
    for (const { structures, grid: p, rings: circle } of this.sets) {
      if (want && !structures.some((s) => want(s.structure))) continue
      if (circle)
        for (const [cx, cz] of circle.byDistance(x, z)) {
          const s = this.startAt(cx, cz)
          if (!s || (want && !want(s.id))) continue
          const d = (cx * 16 - x) ** 2 + (cz * 16 - z) ** 2
          if (d < bestD) {
            bestD = d
            best = { id: s.id, x: cx * 16, z: cz * 16 }
          }
          break
        }
      if (!p) continue
      const gx = Math.floor((x >> 4) / p.spacing)
      const gz = Math.floor((z >> 4) / p.spacing)
      let found = false
      for (let k = 0; k <= rings && !found; k++)
        for (let i = -k; i <= k; i++)
          for (let j = -k; j <= k; j++) {
            if (Math.abs(i) !== k && Math.abs(j) !== k) continue
            const [cx, cz] = this.spot(p, gx + i, gz + j)
            const s = this.startAt(cx, cz)
            if (!s || (want && !want(s.id))) continue
            found = true
            const d = (cx * 16 - x) ** 2 + (cz * 16 - z) ** 2
            if (d < bestD) {
              bestD = d
              best = { id: s.id, x: cx * 16, z: cz * 16 }
            }
          }
    }
    return best
  }
}

/** 一个区块附近的要塞这类有自己刷怪表的结构，发给主线程：整座的盒子、每一块的盒子 */
export interface StructureBoxes {
  /** 怎样算在里面：要塞有自己的规矩；别的看写的是 piece（在某一块里）还是 full（在整座的盒子里） */
  rule: 'fortress' | 'piece' | 'full'
  whole: Box[]
  pieces: Box[]
}

export function structureBoxes(near: readonly { box: Box; pieces: readonly { box: Box }[] }[], cx: number, cz: number, rule: StructureBoxes['rule'] = 'fortress'): StructureBoxes {
  const chunk: Box = { x0: cx * 16, y0: -Infinity, z0: cz * 16, x1: cx * 16 + 15, y1: Infinity, z1: cz * 16 + 15 }
  return { rule, whole: near.map((f) => f.box), pieces: near.flatMap((f) => f.pieces.map((p) => p.box).filter((b) => intersects(b, chunk))) }
}

/**
 * 这一格算不算在要塞里、该刷要塞的怪（原版 NaturalSpawner.mobsAt）：
 * 脚下是下界砖、在整座的盒子里；或者就在某一块的盒子里（悬在桥外面一点的空中也算）
 */
export const inFortress = (b: StructureBoxes, x: number, y: number, z: number, onBricks: boolean): boolean =>
  ((b.rule === 'full' || (b.rule === 'fortress' && onBricks)) && b.whole.some((q) => inside(q, x, y, z))) || (b.rule !== 'full' && b.pieces.some((q) => inside(q, x, y, z)))
