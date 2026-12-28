import { collisionBoxes } from '../control/shapes'
import { BlockType, NAME_BY_STATE, parseState } from './blocks'
import { shuffle } from './worldgen/feature/vegetation'
import { LegacyRandomSource } from './worldgen/random/LegacyRandomSource'

/**
 * 末地折跃门（v35，原版 TheEndGatewayBlockEntity、EndGatewayFeature，1.21.4）。
 *
 * 每打死一次龙开一座，一共 20 座，绕着主岛 96 格一圈，开的顺序由世界种子打乱。
 * 第一次走进去才去找那边在哪：顺着这个方向走到 1024 格外，再前后挪到外面的岛上，
 * 在那个区块的角上 16 格以内，最高的地方上面 10 格放一座回来的门。那里什么都没有就现造一个小岛。
 * 人出来的时候站在那边的门 5 格以内最高的方块上。
 *
 * 和原版对过（tests/fixtures/dragon35.json 的 order、gate）。
 */

export type Cell = [x: number, y: number, z: number]
export const GATEWAY = parseState('minecraft:end_gateway')!
export const GATEWAYS = 20

/** 二十座门按什么顺序开（从最后一个开始拿） */
export const gatewayOrder = (seed: bigint): number[] => shuffle(Array.from({ length: GATEWAYS }, (_, i) => i), new LegacyRandomSource(seed))

/** 第 n 座在哪 */
export function gatewayAt(n: number): Cell {
  const a = 2 * (-Math.PI + 0.15707963267948966 * n)
  return [Math.floor(96 * Math.cos(a)), 75, Math.floor(96 * Math.sin(a))]
}

/** 一座门的方块：中间一格，上下用基岩夹成十字，别的清空 */
export function* gatewayCells(x: number, y: number, z: number): Generator<[...Cell, number]> {
  for (let dy = -2; dy <= 2; dy++)
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const mid = dx === 0 && dz === 0
        const rock = Math.abs(dy) === 2 ? mid : Math.abs(dy) === 1 && (dx === 0 || dz === 0)
        yield [x + dx, y + dy, z + dz, mid && dy === 0 ? GATEWAY : rock ? BlockType.bedrock : BlockType.air]
      }
}

/** 找地方要看的世界 */
export interface GatewayWorld {
  block(x: number, y: number, z: number): number
  /** 这个区块一个方块都没有 */
  empty(cx: number, cz: number): boolean
  minY: number
  /** 最高一格 */
  maxY: number
}

const FULL = new Map<number, boolean>()
/** 碰撞箱是一整格 */
const full = (s: number): boolean => {
  let v = FULL.get(s)
  if (v === undefined) {
    const b = collisionBoxes(s)
    FULL.set(s, (v = b.length === 1 && b[0].minX === 0 && b[0].minY === 0 && b[0].minZ === 0 && b[0].maxX === 1 && b[0].maxY === 1 && b[0].maxZ === 1))
  }
  return v
}

/** 周围 r 格里最高的整块方块；any = false：不算基岩，也不算正中间那一列。没有就是原来那一点 */
export function tallest(w: GatewayWorld, [x, y, z]: Cell, r: number, any: boolean): Cell {
  let best: Cell | null = null
  for (let dx = -r; dx <= r; dx++)
    for (let dz = -r; dz <= r; dz++) {
      if (dx === 0 && dz === 0 && !any) continue
      for (let q = w.maxY; q > (best ? best[1] : w.minY); q--) {
        const s = w.block(x + dx, q, z + dz)
        if (!full(s) || (!any && s === BlockType.bedrock)) continue
        best = [x + dx, q, z + dz]
        break
      }
    }
  return best ?? [x, y, z]
}

/** 从门里出来站在哪（脚下的格子） */
export function gatewayExit(w: GatewayWorld, [x, y, z]: Cell): Cell {
  const [a, b, c] = tallest(w, [x, y + 2, z], 5, false)
  return [a, b + 1, c]
}

/** 主岛的这座门通到哪：那边的门放在哪；island：那里什么都没有，要在这一点现造一个小岛 */
export function gatewayTarget(w: GatewayWorld, [x, , z]: Cell): { island: Cell | null; ground(): Cell } {
  const l = Math.sqrt(x * x + z * z) || 1
  const [ux, uz] = [x / l, z / l]
  let [px, pz] = [ux * 1024, uz * 1024]
  const nothing = () => w.empty(Math.floor(px / 16), Math.floor(pz / 16))
  for (let i = 16; !nothing() && i-- > 0; ) [px, pz] = [px + ux * -16, pz + uz * -16]
  for (let i = 16; nothing() && i-- > 0; ) [px, pz] = [px + ux * 16, pz + uz * 16]
  const [cx, cz] = [Math.floor(px / 16), Math.floor(pz / 16)]
  // 原版想挑这个区块里离原点最近的一块末地石，可是记下来的是循环自己用的那个会变的坐标，
  // 循环走完它停在最后一格。所以只要有一块合适的，用的就是区块的东南角
  const fits = (bx: number, y: number, bz: number) => NAME_BY_STATE[w.block(bx, y, bz)] === 'minecraft:end_stone' && !full(w.block(bx, y + 1, bz)) && !full(w.block(bx, y + 2, bz))
  let found = false
  for (let i = 0; i < 256 && !found; i++) for (let y = 30; y <= w.maxY && !found; y++) found = fits(cx * 16 + (i & 15), y, cz * 16 + (i >> 4))
  const best: Cell | null = found ? [cx * 16 + 15, 75, cz * 16 + 15] : null
  const island: Cell | null = best ? null : [Math.floor(px + 0.5), 75, Math.floor(pz + 0.5)]
  // 小岛造好以后再找最高的地方
  return { island, ground: () => tallest(w, best ?? island!, 16, true) }
}
