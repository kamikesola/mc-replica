import { Mob, type MobSave } from './mob'
import { Monster } from './monster'
import { Blaze } from './blaze'
import { Camel } from './camel'
import { Cat, Ocelot } from './cat'
import { Enderman } from './enderman'
import { Ghast } from './ghast'
import { Hoglin, Zoglin } from './hoglin'
import { Horse } from './horse'
import { Llama, TraderLlama } from './llama'
import { SnowGolem } from '../village/snowman'
import { Trader } from '../village/trader'
import { ZombifiedPiglin } from './piglin'
import { Pig } from './pig'
import { Piglin, PiglinBrute } from './piglins'
import { Shulker } from './shulker'
import { Silverfish } from './silverfish'
import { MagmaCube, Slime } from './slime'
import { Strider } from './strider'
import { Witch } from './witch'
import { Wolf } from './wolf'
import { IronGolem } from '../village/golem'
import { Villager } from '../village/villager'
import { ZombieVillager } from '../village/zombieVillager'
import { Wither } from '../wither/wither'
import { isMonsterKind, type MobKind } from './types'

/**
 * 每种生物用哪个类（v27）。新加一种怪物：types.ts 的 MONSTER_KINDS 加上名字，AI 不一样的在这里登记自己的类；没登记的就是普通的 Monster。
 * v39：动物也一样：ANIMAL_KINDS 加上名字，在这里登记一个继承 Critter 的类（牛羊鸡没登记，就是 Mob 自己；猪 v49 起能骑，有自己的类）。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const CLASSES: Partial<Record<MobKind, any>> = { pig: Pig, strider: Strider, camel: Camel, llama: Llama, trader_llama: TraderLlama, wandering_trader: Trader, snow_golem: SnowGolem, horse: Horse, donkey: Horse, mule: Horse, wolf: Wolf, cat: Cat, ocelot: Ocelot, slime: Slime, witch: Witch, enderman: Enderman, blaze: Blaze, zombified_piglin: ZombifiedPiglin, magma_cube: MagmaCube, ghast: Ghast, piglin: Piglin, piglin_brute: PiglinBrute, hoglin: Hoglin, zoglin: Zoglin, silverfish: Silverfish, shulker: Shulker, villager: Villager, iron_golem: IronGolem, zombie_villager: ZombieVillager, wither: Wither }

const classOf = (kind: MobKind): typeof Mob => (CLASSES[kind] ?? (isMonsterKind(kind) ? Monster : Mob)) as unknown as typeof Mob

export function createMob(kind: MobKind, x: number, y: number, z: number, yaw = 0): Mob {
  return new (classOf(kind))(kind, x, y, z, yaw)
}

/** 读存档、区块回来的时候 */
export const loadMob = (s: MobSave): Mob => classOf(s.kind).load(s)
