import { setLargeFeatureSeed } from '../carver/Carver'
import { FastLegacyRandom } from '../random/FastLegacyRandom'
import { toLong } from '../random/RandomSource'
import { WorldgenRandom } from '../random/WorldgenRandom'
import { getSeed } from '../math/Mth'
import type { BlockEntity } from '../../../items/containers'
import type { Rot } from '../../turnState'
import { parseState } from '../../blocks'
import { layFortress, placePiece, type FortressPiece } from './fortress'
import { Jigsaw, originOf, placeJigsaw, type JigsawDef, type JigsawPiece } from './jigsaw'
import { inside, intersects, type Box, type MadeMob, type StructureLevel, type StructureNotes } from './piece'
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
 * 会造两类：下界要塞（fortress.ts），拼零件的（type 是 minecraft:jigsaw，jigsaw.ts；v32 起，堡垒遗迹就是）。
 * 堡垒遗迹的零件在原版数据里。没有这些数据的时候它也占着位置：抽到它、群系也合适的地方，原版没有要塞，我们也就空着
 * （玄武岩三角洲里没有遗迹，会改抽要塞——所以要算出原版的遗迹从哪个群系开始）。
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
  placement: { type: string; spacing: number; separation: number; salt: number; spread_type?: string; exclusion_zone?: { other_set: string; chunk_count: number } }
}

const NETHER = ['nether_wastes', 'crimson_forest', 'warped_forest', 'soul_sand_valley', 'basalt_deltas'].map((b) => `minecraft:${b}`)
/** 用得到的群系标签 */
const BIOME_TAGS: Record<string, string[]> = {
  'minecraft:is_nether': NETHER,
  'minecraft:has_structure/nether_fortress': NETHER,
  'minecraft:has_structure/bastion_remnant': NETHER.filter((b) => b !== 'minecraft:basalt_deltas')
}
const FORTRESS = 'minecraft:fortress'
const BASTION = 'minecraft:bastion_remnant'
const JIGSAW = 'minecraft:jigsaw'
const BRICKS = parseState('minecraft:nether_bricks')!

const BUILTIN: Record<string, StructureDef> = {
  [FORTRESS]: { type: 'minecraft:fortress', biomes: '#minecraft:has_structure/nether_fortress', step: 'underground_decoration' },
  [BASTION]: { type: JIGSAW, biomes: '#minecraft:has_structure/bastion_remnant', step: 'surface_structures', start_pool: 'minecraft:bastion/starts', size: 6, start_height: { absolute: 33 }, max_distance_from_center: 80 }
}
const BUILTIN_SETS: Record<string, StructureSetDef> = {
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
  pieces: (FortressPiece | JigsawPiece)[]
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
  /** 地形有多高（下界 128），不写就是 height */
  ground?: number
  /** 地面有多高（第一格空的）：贴着地面的结构要用 */
  surface?: (x: number, z: number) => number
}

const full = (id: string) => (id.includes(':') ? id : `minecraft:${id}`)

export class Structures {
  private readonly sets: { id: string; def: StructureSetDef }[] = []
  private readonly defs = new Map<string, StructureDef & { allowed: Set<string> }>()
  /** 结构 → 它那一步、在那一步里排第几 */
  private readonly order = new Map<string, { step: number; index: number }>()
  private readonly starts = new Map<string, StructureStart | null>()
  readonly jigsaw: Jigsaw
  /** 每个结构集的格子（random_spread 的），给 exclusion_zone 查 */
  private readonly placements = new Map<string, StructureSetDef['placement']>()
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
    /** 公开版的简化下界：没有堡垒遗迹的零件，它的位置都改成要塞 */
    onlyFortress = false
  ) {
    const minY = json.minY ?? 0
    this.surface = json.surface
    this.jigsaw = new Jigsaw({ pool: (id) => json.pools?.get(id), template: (id) => json.templates?.get(id), processors: (id) => json.processors?.get(id) }, minY, minY + (json.height ?? 256), minY + (json.ground ?? json.height ?? 256))
    const defs = new Map<string, StructureDef>(Object.entries(BUILTIN))
    for (const [id, d] of json.defs) defs.set(id, d as StructureDef)
    for (const [id, d] of defs) {
      const list = typeof d.biomes === 'string' ? (d.biomes.startsWith('#') ? (BIOME_TAGS[full(d.biomes.slice(1))] ?? []) : [d.biomes]) : (d.biomes ?? [])
      this.defs.set(id, { ...d, type: full(d.type), allowed: new Set(list.map(full)) })
    }
    const possible = new Set(biomes)
    const known = (id: string) => {
      const d = this.defs.get(full(id))
      return !!d && (d.type === FORTRESS || (d.type === JIGSAW && this.canBuild(d))) && [...d.allowed].some((b) => possible.has(b))
    }
    const sets = new Map<string, StructureSetDef>(Object.entries(BUILTIN_SETS))
    for (const [id, d] of json.sets) sets.set(id, d as StructureSetDef)
    for (const [id, def] of sets) {
      if (full(def.placement?.type ?? '') === 'minecraft:random_spread') this.placements.set(full(id), def.placement)
      if (full(def.placement?.type ?? '') !== 'minecraft:random_spread' || !def.structures?.some((s) => known(s.structure))) continue
      this.sets.push({ id, def: onlyFortress ? { ...def, structures: def.structures.filter((s) => known(s.structure)) } : def })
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
    // 用到了还没做的（村庄、前哨站、远古城市、试炼密室），造出来也是错的，不如不造
    if (d.use_expansion_hack || d.pool_aliases?.length || (d.terrain_adaptation ?? 'none') !== 'none') return false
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
  private spot(p: StructureSetDef['placement'], gx: number, gz: number): [number, number] {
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
    for (const { def } of this.sets) {
      const p = def.placement
      const [x, z] = this.spot(p, Math.floor(cx / p.spacing), Math.floor(cz / p.spacing))
      if (x === cx && z === cz && !this.excluded(p, cx, cz) && (out = this.choose(def, cx, cz))) break
    }
    if (this.starts.size > 4000) this.starts.clear()
    this.starts.set(k, out)
    return out
  }

  /** 离另一种结构太近，让开（原版 StructurePlacement.ExclusionZone；看的是格子里抽中的区块，不管那里最后放没放成） */
  private excluded(p: StructureSetDef['placement'], cx: number, cz: number): boolean {
    const e = p.exclusion_zone
    const o = e && this.placements.get(full(e.other_set))
    if (!e || !o) return false
    const g = (c: number) => Math.floor(c / o.spacing)
    for (let gx = g(cx - e.chunk_count); gx <= g(cx + e.chunk_count); gx++)
      for (let gz = g(cz - e.chunk_count); gz <= g(cz + e.chunk_count); gz++) {
        const [x, z] = this.spot(o, gx, gz)
        if (Math.abs(x - cx) <= e.chunk_count && Math.abs(z - cz) <= e.chunk_count) return true
      }
    return false
  }

  /** 按权重挑一种；群系不对就去掉它再挑（原版 createStructures） */
  private choose(def: StructureSetDef, cx: number, cz: number): StructureStart | null {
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
    const level: StructureLevel = { minY: this.jigsaw.minY, get: (a, b, c) => cells.get(`${a},${b},${c}`) ?? 0, set: (a, b, c, s) => void cells.set(`${a},${b},${c}`, s) }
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
      const s = !d ? null : d.type === FORTRESS ? { id, cx, cz, ...layFortress(g, cx * 16 + 2, cz * 16 + 2) } : d.type === JIGSAW && this.canBuild(d) ? this.jigsaw.lay(d as JigsawDef, cx, cz, g, () => true, this.surface) : null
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
    for (const { def } of this.sets) {
      const p = def.placement
      const g = (c: number) => Math.floor(c / p.spacing)
      for (let gx = g(cx - RANGE); gx <= g(cx + RANGE); gx++)
        for (let gz = g(cz - RANGE); gz <= g(cz + RANGE); gz++) {
          const [x, z] = this.spot(p, gx, gz)
          if (Math.abs(x - cx) > RANGE || Math.abs(z - cz) > RANGE) continue
          const s = this.startAt(x, z)
          if (s && !out.includes(s) && intersects(s.box, box)) out.push(s)
        }
    }
    return out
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
  place(starts: readonly StructureStart[], cx: number, cz: number, height: number, level: StructureLevel, r: WorldgenRandom, decorationSeed: bigint, notes: StructureNotes): void {
    const limit: Box = { x0: cx * 16, y0: level.minY + 1, z0: cz * 16, x1: cx * 16 + 15, y1: level.minY + height - 1, z1: cz * 16 + 15 }
    const byIndex = [...starts].sort((a, b) => this.order.get(a.id)!.index - this.order.get(b.id)!.index)
    let last = ''
    for (const s of byIndex) {
      const { step, index } = this.order.get(s.id)!
      if (s.id !== last) r.setFeatureSeed(decorationSeed, index, step)
      last = s.id
      const origin = originOf(s)
      for (const p of s.pieces) if (intersects(p.box, limit)) 'element' in p ? placeJigsaw(p, level, limit, r, origin, notes) : placePiece(p, level, limit, r, notes)
    }
  }

  /**
   * 离 (x, z) 最近的结构（原版 /locate：一圈一圈往外找格子，这一圈里有就取最近的）。返回起点区块的角，没有返回 null
   * @param id 不写就是随便哪种
   */
  nearest(x: number, z: number, id?: string, rings = 100): { id: string; x: number; z: number } | null {
    let best: { id: string; x: number; z: number } | null = null
    let bestD = Infinity
    for (const { def } of this.sets) {
      if (id && !def.structures.some((s) => full(s.structure) === id)) continue
      const p = def.placement
      const gx = Math.floor((x >> 4) / p.spacing)
      const gz = Math.floor((z >> 4) / p.spacing)
      let found = false
      for (let k = 0; k <= rings && !found; k++)
        for (let i = -k; i <= k; i++)
          for (let j = -k; j <= k; j++) {
            if (Math.abs(i) !== k && Math.abs(j) !== k) continue
            const [cx, cz] = this.spot(p, gx + i, gz + j)
            const s = this.startAt(cx, cz)
            if (!s || (id && s.id !== id)) continue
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
