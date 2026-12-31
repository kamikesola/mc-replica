import { PET_MODELS, PET_SCALE } from './petModels'
import { FOLK_MODELS } from '../village/models'
import { WITHER_MODEL } from '../wither/models'
import { CAMEL } from './camelModel'
import { LLAMA } from './llamaModel'
import { OUTSIDERS } from '../village/outsiders'
import { STRIDER } from './mountModels'
import type { MobKind } from './types'

/**
 * 动物的模型（v11）：照原版客户端的 LayerDefinitions 写的方块（ModelPart 的 cube），
 * 单位是 1/16 格，y 朝下（原版模型空间），每个方块按原版的“盒子 UV”展开到贴图上。
 * 有原版贴图时（资源包里的 textures/entity/…）直接贴上去就对；没有的话 render.ts 按同样的 UV 画一张。
 *
 * 部件的 pivot 是旋转中心（PartPose.offset），rot 是 x、y、z 三个角（弧度，原版按 ZYX 的顺序转）。
 * cube：[u, v, x, y, z, 宽, 高, 深, 膨胀, 镜像]，u、v 是贴图上的起点（texOffs）。
 * 镜像（v11.1，原版 CubeListBuilder.mirror）：左手左脚用右边的那块贴图，左右翻过来（x 的两头对调）。
 */

export type Cube = [u: number, v: number, x: number, y: number, z: number, w: number, h: number, d: number, grow?: number, mirror?: boolean]

export interface PartDef {
  name: string
  /** v27：接在哪个部件上（女巫的帽子、鼻子跟着头转）；pivot 是相对它的 */
  parent?: string
  pivot: [number, number, number]
  rot?: [number, number, number]
  cubes: Cube[]
}

export interface ModelDef {
  texture: string
  size: [number, number]
  parts: PartDef[]
}

const HALF_PI = Math.PI / 2

/** 原版 QuadrupedModel.createBodyMesh 的四条腿：每条 4×legHeight×4，前后各一对 */
function legs(h: number, front: number, hind: number, x = 3, cube: Cube = [0, 16, -2, 0, -2, 4, h, 4]): PartDef[] {
  return [
    { name: 'right_hind_leg', pivot: [-x, 24 - h, hind], cubes: [cube] },
    { name: 'left_hind_leg', pivot: [x, 24 - h, hind], cubes: [cube] },
    { name: 'right_front_leg', pivot: [-x, 24 - h, front], cubes: [cube] },
    { name: 'left_front_leg', pivot: [x, 24 - h, front], cubes: [cube] }
  ]
}

/** 原版 HumanoidModel.createMesh：头（带一层大一圈的帽子）、身体、两只手、两条腿；左边的手脚是镜像的 */
function humanoid(texture: string, size: [number, number], thin: boolean): ModelDef {
  const arm: Cube = thin ? [40, 16, -1, -2, -1, 2, 12, 2] : [40, 16, -3, -2, -2, 4, 12, 4]
  const leftArm: Cube = thin ? [40, 16, -1, -2, -1, 2, 12, 2, 0, true] : [40, 16, -1, -2, -2, 4, 12, 4, 0, true]
  const leg: Cube = thin ? [0, 16, -1, 0, -1, 2, 12, 2] : [0, 16, -2, 0, -2, 4, 12, 4]
  return {
    texture,
    size,
    parts: [
      { name: 'head', pivot: [0, 0, 0], cubes: [[0, 0, -4, -8, -4, 8, 8, 8]] },
      { name: 'hat', pivot: [0, 0, 0], cubes: [[32, 0, -4, -8, -4, 8, 8, 8, 0.5]] },
      { name: 'body', pivot: [0, 0, 0], cubes: [[16, 16, -4, 0, -2, 8, 12, 4]] },
      { name: 'right_arm', pivot: [-5, 2, 0], cubes: [arm] },
      { name: 'left_arm', pivot: [5, 2, 0], cubes: [leftArm] },
      // 骷髅的腿离得远一点（原版 createDefaultSkeletonMesh：±2；僵尸 ±1.9）
      { name: 'right_leg', pivot: [thin ? -2 : -1.9, 12, 0], cubes: [leg] },
      { name: 'left_leg', pivot: [thin ? 2 : 1.9, 12, 0], cubes: [[leg[0], leg[1], leg[2], leg[3], leg[4], leg[5], leg[6], leg[7], 0, true]] }
    ]
  }
}

/** 原版 PiglinModel（v30）：猪灵的头（鼻子、两颗獠牙、两只耳朵），身子和玩家一样；外面那层是衣服（没有资源包时不画）。三种猪灵只是贴图不一样（v31） */
const piglin = (texture: string): ModelDef => ({
  texture,
  size: [64, 64],
  parts: [
    { name: 'head', pivot: [0, 0, 0], cubes: [[0, 0, -5, -8, -4, 10, 8, 8], [31, 1, -2, -4, -5, 4, 4, 1], [2, 4, 2, -2, -5, 1, 2, 1], [2, 0, -3, -2, -5, 1, 2, 1]] },
    { name: 'left_ear', parent: 'head', pivot: [4.5, -6, 0], rot: [0, 0, -Math.PI / 6], cubes: [[51, 6, 0, 0, -2, 1, 5, 4]] },
    { name: 'right_ear', parent: 'head', pivot: [-4.5, -6, 0], rot: [0, 0, Math.PI / 6], cubes: [[39, 6, -1, 0, -2, 1, 5, 4]] },
    { name: 'body', pivot: [0, 0, 0], cubes: [[16, 16, -4, 0, -2, 8, 12, 4]] },
    { name: 'jacket', parent: 'body', pivot: [0, 0, 0], cubes: [[16, 32, -4, 0, -2, 8, 12, 4, 0.25]] },
    { name: 'right_arm', pivot: [-5, 2, 0], cubes: [[40, 16, -3, -2, -2, 4, 12, 4]] },
    { name: 'right_sleeve', parent: 'right_arm', pivot: [0, 0, 0], cubes: [[40, 32, -3, -2, -2, 4, 12, 4, 0.25]] },
    { name: 'left_arm', pivot: [5, 2, 0], cubes: [[32, 48, -1, -2, -2, 4, 12, 4]] },
    { name: 'left_sleeve', parent: 'left_arm', pivot: [0, 0, 0], cubes: [[48, 48, -1, -2, -2, 4, 12, 4, 0.25]] },
    { name: 'right_leg', pivot: [-1.9, 12, 0], cubes: [[0, 16, -2, 0, -2, 4, 12, 4]] },
    { name: 'right_pants', parent: 'right_leg', pivot: [0, 0, 0], cubes: [[0, 32, -2, 0, -2, 4, 12, 4, 0.25]] },
    { name: 'left_leg', pivot: [1.9, 12, 0], cubes: [[16, 48, -2, 0, -2, 4, 12, 4]] },
    { name: 'left_pants', parent: 'left_leg', pivot: [0, 0, 0], cubes: [[0, 48, -2, 0, -2, 4, 12, 4, 0.25]] }
  ]
})

const Q = Math.PI / 4
const E = Math.PI / 8
/** 原版 SpiderModel：8 条腿，每条 16×2×2，右边朝 -x 伸、左边朝 +x 伸（镜像），初始角度按位置张开 */
function spiderLeg(name: string, x: number, z: number, rz: number, ry: number): PartDef {
  const right = x < 0
  return { name, pivot: [x, 15, z], rot: [0, ry, rz], cubes: [right ? [18, 0, -15, -1, -1, 16, 2, 2] : [18, 0, -1, -1, -1, 16, 2, 2, 0, true]] }
}

/** 低着头的角度 */
export const HOGLIN_HEAD = 0.87266463
const hoglin = (texture: string): ModelDef => ({
  texture,
  size: [128, 64],
  parts: [
    { name: 'body', pivot: [0, 7, 0], cubes: [[1, 1, -8, -7, -13, 16, 14, 26]] },
    { name: 'mane', parent: 'body', pivot: [0, -14, -5], cubes: [[90, 33, 0, 0, -9, 0, 10, 19, 0.001]] },
    { name: 'head', pivot: [0, 2, -12], rot: [HOGLIN_HEAD, 0, 0], cubes: [[61, 1, -7, -3, -19, 14, 6, 19]] },
    { name: 'right_ear', parent: 'head', pivot: [-6, -2, -3], rot: [0, 0, -0.6981317], cubes: [[1, 1, -6, -1, -2, 6, 1, 4]] },
    { name: 'left_ear', parent: 'head', pivot: [6, -2, -3], rot: [0, 0, 0.6981317], cubes: [[1, 6, 0, -1, -2, 6, 1, 4]] },
    { name: 'right_horn', parent: 'head', pivot: [-7, 2, -12], cubes: [[10, 13, -1, -11, -1, 2, 11, 2]] },
    { name: 'left_horn', parent: 'head', pivot: [7, 2, -12], cubes: [[1, 13, -1, -11, -1, 2, 11, 2]] },
    { name: 'right_front_leg', pivot: [-4, 10, -8.5], cubes: [[66, 42, -3, 0, -3, 6, 14, 6]] },
    { name: 'left_front_leg', pivot: [4, 10, -8.5], cubes: [[41, 42, -3, 0, -3, 6, 14, 6]] },
    { name: 'right_hind_leg', pivot: [-5, 13, 10], cubes: [[21, 45, -2.5, 0, -2.5, 5, 11, 5]] },
    { name: 'left_hind_leg', pivot: [5, 13, 10], cubes: [[0, 45, -2.5, 0, -2.5, 5, 11, 5]] }
  ]
})

/** 蠹虫的 7 节：宽、高、长、贴图位置（v34） */
const SILVERFISH = [[3, 2, 2, 0, 0], [4, 3, 2, 0, 4], [6, 4, 3, 0, 9], [3, 3, 3, 0, 16], [2, 2, 3, 0, 22], [2, 1, 2, 11, 18], [1, 1, 2, 13, 4]] as const
/** 第 i 节的中间在哪：一节挨着一节往后排 */
const silverfishZ = (i: number): number => {
  let z = -3.5
  for (let k = 0; k < i; k++) z += (SILVERFISH[k][2] + SILVERFISH[k + 1][2]) / 2
  return z
}

export const MODELS: Record<MobKind, ModelDef> = {
  ...PET_MODELS, // v39
  strider: STRIDER, // v49
  camel: CAMEL, // v50
  llama: LLAMA, // v51
  trader_llama: LLAMA,
  ...OUTSIDERS,
  ...FOLK_MODELS, // v40
  wither: WITHER_MODEL, // v41
  // 原版 PigModel：腿高 6，头上多一个鼻子
  pig: {
    texture: 'entity/pig/pig',
    size: [64, 64],
    parts: [
      { name: 'head', pivot: [0, 12, -6], cubes: [[0, 0, -4, -4, -8, 8, 8, 8], [16, 16, -2, 0, -9, 4, 3, 1]] },
      { name: 'body', pivot: [0, 11, 2], rot: [HALF_PI, 0, 0], cubes: [[28, 8, -5, -10, -7, 10, 16, 8]] },
      ...legs(6, -5, 7)
    ]
  },
  // 原版 CowModel（1.21.4，还没有牛的变种）：头带两只角，身体下面有乳房
  cow: {
    texture: 'entity/cow/cow',
    size: [64, 32],
    parts: [
      { name: 'head', pivot: [0, 4, -8], cubes: [[0, 0, -4, -4, -6, 8, 8, 6], [22, 0, -5, -5, -4, 1, 3, 1], [22, 0, 4, -5, -4, 1, 3, 1]] },
      { name: 'body', pivot: [0, 5, 2], rot: [HALF_PI, 0, 0], cubes: [[18, 4, -6, -10, -7, 12, 18, 10], [52, 0, -2, 2, -8, 4, 6, 1]] },
      ...legs(12, -6, 7, 4)
    ]
  },
  // 原版 SheepModel：剪过毛的样子（身体是皮），毛在 SHEEP_FUR 里另画一层
  sheep: {
    texture: 'entity/sheep/sheep',
    size: [64, 32],
    parts: [
      { name: 'head', pivot: [0, 6, -8], cubes: [[0, 0, -3, -4, -6, 6, 6, 8]] },
      { name: 'body', pivot: [0, 5, 2], rot: [HALF_PI, 0, 0], cubes: [[28, 8, -4, -10, -7, 8, 16, 6]] },
      ...legs(12, -5, 7)
    ]
  },
  // 原版 ChickenModel：头、嘴、肉垂各是一个部件（一起转），两条腿，两只翅膀
  chicken: {
    texture: 'entity/chicken',
    size: [64, 32],
    parts: [
      { name: 'head', pivot: [0, 15, -4], cubes: [[0, 0, -2, -6, -2, 4, 6, 3]] },
      { name: 'beak', pivot: [0, 15, -4], cubes: [[14, 0, -2, -4, -4, 4, 2, 2]] },
      { name: 'red_thing', pivot: [0, 15, -4], cubes: [[14, 4, -1, -2, -3, 2, 2, 2]] },
      { name: 'body', pivot: [0, 16, 0], rot: [HALF_PI, 0, 0], cubes: [[0, 9, -3, -4, -3, 6, 8, 6]] },
      { name: 'right_leg', pivot: [-2, 19, 1], cubes: [[26, 0, -1, 0, -3, 3, 5, 3]] },
      { name: 'left_leg', pivot: [1, 19, 1], cubes: [[26, 0, -1, 0, -3, 3, 5, 3]] },
      { name: 'right_wing', pivot: [-4, 13, 0], cubes: [[24, 13, 0, 0, -3, 1, 4, 6]] },
      { name: 'left_wing', pivot: [4, 13, 0], cubes: [[24, 13, -1, 0, -3, 1, 4, 6]] }
    ]
  },
  // v11.1 怪物
  // 原版 ZombieModel：就是 HumanoidModel，贴图 64×64
  zombie: humanoid('entity/zombie/zombie', [64, 64], false),
  // 原版 SkeletonModel：手脚细（2×12×2），贴图 64×32
  skeleton: humanoid('entity/skeleton/skeleton', [64, 32], true),
  // 原版 CreeperModel：头、身体，四条短腿（4×6×4）
  creeper: {
    texture: 'entity/creeper/creeper',
    size: [64, 32],
    parts: [
      { name: 'head', pivot: [0, 6, 0], cubes: [[0, 0, -4, -8, -4, 8, 8, 8]] },
      { name: 'body', pivot: [0, 6, 0], cubes: [[16, 16, -4, 0, -2, 8, 12, 4]] },
      { name: 'right_hind_leg', pivot: [-2, 18, 4], cubes: [[0, 16, -2, 0, -2, 4, 6, 4]] },
      { name: 'left_hind_leg', pivot: [2, 18, 4], cubes: [[0, 16, -2, 0, -2, 4, 6, 4]] },
      { name: 'right_front_leg', pivot: [-2, 18, -4], cubes: [[0, 16, -2, 0, -2, 4, 6, 4]] },
      { name: 'left_front_leg', pivot: [2, 18, -4], cubes: [[0, 16, -2, 0, -2, 4, 6, 4]] }
    ]
  },
  // 原版 SpiderModel：头、小的前身、大的后身、8 条腿
  spider: {
    texture: 'entity/spider/spider',
    size: [64, 32],
    parts: [
      { name: 'head', pivot: [0, 15, -3], cubes: [[32, 4, -4, -4, -8, 8, 8, 8]] },
      { name: 'body0', pivot: [0, 15, 0], cubes: [[0, 0, -3, -3, -3, 6, 6, 6]] },
      { name: 'body1', pivot: [0, 15, 9], cubes: [[0, 12, -5, -4, -6, 10, 8, 12]] },
      spiderLeg('right_hind_leg', -4, 2, -Q, Q),
      spiderLeg('left_hind_leg', 4, 2, Q, -Q),
      spiderLeg('right_middle_hind_leg', -4, 1, -Q * 0.74, E),
      spiderLeg('left_middle_hind_leg', 4, 1, Q * 0.74, -E),
      spiderLeg('right_middle_front_leg', -4, 0, -Q * 0.74, -E),
      spiderLeg('left_middle_front_leg', 4, 0, Q * 0.74, E),
      spiderLeg('right_front_leg', -4, -1, -Q, -Q),
      spiderLeg('left_front_leg', 4, -1, Q, Q)
    ]
  },
  // v27：原版 SlimeModel 里面那一层：小一圈的身体、两只眼睛、嘴。外面的胶在 SLIME_OUTER
  slime: {
    texture: 'entity/slime/slime',
    size: [64, 32],
    parts: [
      { name: 'cube', pivot: [0, 0, 0], cubes: [[0, 16, -3, 17, -3, 6, 6, 6]] },
      { name: 'right_eye', pivot: [0, 0, 0], cubes: [[32, 0, -3.25, 18, -3.5, 2, 2, 2]] },
      { name: 'left_eye', pivot: [0, 0, 0], cubes: [[32, 4, 1.25, 18, -3.5, 2, 2, 2]] },
      { name: 'mouth', pivot: [0, 0, 0], cubes: [[32, 8, 0, 21, -3.5, 1, 1, 1]] }
    ]
  },
  // v27：原版 WitchModel：村民的身体（头、袍子、抱在胸前的手、两条腿），大鼻子上一颗痣，四节越来越歪的帽子
  witch: {
    texture: 'entity/witch',
    size: [64, 128],
    parts: [
      { name: 'head', pivot: [0, 0, 0], cubes: [[0, 0, -4, -10, -4, 8, 10, 8]] },
      { name: 'brim', parent: 'head', pivot: [-5, -10.03125, -5], cubes: [[0, 64, 0, 0, 0, 10, 2, 10]] },
      { name: 'brim2', parent: 'brim', pivot: [1.75, -4, 2], rot: [-0.05235988, 0, 0.02617994], cubes: [[0, 76, 0, 0, 0, 7, 4, 7]] },
      { name: 'brim3', parent: 'brim2', pivot: [1.75, -4, 2], rot: [-0.10471976, 0, 0.05235988], cubes: [[0, 87, 0, 0, 0, 4, 4, 4]] },
      { name: 'brim4', parent: 'brim3', pivot: [1.75, -2, 2], rot: [-0.20943952, 0, 0.10471976], cubes: [[0, 95, 0, 0, 0, 1, 2, 1, 0.25]] },
      { name: 'nose', parent: 'head', pivot: [0, -2, 0], cubes: [[24, 0, -1, -1, -6, 2, 4, 2]] },
      { name: 'mole', parent: 'nose', pivot: [0, -2, 0], cubes: [[0, 0, 0, 3, -6.75, 1, 1, 1, -0.25]] },
      { name: 'body', pivot: [0, 0, 0], cubes: [[16, 20, -4, 0, -3, 8, 12, 6], [0, 38, -4, 0, -3, 8, 20, 6, 0.5]] },
      { name: 'arms', pivot: [0, 3, -1], rot: [-0.75, 0, 0], cubes: [[44, 22, -8, -2, -2, 4, 8, 4], [44, 22, 4, -2, -2, 4, 8, 4, 0, true], [40, 38, -4, 2, -2, 8, 4, 4]] },
      { name: 'right_leg', pivot: [-2, 12, 0], cubes: [[0, 22, -2, 0, -2, 4, 12, 4]] },
      { name: 'left_leg', pivot: [2, 12, 0], cubes: [[0, 22, -2, 0, -2, 4, 12, 4, 0, true]] }
    ]
  },
  // v27：原版 EndermanModel：很长的手脚；头分两层，张嘴的时候外面那层往上抬
  enderman: {
    texture: 'entity/enderman/enderman',
    size: [64, 32],
    parts: [
      { name: 'head', pivot: [0, -13, 0], cubes: [[0, 0, -4, -8, -4, 8, 8, 8]] },
      { name: 'jaw', parent: 'head', pivot: [0, 0, 0], cubes: [[0, 16, -4, -8, -4, 8, 8, 8, -0.5]] },
      { name: 'body', pivot: [0, -14, 0], cubes: [[32, 16, -4, 0, -2, 8, 12, 4]] },
      { name: 'right_arm', pivot: [-5, -12, 0], cubes: [[56, 0, -1, -2, -1, 2, 30, 2]] },
      { name: 'left_arm', pivot: [5, -12, 0], cubes: [[56, 0, -1, -2, -1, 2, 30, 2, 0, true]] },
      { name: 'right_leg', pivot: [-2, -5, 0], cubes: [[56, 0, -1, 0, -1, 2, 30, 2]] },
      { name: 'left_leg', pivot: [2, -5, 0], cubes: [[56, 0, -1, 0, -1, 2, 30, 2, 0, true]] }
    ]
  },
  // v29：原版 BlazeModel：一个头，12 根烟杆绕着转（在哪由 render.ts 每帧算）
  blaze: {
    texture: 'entity/blaze',
    size: [64, 32],
    parts: [
      { name: 'head', pivot: [0, 0, 0], cubes: [[0, 0, -4, -4, -4, 8, 8, 8]] },
      ...Array.from({ length: 12 }, (_, i): PartDef => ({ name: `rod${i}`, pivot: [0, 0, 0], cubes: [[0, 16, 0, 0, 0, 2, 8, 2]] }))
    ]
  },
  zombified_piglin: piglin('entity/piglin/zombified_piglin'),
  piglin: piglin('entity/piglin/piglin'),
  piglin_brute: piglin('entity/piglin/piglin_brute'),
  // v31：原版 HoglinModel：背上一片鬃毛，头往下低着，两只耳朵、两根獠牙；前腿比后腿粗
  hoglin: hoglin('entity/hoglin/hoglin'),
  zoglin: hoglin('entity/hoglin/zoglin'),
  // v34：原版 SilverfishModel：7 节身子排成一排，背上三片刺；爬的时候一节一节地扭（render.ts）
  silverfish: {
    texture: 'entity/silverfish',
    size: [64, 32],
    parts: [
      ...SILVERFISH.map(([w, h, d, u, v], i): PartDef => ({ name: `segment${i}`, pivot: [0, 24 - h, silverfishZ(i)], cubes: [[u, v, -w / 2, 0, -d / 2, w, h, d]] })),
      { name: 'layer0', pivot: [0, 16, silverfishZ(2)], cubes: [[20, 0, -5, 0, -1.5, 10, 8, 3]] },
      { name: 'layer1', pivot: [0, 20, silverfishZ(4)], cubes: [[20, 11, -3, 0, -1.5, 6, 4, 3]] },
      { name: 'layer2', pivot: [0, 19, silverfishZ(1)], cubes: [[20, 18, -3, 0, -1, 6, 5, 2]] }
    ]
  },
  // v36：原版 ShulkerModel：盖子、底座、里面的头。贴墙、开盖在 render.ts
  shulker: {
    texture: 'entity/shulker/shulker',
    size: [64, 64],
    parts: [
      { name: 'lid', pivot: [0, 24, 0], cubes: [[0, 0, -8, -16, -8, 16, 12, 16]] },
      { name: 'base', pivot: [0, 24, 0], cubes: [[0, 28, -8, -8, -8, 16, 8, 16]] },
      { name: 'head', pivot: [0, 12, 0], cubes: [[0, 52, -3, 0, -3, 6, 6, 6]] }
    ]
  },
  // v30：和骷髅一个模型，画的时候大 1.2 倍
  wither_skeleton: humanoid('entity/skeleton/wither_skeleton', [64, 32], true),
  // v30：原版 LavaSlimeModel：8 片叠在一起，跳起来一片片分开，露出里面的芯
  magma_cube: {
    texture: 'entity/slime/magmacube',
    size: [64, 32],
    parts: [
      ...Array.from({ length: 8 }, (_, i): PartDef => ({ name: `cube${i}`, pivot: [0, 0, 0], cubes: [[i === 2 || i === 3 ? 24 : 0, i === 2 ? 10 : i === 3 ? 19 : i, -4, 16 + i, -4, 8, 1, 8]] })),
      { name: 'inside', pivot: [0, 0, 0], cubes: [[0, 16, -2, 18, -2, 4, 4, 4]] }
    ]
  },
  // v30：原版 GhastModel：大方块身子，9 条长短不一的触手（长度是用种子 1660 抽的，写死在这里）。画的时候大 4.5 倍
  ghast: {
    texture: 'entity/ghast/ghast',
    size: [64, 32],
    parts: [
      { name: 'body', pivot: [0, 17.6, 0], cubes: [[0, 0, -8, -8, -8, 16, 16, 16]] },
      ...[8, 13, 9, 11, 11, 10, 12, 9, 12].map((len, i): PartDef => {
        const row = Math.floor(i / 3)
        return { name: `tentacle${i}`, pivot: [(((i % 3) - (row % 2) * 0.5 + 0.25) / 2) * 10 - 5, 24.6, (row / 2) * 10 - 5], cubes: [[0, 0, -1, 0, -1, 2, len, 2]] }
      })
    ]
  }
}

/** 染过色的潜影贝（v36）：16 是没染的 */
export const SHULKER_COLORED: ModelDef[] = [...'white orange magenta light_blue yellow lime pink gray light_gray cyan purple blue brown green red black'.split(' ').map((c) => ({ ...MODELS.shulker, texture: `entity/shulker/shulker_${c}` })), MODELS.shulker]

/** 潜影贝的导弹（v36，原版 ShulkerBulletModel）：三块互相穿过的薄片 */
export const SHULKER_BULLET: ModelDef = {
  texture: 'entity/shulker/spark',
  size: [64, 32],
  parts: [{ name: 'main', pivot: [0, 0, 0], cubes: [[0, 0, -4, -4, -1, 8, 8, 2], [0, 10, -1, -4, -4, 2, 8, 8], [20, 0, -4, -1, -4, 8, 2, 8]] }]
}

/** 鞘翅（v36，原版 ElytraModel）：右边那片是左边的镜像 */
export const ELYTRA_MODEL: ModelDef = {
  texture: 'entity/equipment/wings/elytra',
  size: [64, 32],
  parts: [
    { name: 'left_wing', pivot: [5, 0, 0], rot: [0.2617994, 0, -0.2617994], cubes: [[22, 0, -10, 0, 0, 10, 20, 2, 1]] },
    { name: 'right_wing', pivot: [-5, 0, 0], rot: [0.2617994, 0, 0.2617994], cubes: [[22, 0, 0, 0, 0, 10, 20, 2, 1, true]] }
  ]
}

/** 恶魂蓄力、开火时换的脸（v30） */
export const GHAST_SHOOTING: ModelDef = { ...MODELS.ghast, texture: 'entity/ghast/ghast_shooting' }

/**
 * 穿在身上的盔甲（v31，原版 HumanoidArmorModel）：和身子一样的方块往外鼓。护腿在里层（0.5），别的在外层（1），两张贴图。
 * 顺序和装备栏一样：脚、腿、胸、头
 */
export const ARMOR_LAYERS: { inner: boolean; parts: PartDef[] }[] = (() => {
  const g = (inner: boolean) => (inner ? 0.5 : 1)
  const leg = (left: boolean, i: boolean): PartDef => ({ name: left ? 'left_leg' : 'right_leg', pivot: [0, 0, 0], cubes: [[0, 16, -2, 0, -2, 4, 12, 4, g(i) - 0.1, left]] })
  const body = (i: boolean): PartDef => ({ name: 'body', pivot: [0, 0, 0], cubes: [[16, 16, -4, 0, -2, 8, 12, 4, g(i)]] })
  const arm = (left: boolean): PartDef => ({ name: left ? 'left_arm' : 'right_arm', pivot: [0, 0, 0], cubes: [[40, 16, left ? -1 : -3, -2, -2, 4, 12, 4, 1, left]] })
  return [
    { inner: false, parts: [leg(false, false), leg(true, false)] },
    { inner: true, parts: [body(true), leg(false, true), leg(true, true)] },
    { inner: false, parts: [body(false), arm(false), arm(true)] },
    { inner: false, parts: [{ name: 'head', pivot: [0, 0, 0], cubes: [[0, 0, -4, -8, -4, 8, 8, 8, 1.1]] }] } // 猪灵的头宽 10 格，套 1 格的话正好贴在一起，会闪
  ]
})()

/**
 * 玩家（v33，原版 PlayerModel，手臂宽 4 格的那种）：里面一层身体，外面一层大一圈的衣服，贴图 64×64。
 * 和僵尸不一样，左手左脚有自己的贴图，不用镜像
 */
export const PLAYER_MODEL: ModelDef = {
  texture: 'entity/player/skin',
  size: [64, 64],
  parts: [
    { name: 'head', pivot: [0, 0, 0], cubes: [[0, 0, -4, -8, -4, 8, 8, 8]] },
    { name: 'hat', parent: 'head', pivot: [0, 0, 0], cubes: [[32, 0, -4, -8, -4, 8, 8, 8, 0.5]] },
    { name: 'body', pivot: [0, 0, 0], cubes: [[16, 16, -4, 0, -2, 8, 12, 4]] },
    { name: 'jacket', parent: 'body', pivot: [0, 0, 0], cubes: [[16, 32, -4, 0, -2, 8, 12, 4, 0.25]] },
    { name: 'right_arm', pivot: [-5, 2, 0], cubes: [[40, 16, -3, -2, -2, 4, 12, 4]] },
    { name: 'right_sleeve', parent: 'right_arm', pivot: [0, 0, 0], cubes: [[40, 32, -3, -2, -2, 4, 12, 4, 0.25]] },
    { name: 'left_arm', pivot: [5, 2, 0], cubes: [[32, 48, -1, -2, -2, 4, 12, 4]] },
    { name: 'left_sleeve', parent: 'left_arm', pivot: [0, 0, 0], cubes: [[48, 48, -1, -2, -2, 4, 12, 4, 0.25]] },
    { name: 'right_leg', pivot: [-1.9, 12, 0], cubes: [[0, 16, -2, 0, -2, 4, 12, 4]] },
    { name: 'right_pants', parent: 'right_leg', pivot: [0, 0, 0], cubes: [[0, 32, -2, 0, -2, 4, 12, 4, 0.25]] },
    { name: 'left_leg', pivot: [1.9, 12, 0], cubes: [[16, 48, -2, 0, -2, 4, 12, 4]] },
    { name: 'left_pants', parent: 'left_leg', pivot: [0, 0, 0], cubes: [[0, 48, -2, 0, -2, 4, 12, 4, 0.25]] }
  ]
}

/** 画的时候放大多少（v30，原版 WitherSkeletonRenderer 1.2、GhastModel 4.5）；碰撞箱在 entities.json 里，本来就是大的 */
export const MODEL_SCALE: Partial<Record<MobKind, number>> = { wither_skeleton: 1.2, ghast: 4.5, villager: 0.9375, wandering_trader: 0.9375, ...PET_SCALE }

/**
 * 烈焰人的 12 根烟杆在哪（v29，原版 BlazeModel.setupAnim），单位 1/16 格。
 * 三圈，每圈 4 根：上面一圈半径 9、转得最快；中间半径 7，反着转；下面半径 5。上下还一浮一浮的
 */
export function blazeRod(i: number, age: number): [number, number, number] {
  const ring = i >> 2
  const a = [age * Math.PI * -0.1, Math.PI / 4 + age * Math.PI * 0.03, 0.47123894 + age * Math.PI * -0.05][ring] + (i & 3) * HALF_PI
  const r = [9, 7, 5][ring]
  const y = ring === 2 ? 11 + Math.cos((i * 1.5 + age) * 0.5) : (ring === 0 ? -2 : 2) + Math.cos((i * 2 + age) * 0.25)
  return [Math.cos(a) * r, y, Math.sin(a) * r]
}

/** 史莱姆外面那层半透明的胶（v27，原版 SlimeOuterLayer） */
export const SLIME_OUTER: ModelDef = { ...MODELS.slime, parts: [{ name: 'outer', pivot: [0, 0, 0], cubes: [[0, 0, -4, 16, -4, 8, 8, 8]] }] }

/** 末影人的眼睛（v27，原版 EnderEyesLayer），和蜘蛛的一样自己发光 */
export const ENDERMAN_EYES: ModelDef = { ...MODELS.enderman, texture: 'entity/enderman/enderman_eyes', parts: [MODELS.enderman.parts[0]] }

/** 蜘蛛的眼睛（原版 SpiderEyesLayer）：同一个模型，贴 spider_eyes，不受光照影响（晚上也亮） */
export const SPIDER_EYES: ModelDef = { ...MODELS.spider, texture: 'entity/spider_eyes' }

/** 原版 SheepFurModel：比身体大一圈的毛（头 0.6、身体 1.75、腿 0.5 的膨胀），按羊的颜色染色 */
export const SHEEP_FUR: ModelDef = {
  texture: 'entity/sheep/sheep_fur',
  size: [64, 32],
  parts: [
    { name: 'head', pivot: [0, 6, -8], cubes: [[0, 0, -3, -4, -4, 6, 6, 6, 0.6]] },
    { name: 'body', pivot: [0, 5, 2], rot: [HALF_PI, 0, 0], cubes: [[28, 8, -4, -10, -7, 8, 16, 6, 1.75]] },
    ...legs(12, -5, 7, 3, [0, 16, -2, 0, -2, 4, 6, 4, 0.5])
  ]
}

/** 闪电苦力怕身上那层（v20，原版 CreeperPowerLayer）：同一个模型往外鼓 2 像素，贴图一直在滚 */
export const CREEPER_ARMOR: ModelDef = {
  ...MODELS.creeper,
  texture: 'entity/creeper/creeper_armor',
  parts: MODELS.creeper.parts.map((p) => ({ ...p, cubes: p.cubes.map((c) => [...c.slice(0, 8), 2] as unknown as typeof c) }))
}

/**
 * 矿车（v25，原版 MinecartModel）：底板放平（绕 x 转 90°），四面板子各转一个朝向。
 * 每块板厚 2，外面那圈 20×16，板高 8
 */
export const MINECART: ModelDef = {
  texture: 'entity/minecart',
  size: [64, 32],
  parts: [
    { name: 'bottom', pivot: [0, 4, 0], rot: [HALF_PI, 0, 0], cubes: [[0, 10, -10, -8, -1, 20, 16, 2]] },
    { name: 'front', pivot: [-9, 4, 0], rot: [0, HALF_PI * 3, 0], cubes: [[0, 0, -8, -9, -1, 16, 8, 2]] },
    { name: 'back', pivot: [9, 4, 0], rot: [0, HALF_PI, 0], cubes: [[0, 0, -8, -9, -1, 16, 8, 2]] },
    { name: 'left', pivot: [0, 4, -7], rot: [0, Math.PI, 0], cubes: [[0, 0, -8, -9, -1, 16, 8, 2]] },
    { name: 'right', pivot: [0, 4, 7], cubes: [[0, 0, -8, -9, -1, 16, 8, 2]] }
  ]
}

/** 羊毛的颜色（原版 DyeColor.getTextureDiffuseColor；Sheep.getColor：白色是 0xE6E6E6，别的乘 0.75） */
export const DYE_RGB = [0xf9fffe, 0xf9801d, 0xc74ebd, 0x3ab3da, 0xfed83d, 0x80c71f, 0xf38baa, 0x474f52, 0x9d9d97, 0x169c9c, 0x8932b8, 0x3c44aa, 0x835432, 0x5e7c16, 0xb02e26, 0x1d1d21]
export function woolColor(dye: number): [number, number, number] {
  if (dye === 0) return [0xe6 / 255, 0xe6 / 255, 0xe6 / 255]
  const c = DYE_RGB[dye]
  return [(((c >> 16) & 255) / 255) * 0.75, (((c >> 8) & 255) / 255) * 0.75, ((c & 255) / 255) * 0.75]
}

/**
 * 一个方块的 6 个面（原版 ModelPart.Cube）：顶点和 UV 完全照原版。
 * 返回每个面 4 个顶点（模型空间，单位 1/16）和 4 个 UV（像素），以及这个面在世界里朝哪（给它一点明暗）
 */
export function cubeFaces(c: Cube): { verts: [number, number, number][]; uvs: [number, number][]; shade: number }[] {
  const [u, v, x, y, z, w, h, d, g = 0, mirror = false] = c
  let x0 = x - g
  const y0 = y - g
  const z0 = z - g
  let x1 = x + w + g
  if (mirror) [x0, x1] = [x1, x0]
  const y1 = y + h + g
  const z1 = z + d + g
  const V: [number, number, number][] = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1]
  ]
  const j = u
  const k = u + d
  const l = u + d + w
  const m = u + d + w + w
  const n = u + d + w + d
  const o = u + d + w + d + w
  const p = v
  const q = v + d
  const r = v + d + h
  // 原版 Polygon(顶点, u0, v0, u1, v1)：第 0 个顶点 (u1, v0)，第 1 个 (u0, v0)，第 2 个 (u0, v1)，第 3 个 (u1, v1)
  const face = (ix: number[], u0: number, v0: number, u1: number, v1: number, shade: number) => ({
    verts: ix.map((i) => V[i]),
    uvs: [
      [u1, v0],
      [u0, v0],
      [u0, v1],
      [u1, v1]
    ] as [number, number][],
    shade
  })
  // 模型空间 y 朝下，所以 DOWN 那一面（y 最小）其实是看到的顶面
  const all = [
    face([5, 4, 0, 1], k, p, l, q, 1),
    face([2, 3, 7, 6], l, q, m, p, 0.5),
    face([0, 4, 7, 3], j, q, k, r, 0.6),
    face([1, 0, 3, 2], k, q, l, r, 0.8),
    face([5, 1, 2, 6], l, q, n, r, 0.6),
    face([4, 5, 6, 7], n, q, o, r, 0.8)
  ]
  // v35：薄片（龙的翅膀）只留一面，不然两张贴在同一个地方
  return h === 0 ? all.slice(0, 1) : all
}
