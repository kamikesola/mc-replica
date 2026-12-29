import type { Vec3 } from '../control/physics'
import type { Mob } from '../entity/mob'
import type { MobKind } from '../entity/types'
import type { Gossip } from './gossip'
import type { Place, Poi } from './poi'

/** 村民要的世界（v40）：Control 提供（control/village.ts），别的生物用不着 */
export interface VillageWorld {
  poi: Poi
  /** 世界跑了多少 tick */
  now: number
  /** 太阳走到哪了（/time set 改的就是它）；一天 24000 */
  day: number
  /** 这里是什么群系 */
  biome(at: Vec3): string | null
  /** 掉几点经验 */
  xp(at: Vec3, n: number): void
  /** 在 at 周围挑个地方放一只铁傀儡；放不下返回 false */
  golem(at: Vec3): boolean
  /** 生一个小的，放在妈妈身边 */
  born(mother: Mob, baby: Mob): void
  /** 死了（或者被雷劈了）变成别的，原地换一只 */
  turn(m: Mob, into: MobKind): Mob | null
  /** 催熟一格庄稼 */
  grow(x: number, y: number, z: number): boolean
  /** 种下去 */
  plant(x: number, y: number, z: number, seed: string): void
  /** 收掉一格，照常掉东西 */
  harvest(x: number, y: number, z: number): void
  /** 敲钟 */
  ring(p: Place): void
  /** mod：找到工作了 */
  hired?(m: Mob, job: string): void
}

/** 听得见闲话的（现在只有村民） */
export interface Gossiper {
  gossip: Gossip
}

export type Deed = 'cured' | 'trade' | 'hurt' | 'killed' | 'golem'
/** 玩家做了一件事，村民怎么想（原版 onReputationEventFrom） */
export function judge(g: Gossip, who: string, deed: Deed): void {
  if (deed === 'cured') {
    g.add(who, 'major_positive', 20)
    g.add(who, 'minor_positive', 25)
  } else if (deed === 'trade') g.add(who, 'trading', 2)
  else if (deed === 'hurt') g.add(who, 'minor_negative', 25)
  else if (deed === 'killed') g.add(who, 'major_negative', 25)
}

/** 今天这会儿该干什么（原版 Schedule） */
export type Plan = 'idle' | 'work' | 'meet' | 'rest' | 'play'
const ADULT: [number, Plan][] = [[10, 'idle'], [2000, 'work'], [9000, 'meet'], [11000, 'idle'], [12000, 'rest']]
const CHILD: [number, Plan][] = [[10, 'idle'], [3000, 'play'], [6000, 'idle'], [10000, 'play'], [12000, 'rest']]
export function plan(day: number, child: boolean): Plan {
  const h = ((Math.floor(day) % 24000) + 24000) % 24000
  const list = child ? CHILD : ADULT
  let now = list[list.length - 1][1]
  for (const [from, p] of list) if (h >= from) now = p
  return now
}
