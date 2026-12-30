import { sound, within } from '../sound/bus'
import { END_SPAWN, platform } from '../terrain/endPortal'
import type { Cell } from '../terrain/gateway'
import { BlockType } from '../terrain/blocks'
import { ItemEntity } from '../items/entities'
import type { Mob } from '../entity/mob'
import { ExperienceOrb } from '../entity/orb'
import type { Dimension } from '../sky/formulas'
import { type Box, isPortal, nearest, PORTAL_COOLDOWN, PORTAL_DELAY, PortalTimer, type Pos, rectangleAt, scaled, searchRadius } from '../terrain/portal'
import { type Arrival, type ArrivalWorld, comeOut, type Entry, entryOf, otherSide, PortalArrival, type Traveler } from './travel'
import { loadMob } from '../entity/bestiary'
import type { Vec3 } from './physics'
import type { Realm } from './realm'
import type { Person } from './person'

const END_ARRIVAL: Arrival = { kind: 'at', x: END_SPAWN.x, y: END_SPAWN.y, z: END_SPAWN.z, yaw: END_SPAWN.yaw, platform: true } // 走进末地传送门：到了末地站在哪

/**
 * 去另一个维度（v28，v42 从 Control 里搬出来；规则在 terrain/portal.ts、endPortal.ts、gateway.ts 和 travel.ts）。
 *
 * 同时只开着一个维度，所以换维度是“整个世界换一个”，由坐在键盘前的人带路（realm.leader）。
 * 别的人留在原来那边不动，等他回来（见 Person.dimension）。每个人各开各的维度要等世界能同时开好几个
 */
export class Crossing {
  constructor(private readonly realm: Realm) {}
  private get leader(): Person {
    return this.realm.leader
  }


  /** 站多少 tick 才走（游戏规则 playersNetherPortalDefaultDelay / CreativeDelay） */
  portalDelay = { ...PORTAL_DELAY }
  /** 世界出生点在哪个维度（没有床的时候死了回这里） */
  spawnDimension: Dimension = 'overworld'
  /** 正在换维度：旧的在存、新的在读 */
  travelling = false
  /** 到了那边怎么出现；null 是没在路上 */
  arrival: Arrival | null = null
  /** 换维度（game.ts：存旧的、读新的，好了以后调 arrive；失败了调 stay） */
  onTravel: ((to: Dimension) => void) | null = null
  /** 走进了传送门、要等玩家过去才出来的生物（存档）、掉落物（不存） */
  travelers: Traveler[] = []
  private itemTravelers: (Entry & Pick<Traveler, 'by' | 'exit' | 'exact'> & { to: Dimension; item: ItemEntity })[] = []
  private gate: PortalArrival | null = null
  private landed: { pos: Vec3; turn: number } | null = null
  /** 不是走传送门去的（命令、mod）：在这附近找地方站 */
  landNear: { x: number; z: number } | null = null
  /** 刚到的时候知道的传送门（包括原版存档里的） */
  private knownPortals: Pos[] = []
  private momentum: Vec3 = { x: 0, y: 0, z: 0 }
  /** 等这一 tick 跑完再走 */
  private leaving: { to: Dimension; how: Arrival } | null = null
  /** 别的维度的地面上留着的东西（存档里不存掉落物，只在这次玩的时候记着） */
  private away = new Map<Dimension, { drops: ItemEntity[]; orbs: ExperienceOrb[] }>()
  /** 生物、掉落物的传送门计时 */
  private timers = new WeakMap<object, PortalTimer>()

  /** 人在往哪个维度走（UI 显示用），没在路上是 null */
  get heading(): Dimension | null {
    return this.travelling || this.arrival ? this.destination : null
  }
  private destination: Dimension = 'overworld'

  /** 去另一个维度；mod 拦下来了、已经在路上了返回 false。how 不写就在对应的坐标附近找地方站 */
  changeDimension(to: Dimension, how?: Arrival): boolean {
    const from = this.realm.terrain.dimension
    if (to === from || this.travelling || this.arrival || this.leaving || !this.leader.spawned || !this.realm.terrain.world || this.leader.vitals.dead) return false
    if (this.leader !== this.realm.home && !this.realm.vacant) return this.leader.onMessage?.('先回到自己身上再换维度', 'actionbar'), false // 存档跟着自己走
    if (this.realm.scripts?.listens('dimension') && this.realm.scripts.emit('dimension', { entity: 'minecraft:player', from, to }).cancelled) return false
    if (!how && to === 'end') how = END_ARRIVAL // v34
    if (!how) {
      const p = this.leader.player.pos
      const [x, z] = from === 'end' || to === 'end' ? [Math.floor(p.x), Math.floor(p.z)] : scaled(p.x, p.z, to === 'nether')
      this.landNear = { x, z }
      how = { kind: 'near' }
    }
    this.leaving = { to, how }
    return true
  }

  /** 这一 tick 跑完了：要走的现在走 */
  depart(): void {
    if (this.leaving) this.leave(this.leaving.to, this.leaving.how)
    if (this.warping) this.warp(this.warping)
  }

  /** 真的走了：手上的事都停下，交给 game.ts 换维度 */
  leave(to: Dimension, how: Arrival): void {
    this.leaving = null
    if (this.leader.bed.sleeping) this.leader.bed.stopSleeping()
    this.leader.vehicles.leave()
    this.leader.hands.using = null
    this.leader.work.mining = null
    this.leader.angler.hook = null
    this.leader.aim.clear()
    this.momentum = { ...this.leader.player.velocity }
    this.arrival = how
    this.destination = to
    this.travelling = true
    if (how.kind === 'portal') sound('block.portal.travel', this.leader.player.pos, 0.25, within(0.8, 0.4), 'ambient', true) // v37
    this.leader.spawned = false
    this.realm.terrain.keep = 0 // v35
    this.onTravel?.(to)
  }

  /** 旧的维度存好了、新的读出来了：地上的东西先收起来，换成那边的 */
  swapWorld(from: Dimension, to: Dimension): void {
    this.away.set(from, { drops: this.realm.drops, orbs: this.realm.entities.orbs })
    const there = this.away.get(to)
    this.realm.drops = there?.drops ?? []
    this.away.delete(to)
    this.arrivedOrbs = there?.orbs ?? []
    this.realm.spawning.reset()
    this.leader.noise.forget()
    // v42：别的人：留在 from 的先不动；本来就在 to 的，等脚下的区块好了再站出来
    for (const p of this.realm.everyone) if (p !== this.leader && p.spawned && p.dimension === from) p.pause()
    this.leader.dimension = to
  }
  private arrivedOrbs: ExperienceOrb[] = []

  /** 那边的世界准备好了：portals 是周围的传送门。接下来每帧 trySpawn 里等区块、找门 */
  arrive(portals: Pos[]): void {
    this.realm.entities.orbs = this.arrivedOrbs
    this.knownPortals = portals
    const a = this.arrival
    this.landed = null
    if (a?.kind === 'portal') {
      this.gate = new PortalArrival(this.arrivalWorld, this.realm.terrain.dimension, a.entry, portals)
      const [x, y, z] = this.gate.where
      this.leader.teleport(x + 0.5, y, z + 0.5)
    }
    this.travelling = false
  }

  /** 没走成（旧的维度没存上）：留在原地 */
  stay(): void {
    this.travelling = false
    this.arrival = null
    this.landNear = null
    this.leader.spawned = true
    this.leader.portal.cooldown = this.leader.portal.delay
    this.leader.onMessage?.('这边的世界没存上，先不过去', 'chat')
  }

  /** 过去以后的坐标附近要加载哪些传送门（读原版存档的区域文件用） */
  get searchAround(): [x: number, z: number, radius: number] {
    const to = this.realm.terrain.dimension
    const a = this.arrival
    const [x, z] = a?.kind === 'portal' ? scaled(a.entry.x, a.entry.z, to === 'nether') : [0, 0]
    return [x, z, a?.kind === 'portal' ? searchRadius(to === 'nether') : 0]
  }

  tryArrive(): boolean {
    const a = this.arrival!
    if (a.kind === 'spawn') {
      this.arrival = null
      this.leader.goToSpawn()
      return false
    }
    if (a.kind === 'near') {
      this.arrival = null
      const { x, z } = this.landNear!
      this.leader.teleport(x + 0.5, this.leader.player.pos.y, z + 0.5)
      return false
    }
    if (a.kind === 'gateway') {
      // 先过去，那边的区块才会加载
      this.leader.teleport(a.exit[0] + 0.5, a.exit[1], a.exit[2] + 0.5)
      const out = this.realm.dragons.exit(a.exit, a.exact)
      if (!out) return false
      this.leader.teleport(out.x, out.y, out.z)
      this.leader.player.velocity = this.momentum
      this.leader.portal.cooldown = this.leader.portal.delay
      if (a.pearl && this.leader.mode === 'survival') this.leader.vitals.hurt('ender_pearl', 5)
    } else if (a.kind === 'at') {
      this.leader.teleport(a.x, a.y, a.z)
      if (!this.realm.terrain.getChunk(Math.floor(a.x), Math.floor(a.z))?.light) return false
      if (a.platform && !this.layPlatform()) return false
      if (a.yaw !== undefined) this.leader.head.rotation.y = ((180 - a.yaw) * Math.PI) / 180
      this.leader.player.velocity = this.momentum
      this.leader.portal.cooldown = this.leader.portal.delay
    } else {
      const p = this.leader.player
      if (!this.landed) {
        const r = this.gate!.finish(p.body)
        if (!r) return false
        this.landed = r
        // 原版的 yaw 顺时针增加，我们的逆时针；速度跟着转
        if (r.turn) {
          this.leader.head.rotation.y -= Math.PI / 2
          this.momentum = { x: -this.momentum.z, y: this.momentum.y, z: this.momentum.x }
        }
      }
      const { x, y, z } = this.landed.pos
      this.leader.teleport(x, y, z)
      if (!this.realm.terrain.getChunk(Math.floor(x), Math.floor(z))?.light) return false
      p.velocity = this.momentum
      this.leader.portal.cooldown = this.leader.portal.delay
    }
    this.arrival = this.gate = this.landed = null
    this.leader.vitals.fallDistance = 0
    this.releaseTravelers()
    return true
  }

  private readonly arrivalWorld: ArrivalWorld = ((c: Crossing): ArrivalWorld => ({
    get: (x, y, z) => c.realm.terrain.getBlock(x, y, z),
    get minY() {
      return c.realm.terrain.portalWorld.minY
    },
    get maxY() {
      return c.realm.terrain.portalWorld.maxY
    },
    loaded: (cx, cz) => c.realm.terrain.chunks.has(`${cx},${cz}`),
    put: (x, y, z, s) => c.realm.terrain.updateBlock(x, y, z, s, false),
    fill: (cells, s) => c.realm.terrain.fillPortal(cells, s),
    boxes: (r) => c.boxesIn(r)
  }))(this)

  /** 这个范围里方块的碰撞箱 */
  private *boxesIn(r: Box): Generator<Box> {
    for (let x = Math.floor(r[0]); x <= Math.floor(r[3]); x++)
      for (let y = Math.floor(r[1]) - 1; y <= Math.floor(r[4]); y++)
        for (let z = Math.floor(r[2]); z <= Math.floor(r[5]); z++) for (const b of this.realm.world.shape(x, y, z)) yield [x + b.minX, y + b.minY, z + b.minZ, x + b.maxX, y + b.maxY, z + b.maxZ]
  }

  timerOf(e: object): PortalTimer {
    let t = this.timers.get(e)
    if (!t) this.timers.set(e, (t = new PortalTimer(PORTAL_COOLDOWN.other)))
    return t
  }

  // ---------------------------------------------------------------- 末地（v34，规则在 terrain/endPortal.ts）

  /** 这一 tick 掉进了末地传送门的：玩家、生物、掉落物 */
  private readonly falling = new Set<object>()

  fallThrough(walker: object): void {
    const t = walker instanceof PortalTimer ? walker : this.timerOf(walker)
    if (t.cooldown === 0) this.falling.add(walker)
    t.cooldown = t.delay
  }

  /** 掉进末地传送门的马上走，不用等（原版 EndPortalBlock 的 getPortalTransitionTime 是 0） */
  tickEndPortals(): void {
    if (!this.falling.size) return
    const gone = new Set(this.falling)
    this.falling.clear()
    const to: Dimension = this.realm.terrain.dimension === 'end' ? 'overworld' : 'end'
    if (gone.has(this.leader.portal) && !this.leader.vehicles.riding && !this.leader.vitals.dead && !this.leader.bed.sleeping) this.changeDimension(to, to === 'end' ? END_ARRIVAL : { kind: 'spawn' })
    if (!this.realm.terrain.world) return
    const entry = (p: Vec3): Entry & { by: 'end' } => ({ x: p.x, y: p.y, z: p.z, axis: 'x', rel: { x: 0, y: 0, z: 0 }, by: 'end' })
    for (const m of this.realm.entities.mobs) {
      if (!gone.has(m) || m.riding || m.aloof || m.dead || this.travelers.length >= 256 || !this.mayCross(`minecraft:${m.kind}`, to)) continue
      this.travelers.push({ ...entry(m.pos), to, mob: m.toJSON() })
      this.realm.entities.take(m)
    }
    for (const d of this.realm.drops) {
      if (!gone.has(d) || !this.mayCross('minecraft:item', to)) continue
      this.itemTravelers.push({ ...entry(d.pos), to, item: d })
      this.realm.drops = this.realm.drops.filter((o) => o !== d)
    }
  }

  /** 铺出生平台；区块还没好返回 false */
  layPlatform(): boolean {
    for (const [x, z] of [[98, -2], [102, -2], [98, 2], [102, 2]]) if (!this.realm.terrain.getChunk(x, z)?.light) return false
    for (const [x, y, z, s] of platform((x, y, z) => this.realm.terrain.getBlock(x, y, z))) {
      const old = this.realm.terrain.getBlock(x, y, z)
      if (old !== null && old !== BlockType.air) void this.realm.dropLoot(x, y, z, old)
      this.realm.terrain.updateBlock(x, y, z, s)
    }
    return true
  }

  // ---------------------------------------------------------------- 折跃门、末影龙（v35，规则在 control/dragons.ts）

  /** 等这一 tick 跑完再走 */
  private warping: { exit: Cell; exact: boolean; pearl: boolean } | null = null

  /** 玩家走折跃门：同一个维度里，等那边的区块加载好再出来 */
  warp(w: { exit: Cell; exact: boolean; pearl: boolean }): void {
    this.warping = null
    if (!this.leader.spawned || this.leader.vitals.dead || this.travelling || this.arrival || this.leaving || this.realm.terrain.dimension !== 'end') return
    if (this.leader.bed.sleeping) this.leader.bed.stopSleeping()
    this.leader.vehicles.leave()
    this.leader.hands.using = null
    this.leader.work.mining = null
    this.leader.angler.hook = null
    this.leader.aim.clear()
    this.momentum = { ...this.leader.player.velocity }
    this.arrival = { kind: 'gateway', ...w }
    this.destination = 'end'
    this.leader.spawned = false
  }

  /** 走进了 (x, y, z) 的折跃门：玩家、生物、掉落物 */
  throughGate(walker: object, x: number, y: number, z: number): void {
    const t = walker instanceof PortalTimer ? walker : this.timerOf(walker)
    const wait = t.cooldown > 0
    t.cooldown = t.delay
    if (wait) return
    if (walker instanceof PortalTimer) {
      if (walker !== this.leader.portal) return // v42：只开着一个世界，由坐在键盘前的人带路
      if (!this.leader.vehicles.riding && !this.leader.vitals.dead && !this.leader.bed.sleeping) this.realm.dragons.enter(x, y, z, (exit, exact) => (this.warping = { exit, exact, pearl: false }))
      return
    }
    this.realm.dragons.enter(x, y, z, (exit, exact) => {
      const at = (p: Vec3) => ({ x: p.x, y: p.y, z: p.z, axis: 'x' as const, rel: { x: 0, y: 0, z: 0 }, by: 'gateway' as const, exit, exact, to: 'end' as const })
      if (walker instanceof ItemEntity) {
        if (!this.realm.drops.includes(walker)) return
        this.itemTravelers.push({ ...at(walker.pos), item: walker })
        this.realm.drops = this.realm.drops.filter((d) => d !== walker)
      } else {
        const m = walker as Mob
        if (m.dead || m.riding || m.aloof || this.travelers.length >= 256 || !this.realm.entities.mobs.includes(m)) return
        this.travelers.push({ ...at(m.pos), mob: m.toJSON() })
        this.realm.entities.take(m)
      }
      this.releaseTravelers()
    })
  }

  /** 珍珠飞进折跃门：人跟着过去，摔 5 点（原版是珍珠先过去、落地了人再过去，结果一样） */
  pearlsThroughGates(): void {
    if (this.realm.terrain.dimension !== 'end') return
    for (const t of this.realm.entities.thrown) {
      if (t.kind !== 'ender_pearl' || t.removed || !t.owner || t.owner !== this.leader.playerArrowTarget()) continue
      const at = this.realm.dragons.gateBetween(t.prevPos, t.pos)
      if (!at) continue
      t.removed = true
      this.realm.dragons.enter(...at, (exit, exact) => (this.warping = { exit, exact, pearl: true }))
    }
  }

  /** 每 tick 开头：站够时间的就走 */
  tick(): void {
    this.tickEndPortals()
    const p = this.leader.player
    const to = otherSide(this.realm.terrain.dimension)
    if (this.leader.portal.tick(this.leader.mode === 'creative' ? this.portalDelay.creative : this.portalDelay.survival, !this.leader.vehicles.riding && !this.leader.vitals.dead && !this.leader.bed.sleeping) && to) {
      const entry = entryOf(this.realm.terrain.portalWorld, this.leader.portal.entry!, p.pos, p.body)
      if (entry) this.changeDimension(to, { kind: 'portal', entry })
    }
    for (const m of this.realm.entities.mobs) {
      const t = this.timers.get(m)
      if (!t?.tick(0, !m.riding && !m.dead && !m.aloof) || !to || !this.realm.terrain.world || this.travelers.length >= 256) continue
      const entry = entryOf(this.realm.terrain.portalWorld, t.entry!, m.pos, m.body.body)
      if (!entry || !this.mayCross(`minecraft:${m.kind}`, to)) continue
      this.travelers.push({ ...entry, to, mob: m.toJSON() })
      this.realm.entities.take(m)
    }
    for (const d of this.realm.drops) {
      const t = this.timers.get(d)
      if (!t?.tick(0) || !to || !this.realm.terrain.world) continue
      const entry = entryOf(this.realm.terrain.portalWorld, t.entry!, d.pos, { width: ItemEntity.SIZE, height: ItemEntity.SIZE }, false)
      if (!entry || !this.mayCross('minecraft:item', to)) continue
      this.itemTravelers.push({ ...entry, to, item: d })
      this.realm.drops = this.realm.drops.filter((o) => o !== d)
    }
    if (this.realm.terrain.gameTick % 100 === 0) this.releaseTravelers()
  }

  mayCross(entity: string, to: Dimension): boolean {
    return !this.realm.scripts?.listens('dimension') || !this.realm.scripts.emit('dimension', { entity, from: this.realm.terrain.dimension, to }).cancelled
  }

  /** 从别的维度走过来的生物、掉落物：它们那扇门这边对应的门加载好了，就从里面出来 */
  releaseTravelers(): void {
    const here = this.realm.terrain.dimension
    if (![...this.travelers, ...this.itemTravelers].some((t) => t.to === here)) return
    const w = this.realm.terrain.portalWorld
    // 拆掉了的不算；没加载的还不知道，留着
    const portals = [...this.knownPortals, ...this.realm.terrain.ownPortals()].filter((p) => (w.get(...p) === null ? true : isPortal(w.get(...p))))
    const exit = (t: Entry & Pick<Traveler, 'by' | 'exit' | 'exact'>, body: { width: number; height: number }) => {
      if (t.by === 'end') return this.endExit()
      if (t.by === 'gateway') {
        const pos = this.realm.dragons.exit(t.exit!, !!t.exact)
        return pos && { pos, turn: 0 }
      }
      const [x, z] = scaled(t.x, t.z, here === 'nether')
      const at = nearest(portals, x, Math.floor(t.y), z, searchRadius(here === 'nether'))
      const rect = at && this.realm.terrain.getChunk(at[0], at[2])?.light ? rectangleAt(w, ...at) : null
      return rect && comeOut(this.arrivalWorld, rect, t, body)
    }
    this.travelers = this.travelers.filter((t) => {
      if (t.to !== here) return true
      const m = loadMob(t.mob)
      const out = exit(t, m.body.body)
      if (!out) return true
      const back = loadMob({ ...t.mob, ...out.pos, yaw: t.mob.yaw + out.turn })
      this.timerOf(back).cooldown = PORTAL_COOLDOWN.other
      this.realm.entities.mobs.push(back)
      return false
    })
    this.itemTravelers = this.itemTravelers.filter((t) => {
      if (t.to !== here) return true
      const out = exit(t, { width: ItemEntity.SIZE, height: ItemEntity.SIZE })
      if (!out) return true
      const v = t.item.vel
      t.item.pos = { ...out.pos }
      t.item.prev = { ...out.pos }
      if (out.turn) t.item.vel = { x: -v.z, y: v.y, z: v.x }
      this.timerOf(t.item).cooldown = PORTAL_COOLDOWN.other
      this.realm.drops.push(t.item)
      return false
    })
  }

  /** 走末地传送门过来的生物、掉落物从哪出来：末地在平台上方，主世界在出生点（v34） */
  endExit(): { pos: Vec3; turn: number } | null {
    if (this.realm.terrain.dimension === 'end') return this.layPlatform() ? { pos: { x: END_SPAWN.x, y: END_SPAWN.y + 1, z: END_SPAWN.z }, turn: 0 } : null
    const { x, z } = this.realm.spawnCenter
    const top = this.realm.terrain.getChunk(x, z)?.light ? this.realm.terrain.topSolidY(x, z) : null
    return top === null ? null : { pos: { x: x + 0.5, y: top + 1, z: z + 0.5 }, turn: 0 }
  }
}
