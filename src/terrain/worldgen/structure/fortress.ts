import { BlockType, NAME_BY_STATE, parseState } from '../../blocks'
import { reorientChest } from '../feature/terrain'
import { FastLegacyRandom } from '../random/FastLegacyRandom'
import { FACINGS, inside, intersects, orientBox, Pen, turn, type Box, type Facing, type StructureLevel } from './piece'

/**
 * 下界要塞（v29，原版 NetherFortressPieces，1.21.4）。
 *
 * 要塞是 13 种“块”接起来的：外面的是桥，走进城堡以后是走廊。从一个十字路口开始，每块有一到三个出口，
 * 每个出口按权重抽一种接上去；放不下（和已有的撞上、太低）就试下一种，都不行就接一段断桥。
 *
 *   桥    直桥、十字路口、小房间路口、楼梯房、刷怪笼平台（烈焰人）、城堡入口（中间一口岩浆井）
 *   走廊  直走廊、十字、右转、左转、下楼梯、带阳台的丁字、地狱疣楼梯间
 *
 * 接的顺序、每一步抽几次随机数都和原版一样，所以同一个种子，要塞在同一个地方、长得一模一样。
 * 和原版对过（tests/fixtures/fortress29.json 的 layout、blocks）。
 */

type Kind =
  | 'crossing' | 'end' | 'bridge' | 'corridorStairs' | 'balcony' | 'entrance' | 'corridorCrossing'
  | 'corridorLeft' | 'corridor' | 'corridorRight' | 'stalk' | 'throne' | 'room' | 'stairs'

export interface FortressPiece {
  kind: Kind
  box: Box
  facing: Facing
  /** 离起点第几块（超过 30 就不再接了） */
  depth: number
  /** 断桥：参差不齐的断口用的种子 */
  seed?: number
  /** 拐角走廊：三分之一有箱子 */
  chest?: boolean
}

export interface Fortress {
  pieces: FortressPiece[]
  box: Box
}

/** 生成时顺便要记下来的：刷怪笼刷什么、箱子里是什么 */
export interface StructureNotes {
  spawner(x: number, y: number, z: number, mob: string): void
  chest(x: number, y: number, z: number, table: string, seed: bigint): void
}

interface Random {
  nextInt(n?: number): number
  nextLong(): bigint
}

// ---------------------------------------------------------------- 怎么拼

/** 每一种：往左下后挪多少、多大（原版各个 createPiece 里的 orientBox） */
const SIZE: Record<Kind, [number, number, number, number, number, number]> = {
  crossing: [-8, -3, 0, 19, 10, 19],
  end: [-1, -3, 0, 5, 10, 8],
  bridge: [-1, -3, 0, 5, 10, 19],
  corridorStairs: [-1, -7, 0, 5, 14, 10],
  balcony: [-3, 0, 0, 9, 7, 9],
  entrance: [-5, -3, 0, 13, 14, 13],
  corridorCrossing: [-1, 0, 0, 5, 7, 5],
  corridorLeft: [-1, 0, 0, 5, 7, 5],
  corridor: [-1, 0, 0, 5, 7, 5],
  corridorRight: [-1, 0, 0, 5, 7, 5],
  stalk: [-5, -3, 0, 13, 14, 13],
  throne: [-2, 0, 0, 7, 8, 9],
  room: [-2, 0, 0, 7, 9, 7],
  stairs: [-2, 0, 0, 7, 11, 7]
}

/** 种类、权重、最多几个（0 不限）、能不能连着来两个 */
type Weight = readonly [Kind, number, number, boolean]
const BRIDGES: readonly Weight[] = [
  ['bridge', 30, 0, true],
  ['crossing', 10, 4, false],
  ['room', 10, 4, false],
  ['stairs', 10, 3, false],
  ['throne', 5, 2, false],
  ['entrance', 5, 1, false]
]
const CASTLE: readonly Weight[] = [
  ['corridor', 25, 0, true],
  ['corridorCrossing', 15, 5, false],
  ['corridorRight', 5, 10, false],
  ['corridorLeft', 5, 10, false],
  ['corridorStairs', 10, 3, true],
  ['balcony', 7, 2, false],
  ['stalk', 5, 2, false]
]

/** 离起点多远（方块）以外只接断桥 */
const REACH = 112
const MAX_DEPTH = 30

/** 从 (x, z) 开始拼一座要塞；r 的状态要先按区块设好（structure.ts） */
export function layFortress(r: Random, x: number, z: number): Fortress {
  const start: FortressPiece = { kind: 'crossing', facing: FACINGS[r.nextInt(4)], depth: 0, box: { x0: x, y0: 64, z0: z, x1: x + 18, y1: 73, z1: z + 18 } }
  const pieces = [start]
  const pending: FortressPiece[] = []
  let previous: Weight | null = null
  const lists = { bridge: { left: [...BRIDGES], used: new Map<Weight, number>() }, castle: { left: [...CASTLE], used: new Map<Weight, number>() } }

  const make = (kind: Kind, px: number, py: number, pz: number, f: Facing, depth: number): FortressPiece | null => {
    const box = orientBox(px, py, pz, ...SIZE[kind], f)
    if (box.y0 <= 10 || pieces.some((p) => intersects(p.box, box))) return null
    const p: FortressPiece = { kind, box, facing: f, depth }
    if (kind === 'end') p.seed = r.nextInt()
    if (kind === 'corridorLeft' || kind === 'corridorRight') p.chest = r.nextInt(3) === 0
    return p
  }

  /** 按权重抽一种接在 (px, py, pz)；抽 5 次都不行就接断桥 */
  const pick = (which: 'bridge' | 'castle', px: number, py: number, pz: number, f: Facing, depth: number): FortressPiece | null => {
    const { left, used } = lists[which]
    const total = left.reduce((s, w) => s + w[1], 0)
    // 有数量限制的都用完了，就算这张表用完了（不限数量的那种也不再出）
    const open = left.some((w) => w[2] > 0 && (used.get(w) ?? 0) < w[2])
    if (open && total > 0 && depth <= MAX_DEPTH)
      for (let k = 0; k < 5; k++) {
        let n = r.nextInt(total)
        for (const w of left) {
          n -= w[1]
          if (n >= 0) continue
          const count = used.get(w) ?? 0
          if ((w[2] !== 0 && count >= w[2]) || (w === previous && !w[3])) break
          const p = make(w[0], px, py, pz, f, depth)
          if (!p) continue // 这一种放不下：接着试表里的下一种
          used.set(w, count + 1)
          previous = w
          if (w[2] !== 0 && count + 1 >= w[2]) left.splice(left.indexOf(w), 1)
          return p
        }
      }
    return make('end', px, py, pz, f, depth)
  }

  const attach = (from: FortressPiece, px: number, py: number, pz: number, f: Facing, castle: boolean) => {
    // 太远了：原版照样造一段断桥（抽掉一个随机数），但没有接上去
    if (Math.abs(px - start.box.x0) > REACH || Math.abs(pz - start.box.z0) > REACH) return void make('end', px, py, pz, f, from.depth)
    const p = pick(castle ? 'castle' : 'bridge', px, py, pz, f, from.depth + 1)
    if (p) {
      pieces.push(p)
      pending.push(p)
    }
  }
  /** 正前方的出口：离左边 off、离底 y */
  const ahead = (p: FortressPiece, off: number, y: number, castle: boolean) => {
    const b = p.box
    if (p.facing === 'north') attach(p, b.x0 + off, b.y0 + y, b.z0 - 1, 'north', castle)
    else if (p.facing === 'south') attach(p, b.x0 + off, b.y0 + y, b.z1 + 1, 'south', castle)
    else if (p.facing === 'west') attach(p, b.x0 - 1, b.y0 + y, b.z0 + off, 'west', castle)
    else attach(p, b.x1 + 1, b.y0 + y, b.z0 + off, 'east', castle)
  }
  const alongZ = (p: FortressPiece) => p.facing === 'north' || p.facing === 'south'
  const left = (p: FortressPiece, y: number, off: number, castle: boolean) => {
    const b = p.box
    if (alongZ(p)) attach(p, b.x0 - 1, b.y0 + y, b.z0 + off, 'west', castle)
    else attach(p, b.x0 + off, b.y0 + y, b.z0 - 1, 'north', castle)
  }
  const right = (p: FortressPiece, y: number, off: number, castle: boolean) => {
    const b = p.box
    if (alongZ(p)) attach(p, b.x1 + 1, b.y0 + y, b.z0 + off, 'east', castle)
    else attach(p, b.x0 + off, b.y0 + y, b.z1 + 1, 'south', castle)
  }

  const grow = (p: FortressPiece) => {
    switch (p.kind) {
      case 'crossing':
        ahead(p, 8, 3, false)
        left(p, 3, 8, false)
        return right(p, 3, 8, false)
      case 'bridge':
        return ahead(p, 1, 3, false)
      case 'entrance':
        return ahead(p, 5, 3, true)
      case 'room':
        ahead(p, 2, 0, false)
        left(p, 0, 2, false)
        return right(p, 0, 2, false)
      case 'stairs':
        return right(p, 6, 2, false)
      case 'corridor':
      case 'corridorStairs':
        return ahead(p, 1, 0, true)
      case 'corridorCrossing':
        ahead(p, 1, 0, true)
        left(p, 0, 1, true)
        return right(p, 0, 1, true)
      case 'corridorLeft':
        return left(p, 0, 1, true)
      case 'corridorRight':
        return right(p, 0, 1, true)
      case 'balcony': {
        const off = p.facing === 'west' || p.facing === 'north' ? 5 : 1
        left(p, 0, off, r.nextInt(8) > 0)
        return right(p, 0, off, r.nextInt(8) > 0)
      }
      case 'stalk':
        ahead(p, 5, 3, true)
        return ahead(p, 5, 11, true)
    }
  }
  grow(start)
  while (pending.length) grow(pending.splice(r.nextInt(pending.length), 1)[0])

  // 整座挪到 y 48..70 之间（原版 moveInsideHeights）
  let low = Infinity
  let high = -Infinity
  for (const p of pieces) {
    low = Math.min(low, p.box.y0)
    high = Math.max(high, p.box.y1)
  }
  const room = 70 - 48 + 1 - (high - low + 1)
  const dy = (room > 1 ? 48 + r.nextInt(room) : 48) - low
  const box: Box = { ...start.box }
  for (const { box: b } of pieces) {
    b.y0 += dy
    b.y1 += dy
    box.x0 = Math.min(box.x0, b.x0)
    box.x1 = Math.max(box.x1, b.x1)
    box.z0 = Math.min(box.z0, b.z0)
    box.z1 = Math.max(box.z1, b.z1)
  }
  box.y0 = low + dy
  box.y1 = high + dy
  return { pieces, box }
}

// ---------------------------------------------------------------- 每一块的方块

const id = (s: string) => parseState(`minecraft:${s}`)!
const AIR = BlockType.air
const BRICKS = id('nether_bricks')
/** 栅栏连哪几边不在这里写：放完以后按邻居算（原版也是，见 feature/settle.ts） */
const FENCE = id('nether_brick_fence')
const SPAWNER = id('spawner')
const SOUL_SAND = id('soul_sand')
const WART = id('nether_wart')
const LAVA = BlockType.lava
const STAIRS = Object.fromEntries(FACINGS.map((f) => [f, id(`nether_brick_stairs[facing=${f}]`)])) as Record<Facing, number>
const CHESTS = Object.fromEntries(FACINGS.map((f) => [f, id(`chest[facing=${f}]`)])) as Record<Facing, number>

/** 打桩时能穿过的：空气、水、岩浆、发光地衣、海草 */
const THROUGH = Uint8Array.from(NAME_BY_STATE, (n, s) => (s === AIR || /^minecraft:(water|lava|bubble_column|glow_lichen|seagrass|tall_seagrass)$/.test(n) ? 1 : 0))
const through = (s: number) => THROUGH[s] === 1

export const FORTRESS_LOOT = 'minecraft:chests/nether_bridge'

/** 把一块落在 limit（一个区块）里的部分放进世界 */
export function placePiece(p: FortressPiece, level: StructureLevel, limit: Box, r: Random, notes: StructureNotes): void {
  const pen = new Pen(level, limit, p.box, p.facing)
  const brick = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => pen.fill(BRICKS, x0, y0, z0, x1, y1, z1)
  const air = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => pen.fill(AIR, x0, y0, z0, x1, y1, z1)
  const fence = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => pen.fill(FENCE, x0, y0, z0, x1, y1, z1)
  const pillar = (x: number, z: number) => pen.pillar(BRICKS, x, -1, z, through)
  const pillars = (w: number, d: number) => {
    for (let x = 0; x <= w; x++) for (let z = 0; z <= d; z++) pillar(x, z)
  }
  const stairs = (f: Facing) => STAIRS[turn(f, p.facing)]
  const chest = (x: number, y: number, z: number) => {
    const [wx, wy, wz] = pen.at(x, y, z)
    if (!p.chest || !inside(limit, wx, wy, wz) || NAME_BY_STATE[level.get(wx, wy, wz)] === 'minecraft:chest') return
    level.set(wx, wy, wz, CHESTS[reorientChest({ getBlock: (a, b, c) => NAME_BY_STATE[level.get(a, b, c)] }, wx, wy, wz) as Facing])
    notes.chest(wx, wy, wz, FORTRESS_LOOT, r.nextLong())
  }

  switch (p.kind) {
    case 'crossing':
      brick(7, 3, 0, 11, 4, 18)
      brick(0, 3, 7, 18, 4, 11)
      air(8, 5, 0, 10, 7, 18)
      air(0, 5, 8, 18, 7, 10)
      brick(7, 5, 0, 7, 5, 7)
      brick(7, 5, 11, 7, 5, 18)
      brick(11, 5, 0, 11, 5, 7)
      brick(11, 5, 11, 11, 5, 18)
      brick(0, 5, 7, 7, 5, 7)
      brick(11, 5, 7, 18, 5, 7)
      brick(0, 5, 11, 7, 5, 11)
      brick(11, 5, 11, 18, 5, 11)
      brick(7, 2, 0, 11, 2, 5)
      brick(7, 2, 13, 11, 2, 18)
      brick(7, 0, 0, 11, 1, 3)
      brick(7, 0, 15, 11, 1, 18)
      for (let x = 7; x <= 11; x++)
        for (let z = 0; z <= 2; z++) {
          pillar(x, z)
          pillar(x, 18 - z)
        }
      brick(0, 2, 7, 5, 2, 11)
      brick(13, 2, 7, 18, 2, 11)
      brick(0, 0, 7, 3, 1, 11)
      brick(15, 0, 7, 18, 1, 11)
      for (let x = 0; x <= 2; x++)
        for (let z = 7; z <= 11; z++) {
          pillar(x, z)
          pillar(18 - x, z)
        }
      return

    case 'end': {
      const e = new FastLegacyRandom(BigInt(p.seed!))
      for (let x = 0; x <= 4; x++) for (let y = 3; y <= 4; y++) brick(x, y, 0, x, y, e.nextInt(8))
      brick(0, 5, 0, 0, 5, e.nextInt(8))
      brick(4, 5, 0, 4, 5, e.nextInt(8))
      for (let x = 0; x <= 4; x++) brick(x, 2, 0, x, 2, e.nextInt(5))
      for (let x = 0; x <= 4; x++) for (let y = 0; y <= 1; y++) brick(x, y, 0, x, y, e.nextInt(3))
      return
    }

    case 'bridge':
      brick(0, 3, 0, 4, 4, 18)
      air(1, 5, 0, 3, 7, 18)
      brick(0, 5, 0, 0, 5, 18)
      brick(4, 5, 0, 4, 5, 18)
      brick(0, 2, 0, 4, 2, 5)
      brick(0, 2, 13, 4, 2, 18)
      brick(0, 0, 0, 4, 1, 3)
      brick(0, 0, 15, 4, 1, 18)
      for (let x = 0; x <= 4; x++)
        for (let z = 0; z <= 2; z++) {
          pillar(x, z)
          pillar(x, 18 - z)
        }
      for (const x of [0, 4]) {
        fence(x, 1, 1, x, 4, 1)
        fence(x, 3, 4, x, 4, 4)
        fence(x, 3, 14, x, 4, 14)
        fence(x, 1, 17, x, 4, 17)
      }
      return

    case 'corridorStairs':
      for (let z = 0; z <= 9; z++) {
        const low = Math.max(1, 7 - z)
        const top = Math.min(Math.max(low + 5, 14 - z), 13)
        brick(0, 0, z, 4, low, z)
        air(1, low + 1, z, 3, top - 1, z)
        if (z <= 6) for (let x = 1; x <= 3; x++) pen.set(stairs('south'), x, low + 1, z)
        brick(0, top, z, 4, top, z)
        brick(0, low + 1, z, 0, top - 1, z)
        brick(4, low + 1, z, 4, top - 1, z)
        if (z % 2 === 0) {
          fence(0, low + 2, z, 0, low + 3, z)
          fence(4, low + 2, z, 4, low + 3, z)
        }
        for (let x = 0; x <= 4; x++) pillar(x, z)
      }
      return

    case 'balcony':
      brick(0, 0, 0, 8, 1, 8)
      air(0, 2, 0, 8, 5, 8)
      brick(0, 6, 0, 8, 6, 5)
      brick(0, 2, 0, 2, 5, 0)
      brick(6, 2, 0, 8, 5, 0)
      fence(1, 3, 0, 1, 4, 0)
      fence(7, 3, 0, 7, 4, 0)
      brick(0, 2, 4, 8, 2, 8)
      air(1, 1, 4, 2, 2, 4)
      air(6, 1, 4, 7, 2, 4)
      fence(0, 3, 8, 8, 3, 8)
      fence(0, 3, 6, 0, 3, 7)
      fence(8, 3, 6, 8, 3, 7)
      brick(0, 3, 4, 0, 5, 5)
      brick(8, 3, 4, 8, 5, 5)
      brick(1, 3, 5, 2, 5, 5)
      brick(6, 3, 5, 7, 5, 5)
      fence(1, 4, 5, 1, 5, 5)
      fence(7, 4, 5, 7, 5, 5)
      return pillars(8, 5)

    case 'entrance':
      hall(brick, air)
      fence(5, 8, 0, 7, 8, 0)
      battlements(pen, fence)
      feet(brick, pillar)
      brick(5, 5, 5, 7, 5, 7)
      air(6, 1, 6, 6, 4, 6)
      pen.set(BRICKS, 6, 0, 6)
      return pen.set(LAVA, 6, 5, 6)

    case 'corridorCrossing':
      brick(0, 0, 0, 4, 1, 4)
      air(0, 2, 0, 4, 5, 4)
      brick(0, 2, 0, 0, 5, 0)
      brick(4, 2, 0, 4, 5, 0)
      brick(0, 2, 4, 0, 5, 4)
      brick(4, 2, 4, 4, 5, 4)
      brick(0, 6, 0, 4, 6, 4)
      return pillars(4, 4)

    case 'corridor':
      brick(0, 0, 0, 4, 1, 4)
      air(0, 2, 0, 4, 5, 4)
      for (const x of [0, 4]) {
        brick(x, 2, 0, x, 5, 4)
        fence(x, 3, 1, x, 4, 1)
        fence(x, 3, 3, x, 4, 3)
      }
      brick(0, 6, 0, 4, 6, 4)
      return pillars(4, 4)

    case 'corridorLeft':
    case 'corridorRight': {
      const l = p.kind === 'corridorLeft'
      brick(0, 0, 0, 4, 1, 4)
      air(0, 2, 0, 4, 5, 4)
      const wall = l ? 4 : 0
      brick(wall, 2, 0, wall, 5, 4)
      fence(wall, 3, 1, wall, 4, 1)
      fence(wall, 3, 3, wall, 4, 3)
      brick(4 - wall, 2, 0, 4 - wall, 5, 0)
      if (l) brick(0, 2, 4, 3, 5, 4)
      else brick(1, 2, 4, 4, 5, 4)
      fence(1, 3, 4, 1, 4, 4)
      fence(3, 3, 4, 3, 4, 4)
      chest(l ? 3 : 1, 2, 3)
      brick(0, 6, 0, 4, 6, 4)
      return pillars(4, 4)
    }

    case 'stalk': {
      hall(brick, air)
      battlements(pen, fence)
      // 中间一道往上走的楼梯
      const up = stairs('north')
      for (let k = 0; k <= 6; k++) {
        const z = k + 4
        for (let x = 5; x <= 7; x++) pen.set(up, x, 5 + k, z)
        if (z >= 5 && z <= 8) brick(5, 5, z, 7, k + 4, z)
        else if (z >= 9 && z <= 10) brick(5, 8, z, 7, k + 4, z)
        if (k >= 1) air(5, 6 + k, z, 7, 9 + k, z)
      }
      for (let x = 5; x <= 7; x++) pen.set(up, x, 12, 11)
      fence(5, 6, 7, 5, 7, 7)
      fence(7, 6, 7, 7, 7, 7)
      air(5, 13, 12, 7, 13, 12)
      // 两块地狱疣田
      brick(2, 5, 2, 3, 5, 3)
      brick(2, 5, 9, 3, 5, 10)
      brick(2, 5, 4, 2, 5, 8)
      brick(9, 5, 2, 10, 5, 3)
      brick(9, 5, 9, 10, 5, 10)
      brick(10, 5, 4, 10, 5, 8)
      for (const z of [2, 3, 9, 10]) {
        pen.set(stairs('west'), 4, 5, z)
        pen.set(stairs('east'), 8, 5, z)
      }
      for (const x of [3, 8]) {
        pen.fill(SOUL_SAND, x, 4, 4, x + 1, 4, 8)
        pen.fill(WART, x, 5, 4, x + 1, 5, 8)
      }
      return feet(brick, pillar)
    }

    case 'throne': {
      air(0, 2, 0, 6, 7, 7)
      brick(1, 0, 0, 5, 1, 7)
      brick(1, 2, 1, 5, 2, 7)
      brick(1, 3, 2, 5, 3, 7)
      brick(1, 4, 3, 5, 4, 7)
      brick(1, 2, 0, 1, 4, 2)
      brick(5, 2, 0, 5, 4, 2)
      brick(1, 5, 2, 1, 5, 3)
      brick(5, 5, 2, 5, 5, 3)
      brick(0, 5, 3, 0, 5, 8)
      brick(6, 5, 3, 6, 5, 8)
      brick(1, 5, 8, 5, 5, 8)
      fence(0, 6, 3, 1, 6, 3)
      fence(5, 6, 3, 6, 6, 3)
      fence(0, 6, 4, 0, 6, 8)
      fence(6, 6, 4, 6, 6, 8)
      fence(1, 6, 8, 5, 6, 8)
      fence(1, 7, 8, 5, 7, 8)
      fence(2, 8, 8, 4, 8, 8)
      const [x, y, z] = pen.at(3, 5, 5)
      if (inside(limit, x, y, z)) {
        level.set(x, y, z, SPAWNER)
        notes.spawner(x, y, z, 'minecraft:blaze')
      }
      return pillars(6, 6)
    }

    case 'room':
      brick(0, 0, 0, 6, 1, 6)
      air(0, 2, 0, 6, 7, 6)
      for (const x of [0, 5]) for (const z of [0, 6]) brick(x, 2, z, x + 1, 6, z)
      for (const x of [0, 6]) for (const z of [0, 5]) brick(x, 2, z, x, 6, z + 1)
      for (const k of [0, 6]) {
        brick(2, 6, k, 4, 6, k)
        fence(2, 5, k, 4, 5, k)
        brick(k, 6, 2, k, 6, 4)
        fence(k, 5, 2, k, 5, 4)
      }
      return pillars(6, 6)

    case 'stairs':
      brick(0, 0, 0, 6, 1, 6)
      air(0, 2, 0, 6, 10, 6)
      brick(0, 2, 0, 1, 8, 0)
      brick(5, 2, 0, 6, 8, 0)
      brick(0, 2, 1, 0, 8, 6)
      brick(6, 2, 1, 6, 8, 6)
      brick(1, 2, 6, 5, 8, 6)
      fence(0, 3, 2, 0, 5, 4)
      fence(6, 3, 2, 6, 5, 2)
      fence(6, 3, 4, 6, 5, 4)
      pen.set(BRICKS, 5, 2, 5)
      brick(4, 2, 5, 4, 3, 5)
      brick(3, 2, 5, 3, 4, 5)
      brick(2, 2, 5, 2, 5, 5)
      brick(1, 2, 5, 1, 6, 5)
      brick(1, 7, 1, 5, 7, 4)
      air(6, 8, 2, 6, 8, 4)
      brick(2, 6, 0, 4, 8, 0)
      fence(2, 5, 0, 4, 5, 0)
      return pillars(6, 6)
  }
}

type Fill = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => void

/** 城堡入口和地狱疣楼梯间共用的：13×14×13 的大厅 */
function hall(brick: Fill, air: Fill): void {
  brick(0, 3, 0, 12, 4, 12)
  air(0, 5, 0, 12, 13, 12)
  brick(0, 5, 0, 1, 12, 12)
  brick(11, 5, 0, 12, 12, 12)
  brick(2, 5, 11, 4, 12, 12)
  brick(8, 5, 11, 10, 12, 12)
  brick(5, 9, 11, 7, 12, 12)
  brick(2, 5, 0, 4, 12, 1)
  brick(8, 5, 0, 10, 12, 1)
  brick(5, 9, 0, 7, 12, 1)
  brick(2, 11, 2, 10, 12, 10)
}

/** 大厅墙上的窗户和屋顶的垛子 */
function battlements(pen: Pen, fence: Fill): void {
  for (let k = 1; k <= 11; k += 2) {
    fence(k, 10, 0, k, 11, 0)
    fence(k, 10, 12, k, 11, 12)
    fence(0, 10, k, 0, 11, k)
    fence(12, 10, k, 12, 11, k)
    pen.set(BRICKS, k, 13, 0)
    pen.set(BRICKS, k, 13, 12)
    pen.set(BRICKS, 0, 13, k)
    pen.set(BRICKS, 12, 13, k)
  }
  for (let k = 2; k <= 10; k += 2) {
    pen.set(FENCE, k, 13, 0)
    pen.set(FENCE, k, 13, 12)
    pen.set(FENCE, 0, 13, k)
    pen.set(FENCE, 12, 13, k)
  }
  for (const x of [0, 12]) for (const z of [0, 12]) pen.set(FENCE, x, 13, z)
  for (let z = 3; z <= 9; z += 2) {
    fence(1, 7, z, 1, 8, z)
    fence(11, 7, z, 11, 8, z)
  }
}

/** 大厅底下的四条腿 */
function feet(brick: Fill, pillar: (x: number, z: number) => void): void {
  brick(4, 2, 0, 8, 2, 12)
  brick(0, 2, 4, 12, 2, 8)
  brick(4, 0, 0, 8, 1, 3)
  brick(4, 0, 9, 8, 1, 12)
  brick(0, 0, 4, 3, 1, 8)
  brick(9, 0, 4, 12, 1, 8)
  for (let x = 4; x <= 8; x++)
    for (let z = 0; z <= 2; z++) {
      pillar(x, z)
      pillar(x, 12 - z)
    }
  for (let x = 0; x <= 2; x++)
    for (let z = 4; z <= 8; z++) {
      pillar(x, z)
      pillar(12 - x, z)
    }
}
