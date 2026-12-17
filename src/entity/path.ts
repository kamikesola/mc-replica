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

/** 方块的碰撞箱在这一格里的最高点（0 = 没有碰撞箱；栅栏、墙是 1.5） */
function top(s: number): number {
  let h = 0
  for (const b of collisionBoxes(s)) h = Math.max(h, b.maxY)
  return h
}

/** 这一格身体能不能待：没有碰撞箱（或者很薄），不危险，下面那格不是栅栏 / 墙（它们高出 0.5 格） */
function passable(w: PathWorld, x: number, y: number, z: number): boolean {
  const s = w.block(x, y, z)
  if (DANGER.test(name(s)) || FLUID_KIND[s] === FluidKind.lava) return false
  if (top(s) > 0.2) return false
  return top(w.block(x, y - 1, z)) <= 1
}

/** 站在 (x, y, z)：身体的格子都能待，脚下能踩（有碰撞箱）或者在水里 */
export function standable(w: PathWorld, x: number, y: number, z: number, height: number): boolean {
  for (let i = 0; i < Math.ceil(height); i++) if (!passable(w, x, y + i, z)) return false
  const below = w.block(x, y - 1, z)
  if (DANGER.test(name(below))) return false
  return top(below) >= 0.5 || FLUID_KIND[w.block(x, y, z)] === FluidKind.water || FLUID_KIND[below] === FluidKind.water
}

const inWater = (w: PathWorld, x: number, y: number, z: number) => FLUID_KIND[w.block(x, y, z)] === FluidKind.water

/** 从 from 走到 to（都是脚所在的格子）。maxNodes 限制搜索的格数 */
export function findPath(w: PathWorld, from: PathNode, to: PathNode, height: number, maxNodes = 600): PathNode[] | null {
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
    if (hn === 0) break
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1]
    ]) {
      const x = n.x + dx
      const z = n.z + dz
      let next: PathNode | null = null
      if (standable(w, x, n.y, z, height)) next = { x, y: n.y, z }
      // 高一格：要跳，起跳的地方头顶也要空
      else if (standable(w, x, n.y + 1, z, height) && passable(w, n.x, n.y + Math.ceil(height), n.z)) next = { x, y: n.y + 1, z }
      else if (passable(w, x, n.y, z))
        for (let d = 1; d <= 3; d++)
          if (standable(w, x, n.y - d, z, height)) {
            next = { x, y: n.y - d, z }
            break
          } else if (!passable(w, x, n.y - d, z)) break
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
