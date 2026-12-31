import { sound } from '../sound/bus'
import { Dragons } from './dragons'
import { Flight } from './flight'
import { Arrivals } from './arrivals'
import { Frames } from './frames'
import { Leads } from './leads'
import { lookAround } from './nearby'
import { Blast } from './blast'
import { helm } from './helm'
import { Projectiles } from './projectiles'
import { EnderEye } from '../entity/enderEye'
import { Shulker } from '../entity/shulker'
import { infested } from '../entity/silverfish'
import type Ground from '../terrain/ground'
import { BLOCK_OF, BlockType, FLUIDS, FluidKind, NAME_BY_BLOCK, NAME_BY_STATE, propOf } from '../terrain/blocks'
import { dropContents, ItemEntity, popResource } from '../items/entities'
import { itemOfBlock, type ItemStack } from '../items/items'
import { builtinLoot } from '../items/builtinLoot'
import { Beacons } from './beacons'
import { Bosses } from './bosses'
import { hasLootTables, loadLootTable, lootTables } from '../items/lootLoader'
import { isMovingState, movingShape } from '../terrain/piston'
import { DIR_NAMES, type Dir, dirOf, type PlaceWorld } from '../terrain/placement'
import { targetPower } from '../terrain/redstone'
import { takeFurnaceXp, type ChestEntity, type FurnaceEntity, type SpawnerEntity } from '../items/containers'
import { isBox, packBox } from '../items/shulkerBox'
import { fluidAt } from './movement'
import type { LivingWorld } from '../player/living'
import type { Difficulty } from '../player/vitals'
import { EntityManager } from '../entity'
import type { Mob, MobWorld } from '../entity/mob'
import { mobTarget, Monster, withinCall, type HostileWorld } from '../entity/monster'
import type { ArrowWorld } from '../entity/arrow'
import { isFire } from '../terrain/fire'
import type { WeatherKind } from '../weather/cycle'
import type { LightningBolt } from '../weather/lightning'
import { Trident } from '../entity/trident'
import { FallingBlock } from '../entity/fallingBlock'
import { TNT_POWER, type PrimedTnt } from '../entity/tnt'
import { hitFace, ThrownItem } from '../entity/thrown'
import type { Drenched } from '../entity/splash'
import { enchantLevel } from '../items/enchant'
import { lineOfSight } from '../entity/clip'
import { fixedTime, serverSkyDarken } from '../sky/formulas'
import type { PortalFrame } from '../terrain/portal'
import { cos as mthCos } from '../terrain/worldgen/math/Mth'
import { blockLootTable } from '../mod/content'
import { blockInfo, itemInfo, type ScriptHost } from '../mod/script'
import { nextMorning } from '../player/bed'
import { AABB, FULL_CUBE, type Vec3 } from './physics'
import { collisionBoxes } from './shapes'
import { Regard } from './regard'
import { Bodies } from './bodies'
import { Fx } from './fx'
import { Farewell } from './farewell'
import { Dispensing } from './dispensing'
import { Spawning } from './spawning'
import { Crossing } from './crossing'
import type { Bridge } from './bridge'
import { Worlds } from './worlds'
import { still, type Person } from './person'
import { Puppet } from './puppet'
import type { SavedPerson } from '../save/store'

const ENDER_EYE = 'minecraft:ender_eye'

/**
 * 一个开着的世界（v42 从 Control 里搬出来）：方块、生物、掉落物、天气、龙、爆炸，和在里面的每一个人。
 *
 * 它不知道键盘、相机、画面：人想干什么写在 Person.input 里，看得见的热闹喊给 fx，声音喊给 sound/bus.ts。
 * 所以在 node 里就能跑（tests/people42.test.ts），以后的服务器跑的也是它。
 *
 * leader 是坐在键盘前的那个人。只有几件事认他：开着哪个维度跟着他走、别人问“玩家”又没说是谁的时候算他。
 */
export class Realm {
  /** 一起开着的几个世界（v47）；自己一个人开的时候就只有自己 */
  readonly worlds: Worlds
  /** 加入了的每一个人，在别的维度的也算；第一个是存档的主人（home） */
  get everyone(): Person[] {
    return this.worlds.everyone
  }
  /** 归这个世界管的人：在里面的、死了等着回来的、刚到还没站出来的 */
  get members(): Person[] {
    const { everyone, vacant } = this.worlds
    return everyone.filter((p) => p.realm === this && !(vacant && p === everyone[0]))
  }
  leader!: Person
  /** v44：没有主人的世界（开着的服务器），见 worlds.ts */
  get vacant(): boolean {
    return this.worlds.vacant
  }
  set vacant(v: boolean) {
    this.worlds.vacant = v
  }
  /** 没有主人，也没有别的人 */
  get empty(): boolean {
    return this.vacant && !this.members.length
  }
  get absent(): Map<string, SavedPerson> {
    return this.worlds.absent
  }
  /** 每只生物眼里的“玩家”是哪一个（control/regard.ts） */
  readonly regard = new Regard(this)

  readonly bodies = new Bodies(this)
  readonly fx = new Fx(this)
  readonly farewell = new Farewell(this)
  readonly dispensing = new Dispensing(this)
  readonly spawning = new Spawning(this)
  readonly crossing = new Crossing(this)
  /** mod 脚本看到的世界 */
  get bridge(): Bridge {
    return this.worlds.bridge
  }

  /** 地上的物品（v10） */
  drops: ItemEntity[] = []
  /** 动物（v11） */
  readonly entities: EntityManager
  /** v35：末影龙、末影水晶、折跃门（control/dragons.ts） */
  readonly dragons: Dragons
  /** v36：飞着的东西砸到了会怎样（control/projectiles.ts）；鞘翅和烟花（flight.ts）；展示框（frames.ts） */
  readonly projectiles: Projectiles
  readonly blast: Blast
  readonly flight: Flight
  readonly frames: Frames
  /** v51：拴绳、绳结；流浪商人来不来 */
  readonly leads = new Leads(this)
  readonly arrivals = new Arrivals(this)
  readonly bosses: Bosses
  readonly beacons = new Beacons(this)
  readonly world: LivingWorld

  constructor(
    readonly terrain: Ground,
    /** 和哪几个世界一起开着；不写就是第一个 */
    worlds?: Worlds
  ) {
    this.worlds = worlds ?? new Worlds(this)
    if (!worlds) this.worlds.realms.push(this)
    const world: LivingWorld = (this.world = {
      // 没加载的区块当作实心，防止掉进还没生成的地方
      // v8.1：每个状态用原版的碰撞箱（台阶、栅栏、雪层、灵魂沙……），见 collisionBoxes
      // v24：活塞推着走的方块按它走到哪算，见 terrain/piston.ts
      shape: Object.assign(
        (x: number, y: number, z: number) => {
          const b = terrain.getBlock(x, y, z)
          if (b === null) return FULL_CUBE
          const m = isMovingState(b) ? terrain.movingAt(x, y, z) : null
          return m ? movingShape(m) : collisionBoxes(b)
        },
        { reach: () => (terrain.movingCount ? 1 : 0), solids: (box: AABB) => this.shells(box) }
      ),
      block: (x, y, z) => terrain.getBlock(x, y, z) ?? BlockType.bedrock,
      onLand: (x, y, z, distance, size) => this.trample(x, y, z, distance, size),
      rainingAt: (x, y, z) => terrain.weather.rainingAt(x, y, z),
      get hot() {
        return terrain.fluids.hot
      },
      get minY() {
        return terrain.info?.minY ?? -64
      }
    })
    this.entities = new EntityManager({
      ready: (cx, cz) => !!terrain.chunks.get(`${cx},${cz}`)?.light,
      loaded: (cx, cz) => terrain.chunks.has(`${cx},${cz}`),
      world: () => {
        const common = this.look()
        this.regard.begin(common)
        return common
      },
      viewOf: (m, common) => this.regard.view(m, common),
      nearest: (at) => this.near(at).player.pos,
      addDrop: (e) => this.drops.push(e),
      loot: { tables: lootTables, has: hasLootTables, load: loadLootTable },
      arrowWorld: () => this.arrowWorld(),
      orbWorld: () => ({
        shape: world.shape,
        block: world.block,
        fluidAt: (x, y, z) => fluidAt(world, x, y, z),
        players: this.living.map((p) => ({ pos: p.player.pos, eyeHeight: p.player.body.eye })),
        random: Math.random
      }),
      thrownWorld: () => this.projectiles.world(),
      frame: (m) => void this.frames.add(m.x, m.y, m.z, Math.max(0, DIR_NAMES.indexOf(m.nbt.facing as 'down')) as Dir, m.nbt.item ? { item: String(m.nbt.item), count: 1 } : null),
      eyeDone: (e) => this.eyeDone(e),
      living: () => this.drenched(null, true),
      gone: (m) => this.farewell.lastWord(m.vitals, m.pos, m.body.body.height, m),
      moverWorld: () => world,
      explodeTnt: (t) => this.explodeTnt(t),
      fallingWorld: () => this.dispensing.fallingWorld(),
      natural: () => this.spawning.naturalWorld(),
      mayConvert: (m, to) => this.mayConvert(m, to),
      cartWorld: () => ({ ...this.leader.vehicles.world(), people: () => this.living.flatMap((p) => p.vehicles.body ?? []), ejectPlayer: (_v, who) => this.people.find((p) => p.player === who)?.vehicles.leave() }),
      trident: (t) => (this.everyone.find((p) => p.id === t.by) ?? this.leader).spear.load(t),
      biome: (x, _y, z) => terrain.climateAt(Math.floor(x), Math.floor(z))?.id ?? null,
      helm: (v, tick) => helm(this, v, tick)
    })
    this.bosses = new Bosses(this, { difficulty: () => this.difficulty, griefing: () => this.mobGriefing, dragon: () => this.dragons.bar, puff: (x, y, z) => this.fx.onPuff?.(x, y, z, 'smoke'), swirl: (x, y, z, color) => this.fx.onSwirl?.(x, y, z, color) })
    this.dragons = new Dragons({
      terrain,
      entities: this.entities,
      shape: world.shape,
      scripts: () => this.scripts,
      people: () => this.living,
      near: (at) => this.near(at),
      griefing: () => this.mobGriefing,
      explode: (x, y, z, r, o) => this.blast.explode(null, x, y, z, r, { keepBlocks: !o.blocks, damage: o.byPlayer ? 'player_explosion' : 'explosion', byPlayer: o.byPlayer, from: o.source }),
      boom: (x, y, z, r) => this.fx.onExplode?.(x, y, z, r),
      occupied: (box) => {
        for (const b of this.bodies.all()) if (b.box.intersects(box)) return true
        return false
      }
    })
    this.frames = new Frames({ terrain, shape: this.world.shape, scripts: () => this.scripts, drop: (at, st) => void this.drops.push(new ItemEntity(st, at, { x: Math.random() * 0.2 - 0.1, y: 0.2, z: Math.random() * 0.2 - 0.1 }, 10)) })
    this.flight = new Flight({ shape: this.world.shape, loaded: (x, z) => !!terrain.getChunk(x, z), scripts: () => this.scripts, targets: () => [...this.living.map((p) => p.playerArrowTarget()), ...this.entities.mobs.filter((m) => !m.dead).map(mobTarget)] })
    const me = this
    this.blast = new Blast({
      terrain,
      world,
      entities: this.entities,
      get drops() {
        return me.drops
      },
      set drops(list) {
        me.drops = list
      },
      people: () => this.people,
      dragons: () => this.dragons,
      frames: () => this.frames,
      vehicles: () => this.leader.vehicles,
      set: this.setAndUpdate,
      loot: async (names) => {
        if (!hasLootTables()) return null
        await Promise.all(names.map((n) => loadLootTable(blockLootTable(n))))
        return (s, r) => lootTables.blockDrops(s, undefined, r)
      },
      dropFurnaceXp: (be, x, y, z) => this.dropFurnaceXp(be, x, y, z),
      seen: (x, y, z, r) => this.fx.onExplode?.(x, y, z, r)
    })
    this.projectiles = new Projectiles({
      terrain,
      entities: this.entities,
      dragons: () => this.dragons,
      scripts: () => this.scripts,
      shape: world.shape,
      block: world.block,
      inWater: (x, y, z) => fluidAt(world, x, y, z) === 'water',
      living: () => this.living,
      personOf: (o) => this.personOf(o),
      difficulty: () => this.difficulty,
      griefing: () => this.mobGriefing,
      others: () => [...this.leader.vehicles.targets(), ...this.frames.targets((o) => !!this.personOf(o))],
      drenched: (owner, cloud) => this.drenched(owner, cloud),
      explode: (x, y, z, r, o) => this.blast.explode(null, x, y, z, r, o),
      set: this.setAndUpdate,
      prime: (x, y, z) => this.primeAt(x, y, z),
      bullseye: (h, at, ticks) => this.hitTarget(h, at, ticks),
      blame: (owner, t) => this.blame(owner, t),
      swirl: (x, y, z, color, burst) => this.fx.onSwirl?.(x, y, z, color, burst)
    })
    // 坐在键盘前的那个人不用算：镜头就在他那里。没有镜头（node 里）就每个人都算
    terrain.anchors = () => (this.everyone.length > 1 || !terrain.eye() ? this.everyone.filter((p) => p.realm === this && (p !== this.leader || !terrain.eye()) && p.dimension === terrain.dimension).map((p) => p.player.pos) : [])
    // v17：自己掉的方块（没了支撑的植物、腐烂的树叶）、耕地变泥土、天黑的程度
    terrain.onDrop = (x, y, z, s) => void this.dropLoot(x, y, z, s)
    terrain.onPushUp = (x, y, z) => this.bodies.pushUp(x, y, z)
    terrain.skyDarken = () => this.skyDarken
    // v20：天气
    Object.assign(terrain.hooks, {
      difficulty: () => ['peaceful', 'easy', 'normal', 'hard'].indexOf(this.difficulty),
      randomTickSpeed: () => this.scripts?.ticker.speed ?? 3,
      onBolt: (b: LightningBolt) => this.struck(b),
      prime: (x: number, y: number, z: number) => void this.entities.primeTnt(x, y, z),
      portalMob: (x: number, y: number, z: number, r: { nextInt(n: number): number }) => this.spawning.portalMob(x, y, z, r), // v30
      living: (x: number, y: number, z: number) => this.bodies.livingNear(x, y, z),
      // v22：沙子掉下来、发射器喷东西、漏斗吸地上的
      fall: (x: number, y: number, z: number, s: number) => void this.entities.falling.push(new FallingBlock(x, y, z, s)),
      dispense: (x: number, y: number, z: number, s: number) => this.dispensing.dispense(x, y, z, s),
      items: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
        const box = new AABB(x0, y0, z0, x1, y1, z1)
        return this.drops.filter((d) => !d.removed && d.box.intersects(box))
      },
      // v23：压力板上有几个；mod 听信号
      pressing: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
        const box = new AABB(x0, y0, z0, x1, y1, z1)
        const n = { all: 0, living: 0, arrows: 0 }
        for (const b of this.bodies.all()) {
          if (!b.box.intersects(box)) continue
          n.all++
          if (b.kind === 'living') n.living++
          if (b.kind === 'arrow') n.arrows++
        }
        return n
      },
      signal: (x: number, y: number, z: number, s: number, power: number) => this.scripts?.signal(x, y, z, s, power),
      // v24：活塞推实体；mod 能拦下来
      near: (region: AABB) => this.bodies.pushables(region),
      // v25：探测铁轨看的是格子里缩 0.2 的那一块（原版 getSearchBB）
      carts: (x: number, y: number, z: number) => {
        const box = new AABB(x + 0.2, y, z + 0.2, x + 0.8, y + 0.8, z + 0.8)
        const on = this.entities.carts.filter((c) => !c.removed && c.box.intersects(box))
        return { count: on.length, fullness: on.find((c) => c.items.length)?.fullness ?? 0 }
      },
      cartViews: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
        const box = new AABB(x0, y0, z0, x1, y1, z1)
        return this.entities.fleet.all.filter((c) => !c.removed && c.items.length && c.box.intersects(box)).map((c) => c.view(() => {})) // v38：带箱子的船也算
      },
      // v26：酿好了；龙息剩的空瓶掉出来
      beacon: this.beacons.tick, // v41
      brewed: (x: number, y: number, z: number, left: ItemStack | null) => {
        if (left) this.drops.push(...dropContents(x, y, z, left))
        if (this.scripts?.listens('brew')) {
          const be = terrain.blockEntities.get(x, y, z)
          this.scripts.emit('brew', { x, y, z, bottles: be ? be.items.slice(0, 3).map(itemInfo) : [] })
        }
      },
      beforePiston: (x: number, y: number, z: number, facing: Dir, extending: boolean, cells: [number, number, number][]) =>
        !this.scripts?.listens('piston') || !this.scripts.emit('piston', { x, y, z, face: DIR_NAMES[facing], extending, blocks: cells.map(([x, y, z]) => ({ x, y, z, ...blockInfo(terrain.getBlock(x, y, z)!) })) }).cancelled,
      // v28：开门
      beforePortal: (f: PortalFrame) => {
        if (!this.scripts?.listens('portal')) return true
        return !this.scripts.emit('portal', { x: Math.min(f.x, f.x + f.dx * (f.width - 1)), y: f.y, z: f.z, axis: f.axis, width: f.width, height: f.height }).cancelled
      },
      // v29：刷怪笼、战利品箱
      cage: (x: number, y: number, z: number, be: SpawnerEntity) => this.spawning.cage(x, y, z, be),
      unpack: (be: ChestEntity) => this.spawning.unpackLoot(be),
      beforeStrike: (x: number, y: number, z: number) => !this.scripts?.listens('lightning') || !this.scripts.emit('lightning', { x, y, z }).cancelled
    })
    terrain.weather.onChange = (weather) => this.scripts?.listens('weather') && this.scripts.emit('weather', { weather })
  }
  // ---------------------------------------------------------------- 人

  /** 加入一个人；第一个加入的坐在键盘前 */
  join(p: Person): Person {
    if (this.everyone.some((o) => o.id === p.id)) throw new Error(`已经有一个 ${p.id} 了`)
    if (this.everyone.length) p.vitals.difficulty = this.difficulty
    if (!this.members.length) this.leader = p
    this.everyone.push(p)
    return p
  }
  /** 走了（坐在键盘前的、存档的主人不能走） */
  part(p: Person): boolean {
    const i = this.everyone.indexOf(p)
    if (i <= 0 || (p === this.leader && !this.vacant && !p.brain)) return false
    p.desk.close()
    if (p.bed.sleeping) p.bed.stopSleeping()
    p.vehicles.leave()
    p.angler.hook = null
    this.everyone.splice(i, 1)
    this.release(p)
    return true
  }
  /** 不归这里管了：带头的换一个 */
  release(p: Person): void {
    if (p !== this.leader) return
    const rest = this.members.filter((o) => o !== p)
    this.leader = rest.find((o) => o.spawned) ?? rest[0] ?? (this.vacant ? this.home : p)
  }
  /** 从别的世界过来的（worlds.ts）；front：屏幕跟着他来的，就是他带头 */
  take(p: Person, front: boolean): void {
    if (front || !this.members.some((o) => o !== p)) this.leader = p
  }
  /** 存档里的“玩家”：第一个加入的，不管现在操作的是谁 */
  get home(): Person {
    return this.everyone[0]
  }
  /** 键盘交给 p：原来那个人留在原地，听命令的 */
  seat(p: Person): boolean {
    const from = this.leader
    if (p === from || !p.realm.people.includes(p) || p.vitals.dead || from.vitals.dead || p.bed.sleeping || from.bed.sleeping || this.crossing.travelling) return false
    p.realm.leader = p
    p.brain = null
    from.input = still()
    from.brain = new Puppet(from)
    this.worlds.onSeat?.(from, p)
    this.worlds.show(p.realm)
    return true
  }
  /** 在这个世界里、已经站好了的人。只有一个人的时候就是他，不看站没站好（那时候世界不动） */
  get people(): Person[] {
    if (this.empty) return []
    return this.everyone.length === 1 ? this.everyone : this.everyone.filter((p) => p.realm === this && p.spawned && p.dimension === this.terrain.dimension)
  }
  /** 还活着的 */
  get living(): Person[] {
    return this.people.filter((p) => !p.vitals.dead)
  }
  /** 离这里最近的活人；一个都没有就是 leader */
  near(at: Vec3): Person {
    let best = this.leader
    let bd = Infinity
    for (const p of this.living) {
      const { pos } = p.player
      const d = (pos.x - at.x) ** 2 + (pos.y - at.y) ** 2 + (pos.z - at.z) ** 2
      if (d < bd) [best, bd] = [p, d]
    }
    return best
  }
  /** 箭、雪球、药水是谁射的扔的：owner 是哪个人；不是人是 null */
  personOf(owner: unknown): Person | null {
    return owner ? (this.everyone.find((p) => p.playerArrowTarget() === owner) ?? null) : null
  }
  /** 箭、雪球要打中 t 了：是人射的就让它知道是谁 */
  private blame(owner: unknown, t: object): void {
    const m = (t as { mob?: Mob }).mob
    const p = m && this.everyone.length > 1 ? this.personOf(owner) : null
    if (p) this.regard.provoke(m!, p)
  }

  /** 说给每个人听 */
  say(text: string, where: 'actionbar' | 'chat'): void {
    for (const p of this.everyone) p.onMessage?.(text, where)
  }
  /** 只说给在这个维度里的人听（几个人睡了，v47） */
  sayHere(text: string, where: 'actionbar' | 'chat'): void {
    for (const p of this.people) p.onMessage?.(text, where)
  }
  /** 生物看到的世界（v11，见 mobSight.ts）；不说是谁眼前的就按坐在键盘前的人算 */
  look(p: Person = this.leader): MobWorld {
    return p.mobWorld()
  }

  // ---------------------------------------------------------------- 每 tick

  /** v43：正在做只和坐在键盘前的人有关的事（他身边的小声音、小颜色）：来做客的人那边自己会做，不用告诉他们 */
  aside = false
  private asideOf(f: () => void): void {
    this.aside = true
    f()
    this.aside = false
  }
  /** v46：正在做谁的事：这时候响的声音是他弄出来的 */
  acting: Person | null = null
  by(p: Person, f: () => void): void {
    const was = this.acting
    this.acting = p
    f()
    this.acting = was
  }
  /**
   * v43：在别人家做客（net/mirror.ts）：这边的世界不自己动，等那边说。返回 false 是还没开始。
   * v46：late 是这一刻主人的话还没到，别的东西先停着；shift 是自己和主人说的差了一点，画面慢慢挪过去
   */
  visit: { tick(): boolean; readonly late?: boolean; shift?(t: number): Vec3 } | null = null
  /** v43：一个 tick 全做完了（net/door.ts 告诉来做客的人） */
  onBeat: (() => void) | null = null

  /** 这一轮里第一个走的：只该做一次的事（mod 的 tick 事件）归它 */
  private get first(): boolean {
    return this.worlds.realms.find((r) => r.members.some((p) => p.spawned)) === this || this.worlds.realms.length === 1
  }

  /** 一个 tick。顺序和原来只有一个人的时候一模一样：人先动，世界再动，人再动手 */
  tick(): boolean {
    if (this.visit) return this.visit.tick()
    for (const p of this.people) this.by(p, () => p.brain?.think(p))
    this.wakeAll()
    for (const p of this.people) p.bed.tick()
    this.crossing.tick()
    for (const p of this.people) p.resting ? p.rest() : this.by(p, () => p.move())
    this.dragons.tick() // v35
    this.bosses.tick() // v41
    this.entities.tick()
    this.flight.tick() // v36：烟花推人是在人动完以后
    this.frames.tick()
    this.leads.tick()
    this.arrivals.tick()
    this.crossing.pearlsThroughGates()
    for (const p of this.people) p.vehicles.sit()
    this.bodies.touchBlocks()
    this.asideOf(() => lookAround(this.leader.player.pos, (x, y, z) => this.terrain.getBlock(x, y, z), this.fx.onMote))
    this.terrain.tick()
    // v16：mod 脚本的 tick 事件、随机刻
    this.scripts?.tick(this.first)
    for (const p of this.people) p.resting || this.by(p, () => p.act())
    for (const t of this.entities.tnts) this.fx.onPuff?.(t.pos.x, t.pos.y + 1, t.pos.z, 'smoke')
    this.asideOf(() => this.fx.tick())
    for (const p of this.people) p.gather()
    this.tickDrops()
    this.onTick?.() // v37
    for (const p of this.people) p.resting || p.settle()
    for (const p of this.people) p.desk.tick() // v45
    // v42：刚加入的、死了又回来的：等脚下的区块好了站出来
    if (this.everyone.length > 1) for (const p of this.everyone) if (p.realm === this && !(this.vacant && p === this.home) && !p.spawned && p.dimension === this.terrain.dimension) p.spawned = p.trySpawn()
    this.onBeat?.()
    return true
  }

  /** 该睡的都睡熟了（≥ 100 tick）→ 开着昼夜循环的话跳到第二天早上；不管开没开都叫醒（原版 ServerLevel.tick、SleepStatus） */
  private wakeAll(): void {
    const { people, terrain } = this
    if (people.filter((p) => p.bed.deep).length < this.sleepersNeeded) return
    if (terrain.daylightCycle) terrain.dayTime = nextMorning(terrain.dayTime)
    for (const p of people) p.bed.wakeUp()
    terrain.weather.onWakeUp() // v20：睡一觉雨就停了
  }

  /** 百分之几的人睡了才跳过夜晚（游戏规则 playersSleepingPercentage，v42） */
  sleepingPercentage = 100
  /** 至少要一个人睡 */
  get sleepersNeeded(): number {
    return Math.max(1, Math.ceil((this.people.length * this.sleepingPercentage) / 100))
  }

  /** 地上的物品：物理、烧掉、被捡起来 */
  private tickDrops(): void {
    const { people, terrain } = this
    for (const d of this.drops) {
      // 没加载的区块里的物品不动
      if (terrain.getBlock(Math.floor(d.pos.x), Math.floor(d.pos.y), Math.floor(d.pos.z)) === null) continue
      d.tick(this.world)
      if (d.mergeTick) d.mergeWith(this.drops)
      if (d.removed) continue
      // v20：掉进火里、岩浆里的东西烧掉（下界合金的不怕）
      const at = terrain.getBlock(Math.floor(d.pos.x), Math.floor(d.pos.y), Math.floor(d.pos.z))
      if (at !== null && !/netherite|ancient_debris/.test(d.stack.item)) {
        if (isFire(at)) d.health -= NAME_BY_STATE[at] === 'minecraft:soul_fire' ? 2 : 1
        else if (FLUIDS[at].kind === FluidKind.lava) d.health -= 4
        if (d.health <= 0) d.removed = true
      }
      if (d.removed) continue
      for (const p of people) if (p.pickUp(d)) break
    }
    this.drops = this.drops.filter((d) => !d.removed)
  }

  /** 难度（v10.4）：和平不饿、自动回血；简单饿到 10 点停，普通饿到 1 点停，困难会饿死 */
  get difficulty(): Difficulty {
    return this.leader.vitals.difficulty
  }

  set difficulty(d: Difficulty) {
    for (const p of this.everyone) p.vitals.difficulty = d
  }

  // ---------------------------------------------------------------- mod 脚本（v16）

  /** mod 脚本（game.ts 加载好以后设）；没有 mod 脚本时什么都不做 */
  get scripts(): ScriptHost | null {
    return this.worlds.scripts
  }
  set scripts(s: ScriptHost | null) {
    this.worlds.scripts = s
  }

  mobGriefing = true
  /** v30：游戏规则 doMobSpawning：关了以后不自己刷怪（刷怪笼照刷） */
  doMobSpawning = true
  /** v51：游戏规则 doTraderSpawning：流浪商人来不来 */
  doTraderSpawning = true

  /** 游戏规则（v20，原版 /gamerule 的几条；randomTickSpeed 在 ScriptHost 里） */
  readonly rules: Record<string, { type: 'boolean' | 'number'; get(): boolean | number; set(v: boolean | number): void }> = {
    doWeatherCycle: { type: 'boolean', get: () => this.terrain.weather.cycle, set: (v) => (this.terrain.weather.cycle = !!v) },
    doDaylightCycle: { type: 'boolean', get: () => this.terrain.daylightCycle, set: (v) => (this.terrain.daylightCycle = !!v) },
    doFireTick: { type: 'boolean', get: () => this.terrain.fire.enabled, set: (v) => (this.terrain.fire.enabled = !!v) },
    // v21：打开以后 TNT 炸掉的方块也只留 1 / 4
    tntExplosionDropDecay: { type: 'boolean', get: () => this.tntDecay, set: (v) => (this.tntDecay = !!v) },
    // v27：关了以后生物不改方块：末影人不搬、苦力怕不炸坑、羊吃草草还在
    mobGriefing: { type: 'boolean', get: () => this.mobGriefing, set: (v) => (this.mobGriefing = !!v) },
    // v30
    doMobSpawning: { type: 'boolean', get: () => this.doMobSpawning, set: (v) => (this.doMobSpawning = !!v) },
    doTraderSpawning: { type: 'boolean', get: () => this.doTraderSpawning, set: (v) => (this.doTraderSpawning = !!v) }, // v51
    // v42：好几个人的时候，百分之几的人睡了就天亮
    playersSleepingPercentage: { type: 'number', get: () => this.sleepingPercentage, set: (v) => (this.sleepingPercentage = Math.max(0, Math.floor(Number(v)))) },
    // v28：站在传送门里多少 tick 才走
    playersNetherPortalDefaultDelay: { type: 'number', get: () => this.crossing.portalDelay.survival, set: (v) => (this.crossing.portalDelay.survival = Math.max(0, Number(v))) },
    playersNetherPortalCreativeDelay: { type: 'number', get: () => this.crossing.portalDelay.creative, set: (v) => (this.crossing.portalDelay.creative = Math.max(0, Number(v))) },
    snowAccumulationHeight: { type: 'number', get: () => this.terrain.weather.snowLayers, set: (v) => (this.terrain.weather.snowLayers = Math.max(0, Math.min(8, Number(v)))) }
  }

  // ---------------------------------------------------------------- 天气（v20）

  /** 菜单里换天气 */
  setWeather(kind: WeatherKind): void {
    this.terrain.weather.state.set(kind, this.terrain.weather.random)
  }

  /** 存档用 */
  get weatherSave() {
    const w = this.terrain.weather
    return { weather: w.state.toJSON(), rules: { weatherCycle: w.cycle, fireTick: this.terrain.fire.enabled, snowLayers: w.snowLayers, mobGriefing: this.mobGriefing, mobSpawning: this.doMobSpawning, ...(this.sleepingPercentage === 100 ? {} : { sleepers: this.sleepingPercentage }), ...(this.doTraderSpawning ? {} : { traders: false }), portalDelay: { ...this.crossing.portalDelay } } }
  }

  /**
   * 闪电劈到的（原版 LightningBolt.tick：水平 ±3、下 3 上 9 的盒子）：活物 5 点伤害、点着 8 秒，苦力怕变成闪电苦力怕；
   * 物品、经验球只有 5 点生命值，直接没了
   */
  struck(b: LightningBolt): void {
    const box = new AABB(b.x - 3, b.y - 3, b.z - 3, b.x + 3, b.y + 9, b.z + 3)
    for (const m of this.entities.mobs) if (!m.dead && box.intersects(AABB.body(m.pos, m.body.body.width, m.body.body.height))) this.zap(m)
    for (const d of this.drops) if (box.intersects(d.box)) d.removed = true
    this.leader.vehicles.struck(box)
    for (const o of this.entities.orbs) if (box.intersects(o.box)) o.removed = true
    for (const { mode, vitals: v, box: b } of this.living) {
      if (mode !== 'survival' || !box.intersects(b)) continue
      if (++v.fireTicks === 0) v.ignite(160)
      v.hurt('lightning_bolt', 5)
    }
  }

  /** v30：猪被劈了变成僵尸猪灵（原版 Pig.thunderHit），不疼也不着火；和平模式不变 */
  zap(m: Mob): void {
    if (m.kind !== 'pig' || this.difficulty === 'peaceful') return m.thunderHit()
    if (!this.mayConvert(m, 'zombified_piglin')) return m.thunderHit()
    this.entities.convert(m, 'zombified_piglin')
  }

  mayConvert(m: Mob, to: string): boolean {
    return !this.scripts?.listens('convert') || !this.scripts.emit('convert', { from: `minecraft:${m.kind}`, to: `minecraft:${to}`, x: m.pos.x, y: m.pos.y, z: m.pos.z }).cancelled
  }

  // ---------------------------------------------------------------- 方块

  /** 方块世界的读接口（v9，给 terrain/placement.ts 用） */
  get placeWorld(): PlaceWorld {
    return this.terrain.placeWorld
  }
  /** 写一格并通知邻居（v9）：门的另一半、栅栏的连接、楼梯拐弯……；v9.1 起红石也跟着算（Ground.updateBlock） */
  setAndUpdate = (x: number, y: number, z: number, s: number) => this.terrain.updateBlock(x, y, z, s)

  /** 熔炉里攒的经验（v18）：拿走产物时掉在玩家脚下，挖掉熔炉时掉在方块中间 */
  dropFurnaceXp(be: FurnaceEntity, x: number, y: number, z: number): void {
    for (const n of takeFurnaceXp(be)) this.entities.dropXp(x, y, z, n)
  }

  /**
   * 生存模式挖掉方块后掉东西（v10）：按原版的战利品表（items/loot.ts）；v10.1 起表里的 match_tool 看 tool（手上的物品）。
   * 没有战利品表（没放数据包）时掉方块自己
   */
  async dropLoot(x: number, y: number, z: number, s: number, tool?: ItemStack | null) {
    if (infested(s) && !enchantLevel(tool ?? null, 'silk_touch')) this.spawning.hatch(x, y, z) // v34
    // v36：潜影盒带着里面的东西；不管用什么挖、怎么没的都掉
    if (isBox(NAME_BY_STATE[s])) return void this.drops.push(popResource(x, y, z, packBox(NAME_BY_STATE[s], this.terrain.blockEntities.get(x, y, z) ?? this.terrain.blockEntities.justRemoved(x, y, z))))
    for (const st of await this.lootOf(s, tool)) this.drops.push(popResource(x, y, z, st))
  }

  async lootOf(s: number, tool?: ItemStack | null): Promise<ItemStack[]> {
    const name = blockLootTable(NAME_BY_BLOCK[BLOCK_OF[s]])
    let stacks: ItemStack[] | null = null
    if (hasLootTables()) {
      await loadLootTable(name)
      stacks = lootTables.blockDrops(s, tool)
    }
    stacks ??= builtinLoot(s, tool) // v17：没有原版的表时，庄稼、树叶照样掉对的东西
    if (stacks === null) {
      const item = itemOfBlock(s)
      stacks = item ? [{ item, count: 1 }] : []
    }
    return stacks
  }

  /** 潜影贝像方块一样挡路 */
  shells(box: AABB): AABB[] {
    const out: AABB[] = []
    for (const m of this.entities.mobs) if (m instanceof Shulker && !m.dead && m.box.intersects(box)) out.push(m.box)
    out.push(...this.entities.fleet.solids(box)) // v38：船也是
    return out
  }

  /** 踩坏耕地（原版 FarmBlock.fallOn）：摔得越高越容易，跳一下（1.25 格）是 75%；太小的生物（鸡）踩不坏 */
  trample(x: number, y: number, z: number, distance: number, size: number): void {
    const s = this.terrain.getBlock(x, y, z)
    if (s === null || NAME_BY_BLOCK[BLOCK_OF[s]] !== 'minecraft:farmland') return
    if (Math.random() < distance - 0.5 && size > 0.512) this.terrain.growth.toDirt(x, y, z)
  }

  /** 原版 Level.isDay：时间不固定（不是下界、末地）而且 skyDarken < 4 */
  get isDay(): boolean {
    return fixedTime(this.terrain.info?.settings ?? '') === null && this.skyDarken < 4
  }

  eyeDone(e: EnderEye): void {
    const { x, y, z } = e.pos
    sound('entity.ender_eye.death', e.pos, 1, 1, 'neutral')
    if (e.done === 'drop') this.drops.push(new ItemEntity({ item: ENDER_EYE, count: 1 }, { x, y, z }, { x: Math.random() * 0.2 - 0.1, y: 0.2, z: Math.random() * 0.2 - 0.1 }))
    else for (let i = 0; i < 8; i++) this.fx.onSwirl?.(x, y, z, 0x4fa58a, true)
  }
  /** 没有存档的玩家时，在这一点附近找地方出生（v8：原版存档的出生点；生成的世界是原点） */
  spawnCenter = { x: 0, z: 0 }

  /** v37：每 tick 的最后（周围的声音）；只有屏幕上的那个世界才要 */
  get onTick(): (() => void) | null {
    return this.worlds.shown === this ? this.worlds.onTick : null
  }
  set onTick(f: (() => void) | null) {
    this.worlds.onTick = f
  }

  // ---------------------------------------------------------------- 药水（v26）

  /** 药水砸碎、药水云碰得到的：玩家和所有活着的生物。owner：谁扔的（玩家扔的疼了会还手） */
  drenched(owner: ThrownItem['owner'], cloud = false): Drenched[] {
    const byPlayer = !!this.personOf(owner)
    const thrower = (owner as { mob?: Mob } | null)?.mob ?? null // v27：女巫扔的
    const by = thrower instanceof Monster ? thrower.name : undefined
    const out: Drenched[] = this.entities.mobs
      .filter((m) => !m.dead)
      .map((m) => ({ key: m, pos: m.pos, width: m.body.body.width, height: m.body.body.height, vitals: m.vitals, hurt: (n, from) => (this.blame(owner, { mob: m }), void m.hurtBy('indirect_magic', m === thrower ? 0 : n, { from, byPlayer, by, potion: cloud ? undefined : 'other' })), sensitive: m.kind === 'enderman' || m.kind === 'blaze' ? (from) => void m.hurtBy('indirect_magic', 1, { from, byPlayer, by, potion: 'water' }) : undefined }))
    if (!cloud) out.push(...this.dragons.drenched(byPlayer)) // v35
    for (const { player: p, vitals, hurtByMob } of this.living.map((p) => ({ player: p.player, vitals: p.vitals, hurtByMob: p.hurtByMob.bind(p) }))) out.push({ key: p, pos: p.pos, width: p.body.width, height: p.body.height, vitals, hurt: (n, from) => void hurtByMob({ name: by ?? '' }, 'indirect_magic', n, from, thrower) })
    return out
  }

  /** 玩家点着这一格的 TNT */
  primeAt(x: number, y: number, z: number): void {
    this.setAndUpdate(x, y, z, BlockType.air)
    this.entities.primeTnt(x, y, z, undefined, true)
  }

  /** 引线到头（原版 PrimedTnt.explode）：4 级，炸掉的方块全都掉东西（游戏规则 tntExplosionDropDecay 默认关） */
  explodeTnt(t: PrimedTnt): void {
    const { x, y, z } = t.center
    this.blast.explode(null, x, y, z, TNT_POWER, { damage: t.byPlayer ? 'player_explosion' : 'explosion', decay: this.tntDecay })
  }
  tntDecay = false

  /** 射中标靶（v23）：越靠近正中信号越强 */
  hitTarget(h: { x: number; y: number; z: number; nx: number; ny: number; nz: number }, at: Vec3, ticks: number): void {
    this.terrain.redstone.hitTarget(h.x, h.y, h.z, targetPower(dirOf(h.nx, h.ny, h.nz), at.x - h.x, at.y - h.y, at.z - h.z), ticks)
  }

  /**
   * 原版 Level.skyDarken（服务端 updateSkyBrightness）：
   * 0.5 + 2 × clamp(cos(太阳角度 × 2π), -0.25, 0.25) → (1 - 它) × 11 取整。白天 0，晚上 11，黄昏在中间；
   * v20：再乘上天气的系数，中午下雨是 3，雷暴是 5（所以雷暴时白天也能睡觉、怪物不怕太阳）
   */
  get skyDarken(): number {
    const { rain, thunder } = this.terrain.weather.levels(1)
    return serverSkyDarken(fixedTime(this.terrain.info?.settings ?? '') ?? this.terrain.dayTime, mthCos, rain, thunder)
  }

  /** 怪物要世界替它们做的事；打的、点着的、追的都是 me 这个人（一只怪物眼里只有一个人，见 regard.ts） */
  hostileWorld(me: Person): HostileWorld {
    const darken = this.skyDarken
    const fixed = fixedTime(this.terrain.info?.settings ?? '') !== null
    const nether = this.terrain.dimension === 'nether'
    return {
      // v29：下界的 dimension_type
      ambient: nether ? 0.1 : 0,
      spawnLight: nether ? { block: 15, level: 7 } : undefined,
      friends: (m, r) => this.entities.mobs.filter((o): o is Monster => o instanceof Monster && o !== m && o.kind === m.kind && !o.dead && withinCall(m, o, r)),
      difficulty: this.difficulty,
      skyDarken: darken,
      isDay: !fixed && darken < 4,
      thundering: this.terrain.weather.isThundering,
      light: (x, y, z) => this.terrain.lightAt(x, y, z),
      lineOfSight: (a, b) => lineOfSight(this.world.shape, a, b),
      attackPlayer: (m, damage) => me.hurtByMob(m, 'mob_attack', damage, m.pos),
      ignitePlayer: (ticks) => {
        if (me.mode === 'survival') me.vitals.ignite(ticks)
      },
      push: (v) => {
        if (me.mode !== 'survival') return
        const w = me.player.velocity
        w.x += v.x
        w.y += v.y
        w.z += v.z
      },
      afflict: (id, amp, ticks) => {
        if (me.mode === 'survival') me.vitals.addEffect(id, amp, ticks)
      },
      shoot: (a) => this.entities.arrows.push(a),
      explode: (m, x, y, z, r) => this.blast.explode(m, x, y, z, r, { keepBlocks: !this.mobGriefing }),
      // v34
      breakAt: (x, y, z) => {
        const s = this.terrain.getBlock(x, y, z)
        if (s === null) return
        this.setAndUpdate(x, y, z, propOf(s, 'waterlogged') === 'true' ? BlockType.water : BlockType.air) // v41：含水的留下水
        void this.dropLoot(x, y, z, s)
      },
      // v27
      throwItem: (t) => void this.entities.thrown.push(t),
      // v36：潜影贝
      prey: () => ({ at: () => (me.vitals.dead ? null : me.player.pos), height: () => me.player.body.height }),
      adopt: (m) => void this.entities.mobs.push(m),
      shove: (by, box, v) => {
        for (const b of this.bodies.pushables(box)) if (b.key !== by && !(b.key instanceof Shulker)) b.move(v.x, v.y, v.z)
      },
      teleport: (m, from, to) => this.mayTeleport(`minecraft:${m.kind}`, from, to, m.body.body),
      dropBlock: (state, at) => void this.dropCarried(state, at),
      sparkle: (m) => {
        for (let i = 0; i < 12; i++) this.fx.onSwirl?.(m.pos.x + (Math.random() - 0.5) * 0.5, m.pos.y + m.body.body.height + 0.3 + Math.random() * 0.3, m.pos.z + (Math.random() - 0.5) * 0.5, 0x9b30c8)
      }
    }
  }

  // ---------------------------------------------------------------- 末影人、末影珍珠（v27）

  /** 传送之前问一下 mod；可以的话两头冒紫色的星星。返回能不能去 */
  mayTeleport(entity: string, from: Vec3, to: Vec3, body: { width: number; height: number }): boolean {
    if (this.scripts?.listens('teleport') && this.scripts.emit('teleport', { entity, from: { ...from }, to: { ...to } }).cancelled) return false
    for (let i = 0; i < 48; i++) {
      const k = i / 47
      const r = () => (Math.random() - 0.5) * body.width * 2
      this.fx.onSwirl?.(from.x + (to.x - from.x) * k + r(), from.y + (to.y - from.y) * k + Math.random() * body.height, from.z + (to.z - from.z) * k + r(), 0xc05cf0)
    }
    return true
  }

  /** 末影人死了，手里的方块掉出来：按精准采集的镐子挖下来的掉（草方块还是草方块） */
  async dropCarried(state: number, at: Vec3): Promise<void> {
    const tool: ItemStack = { item: 'minecraft:diamond_axe', count: 1, ench: { 'minecraft:silk_touch': 1 } }
    for (const st of await this.lootOf(state, tool)) this.drops.push(new ItemEntity(st, { ...at }, { x: Math.random() * 0.2 - 0.1, y: 0.2, z: Math.random() * 0.2 - 0.1 }, 10))
  }

  /** 箭能射中的：玩家（创造模式射中了也不受伤，箭弹开）和所有活着的生物 */
  arrowWorld(): ArrowWorld {
    return {
      shape: this.world.shape,
      block: this.world.block,
      rainingAt: this.world.rainingAt,
      onHitTarget: (a, t) => this.blame(a.owner, t),
      // v21：着火的箭射中 TNT
      onHitBlock: (a, x, y, z, s) => {
        if (a.burning && NAME_BY_STATE[s] === 'minecraft:tnt') this.primeAt(x, y, z)
        if (a instanceof Trident) (this.personOf(a.owner) ?? this.leader).spear.stuck(a, x, y, z, NAME_BY_BLOCK[BLOCK_OF[s]])
        if (NAME_BY_STATE[s] === 'minecraft:target') this.hitTarget({ x, y, z, ...hitFace(this.world.shape, { ...a.pos, bx: x, by: y, bz: z }, a.velocity) }, a.pos, 20)
      },
      targets: () => [...this.living.map((p) => p.playerArrowTarget()), ...this.entities.mobs.filter((m) => !m.dead).map(mobTarget), ...this.leader.vehicles.targets(), ...this.frames.targets((o) => !!this.personOf(o)), ...this.projectiles.targets(), ...this.dragons.targets()]
    }
  }
}
