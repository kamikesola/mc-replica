import type { FastLegacyRandom } from '../random/FastLegacyRandom'
import { intersects, type Box, type StructureLevel, type StructureNotes } from './piece'
import type { Junction } from './beard'
import { placeTemplate, processors, Template, type Joint, type Processor } from './template'
import { BLOCK_OF, parseState } from '../../blocks'
import type { Rot } from '../../turnState'

/**
 * 拼零件的结构（v32，原版 JigsawPlacement，1.21.4）：堡垒遗迹、以后的村庄，还有 mod 自己的。
 *
 *   零件（structure/*.json）        一小块存好的方块，上面有几个“接口”（拼图方块）
 *   池子（worldgen/template_pool）  一堆零件，各有各的权重
 *
 * 每个接口写着三件事：我叫什么（name）、要接叫什么的（target）、从哪个池子里拿（pool）。
 * 从第一块开始：对它的每个接口，把那个池子打乱，一个个拿出来试，每个再打乱四个方向试；
 * 接口对得上、又不和已有的零件撞上，就接上去，然后轮到新零件的接口。最多接 size 层，离起点不超过 80 格。
 *
 * 接口开在自己里面的（房间里的箱子、站着的猪灵），接上去的零件得整个待在这块里面，不占外面的地方。
 *
 * 抽随机数的次数、顺序都和原版一样，所以同一个种子，遗迹在同一个地方、长得一模一样。
 * 和原版对过（tests/fixtures/bastion32.json）。
 *
 * v40 有了村庄要的几样：
 *   贴着地面铺的零件（projection: terrain_matching）  村里的路：拼的时候问接口那一格地面多高，放的时候一列一列落到地上
 *   地物零件（feature_pool_element）                  树、干草堆、花：不是一块方块，是一个地物，占一格
 *   往下探（use_expansion_hack）                      矮房子按“里面还要接的东西有多高”占地方，灯柱就不会戳进屋檐
 *   垫平地形（terrain_adaptation: beard_thin）        见 beard.ts，这里记下每个接口接在哪、那里地面多高（junctions）
 *
 * 没做的：池子别名（试炼密室）。
 */

type Obj = Record<string, unknown>

interface Element {
  /** null：空的，抽到它这个接口就不接了 */
  template: Template | null
  procs: Processor[]
  /** false：沿着地面铺（原版 projection 是 terrain_matching） */
  rigid: boolean
  /** 是一个地物，不是方块 */
  feature?: string
}
interface Pool {
  /** 按权重展开 */
  list: Element[]
  /** 最高的一块多高 */
  tall: number
  fallback: string
}

export interface JigsawPiece {
  element: Element
  x: number
  y: number
  z: number
  rot: Rot
  box: Box
  /** 地板比盒子底高多少（原版 groundLevelDelta） */
  delta: number
  /** 和别的零件接在哪，那里的地面多高 */
  junctions: Junction[]
}
export interface JigsawLayout {
  pieces: JigsawPiece[]
  box: Box
}

/** worldgen/structure 里 type 是 minecraft:jigsaw 的 */
export interface JigsawDef {
  start_pool: string
  size: number
  start_height?: unknown
  max_distance_from_center?: number
  start_jigsaw_name?: string
  /** 起点贴着地面（start_height 是比地面高多少） */
  project_start_to_heightmap?: string
  use_expansion_hack?: boolean
  terrain_adaptation?: string
  pool_aliases?: unknown[]
}

const EMPTY = 'minecraft:empty'
/** 空的 */
const NONE: Element = { template: null, procs: [], rigid: true }
/** 普通的零件，地板在第二层（原版 StructurePoolElement.getGroundLevelDelta） */
const FLOOR = 1
/** 地物零件：占一格，只有朝下的一个接口 */
const FEATURE = { size: [1, 1, 1], palette: [{ Name: 'minecraft:jigsaw', Properties: { orientation: 'down_south' } }], blocks: [[0, 0, 0, 0]], nbt: [[0, 0, 0, { name: 'minecraft:bottom', target: EMPTY, pool: EMPTY, final_state: 'minecraft:air', joint: 'rollable' }]] }
const AIRS = new Set(['air', 'cave_air', 'void_air', 'structure_block'].map((n) => parseState(`minecraft:${n}`)).filter((s) => s !== undefined).map((s) => BLOCK_OF[s!]))
const SKIP_AIR: Processor = (s) => (AIRS.has(BLOCK_OF[s]) ? -1 : s)
const full = (id: string) => (id.includes(':') ? id : `minecraft:${id}`)
const OPPOSITE: Record<string, string> = { up: 'down', down: 'up', north: 'south', south: 'north', east: 'west', west: 'east' }
const STEP: Record<string, [number, number, number]> = { up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0] }

/** 原版 Util.shuffle */
function shuffle<T>(list: readonly T[], r: { nextInt(n: number): number }): T[] {
  const a = list.slice()
  for (let i = a.length; i > 1; i--) {
    const j = r.nextInt(i)
    ;[a[i - 1], a[j]] = [a[j], a[i - 1]]
  }
  return a
}

/** 还空着的地方：一个大盒子，挖掉已经放了的 */
interface Room {
  outer: Box
  taken: Box[]
}
const fits = (r: Room, b: Box): boolean =>
  b.x0 >= r.outer.x0 && b.x1 <= r.outer.x1 && b.y0 >= r.outer.y0 && b.y1 <= r.outer.y1 && b.z0 >= r.outer.z0 && b.z1 <= r.outer.z1 && !r.taken.some((t) => intersects(t, b))

/** 等着接的零件：优先级高的先，一样的先来先接（原版 SequencedPriorityIterator） */
class Waiting<T> {
  private readonly by = new Map<number, T[]>()
  add(v: T, priority: number): void {
    const q = this.by.get(priority)
    if (q) q.push(v)
    else this.by.set(priority, [v])
  }
  next(): T | undefined {
    let best = -Infinity
    for (const [p, q] of this.by) if (q.length && p > best) best = p
    return this.by.get(best)?.shift()
  }
}

/** 高度：{ absolute: 33 } 这种，或者一段里随机（原版 HeightProvider 里简单的几种） */
function height(h: unknown, minY: number, top: number, r: FastLegacyRandom): number {
  const anchor = (a: Obj) => (a.absolute !== undefined ? Number(a.absolute) : a.above_bottom !== undefined ? minY + Number(a.above_bottom) : top - 1 - Number(a.below_top ?? 0))
  if (typeof h === 'number') return h
  const o = (h ?? { absolute: 0 }) as Obj
  if (o.type === undefined) return anchor(o)
  if (String(o.type).endsWith('constant')) return anchor(o.value as Obj)
  const [a, b] = [anchor(o.min_inclusive as Obj), anchor(o.max_inclusive as Obj)]
  return a > b ? a : a + r.nextInt(b - a + 1)
}

export class Jigsaw {
  private readonly pools = new Map<string, Pool | null>()
  private readonly templates = new Map<string, Template | null>()
  private readonly lists = new Map<string, Processor[]>()

  constructor(
    private readonly json: { pool(id: string): unknown; template(id: string): unknown; processors(id: string): unknown },
    readonly minY: number,
    /** 维度的顶（下界 256），零件拼到这里为止 */
    readonly top: number,
    /** 地形的顶（下界 128），start_height 里的 below_top 从这里往下数 */
    private readonly ground = top
  ) {}

  template(id: string): Template | null {
    let t = this.templates.get(full(id))
    if (t !== undefined) return t
    const j = this.json.template(full(id))
    t = null
    if (j)
      try {
        t = new Template(j, full(id))
      } catch (e) {
        console.error((e as Error).message)
      }
    else console.warn(`找不到结构模板 ${full(id)}`)
    this.templates.set(full(id), t)
    return t
  }

  private procs(j: unknown): Processor[] {
    if (typeof j !== 'string') return processors(j, '处理器')
    const id = full(j)
    let p = this.lists.get(id)
    if (!p) {
      const def = this.json.processors(id)
      if (!def && id !== EMPTY) console.warn(`找不到处理器 ${id}`)
      this.lists.set(id, (p = processors(def ?? [], id)))
    }
    return p
  }

  private element(e: Obj): Element {
    const type = String(e.element_type ?? '').replace('minecraft:', '')
    if (type === 'empty_pool_element') return NONE
    const rigid = e.projection !== 'terrain_matching'
    if (type === 'feature_pool_element') {
      const feature = full(String(e.feature))
      const t = new Template(FEATURE, `feature:${feature}`)
      // 不管怎么转，接口都朝一个方向
      t.jointsAt = () => t.joints
      return { template: t, procs: [], rigid, feature }
    }
    // 一叠一起放的：接口、盒子都看第一个（原版 ListPoolElement），我们只放第一个
    if (type === 'list_pool_element') return this.element((e.elements as Obj[])[0])
    if (type === 'single_pool_element' || type === 'legacy_single_pool_element') {
      const procs = this.procs(e.processors ?? [])
      // 老式的零件：空气不放（房子没填满的角落留着原来的地）
      return { template: this.template(String(e.location)), procs: type.startsWith('legacy') ? [...procs, SKIP_AIR] : procs, rigid }
    }
    console.warn(`还不会这种零件：${type}，当成空的`)
    return NONE
  }

  /** 池子；没有这个文件返回 null */
  pool(id: string): Pool | null {
    let p = this.pools.get(id)
    if (p !== undefined) return p
    const j = this.json.pool(id) as { elements: { element: Obj; weight: number }[]; fallback?: string } | undefined
    p = null
    if (j) {
      const list = j.elements.flatMap(({ element, weight }) => new Array<Element>(weight).fill(this.element(element)))
      p = { list, tall: Math.max(0, ...list.map((e) => e.template?.size[1] ?? 0)), fallback: full(j.fallback ?? EMPTY) }
    } else if (id === EMPTY) p = { list: [], tall: 0, fallback: EMPTY }
    this.pools.set(id, p)
    return p
  }

  /** 这一块的接口，打乱以后再按先后排 */
  private joints(t: Template, rot: Rot, r: FastLegacyRandom): Joint[] {
    return shuffle(t.jointsAt(rot), r).sort((a, b) => b.selection - a.selection)
  }

  /**
   * 从区块 (cx, cz) 开始拼。返回 null：没有第一块可放
   * @param ok 第一块的中心那里能不能放（看群系）；不行返回 false
   */
  lay(d: JigsawDef, cx: number, cz: number, r: FastLegacyRandom, ok: (x: number, y: number, z: number) => boolean, surface?: (x: number, z: number) => number): JigsawLayout | null | false {
    const y0 = height(d.start_height, this.minY, this.ground, r)
    return this.build(d, cx * 16, y0, cz * 16, r, ok, d.project_start_to_heightmap ? surface : undefined)
  }

  build(d: JigsawDef, x0: number, y0: number, z0: number, r: FastLegacyRandom, ok: (x: number, y: number, z: number) => boolean = () => true, surface?: (x: number, z: number) => number): JigsawLayout | null | false {
    const rot = r.nextInt(4) as Rot
    const start = this.pool(full(d.start_pool))
    if (!start?.list.length) return null
    const element = start.list[r.nextInt(start.list.length)]
    const t = element.template
    if (!t) return null
    // 指定了从哪个接口开始：让那个接口落在起点上
    let [dx, dy, dz] = [0, 0, 0]
    if (d.start_jigsaw_name) {
      const j = this.joints(t, rot, r).find((q) => q.name === full(d.start_jigsaw_name!))
      if (!j) return null
      ;[dx, dy, dz] = [j.x, j.y, j.z]
    }
    const at = t.box(x0 - dx, y0 - dy, z0 - dz, rot)
    const [mx, mz] = [Math.trunc((at.x0 + at.x1) / 2), Math.trunc((at.z0 + at.z1) / 2)]
    if (surface) {
      // 看地面有多高要把那个区块的地形算出来，很贵：先看看天上是不是合适的群系
      if (!ok(mx, this.minY + 200, mz)) return false
      y0 += surface(mx, mz)
    }
    // 第一块的地板比起点低 1 格（原版 groundLevelDelta）
    const fall = y0 - (surface ? 0 : dy) - (at.y0 + FLOOR)
    if (!ok(mx, y0, mz)) return false
    const first: JigsawPiece = { element, x: x0 - dx, y: at.y0 + fall, z: z0 - dz, rot, box: { ...at, y0: at.y0 + fall, y1: at.y1 + fall }, delta: FLOOR, junctions: [] }
    const pieces = [first]
    const whole = (): JigsawLayout => {
      const b = { ...first.box }
      for (const { box: q } of pieces) {
        b.x0 = Math.min(b.x0, q.x0)
        b.y0 = Math.min(b.y0, q.y0)
        b.z0 = Math.min(b.z0, q.z0)
        b.x1 = Math.max(b.x1, q.x1)
        b.y1 = Math.max(b.y1, q.y1)
        b.z1 = Math.max(b.z1, q.z1)
      }
      return { pieces, box: b }
    }
    if (d.size <= 0) return whole()
    const far = d.max_distance_from_center ?? 80
    const outside: Room = { outer: { x0: mx - far, y0: Math.max(y0 - far, this.minY), z0: mz - far, x1: mx + far, y1: Math.min(y0 + far, this.top - 1), z1: mz + far }, taken: [first.box] }
    const waiting = new Waiting<{ piece: JigsawPiece; room: Room; depth: number }>()
    this.connect(d, first, outside, 0, pieces, waiting, r, surface)
    for (let q = waiting.next(); q; q = waiting.next()) this.connect(d, q.piece, q.room, q.depth, pieces, waiting, r, surface)
    return whole()
  }

  /** 给一块的每个接口接上零件 */
  private connect(d: JigsawDef, p: JigsawPiece, room: Room, depth: number, pieces: JigsawPiece[], waiting: Waiting<{ piece: JigsawPiece; room: Room; depth: number }>, r: FastLegacyRandom, surface?: (x: number, z: number) => number): void {
    const inner: Room = { outer: p.box, taken: [] }
    for (const j of this.joints(p.element.template!, p.rot, r)) {
      const [sx, sy, sz] = STEP[j.front]
      // 对方的接口要落在这一格
      const [ax, ay, az] = [p.x + j.x + sx, p.y + j.y + sy, p.z + j.z + sz]
      const pool = this.pool(full(j.pool))
      if (!pool || (!pool.list.length && full(j.pool) !== EMPTY)) continue
      const spare = this.pool(pool.fallback)
      if (!spare || (!spare.list.length && pool.fallback !== EMPTY)) continue
      const within = ax >= p.box.x0 && ax <= p.box.x1 && ay >= p.box.y0 && ay <= p.box.y1 && az >= p.box.z0 && az <= p.box.z1
      const free = within ? inner : room
      const tries = [...(depth !== d.size ? shuffle(pool.list, r) : []), ...shuffle(spare.list, r)]
      // 接口那一列地面多高：用到了才问，只问一次
      let known: number | null = null
      const ground = () => (known ??= surface?.(p.x + j.x, p.z + j.z) ?? p.y + j.y)
      const got = this.tryAll(tries, d, p, j, ax, az, free, r, ground)
      if (!got) continue
      free.taken.push(got.box)
      pieces.push(got)
      if (depth + 1 <= d.size) waiting.add({ piece: got, room: free, depth: depth + 1 }, j.placement)
    }
  }

  /** 里面还要接的东西最高多高（原版 use_expansion_hack） */
  private stretch(t: Template, rot: Rot): number {
    const b = t.box(0, 0, 0, rot)
    if (b.y1 - b.y0 + 1 > 16) return 0
    let most = 0
    for (const q of t.jointsAt(rot)) {
      const [sx, sy, sz] = STEP[q.front]
      const [x, y, z] = [q.x + sx, q.y + sy, q.z + sz]
      if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1 || z < b.z0 || z > b.z1) continue
      const pool = this.pool(full(q.pool))
      most = Math.max(most, pool?.tall ?? 0, (pool && this.pool(pool.fallback)?.tall) ?? 0)
    }
    return most
  }

  private tryAll(tries: Element[], d: JigsawDef, p: JigsawPiece, j: Joint, ax: number, az: number, free: Room, r: FastLegacyRandom, ground: () => number): JigsawPiece | null {
    /** 接口比这块的底高多少 */
    const up = p.y + j.y - p.box.y0
    const from = p.element.rigid
    for (const element of tries) {
      const t = element.template
      if (!t) return null // 抽到空的：这个接口不接了
      for (const rot of shuffle([0, 1, 2, 3] as Rot[], r)) {
        const joints = this.joints(t, rot, r)
        const tall = d.use_expansion_hack ? this.stretch(t, rot) : 0
        for (const q of joints) {
          if (j.front !== OPPOSITE[q.front] || (!j.rollable && j.top !== q.top) || j.target !== q.name) continue
          // 两块都不贴地：对准接口；有一块贴地：接口那里的地面多高就放多高
          const rise = up - q.y + STEP[j.front][1]
          const y = from && element.rigid ? p.box.y0 + rise : ground() - q.y
          const [x, z] = [ax - q.x, az - q.z]
          const box = t.box(x, y, z, rot)
          if (tall > 0) box.y1 = Math.max(box.y1, box.y0 + Math.max(tall + 1, box.y1 - box.y0))
          if (!fits(free, box)) continue
          const delta = element.rigid ? p.delta - rise : FLOOR
          const mid = from ? p.box.y0 + up : element.rigid ? y + q.y : ground() + Math.trunc(rise / 2)
          p.junctions.push({ x: ax, y: mid - up + p.delta, z: az })
          return { element, x, y, z, rot, box, delta, junctions: [{ x: p.x + j.x, y: mid - q.y + delta, z: p.z + j.z }] }
        }
      }
    }
    return null
  }
}

/** 整个结构的参考点（原版 StructureStart.placeInChunk）：第一块的中心、最低处 */
export const originOf = (l: { pieces: { box: Box }[] }): { x: number; y: number; z: number } => {
  const b = l.pieces[0].box
  return { x: b.x0 + Math.trunc((b.x1 - b.x0 + 1) / 2), y: b.y0, z: b.z0 + Math.trunc((b.z1 - b.z0 + 1) / 2) }
}

/** feature：放一个地物（v40） */
export function placeJigsaw(p: JigsawPiece, level: StructureLevel, limit: Box, r: { nextLong(): bigint }, origin: { x: number; y: number; z: number }, notes: StructureNotes, feature?: (id: string, x: number, y: number, z: number) => void): void {
  if (p.element.feature) return feature?.(p.element.feature, p.x, p.y, p.z)
  placeTemplate(p.element.template!, p.x, p.y, p.z, p.rot, p.element.procs, level, limit, r, origin, notes, !p.element.rigid)
}
