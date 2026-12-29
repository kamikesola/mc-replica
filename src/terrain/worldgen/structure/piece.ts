/**
 * 结构的一块（v29，原版 StructurePiece）。
 *
 * 结构（要塞、遗迹……）是一块一块拼起来的。每一块写在自己的坐标系里：x 向右、y 向上、z 朝前（从入口往里走），
 * 放进世界时按这一块的朝向转过去。所以同一段“造桥”的代码，四个方向都能用。
 *
 *   朝北  x → +x，z → −z     朝南  x → +x，z → +z（镜像，不是转 180°）
 *   朝西  x → +z，z → −x     朝东  x → +z，z → +x
 *
 * 原版的北、南是互为镜像的（mirror LEFT_RIGHT），东、西也是。方块的朝向（楼梯）要跟着转，见 turn()。
 *
 * 一块可能横跨好几个区块：每个区块只放落在自己 16×16 里的那一部分（box），邻居放邻居的。
 * 每个区块都从头跑一遍这一块的代码，出界的方块不放。
 */

import type { BlockEntity } from '../../../items/containers'

/** 包围盒，两头都包含（原版 BoundingBox） */
export interface Box {
  x0: number
  y0: number
  z0: number
  x1: number
  y1: number
  z1: number
}

export const intersects = (a: Box, b: Box): boolean => a.x1 >= b.x0 && a.x0 <= b.x1 && a.z1 >= b.z0 && a.z0 <= b.z1 && a.y1 >= b.y0 && a.y0 <= b.y1
export const inside = (b: Box, x: number, y: number, z: number): boolean => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && y >= b.y0 && y <= b.y1

export function around(boxes: Iterable<Box>): Box {
  const o: Box = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity }
  for (const b of boxes) {
    o.x0 = Math.min(o.x0, b.x0)
    o.y0 = Math.min(o.y0, b.y0)
    o.z0 = Math.min(o.z0, b.z0)
    o.x1 = Math.max(o.x1, b.x1)
    o.y1 = Math.max(o.y1, b.y1)
    o.z1 = Math.max(o.z1, b.z1)
  }
  return o
}

/** 水平方向。顺序和原版抽随机方向时一样（Direction.Plane.HORIZONTAL：北东南西） */
export type Facing = 'north' | 'east' | 'south' | 'west'
export const FACINGS: readonly Facing[] = ['north', 'east', 'south', 'west']

/**
 * 从 (x, y, z) 出发、朝 f 摆一块 w×h×d 的，入口往左 / 下 / 后挪 (ox, oy, oz)（原版 BoundingBox.orientBox）
 */
export function orientBox(x: number, y: number, z: number, ox: number, oy: number, oz: number, w: number, h: number, d: number, f: Facing): Box {
  const y0 = y + oy
  const y1 = y + h - 1 + oy
  switch (f) {
    case 'north':
      return { x0: x + ox, y0, z0: z - d + 1 + oz, x1: x + w - 1 + ox, y1, z1: z + oz }
    case 'south':
      return { x0: x + ox, y0, z0: z + oz, x1: x + w - 1 + ox, y1, z1: z + d - 1 + oz }
    case 'west':
      return { x0: x - d + 1 + oz, y0, z0: z + ox, x1: x + oz, y1, z1: z + w - 1 + ox }
    case 'east':
      return { x0: x + oz, y0, z0: z + ox, x1: x + d - 1 + oz, y1, z1: z + w - 1 + ox }
  }
}

/** 这一块里写的朝向，放进世界以后是哪边（原版 BlockState.mirror + rotate） */
export function turn(local: Facing, f: Facing): Facing {
  if (f === 'north') return local
  let i = FACINGS.indexOf(local)
  if (f !== 'east' && i % 2 === 0) i = (i + 2) % 4 // 朝南、朝西的先左右镜像：南北对调
  return FACINGS[f === 'south' ? i : (i + 1) % 4] // 朝东、朝西的再顺时针转 90°
}

/** 生成时顺便要记下来的：刷怪笼刷什么、箱子里是什么；v32：模板里别的方块实体、站着的生物 */
export interface StructureNotes {
  spawner(x: number, y: number, z: number, mob: string): void
  chest(x: number, y: number, z: number, table: string, seed: bigint): void
  block(x: number, y: number, z: number, be: BlockEntity): void
  mob(m: MadeMob): void
}

/** 结构里自带的生物（v32）：区块第一次生成时放下 */
export interface MadeMob {
  type: string
  x: number
  y: number
  z: number
  yaw: number
  /** 原版 NBT 里我们用得到的几项（HandItems、CannotHunt、Age……） */
  nbt: Record<string, unknown>
}

/** 结构往世界里写方块要用的：状态都是编号 */
export interface StructureLevel {
  minY: number
  get(x: number, y: number, z: number): number
  set(x: number, y: number, z: number, state: number): void
  /** 地面第一格空的有多高（原版 WORLD_SURFACE_WG）；沿着地面铺的零件要用（v40） */
  ground?(x: number, z: number): number
}

/** 在一块的坐标系里摆方块；出了 box 的不放 */
export class Pen {
  constructor(
    readonly level: StructureLevel,
    /** 这一次只放这个范围里的（一个区块） */
    readonly limit: Box,
    private readonly box: Box,
    readonly facing: Facing
  ) {}

  /** 这一块里的坐标 → 世界坐标 */
  at(x: number, y: number, z: number): [number, number, number] {
    const b = this.box
    switch (this.facing) {
      case 'north':
        return [b.x0 + x, b.y0 + y, b.z1 - z]
      case 'south':
        return [b.x0 + x, b.y0 + y, b.z0 + z]
      case 'west':
        return [b.x1 - z, b.y0 + y, b.z0 + x]
      case 'east':
        return [b.x0 + z, b.y0 + y, b.z0 + x]
    }
  }

  set(state: number, x: number, y: number, z: number): void {
    const [wx, wy, wz] = this.at(x, y, z)
    if (inside(this.limit, wx, wy, wz)) this.level.set(wx, wy, wz, state)
  }

  /** 填满一个长方体（两头都包含） */
  fill(state: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) this.set(state, x, y, z)
  }

  /** 从这一格往下打桩，碰到实的为止（原版 fillColumnDown）；through：哪些方块算“空的” */
  pillar(state: number, x: number, y: number, z: number, through: (s: number) => boolean): void {
    const [wx, wy, wz] = this.at(x, y, z)
    if (!inside(this.limit, wx, wy, wz)) return
    for (let k = wy; k > this.level.minY + 1 && through(this.level.get(wx, k, wz)); k--) this.level.set(wx, k, wz, state)
  }
}
