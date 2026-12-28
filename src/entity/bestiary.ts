import { Mob, type MobSave } from './mob'
import { Monster } from './monster'
import { Blaze } from './blaze'
import { Enderman } from './enderman'
import { Ghast } from './ghast'
import { Hoglin, Zoglin } from './hoglin'
import { ZombifiedPiglin } from './piglin'
import { Piglin, PiglinBrute } from './piglins'
import { Shulker } from './shulker'
import { Silverfish } from './silverfish'
import { MagmaCube, Slime } from './slime'
import { Witch } from './witch'
import { isMonsterKind, type MobKind, type MonsterKind } from './types'

/**
 * 每种生物用哪个类（v27）。新加一种怪物：types.ts 的 MONSTER_KINDS 加上名字，AI 不一样的在这里登记自己的类；没登记的就是普通的 Monster。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const CLASSES: Partial<Record<MonsterKind, any>> = { slime: Slime, witch: Witch, enderman: Enderman, blaze: Blaze, zombified_piglin: ZombifiedPiglin, magma_cube: MagmaCube, ghast: Ghast, piglin: Piglin, piglin_brute: PiglinBrute, hoglin: Hoglin, zoglin: Zoglin, silverfish: Silverfish, shulker: Shulker }

const classOf = (kind: MobKind): typeof Mob => (isMonsterKind(kind) ? ((CLASSES[kind] ?? Monster) as unknown as typeof Mob) : Mob)

export function createMob(kind: MobKind, x: number, y: number, z: number, yaw = 0): Mob {
  return new (classOf(kind))(kind, x, y, z, yaw)
}

/** 读存档、区块回来的时候 */
export const loadMob = (s: MobSave): Mob => classOf(s.kind).load(s)
