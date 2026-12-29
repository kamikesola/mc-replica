import type { MoveInput } from '../control/movement'
import type { Vec3 } from '../control/physics'
import type { ItemEntity } from '../items/entities'
import type { Mob, MobPlayer, MobWorld } from './mob'

/**
 * “大脑”（v31，原版 Brain）。
 *
 * 僵尸、骷髅的 AI 是一串按优先级排好的目标（Goal，见 monster.ts）。猪灵、疣猪兽、村民这些后来加的生物换了一套，分四样东西：
 *   记忆 Memories     “在生谁的气”“看中了哪个东西”……每一条可以有期限，到期就忘
 *   感觉 Sensor       每 20 tick 看一圈周围，写进记忆
 *   行为 Behavior     看记忆满不满足条件，满足就做；做的结果多半也是写记忆（“走到那去”就是写一条 walk_target）
 *   状态 Activity     闲着、打架、逃跑……同一时间只有一种（core 一直在）。每种状态带一组行为；要有某条记忆才能进，离开时把它忘掉
 *
 * 每 tick：忘掉过期的 → 感觉 → 没在做的行为看看能不能开始 → 正在做的继续。然后生物自己按先后挑一个能进的状态。
 * 好处是互相不用认识：想让它多一种反应，加一条行为就行，别的不用动。
 *
 * 这里只有机器；通用的感觉和行为在 brainParts.ts，猪灵的在 piglins.ts，疣猪兽的在 hoglin.ts。
 */

/** 生物眼里的活物：玩家只有一个，用 'player' 代替；别的就是那只生物 */
export type Foe = Mob | 'player'

/** 看哪里、往哪走：盯着一个会动的，或者一个不动的点 */
export type Spot = { foe: Foe } | { item: ItemEntity } | { at: Vec3 }

export interface Walk {
  to: Spot
  speed: number
  /** 离它几格就算到了（曼哈顿距离，按格子算） */
  close: number
}

/** 记得住的东西。名字照原版的 MemoryModuleType */
export interface Memories {
  look_target: Spot
  walk_target: Walk
  /** 从第几 tick 起走不到 */
  cant_reach_walk_target_since: number
  attack_target: Foe
  attack_cooling_down: true
  /** 周围所有活物，近的在前 */
  mobs: Foe[]
  /** 其中看得见的 */
  visible_mobs: Visible
  nearest_visible_player: 'player'
  nearest_visible_targetable_player: 'player'
  hurt_by: true
  hurt_by_entity: Foe
  nearest_visible_wanted_item: ItemEntity
  interaction_target: Foe
  avoid_target: Foe
  nearest_visible_adult: Mob
  breed_target: Mob
  /** 家：蛮兵站岗的那一格（v32） */
  home: Vec3
  // 猪灵
  angry_at: Foe
  admiring_item: true
  time_trying_to_reach_admire_item: number
  disable_walk_to_admire_item: true
  admiring_disabled: true
  hunted_recently: true
  celebrate_location: Vec3
  dancing: true
  ate_recently: true
  nearest_visible_nemesis: Mob
  nearest_visible_huntable_hoglin: Mob
  nearest_visible_baby_hoglin: Mob
  nearest_visible_zombified: Mob
  nearest_targetable_player_not_wearing_gold: 'player'
  nearest_player_holding_wanted_item: 'player'
  nearby_adult_piglins: Mob[]
  nearest_visible_adult_piglins: Mob[]
  visible_adult_piglin_count: number
  visible_adult_hoglin_count: number
  nearest_repellent: Vec3
  // 村民（v40）。地方都是那一格方块的坐标（整数）；时间是世界的第几 tick
  job_site: Vec3
  potential_job_site: Vec3
  meeting_point: Vec3
  secondary_job_site: Vec3[]
  hiding_place: Vec3
  visible_villager_babies: Mob[]
  nearest_hostile: Mob
  heard_bell_time: number
  golem_detected_recently: true
  last_slept: number
  last_woken: number
  last_worked_at_poi: number
  // 疣猪兽
  nearest_visible_adult_piglin: Mob
  nearest_visible_adult_hoglins: Mob[]
  pacified: true
}
export type Memory = keyof Memories

/** 看得见谁（原版 NearestVisibleLivingEntities）：问到了才去看，看过的记住，到下一次感觉为止 */
export class Visible {
  private readonly seen = new Map<Foe, boolean>()
  constructor(
    readonly list: readonly Foe[] = [],
    private readonly look: (f: Foe) => boolean = () => false
  ) {}
  has(f: Foe): boolean {
    return this.list.includes(f) && this.sees(f)
  }
  find(ok: (f: Foe) => boolean): Foe | undefined {
    return this.list.find((f) => ok(f) && this.sees(f))
  }
  *all(): Iterable<Foe> {
    for (const f of this.list) if (this.sees(f)) yield f
  }
  private sees(f: Foe): boolean {
    let v = this.seen.get(f)
    if (v === undefined) this.seen.set(f, (v = this.look(f)))
    return v
  }
}
export const NOBODY = new Visible()

export type Activity = 'core' | 'idle' | 'fight' | 'avoid' | 'celebrate' | 'admire_item' | 'work' | 'play' | 'meet' | 'rest' | 'panic' | 'hide'

/** 这一 tick 的东西：行为、感觉都从这里拿 */
export interface Tick<E> {
  mob: E
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  brain: Brain<any>
  world: MobWorld
  random: () => number
  /** 打乱行为顺序用的。原版是另一个随机数生成器；平时和 random 一样，对照的时候分开 */
  shuffle: () => number
  /** 这个大脑转了多少 tick */
  now: number
  /** 自己控制移动（弩手往后退）写这里 */
  input: MoveInput
}

export interface Behavior<E> {
  running: boolean
  start(t: Tick<E>): boolean
  tick(t: Tick<E>): void
  stop(t: Tick<E>): void
}

/** 做一下就完的行为（原版 OneShot）：run 返回做没做成 */
export function once<E>(run: (t: Tick<E>) => boolean): Behavior<E> {
  return {
    running: false,
    start(t) {
      return (this.running = run(t))
    },
    tick() {
      this.running = false
    },
    stop() {
      this.running = false
    }
  }
}
/** 满足条件才试这个行为（原版 BehaviorBuilder.triggerIf） */
export const when = <E>(ok: (t: Tick<E>) => boolean, b: Behavior<E>): Behavior<E> => once((t) => ok(t) && b.start(t))

/** 要做一阵的行为（原版 Behavior）：最多 min..max tick；needs：哪些记忆必须有（true）、必须没有（false） */
export function lasting<E>(
  needs: Partial<Record<Memory, boolean>>,
  [min, max]: readonly [number, number],
  on: { can?(t: Tick<E>): boolean; keep?(t: Tick<E>): boolean; begin?(t: Tick<E>): void; tick?(t: Tick<E>): void; end?(t: Tick<E>): void }
): Behavior<E> {
  let until = 0
  const wants = Object.entries(needs) as [Memory, boolean][]
  return {
    running: false,
    start(t) {
      if (!wants.every(([m, want]) => t.brain.has(m) === want) || on.can?.(t) === false) return false
      this.running = true
      until = t.now + min + Math.floor(t.random() * (max + 1 - min))
      on.begin?.(t)
      return true
    },
    tick(t) {
      if (t.now <= until && on.keep?.(t)) on.tick?.(t)
      else this.stop(t)
    },
    stop(t) {
      this.running = false
      on.end?.(t)
    }
  }
}

/** 歇着（原版 DoNothing） */
export function rest<E>(min: number, max: number): Behavior<E> {
  return lasting<E>({}, [min, max], { keep: () => true })
}

/** 随机挑一个能做的来做，做完再挑（原版 RunOne）：权重大的更可能排在前面。needs：哪些记忆必须有、必须没有；after：做完忘掉哪些（v40） */
export function oneOf<E>(items: [Behavior<E>, number][], needs: Partial<Record<Memory, boolean>> = {}, after: Memory[] = []): Behavior<E> {
  const wants = Object.entries(needs) as [Memory, boolean][]
  let list = items // 原版是在上一次排好的顺序上再抽
  return {
    running: false,
    start(t) {
      if (!wants.every(([m, want]) => t.brain.has(m) === want)) return false
      this.running = true
      list = list.map((it) => ({ it, k: -Math.pow(t.shuffle(), 1 / it[1]) })).sort((a, b) => a.k - b.k).map(({ it }) => it)
      for (const [b] of list) if (!b.running && b.start(t)) break
      return true
    },
    tick(t) {
      for (const [b] of list) if (b.running) b.tick(t)
      if (!list.some(([b]) => b.running)) this.stop(t)
    },
    stop(t) {
      this.running = false
      for (const [b] of list) if (b.running) b.stop(t)
      t.brain.forget(...after)
    }
  }
}

export type Sensor<E> = (t: Tick<E>) => void

export class Brain<E> {
  private readonly mem = new Map<Memory, { value: unknown; ttl: number }>()
  private readonly sensors: { run: Sensor<E>; every: number; left: number }[] = []
  private readonly behaviors: { priority: number; activity: Activity; b: Behavior<E> }[] = []
  private readonly needs = new Map<Activity, Memory | null>([['idle', null]])
  now = 0
  /** 见 Tick.shuffle */
  shuffle: (() => number) | null = null
  activity: Activity = 'idle'

  // ---------------------------------------------------------------- 记忆

  has(m: Memory): boolean {
    return this.mem.has(m)
  }
  get<K extends Memory>(m: K): Memories[K] | undefined {
    return this.mem.get(m)?.value as Memories[K] | undefined
  }
  /** ttl：记多少 tick（不写就一直记着）；空的、undefined 等于忘掉 */
  set<K extends Memory>(m: K, value: Memories[K] | undefined, ttl = Infinity): void {
    if (value === undefined || (Array.isArray(value) && value.length === 0)) this.mem.delete(m)
    else this.mem.set(m, { value, ttl })
  }
  forget(...list: Memory[]): void {
    for (const m of list) this.mem.delete(m)
  }
  /** 还记多久 */
  ttl(m: Memory): number {
    return this.mem.get(m)?.ttl ?? 0
  }

  // ---------------------------------------------------------------- 装配

  /** 开头等 0..19 tick，不然一群一起看会卡一下 */
  sense(run: Sensor<E>, every = 20, random: () => number = Math.random): this {
    this.sensors.push({ run, every, left: Math.floor(random() * every) })
    return this
  }
  /** need：有这条记忆才能进这个状态，离开的时候忘掉它 */
  when(activity: Activity, priority: number, list: Behavior<E>[], need: Memory | null = null): this {
    list.forEach((b, i) => this.behaviors.push({ priority: priority + i, activity, b }))
    this.behaviors.sort((a, b) => a.priority - b.priority)
    if (activity !== 'core') this.needs.set(activity, need)
    return this
  }

  // ---------------------------------------------------------------- 每 tick

  tick(mob: E, world: MobWorld, input: MoveInput): void {
    const t: Tick<E> = { mob, brain: this, world, random: world.random, shuffle: this.shuffle ?? world.random, now: ++this.now, input }
    for (const [m, e] of [...this.mem]) {
      if (e.ttl <= 0) this.mem.delete(m)
      else e.ttl--
    }
    for (const s of this.sensors)
      if (--s.left <= 0) {
        s.left = s.every
        s.run(t)
      }
    for (const { activity, b } of this.behaviors) if (!b.running && (activity === 'core' || activity === this.activity)) b.start(t)
    for (const b of this.behaviors.filter((x) => x.b.running)) b.b.tick(t)
  }

  /** 换到这个状态（v40，原版 setActiveActivityIfPossible）：缺了它要的记忆就闲着。换走的时候什么也不忘 */
  become(a: Activity): void {
    const need = this.needs.get(a)
    this.activity = need === undefined || (need && !this.has(need)) ? 'idle' : a
  }
  /** 还在忙的都停下（v40，原版 stopAll） */
  stopAll(mob: E, world: MobWorld, input: MoveInput): void {
    const t: Tick<E> = { mob, brain: this, world, random: world.random, shuffle: this.shuffle ?? world.random, now: this.now, input }
    for (const { b } of this.behaviors) if (b.running) b.stop(t)
  }
  /** 拆掉重装（v40，换了职业、长大了要做的事不一样）：记得的都还记得 */
  rewire(): void {
    this.behaviors.length = 0
    this.needs.clear()
    this.needs.set('idle', null)
  }

  /** 按先后挑第一个能进的状态（原版 setActiveActivityToFirstValid）；返回换没换 */
  choose(order: Activity[]): boolean {
    const next = order.find((a) => {
      const need = this.needs.get(a)
      return need !== undefined && (need === null || this.has(need))
    })
    if (!next || next === this.activity) return false
    const need = this.needs.get(this.activity)
    if (need) this.forget(need)
    this.activity = next
    return true
  }
}

// ---------------------------------------------------------------- 玩家和生物统一着看

/** 一个活物现在什么样：玩家就是 world.player，生物照同样的格式给 */
export function seen(world: Pick<MobWorld, 'player'>, f: Foe): MobPlayer | null {
  if (f === 'player') return world.player
  const b = f.body
  return { x: b.pos.x, y: b.pos.y, z: b.pos.z, eyeY: b.pos.y + b.body.eye, held: null, alive: !f.dead && !f.removed, targetable: true, width: b.body.width, height: b.body.height, invisible: f.vitals.effects.has('invisibility'), velocity: b.velocity }
}
/** 是哪种 */
export const kindOf = (f: Foe): string => (f === 'player' ? 'player' : f.kind)

/** 一个点现在在哪（眼睛的高度看 eye） */
export function spotAt(world: Pick<MobWorld, 'player'>, s: Spot, eye = false): Vec3 | null {
  if ('at' in s) return s.at
  if ('item' in s) return s.item.removed ? null : s.item.pos
  const p = seen(world, s.foe)
  return p && { x: p.x, y: eye ? p.eyeY : p.y, z: p.z }
}
