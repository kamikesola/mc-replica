import { AABB, type Vec3 } from '../control/physics'
import { NOBODY, Visible, kindOf, lasting, once, seen, spotAt, type Behavior, type Foe, type Memory, type Sensor, type Tick, type Walk } from './brain'
import type { BrainMob } from './brainMob'
import type { Mob } from './mob'
import type { ItemStack } from '../items/items'

/**
 * 大家都用得上的感觉和行为（v31）。括号里是原版的类名。
 */

type M = BrainMob
type T<E> = Tick<E>
/** 记着的一个地方 */
export type Place = 'home' | 'job_site' | 'meeting_point'

const visible = <E>(t: T<E>): Visible => t.brain.get('visible_mobs') ?? NOBODY
/** a..b 秒里随机（原版 TimeUtil.rangeOfSeconds） */
export const seconds = (r: () => number, a: number, b: number): number => a * 20 + Math.floor(r() * ((b - a) * 20 + 1))
/** 走到那去，顺便看着那 */
export function walkTo<E>(t: T<E>, to: Walk['to'], speed: number, close: number, look = false): void {
  if (look) t.brain.set('look_target', to)
  t.brain.set('walk_target', { to, speed, close })
}

// ---------------------------------------------------------------- 感觉

/** 周围有谁、看得见谁（NearestLivingEntitySensor） */
export const senseMobs: Sensor<M> = ({ mob, brain, world }) => {
  const list = mob.around(world)
  brain.set('mobs', list)
  brain.set('visible_mobs', new Visible(list, (f) => mob.canTarget(world, f, { combat: false, sight: true })))
}
/** 玩家（PlayerSensor） */
export const sensePlayer: Sensor<M> = ({ mob, brain, world }) => {
  const near = mob.within(world, 'player', mob.sightRange)
  brain.set('nearest_visible_player', near && mob.canTarget(world, 'player', { combat: false, sight: true }) ? 'player' : undefined)
  brain.set('nearest_visible_targetable_player', near && mob.canTarget(world, 'player', { combat: true, sight: true }) ? 'player' : undefined)
}
/** 地上想要的东西（NearestItemSensor）：水平 32 格、上下 16 格，32 格以内，看得见 */
export const senseItems =
  <E extends M>(wants: (mob: E, st: ItemStack) => boolean): Sensor<E> =>
  ({ mob, brain, world }) => {
    const b = AABB.body(mob.pos, mob.body.body.width, mob.body.body.height)
    const list = (world.items?.(new AABB(b.minX - 32, b.minY - 16, b.minZ - 32, b.maxX + 32, b.maxY + 16, b.maxZ + 32)) ?? []).filter((i) => !i.removed)
    const d = new Map(list.map((i) => [i, mob.dist2To(i.pos)]))
    list.sort((p, q) => d.get(p)! - d.get(q)!)
    brain.set('nearest_visible_wanted_item', list.find((i) => wants(mob, i.stack) && d.get(i)! < 1024 && mob.clearTo(world, { x: i.pos.x, y: i.pos.y + 0.2125, z: i.pos.z })))
  }
/** 刚被谁打了（HurtBySensor） */
export const senseHurt: Sensor<M> = ({ mob, brain, world }) => {
  if (mob.lastHurt) {
    brain.set('hurt_by', true)
    if (mob.lastHurt.by) brain.set('hurt_by_entity', mob.lastHurt.by)
  } else brain.forget('hurt_by')
  const by = brain.get('hurt_by_entity')
  if (by && !seen(world, by)?.alive) brain.forget('hurt_by_entity')
}
/** 看得见的大的同类（AdultSensor，小的跟着它走） */
export const senseAdult: Sensor<M> = (t) => t.brain.set('nearest_visible_adult', visible(t).find((f) => kindOf(f) === t.mob.kind && !(f as Mob).isBaby) as Mob | undefined)

// ---------------------------------------------------------------- 看、走

/** 头转过去（LookAtTargetSink） */
export const look = (): Behavior<M> =>
  lasting<M>({ look_target: true }, [45, 90], {
    keep: (t) => {
      const s = t.brain.get('look_target')
      return !!s && (!('foe' in s) || (!!seen(t.world, s.foe)?.alive && visible(t).has(s.foe)))
    },
    tick: (t) => {
      const p = spotAt(t.world, t.brain.get('look_target')!, true)
      if (p) t.mob.gaze(p)
    },
    end: (t) => t.brain.forget('look_target')
  })

/** 走过去（MoveToTargetSink）。目标动了 2 格以上就重新找路；走不到记下从什么时候开始走不到 */
export function walk([min, max]: readonly [number, number] = [150, 250]): Behavior<M> {
  let cooldown = 0
  let last: Vec3 | null = null
  const block = (p: Vec3): Vec3 => ({ x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) })
  const plan = (t: T<M>, w: Walk): boolean => {
    const at = spotAt(t.world, w.to)
    if (!at) return false
    const b = t.brain
    const whole = t.mob.routeTo(t.world, at, w.speed)
    if (t.mob.arrived(t.world, w)) {
      b.forget('cant_reach_walk_target_since')
      return false
    }
    if (whole) b.forget('cant_reach_walk_target_since')
    else if (!b.has('cant_reach_walk_target_since')) b.set('cant_reach_walk_target_since', t.now)
    if (whole !== null) return true
    const side = t.mob.toward(t.world, 10, 7, at.x - t.mob.pos.x, at.z - t.mob.pos.z)
    return !!side && t.mob.routeTo(t.world, side, w.speed) !== null
  }
  return lasting<M>({ walk_target: true }, [min, max], {
    can: (t) => {
      if (cooldown > 0) {
        cooldown--
        return false
      }
      const w = t.brain.get('walk_target')!
      const there = t.mob.arrived(t.world, w)
      if (!there && plan(t, w)) {
        last = block(spotAt(t.world, w.to)!)
        return true
      }
      t.brain.forget('walk_target')
      if (there) t.brain.forget('cant_reach_walk_target_since')
      return false
    },
    keep: (t) => {
      const w = t.brain.get('walk_target')
      return t.mob.moving && !!w && !t.mob.arrived(t.world, w)
    },
    tick: (t) => {
      const w = t.brain.get('walk_target')!
      const p = spotAt(t.world, w.to)
      if (!p) return
      const at = block(p)
      if ((at.x - last!.x) ** 2 + (at.y - last!.y) ** 2 + (at.z - last!.z) ** 2 > 4 && plan(t, w)) last = at
    },
    end: (t) => {
      const w = t.brain.get('walk_target')
      if (w && !t.mob.arrived(t.world, w) && t.mob.stuck) cooldown = Math.floor(t.random() * 40)
      t.mob.halt()
      t.brain.forget('walk_target')
    }
  })
}

/** 随便走走（RandomStroll） */
export const stroll = (speed: number, h = 10, v = 7): Behavior<M> =>
  once((t) => {
    if (t.brain.has('walk_target')) return false
    const at = t.mob.somewhere(t.world, h, v)
    if (at) walkTo(t, { at }, speed, 0)
    return true
  })
/** 离家不到 far 格：每 80 tick 往家走一趟（StrollToPoi）。of：不是家，是别的记着的地方（v40：工作的地方、钟） */
export function strollHome(speed: number, close: number, far: number, of: Place = 'home'): Behavior<M> {
  let again = 0
  return once((t) => {
    const h = t.brain.get(of)
    if (!h || t.mob.dist2To({ x: h.x + 0.5, y: h.y + 0.5, z: h.z + 0.5 }) >= far * far) return false
    if (t.now <= again) return true
    walkTo(t, { at: { x: h.x + 0.5, y: h.y, z: h.z + 0.5 } }, speed, close)
    again = t.now + 80
    return true
  })
}
/** 在家附近：每 180 tick 在旁边溜达一下（StrollAroundPoi） */
export function strollAround(speed: number, within: number, of: Place = 'home'): Behavior<M> {
  let again = 0
  return once((t) => {
    const h = t.brain.get(of)
    if (!h || t.mob.dist2To({ x: h.x + 0.5, y: h.y + 0.5, z: h.z + 0.5 }) >= within * within) return false
    if (t.now <= again) return true
    const at = t.mob.somewhere(t.world, 8, 6)
    if (at) walkTo(t, { at }, speed, 1)
    else t.brain.forget('walk_target')
    again = t.now + 180
    return true
  })
}
/** 看着哪就往哪走（SetWalkTargetFromLookTarget） */
export const walkWhereLooking = (speed: number, close: number): Behavior<M> =>
  once((t) => {
    const s = t.brain.get('look_target')
    if (!s || t.brain.has('walk_target')) return false
    walkTo(t, s, speed, close)
    return true
  })
/** 看着附近的谁（SetEntityLookTarget） */
export const lookAtSomeone = (who: (t: T<M>, f: Foe) => boolean, range: number): Behavior<M> =>
  once((t) => {
    if (t.brain.has('look_target')) return false
    const foe = visible(t).find((f) => who(t, f) && t.mob.dist2To(seen(t.world, f)!) <= range * range)
    if (!foe) return false
    t.brain.set('look_target', { foe })
    return true
  })
/** 隔 min..max tick 才看一次（SetEntityLookTargetSometimes） */
export function lookSometimes(range: number, min: number, max: number): Behavior<M> {
  let left = 0
  return once((t) => {
    if (t.brain.has('look_target')) return false
    const foe = visible(t).find((f) => t.mob.dist2To(seen(t.world, f)!) <= range * range)
    if (!foe) return false
    if (left === 0) left = min + Math.floor(t.random() * (max - min + 1))
    if (--left !== 0) return false
    t.brain.set('look_target', { foe })
    return true
  })
}
/** 凑到同类跟前（InteractWith） */
export const visit = (kind: string, range: number, speed: number, close: number): Behavior<M> =>
  once((t) => {
    if (t.brain.has('walk_target')) return false
    const ok = (f: Foe) => kindOf(f) === kind
    const v = visible(t)
    if (!v.find(ok)) return false
    const foe = v.find((f) => ok(f) && t.mob.dist2To(seen(t.world, f)!) <= range * range)
    if (foe) {
      t.brain.set('interaction_target', foe)
      walkTo(t, { foe }, speed, close, true)
    }
    return true
  })
/** 离它远点（SetWalkTargetAwayFrom）：在 range 格以内就挑个反方向的地方；interrupt：正在往别处走也改 */
export const awayFrom = (from: Memory, speed: number, range: number, interrupt: boolean): Behavior<M> =>
  once((t) => {
    const now = t.brain.get('walk_target')
    const v = t.brain.get(from) as Foe | Vec3 | undefined
    if (v === undefined || (now && !interrupt)) return false
    const p = v === 'player' || (typeof v === 'object' && 'kind' in v) ? seen(t.world, v as Foe) : { x: (v as Vec3).x + 0.5, y: (v as Vec3).y, z: (v as Vec3).z + 0.5 } // 方块算格子正中
    const me = t.mob.pos
    if (!p || t.mob.dist2To(p) >= range * range) return false
    // 已经在往远处走了
    if (now && now.speed === speed) {
      const to = spotAt(t.world, now.to)
      if (to && (to.x - me.x) * (p.x - me.x) + (to.y - me.y) * (p.y - me.y) + (to.z - me.z) * (p.z - me.z) < 0) return false
    }
    for (let i = 0; i < 10; i++) {
      const at = t.mob.toward(t.world, 16, 7, me.x - p.x, me.z - p.z)
      if (!at) continue
      walkTo(t, { at }, speed, 0)
      break
    }
    return true
  })
/** 小的跟着大的（BabyFollowAdult）：离开 min 格就跟，超过 max 格不管 */
export const followAdult = (min: number, max: number, speed: number): Behavior<M> =>
  once((t) => {
    const foe = t.brain.get('nearest_visible_adult')
    if (!foe || !t.mob.isBaby || t.brain.has('walk_target') || !t.mob.within(t.world, foe, max + 1) || t.mob.within(t.world, foe, min)) return false
    walkTo(t, { foe }, speed, min - 1, true)
    return true
  })

// ---------------------------------------------------------------- 打架

/** 找到了就开打（StartAttacking） */
export const startAttacking = <E extends M>(find: (t: T<E>) => Foe | undefined, ok: (t: T<E>) => boolean = () => true): Behavior<E> =>
  once((t) => {
    if (t.brain.has('attack_target') || !ok(t)) return false
    const foe = find(t)
    if (!foe || (foe === 'player' && t.world.player?.targetable === false)) return false
    t.brain.set('attack_target', foe)
    t.brain.forget('cant_reach_walk_target_since')
    return true
  })
/** 不打了（StopAttackingIfTargetInvalid）：死了、不能打了、200 tick 都走不到、或者 invalid 说不行 */
export const stopAttacking = <E extends M>(invalid: (t: T<E>, f: Foe) => boolean = () => false): Behavior<E> =>
  once((t) => {
    const foe = t.brain.get('attack_target')
    if (!foe) return false
    const p = seen(t.world, foe)
    const since = t.brain.get('cant_reach_walk_target_since')
    if (!p || p.targetable === false || (since !== undefined && t.now - since > 200) || !p.alive || invalid(t, foe)) t.brain.forget('attack_target')
    return true
  })
/** 追过去；够得着了就站住（SetWalkTargetFromAttackTargetIfTargetOutOfReach） */
export const chase = (speed: number): Behavior<M> =>
  once((t) => {
    const foe = t.brain.get('attack_target')
    if (!foe) return false
    if (visible(t).has(foe) && inRange(t, foe, 1)) t.brain.forget('walk_target')
    else walkTo(t, { foe }, speed, 0, true)
    return true
  })
/** 打得着吗：拿弩的是 8 格，别的是伸手够得着（BehaviorUtils.isWithinAttackRange）。spare：留几格余地 */
export function inRange(t: T<M>, foe: Foe, spare: number): boolean {
  return t.mob.shooter ? t.mob.within(t.world, foe, 8 - spare) : t.mob.reaches(t.world, foe)
}
/** 近战，隔 every tick 一下（MeleeAttack） */
export const melee = (every: number): Behavior<M> =>
  once((t) => {
    const foe = t.brain.get('attack_target')
    if (!foe || t.brain.has('attack_cooling_down') || t.mob.shooter || !t.mob.reaches(t.world, foe) || !visible(t).has(foe)) return false
    t.brain.set('look_target', { foe })
    t.mob.hit(t.world, foe)
    t.brain.set('attack_cooling_down', true, every)
    return true
  })

// ---------------------------------------------------------------- 记忆

/** 满足条件就忘掉（EraseMemoryIf） */
export const forgetIf = <E extends M>(ok: (t: T<E>) => boolean, m: Memory): Behavior<E> =>
  once((t) => {
    if (!t.brain.has(m) || !ok(t)) return false
    t.brain.forget(m)
    return true
  })
/** 看见它就躲它 a..b 秒（CopyMemoryWithExpiry 到 avoid_target） */
export const dodge = <E extends M>(ok: (t: T<E>) => boolean, from: Memory, a: number, b: number): Behavior<E> =>
  once((t) => {
    const foe = t.brain.get(from) as Foe | undefined
    if (!foe || t.brain.has('avoid_target') || !ok(t)) return false
    t.brain.set('avoid_target', foe, seconds(t.random, a, b))
    return true
  })
