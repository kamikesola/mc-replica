import type { ModelDef, PartDef } from './models'

/**
 * 船、三叉戟、盾牌的模型（v38，原版 BoatModel、RaftModel、TridentModel、ShieldModel）。写法同 models.ts
 */
const HALF_PI = Math.PI / 2
const TILT = Math.PI / 16

const paddle = (left: boolean, u: number, v: number, y: number): PartDef => ({
  name: left ? 'left_paddle' : 'right_paddle',
  pivot: [3, y, left ? 9 : -9],
  rot: [0, left ? 0 : Math.PI, TILT],
  cubes: [
    [u, v, -1, 0, -5, 2, 2, 18],
    [u, v, left ? -1.001 : 0.001, -3, 8, 1, 6, 7]
  ]
})
/** 箱子在贴图的下半张（所以带箱子的船贴图是 128×128） */
const chest = (y: number): PartDef[] => [
  { name: 'chest_bottom', pivot: [-2, y, -6], rot: [0, -HALF_PI, 0], cubes: [[0, 76, 0, 0, 0, 12, 8, 12]] },
  { name: 'chest_lid', pivot: [-2, y - 4, -6], rot: [0, -HALF_PI, 0], cubes: [[0, 59, 0, 0, 0, 12, 4, 12]] },
  { name: 'chest_lock', pivot: [-1, y - 1, -1], rot: [0, -HALF_PI, 0], cubes: [[0, 59, 0, 0, 0, 2, 4, 1]] }
]

const HULL: PartDef[] = [
  { name: 'bottom', pivot: [0, 3, 1], rot: [HALF_PI, 0, 0], cubes: [[0, 0, -14, -9, -3, 28, 16, 3]] },
  { name: 'back', pivot: [-15, 4, 4], rot: [0, HALF_PI * 3, 0], cubes: [[0, 19, -13, -7, -1, 18, 6, 2]] },
  { name: 'front', pivot: [15, 4, 0], rot: [0, HALF_PI, 0], cubes: [[0, 27, -8, -7, -1, 16, 6, 2]] },
  { name: 'right', pivot: [0, 4, -9], rot: [0, Math.PI, 0], cubes: [[0, 35, -14, -7, -1, 28, 6, 2]] },
  { name: 'left', pivot: [0, 4, 9], cubes: [[0, 43, -14, -7, -1, 28, 6, 2]] },
  paddle(true, 62, 0, -5),
  paddle(false, 62, 20, -5)
]
const RAFT: PartDef[] = [
  { name: 'bottom', pivot: [0, -2.1, 1], rot: [1.5708, 0, 0], cubes: [[0, 0, -14, -11, -4, 28, 20, 4], [0, 0, -14, -9, -8, 28, 16, 4]] },
  paddle(true, 0, 24, -4),
  paddle(false, 40, 24, -4)
]

/** 哪一种船用哪个模型、哪张贴图 */
export function boatModel(kind: string): ModelDef {
  const loaded = kind.includes('_chest_')
  const wood = kind.replace(/_(chest_)?(boat|raft)$/, '')
  const raft = kind.endsWith('_raft')
  return {
    texture: `entity/${loaded ? 'chest_boat' : 'boat'}/${wood}`,
    size: [128, loaded ? 128 : 64],
    parts: [...(raft ? RAFT : HULL), ...(loaded ? chest(raft ? -10.1 : -5) : [])]
  }
}
/** 船舱里看不见水：在船帮那么高的地方盖一张看不见的盖子，水就画不到它后面 */
export const WATER_LID: ModelDef = { texture: 'entity/boat/lid', size: [128, 64], parts: [{ name: 'lid', pivot: [0, -3, 1], rot: [HALF_PI, 0, 0], cubes: [[0, 0, -14, -9, -3, 28, 16, 3]] }] }

export const TRIDENT_MODEL: ModelDef = {
  texture: 'entity/trident',
  size: [32, 32],
  parts: [
    { name: 'pole', pivot: [0, 0, 0], cubes: [[0, 6, -0.5, 2, -0.5, 1, 25, 1]] },
    { name: 'base', pivot: [0, 0, 0], cubes: [[4, 0, -1.5, 0, -0.5, 3, 2, 1]] },
    { name: 'left_spike', pivot: [0, 0, 0], cubes: [[4, 3, -2.5, -3, -0.5, 1, 4, 1]] },
    { name: 'middle_spike', pivot: [0, 0, 0], cubes: [[0, 0, -0.5, -4, -0.5, 1, 4, 1]] },
    { name: 'right_spike', pivot: [0, 0, 0], cubes: [[4, 3, 1.5, -3, -0.5, 1, 4, 1, 0, true]] }
  ]
}
export const SHIELD_MODEL: ModelDef = {
  texture: 'entity/shield_base_nopattern',
  size: [64, 64],
  parts: [
    { name: 'plate', pivot: [0, 0, 0], cubes: [[0, 0, -6, -11, -2, 12, 22, 1]] },
    { name: 'handle', pivot: [0, 0, 0], cubes: [[26, 0, -1, -3, -1, 2, 6, 6]] }
  ]
}
/** 激流转起来身上那一圈水 */
export const RIPTIDE_MODEL: ModelDef = { texture: 'entity/trident_riptide', size: [64, 64], parts: [{ name: 'box', pivot: [0, 0, 0], cubes: [[0, 0, -8, -16, -8, 16, 32, 16]] }] }
