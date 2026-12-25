import { BLOCK_BY_NAME, BLOCK_OF, NAME_BY_STATE, parseState, propOf, withState } from '../../blocks'
import { LIGHT_BLOCK } from '../../light/LightEngine'
import { turned } from '../../turnState'
import { reorientChest } from '../feature/terrain'
import { FACINGS, inside, intersects, orientBox, Pen, around, type Box, type Facing, type StructureLevel, type StructureNotes } from './piece'

/**
 * 要塞（stronghold，v34，原版 StrongholdPieces，1.21.4）：埋在主世界地下的石砖迷宫，里面有一间末地传送门房。
 *
 * 和下界要塞一样，一块接一块地拼。从一段旋转楼梯开始，下面一定是个五岔路口，然后每个出口按权重抽一种：
 *
 *   走廊  直走廊、左转、右转、楼梯、旋转楼梯、放箱子的走廊、放不下时的一小截
 *   房间  牢房、路口房间（柱子 / 喷泉 / 储藏室）、五岔路口、图书馆（两层或一层）、传送门房
 *
 * 传送门房只有一间，第 6 块以后才会出现。拼完没有，就换一个种子（加 1）从头再拼，直到有。
 * 抽的顺序、每一格取几次随机数都和原版一样（tests/fixtures/end34.json 的 layout、blocks）。
 */

export type StrongholdKind = 'straight' | 'prison' | 'left' | 'right' | 'room' | 'stairs' | 'spiral' | 'five' | 'chest' | 'library' | 'portal' | 'filler' | 'start'
type Door = 'opening' | 'wood' | 'grates' | 'iron'

export interface StrongholdPiece {
  kind: StrongholdKind
  box: Box
  facing: Facing
  /** 离起点第几块 */
  depth: number
  door: Door
  /** 直走廊：左右有没有口子；五岔路口：左低、左高、右低、右高 */
  open?: boolean[]
  /** 路口房间：0 柱子、1 喷泉、2 储藏室、3 和 4 空的 */
  type?: number
  /** 一小截走廊有几格长 */
  steps?: number
  /** 图书馆有两层 */
  tall?: boolean
}

export interface Stronghold {
  pieces: StrongholdPiece[]
  box: Box
}

interface Random {
  nextInt(n?: number): number
  nextLong(): bigint
  nextBoolean(): boolean
  nextFloat(): number
}

// ---------------------------------------------------------------- 怎么拼

/** 往左下后挪多少、多大（原版各个 createPiece 里的 orientBox） */
const SIZE: Partial<Record<StrongholdKind, [number, number, number, number, number, number]>> = {
  straight: [-1, -1, 0, 5, 5, 7],
  prison: [-1, -1, 0, 9, 5, 11],
  left: [-1, -1, 0, 5, 5, 5],
  right: [-1, -1, 0, 5, 5, 5],
  room: [-4, -1, 0, 11, 7, 11],
  stairs: [-1, -7, 0, 5, 11, 8],
  spiral: [-1, -7, 0, 5, 11, 5],
  five: [-4, -3, 0, 10, 9, 11],
  chest: [-1, -1, 0, 5, 5, 7],
  library: [-4, -1, 0, 14, 11, 15],
  portal: [-4, -1, 0, 11, 8, 16]
}
const LOW_LIBRARY = [-4, -1, 0, 14, 6, 15] as const

/** 种类、权重、最多几个（0 不限）、第几块以后才有 */
const WEIGHTS: readonly (readonly [StrongholdKind, number, number, number])[] = [
  ['straight', 40, 0, 0],
  ['prison', 5, 5, 0],
  ['left', 20, 0, 0],
  ['right', 20, 0, 0],
  ['room', 10, 6, 0],
  ['stairs', 5, 5, 0],
  ['spiral', 5, 5, 0],
  ['five', 5, 4, 0],
  ['chest', 5, 4, 0],
  ['library', 10, 2, 5],
  ['portal', 20, 1, 6]
]

const DOORS: Door[] = ['opening', 'opening', 'wood', 'grates', 'iron']
/** 最深几块、离起点最远多少格 */
const DEEP = 50
const REACH = 112

/**
 * 拼一座。seeded(i)：第 i 次试用的随机数（原版：世界种子 + i 重新设一次大型地物种子）
 * @param x 起点的角（原版：区块里的 2, 2）
 */
export function layStronghold(seeded: (attempt: number) => Random, x: number, z: number, seaLevel: number, minY: number): Stronghold {
  for (let attempt = 0; ; attempt++) {
    const r = seeded(attempt)
    const pieces = lay(r, x, z)
    if (!pieces) continue
    // 整座挪到海平面以下（原版 moveBelowSeaLevel，最后一个参数 10）
    const box = around(pieces.map((p) => p.box))
    const lowest = seaLevel - 10
    let top = box.y1 - box.y0 + 1 + minY + 1
    if (top < lowest) top += r.nextInt(lowest - top)
    const dy = top - box.y1
    for (const b of [box, ...pieces.map((p) => p.box)]) {
      b.y0 += dy
      b.y1 += dy
    }
    return { pieces, box }
  }
}

function lay(r: Random, x: number, z: number): StrongholdPiece[] | null {
  const left = WEIGHTS.map(([kind, weight, max, from]) => ({ kind, weight, max, from, count: 0 }))
  let last: (typeof left)[number] | null = null
  let imposed: StrongholdKind | null = null
  const first: StrongholdPiece = { kind: 'start', box: { x0: x, y0: 64, z0: z, x1: x + 4, y1: 74, z1: z + 4 }, facing: FACINGS[r.nextInt(4)], depth: 0, door: 'opening' }
  const pieces = [first]
  const waiting: StrongholdPiece[] = []
  const hit = (b: Box) => pieces.find((p) => intersects(p.box, b))
  const room = (b: Box) => b.y0 > 10 && !hit(b)

  /** 造一块；放不下返回 null */
  const make = (kind: StrongholdKind, px: number, py: number, pz: number, f: Facing, depth: number): StrongholdPiece | null => {
    let box = orientBox(px, py, pz, ...SIZE[kind]!, f)
    if (!room(box)) {
      if (kind !== 'library') return null
      box = orientBox(px, py, pz, ...LOW_LIBRARY, f)
      if (!room(box)) return null
    }
    const p: StrongholdPiece = { kind, box, facing: f, depth, door: 'opening' }
    if (kind !== 'portal') p.door = DOORS[r.nextInt(5)]
    if (kind === 'straight') p.open = [r.nextInt(2) === 0, r.nextInt(2) === 0]
    else if (kind === 'five') p.open = [r.nextBoolean(), r.nextBoolean(), r.nextBoolean(), r.nextInt(3) > 0]
    else if (kind === 'room') p.type = r.nextInt(5)
    else if (kind === 'library') p.tall = box.y1 - box.y0 + 1 > 6
    return p
  }

  /** 抽一种接上去；都放不下就接一小截 */
  const pick = (px: number, py: number, pz: number, f: Facing, depth: number): StrongholdPiece | null => {
    if (!left.some((w) => w.max > 0 && w.count < w.max)) return null
    const total = left.reduce((s, w) => s + w.weight, 0)
    if (imposed) {
      const p = make(imposed, px, py, pz, f, depth)
      imposed = null
      if (p) return p
    }
    for (let k = 0; k < 5; k++) {
      let n = r.nextInt(total)
      for (const w of left) {
        n -= w.weight
        if (n >= 0) continue
        if ((w.max && w.count >= w.max) || depth < w.from || w === last) break
        const p = make(w.kind, px, py, pz, f, depth)
        if (!p) continue
        w.count++
        last = w
        if (w.max && w.count >= w.max) left.splice(left.indexOf(w), 1)
        return p
      }
    }
    const b = fillerBox(px, py, pz, f, hit)
    return b && b.y0 > 1 ? { kind: 'filler', box: b, facing: f, depth, door: 'opening', steps: f === 'north' || f === 'south' ? b.z1 - b.z0 + 1 : b.x1 - b.x0 + 1 } : null
  }

  const add = (px: number, py: number, pz: number, f: Facing, depth: number): void => {
    if (depth > DEEP || Math.abs(px - first.box.x0) > REACH || Math.abs(pz - first.box.z0) > REACH) return
    const p = pick(px, py, pz, f, depth + 1)
    if (!p) return
    pieces.push(p)
    waiting.push(p)
  }
  const ahead = (p: StrongholdPiece, a: number, y: number) => {
    const b = p.box
    if (p.facing === 'north') add(b.x0 + a, b.y0 + y, b.z0 - 1, p.facing, p.depth)
    else if (p.facing === 'south') add(b.x0 + a, b.y0 + y, b.z1 + 1, p.facing, p.depth)
    else if (p.facing === 'west') add(b.x0 - 1, b.y0 + y, b.z0 + a, p.facing, p.depth)
    else add(b.x1 + 1, b.y0 + y, b.z0 + a, p.facing, p.depth)
  }
  // “左”“右”：南北走向的是西、东，东西走向的是北、南
  const toLeft = (p: StrongholdPiece, y: number, a: number) => {
    const b = p.box
    if (p.facing === 'north' || p.facing === 'south') add(b.x0 - 1, b.y0 + y, b.z0 + a, 'west', p.depth)
    else add(b.x0 + a, b.y0 + y, b.z0 - 1, 'north', p.depth)
  }
  const toRight = (p: StrongholdPiece, y: number, a: number) => {
    const b = p.box
    if (p.facing === 'north' || p.facing === 'south') add(b.x1 + 1, b.y0 + y, b.z0 + a, 'east', p.depth)
    else add(b.x0 + a, b.y0 + y, b.z1 + 1, 'south', p.depth)
  }
  const grow = (p: StrongholdPiece): void => {
    switch (p.kind) {
      case 'start':
        imposed = 'five'
        return ahead(p, 1, 1)
      case 'spiral':
      case 'stairs':
      case 'prison':
      case 'chest':
        return ahead(p, 1, 1)
      case 'straight':
        ahead(p, 1, 1)
        if (p.open![0]) toLeft(p, 1, 2)
        if (p.open![1]) toRight(p, 1, 2)
        return
      case 'left':
        return p.facing === 'north' || p.facing === 'east' ? toLeft(p, 1, 1) : toRight(p, 1, 1)
      case 'right':
        return p.facing === 'north' || p.facing === 'east' ? toRight(p, 1, 1) : toLeft(p, 1, 1)
      case 'room':
        ahead(p, 4, 1)
        toLeft(p, 1, 4)
        toRight(p, 1, 4)
        return
      case 'five': {
        const [low, high] = p.facing === 'west' || p.facing === 'north' ? [5, 3] : [3, 5]
        ahead(p, 5, 1)
        if (p.open![0]) toLeft(p, low, 1)
        if (p.open![1]) toLeft(p, high, 7)
        if (p.open![2]) toRight(p, low, 1)
        if (p.open![3]) toRight(p, high, 7)
      }
    }
  }
  grow(first)
  while (waiting.length) grow(waiting.splice(r.nextInt(waiting.length), 1)[0])
  return pieces.some((p) => p.kind === 'portal') ? pieces : null
}

/** 一小截走廊：前面撞上了一样高的东西，就刚好接到它跟前（原版 FillerCorridor.findPieceBox） */
function fillerBox(x: number, y: number, z: number, f: Facing, hit: (b: Box) => { box: Box } | undefined): Box | null {
  const box = orientBox(x, y, z, -1, -1, 0, 5, 5, 4, f)
  const other = hit(box)
  if (!other || other.box.y0 !== box.y0) return null
  for (let n = 2; n >= 1; n--) if (!intersects(other.box, orientBox(x, y, z, -1, -1, 0, 5, 5, n, f))) return orientBox(x, y, z, -1, -1, 0, 5, 5, n + 1, f)
  return null
}

// ---------------------------------------------------------------- 每一块长什么样

const st = (s: string): number => {
  const v = parseState(`minecraft:${s}`)
  if (v === undefined) throw new Error(`没有这个方块：${s}`)
  return v
}
const AIR = st('air')
const BRICKS = st('stone_bricks')
const SLAB = st('smooth_stone_slab')
const PLANKS = st('oak_planks')
const SHELF = st('bookshelf')
const BARS = (sides: string) => st(`iron_bars[${[...sides].map((s) => `${{ n: 'north', s: 'south', w: 'west', e: 'east' }[s]}=true`).join()}]`)
const RAIL = (sides: string) => st(`oak_fence[${[...sides].map((s) => `${{ n: 'north', s: 'south', w: 'west', e: 'east' }[s]}=true`).join()}]`)
const TORCH = (facing: string) => st(`wall_torch[facing=${facing}]`)
const PORTAL = st('end_portal')
const CHESTS: Record<string, number> = Object.fromEntries(FACINGS.map((f) => [f, st(`chest[facing=${f}]`)]))

/** 朝向的规矩（原版 StructurePiece.setOrientation）：朝南、朝西的先照镜子，朝东、朝西的再转 90° */
const oriented = new Map<string, number>()
function orient(state: number, f: Facing): number {
  if (f === 'north') return state
  const k = `${state}${f}`
  let out = oriented.get(k)
  if (out !== undefined) return out
  out = state
  if (f !== 'east') {
    const swap = (v: unknown) => (v === 'north' ? 'south' : v === 'south' ? 'north' : v)
    const facing = propOf(state, 'facing')
    if (facing !== undefined) out = withState(out, { facing: String(swap(facing)) })
    // 照了镜子，门轴就换一边
    const hinge = propOf(state, 'hinge')
    if (hinge !== undefined) out = withState(out, { hinge: hinge === 'left' ? 'right' : 'left' })
    const [n, s] = [propOf(state, 'north'), propOf(state, 'south')]
    if (n !== undefined && s !== undefined) out = withState(out, { north: String(s), south: String(n) })
  }
  if (f !== 'south') out = turned(1)![out]
  oriented.set(k, out)
  return out
}

export const STRONGHOLD_LOOT = { corridor: 'minecraft:chests/stronghold_corridor', crossing: 'minecraft:chests/stronghold_crossing', library: 'minecraft:chests/stronghold_library' }
const CHEST = BLOCK_BY_NAME['minecraft:chest']

/** 把一块落在 limit（一个区块）里的部分放进世界 */
export function placeStrongholdPiece(p: StrongholdPiece, level: StructureLevel, limit: Box, r: Random, notes: StructureNotes): void {
  const pen = new Pen(level, limit, p.box, p.facing)
  const put = (s: number, x: number, y: number, z: number) => pen.set(orient(s, p.facing), x, y, z)
  const fill = (s: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => pen.fill(orient(s, p.facing), x0, y0, z0, x1, y1, z1)
  /** 石砖：外面一圈有裂的、长苔的、藏着蠹虫的，里面是空的。keep：原来是空气的地方不砌（洞穴穿过去） */
  const walls = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, keep: boolean) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        for (let z = z0; z <= z1; z++) {
          const at = pen.at(x, y, z)
          const here = inside(limit, ...at)
          if (keep && (!here || isAir(level.get(...at)))) continue
          const s = y === y0 || y === y1 || x === x0 || x === x1 || z === z0 || z === z1 ? brick(r.nextFloat()) : AIR
          if (here) level.set(...at, s)
        }
  }
  const door = (d: Door, x: number, y: number, z: number) => {
    if (d === 'opening') return fill(AIR, x, y, z, x + 2, y + 2, z)
    if (d === 'grates') {
      put(AIR, x + 1, y, z)
      put(AIR, x + 1, y + 1, z)
      put(BARS('w'), x, y, z)
      put(BARS('w'), x, y + 1, z)
      for (let i = 0; i < 3; i++) put(BARS('ew'), x + i, y + 2, z)
      put(BARS('e'), x + 2, y + 1, z)
      put(BARS('e'), x + 2, y, z)
      return
    }
    for (const [a, b] of [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2], [2, 1], [2, 0]]) put(BRICKS, x + a, y + b, z)
    const name = d === 'wood' ? 'oak_door' : 'iron_door'
    put(st(name), x + 1, y, z)
    put(st(`${name}[half=upper]`), x + 1, y + 1, z)
    if (d === 'iron') {
      put(st('stone_button[facing=north]'), x + 2, y + 1, z + 1)
      put(st('stone_button[facing=south]'), x + 2, y + 1, z - 1)
    }
  }
  const chest = (x: number, y: number, z: number, table: string) => {
    const [wx, wy, wz] = pen.at(x, y, z)
    if (!inside(limit, wx, wy, wz) || BLOCK_OF[level.get(wx, wy, wz)] === CHEST) return
    level.set(wx, wy, wz, CHESTS[reorientChest({ getBlock: (a, b, c) => (LIGHT_BLOCK[level.get(a, b, c)] === 15 ? 'solid' : NAME_BY_STATE[level.get(a, b, c)]) }, wx, wy, wz, (n) => n === 'solid') as Facing])
    notes.chest(wx, wy, wz, table, r.nextLong())
  }

  switch (p.kind) {
    case 'filler':
      for (let z = 0; z < p.steps!; z++) {
        for (let x = 0; x <= 4; x++) put(BRICKS, x, 0, z)
        for (let y = 1; y <= 3; y++) for (let x = 0; x <= 4; x++) put(x % 4 ? AIR : BRICKS, x, y, z)
        for (let x = 0; x <= 4; x++) put(BRICKS, x, 4, z)
      }
      return

    case 'straight':
      walls(0, 0, 0, 4, 4, 6, true)
      door(p.door, 1, 1, 0)
      door('opening', 1, 1, 6)
      for (const z of [1, 5]) for (const x of [1, 3]) if (r.nextFloat() < Math.fround(0.1)) put(TORCH(x === 1 ? 'east' : 'west'), x, 2, z)
      if (p.open![0]) fill(AIR, 0, 1, 2, 0, 3, 4)
      if (p.open![1]) fill(AIR, 4, 1, 2, 4, 3, 4)
      return

    case 'chest':
      walls(0, 0, 0, 4, 4, 6, true)
      door(p.door, 1, 1, 0)
      door('opening', 1, 1, 6)
      fill(BRICKS, 3, 1, 2, 3, 1, 4)
      for (const [x, y, z] of [[3, 1, 1], [3, 1, 5], [3, 2, 2], [3, 2, 4], [2, 1, 2], [2, 1, 3], [2, 1, 4]]) put(st('stone_brick_slab'), x, y, z)
      return chest(3, 2, 3, STRONGHOLD_LOOT.corridor)

    case 'left':
    case 'right': {
      walls(0, 0, 0, 4, 4, 4, true)
      door(p.door, 1, 1, 0)
      const x = (p.facing === 'north' || p.facing === 'east') === (p.kind === 'left') ? 0 : 4
      return fill(AIR, x, 1, 1, x, 3, 3)
    }

    case 'start':
    case 'spiral':
      walls(0, 0, 0, 4, 10, 4, true)
      door(p.door, 1, 7, 0)
      door('opening', 1, 1, 4)
      for (const [x, y, z] of [[2, 6, 1], [1, 5, 1], [1, 5, 2], [1, 4, 3], [2, 4, 3], [3, 3, 3], [3, 3, 2], [3, 2, 1], [2, 2, 1], [1, 1, 1], [1, 1, 2]]) put(BRICKS, x, y, z)
      for (const [x, y, z] of [[1, 6, 1], [1, 5, 3], [3, 4, 3], [3, 3, 1], [1, 2, 1], [1, 1, 3]]) put(SLAB, x, y, z)
      return

    case 'stairs':
      walls(0, 0, 0, 4, 10, 7, true)
      door(p.door, 1, 7, 0)
      door('opening', 1, 1, 7)
      for (let i = 0; i < 6; i++)
        for (let x = 1; x <= 3; x++) {
          put(st('cobblestone_stairs[facing=south]'), x, 6 - i, 1 + i)
          if (i < 5) put(BRICKS, x, 5 - i, 1 + i)
        }
      return

    case 'prison':
      walls(0, 0, 0, 8, 4, 10, true)
      door(p.door, 1, 1, 0)
      fill(AIR, 1, 1, 10, 3, 3, 10)
      for (const z of [1, 3, 7, 9]) walls(4, 1, z, 4, 3, z, false)
      for (let y = 1; y <= 3; y++) {
        put(BARS('ns'), 4, y, 4)
        put(BARS('nse'), 4, y, 5)
        put(BARS('ns'), 4, y, 6)
        for (let x = 5; x <= 7; x++) put(BARS('we'), x, y, 5)
      }
      for (const z of [2, 8]) {
        put(BARS('ns'), 4, 3, z)
        put(st('iron_door[facing=west]'), 4, 1, z)
        put(st('iron_door[facing=west,half=upper]'), 4, 2, z)
      }
      return

    case 'five':
      walls(0, 0, 0, 9, 8, 10, true)
      door(p.door, 4, 3, 0)
      if (p.open![0]) fill(AIR, 0, 3, 1, 0, 5, 3)
      if (p.open![2]) fill(AIR, 9, 3, 1, 9, 5, 3)
      if (p.open![1]) fill(AIR, 0, 5, 7, 0, 7, 9)
      if (p.open![3]) fill(AIR, 9, 5, 7, 9, 7, 9)
      fill(AIR, 5, 1, 10, 7, 3, 10)
      walls(1, 2, 1, 8, 2, 6, false)
      walls(4, 1, 5, 4, 4, 9, false)
      walls(8, 1, 5, 8, 4, 9, false)
      walls(1, 4, 7, 3, 4, 9, false)
      walls(1, 3, 5, 3, 3, 6, false)
      fill(SLAB, 1, 3, 4, 3, 3, 4)
      fill(SLAB, 1, 4, 6, 3, 4, 6)
      walls(5, 1, 7, 7, 1, 8, false)
      fill(SLAB, 5, 1, 9, 7, 1, 9)
      fill(SLAB, 5, 2, 7, 7, 2, 7)
      fill(SLAB, 4, 5, 7, 4, 5, 9)
      fill(SLAB, 8, 5, 7, 8, 5, 9)
      fill(st('smooth_stone_slab[type=double]'), 5, 5, 7, 7, 5, 9)
      return put(TORCH('south'), 6, 5, 6)

    case 'room':
      walls(0, 0, 0, 10, 6, 10, true)
      door(p.door, 4, 1, 0)
      fill(AIR, 4, 1, 10, 6, 3, 10)
      fill(AIR, 0, 1, 4, 0, 3, 6)
      fill(AIR, 10, 1, 4, 10, 3, 6)
      if (p.type === 0) {
        for (let y = 1; y <= 3; y++) put(BRICKS, 5, y, 5)
        put(TORCH('west'), 4, 3, 5)
        put(TORCH('east'), 6, 3, 5)
        put(TORCH('south'), 5, 3, 4)
        put(TORCH('north'), 5, 3, 6)
        for (const z of [4, 5, 6]) for (const x of [4, 5, 6]) if (x !== 5 || z !== 5) put(SLAB, x, 1, z)
      } else if (p.type === 1) {
        for (let i = 0; i < 5; i++) for (const [x, z] of [[3, 3 + i], [7, 3 + i], [3 + i, 3], [3 + i, 7]]) put(BRICKS, x, 1, z)
        for (let y = 1; y <= 3; y++) put(BRICKS, 5, y, 5)
        put(st('water'), 5, 4, 5)
      } else if (p.type === 2) {
        const stone = st('cobblestone')
        for (let i = 1; i <= 9; i++) for (const [x, z] of [[1, i], [9, i], [i, 1], [i, 9]]) put(stone, x, 3, z)
        for (const y of [1, 3]) for (const [x, z] of [[5, 4], [5, 6], [4, 5], [6, 5]]) put(stone, x, y, z)
        for (let y = 1; y <= 3; y++) for (const [x, z] of [[4, 4], [6, 4], [4, 6], [6, 6]]) put(stone, x, y, z)
        put(TORCH('north'), 5, 3, 5)
        for (let z = 2; z <= 8; z++) for (let x = 2; x <= 8; x++) if (x < 4 || x > 6 || z <= 3 || z >= 7) put(PLANKS, x, 3, z)
        for (let y = 1; y <= 3; y++) put(st('ladder[facing=west]'), 9, y, 3)
        chest(3, 4, 8, STRONGHOLD_LOOT.crossing)
      }
      return

    case 'library': {
      const h = p.tall ? 11 : 6
      walls(0, 0, 0, 13, h - 1, 14, true)
      door(p.door, 4, 1, 0)
      const web = st('cobweb')
      for (let y = 1; y <= 4; y++) for (let x = 2; x <= 11; x++) for (let z = 1; z <= 13; z++) if (r.nextFloat() <= Math.fround(0.07)) put(web, x, y, z)
      for (let z = 1; z <= 13; z++) {
        const s = (z - 1) % 4 === 0 ? PLANKS : SHELF
        fill(s, 1, 1, z, 1, 4, z)
        fill(s, 12, 1, z, 12, 4, z)
        if (s === PLANKS) {
          put(TORCH('east'), 2, 3, z)
          put(TORCH('west'), 11, 3, z)
        }
        if (!p.tall) continue
        fill(s, 1, 6, z, 1, 9, z)
        fill(s, 12, 6, z, 12, 9, z)
      }
      for (let z = 3; z < 12; z += 2) for (const x of [3, 6, 9]) fill(SHELF, x, 1, z, x + 1, 3, z)
      if (p.tall) {
        fill(PLANKS, 1, 5, 1, 3, 5, 13)
        fill(PLANKS, 10, 5, 1, 12, 5, 13)
        fill(PLANKS, 4, 5, 1, 9, 5, 2)
        fill(PLANKS, 4, 5, 12, 9, 5, 13)
        for (const [x, z] of [[9, 11], [8, 11], [9, 10]]) put(PLANKS, x, 5, z)
        fill(RAIL('ns'), 3, 6, 3, 3, 6, 11)
        fill(RAIL('ns'), 10, 6, 3, 10, 6, 9)
        fill(RAIL('we'), 4, 6, 2, 9, 6, 2)
        fill(RAIL('we'), 4, 6, 12, 7, 6, 12)
        put(RAIL('ne'), 3, 6, 2)
        put(RAIL('se'), 3, 6, 12)
        put(RAIL('nw'), 10, 6, 2)
        for (let i = 0; i <= 2; i++) {
          put(RAIL('sw'), 8 + i, 6, 12 - i)
          if (i !== 2) put(RAIL('ne'), 8 + i, 6, 11 - i)
        }
        for (let y = 1; y <= 7; y++) put(st('ladder[facing=south]'), 10, y, 13)
        // 吊灯
        for (const y of [9, 8]) {
          put(RAIL('e'), 6, y, 7)
          put(RAIL('w'), 7, y, 7)
        }
        put(RAIL('nsew'), 6, 7, 7)
        put(RAIL('nsew'), 7, 7, 7)
        put(RAIL('e'), 5, 7, 7)
        put(RAIL('w'), 8, 7, 7)
        put(RAIL('ne'), 6, 7, 6)
        put(RAIL('se'), 6, 7, 8)
        put(RAIL('nw'), 7, 7, 6)
        put(RAIL('sw'), 7, 7, 8)
        for (const [x, z] of [[5, 7], [8, 7], [6, 6], [6, 8], [7, 6], [7, 8]]) put(st('torch'), x, 8, z)
      }
      chest(3, 3, 5, STRONGHOLD_LOOT.library)
      if (p.tall) {
        put(AIR, 12, 9, 1)
        chest(12, 8, 1, STRONGHOLD_LOOT.library)
      }
      return
    }

    case 'portal': {
      walls(0, 0, 0, 10, 7, 15, false)
      door('grates', 4, 1, 0)
      walls(1, 6, 1, 1, 6, 14, false)
      walls(9, 6, 1, 9, 6, 14, false)
      walls(2, 6, 1, 8, 6, 2, false)
      walls(2, 6, 14, 8, 6, 14, false)
      walls(1, 1, 1, 2, 1, 4, false)
      walls(8, 1, 1, 9, 1, 4, false)
      const lava = st('lava')
      fill(lava, 1, 1, 1, 1, 1, 3)
      fill(lava, 9, 1, 1, 9, 1, 3)
      walls(3, 1, 8, 7, 1, 12, false)
      fill(lava, 4, 1, 9, 6, 1, 11)
      for (let z = 3; z < 14; z += 2) {
        fill(BARS('ns'), 0, 3, z, 0, 4, z)
        fill(BARS('ns'), 10, 3, z, 10, 4, z)
      }
      for (let x = 2; x < 9; x += 2) fill(BARS('we'), x, 3, 15, x, 4, 15)
      walls(4, 1, 5, 6, 1, 7, false)
      walls(4, 2, 6, 6, 2, 7, false)
      walls(4, 3, 7, 6, 3, 7, false)
      for (let x = 4; x <= 6; x++) for (let i = 0; i < 3; i++) put(st('stone_brick_stairs[facing=north]'), x, 1 + i, 4 + i)
      // 12 个框，每个有十分之一已经放好了眼睛；全放好了，门就是开着的
      const eyes = Array.from({ length: 12 }, () => r.nextFloat() > Math.fround(0.9))
      const frame = (f: string, i: number) => st(`end_portal_frame[facing=${f},eye=${eyes[i]}]`)
      for (let i = 0; i < 3; i++) put(frame('north', i), 4 + i, 3, 8)
      for (let i = 0; i < 3; i++) put(frame('south', 3 + i), 4 + i, 3, 12)
      for (let i = 0; i < 3; i++) put(frame('east', 6 + i), 3, 3, 9 + i)
      for (let i = 0; i < 3; i++) put(frame('west', 9 + i), 7, 3, 9 + i)
      if (eyes.every(Boolean)) fill(PORTAL, 4, 3, 9, 6, 3, 11)
      const at = pen.at(5, 3, 6)
      if (!inside(limit, ...at)) return
      level.set(...at, st('spawner'))
      notes.spawner(...at, 'minecraft:silverfish')
    }
  }
}

const isAir = (s: number): boolean => s === AIR
/** 一块石砖：两成裂的，三成长苔的，5% 藏着蠹虫 */
const [CRACKED, MOSSY, INFESTED] = [st('cracked_stone_bricks'), st('mossy_stone_bricks'), st('infested_stone_bricks')]
const brick = (n: number): number => (n < Math.fround(0.2) ? CRACKED : n < 0.5 ? MOSSY : n < Math.fround(0.55) ? INFESTED : BRICKS)
