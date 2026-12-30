import { BrainMob } from '../entity/brainMob'
import { Critter } from '../entity/critter'
import { Horse } from '../entity/horse'
import type { Mob, MobWorld } from '../entity/mob'
import { Monster } from '../entity/monster'
import { Tamable } from '../entity/tamable'
import { Villager } from '../village/villager'
import type { Person } from './person'
import type { Vec3 } from './physics'

/** 手上拿着爱吃的，多近看得见（原版 TemptGoal 的 10 格） */
const TEMPTING = 10

export interface RegardHost {
  readonly everyone: Person[]
  readonly living: Person[]
  readonly leader: Person
}

/**
 * 每只生物眼里的“玩家”是哪一个（v42）。
 *
 * 四十个版本下来，生物的脑子里只有一个玩家：MobWorld.player。与其把三千多行 AI 都改成“从一串人里挑”，不如在外面替它挑好：
 * 每 tick 开始时给每只生物选一个人，把“这个人眼前的世界”递给它，它打、追、闻、躲的就都是这个人。
 *   认了主的看主人，驮着人的看骑它的，在做买卖的看顾客
 *   正追着谁的接着追，不会因为旁边走过来一个更近的就换（原版也是目标没了才重新找）
 *   谁打了它，马上改看谁
 *   都没有：先看拿着它爱吃的，再看最近的；怪物只在打得着的人里挑
 *
 * 和原版不一样的地方：一只生物同一时刻只知道一个人。原版的狼能一边跟着主人一边防着别人；我们的只看得见主人。
 */
export class Regard {
  private readonly eyes = new WeakMap<Mob, Person>()
  private readonly hitBy = new WeakMap<Mob, Person>()
  private readonly views = new Map<Person, MobWorld>()

  constructor(private readonly w: RegardHost) {}

  /** 新的一 tick：每个人眼前的世界重新看一遍。common 是坐在键盘前的人的 */
  begin(common: MobWorld): void {
    this.views.clear()
    this.views.set(this.w.leader, common)
  }

  /** m 眼里的世界 */
  view(m: Mob, common: MobWorld): MobWorld {
    if (this.w.everyone.length === 1) return common
    const p = this.pick(m)
    this.eyes.set(m, p)
    return this.seen(p)
  }
  private seen(p: Person): MobWorld {
    let v = this.views.get(p)
    if (!v) this.views.set(p, (v = p.mobWorld()))
    return v
  }

  /** 它现在看着谁 */
  of(m: Mob): Person {
    return this.eyes.get(m) ?? this.w.leader
  }
  /** 最后打它的是谁 */
  blames(m: Mob): Person | null {
    return this.hitBy.get(m) ?? null
  }
  /** p 打了它（马上要扣血了）：改看 p，还手、记仇、狼群一起上找的就都是他 */
  provoke(m: Mob, p: Person): void {
    if (this.w.everyone.length === 1) return
    this.hitBy.set(m, p)
    this.eyes.set(m, p)
    if ('world' in m) (m as { world: MobWorld | null }).world = this.seen(p)
  }

  private pick(m: Mob): Person {
    const { living, leader } = this.w
    const now = this.eyes.get(m)
    if (!living.length) return now ?? leader
    const bound = boundTo(m, living)
    if (bound) return bound
    if (now && living.includes(now) && hunting(m)) return now
    const prey = m instanceof Monster || m instanceof BrainMob ? living.filter((p) => p.mode === 'survival') : living
    const pool = prey.length ? prey : living
    const tasty = pool.filter((p) => p.held && m.likes(p.held.item) && dist2(p.player.pos, m.pos) <= TEMPTING ** 2)
    return closest(tasty.length ? tasty : pool, m.pos)
  }
}

const dist2 = (a: Vec3, b: Vec3) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2
const closest = (list: Person[], at: Vec3): Person => list.reduce((a, b) => (dist2(a.player.pos, at) <= dist2(b.player.pos, at) ? a : b))

/** 只认一个人的：主人、骑着它的、顾客 */
function boundTo(m: Mob, living: Person[]): Person | undefined {
  if (m instanceof Horse) {
    const rider = living.find((p) => m.riders.includes(p.player))
    if (rider) return rider
  }
  const id = m instanceof Tamable ? m.owner : m instanceof Villager ? m.customer : null
  return id ? living.find((p) => p.id === id) : undefined
}

/** 正追着、恨着眼里的这个玩家 */
export function hunting(m: Mob): boolean {
  if (m instanceof Critter) return m.foe === 'player'
  if (m instanceof BrainMob) return m.brain.get('attack_target') === 'player' || m.brain.get('angry_at') === 'player' || m.brain.get('interaction_target') === 'player'
  return m instanceof Monster && m.hasTarget && !m.foe
}
