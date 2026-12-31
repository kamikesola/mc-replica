import { Caravans } from '../village/caravan'
import type { ExperienceOrb } from '../entity/orb'
import type { ItemEntity } from '../items/entities'
import type { ScriptHost } from '../mod/script'
import type { SavedPerson, WorldMeta } from '../save/store'
import type { Dimension } from '../sky/formulas'
import type Ground from '../terrain/ground'
import { PORTAL_DELAY, type Pos } from '../terrain/portal'
import { Bridge } from './bridge'
import type { Person } from './person'
import type { Realm } from './realm'
import type { Entry, Traveler } from './travel'

/** 走传送门的掉落物（不存） */
export type ItemTraveler = Entry & Pick<Traveler, 'by' | 'exit' | 'exact'> & { to: Dimension; item: ItemEntity }

/**
 * 几个世界一起开着（v47）。
 *
 * 以前同时只有一个 Realm，去下界是“整个世界换成下界”，别的人只能停在原地等。现在一个维度一个 Realm，谁在哪个里面
 * 看 Person.realm，去别的维度就是人从这个换到那个。没有人的世界存好以后就关掉。
 *
 * 几个世界共用的东西放在这里：有哪些人、mod、出生点在哪个维度、走在两边中间的生物。时间、天气、游戏规则也是同一份（share）。
 *
 * 一个人玩的时候 realms 里一直只有一个：他走了这边就没有人了，那边也没有人，用不着开第二个，还是老办法，整个换过去。
 */
export class Worlds {
  readonly realms: Realm[] = []
  /** 每一个人，不管在哪个世界；第一个是存档的主人 */
  readonly everyone: Person[] = []
  /** v43：来做过客、现在不在的人：名字 → 东西替他留着（net/door.ts） */
  readonly absent = new Map<string, SavedPerson>()
  /** v44：没有主人的世界（开着的服务器）：存档的主人不在里面，谁先来谁带头；一个人都没有就停着 */
  vacant = false
  scripts: ScriptHost | null = null
  /** mod 脚本看到的世界 */
  readonly bridge = new Bridge(this)
  spawnDimension: Dimension = 'overworld'
  portalDelay = { ...PORTAL_DELAY }
  /** 走在两边中间的 */
  travelers: Traveler[] = []
  itemTravelers: ItemTraveler[] = []

  /** 屏幕上的是哪一个：坐在键盘前的人在的那个 */
  shown!: Realm
  /** 正在动的是哪一个；不在 tick 里是 null */
  now: Realm | null = null
  /** 这会儿说的“世界”是哪一个：mod 的脚本、响了的声音 */
  get here(): Realm {
    return this.now ?? this.shown
  }

  /** 再开一个世界（control/session.ts 的 openSide）；没有的话同时只能开一个 */
  opener: ((to: Dimension) => Promise<Realm>) | null = null
  get canOpen(): boolean {
    return !!this.opener
  }
  /** 整个世界换到别的维度（game.ts、server/host.ts：存旧的、读新的，好了以后调 crossing.arrive） */
  onTravel: ((to: Dimension, realm: Realm) => void | Promise<void>) | null = null
  /** 开了一个、关了一个、屏幕上换了一个 */
  onOpen: ((r: Realm) => void)[] = []
  onClose: ((r: Realm) => void)[] = []
  onShow: ((from: Realm, to: Realm) => void) | null = null
  /** 有人要走了（net/door.ts：告诉他那边等一下） */
  onLeave: ((p: Person) => void)[] = []
  /** 换了一个人坐在键盘前（control/index.ts） */
  onSeat: ((from: Person, to: Person) => void) | null = null
  /** 屏幕上的那个世界每 tick 的最后（周围的声音） */
  onTick: (() => void) | null = null

  constructor(first: Realm) {
    this.shown = first
  }

  // ---------------------------------------------------------------- 找

  /** 开着这个维度的；正在换成别的的不算 */
  at(d: Dimension): Realm | null {
    return this.realms.find((r) => r.terrain.info && !r.crossing.travelling && r.terrain.dimension === d) ?? null
  }
  /** 做 f 的时候，“这里”是那个维度（mod 的 mc.world.in）；没开着返回 false */
  within(d: Dimension, f: () => void): boolean {
    const r = this.at(d)
    if (!r) return false
    const was = this.now
    this.now = r
    try {
      f()
    } finally {
      this.now = was
    }
    return true
  }
  /** 除了 p 还有没有人站在哪个世界里 */
  busyWithout(p: Person): boolean {
    return this.everyone.some((o) => o !== p && o.spawned)
  }

  // ---------------------------------------------------------------- 每 tick

  /** 每个有人的世界都走一下。做客的时候主人还没说话返回 false */
  tick(): boolean {
    const [first] = this.realms
    if (first.visit) return first.tick()
    // 没有屏幕（服务器）：有人的随便哪个
    if (this.vacant && !this.shown.members.length) this.shown = this.realms.find((r) => r.members.length) ?? this.shown
    for (const r of [...this.realms]) {
      if (!r.terrain.info || r.crossing.travelling) continue
      this.now = r
      try {
        if (r.members.some((p) => p.spawned)) r.tick()
        // 一个站好的都没有：世界停着，等他们站出来
        else for (const p of r.members) p.spawned = p.trySpawn()
      } finally {
        this.now = null
      }
    }
    return true
  }
  /** 这一 tick 跑完了：要去别的维度的走 */
  depart(): void {
    for (const r of [...this.realms]) r.crossing.depart()
  }
  /** 加载、卸载区块；屏幕上的那个先来 */
  update(): void {
    this.shown.terrain.update()
    for (const r of this.realms) if (r !== this.shown) r.terrain.update()
  }

  // ---------------------------------------------------------------- 走

  /** 正开着的：维度 → 好了没有 */
  private readonly opening = new Map<Dimension, Promise<Realm>>()
  /** 整个世界正在换：等它换完再说 */
  private moving: Promise<void> | null = null
  /** 有人正要来，别关 */
  private readonly expecting = new Map<Realm, number>()

  /** 手上的事都停下了，p 出发 */
  send(p: Person, to: Dimension): void {
    const { realm } = p
    for (const f of this.onLeave) f(p)
    const alone = realm.members.every((o) => o === p) && !this.expecting.get(realm)
    if (!this.canOpen || (alone && !this.at(to) && !this.opening.has(to) && !this.moving)) {
      return this.turn(realm, to)
    }
    void this.go(p, to)
  }

  /** 整个世界换到 to：里面只剩要走的那一个，或者一个人都没有 */
  turn(realm: Realm, to: Dimension): void {
    realm.crossing.travelling = true
    realm.terrain.keep = 0 // v35
    const done = this.onTravel?.(to, realm)
    if (!done) return
    const m = done.finally(() => this.moving === m && (this.moving = null))
    this.moving = m
  }

  private async go(p: Person, to: Dimension): Promise<void> {
    p.journey.waiting = true
    p.desk.close()
    let there: Realm | null = null
    try {
      there = await this.open(to)
      const portals = await there.terrain.portals(...there.crossing.searchAround(p))
      if (this.everyone.includes(p)) this.move(p, there, portals)
    } catch (e) {
      console.error('换维度失败', e)
      if (this.everyone.includes(p)) p.realm.crossing.stay(p)
    } finally {
      if (there) this.expect(there, -1)
    }
  }
  private expect(r: Realm, n: number): void {
    this.expecting.set(r, (this.expecting.get(r) ?? 0) + n)
  }

  /** 这个维度的世界，没开着就打开。拿到的这个会一直留着，用完了要 expect(r, -1) */
  private async open(to: Dimension): Promise<Realm> {
    while (this.moving) await this.moving
    let r = this.at(to)
    if (!r) {
      let job = this.opening.get(to)
      if (!job) {
        job = this.opener!(to).finally(() => this.opening.delete(to))
        this.opening.set(to, job)
      }
      r = await job
    }
    this.expect(r, 1)
    return r
  }

  /** 打开这个维度，做点什么（比如让一个人进来），做完之前不会关 */
  async visit<V>(d: Dimension, f: (r: Realm) => V): Promise<V> {
    const r = await this.open(d)
    try {
      return f(r)
    } finally {
      this.expect(r, -1)
    }
  }

  /** p 从他现在的世界换到 there 里 */
  move(p: Person, there: Realm, portals: Pos[] = []): void {
    const from = p.realm
    // 屏幕跟着他：坐在键盘前的，或者命令行里的主人
    const front = this.shown === from && p.leads && !this.vacant
    from.release(p)
    p.realm = there
    p.dimension = there.terrain.dimension
    there.take(p, front)
    p.noise.forget()
    there.crossing.receive(p, portals)
    if (front) this.show(there)
  }

  /** 读档以后：上次在别的维度的人，各回各的 */
  async scatter(): Promise<void> {
    if (!this.canOpen) return
    for (const p of [...this.everyone]) if (p.dimension !== p.realm.terrain.dimension && p !== p.realm.leader) await this.visit(p.dimension, (r) => this.everyone.includes(p) && this.move(p, r))
  }

  /** 屏幕换到另一个世界 */
  show(r: Realm): void {
    const from = this.shown
    if (from === r) return
    this.shown = r
    this.onShow?.(from, r)
  }

  /** 新开了一个 */
  add(r: Realm): void {
    this.split = true
    this.share(r)
    this.realms.push(r)
    for (const f of this.onOpen) f(r)
  }

  /** 现在可以关的：里面没有人、也没有人要来。屏幕上的那个总留着 */
  get idle(): Realm[] {
    return this.realms.filter((r) => r !== this.shown && r.terrain.info && !r.members.length && !r.crossing.travelling && !this.expecting.get(r))
  }
  /** 关掉（已经存好了的） */
  close(r: Realm): void {
    const i = this.realms.indexOf(r)
    if (i < 0) return
    this.stow(r, r.terrain.dimension)
    this.realms.splice(i, 1)
    this.realms[0].terrain.follows = false
    for (const f of this.onClose) f(r)
  }

  // ---------------------------------------------------------------- 共用的

  /** 开过第二个世界：从这以后，龙、展示框以 book 里的为准 */
  split = false
  /** 每个维度的末影龙、水晶、展示框，最近一次收上来的样子 */
  private book: Pick<WorldMeta, 'dragons' | 'frames'> = {}
  /** 流浪商人什么时候来（v51），整个存档一份 */
  readonly caravans = new Caravans()
  /** 把每个开着的世界里的龙、展示框收到一起 */
  gather(): Pick<WorldMeta, 'dragons' | 'frames' | 'caravan'> {
    return { ...this.collect(), caravan: this.caravans.toJSON() }
  }
  private collect(): Pick<WorldMeta, 'dragons' | 'frames'> {
    if (!this.split) {
      const [r] = this.realms
      return (this.book = { dragons: r.dragons.toJSON(), frames: r.frames.toJSON() })
    }
    const dragons = { ...this.book.dragons, crystals: { ...this.book.dragons?.crystals }, loose: { ...this.book.dragons?.loose } }
    const frames = { ...this.book.frames }
    for (const r of this.realms) {
      if (!r.terrain.info) continue
      const d = r.terrain.dimension
      const [a, b] = [r.dragons.toJSON(), r.frames.toJSON()]
      put(dragons.crystals, d, a.crystals?.[d])
      put(dragons.loose, d, a.loose?.[d])
      put(frames, d, b[d])
      if (d === 'end' && a.fight) dragons.fight = a.fight
    }
    return (this.book = { dragons, frames })
  }

  /** 地面上留着的东西：没开着的维度的（存档里不存掉落物，只在这次玩的时候记着） */
  private readonly away = new Map<Dimension, { drops: ItemEntity[]; orbs: ExperienceOrb[] }>()
  stow(r: Realm, d: Dimension): void {
    this.away.set(d, { drops: r.drops, orbs: r.entities.orbs })
  }
  /** 地上的东西放回来，经验球交给调用的人（要等那边打开了才能放） */
  unstow(r: Realm, d: Dimension): ExperienceOrb[] {
    const there = this.away.get(d)
    r.drops = there?.drops ?? []
    this.away.delete(d)
    return there?.orbs ?? []
  }

  /** 时间、天气、游戏规则：新开的和第一个指着同一份，改了哪边都一样。时间只有第一个在走 */
  private share(r: Realm): void {
    const [a, b] = [this.realms[0], r]
    this.common ??= { time: { dayTime: 0, daylightCycle: true }, sky: { cycle: true, snowLayers: 1, state: a.terrain.weather.state }, fire: { enabled: true }, law: { mobGriefing: true, doMobSpawning: true, doTraderSpawning: true, sleepingPercentage: 100, tntDecay: false } }
    const { time, sky, fire, law } = this.common
    for (const w of [a, b]) {
      const parts = [[w.terrain, time], [w.terrain.weather, sky], [w.terrain.fire, fire], [w, law]] as const
      for (const [o, common] of parts) tie(o, common, w === a)
      if (w.bosses.extra !== a.bosses.extra) Object.assign(w.bosses, { extra: a.bosses.extra })
    }
    b.terrain.follows = true
  }
  private common: { time: Pick<Ground, 'dayTime' | 'daylightCycle'>; sky: Pick<Ground['weather'], 'cycle' | 'snowLayers' | 'state'>; fire: { enabled: boolean }; law: Pick<Realm, 'mobGriefing' | 'doMobSpawning' | 'doTraderSpawning' | 'sleepingPercentage' | 'tntDecay'> } | null = null
}

function put<V>(o: Partial<Record<Dimension, V>>, d: Dimension, v: V | undefined): void {
  if (v) o[d] = v
  else delete o[d]
}

/** o 的这几个字段从现在起是 common 里的；keep：common 里先放上 o 现在的值 */
function tie(o: object, common: object, keep: boolean): void {
  const [from, to] = [o as Record<string, unknown>, common as Record<string, unknown>]
  for (const k of Object.keys(common)) {
    if (Object.getOwnPropertyDescriptor(o, k)?.get) continue // 已经是了
    if (keep) to[k] = from[k]
    Object.defineProperty(o, k, { configurable: true, enumerable: true, get: () => to[k], set: (v) => (to[k] = v) })
  }
}
