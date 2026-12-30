import type * as THREE from 'three'
import type { EntityManager } from '../entity'
import type { ArrowTarget } from '../entity/arrow'
import type { Mob } from '../entity/mob'
import type { ItemEntity } from '../items/entities'
import type { Equipment } from '../items/enchant'
import type { Inventory } from '../items/inventory'
import type { ItemStack } from '../items/items'
import type { ItemInfo, ScriptHost } from '../mod/script'
import type Player from '../player'
import type { Vitals } from '../player/vitals'
import type Ground from '../terrain/ground'

/** 坐在键盘前的人叫这个（认主的动物、存档记着）；v42 起别的人用自己的名字 */
export const PLAYER_ID = 'player'

/**
 * 一个人（v37）：打、射箭、钓鱼这些规则只认它，不认是谁。
 * v42 起真的有好几个：每个 Person（person.ts）都是一个 Me
 */
export interface Me {
  readonly player: Player
  /** 存档、认主的动物记的；头上显示的（v42） */
  readonly id: string
  readonly name: string
  /** 往哪看：rotation.y 0 朝北、往左转是正的，rotation.x 抬头是正的 */
  readonly head: THREE.Object3D
  readonly yaw: number
  /** 眼睛离脚底多高 */
  readonly eye: number
  readonly mode: 'creative' | 'survival'
  readonly vitals: Vitals
  readonly inventory: Inventory
  readonly slot: number
  readonly held: ItemStack | null
  readonly equipment: Equipment
  readonly enchantMods: [string, number, string][]
  readonly entities: EntityManager
  readonly drops: ItemEntity[]
  readonly terrain: Ground
  readonly scripts: ScriptHost | null
  /** 还要多少 tick 才能再用一次东西 */
  useDelay: number
  /** 上次挥手过了多少 tick */
  attackTicker: number
  heldInfo(): ItemInfo | null
  /** 手上的工具掉 n 点耐久，坏了就没了；创造模式不掉 */
  spend(n?: number): void
  playerArrowTarget(): ArrowTarget
  /** 马上要打 m 了（v42）：好几个人的时候，它得知道是谁打的 */
  provoke?(m: Mob): void
}
