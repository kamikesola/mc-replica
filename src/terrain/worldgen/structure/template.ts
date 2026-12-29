import { blockEntityFromNbt } from '../../blockEntities'
import { BLOCK_OF, FluidKind, FLUIDS, NAME_BY_STATE, parseState, propOf, withState } from '../../blocks'
import { turnDir, turned, type Rot } from '../../turnState'
import type { NbtCompound } from '../../../save/nbt'
import { inTag } from '../feature/tags'
import { getSeed } from '../math/Mth'
import { FastLegacyRandom } from '../random/FastLegacyRandom'
import { inside, type Box, type StructureLevel, type StructureNotes } from './piece'
import { packDrawn, type DrawnTemplate, type NbtLike, type PackedTemplate } from './templateFile'

/**
 * 结构模板：一小块存好的方块（v32，原版 StructureTemplate，1.21.4）。
 *
 * 放的时候：转个方向 → 每一格过一遍“处理器”（让三成砖裂开、金块换成砖……）→ 写进世界。
 * 处理器的随机数只看这一格在哪，所以一块零件横跨几个区块，各放各的也对得上。
 *
 * 和原版对过（tests/fixtures/bastion32.json）。
 */

const AIR = parseState('minecraft:air')!
const JIGSAW = parseState('minecraft:jigsaw')!
const f32 = Math.fround

/** 拼图方块：零件的接口 */
export interface Joint {
  x: number
  y: number
  z: number
  /** 朝外的那面、上面朝哪 */
  front: string
  top: string
  /** 对方不管怎么转都行（只有朝上、朝下的接口有区别） */
  rollable: boolean
  name: string
  target: string
  pool: string
  /** 先接谁（大的先）、先从哪个接口接 */
  placement: number
  selection: number
}

export interface TemplateMob {
  x: number
  y: number
  z: number
  at: [number, number, number]
  id: string
  nbt: NbtLike
}

export class Template {
  readonly size: [number, number, number]
  /** 普通的格子：x, y, z, 状态，四个一组 */
  readonly cells: Int32Array
  /** 有额外数据的格子，按 y、x、z 排（原版的顺序；箱子的种子按这个顺序抽） */
  readonly special: { x: number; y: number; z: number; state: number; nbt: NbtLike }[] = []
  readonly joints: Joint[] = []
  readonly mobs: TemplateMob[]

  constructor(json: unknown, readonly id: string) {
    const t: PackedTemplate = Array.isArray((json as DrawnTemplate).layers) ? packDrawn(json as DrawnTemplate, id) : (json as PackedTemplate)
    this.size = t.size
    const [w, , d] = t.size
    const palette = t.palette.map((p) => {
      const props = Object.entries(p.Properties ?? {})
      const s = parseState(props.length ? `${p.Name}[${props.map(([k, v]) => `${k}=${v}`).join()}]` : p.Name)
      if (s === undefined) console.warn(`结构模板 ${id}：不认识 ${p.Name}，空着`)
      return s ?? -1
    })
    const nbt = new Map<number, NbtLike>((t.nbt ?? []).map(([x, y, z, n]) => [(y * d + z) * w + x, n]))
    const cells: number[] = []
    const add = (i: number, k: number) => {
      const s = k < 0 ? -1 : palette[k]
      if (s < 0 || NAME_BY_STATE[s] === 'minecraft:structure_void') return
      const [x, y, z] = [i % w, Math.floor(i / (w * d)), Math.floor(i / w) % d]
      const n = nbt.get(i)
      if (n) this.special.push({ x, y, z, state: s, nbt: n })
      else if (NAME_BY_STATE[s] !== 'minecraft:structure_block') cells.push(x, y, z, s)
    }
    if (t.runs) for (let j = 0, i = 0; j < t.runs.length; j += 2) for (let n = 0; n < t.runs[j + 1]; n++) add(i++, t.runs[j])
    else for (const [x, y, z, k] of t.blocks ?? []) add((y * d + z) * w + x, k)
    this.cells = Int32Array.from(cells)
    this.special.sort((a, b) => a.y - b.y || a.x - b.x || a.z - b.z)
    for (const c of this.special)
      if (BLOCK_OF[c.state] === BLOCK_OF[JIGSAW]) {
        const [front, top] = String(propOf(c.state, 'orientation')).split('_')
        const flat = front !== 'up' && front !== 'down'
        this.joints.push({
          x: c.x, y: c.y, z: c.z, front, top,
          rollable: c.nbt.joint === undefined ? !flat : c.nbt.joint === 'rollable',
          name: String(c.nbt.name), target: String(c.nbt.target), pool: String(c.nbt.pool),
          placement: Number(c.nbt.placement_priority ?? 0), selection: Number(c.nbt.selection_priority ?? 0)
        })
      }
    this.mobs = (t.entities ?? []).map((e) => ({ x: e.pos[0], y: e.pos[1], z: e.pos[2], at: e.blockPos, id: String(e.nbt.id), nbt: e.nbt }))
  }

  /** 原点放在 (x, y, z)、转 r 以后占的地方 */
  box(x: number, y: number, z: number, r: Rot): Box {
    const [ax, az] = spin(this.size[0] - 1, this.size[2] - 1, r)
    return { x0: x + Math.min(0, ax), y0: y, z0: z + Math.min(0, az), x1: x + Math.max(0, ax), y1: y + this.size[1] - 1, z1: z + Math.max(0, az) }
  }
  /** 转好的接口（坐标是相对原点的） */
  jointsAt(r: Rot): Joint[] {
    return this.joints.map((j) => {
      const [x, z] = spin(j.x, j.z, r)
      return { ...j, x, z, front: turnDir(j.front, r), top: turnDir(j.top, r) }
    })
  }
}

/** 绕原点顺时针转 r 个 90° */
export const spin = (x: number, z: number, r: Rot): [number, number] => (r === 0 ? [x, z] : r === 1 ? [-z, x] : r === 2 ? [-x, -z] : [z, -x])

// ---------------------------------------------------------------- 处理器

interface Cell {
  /** 世界里的位置 */
  x: number
  y: number
  z: number
  /** 模板里的位置 */
  local: { x: number; y: number; z: number }
  level: StructureLevel
  /** 模板里原来写的（没过处理器的） */
  first: number
  /** 整个结构的“参考点”：第一块的中心、最低处 */
  origin: { x: number; y: number; z: number }
}
/** 返回换成什么；−1：这一格不放 */
export type Processor = (state: number, c: Cell) => number

type Obj = Record<string, unknown>
const short = (s: unknown) => String(s).replace('minecraft:', '')
const stateOfJson = (o: unknown): number => {
  const p = o as { Name: string; Properties?: Record<string, string> }
  const s = parseState(`${p.Name}${p.Properties ? `[${Object.entries(p.Properties).map(([k, v]) => `${k}=${v}`).join()}]` : ''}`)
  if (s === undefined) throw new Error(`处理器：不认识方块 ${p.Name}`)
  return s
}
const blockId = (id: unknown): number => {
  const s = parseState(String(id))
  if (s === undefined) throw new Error(`处理器：不认识方块 ${String(id)}`)
  return BLOCK_OF[s]
}

/** 看方块的条件（原版 RuleTest） */
function ruleTest(p: Obj): (s: number, r: () => FastLegacyRandom) => boolean {
  switch (short(p.predicate_type)) {
    case 'always_true':
      return () => true
    case 'block_match': {
      const b = blockId(p.block)
      return (s) => BLOCK_OF[s] === b
    }
    case 'blockstate_match': {
      const want = stateOfJson(p.block_state)
      return (s) => s === want
    }
    case 'tag_match':
      return (s) => inTag(NAME_BY_STATE[s], String(p.tag))
    case 'random_block_match': {
      const b = blockId(p.block)
      const k = f32(Number(p.probability))
      return (s, r) => BLOCK_OF[s] === b && r().nextFloat() < k
    }
    case 'random_blockstate_match': {
      const want = stateOfJson(p.block_state)
      const k = f32(Number(p.probability))
      return (s, r) => s === want && r().nextFloat() < k
    }
  }
  throw new Error(`处理器：不认识条件 ${String(p.predicate_type)}`)
}
/** 看位置的条件（原版 PosRuleTest）：离参考点越远，机会从 min_chance 变到 max_chance */
function posTest(p: Obj | undefined): (c: Cell, r: () => FastLegacyRandom) => boolean {
  const type = p ? short(p.predicate_type) : 'always_true'
  if (type === 'always_true') return () => true
  const [a, b, near, far] = [p!.min_chance, p!.max_chance, p!.min_dist, p!.max_dist].map((v) => f32(Number(v ?? 0)))
  const axis = String(p!.axis ?? 'y')
  const dist =
    type === 'linear_pos'
      ? (c: Cell) => Math.abs(c.x - c.origin.x) + Math.abs(c.y - c.origin.y) + Math.abs(c.z - c.origin.z)
      : type === 'axis_aligned_linear_pos'
        ? (c: Cell) => Math.abs(axis === 'x' ? c.x - c.origin.x : axis === 'z' ? c.z - c.origin.z : c.y - c.origin.y)
        : null
  if (!dist) throw new Error(`处理器：不认识位置条件 ${type}`)
  return (c, r) => {
    const t = f32(f32(dist(c) - near) / f32(far - near))
    const k = t < 0 ? a : t > 1 ? b : f32(a + f32(t * f32(b - a)))
    return r().nextFloat() <= k
  }
}

/** 处理器列表（worldgen/processor_list，或者直接写在零件上） */
export function processors(json: unknown, where: string): Processor[] {
  const list = ((json as Obj)?.processors ?? json ?? []) as Obj[]
  return list.flatMap((p): Processor[] => {
    const type = short(p.processor_type)
    switch (type) {
      case 'rule': {
        const rules = (p.rules as Obj[]).map((u) => ({ input: ruleTest(u.input_predicate as Obj), there: ruleTest(u.location_predicate as Obj), pos: posTest(u.position_predicate as Obj | undefined), out: stateOfJson(u.output_state) }))
        return [
          (s, c) => {
            // 这一格自己的随机数，几条规则接着用；用得到才造（大多数格子一条都对不上）
            let own: FastLegacyRandom | null = null
            const r = () => (own ??= new FastLegacyRandom(getSeed(c.x, c.y, c.z)))
            for (const u of rules) if (u.input(s, r) && u.there(c.level.get(c.x, c.y, c.z), r) && u.pos(c, r)) return u.out
            return s
          }
        ]
      }
      case 'block_ignore': {
        const skip = new Set((p.blocks as { Name: string }[]).map((b) => blockId(b.Name)))
        return [(s) => (skip.has(BLOCK_OF[s]) ? -1 : s)]
      }
      case 'block_rot': {
        const keep = f32(Number(p.integrity))
        const rots = p.rottable_blocks === undefined ? null : String(p.rottable_blocks)
        // 原版看的是模板里原来的方块，不是前面几个处理器换过的
        return [(s, c) => ((rots && !inTag(NAME_BY_STATE[c.first], rots)) || new FastLegacyRandom(getSeed(c.x, c.y, c.z)).nextFloat() <= keep ? s : -1)]
      }
      case 'protected_blocks':
        return [(s, c) => (inTag(NAME_BY_STATE[c.level.get(c.x, c.y, c.z)], String(p.value)) ? -1 : s)]
      case 'nop':
        return []
    }
    console.warn(`${where}：还不会处理器 ${type}，跳过`)
    return []
  })
}

// ---------------------------------------------------------------- 放

/** 原版看水的顺序：上、北、东、南、西 */
const AROUND = [[0, 1, 0], [0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]] as const
/** 能含水、现在没含 */
const wetness = new Map<number, boolean>()
const dryable = (s: number): boolean => {
  let v = wetness.get(s)
  if (v === undefined) wetness.set(s, (v = propOf(s, 'waterlogged') === 'false'))
  return v
}

/** 有格子的容器：不管有没有战利品表，都要抽一个种子（原版 RandomizableContainer） */
const CONTAINER = /^minecraft:(chest|trapped_chest|barrel|\w*shulker_box|dispenser|dropper|hopper|crafter|decorated_pot)$/

/**
 * 把模板放进世界，只放落在 limit 里的（原版 StructureTemplate.placeInWorld）
 * @param r 区块的随机数：箱子的战利品种子从这里抽
 * @param drape 沿着地面铺（v40，原版 GravityProcessor）：每一列落到那里的地面上
 */
export function placeTemplate(
  t: Template, x: number, y: number, z: number, rot: Rot, procs: readonly Processor[],
  level: StructureLevel, limit: Box, r: { nextLong(): bigint }, origin: { x: number; y: number; z: number }, notes: StructureNotes, drape = false
): void {
  const map = turned(rot)
  // 转 90° 的倍数：世界坐标 = 原点 + 系数 × 模板坐标
  const [xx, zx] = spin(1, 0, rot)
  const [xz, zz] = spin(0, 1, rot)
  const local = { x: 0, y: 0, z: 0 }
  const flooded = new Set<string>()
  const dry: [number, number, number][] = []
  const key = (a: number, b: number, d: number) => `${a},${b},${d}`
  const c: Cell = { x: 0, y: 0, z: 0, local, level, first: 0, origin }
  const put = (lx: number, ly: number, lz: number, first: number, was = first): boolean => {
    c.x = x + xx * lx + xz * lz
    c.y = y + ly
    c.z = z + zx * lx + zz * lz
    if (!inside(limit, c.x, drape ? limit.y0 : c.y, c.z)) return false
    local.x = lx
    local.y = ly
    local.z = lz
    c.first = was
    let s = first
    for (let i = 0; i < procs.length && s >= 0; i++) s = procs[i](s, c)
    if (s < 0) return false
    if (drape) {
      // 处理器看的还是落下去以前的位置
      c.y = level.ground!(c.x, c.z) - 1 + ly
      if (!inside(limit, c.x, c.y, c.z)) return false
    }
    if (map) s = map[s]
    // 原来是水源的格子，能含水的方块含上水；别的记下来，等会儿看旁边有没有水
    if (FLUIDS[s].source) flooded.add(key(c.x, c.y, c.z))
    else if (dryable(s)) {
      const there = FLUIDS[level.get(c.x, c.y, c.z)]
      if (!there.source) dry.push([c.x, c.y, c.z])
      else if (there.kind === FluidKind.water) s = withState(s, { waterlogged: true })
    }
    level.set(c.x, c.y, c.z, s)
    return true
  }
  const cells = t.cells
  for (let i = 0; i < cells.length; i += 4) put(cells[i], cells[i + 1], cells[i + 2], cells[i + 3])
  for (const q of t.special) {
    if (BLOCK_OF[q.state] === BLOCK_OF[JIGSAW]) {
      // 接口放下去变成别的
      const f = parseState(String(q.nbt.final_state ?? 'minecraft:air')) ?? AIR
      if (NAME_BY_STATE[f] !== 'minecraft:structure_void') put(q.x, q.y, q.z, f, q.state)
      continue
    }
    if (!put(q.x, q.y, q.z, q.state)) continue
    const name = NAME_BY_STATE[level.get(c.x, c.y, c.z)]
    const seed = CONTAINER.test(name) ? r.nextLong() : 0n
    if (name !== NAME_BY_STATE[q.state]) continue // 被处理器换掉了
    const be = blockEntityFromNbt({ ...q.nbt, id: q.nbt.id ?? name, x: c.x, y: c.y, z: c.z, LootTableSeed: seed } as unknown as NbtCompound)
    if (be) notes.block(c.x, c.y, c.z, be[3])
  }
  // 上面和四周有水源（不是这块自己带的），能含水的跟着含上，一格传一格
  for (let more = true, left = dry; more && left.length; ) {
    more = false
    const next: typeof dry = []
    for (const [px, py, pz] of left) {
      const n = AROUND.find(([ax, ay, az]) => FLUIDS[level.get(px + ax, py + ay, pz + az)].source && !flooded.has(key(px + ax, py + ay, pz + az)))
      if (!n) {
        next.push([px, py, pz])
        continue
      }
      more = true
      const s = level.get(px, py, pz)
      if (FLUIDS[level.get(px + n[0], py + n[1], pz + n[2])].kind === FluidKind.water && dryable(s)) level.set(px, py, pz, withState(s, { waterlogged: true }))
    }
    left = next
  }
  for (const m of t.mobs) {
    const [ax, az] = spin(m.at[0], m.at[2], rot)
    if (!inside(limit, x + ax, y + m.at[1], z + az)) continue
    // 位置是格子里的小数，转的时候绕格子的角
    const [mx, mz] = rot === 0 ? [m.x, m.z] : rot === 1 ? [1 - m.z, m.x] : rot === 2 ? [1 - m.x, 1 - m.z] : [m.z, 1 - m.x]
    const yaw = Number((m.nbt.Rotation as number[] | undefined)?.[0] ?? 0)
    notes.mob({ type: m.id, x: x + mx, y: y + m.y, z: z + mz, yaw: (((yaw + 180) % 360) + 360) % 360 - 180 + rot * 90, nbt: m.nbt })
  }
}
