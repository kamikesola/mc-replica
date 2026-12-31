import type { Cube, ModelDef, PartDef } from '../entity/models'

/**
 * 村民、僵尸村民、铁傀儡的模型（v40），照原版客户端的方块写，格式见 entity/models.ts。
 * 衣服（哪里人）、职业、等级是同样的模型再套几层，一层比一层胀大一点点。
 */
const g = (grow: number, parts: PartDef[]): PartDef[] => parts.map((p) => ({ ...p, cubes: p.cubes.map((c): Cube => [c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], (c[8] ?? 0) + grow, c[9]]) }))

export const VILLAGER: PartDef[] = [
  { name: 'head', pivot: [0, 0, 0], cubes: [[0, 0, -4, -10, -4, 8, 10, 8]] },
  { name: 'cap', parent: 'head', pivot: [0, 0, 0], cubes: [[32, 0, -4, -10, -4, 8, 10, 8, 0.51]] },
  { name: 'rim', parent: 'cap', pivot: [0, 0, 0], rot: [-Math.PI / 2, 0, 0], cubes: [[30, 47, -8, -8, -6, 16, 16, 1]] },
  { name: 'nose', parent: 'head', pivot: [0, -2, 0], cubes: [[24, 0, -1, -1, -6, 2, 4, 2]] },
  { name: 'body', pivot: [0, 0, 0], cubes: [[16, 20, -4, 0, -3, 8, 12, 6]] },
  { name: 'jacket', parent: 'body', pivot: [0, 0, 0], cubes: [[0, 38, -4, 0, -3, 8, 20, 6, 0.5]] },
  { name: 'arms', pivot: [0, 3, -1], rot: [-0.75, 0, 0], cubes: [[44, 22, -8, -2, -2, 4, 8, 4], [44, 22, 4, -2, -2, 4, 8, 4, 0, true], [40, 38, -4, 2, -2, 8, 4, 4]] },
  { name: 'right_leg', pivot: [-2, 12, 0], cubes: [[0, 22, -2, 0, -2, 4, 12, 4]] },
  { name: 'left_leg', pivot: [2, 12, 0], cubes: [[0, 22, -2, 0, -2, 4, 12, 4, 0, true]] }
]
const ZOMBIE: PartDef[] = [
  { name: 'head', pivot: [0, 0, 0], cubes: [[0, 0, -4, -10, -4, 8, 10, 8], [24, 0, -1, -3, -6, 2, 4, 2]] },
  { name: 'cap', parent: 'head', pivot: [0, 0, 0], cubes: [[32, 0, -4, -10, -4, 8, 10, 8, 0.5]] },
  { name: 'rim', parent: 'cap', pivot: [0, 0, 0], rot: [-Math.PI / 2, 0, 0], cubes: [[30, 47, -8, -8, -6, 16, 16, 1]] },
  { name: 'body', pivot: [0, 0, 0], cubes: [[16, 20, -4, 0, -3, 8, 12, 6]] },
  { name: 'jacket', parent: 'body', pivot: [0, 0, 0], cubes: [[0, 38, -4, 0, -3, 8, 20, 6, 0.05]] },
  { name: 'right_arm', pivot: [-5, 2, 0], cubes: [[44, 22, -3, -2, -2, 4, 12, 4]] },
  { name: 'left_arm', pivot: [5, 2, 0], cubes: [[44, 22, -1, -2, -2, 4, 12, 4, 0, true]] },
  { name: 'right_leg', pivot: [-2, 12, 0], cubes: [[0, 22, -2, 0, -2, 4, 12, 4]] },
  { name: 'left_leg', pivot: [2, 12, 0], cubes: [[0, 22, -2, 0, -2, 4, 12, 4, 0, true]] }
]
const GOLEM: PartDef[] = [
  { name: 'head', pivot: [0, -7, -2], cubes: [[0, 0, -4, -12, -5.5, 8, 10, 8], [24, 0, -1, -5, -7.5, 2, 4, 2]] },
  { name: 'body', pivot: [0, -7, 0], cubes: [[0, 40, -9, -2, -6, 18, 12, 11], [0, 70, -4.5, 10, -3, 9, 5, 6, 0.5]] },
  { name: 'right_arm', pivot: [0, -7, 0], cubes: [[60, 21, -13, -2.5, -3, 4, 30, 6]] },
  { name: 'left_arm', pivot: [0, -7, 0], cubes: [[60, 58, 9, -2.5, -3, 4, 30, 6]] },
  { name: 'right_leg', pivot: [-4, 11, 0], cubes: [[37, 0, -3.5, -3, -3, 6, 16, 5]] },
  { name: 'left_leg', pivot: [5, 11, 0], cubes: [[60, 0, -3.5, -3, -3, 6, 16, 5, 0, true]] }
]

export const FOLK_MODELS: Record<'villager' | 'zombie_villager' | 'iron_golem', ModelDef> = {
  villager: { texture: 'entity/villager/villager', size: [64, 64], parts: VILLAGER },
  zombie_villager: { texture: 'entity/zombie_villager/zombie_villager', size: [64, 64], parts: ZOMBIE },
  iron_golem: { texture: 'entity/iron_golem/iron_golem', size: [128, 128], parts: GOLEM }
}
/** 衣服、职业、等级各是一层。hat：帽子要不要（职业自己有帽子就不戴老家的） */
export function clothes(kind: 'villager' | 'zombie_villager', what: string, layer: number, hat = true): ModelDef {
  const parts = kind === 'villager' ? VILLAGER : ZOMBIE
  return { texture: `entity/${kind}/${what}`, size: [64, 64], parts: g(0.02 + layer * 0.02, hat ? parts : parts.map((p) => (p.name === 'cap' || p.name === 'rim' ? { ...p, cubes: [] } : p))) }
}
export const golemCrack = (how: string): ModelDef => ({ texture: `entity/iron_golem/iron_golem_crackiness_${how}`, size: [128, 128], parts: g(0.02, GOLEM) })
/** 牌子：1 级到 5 级 */
export const BADGES = ['stone', 'iron', 'gold', 'emerald', 'diamond']
/** 自己有帽子的职业 */
export const HATTED = /^minecraft:(farmer|fisherman|fletcher|librarian|shepherd)$/
