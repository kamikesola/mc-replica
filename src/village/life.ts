import type { Vec3 } from '../control/physics'
import { kindOf, lasting, NOBODY, oneOf, once, rest, seen, type Behavior, type Foe, type Memory, type Sensor, type Tick } from '../entity/brain'
import { awayFrom, look, lookAtSomeone, strollAround, strollHome, visit, walk, walkTo, walkWhereLooking } from '../entity/brainParts'
import type { Mob } from '../entity/mob'
import { isWoodenDoor } from '../entity/path'
import { maxStack } from '../items/items'
import { BLOCK_OF, NAME_BY_BLOCK, propOf, withState } from '../terrain/blocks'
import { placeKey, samePlace, toCenter2, type Place, type PlaceKind, type Spot3 } from './poi'
import { FARMER, NITWIT, NONE, professionOf } from './professions'
import type { Villager } from './villager'
import { plan } from './village'

/**
 * 村民的一天（v40，原版 VillagerGoalPackages）。大脑是 v31 猪灵用的那一套（entity/brain.ts），这里是村民自己的感觉和行为；
 * 括号里是原版的类名。
 *
 *   一直在做   开门关门、看、走、找床、找工作、认钟、听见钟响了躲起来、看见怪物就跑
 *   上班 work  在工作方块旁边转，干活的时候补货；农民收麦子、种地、撒骨粉
 *   碰头 meet  去钟旁边，聊天（传闲话）、分吃的
 *   睡觉 rest  回家躺下
 *   闲着 idle  东走西走、看猫、生孩子
 *   玩 play    小的互相追
 */
type T = Tick<Villager>
type B = Behavior<Villager>

const at = (p: Spot3): Vec3 => ({ x: p.x + 0.5, y: p.y, z: p.z + 0.5 })
const visible = (t: T) => t.brain.get('visible_mobs') ?? NOBODY
const poi = (t: T) => t.world.village?.poi
const now = (t: T): number => t.world.village?.now ?? t.now
const blockName = (t: T, x: number, y: number, z: number) => NAME_BY_BLOCK[BLOCK_OF[t.world.block(x, y, z)]] ?? ''
const isVillager = (f: Foe): f is Villager => kindOf(f) === 'villager'
/** 离它（格子）几格，三个方向加起来 */
const steps = (v: Villager, p: Spot3) => Math.abs(p.x - Math.floor(v.pos.x)) + Math.abs(p.y - Math.floor(v.pos.y)) + Math.abs(p.z - Math.floor(v.pos.z))

// ---------------------------------------------------------------- 感觉

/** 几格以内看见了算危险（VillagerHostilesSensor） */
const DANGER: Record<string, number> = { drowned: 8, evoker: 12, husk: 8, illusioner: 12, pillager: 15, ravager: 12, vex: 8, vindicator: 10, zoglin: 10, zombie: 8, zombie_villager: 8 }
const senseHostile: Sensor<Villager> = (t) => t.brain.set('nearest_hostile', visible(t).find((f) => t.mob.dist2To(seen(t.world, f)!) <= (DANGER[kindOf(f)] ?? -1) ** 2 && kindOf(f) in DANGER) as Mob | undefined)
/** 看得见的小孩（VillagerBabiesSensor） */
const senseBabies: Sensor<Villager> = (t) => t.brain.set('visible_villager_babies', [...visible(t).all()].filter((f): f is Villager => isVillager(f) && f.isBaby))
/** 身边的耕地（SecondaryPoiSensor，只有农民） */
const senseFields: Sensor<Villager> = (t) => {
  const what = professionOf(t.mob.job).second
  const out: Vec3[] = []
  const [x, y, z] = [Math.floor(t.mob.pos.x), Math.floor(t.mob.pos.y), Math.floor(t.mob.pos.z)]
  if (what) for (let i = -4; i <= 4; i++) for (let j = -2; j <= 2; j++) for (let k = -4; k <= 4; k++) if (blockName(t, x + i, y + j, z + k) === what) out.push({ x: x + i, y: y + j, z: z + k })
  t.brain.set('secondary_job_site', out)
}
/** 最近看见过铁傀儡（GolemSensor） */
const GOLEM_MEMORY = 599
const senseGolem: Sensor<Villager> = (t) => {
  if (t.brain.get('mobs')?.some((f) => kindOf(f) === 'iron_golem')) sawGolem(t.mob)
}
export const sawGolem = (v: Villager): void => v.brain.set('golem_detected_recently', true, GOLEM_MEMORY)

// ---------------------------------------------------------------- 找床、找工作

/**
 * 占一个地方（AcquirePoi）：48 格以内还有名额的，近的 5 个里挑走得到的。走不到的过一阵再试，越试隔得越久
 */
function acquire(want: (t: T) => (k: PlaceKind) => boolean, absent: Memory, into: 'home' | 'meeting_point' | 'potential_job_site', { adult = false, happy = false, ok = (_t: T, _p: Place): boolean => true } = {}): B {
  let next = 0
  const tries = new Map<string, { last: number; next: number; delay: number }>()
  return once((t) => {
    if (t.brain.has(absent) || t.brain.has(into) || (adult && t.mob.isBaby)) return false
    const n = now(t)
    if (next === 0 || next > n + 60) {
      next = n + Math.floor(t.random() * 20)
      return false
    }
    if (n < next) return false
    next = n + 20 + Math.floor(t.random() * 20)
    for (const [k, r] of tries) if (n - r.last >= 400) tries.delete(k)
    const kind = want(t)
    const mark = (p: Place) => {
      const r = tries.get(placeKey(p)) ?? { last: 0, next: 0, delay: 0 }
      r.delay = Math.min(r.delay + 40 + Math.floor(t.random() * 40), 400)
      tries.set(placeKey(p), { last: n, next: n + r.delay, delay: r.delay })
    }
    const list = (poi(t)?.near(t.mob.pos, 48, (p) => p.free > 0 && kind(p.kind) && (tries.get(placeKey(p))?.next ?? 0) <= n) ?? []).slice(0, 5).filter((p) => ok(t, p))
    const p = list.find((q) => t.mob.canReach(t.world, q, q.kind === 'meeting' ? 6 : 1))
    if (!p) {
      list.forEach(mark)
      return true
    }
    poi(t)!.take(p)
    tries.clear()
    t.brain.set(into, { x: p.x, y: p.y, z: p.z })
    if (happy) t.mob.show(t.world, 'happy')
    return true
  })
}
/** 走近了看看还在不在（ValidateNearbyPoi）：没了就忘掉；床上睡着别人就让给他 */
const validate = (what: 'home' | 'job_site' | 'potential_job_site' | 'meeting_point', kind: (t: T) => (k: PlaceKind) => boolean): B =>
  once((t) => {
    const p = t.brain.get(what)
    if (!p || toCenter2(p, t.mob.pos) >= 256) return false
    const q = poi(t)?.at(p)
    if (q === undefined) return true
    if (!q || !kind(t)(q.kind)) t.brain.forget(what)
    else if (q.kind === 'home' && propOf(t.world.block(p.x, p.y, p.z), 'occupied') === 'true' && !t.mob.asleep) {
      t.brain.forget(what)
      if (!sleeperAt(t, p)) poi(t)!.give(p)
    }
    return true
  })
const sleeperAt = (t: T, p: Spot3): boolean => !!t.world.nearMobs?.(t.mob.boxAround(p)).some((m) => kindOf(m) === 'villager' && (m as Villager).asleep)

/** 走去看中的工作方块（GoToPotentialJobSite） */
const goToJob = (speed: number): B =>
  lasting<Villager>({ potential_job_site: true }, [1200, 1200], {
    can: (t) => /^(idle|work|play)$/.test(t.brain.activity),
    keep: (t) => t.brain.has('potential_job_site'),
    tick: (t) => walkTo(t, { at: at(t.brain.get('potential_job_site')!) }, speed, 1, true),
    end: (t) => {
      const p = t.brain.get('potential_job_site')
      if (p) poi(t)?.give(p)
      t.brain.forget('potential_job_site')
    }
  })
/** 走到了：就干这一行（AssignProfessionFromJobSite） */
const takeJob: B = once((t) => {
  const p = t.brain.get('potential_job_site')
  if (!p || (toCenter2(p, t.mob.pos) >= 4 && !t.mob.fresh)) return false
  t.brain.forget('potential_job_site')
  t.brain.set('job_site', p)
  t.mob.show(t.world, 'happy')
  const kind = poi(t)?.at(p)?.kind
  if (t.mob.job === NONE && kind) t.mob.hire(kind, t.world)
  return true
})
/** 工作没了，又没做过买卖：失业（ResetProfession） */
const loseJob: B = once((t) => {
  const v = t.mob
  if (t.brain.has('job_site') || v.job === NONE || v.job === NITWIT || v.shop.xp !== 0 || v.level > 1) return false
  v.hire(NONE, t.world)
  return true
})
/** 看中的正好是旁边同行的饭碗（或者他找不着的）：让给他（YieldJobSite） */
const yieldJob = (speed: number): B =>
  once((t) => {
    const p = t.brain.get('potential_job_site')
    if (!p || t.brain.has('job_site') || t.mob.isBaby || t.mob.job !== NONE) return false
    const kind = poi(t)?.at(p)?.kind
    if (!kind) return true
    const o = (t.brain.get('mobs') ?? []).find((f): f is Villager => isVillager(f) && f !== t.mob && !f.dead && f.job === kind && !f.brain.has('potential_job_site') && (f.brain.has('job_site') ? samePlace(f.brain.get('job_site'), p) : f.canReach(t.world, p, 1)))
    if (!o) return true
    t.brain.forget('walk_target', 'look_target', 'potential_job_site')
    if (!o.brain.has('job_site')) {
      o.brain.set('walk_target', { to: { at: at(p) }, speed, close: 1 })
      o.brain.set('potential_job_site', p)
    }
    return true
  })
/** 两个人占着同一个工作方块：经验少的那个让出来（PoiCompetitorScan） */
const compete: B = once((t) => {
  const p = t.brain.get('job_site')
  if (!p) return false
  let best = t.mob
  for (const f of t.brain.get('mobs') ?? []) {
    if (!isVillager(f) || f === t.mob || f.dead || f.job !== t.mob.job || !samePlace(f.brain.get('job_site'), p)) continue
    const lost = best.shop.xp > f.shop.xp ? f : best
    lost.brain.forget('job_site')
    best = best.shop.xp > f.shop.xp ? best : f
  }
  return true
})

// ---------------------------------------------------------------- 走路

/** 往记着的地方走（SetWalkTargetFromBlockMemory）：远了分几段走；一直走不到就算了 */
const walkToPlace = (what: 'home' | 'job_site' | 'meeting_point', speed: number, close: number, far: number, tooLong: number): B =>
  once((t) => {
    const p = t.brain.get(what)
    if (!p || t.brain.has('walk_target')) return false
    const since = t.brain.get('cant_reach_walk_target_since')
    const giveUp = () => {
      poi(t)?.give(p)
      t.brain.forget(what)
      t.brain.set('cant_reach_walk_target_since', t.now)
    }
    if (since !== undefined && t.now - since > tooLong) giveUp()
    else if (steps(t.mob, p) > far) {
      let to: Vec3 | null = null
      for (let i = 0; i < 100 && (!to || steps(t.mob, { x: Math.floor(to.x), y: Math.floor(to.y), z: Math.floor(to.z) }) > far); i++) to = t.mob.toward(t.world, 15, 7, p.x + 0.5 - t.mob.pos.x, p.z + 0.5 - t.mob.pos.z)
      if (to) walkTo(t, { at: to }, speed, close)
      else giveUp()
    } else if (steps(t.mob, p) > close) walkTo(t, { at: at(p) }, speed, close)
    return true
  })
/** 随便走走，不离开村子太远（VillageBoundRandomStroll） */
const stay = (speed: number, h = 10, v = 7): B =>
  once((t) => {
    if (t.brain.has('walk_target')) return false
    const p = poi(t)
    const me = t.mob.pos
    let to: Vec3 | null = null
    if (p && !p.inVillage(me)) {
      // 周围 2 段以内有离村子更近的，就往那边走
      const home = p.near(me, 48, (q) => q.free < q.max)[0]
      if (home) to = t.mob.toward(t.world, h, v, home.x - me.x, home.z - me.z)
    }
    to ??= t.mob.somewhere(t.world, h, v)
    if (to) walkTo(t, { at: to }, speed, 0)
    return true
  })
/** 去照看记着的几处里随便一处（StrollToPoiList）：耕地 */
function tend(speed: number): B {
  let again = 0
  return once((t) => {
    const list = t.brain.get('secondary_job_site')
    const site = t.brain.get('job_site')
    if (!list || !site) return false
    const p = list[Math.floor(t.random() * list.length)]
    if (toCenter2(site, t.mob.pos) >= 36) return false
    if (t.now > again) {
      walkTo(t, { at: at(p) }, speed, 1)
      again = t.now + 100
    }
    return true
  })
}
/** 去最近的床那边（SetClosestHomeAsWalkTarget，没有家的时候） */
function nearBed(speed: number): B {
  let last = 0
  return once((t) => {
    if (t.brain.has('walk_target') || t.brain.has('home') || t.now - last < 20) return false
    const beds = poi(t)?.near(t.mob.pos, 48, (p) => p.kind === 'home') ?? []
    if (!beds.length || (beds[0].x - t.mob.pos.x) ** 2 + (beds[0].y - t.mob.pos.y) ** 2 + (beds[0].z - t.mob.pos.z) ** 2 <= 4) return false
    last = t.now + Math.floor(t.random() * 20)
    const p = beds.slice(0, 5).find((b) => t.mob.canReach(t.world, b, 1))
    if (p) walkTo(t, { at: at(p) }, speed, 1)
    return true
  })
}
/** 头顶看得见天吗 */
const openSky = (t: T, x: number, y: number, z: number): boolean => (t.world.hostile?.light(x, y, z)?.sky ?? 0) >= 15
/** 在屋里走来走去（InsideBrownianWalk） */
const pace = (speed: number): B =>
  once((t) => {
    const [x, y, z] = [Math.floor(t.mob.pos.x), Math.floor(t.mob.pos.y), Math.floor(t.mob.pos.z)]
    if (t.brain.has('walk_target') || openSky(t, x, y, z)) return false
    const list: Vec3[] = []
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (!openSky(t, x + i, y + j, z + k) && t.mob.stands(t.world, x + i, y + j, z + k)) list.push({ x: x + i + 0.5, y: y + j, z: z + k + 0.5 })
    if (list.length) walkTo(t, { at: list[Math.floor(t.random() * list.length)] }, speed, 0)
    return true
  })
/** 出了村子就回去（GoToClosestVillage） */
const backToVillage = (speed: number): B =>
  once((t) => {
    const p = poi(t)
    if (!p || t.brain.has('walk_target') || p.inVillage(t.mob.pos)) return false
    const home = p.near(t.mob.pos, 64, (q) => q.free < q.max)[0]
    const to = home && t.mob.toward(t.world, 15, 7, home.x - t.mob.pos.x, home.z - t.mob.pos.z)
    if (!to) return false
    walkTo(t, { at: to }, speed, 4)
    return true
  })

/**
 * 开门、关门（InteractWithDoor）：路上前面两格有关着的木门就推开；自己开的门，走过去两格以外、后面没人跟着进来就关上
 */
export function doors(): B {
  const mine = new Map<string, Spot3>()
  const set = (t: T, p: Spot3, open: boolean) => {
    const s = t.world.block(p.x, p.y, p.z)
    if (!isWoodenDoor(s) || (propOf(s, 'open') === 'true') === open) return false
    const half = propOf(s, 'half') === 'lower' ? 1 : -1
    t.world.setBlock(p.x, p.y, p.z, withState(s, { open }))
    const o = t.world.block(p.x, p.y + half, p.z)
    if (isWoodenDoor(o)) t.world.setBlock(p.x, p.y + half, p.z, withState(o, { open }))
    return true
  }
  return {
    running: false,
    start(t) {
      const v = t.mob
      const path = v.asleep ? [] : v.ahead
      const [x, y, z] = [Math.floor(v.pos.x), Math.floor(v.pos.y + 0.01), Math.floor(v.pos.z)]
      const near = [{ x, y, z }, ...path.slice(0, 2)]
      for (const n of path.slice(0, 2)) {
        const p = { x: n.x, y: n.y, z: n.z }
        if ((p.x + 0.5 - v.pos.x) ** 2 + (p.z + 0.5 - v.pos.z) ** 2 < 4 && isWoodenDoor(t.world.block(p.x, p.y, p.z))) {
          set(t, p, true)
          mine.set(placeKey(p), p)
        }
      }
      for (const [k, p] of mine) {
        if (near.some((n) => n.x === p.x && n.y === p.y && n.z === p.z)) continue
        const gone = toCenter2(p, v.pos) >= 9
        const waits = (t.brain.get('mobs') ?? []).some((f) => isVillager(f) && toCenter2(p, f.pos) < 4 && [{ x: Math.floor(f.pos.x), y: Math.floor(f.pos.y), z: Math.floor(f.pos.z) }, ...f.ahead.slice(0, 2)].some((n) => n.x === p.x && n.y === p.y && n.z === p.z))
        if (!gone && !waits) set(t, p, false)
        if (gone || !waits) mine.delete(k)
      }
      return false
    },
    tick() {},
    stop() {}
  }
}

// ---------------------------------------------------------------- 上班

/** 干活（WorkAtPoi）：两秒多试一次，一半的机会；该补货就补货 */
function work(): B {
  let last = 0
  return once((t) => {
    const site = t.brain.get('job_site')
    if (!site || now(t) - last < 300 || t.random() < 0.5) return false
    last = now(t)
    if (toCenter2(site, t.mob.pos) >= 1.73 * 1.73) return false
    t.brain.set('last_worked_at_poi', now(t))
    t.brain.set('look_target', { at: { x: site.x + 0.5, y: site.y + 0.5, z: site.z + 0.5 } })
    t.mob.noise.call(`villager.work_${t.mob.job.replace(/^.*:/, '')}`)
    if (t.mob.job === FARMER) t.mob.bakeBread(t.world)
    const w = t.world.village
    if (w && t.mob.shop.wants(w.now, w.day)) {
      t.mob.stopTrading()
      t.mob.shop.restock(w.now)
    }
    return true
  })
}

const CROP: Record<string, number> = { 'minecraft:wheat': 7, 'minecraft:carrots': 7, 'minecraft:potatoes': 7, 'minecraft:beetroots': 3, 'minecraft:torchflower_crop': 2 }
const ripe = (t: T, p: Vec3) => Number(propOf(t.world.block(p.x, p.y, p.z), 'age') ?? 0) >= (CROP[blockName(t, p.x, p.y, p.z)] ?? 99)
const around = (v: Villager): Vec3[] => {
  const out: Vec3[] = []
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) out.push({ x: Math.floor(v.pos.x + i), y: Math.floor(v.pos.y + j), z: Math.floor(v.pos.z + k) })
  return out
}
/** 收庄稼、种地（HarvestFarmland） */
function harvest(): B {
  let list: Vec3[] = []
  let goal: Vec3 | null = null
  let again = 0
  let worked = 0
  const useful = (t: T, p: Vec3) => ripe(t, p) || (t.world.block(p.x, p.y, p.z) === 0 && blockName(t, p.x, p.y - 1, p.z) === 'minecraft:farmland')
  const next = (t: T) => (list.length ? list[Math.floor(t.random() * list.length)] : null)
  const go = (t: T) => walkTo(t, { at: at(goal!) }, 0.5, 1, true)
  return lasting<Villager>({ look_target: false, walk_target: false, secondary_job_site: true }, [60, 60], {
    can: (t) => {
      if (t.world.griefing === false || t.mob.job !== FARMER) return false
      list = around(t.mob).filter((p) => useful(t, p))
      goal = next(t)
      return !!goal
    },
    begin: (t) => {
      if (t.now > again && goal) go(t)
    },
    keep: () => worked < 200,
    tick: (t) => {
      if (goal && toCenter2(goal, t.mob.pos) >= 1) {
        worked++
        return
      }
      if (goal && t.now > again) {
        // 看的是动手之前的样子：这一 tick 收，下一 tick 种，再下一 tick 去下一格
        const was = { crop: CROP[blockName(t, goal.x, goal.y, goal.z)] !== undefined, ripe: ripe(t, goal), empty: t.world.block(goal.x, goal.y, goal.z) === 0 }
        if (was.ripe) t.world.village?.harvest(goal.x, goal.y, goal.z)
        if (was.empty && blockName(t, goal.x, goal.y - 1, goal.z) === 'minecraft:farmland') {
          const seed = t.mob.takeSeed()
          if (seed) t.world.village?.plant(goal.x, goal.y, goal.z, seed)
        }
        if (was.crop && !was.ripe) {
          list = list.filter((p) => p !== goal)
          goal = next(t)
          if (goal) {
            again = t.now + 20
            go(t)
          }
        }
      }
      worked++
    },
    end: (t) => {
      t.brain.forget('look_target', 'walk_target')
      worked = 0
      again = t.now + 40
    }
  })
}
/** 撒骨粉（UseBonemeal） */
function fertilize(): B {
  let goal: Vec3 | null = null
  let next = 0
  let last = 0
  let worked = 0
  const find = (t: T): Vec3 | null => {
    let n = 0
    let got: Vec3 | null = null
    for (const p of around(t.mob)) if (CROP[blockName(t, p.x, p.y, p.z)] !== undefined && !ripe(t, p) && Math.floor(t.random() * ++n) === 0) got = p
    return got
  }
  const go = (t: T) => goal && walkTo(t, { at: at(goal) }, 0.5, 1, true)
  return lasting<Villager>({ look_target: false, walk_target: false }, [60, 60], {
    can: (t) => t.now % 10 === 0 && (last === 0 || last + 160 <= t.now) && t.mob.count('minecraft:bone_meal') > 0 && !!(goal = find(t)),
    begin: (t) => {
      go(t)
      next = t.now
      worked = 0
    },
    keep: () => worked < 80 && !!goal,
    tick: (t) => {
      if (t.now < next || toCenter2(goal!, t.mob.pos) >= 1) return
      if (t.mob.count('minecraft:bone_meal') && t.world.village?.grow(goal!.x, goal!.y, goal!.z)) {
        t.mob.drop('minecraft:bone_meal', 1)
        goal = find(t)
        go(t)
        next = t.now + 40
      }
      worked++
    },
    end: (t) => (last = t.now)
  })
}

// ---------------------------------------------------------------- 和人打交道

/** 盯着附近的人，记着想和他打交道（SetLookAndInteract） */
const notice = (range: number): B =>
  once((t) => {
    if (t.brain.has('interaction_target')) return false
    const foe = visible(t).find((f) => f === 'player' && t.mob.dist2To(seen(t.world, f)!) <= range * range)
    if (!foe) return false
    t.brain.set('interaction_target', foe)
    t.brain.set('look_target', { foe })
    return true
  })
/** 你手里拿着我要的东西：把能换的举起来给你看（ShowTradesToPlayer） */
function showOff(min: number, max: number): B {
  let left = 0
  let held: string | null = null
  let list: string[] = []
  let turn = 0
  return lasting<Villager>({ interaction_target: true }, [min, max], {
    can: (t) => t.brain.get('interaction_target') === 'player' && !t.mob.isBaby && t.mob.within(t.world, 'player', Math.sqrt(17)),
    keep: (t) => t.brain.get('interaction_target') === 'player' && left > 0 && t.mob.within(t.world, 'player', Math.sqrt(17)),
    begin: () => {
      left = 40
      held = null
      list = []
      turn = 0
    },
    tick: (t) => {
      t.brain.set('look_target', { foe: 'player' })
      const item = t.world.player?.held ?? null
      if (item !== held) {
        held = item
        list = item ? t.mob.goods(item) : []
        turn = 0
        if (list.length) left = 900
      }
      if (list.length) t.mob.showing = list[Math.floor(turn++ / 40) % list.length]
      else {
        t.mob.showing = null
        left = Math.min(left, 40)
      }
      left--
    },
    end: (t) => {
      t.mob.showing = null
      t.brain.forget('interaction_target')
    }
  })
}
/** 正在做买卖：跟着客人，看着他（LookAndFollowTradingPlayerSink） */
const attend = (speed: number): B => {
  const busy = (t: T) => !!t.mob.customer && !t.mob.dead && !t.mob.body.inWater && t.mob.within(t.world, 'player', 4)
  const face = (t: T) => {
    t.brain.set('walk_target', { to: { foe: 'player' }, speed, close: 2 })
    t.brain.set('look_target', { foe: 'player' })
  }
  return lasting<Villager>({}, [1e9, 1e9], { can: busy, keep: busy, begin: face, tick: face, end: (t) => t.brain.forget('walk_target', 'look_target') })
}
/** 两个村民聊天、分东西（TradeWithVillager） */
function chat(): B {
  let extra: string[] = []
  const other = (t: T): Villager | null => {
    const f = t.brain.get('interaction_target')
    return f && isVillager(f) && !f.dead && !f.removed ? f : null
  }
  const close = (t: T, o: Villager) => {
    walkTo(t, { foe: o }, 0.5, 2, true)
    o.brain.set('look_target', { foe: t.mob })
    o.brain.set('walk_target', { to: { foe: t.mob }, speed: 0.5, close: 2 })
  }
  return lasting<Villager>({ interaction_target: true }, [60, 60], {
    can: (t) => !!other(t) && visible(t).has(other(t)!),
    keep: (t) => !!other(t),
    begin: (t) => {
      const o = other(t)!
      close(t, o)
      const mine = professionOf(t.mob.job).wants ?? []
      extra = (professionOf(o.job).wants ?? []).filter((i) => !mine.includes(i))
    },
    tick: (t) => {
      const o = other(t)!
      if (t.mob.dist2To(o.pos) > 5) return
      close(t, o)
      t.mob.gossipWith(t.world, o)
      if (t.mob.foodPoints >= 24 && (t.mob.job === FARMER || o.foodPoints < 12)) t.mob.share(t.world, Object.keys(FOOD), o)
      if (o.job === FARMER && t.mob.count('minecraft:wheat') > maxStack('minecraft:wheat') / 2) t.mob.share(t.world, ['minecraft:wheat'], o)
      if (extra.length && extra.some((i) => t.mob.count(i) > 0)) t.mob.share(t.world, extra, o)
    }
  })
}
/** 吃一样东西顶几分饱（原版 Villager.FOOD_POINTS） */
export const FOOD: Record<string, number> = { 'minecraft:bread': 4, 'minecraft:potato': 1, 'minecraft:carrot': 1, 'minecraft:beetroot': 1 }

/** 看上了谁（InteractWith(…, BREED_TARGET)） */
const court = (range: number, speed: number, close: number): B =>
  once((t) => {
    if (t.brain.has('walk_target') || !t.mob.canBreed) return false
    const foe = visible(t).find((f) => isVillager(f) && f.canBreed && t.mob.dist2To(f.pos) <= range * range)
    if (!foe) return false
    t.brain.set('breed_target', foe as Mob)
    walkTo(t, { foe }, speed, close, true)
    return true
  })
/** 生孩子（VillagerMakeLove）：吃饱了、附近还有空床才生得出来 */
function makeLove(): B {
  let at0 = 0
  const mate = (t: T): Villager | null => {
    const o = t.brain.get('breed_target') as Villager | undefined
    return o && isVillager(o) && !o.dead && !o.removed && visible(t).has(o) && t.mob.canBreed && o.canBreed ? o : null
  }
  const close = (t: T, o: Villager) => {
    walkTo(t, { foe: o }, 0.5, 2, true)
    o.brain.set('look_target', { foe: t.mob })
    o.brain.set('walk_target', { to: { foe: t.mob }, speed: 0.5, close: 2 })
  }
  return lasting<Villager>({ breed_target: true }, [350, 350], {
    can: (t) => !!mate(t),
    keep: (t) => t.now <= at0 && !!mate(t),
    begin: (t) => {
      const o = mate(t)!
      close(t, o)
      for (const v of [t.mob, o]) v.show(t.world, 'heart')
      at0 = t.now + 275 + Math.floor(t.random() * 50)
    },
    tick: (t) => {
      const o = mate(t)!
      if (t.mob.dist2To(o.pos) > 5) return
      close(t, o)
      if (t.now >= at0) {
        t.mob.eatAndDigest()
        o.eatAndDigest()
        birth(t, o)
      } else if (t.random() < 1 / 35) for (const v of [t.mob, o]) v.show(t.world, 'heart')
    },
    end: (t) => t.brain.forget('breed_target')
  })
}
function birth(t: T, o: Villager): void {
  const bed = poi(t)?.near(t.mob.pos, 48, (p) => p.free > 0 && p.kind === 'home').find((p) => t.mob.canReach(t.world, p, 1))
  if (!bed) {
    for (const v of [t.mob, o]) v.show(t.world, 'angry')
    return
  }
  poi(t)!.take(bed)
  const baby = t.mob.child(o, t.world)
  t.mob.age = o.age = 6000
  baby.brain.set('home', { x: bed.x, y: bed.y, z: bed.z })
  t.world.village?.born(t.mob, baby)
  baby.show(t.world, 'heart')
}
/** 在钟旁边找人聊（SocializeAtBell） */
const socialize: B = once((t) => {
  const p = t.brain.get('meeting_point')
  if (!p || t.brain.has('interaction_target') || t.random() >= 0.01 || toCenter2(p, t.mob.pos) >= 16) return false
  const foe = visible(t).find((f) => isVillager(f) && t.mob.dist2To(f.pos) <= 32)
  if (!foe) return true
  t.brain.set('interaction_target', foe)
  walkTo(t, { foe }, 0.3, 1, true)
  return true
})

// ---------------------------------------------------------------- 睡觉

const sleep = (): B => {
  let ready = 0
  return lasting<Villager>({ home: true }, [1e9, 1e9], {
    can: (t) => {
      const p = t.brain.get('home')!
      if (t.mob.riding) return false
      const woke = t.brain.get('last_woken')
      if (woke !== undefined && now(t) - woke > 0 && now(t) - woke < 100) return false
      const s = t.world.block(p.x, p.y, p.z)
      return toCenter2(p, t.mob.pos) < 4 && /_bed$/.test(NAME_BY_BLOCK[BLOCK_OF[s]]) && propOf(s, 'occupied') !== 'true'
    },
    keep: (t) => {
      const p = t.brain.get('home')
      return !!p && t.brain.activity === 'rest' && t.mob.pos.y > p.y + 0.4 && toCenter2(p, t.mob.pos) < 1.14 * 1.14
    },
    begin: (t) => {
      ready = 0
      t.mob.lieDown(t.world, t.brain.get('home')!)
    },
    tick: (t) => {
      if (ready++ === 0) t.brain.set('last_slept', now(t))
    },
    end: (t) => t.mob.getUp(t.world)
  })
}
/** 不该睡了就起来（WakeUp） */
const wake: B = once((t) => {
  if (t.brain.activity === 'rest' || !t.mob.asleep) return false
  t.mob.getUp(t.world)
  return true
})

// ---------------------------------------------------------------- 害怕

const scared = (t: T) => t.brain.has('hurt_by') || t.brain.has('nearest_hostile')
/** 挨打了、看见怪物了：别的都放下（VillagerPanicTrigger）；5 秒一次想叫个铁傀儡来（3 个人就够） */
const panic: B = {
  running: false,
  start(t) {
    if (!scared(t)) return false
    this.running = true
    if (t.brain.activity !== 'panic') {
      t.brain.forget('walk_target', 'look_target', 'breed_target', 'interaction_target')
      t.mob.halt()
      t.brain.become('panic')
    }
    return true
  },
  tick(t) {
    if (!scared(t)) this.running = false
    else if (now(t) % 100 === 0) t.mob.callGolem(t.world, 3)
  },
  stop() {
    this.running = false
  }
}
/** 没事了（VillagerCalmDown）：没人打、怪物不在、打人的离开 6 格 */
const calmDown: B = once((t) => {
  const by = t.brain.get('hurt_by_entity')
  const p = by && seen(t.world, by)
  if (t.brain.has('hurt_by') || t.brain.has('nearest_hostile') || (p && t.mob.dist2To(p) <= 36)) return true
  t.brain.forget('hurt_by', 'hurt_by_entity')
  t.brain.become(plan(t.world.village?.day ?? 0, t.mob.isBaby))
  return true
})
/** 听见钟响了（ReactToBell） */
const hearBell: B = once((t) => {
  if (!t.brain.has('heard_bell_time')) return false
  if (t.brain.activity !== 'hide') t.brain.become('hide')
  return true
})
/** 躲多久（SetHiddenState）：到了藏身的地方 15 秒，或者钟响过 15 秒 */
function hidden(secs: number, close: number): B {
  let hid = 0
  return once((t) => {
    const place = t.brain.get('hiding_place')
    const rang = t.brain.get('heard_bell_time')
    if (!place || rang === undefined) return false
    const over = rang + 300 <= now(t)
    if (hid > secs * 20 || over) {
      t.brain.forget('heard_bell_time', 'hiding_place')
      t.brain.become(plan(t.world.village?.day ?? 0, t.mob.isBaby))
      hid = 0
      return true
    }
    if (Math.sqrt((place.x - t.mob.pos.x) ** 2 + (place.y - t.mob.pos.y) ** 2 + (place.z - t.mob.pos.z) ** 2) < close) hid++
    return true
  })
}
/** 找地方躲（LocateHidingPlace）：最近的床，没有就回自己家 */
const hide = (r: number, speed: number, close: number): B =>
  once((t) => {
    if (t.brain.has('walk_target') || t.brain.has('hiding_place')) return false
    const beds = poi(t)?.near(t.mob.pos, r, (p) => p.kind === 'home') ?? []
    const p = beds.find((b) => (b.x - t.mob.pos.x) ** 2 + (b.y - t.mob.pos.y) ** 2 + (b.z - t.mob.pos.z) ** 2 <= (close + 1) ** 2) ?? beds[Math.floor(t.random() * beds.length)] ?? t.brain.get('home')
    if (!p) return true
    t.brain.forget('look_target', 'breed_target', 'interaction_target')
    t.brain.set('hiding_place', { x: p.x, y: p.y, z: p.z })
    if (toCenter2(p, t.mob.pos) >= close * close) walkTo(t, { at: at(p) }, speed, close)
    return true
  })

// ---------------------------------------------------------------- 小孩

/** 捉人（PlayTagWithOtherKids）：有人追我就跑，不然去追没太多人追的那个 */
const tag: B = once((t) => {
  const kids = t.brain.get('visible_villager_babies') as Villager[] | undefined
  if (!kids || t.brain.has('walk_target') || t.random() >= 0.1) return false
  const chased = (k: Villager) => kids.filter((o) => o.brain.get('interaction_target') === k).length
  if (kids.some((k) => k.brain.get('interaction_target') === t.mob)) {
    const to = t.mob.somewhere(t.world, 20, 8)
    if (to) walkTo(t, { at: to }, 0.6, 0)
    return true
  }
  const foe = kids.filter((k) => chased(k) > 0 && chased(k) <= 5).sort((a, b) => chased(a) - chased(b))[0] ?? kids[0]
  t.brain.set('interaction_target', foe)
  walkTo(t, { foe }, 0.6, 1, true)
  return true
})

// ---------------------------------------------------------------- 装起来

/** 到点了就换（UpdateActivityFromSchedule）：1 秒看一次 */
function schedule(): B {
  let last = -Infinity
  return once((t) => {
    if (t.now - last <= 20) return true
    last = t.now
    const want = plan(t.world.village?.day ?? 0, t.mob.isBaby)
    if (t.brain.activity !== want) t.brain.become(want)
    return true
  })
}
const is = (kind: string) => (_t: T, f: Foe) => kindOf(f) === kind
const CREATURE = /^(pig|cow|sheep|chicken|horse|donkey|mule|wolf|cat|ocelot|strider)$/
/** 看看周围（getFullLookBehavior） */
const gaze = (): B =>
  oneOf<Villager>([
    [lookAtSomeone(is('cat') as never, 8) as B, 8],
    [lookAtSomeone(is('villager') as never, 8) as B, 2],
    [lookAtSomeone(is('player') as never, 8) as B, 2],
    [lookAtSomeone(((_t: T, f: Foe) => CREATURE.test(kindOf(f))) as never, 8) as B, 1],
    [lookAtSomeone(((_t: T, f: Foe) => kindOf(f) in DANGER) as never, 8) as B, 1],
    [rest<Villager>(30, 60), 2]
  ])
/** 偶尔看一眼（getMinimalLookBehavior） */
const glance = (): B => oneOf<Villager>([[lookAtSomeone(is('villager') as never, 8) as B, 2], [lookAtSomeone(is('player') as never, 8) as B, 2], [rest<Villager>(30, 60), 8]])

const SPEED = 0.5
/** 按职业、年纪把一天装好（原版 registerBrainGoals）。换职业、长大了要重装 */
export function wire(v: Villager): void {
  const b = v.brain
  b.rewire()
  const job = v.job
  const own = professionOf(job)
  const farmer = job === FARMER
  const held = () => (k: PlaceKind) => k === job
  // 找工作：没工作的什么都行，有工作的只找自己这一行的，傻子不找
  const seeks = () => (k: PlaceKind) => k !== 'home' && k !== 'meeting' && (job === NONE || k === own.id)
  const add = (a: Parameters<typeof b.when>[0], need: Memory | null, list: [number, B][]) => list.forEach(([p, x]) => b.when(a, p, [x as Behavior<unknown>], need))

  add('core', null, [
    [0, doors()],
    [0, look() as B],
    [0, panic],
    [0, wake],
    [0, hearBell],
    [0, validate('job_site', held)],
    [0, validate('potential_job_site', seeks)],
    [1, walk() as B],
    [2, compete],
    [3, attend(SPEED)],
    [5, fetch(SPEED, 4)],
    ...(job === NITWIT ? [] : ([[6, acquire(seeks, 'job_site', 'potential_job_site', { adult: true })]] as [number, B][])),
    [7, goToJob(SPEED)],
    [8, yieldJob(SPEED)],
    [10, acquire(() => (k) => k === 'home', 'home', 'home', { happy: true, ok: (t, p) => propOf(t.world.block(p.x, p.y, p.z), 'occupied') !== 'true' })],
    [10, acquire(() => (k) => k === 'meeting', 'meeting_point', 'meeting_point', { adult: true, happy: true })],
    [10, takeJob],
    [10, loseJob]
  ])
  if (v.isBaby)
    add('play', null, [
      [0, walk([80, 120]) as B],
      [5, gaze()],
      [5, tag],
      [5, oneOf<Villager>([[visit('villager', 8, SPEED, 2) as B, 2], [visit('cat', 8, SPEED, 2) as B, 1], [stay(SPEED), 1], [walkWhereLooking(SPEED, 2) as B, 1], [rest<Villager>(20, 40), 2]], { visible_villager_babies: false })],
      [99, schedule()]
    ])
  else
    add('work', 'job_site', [
      [2, walkToPlace('job_site', SPEED, 9, 100, 1200)],
      [5, glance()],
      [
        5,
        oneOf<Villager>([
          [work(), 7],
          [strollAround(0.4, 4, 'job_site') as B, 2],
          [strollHome(0.4, 1, 10, 'job_site') as B, 5],
          [tend(SPEED), 5],
          [harvest(), farmer ? 2 : 5],
          [fertilize(), farmer ? 4 : 7]
        ])
      ],
      [10, showOff(400, 1600)],
      [10, notice(4)],
      [99, schedule()]
    ])
  add('meet', 'meeting_point', [
    [2, t2(strollAround(0.4, 40, 'meeting_point') as B, socialize)],
    [2, walkToPlace('meeting_point', SPEED, 6, 100, 200)],
    [3, validate('meeting_point', () => (k) => k === 'meeting')],
    [3, oneOf<Villager>([[chat(), 1]], {}, ['interaction_target'])],
    [5, gaze()],
    [10, showOff(400, 1600)],
    [10, notice(4)],
    [99, schedule()]
  ])
  add('rest', null, [
    [2, walkToPlace('home', SPEED, 1, 150, 1200)],
    [3, validate('home', () => (k) => k === 'home')],
    [3, sleep()],
    [5, oneOf<Villager>([[nearBed(SPEED), 1], [pace(SPEED), 4], [backToVillage(SPEED), 2], [rest<Villager>(20, 40), 2]], { home: false })],
    [5, glance()],
    [99, schedule()]
  ])
  add('idle', null, [
    [2, oneOf<Villager>([[visit('villager', 8, SPEED, 2) as B, 2], [court(8, SPEED, 2), 1], [visit('cat', 8, SPEED, 2) as B, 1], [stay(SPEED), 1], [walkWhereLooking(SPEED, 2) as B, 1], [rest<Villager>(30, 60), 1]])],
    [3, notice(4)],
    [3, showOff(400, 1600)],
    [3, oneOf<Villager>([[chat(), 1]], {}, ['interaction_target'])],
    [3, oneOf<Villager>([[makeLove(), 1]], {}, ['breed_target'])],
    [5, gaze()],
    [99, schedule()]
  ])
  add('panic', null, [
    [0, calmDown],
    [1, awayFrom('nearest_hostile', SPEED * 1.5, 6, false) as B],
    [1, awayFrom('hurt_by_entity', SPEED * 1.5, 6, false) as B],
    [3, stay(SPEED * 1.5, 2, 2)],
    [5, glance()]
  ])
  add('hide', null, [
    [0, hidden(15, 3)],
    [1, hide(32, SPEED * 1.25, 2)],
    [5, glance()]
  ])
}
/** 两件事随便先试哪个（原版 TriggerGate.triggerOneShuffled） */
const t2 = (a: B, b: B): B => once((t) => (t.random() < 0.5 ? a.start(t) || b.start(t) : b.start(t) || a.start(t)))
/** 走过去捡（GoToWantedItem）：r 格以内 */
const fetch = (speed: number, r: number): B =>
  once((t) => {
    const item = t.brain.get('nearest_visible_wanted_item')
    if (!item || item.removed || t.mob.dist2To(item.pos) >= r * r || t.brain.has('walk_target')) return false
    t.brain.set('look_target', { item })
    t.brain.set('walk_target', { to: { item }, speed, close: 0 })
    return true
  })

export const SENSORS: [Sensor<Villager>, number][] = [
  [senseHostile, 20],
  [senseBabies, 20],
  [senseFields, 40],
  [senseGolem, 200]
]
