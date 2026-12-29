import { BLOCK_OF, BlockType, NAME_BY_STATE, parseState, propOf, withState } from '../../blocks'
import { isStairs, stairsShape } from '../../placement'
import { turnDir, type Rot } from '../../turnState'
import type { FastLegacyRandom } from '../random/FastLegacyRandom'
import type { JigsawPiece } from './jigsaw'
import { around, inside, intersects, type Box, type StructureLevel, type StructureNotes } from './piece'
import { placeTemplate, spin, type Processor, type Template } from './template'

/**
 * 末地城怎么拼（v36，原版 EndCityPieces，1.21.4）。一共 20 种零件，每种是一个结构模板。
 *
 * 不用拼图方块：代码里直接写着“这块的哪里接哪一块”。四种拼法互相叫：
 *
 *   塔    一根细塔，2～4 层；某一层往四面伸桥，或者顶上接一座胖塔
 *   桥    1～5 段（平的、陡的、缓的），走到头接一栋房子；整座城只有一次机会接一艘船
 *   房子  一到三层，多半顶上再长一根塔
 *   胖塔  一到三段，每段往四面伸桥
 *
 * 一条枝先在自己的清单里拼完，和已经有的撞上了就整条不要（只允许碰到它从哪长出来的那一批），最多套 8 层。
 *
 * 和原版对过：tests/fixtures/city36.json 的 city。
 */

/** 拼的时候的一块 */
interface Part {
  t: Template
  x: number
  y: number
  z: number
  rot: Rot
  /** 空气也写进世界（把原来的墙挖穿）；false：模板里的空气不管 */
  carve: boolean
  box: Box
  /** 哪一批长出来的（原版拿 genDepth 记这个：随便抽的一个数） */
  batch: number
}

export interface CityPiece extends JigsawPiece {
  city: true
}
/** 四个角里最低的地面低于这么高就不造 */
export const END_CITY_KEEP = 60

const STRUCTURE_BLOCK = BLOCK_OF[parseState('minecraft:structure_block')!]
const CARVE: Processor[] = [(s) => (BLOCK_OF[s] === STRUCTURE_BLOCK ? -1 : s)]
const KEEP: Processor[] = [(s) => (BLOCK_OF[s] === STRUCTURE_BLOCK || s === BlockType.air ? -1 : s)]

/** 从一块的四面伸出去：桥头转多少、放在哪 */
type Door = readonly [Rot, readonly [number, number, number]]
const TOWER_DOORS: readonly Door[] = [[0, [1, -1, 0]], [1, [6, -1, 1]], [3, [0, -1, 5]], [2, [5, -1, 6]]]
const FAT_DOORS: readonly Door[] = [[0, [4, -1, 0]], [1, [12, -1, 4]], [3, [0, -1, 8]], [2, [8, -1, 12]]]
const MAX_DEPTH = 8

export const CITY_PARTS = (
  'base_floor base_roof bridge_end bridge_gentle_stairs bridge_piece bridge_steep_stairs fat_tower_base fat_tower_middle fat_tower_top second_floor_1 second_floor_2 ' +
  'second_roof ship third_floor_1 third_floor_2 third_roof tower_base tower_floor tower_piece tower_top'
).split(' ')

/** @param template 零件的名字（base_floor）→ 模板 */
export function layEndCity(template: (name: string) => Template, x: number, y: number, z: number, rot: Rot, r: FastLegacyRandom): { pieces: CityPiece[]; box: Box } {
  const out: Part[] = []
  let ship = false

  const at = (name: string, px: number, py: number, pz: number, pr: Rot, carve: boolean): Part => {
    const t = template(name)
    return { t, x: px, y: py, z: pz, rot: pr, carve, box: t.box(px, py, pz, pr), batch: 0 }
  }
  /** 接在 from 上：偏移写在 from 自己的坐标系里 */
  const join = (list: Part[], from: Part, name: string, [ox, oy, oz]: readonly [number, number, number], pr: Rot = from.rot, carve = true): Part => {
    const [dx, dz] = spin(ox, oz, from.rot)
    const p = at(name, from.x + dx, from.y + oy, from.z + dz, pr, carve)
    list.push(p)
    return p
  }
  type Grow = (depth: number, from: Part, list: Part[]) => boolean
  /** 长一条枝；撞上别的就整条不要 */
  const branch = (grow: Grow, depth: number, from: Part, into: Part[]): boolean => {
    if (depth > MAX_DEPTH) return false
    const own: Part[] = []
    if (!grow(depth, from, own)) return false
    const batch = r.nextInt()
    for (const p of own) {
      p.batch = batch
      const hit = into.find((q) => intersects(q.box, p.box))
      if (hit && hit.batch !== from.batch) return false
    }
    into.push(...own)
    return true
  }

  const house = (ox: number, oy: number, oz: number): Grow => (depth, from, list) => {
    let p = join(list, from, 'base_floor', [ox, oy, oz])
    const floors = r.nextInt(3)
    if (floors === 0) {
      join(list, p, 'base_roof', [-1, 4, -1])
      return true
    }
    p = join(list, p, 'second_floor_2', [-1, 0, -1], p.rot, false)
    if (floors === 1) p = join(list, p, 'second_roof', [-1, 8, -1], p.rot, false)
    else {
      p = join(list, p, 'third_floor_2', [-1, 4, -1], p.rot, false)
      p = join(list, p, 'third_roof', [-1, 8, -1])
    }
    branch(tower, depth + 1, p, list)
    return true
  }
  const doors = (list: readonly Door[], depth: number, from: Part, rot: Rot, into: Part[]) => {
    for (const [turn, offset] of list) if (r.nextBoolean()) branch(bridge, depth + 1, join(into, from, 'bridge_end', offset, ((rot + turn) % 4) as Rot), into)
  }
  const tower: Grow = (depth, from, list) => {
    const rot = from.rot
    let p = join(list, from, 'tower_base', [3 + r.nextInt(2), -3, 3 + r.nextInt(2)])
    p = join(list, p, 'tower_piece', [0, 7, 0])
    let open = r.nextInt(3) === 0 ? p : null
    const floors = 1 + r.nextInt(3)
    for (let i = 0; i < floors; i++) {
      p = join(list, p, 'tower_piece', [0, 4, 0])
      if (i < floors - 1 && r.nextBoolean()) open = p
    }
    if (open) doors(TOWER_DOORS, depth, open, rot, list)
    else if (depth !== 7) return branch(fat, depth + 1, p, list)
    join(list, p, 'tower_top', [-1, 4, -1])
    return true
  }
  const bridge: Grow = (depth, from, list) => {
    const rot = from.rot
    const n = r.nextInt(4) + 1
    let p = join(list, from, 'bridge_piece', [0, 0, -4])
    p.batch = -1
    let up = 0
    for (let i = 0; i < n; i++) {
      if (r.nextBoolean()) {
        p = join(list, p, 'bridge_piece', [0, up, -4])
        up = 0
        continue
      }
      p = r.nextBoolean() ? join(list, p, 'bridge_steep_stairs', [0, up, -4]) : join(list, p, 'bridge_gentle_stairs', [0, up, -8])
      up = 4
    }
    if (!ship && r.nextInt(10 - depth) === 0) {
      const dx = -8 + r.nextInt(8)
      join(list, p, 'ship', [dx, up, -70 + r.nextInt(10)])
      ship = true
    } else if (!branch(house(-3, up + 1, -11), depth + 1, p, list)) return false
    p = join(list, p, 'bridge_end', [4, up, 0], ((rot + 2) % 4) as Rot)
    p.batch = -1
    return true
  }
  const fat: Grow = (depth, from, list) => {
    const rot = from.rot
    let p = join(list, from, 'fat_tower_base', [-3, 4, -3])
    p = join(list, p, 'fat_tower_middle', [0, 4, 0])
    for (let i = 0; i < 2 && r.nextInt(3) !== 0; i++) {
      p = join(list, p, 'fat_tower_middle', [0, 8, 0])
      doors(FAT_DOORS, depth, p, rot, list)
    }
    join(list, p, 'fat_tower_top', [-2, 8, -2])
    return true
  }

  const first = at('base_floor', x, y, z, rot, true)
  out.push(first)
  let p = join(out, first, 'second_floor_1', [-1, 0, -1], rot, false)
  p = join(out, p, 'third_floor_1', [-1, 4, -1], rot, false)
  p = join(out, p, 'third_roof', [-1, 8, -1])
  branch(tower, 1, p, out)

  const pieces = out.map((q): CityPiece => ({ city: true, element: { template: q.t, procs: q.carve ? CARVE : KEEP, rigid: true }, x: q.x, y: q.y, z: q.z, rot: q.rot, box: q.box, delta: 1, junctions: [] }))
  return { pieces, box: around(pieces.map((q) => q.box)) }
}

const LOOT = 'minecraft:chests/end_city_treasure'

/**
 * 两块叠在一起的地方，后放的盖掉了前面的一格楼梯，旁边那格就不该再拐弯了（原版 StructureTemplate.updateShapeAtEdge）。
 * 紧贴区块边的不动：隔壁区块还不知道，模板里写的几乎都是对的
 */
function bendStairs(b: Box, level: StructureLevel, limit: Box): void {
  for (let y = Math.max(b.y0, limit.y0); y <= Math.min(b.y1, limit.y1); y++)
    for (let z = Math.max(b.z0 - 1, limit.z0 + 1); z <= Math.min(b.z1 + 1, limit.z1 - 1); z++)
      for (let x = Math.max(b.x0 - 1, limit.x0 + 1); x <= Math.min(b.x1 + 1, limit.x1 - 1); x++) {
        const s = level.get(x, y, z)
        if (!isStairs(s)) continue
        const shape = stairsShape(level, x, y, z, s)
        if (shape !== propOf(s, 'shape')) level.set(x, y, z, withState(s, { shape }))
      }
}

/**
 * 放一块。模板里有些格子不是方块，是标记（数据模式的结构方块）：
 *   Chest   下面那个箱子里装宝藏     Sentry  这里站一只潜影贝     Elytra  这里挂一个展示框，里面是鞘翅
 */
export function placeCity(p: CityPiece, level: StructureLevel, limit: Box, r: { nextLong(): bigint }, origin: { x: number; y: number; z: number }, notes: StructureNotes): void {
  const t = p.element.template!
  placeTemplate(t, p.x, p.y, p.z, p.rot, p.element.procs, level, limit, r, origin, notes)
  bendStairs(p.box, level, limit)
  for (const m of t.special) {
    if (BLOCK_OF[m.state] !== STRUCTURE_BLOCK || String(m.nbt.mode).toLowerCase() !== 'data') continue
    const [dx, dz] = spin(m.x, m.z, p.rot)
    const [x, y, z] = [p.x + dx, p.y + m.y, p.z + dz]
    const what = String(m.nbt.metadata)
    if (what.startsWith('Chest')) {
      if (inside(limit, x, y - 1, z) && /chest$/.test(NAME_BY_STATE[level.get(x, y - 1, z)])) notes.chest(x, y - 1, z, LOOT, r.nextLong())
      continue
    }
    if (!inside(limit, x, y, z)) continue
    if (what.startsWith('Sentry')) notes.mob({ type: 'minecraft:shulker', x: x + 0.5, y, z: z + 0.5, yaw: 0, nbt: {} })
    else if (what.startsWith('Elytra')) notes.mob({ type: 'minecraft:item_frame', x, y, z, yaw: 0, nbt: { facing: turnDir('south', p.rot), item: 'minecraft:elytra' } })
  }
}
