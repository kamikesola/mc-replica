import type { Cube, ModelDef, PartDef } from './models'

/**
 * 马、驴、骡、狼、猫、豹猫的模型（v39）：和 models.ts 一样，照原版客户端的方块写。
 * 花纹、马铠、项圈、狼铠是同样的模型再套一层，胀大一点点。
 */
const HALF_PI = Math.PI / 2

/** 原版 AbstractEquineModel.createBodyMesh；grow：外面那层胀多少 */
function equine(grow: number): PartDef[] {
  const g = (c: Cube): Cube => [c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], (c[8] ?? 0) + grow, c[9]]
  return [
    { name: 'body', pivot: [0, 11, 5], cubes: [[0, 32, -5, -8, -17, 10, 10, 22, 0.05 + grow]] },
    { name: 'tail', parent: 'body', pivot: [0, -5, 2], rot: [Math.PI / 6, 0, 0], cubes: [g([42, 36, -1.5, 0, 0, 3, 14, 4])] },
    { name: 'neck', pivot: [0, 4, -12], rot: [Math.PI / 6, 0, 0], cubes: [g([0, 35, -2.05, -6, -2, 4, 12, 7])] },
    { name: 'skull', parent: 'neck', pivot: [0, 0, 0], cubes: [g([0, 13, -3, -11, -2, 6, 5, 7])] },
    { name: 'mane', parent: 'neck', pivot: [0, 0, 0], cubes: [g([56, 36, -1, -11, 5.01, 2, 16, 2])] },
    { name: 'muzzle', parent: 'neck', pivot: [0, 0, 0], cubes: [g([0, 25, -2, -11, -7, 4, 5, 5])] },
    { name: 'left_hind_leg', pivot: [4, 14, 7], cubes: [g([48, 21, -3, -1.01, -1, 4, 11, 4, 0, true])] },
    { name: 'right_hind_leg', pivot: [-4, 14, 7], cubes: [g([48, 21, -1, -1.01, -1, 4, 11, 4])] },
    { name: 'left_front_leg', pivot: [4, 14, -10], cubes: [g([48, 21, -3, -1.01, -1.9, 4, 11, 4, 0, true])] },
    { name: 'right_front_leg', pivot: [-4, 14, -10], cubes: [g([48, 21, -1, -1.01, -1.9, 4, 11, 4])] }
  ]
}
const ears: PartDef[] = [{ name: 'ears', parent: 'skull', pivot: [0, 0, 0], cubes: [[19, 16, 0.55, -13, 4, 2, 3, 1, -0.001], [19, 16, -2.55, -13, 4, 2, 3, 1, -0.001]] }]
const longEar = (name: string, x: number): PartDef => ({ name, parent: 'skull', pivot: [x * 1.25, -10, 4], rot: [0.2617994, 0, x * 0.2617994], cubes: [[0, 12, -1, -7, 0, 2, 7, 1]] })
/** 鞍和笼头：1.21.4 的贴图就画在马自己那张上；缰绳有人骑才看得见 */
const saddle: PartDef[] = [
  { name: 'saddle', parent: 'body', pivot: [0, 0, 0], cubes: [[26, 0, -5, -8, -9, 10, 9, 9, 0.5]] },
  { name: 'bridle', parent: 'neck', pivot: [0, 0, 0], cubes: [[29, 5, 2, -9, -6, 1, 2, 2], [29, 5, -3, -9, -6, 1, 2, 2], [1, 1, -3, -11, -1.9, 6, 5, 6, 0.22], [19, 0, -2, -11, -4, 4, 5, 2, 0.2]] },
  { name: 'reins', parent: 'neck', pivot: [0, 0, 0], rot: [-Math.PI / 6, 0, 0], cubes: [[32, 2, 3.1, -6, -8, 0, 3, 16], [32, 2, -3.1, -6, -8, 0, 3, 16]] }
]
const bags: PartDef[] = [
  { name: 'left_chest', parent: 'body', pivot: [6, -8, 0], rot: [0, -HALF_PI, 0], cubes: [[26, 21, -4, 0, -2, 8, 8, 3]] },
  { name: 'right_chest', parent: 'body', pivot: [-6, -8, 0], rot: [0, HALF_PI, 0], cubes: [[26, 21, -4, 0, -2, 8, 8, 3]] }
]
const big: [number, number] = [64, 64]
export const horseModel = (texture: string): ModelDef => ({ texture, size: big, parts: [...equine(0), ...ears, ...saddle] })
const donkeyLike = (texture: string): ModelDef => ({ texture, size: big, parts: [...equine(0), longEar('left_ear', 1), longEar('right_ear', -1), ...saddle, ...bags] })
/** 花纹（grow 很小，免得和身子打架）、马铠 */
export const horseLayer = (texture: string, grow: number): ModelDef => ({ texture, size: big, parts: [...equine(grow), { ...ears[0], cubes: ears[0].cubes.map((c) => [c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], grow, c[9]] as Cube) }] })

/** 原版 WolfModel */
const wolf = (texture: string, grow = 0): ModelDef => ({
  texture,
  size: [64, 32],
  parts: [
    { name: 'head', pivot: [-1, 13.5, -7], cubes: [] },
    { name: 'real_head', parent: 'head', pivot: [0, 0, 0], cubes: [[0, 0, -2, -3, -2, 6, 6, 4, grow], [16, 14, -2, -5, 0, 2, 2, 1, grow], [16, 14, 2, -5, 0, 2, 2, 1, grow], [0, 10, -0.5, -0.001, -5, 3, 3, 4, grow]] },
    { name: 'body', pivot: [0, 14, 2], rot: [HALF_PI, 0, 0], cubes: [[18, 14, -3, -2, -3, 6, 9, 6, grow]] },
    { name: 'upper_body', pivot: [-1, 14, -3], rot: [HALF_PI, 0, 0], cubes: [[21, 0, -3, -3, -3, 8, 6, 7, grow]] },
    { name: 'right_hind_leg', pivot: [-2.5, 16, 7], cubes: [[0, 18, 0, 0, -1, 2, 8, 2, grow]] },
    { name: 'left_hind_leg', pivot: [0.5, 16, 7], cubes: [[0, 18, 0, 0, -1, 2, 8, 2, grow]] },
    { name: 'right_front_leg', pivot: [-2.5, 16, -4], cubes: [[0, 18, 0, 0, -1, 2, 8, 2, grow]] },
    { name: 'left_front_leg', pivot: [0.5, 16, -4], cubes: [[0, 18, 0, 0, -1, 2, 8, 2, grow]] },
    { name: 'tail', pivot: [-1, 12, 8], rot: [Math.PI / 5, 0, 0], cubes: [] },
    { name: 'real_tail', parent: 'tail', pivot: [0, 0, 0], cubes: [[9, 18, 0, 0, -1, 2, 8, 2, grow]] }
  ]
})
/** 原版 FelineModel */
const feline = (texture: string, grow = 0): ModelDef => ({
  texture,
  size: [64, 32],
  parts: [
    { name: 'head', pivot: [0, 15, -9], cubes: [[0, 0, -2.5, -2, -3, 5, 4, 5, grow], [0, 24, -1.5, -0.001, -4, 3, 2, 2, grow], [0, 10, -2, -3, 0, 1, 1, 2, grow], [6, 10, 1, -3, 0, 1, 1, 2, grow]] },
    { name: 'body', pivot: [0, 12, -10], rot: [HALF_PI, 0, 0], cubes: [[20, 0, -2, 3, -8, 4, 16, 6, grow]] },
    { name: 'tail1', pivot: [0, 15, 8], rot: [0.9, 0, 0], cubes: [[0, 15, -0.5, 0, 0, 1, 8, 1, grow]] },
    { name: 'tail2', pivot: [0, 20, 14], cubes: [[4, 15, -0.5, 0, 0, 1, 8, 1, grow]] },
    { name: 'left_hind_leg', pivot: [1.1, 18, 5], cubes: [[8, 13, -1, 0, 1, 2, 6, 2, grow]] },
    { name: 'right_hind_leg', pivot: [-1.1, 18, 5], cubes: [[8, 13, -1, 0, 1, 2, 6, 2, grow]] },
    { name: 'left_front_leg', pivot: [1.2, 14.1, -5], cubes: [[40, 0, -1, 0, 0, 2, 10, 2, grow]] },
    { name: 'right_front_leg', pivot: [-1.2, 14.1, -5], cubes: [[40, 0, -1, 0, 0, 2, 10, 2, grow]] }
  ]
})

/** 狼的贴图（原版 WolfVariants 的文件名）：野的、认了主的、生气的 */
export const wolfTexture = (variant: string, mood: '' | '_tame' | '_angry'): ModelDef => wolf(`entity/wolf/wolf${variant === 'pale' ? '' : `_${variant}`}${mood}`)
export const catTexture = (variant: string): ModelDef => feline(`entity/cat/${variant}`)
export const WOLF_COLLAR = wolf('entity/wolf/wolf_collar', 0.01)
export const CAT_COLLAR = feline('entity/cat/cat_collar', 0.01)
export const WOLF_ARMOR_LAYER = wolf('entity/equipment/wolf_body/armadillo_scute', 0.2)
export const crackLayer = (level: 1 | 2 | 3): ModelDef => wolf(`entity/wolf/wolf_armor_crackiness_${['low', 'medium', 'high'][level - 1]}`, 0.21)

export const PET_MODELS = {
  horse: horseModel('entity/horse/horse_white'),
  donkey: donkeyLike('entity/horse/donkey'),
  mule: donkeyLike('entity/horse/mule'),
  wolf: wolfTexture('pale', ''),
  cat: catTexture('black'),
  ocelot: feline('entity/cat/ocelot')
}
/** 整个放大缩小多少（原版各 Renderer） */
export const PET_SCALE: Record<string, number> = { horse: 1.1, donkey: 0.87, mule: 0.92, cat: 0.8 }
