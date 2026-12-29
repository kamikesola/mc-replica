import { BLOCK_OF, NAME_BY_BLOCK, propOf } from '../terrain/blocks'
import type Chunk from '../terrain/chunk/Chunk'
import { professionAt } from './professions'

/**
 * 村民用得上的方块在哪（v40，原版 PoiManager）：床头、工作方块、钟。
 *
 * 村民要找 48 格以内的空床，一格一格翻方块太慢，所以区块来的时候先翻一遍记下来（看每段的调色板，没有这些方块的段直接跳过），
 * 之后方块改了跟着改。每一处有几个名额：床、工作方块 1 个，钟 32 个。占没占着跟着村民走：村民自己记着哪张床是他的（存档里也是），
 * 回来的时候再占上，这里不存。
 */

/** 是什么：床、钟，或者工作方块（写的是职业） */
export type PlaceKind = 'home' | 'meeting' | (string & {})

export interface Place {
  readonly x: number
  readonly y: number
  readonly z: number
  readonly kind: PlaceKind
  readonly max: number
  /** 还剩几个名额 */
  free: number
}
export interface Spot3 {
  x: number
  y: number
  z: number
}

let KINDS: (PlaceKind | null | undefined)[] = []
/** 这种方块状态是哪一类（多数是 null） */
export function placeKind(s: number): PlaceKind | null {
  const had = KINDS[s]
  if (had !== undefined) return had
  const name = NAME_BY_BLOCK[BLOCK_OF[s]] ?? ''
  const kind = /_bed$/.test(name) ? (propOf(s, 'part') === 'head' ? 'home' : null) : name === 'minecraft:bell' ? 'meeting' : professionAt(name)
  return (KINDS[s] = kind)
}
/** mod 加了职业以后 */
export const forgetKinds = (): void => void (KINDS = [])

const key = (cx: number, cz: number) => `${cx},${cz}`
export const placeKey = (p: Spot3): string => `${p.x},${p.y},${p.z}`
export const samePlace = (a: Spot3 | null | undefined, b: Spot3 | null | undefined): boolean => !!a && !!b && a.x === b.x && a.y === b.y && a.z === b.z
/** 离方块正中多远（的平方） */
export const toCenter2 = (p: Spot3, at: Spot3): number => (p.x + 0.5 - at.x) ** 2 + (p.y + 0.5 - at.y) ** 2 + (p.z + 0.5 - at.z) ** 2

export class Poi {
  private readonly chunks = new Map<string, Map<string, Place>>()

  /** 区块来了，翻一遍 */
  scan(c: Chunk): void {
    const found = new Map<string, Place>()
    c.sections.forEach((s, sy) => {
      const b = s.blocks
      // 调色板太大（直接模式）就只好都看；不然看看里面有没有
      if (b.palette.length && !b.palette.some((v) => placeKind(v) !== null)) return
      for (let i = 0; i < 4096; i++) {
        const k = placeKind(b.get(i))
        if (k) this.put(found, c.cx * 16 + (i & 15), c.minY + sy * 16 + (i >> 8), c.cz * 16 + ((i >> 4) & 15), k)
      }
    })
    this.chunks.set(key(c.cx, c.cz), found)
  }
  drop(cx: number, cz: number): void {
    this.chunks.delete(key(cx, cz))
  }
  clear(): void {
    this.chunks.clear()
  }
  /** 一格变了 */
  changed(x: number, y: number, z: number, old: number, now: number): void {
    const [a, b] = [placeKind(old), placeKind(now)]
    if (a === b) return
    const c = this.chunks.get(key(x >> 4, z >> 4))
    if (!c) return
    c.delete(placeKey({ x, y, z }))
    if (b) this.put(c, x, y, z, b)
  }
  private put(into: Map<string, Place>, x: number, y: number, z: number, kind: PlaceKind): void {
    const max = kind === 'meeting' ? 32 : 1
    into.set(placeKey({ x, y, z }), { x, y, z, kind, max, free: max })
  }

  /** 这一格是什么；那个区块不在是 undefined（不能当成没了） */
  at(p: Spot3): Place | null | undefined {
    const c = this.chunks.get(key(p.x >> 4, p.z >> 4))
    return c && (c.get(placeKey(p)) ?? null)
  }
  /** r 格以内的，近的在前（原版 findAllClosestFirstWithType：看方块坐标的距离，先圈方的再圈圆的） */
  near(at: Spot3, r: number, ok: (p: Place) => boolean = () => true): Place[] {
    const [bx, by, bz] = [Math.floor(at.x), Math.floor(at.y), Math.floor(at.z)]
    const d = (p: Place) => (p.x - bx) ** 2 + (p.y - by) ** 2 + (p.z - bz) ** 2
    const out: Place[] = []
    for (let cx = (bx - r) >> 4; cx <= (bx + r) >> 4; cx++)
      for (let cz = (bz - r) >> 4; cz <= (bz + r) >> 4; cz++) for (const p of this.chunks.get(key(cx, cz))?.values() ?? []) if (d(p) <= r * r && ok(p)) out.push(p)
    return out.sort((a, b) => d(a) - d(b))
  }

  /** 占一个名额；满了、没有这一处返回 false */
  take(p: Spot3): boolean {
    const q = this.at(p)
    if (!q || q.free <= 0) return false
    q.free--
    return true
  }
  give(p: Spot3): void {
    const q = this.at(p)
    if (q && q.free < q.max) q.free++
  }

  /**
   * 离村子几段（16 格一段）：有人占着的床、工作方块、钟所在的那一段是 0（原版 sectionsToVillage；这里只问“够不够近”）
   */
  closeToVillage(at: Spot3, sections: number): boolean {
    const [sx, sy, sz] = [Math.floor(at.x) >> 4, Math.floor(at.y) >> 4, Math.floor(at.z) >> 4]
    for (let cx = sx - sections; cx <= sx + sections; cx++)
      for (let cz = sz - sections; cz <= sz + sections; cz++) for (const p of this.chunks.get(key(cx, cz))?.values() ?? []) if (p.free < p.max && Math.abs((p.y >> 4) - sy) <= sections) return true
    return false
  }
  /** 在村子里（原版 isVillage） */
  inVillage(at: Spot3): boolean {
    return this.closeToVillage(at, 1)
  }

  get count(): number {
    let n = 0
    for (const c of this.chunks.values()) n += c.size
    return n
  }
}
