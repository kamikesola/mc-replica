import { AABB, type Vec3 } from '../control/physics'
import type { ItemStack } from '../items/items'
import { DIR_VEC, type Dir } from '../terrain/placement'

/**
 * 展示框（v36，原版 ItemFrame，1.21.4）：贴在一格的一面上，里面放一样东西，能转 8 个方向。
 * 挂在哪一格：(x, y, z) 是它自己占的那一格，face 是它朝哪，后面那一格是墙。
 */

export interface FrameSave {
  x: number
  y: number
  z: number
  face: Dir
  item?: ItemStack
  turn?: number
  glow?: boolean
}

export class ItemFrame {
  readonly kind = 'item_frame'
  item: ItemStack | null = null
  /** 转了几个 45° */
  turn = 0
  removed = false
  readonly box: AABB
  readonly pos: Vec3

  constructor(
    readonly x: number,
    readonly y: number,
    readonly z: number,
    readonly face: Dir,
    readonly glow = false
  ) {
    const [dx, dy, dz] = DIR_VEC[face]
    const c = { x: x + 0.5 - dx * 0.46875, y: y + 0.5 - dy * 0.46875, z: z + 0.5 - dz * 0.46875 }
    const half = (d: number) => (d ? 0.03125 : 0.375)
    this.box = new AABB(c.x - half(dx), c.y - half(dy), c.z - half(dz), c.x + half(dx), c.y + half(dy), c.z + half(dz))
    this.pos = c
  }

  /** 后面那一格 */
  get wall(): [number, number, number] {
    const [dx, dy, dz] = DIR_VEC[this.face]
    return [this.x - dx, this.y - dy, this.z - dz]
  }

  toJSON(): FrameSave {
    return { x: this.x, y: this.y, z: this.z, face: this.face, ...(this.item ? { item: this.item } : {}), ...(this.turn ? { turn: this.turn } : {}), ...(this.glow ? { glow: true } : {}) }
  }
  static load(s: FrameSave): ItemFrame {
    const f = new ItemFrame(s.x, s.y, s.z, s.face, !!s.glow)
    f.item = s.item ?? null
    f.turn = s.turn ?? 0
    return f
  }
}
