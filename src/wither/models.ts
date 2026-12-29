import type { Cube, ModelDef, PartDef } from '../entity/models'

/**
 * 凋灵和它吐的头颅的模型（v41），照原版客户端的方块写，格式见 entity/models.ts。
 * 一根横着的肩、一条脊柱带三根肋骨、一条尾巴、三个头；护甲是同样的模型胀大半格再套一层。
 */
const RIB = 0.20420352
const TAIL = 0.83252203
/** 脊柱弯了 a 弧度，尾巴接在哪 */
export const tailAt = (a: number): [number, number, number] => [-2, 6.9 + Math.cos(a) * 10, -0.5 + Math.sin(a) * 10]

const parts = (g: number): PartDef[] => {
  const c = (...v: number[]): Cube => [...v, g] as unknown as Cube
  return [
    { name: 'shoulders', pivot: [0, 0, 0], cubes: [c(0, 16, -10, 3.9, -0.5, 20, 3, 3)] },
    { name: 'ribcage', pivot: [-2, 6.9, -0.5], rot: [RIB, 0, 0], cubes: [c(0, 22, 0, 0, 0, 3, 10, 3), ...[1.5, 4, 6.5].map((y) => c(24, 22, -4, y, 0.5, 11, 2, 2))] },
    { name: 'tail', pivot: tailAt(RIB), rot: [TAIL, 0, 0], cubes: [c(12, 22, 0, 0, 0, 3, 6, 3)] },
    { name: 'head', pivot: [0, 0, 0], cubes: [c(0, 0, -4, -4, -4, 8, 8, 8)] },
    { name: 'right_head', pivot: [-8, 4, 0], cubes: [c(32, 0, -4, -4, -4, 6, 6, 6)] },
    { name: 'left_head', pivot: [10, 4, 0], cubes: [c(32, 0, -4, -4, -4, 6, 6, 6)] }
  ]
}
export const WITHER_MODEL: ModelDef = { texture: 'entity/wither/wither', size: [64, 64], parts: parts(0) }
/** 刚叫出来、什么都伤不到的时候 */
export const WITHER_PALE: ModelDef = { ...WITHER_MODEL, texture: 'entity/wither/wither_invulnerable' }
export const WITHER_ARMOR: ModelDef = { texture: 'entity/wither/wither_armor', size: [64, 64], parts: parts(0.5) }

const skull = (texture: string): ModelDef => ({ texture, size: [64, 64], parts: [{ name: 'head', pivot: [0, 0, 0], cubes: [[0, 35, -4, -8, -4, 8, 8, 8]] }] })
export const WITHER_SKULL = skull(WITHER_MODEL.texture)
export const WITHER_SKULL_BLUE = skull(WITHER_PALE.texture)
