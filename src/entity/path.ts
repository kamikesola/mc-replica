import type { Vec3 } from '../control/physics'
import { collisionBoxes } from '../control/shapes'
import { BLOCK_OF, FLUID_KIND, FluidKind, NAME_BY_BLOCK } from '../terrain/blocks'

/**
 * 寻路（v11）：简化的 A*。
 *
 * 原版的 PathFinder + WalkNodeEvaluator 有上千行：每格分十几种类型（开着的门、栅栏、危险方块旁边、蜂蜜块……），
 * 斜着走、跨两格宽的大生物、路径平滑。这里只做动物用得到的：
 *   能站：身体那几格没有碰撞箱（或者很薄，比如雪层、地毯），脚下有能踩的东西（或者是水，游着走）
 *   一步：前后左右；高一格要跳（头顶还要空）；往下最多掉 3 格（再高会摔伤）
 *   代价：每步 1，水里 +8（原版 WATER 的 malus 是 8），火、岩浆、仙人掌、甜浆果丛、栅栏上面走不了
 * 找不到完整路径时，走到离目标最近的那一点（原版也是这样）。
 */

export interface PathWorld {
  block(x: number, y: number, z: number): number
}

export interface PathNode {
  x: number
  y: number
  z: number
}

const name = (s: number) => NAME_BY_BLOCK[BLOCK_OF[s]]

/** 走不进去的危险方块 */
const DANGER = /^minecraft:((soul_)?fire|lava|magma_block|cactus|sweet_berry_bush|wither_rose|powder_snow|(soul_)?campfire)$/

/** 方块的碰撞箱在这一格里的最高点（0 = 没有碰撞箱；栅栏、墙是 1.5）。问过的记住：村民一次要看几千格（v40） */
const TOPS: number[] = []
function top(s: number): number {
  const had = TOPS[s]
  if (had !== undefined) return had
  let h = 0
  for (const b of collisionBoxes(s)) h = Math.max(h, b.maxY)
  return (TOPS[s] = h)
}
const HARMS: boolean[] = []
const harmful = (s: number): boolean => (HARMS[s] ??= DANGER.test(name(s)))
const DOORS: boolean[] = []
/** 用手推得开的门（v40）：铁门不行 */
export const isWoodenDoor = (s: number): boolean => (DOORS[s] ??= /_door$/.test(name(s)) && name(s) !== 'minecraft:iron_door')

/** 这一格身体能不能待：没有碰撞箱（或者很薄），不危险，下面那格不是栅栏 / 墙（它们高出 0.5 格） */
function passable(w: PathWorld, x: number, y: number, z: number, doors = false): boolean {
  const s = w.block(x, y, z)
  if (harmful(s) || FLUID_KIND[s] === FluidKind.lava) return false
  if (top(s) > 0.2) return doors && isWoodenDoor(s)
  return top(w.block(x, y - 1, z)) <= 1
}

/** 站在 (x, y, z)：身体的格子都能待，脚下能踩（有碰撞箱）或者在水里。doors：会开门 */
export function standable(w: PathWorld, x: number, y: number, z: number, height: number, doors = false): boolean {
  for (let i = 0; i < Math.ceil(height); i++) if (!passable(w, x, y + i, z, doors)) return false
  const below = w.block(x, y - 1, z)
  if (harmful(below)) return false
  return top(below) >= 0.5 || FLUID_KIND[w.block(x, y, z)] === FluidKind.water || FLUID_KIND[below] === FluidKind.water
}

/** 一格是什么路（原版 WalkNodeEvaluator.getPathTypeFromState，只分这几样） */
function pathType(s: number): 'open' | 'blocked' | 'harm' | 'lava' | 'water' | 'odd' {
  const n = name(s)
  if (FLUID_KIND[s] === FluidKind.lava) return 'lava'
  if (DANGER.test(n)) return n === 'minecraft:powder_snow' ? 'odd' : 'harm'
  if (/_trapdoor$|^minecraft:(lily_pad|big_dripleaf|honey_block|cocoa|pointed_dripstone)$/.test(n)) return 'odd'
  if (/_leaves$/.test(n) || top(s) > 0.2) return 'blocked'
  return FLUID_KIND[s] === FluidKind.water ? 'water' : 'open'
}
/**
 * 踩得实的一格（v39，原版 getPathTypeStatic === WALKABLE）：这一格空着，脚下是实的，
 * 身边一圈没有会伤人的、没有水、没有岩浆。猫狗传送到主人身边只去这种地方
 */
export function groundSpot(w: PathWorld, x: number, y: number, z: number): boolean {
  if (pathType(w.block(x, y, z)) !== 'open') return false
  const below = pathType(w.block(x, y - 1, z))
  if (below !== 'blocked') return false
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (let k = -1; k <= 1; k++) if ((i || k) && /harm|lava|water/.test(pathType(w.block(x + i, y + j, z + k)))) return false
  return true
}

const inWater = (w: PathWorld, x: number, y: number, z: number) => FLUID_KIND[w.block(x, y, z)] === FluidKind.water

/** 什么地方站得住、过得去（v49） */
export interface Feet {
  standable(w: PathWorld, x: number, y: number, z: number, height: number): boolean
  passable(w: PathWorld, x: number, y: number, z: number): boolean
}
/**
 * 在岩浆上走的（v49，炽足兽，原版 StriderPathNavigation + 它自己的代价表）：脚踩在最上面那一格岩浆里就算站着；
 * 火、岩浆块随便踩，水一点都不碰
 */
const overLava = (w: PathWorld, x: number, y: number, z: number): boolean => {
  const s = w.block(x, y, z)
  if (FLUID_KIND[s] === FluidKind.water || (harmful(s) && !/fire$|magma_block$|lava$/.test(name(s)))) return false
  return top(s) <= 0.2 && top(w.block(x, y - 1, z)) <= 1
}
const crust = (w: PathWorld, x: number, y: number, z: number) => FLUID_KIND[w.block(x, y, z)] === FluidKind.lava && FLUID_KIND[w.block(x, y + 1, z)] !== FluidKind.lava
export const onLava: Feet = {
  passable: overLava,
  standable(w, x, y, z, height) {
    for (let i = 0; i < Math.ceil(height); i++) if (!overLava(w, x, y + i, z)) return false
    // 岩浆面上方那一格不算：站在上面，脚是在岩浆那一格里
    return crust(w, x, y, z) || (!crust(w, x, y - 1, z) && top(w.block(x, y - 1, z)) >= 0.5)
  }
}

/** 一步迈得过一格半的（v50，骆驼，原版 canWalkOverFences）：栅栏、墙上面也站得住 */
const overTall = (w: PathWorld, x: number, y: number, z: number): boolean => {
  const s = w.block(x, y, z)
  return !harmful(s) && FLUID_KIND[s] !== FluidKind.lava && top(s) <= 0.2
}
export const overFences: Feet = {
  passable: overTall,
  standable(w, x, y, z, height) {
    for (let i = 0; i < Math.ceil(height); i++) if (!overTall(w, x, y + i, z)) return false
    const below = w.block(x, y - 1, z)
    return !harmful(below) && (top(below) >= 0.5 || inWater(w, x, y, z) || inWater(w, x, y - 1, z))
  }
}

/** 从 from 走到 to（都是脚所在的格子）。maxNodes 限制搜索的格数；doors：会开门；close：离 to 几格就算到（v40） */
export function findPath(w: PathWorld, from: PathNode, to: PathNode, height: number, maxNodes = 600, { doors = false, close = 0, feet }: { doors?: boolean; close?: number; feet?: Feet } = {}): PathNode[] | null {
  const can = feet?.standable ?? ((w: PathWorld, x: number, y: number, z: number, h: number) => standable(w, x, y, z, h, doors))
  const pass = feet?.passable ?? passable
  const key = (n: PathNode) => `${n.x},${n.y},${n.z}`
  const h = (n: PathNode) => Math.abs(n.x - to.x) + Math.abs(n.y - to.y) + Math.abs(n.z - to.z)
  const open: { n: PathNode; g: number; f: number }[] = [{ n: from, g: 0, f: h(from) }]
  const came = new Map<string, PathNode | null>([[key(from), null]])
  const cost = new Map<string, number>([[key(from), 0]])
  let best = from
  let bestH = h(from)
  let visited = 0
  while (open.length && visited++ < maxNodes) {
    let bi = 0
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i
    const { n, g } = open.splice(bi, 1)[0]
    const hn = h(n)
    if (hn < bestH) {
      best = n
      bestH = hn
    }
    if (hn <= close) break
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1]
    ]) {
      const x = n.x + dx
      const z = n.z + dz
      let next: PathNode | null = null
      if (can(w, x, n.y, z, height)) next = { x, y: n.y, z }
      // 高一格：要跳，起跳的地方头顶也要空
      else if (can(w, x, n.y + 1, z, height) && pass(w, n.x, n.y + Math.ceil(height), n.z)) next = { x, y: n.y + 1, z }
      else if (pass(w, x, n.y, z))
        for (let d = 1; d <= 3; d++)
          if (can(w, x, n.y - d, z, height)) {
            next = { x, y: n.y - d, z }
            break
          } else if (!pass(w, x, n.y - d, z)) break
      if (!next) continue
      const k = key(next)
      const ng = g + 1 + (inWater(w, next.x, next.y, next.z) ? 8 : 0)
      if (ng >= (cost.get(k) ?? Infinity)) continue
      cost.set(k, ng)
      came.set(k, n)
      open.push({ n: next, g: ng, f: ng + h(next) })
    }
  }
  if (best === from) return null
  const path: PathNode[] = []
  for (let n: PathNode | null | undefined = best; n; n = came.get(key(n))) path.push(n)
  path.reverse()
  path.shift() // 起点就是脚下
  return path
}

/** 往离 from 远的那边挑个站得住的地方（原版 DefaultRandomPos.getPosAway）：左右各 90° 以内，试 10 次，挑最想去的 */
export function awayFrom(w: PathWorld & { random(): number }, pos: Vec3, height: number, from: Vec3, h: number, v: number, value: (x: number, y: number, z: number) => number): PathNode | null {
  let best: PathNode | null = null
  let score = -Infinity
  for (let i = 0; i < 10; i++) {
    const a = Math.atan2(pos.z - from.z, pos.x - from.x) + (2 * w.random() - 1) * (Math.PI / 2)
    const d = Math.sqrt(w.random()) * Math.SQRT2 * h
    const [dx, dz] = [Math.cos(a) * d, Math.sin(a) * d]
    if (Math.abs(dx) > h || Math.abs(dz) > h) continue
    const [x, z] = [Math.floor(pos.x + dx), Math.floor(pos.z + dz)]
    let y = Math.floor(pos.y) + v
    while (y > pos.y - v && !standable(w, x, y, z, height)) y--
    if (!standable(w, x, y, z, height) || FLUID_KIND[w.block(x, y, z)] !== FluidKind.none) continue
    const s = value(x, y, z)
    if (s > score) [best, score] = [{ x, y, z }, s]
  }
  return best
}
