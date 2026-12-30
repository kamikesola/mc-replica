import type { RandomSource } from './worldgen/random/RandomSource'
import * as THREE from 'three'
import { BLOCK_BY_NAME, BLOCK_OF, BlockType, COLLISION, FLUID_KIND, FluidKind, FLUIDS, isSolid, NAME_BY_STATE, propOf, withState } from './blocks'
import Chunk, { CHUNK_SIZE } from './chunk/Chunk'
import Section from './chunk/Section'
import { FluidTicker } from './fluid/FluidTicker'
import Highlight from './highlight'
import type { SpawnedMob } from '../entity/spawn'
import Materials from './mesh/materials'
import { fillLightHood } from './light/LightEngine'
import { updateLight, type LightWorld } from './light/LightUpdater'
import { meshSection, N, nIndex, POSITION_SCALE, type SectionMesh } from './mesh/mesher'
import type { ChunkData, WorldInfo } from './worker/protocol'
import { bakeAll, setModels } from './models'
import { loadPackTextures, loadResourcePack, type LoadedPack } from './models/pack'
import { regionChunk } from '../save/anvil'
import { Poi } from '../village/poi'
import type { AABB } from '../control/physics'
import { isMovingState, type Cell, type Moving, type PushBody } from './piston'
import { neighborUpdates, type Dir, type PlaceWorld } from './placement'
import { Fire, fireSurvives, HUMID_BIOMES, isFire, type FireWorld } from './fire'
import { cellsOf, findPortal, PORTAL_STATE, type PortalFrame, type PortalWorld, type Pos } from './portal'
import { WeatherSystem, type WeatherWorld } from '../weather'
import { isRod, type LightningBolt } from '../weather/lightning'
import { MOTION_BLOCKING, type Climate } from '../weather/precipitation'
import { Growth, type GrowthWorld } from './growth'
import { NEEDS_SUPPORT } from './plants'
import { fullnessOf, isConductor, Redstone, touchBox, WAKES, type Pressing } from './redstone'
import type { WorldSave } from '../save/WorldSave'
import WorkerPool from './worker/pool'
import { ChunkGenerator } from './generator'
import { type Dimension, dimensionOf, fixedTime, sunAngle, timeOfDay } from '../sky/formulas'
import { BlockEntities } from './blockEntities'
import type { MadeMob } from './worldgen/structure/piece'
import type { Rot } from './turnState'
import type { BeaconEntity } from '../beacon/beacon'
import { brewTick, createBlockEntity, furnaceTick, isContainer, type BlockEntity, type ChestEntity, type SpawnerEntity } from '../items/containers'
import type { ItemStack } from '../items/items'
import { containerAt, hopperTick, type HopperWorld } from '../items/hopper'
import { maxStack } from '../items/items'
import { Falling, type FallingWorld } from './falling'
import * as heard from '../sound/blocks'

export { BlockType } from './blocks'

const SPAWNER = BLOCK_BY_NAME['minecraft:spawner']
const BEACON = BLOCK_BY_NAME['minecraft:beacon']
const isHopper = (s: number) => NAME_BY_STATE[s] === 'minecraft:hopper'

/** 别的人脚下往外留几个区块（v42）；原版每个人都按视距来，浏览器里少留一点 */
const ANCHOR = 3

/**
 * Terrain：管理整个世界的区块（对应原项目的 Terrain 类）。
 *
 * 每帧 update() 做三件事：
 *   1. 看玩家在哪个区块
 *   2. 视距内还没加载的区块，按“离玩家近的优先”交给 Worker 生成
 *   3. 视距外的区块卸载，释放显存
 *
 * 另外提供 getBlock / setBlock，给碰撞检测和挖放方块用。
 * 玩家改过的方块记在 edits 里（相当于原项目的 customBlocks），区块卸载后再加载也不会丢。
 *
 * v1 的变化：区块按 16³ 的 section 存储和画。挖一个方块只重建它周围的 section，而不是整根区块。
 * v3 的变化：水和岩浆会流动（fluid/FluidTicker.ts），由 tick() 每个游戏 tick 推进一次。
 * 方块改动先只记下“哪些 section 要重建”，每帧统一重建一次（流体一个 tick 可能改几百格）。
 *
 * v6 的变化：区块生成分两步。
 *   1. 生成方块（Worker，'chunk'）：视距外再多生成一圈
 *   2. 点亮 + 生成网格（Worker，'light'）：周围 8 个区块都生成好了才能做（光会从邻居照过来），做完才显示
 * 之后挖放方块、流体流动，光照在主线程增量更新（light/LightUpdater.ts），亮度变了的 section 也重建网格。
 */
export default class Terrain {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  pool = new WorkerPool()
  /** 区块生成的调度器（v10.2）：原型 / 装饰 / 组装三种任务，每样只算一次 */
  gen = new ChunkGenerator(this.pool)
  /** v35：(0, 0) 往外这么多个区块一直留着，不管人在哪（末影龙在主岛上飞）；0 是不留 */
  keep = 0
  /** v42：别的人在哪（control/realm.ts），他们脚下的区块也要留着 */
  anchors: () => readonly { x: number; z: number }[] = () => []
  materials = new Materials()
  highlight: Highlight

  /** 视距（区块数），原版默认 12，这里浏览器里先用小一点 */
  distance = 6
  chunks = new Map<string, Chunk>()
  /** 正在 Worker 里生成的区块 */
  private loading = new Set<string>()
  /** 每次换种子 / 重新加载 +1，用来丢弃旧的区块结果 */
  private generation = 0
  /** 玩家改过的方块：区块 key → (方块编号 → 方块类型)，编号见 Chunk.index() */
  edits = new Map<string, Map<number, BlockType>>()
  /** 箱子、熔炉这类方块实体（v10.3），和 edits 一样不跟着区块卸载 */
  blockEntities = new BlockEntities(() => this.info?.minY ?? 0)
  /** 红石（v9.1）：信号、计划刻（火把、中继器、按钮……） */
  redstone = new Redstone({
    get: (x, y, z) => this.getBlock(x, y, z),
    // v24：不马上重建网格（活塞一次改几十格），这一帧画之前会一起重建
    set: (x, y, z, s) => {
      if (this.writeBlock(x, y, z, s)) this.fluids.blockChanged(x, y, z)
    },
    prime: (x, y, z) => this.hooks.prime?.(x, y, z),
    dispense: (x, y, z, s) => this.hooks.dispense?.(x, y, z, s),
    // v23
    drop: (x, y, z, s) => this.onDrop?.(x, y, z, s),
    output: (x, y, z) => {
      const be = this.blockEntities.get(x, y, z)
      return be?.kind === 'comparator' ? be.output : 0
    },
    setOutput: (x, y, z, power) => {
      const be = this.blockEntities.getOrCreate(x, y, z, 'minecraft:comparator')
      if (be?.kind === 'comparator') be.output = power
    },
    fullness: (x, y, z, s) => {
      const name = NAME_BY_STATE[s]
      if (!isContainer(name)) return null
      // 打不开的箱子（上面压着东西）读到 0
      if (/chest$/.test(name) && isConductor(this.getBlock(x, y + 1, z) ?? BlockType.air)) return 0
      const c = containerAt(this.hopperWorld, x, y, z)
      return c && fullnessOf(Array.from({ length: c.size }, (_, i) => c.get(i)), (i) => maxStack(c.get(i)!.item))
    },
    openers: (x, y, z) => (this.opened.some((p) => p[0] === x && p[1] === y && p[2] === z) ? 1 : 0),
    pressing: (x, y, z, s) => {
      const [x0, y0, z0, x1, y1, z1] = touchBox(s)
      return this.hooks.pressing?.(x + x0, y + y0, z + z0, x + x1, y + y1, z + z1) ?? { all: 0, living: 0, arrows: 0 }
    },
    sky: (x, y, z) => {
      const l = this.lightAt(x, y, z)
      return l && this.info?.hasSkyLight ? { light: l.sky - this.skyDarken(), angle: Math.fround(sunAngle(timeOfDay(this.fixedTime ?? this.dayTime))) } : null
    },
    signal: (x, y, z, s, power) => this.hooks.signal?.(x, y, z, s, power),
    // v24：活塞
    moving: (x, y, z) => this.movingAt(x, y, z),
    setMoving: (x, y, z, m) => {
      if (m) this.blockEntities.put(x, y, z, m)
      else this.blockEntities.remove(x, y, z)
      if (m) this.movingCount++
    },
    near: (box) => this.hooks.near?.(box) ?? [],
    carts: (x, y, z) => this.hooks.carts?.(x, y, z) ?? { count: 0, fullness: 0 },
    beforePiston: (...a) => this.hooks.beforePiston?.(...a) ?? true
  })

  /** v24：正在被活塞推着走的方块（方块实体），没有返回 null */
  movingAt(x: number, y: number, z: number): Moving | null {
    const s = this.getBlock(x, y, z)
    if (s === null || !isMovingState(s)) return null
    const be = this.blockEntities.get(x, y, z)
    return be?.kind === 'piston' ? be : null
  }
  /** 有几个在动（每 tick 数一遍，开始动的时候先加上）：0 的时候碰撞不用往外多看 */
  movingCount = 0
  /** 画的时候用：在动的方块和它们的格子 */
  readonly movings: { x: number; y: number; z: number; m: Moving }[] = []
  /** v29：加载着的刷怪笼（画里面转的小怪用） */
  readonly beacons: { x: number; y: number; z: number; be: BeaconEntity }[] = []
  readonly cages: { x: number; y: number; z: number; be: SpawnerEntity }[] = []

  /** v23：玩家开着的箱子（陷阱箱会发信号） */
  private opened: [number, number, number][] = []
  /** v39：这个箱子有人开着（猫不去坐） */
  isOpened(x: number, y: number, z: number): boolean {
    return this.opened.some((p) => p[0] === x && p[1] === y && p[2] === z)
  }
  setOpened(at: [number, number, number][]): void {
    this.lids(at)
    const cells = [...this.opened, ...at].filter(([x, y, z]) => NAME_BY_STATE[this.getBlock(x, y, z) ?? BlockType.air] === 'minecraft:trapped_chest')
    this.opened = at
    for (const c of cells) this.redstone.changed(...c)
    if (cells.length) this.redstone.process()
  }

  /** v37：箱子的盖子响一声；大箱子在两半中间响一次 */
  private lids(at: [number, number, number][]): void {
    for (const [cells, open] of [[this.opened, false], [at, true]] as const) {
      if (!cells.length || (this.opened.length && at.length && this.opened[0].join() === at[0].join())) continue
      const n = cells.length
      const s = this.getBlock(...cells[0])
      if (s !== null) heard.lid(cells.reduce((a, c) => a + c[0], 0) / n, cells[0][1], cells.reduce((a, c) => a + c[2], 0) / n, s, open)
    }
  }

  /** v22：沙子、沙砾、粉末、铁砧：脚下空了就掉 */
  falling = new Falling(
    ((t: Terrain): FallingWorld => ({
      get minY() {
        return t.info?.minY ?? -64
      },
      get: (x, y, z) => t.getBlock(x, y, z),
      set: (x, y, z, s) => t.updateBlock(x, y, z, s, false),
      drop: (x, y, z, s) => t.fall(x, y, z, s)
    }))(this)
  )

  /** v22：这一格变成实体往下掉（mod 也能叫别的方块掉） */
  fall(x: number, y: number, z: number, s: number): void {
    this.updateBlock(x, y, z, propOf(s, 'waterlogged') === 'true' ? BlockType.water : BlockType.air, false)
    this.hooks.fall?.(x, y, z, s)
  }

  /**
   * 玩家改一格（v9 / v9.1）：写进去，邻居的形状跟着变（placement.neighborUpdates），再让红石算一遍
   */
  updateBlock(x: number, y: number, z: number, s: number, now = true): void {
    // v17：now = false 时不马上重建网格，等这一帧结束一起重建（作物、树自己长的，一次可能改几百格）
    const set = (x: number, y: number, z: number, s: number) => {
      const old = this.getBlock(x, y, z)
      if (this.writeBlock(x, y, z, s)) {
        this.fluids.blockChanged(x, y, z)
        if (old !== null && old !== s) heard.changed(x, y, z, old, s) // v37：开门、拉杆……
      }
      // v28：点火（原版 BaseFireBlock.onPlace）：在完整的门框里就开门
      if (isFire(s) && old !== null && BLOCK_OF[old] !== BLOCK_OF[s] && this.light(x, y, z, s)) return
      this.redstone.changed(x, y, z)
      this.growth.changed(x, y, z)
      this.fire.changed(x, y, z, s)
    }
    set(x, y, z, s)
    neighborUpdates(this.placeWorld, (nx, ny, nz, ns, old) => {
      set(nx, ny, nz, ns)
      // v17：待不住的植物掉东西；两格高的花草，另一半没了跟着没的那一半不掉（挖的那一半已经掉了）
      if (ns === BlockType.air && old !== BlockType.air) heard.broke(nx, ny, nz, old)
      if (ns === BlockType.air && NEEDS_SUPPORT[old] && !(propOf(old, 'half') === 'lower' && this.getBlock(nx, ny + 1, nz) === BlockType.air)) this.onDrop?.(nx, ny, nz, old)
    }, x, y, z)
    // v28：全部改完再重建一次：拆一扇大门一下子没了 441 格
    if (now) this.flushRemesh()
    this.redstone.process()
  }

  // ---------------------------------------------------------------- 下界传送门（v28，规则在 portal.ts）

  /** 现在是哪个维度 */
  get dimension(): Dimension {
    return dimensionOf(this.info?.settings ?? '')
  }

  /** 给传送门的规则看的世界 */
  readonly portalWorld: PortalWorld = ((t: Terrain): PortalWorld => ({
    get: (x, y, z) => t.getBlock(x, y, z),
    get minY() {
      return t.info?.minY ?? -64
    },
    get maxY() {
      return (t.info?.minY ?? -64) + (t.info?.height ?? 384) - 1
    }
  }))(this)

  /** 刚放下一团火：门框完整就开门；开不了、火又待不住的话就没了。返回是不是已经不是火了 */
  private light(x: number, y: number, z: number, s: number): boolean {
    const f = this.dimension === 'end' ? null : findPortal(this.portalWorld, x, y, z)
    if (f && (this.hooks.beforePortal?.(f) ?? true)) {
      this.fillPortal([...cellsOf(f)], PORTAL_STATE[f.axis])
      return true
    }
    if (fireSurvives(this.placeWorld, x, y, z, s)) return false
    this.writeBlock(x, y, z, BlockType.air)
    return true
  }

  /** 放传送门方块：不通知邻居（原版的标志 18），不然放第一格的时候门还不完整，自己就没了 */
  fillPortal(cells: Iterable<Pos>, s: number): void {
    for (const [x, y, z] of cells) if (this.writeBlock(x, y, z, s)) this.fluids.blockChanged(x, y, z)
  }

  /**
   * 这个维度里所有的传送门方块。传送门只能是玩家点出来、或者走过来时造出来的，所以翻一遍改过的方块就全了；
   * 导入的原版存档还要看区域文件里 (x, z) 周围 radius 格（改过的以我们的为准）
   */
  async portals(x: number, z: number, radius: number): Promise<Pos[]> {
    const out: Pos[] = []
    const minY = this.info?.minY ?? -64
    if (this.world?.meta.source === 'vanilla') {
      const jobs: Promise<void>[] = []
      for (let cx = (x - radius) >> 4; cx <= (x + radius) >> 4; cx++)
        for (let cz = (z - radius) >> 4; cz <= (z + radius) >> 4; cz++)
          jobs.push(
            (async () => {
              const region = await this.world!.region(cx, cz)
              const raw = region && regionChunk(region, cx, cz)
              if (!raw) return
              const edits = this.edits.get(`${cx},${cz}`)
              for (const i of await this.pool.call('vanillaPortals', { compression: raw.compression, data: raw.data })) if (!edits?.has(i)) out.push([cx * 16 + (i & 15), (i >> 8) + minY, cz * 16 + ((i >> 4) & 15)])
            })()
          )
      await Promise.all(jobs)
    }
    return [...out, ...this.ownPortals()]
  }

  /** 改过的方块里的传送门 */
  *ownPortals(): Generator<Pos> {
    const minY = this.info?.minY ?? -64
    for (const [key, edits] of this.edits) {
      let origin: [number, number] | null = null
      for (const [i, s] of edits) {
        if (s !== PORTAL_STATE.x && s !== PORTAL_STATE.z) continue
        const [cx, cz] = (origin ??= key.split(',').map(Number) as [number, number])
        yield [cx * 16 + (i & 15), (i >> 8) + minY, cz * 16 + ((i >> 4) & 15)]
      }
    }
  }

  /** 给放方块、方块更新看的世界（v17 起带光照：作物、蘑菇要看亮度） */
  readonly placeWorld: PlaceWorld = { get: (x, y, z) => this.getBlock(x, y, z), light: (x, y, z) => this.lightAt(x, y, z) }

  /** v17：方块自己掉了（植物没了支撑、树叶腐烂），按战利品表掉东西（Realm 设） */
  onDrop: ((x: number, y: number, z: number, s: number) => void) | null = null
  /** v17：耕地变回泥土时把站在上面的往上抬（Realm 设） */
  onPushUp: ((x: number, y: number, z: number) => void) | null = null
  /** v17：天黑的程度 0..11（Realm 设） */
  skyDarken: () => number = () => 0

  /** 作物、树苗、草、树叶……自己变化（v17）；哪些格子被挑中见 randomTick.ts */
  growth = new Growth(
    ((t: Terrain): GrowthWorld => ({
      get minY() {
        return t.info?.minY ?? -64
      },
      get height() {
        return t.info?.height ?? 384
      },
      get: (x, y, z) => t.getBlock(x, y, z),
      set: (x, y, z, s) => t.updateBlock(x, y, z, s, false),
      light: (x, y, z) => t.lightAt(x, y, z),
      skyDarken: () => t.skyDarken(),
      drop: (x, y, z, s) => t.onDrop?.(x, y, z, s),
      pushUp: (x, y, z) => t.onPushUp?.(x, y, z),
      rainingAt: (x, y, z) => t.weather.rainingAt(x, y, z),
      portal: (x, y, z, r) => t.hooks.portalMob?.(x, y, z, r)
    }))(this)
  )

  /** v20：火 */
  fire = new Fire(
    ((t: Terrain): FireWorld => ({
      get: (x, y, z) => t.getBlock(x, y, z),
      set: (x, y, z, s) => t.updateBlock(x, y, z, s, false),
      setQuiet: (x, y, z, s) => t.setQuiet(x, y, z, s),
      rainingAt: (x, y, z) => t.weather.rainingAt(x, y, z),
      difficulty: () => t.hooks.difficulty(),
      humid: (x, _y, z) => HUMID_BIOMES.has(t.climateAt(x, z)?.id ?? ''),
      prime: (x, y, z) => t.hooks.prime?.(x, y, z)
    }))(this)
  )

  /** v20：天气要从游戏那边（Realm）知道的 */
  hooks = {
    /** 原版 Difficulty.getId */
    difficulty: () => 2,
    randomTickSpeed: () => 3,
    /** 闪电伤到周围的东西 */
    onBolt: null as ((b: LightningBolt) => void) | null,
    /** 这一列附近看得到天的生物 */
    living: null as ((x: number, y: number, z: number) => [number, number, number][]) | null,
    /** 要落雷了；返回 false 就不落（mod） */
    beforeStrike: null as ((x: number, y: number, z: number) => boolean) | null,
    /** v21：这一格的 TNT 点着了（红石、火）；方块已经没了 */
    prime: null as ((x: number, y: number, z: number) => void) | null,
    /** v22：这一格的方块开始往下掉；发射器喷一次；地上的物品（漏斗吸） */
    fall: null as ((x: number, y: number, z: number, s: number) => void) | null,
    dispense: null as ((x: number, y: number, z: number, s: number) => void) | null,
    items: null as HopperWorld['items'] | null,
    /** v23：这个盒子里有几个实体；mod 听着的方块信号变了 */
    pressing: null as ((x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => Pressing) | null,
    signal: null as ((x: number, y: number, z: number, s: number, power: number) => void) | null,
    /** v24：活塞旁边能推的实体；活塞要推了，返回 false 就不推（mod） */
    near: null as ((region: AABB) => Iterable<PushBody>) | null,
    /** v25：探测铁轨上的矿车；这个盒子里能装东西的矿车（漏斗、投掷器） */
    carts: null as ((x: number, y: number, z: number) => { count: number; fullness: number }) | null,
    cartViews: null as HopperWorld['carts'] | null,
    /** v26：酿造台酿好了一次；left 是掉出来的空瓶（龙息） */
    /** v41：信标每 tick 看一次 */
    beacon: null as ((x: number, y: number, z: number, be: BeaconEntity) => void) | null,
    brewed: null as ((x: number, y: number, z: number, left: ItemStack | null) => void) | null,
    /** v29：刷怪笼的一个 tick（生物在 Realm 那边）；第一次打开战利品箱 */
    cage: null as ((x: number, y: number, z: number, be: SpawnerEntity) => void) | null,
    unpack: null as ((be: ChestEntity) => void) | null,
    /** v30：随机刻挑中了传送门的一格（主世界里会走出僵尸猪灵） */
    portalMob: null as ((x: number, y: number, z: number, r: RandomSource) => void) | null,
    /** v28：门框里点着了，要开门；返回 false 就不开（mod） */
    beforePortal: null as ((f: PortalFrame) => boolean) | null,
    beforePiston: null as ((x: number, y: number, z: number, facing: Dir, extending: boolean, cells: Cell[]) => boolean) | null
  }

  /** v20：天气 */
  weather = new WeatherSystem(
    ((t: Terrain): WeatherWorld => ({
      get minY() {
        return t.info?.minY ?? -64
      },
      get height() {
        return t.info?.height ?? 384
      },
      get: (x, y, z) => t.getBlock(x, y, z),
      set: (x, y, z, s) => t.updateBlock(x, y, z, s, false),
      light: (x, y, z) => t.lightAt(x, y, z),
      top: (x, z) => t.rainTop(x, z),
      climate: (x, z) => t.climateAt(x, z),
      surface: (x, z) => {
        const y = t.topNonAirY(x, z)
        return y === null ? null : y + 1
      },
      chunks: () => t.tickingChunks(),
      randomTickSpeed: () => t.hooks.randomTickSpeed(),
      spreadsFire: () => t.hooks.difficulty() >= 2,
      fireTick: () => t.fire.enabled,
      powerRod: (x, y, z, s) => {
        t.updateBlock(x, y, z, s, false)
        t.redstone.schedule(x, y, z, 8)
      },
      hurt: (b) => t.hooks.onBolt?.(b),
      living: (x, y, z) => t.hooks.living?.(x, y, z) ?? [],
      rods: (x, z, r) => t.rods(x, z, r),
      beforeStrike: (x, y, z) => t.hooks.beforeStrike?.(x, y, z) ?? true
    }))(this)
  )

  /** 打开着的存档（v8）；null 表示不保存 */
  world: WorldSave | null = null
  /** 原版存档（v8）：从存档读出来的区块数，换成代替品的 / 不认识的原版方块（名字 → 格数） */
  vanillaStats = { chunks: 0, substituted: new Map<string, number>(), unknown: new Map<string, number>() }
  /** 贪婪网格开关（G 键），关掉就是 v0 那样一个面一个四边形，方便对比 */
  greedy = true

  /** 世界信息（种子、高度、海平面……），init 之后才有 */
  info: WorldInfo | null = null
  /**
   * 游戏时间（v6）：刻，每个 tick +1，24000 一天。0 是早上 6 点（原版新世界从 0 开始）。
   * 下界、末地的时间是固定的（fixedTime），这里的数照样走，但天空用固定值
   */
  dayTime = 0
  /** 这次打开以后跑了多少 tick（v20：雨、云的动画；昼夜循环关了也照走） */
  gameTick = 0
  /** v40：床、工作方块、钟都在哪 */
  readonly poi = new Poi()
  /** 原版游戏规则 doDaylightCycle */
  daylightCycle = true
  /** 维度的固定时间（下界 18000、末地 6000），主世界 null */
  fixedTime: number | null = null
  /** 最近一个区块的生成耗时，F3 里显示 */
  lastChunkMs = 0
  /** 最近一次主线程重建 section 网格的耗时 */
  lastRemeshMs = 0
  /** 最近一个区块算光照 + 网格的耗时（v6） */
  lastLightMs = 0
  /** 等待重建网格的 section（"cx,cz,sy"） */
  private dirty = new Set<string>()
  /** 流体流动（计划刻） */
  fluids = new FluidTicker({
    get: (x, y, z) => this.getBlock(x, y, z),
    set: (x, y, z, b) => {
      // v17：水冲掉花草、庄稼时掉东西（原版 WaterFluid.beforeDestroyingBlock；岩浆是烧掉，不掉）
      const old = this.getBlock(x, y, z)
      if (old !== null && old !== BlockType.air && FLUIDS[old].kind === FluidKind.none && FLUIDS[b].kind === FluidKind.water) this.onDrop?.(x, y, z, old)
      return this.writeBlock(x, y, z, b)
    }
  })

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.scene = scene
    this.camera = camera
    this.highlight = new Highlight(scene)
    this.blockEntities.unpack = (x, y, z, be) => {
      this.hooks.unpack?.(be)
      this.blockEntityChanged(x, y, z)
    }
  }

  /** 通知所有 Worker 换种子 / noise_settings，并清空现有区块 */
  async init(seed: string, settings: string, edits?: Map<string, Map<number, BlockType>>, blockEntities?: Map<string, [number, BlockEntity][]>): Promise<WorldInfo> {
    await this.loadModels()
    // v28：换维度的时候世界高度也变了：新的 info 回来之前不加载区块
    this.info = null
    this.edits = edits ?? new Map()
    this.blockEntities.clear()
    for (const [k, list] of blockEntities ?? []) this.blockEntities.load(k, list)
    this.redstone.clear()
    this.fluids.clear()
    this.growth.clear()
    this.fire.clear()
    this.falling.clear()
    this.reload()
    this.info = await this.pool.broadcast('init', { seed, settings })
    this.redstone.bounds = { minY: this.info.minY, height: this.info.height }
    this.gen.reset(this.info.features)
    this.fixedTime = fixedTime(this.info.settings)
    this.fluids.hot = this.dimension === 'nether' // v28
    this.weather.active = this.info.hasSkyLight
    this.weather.clear()
    return this.info
  }

  /** 原版资源包（v7.1）：有就读进来、烘焙模型、做纹理数组，发给每个 Worker；只做一次 */
  private modelsReady: Promise<void> | null = null
  /** 读进来的资源包（v10：物品图标、挖掘的裂纹也从这里取） */
  pack: LoadedPack | null = null
  /** 用的是哪个资源包（F3 显示），没有是 null */
  resourcePack: string | null = null
  loadModels(): Promise<void> {
    this.modelsReady ??= (async () => {
      const pack = await loadResourcePack()
      this.pack = pack
      const models = pack ? bakeAll(pack.source) : null
      setModels(models)
      if (pack && models) {
        this.materials.setPackTextures(await loadPackTextures(pack, models.textures))
        this.resourcePack = pack.name
      }
      await this.pool.broadcast('models', { models })
    })()
    return this.modelsReady
  }

  /**
   * 区块生成时放的动物（v11）：wantsSpawn 说这个区块要不要放（第一次生成、不是导入的原版存档），
   * 光照任务顺便按原版算出来，交给 onSpawns（EntityManager）
   */
  wantsSpawn: ((cx: number, cz: number) => boolean) | null = null
  onSpawns: ((cx: number, cz: number, mobs: SpawnedMob[], made?: MadeMob[]) => void) | null = null

  /** 丢掉所有区块重新生成（玩家改动保留） */
  reload(): void {
    for (const c of this.chunks.values()) c.dispose(this.scene)
    this.chunks.clear()
    this.poi.clear()
    this.loading.clear()
    this.gen.reset(this.info?.features ?? true)
    this.generation++
  }

  setGreedy(on: boolean): void {
    this.greedy = on
    this.reload()
  }

  /** 线框开关（K 键）：给每个 section 网格挂一个共用几何体的线框子网格 */
  setWireframe(on: boolean): void {
    this.materials.wireframe = on
    for (const c of this.chunks.values()) for (const m of [...c.meshes, ...c.waterMeshes]) if (m) this.applyWire(m)
  }

  private applyWire(mesh: THREE.Mesh): void {
    const has = mesh.children.length > 0
    if (this.materials.wireframe && !has) {
      const w = new THREE.Mesh(mesh.geometry, this.materials.wire)
      w.renderOrder = 2
      mesh.add(w)
    } else if (!this.materials.wireframe && has) mesh.clear()
  }

  // ---------------------------------------------------------------- 每帧调用

  update = () => {
    if (!this.info) return
    this.flushRemesh()
    this.materials.flushTints()
    const pcx = Math.floor(this.camera.position.x / CHUNK_SIZE)
    const pcz = Math.floor(this.camera.position.z / CHUNK_SIZE)
    const inView = (cx: number, cz: number, extra: number) => (cx - pcx) ** 2 + (cz - pcz) ** 2 <= (this.distance + extra + 0.5) ** 2 || kept(cx, cz, extra)
    // 镜头再远也留着的几块：末地主岛（v35）、别的人脚下（v42）
    const islands = this.anchors().map((a) => ({ x: Math.floor(a.x / CHUNK_SIZE), z: Math.floor(a.z / CHUNK_SIZE), r: Math.min(ANCHOR, this.distance) }))
    if (this.keep) islands.push({ x: 0, z: 0, r: this.keep })
    const kept = (cx: number, cz: number, extra: number) => islands.some((a) => Math.max(Math.abs(cx - a.x), Math.abs(cz - a.z)) <= a.r + extra)

    // 卸载：比生成范围（视距 + 1）再多一圈才卸，避免在边界来回走时反复加载
    for (const [key, c] of this.chunks) {
      if (Math.max(Math.abs(c.cx - pcx), Math.abs(c.cz - pcz)) > this.distance + 2 && !kept(c.cx, c.cz, 2)) {
        c.dispose(this.scene)
        this.chunks.delete(key)
        this.poi.drop(c.cx, c.cz)
      }
    }

    // 区块生成的中间结果（原型、装饰）只留玩家附近的：最外圈区块的装饰还要用到再往外 2~3 个区块的前序装饰和它们的原型
    this.gen.evict([{ x: pcx, z: pcz, r: this.distance }, ...islands].map((a) => ({ ...a, r: a.r + 5 })))

    // 每个 Worker 最多排 2 个任务。先算光照（便宜，算完就能显示），再发生成区块的任务，都从离玩家最近的开始
    const maxInFlight = this.pool.size * 2
    if (this.pool.busy < maxInFlight) {
      const ready: [number, Chunk][] = []
      for (const c of this.chunks.values()) {
        if (c.light || c.lighting || !inView(c.cx, c.cz, 0)) continue
        if (this.neighbors(c).every((n) => n)) ready.push([(c.cx - pcx) ** 2 + (c.cz - pcz) ** 2, c])
      }
      ready.sort((a, b) => a[0] - b[0])
      for (const [, c] of ready.slice(0, maxInFlight - this.pool.busy)) this.relight(c)
    }
    this.gen.pump(maxInFlight)

    // 新区块：只是向调度器“预约”，它按依赖拆成任务排队。同时预约的不超过 Worker 数 × 3，离玩家近的先
    const room = this.pool.size * 3 - this.loading.size
    if (room <= 0) return
    const wanted: [number, number, number][] = []
    const r = this.distance + 1
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (!inView(pcx + dx, pcz + dz, 1)) continue // 圆形视距
        const key = `${pcx + dx},${pcz + dz}`
        if (!this.chunks.has(key) && !this.loading.has(key)) wanted.push([dx * dx + dz * dz, pcx + dx, pcz + dz])
      }
    }
    const asked = new Set<string>()
    for (const { x, z, r: near } of islands)
      for (let cx = x - near - 1; cx <= x + near + 1; cx++)
        for (let cz = z - near - 1; cz <= z + near + 1; cz++) {
          const [dx, dz] = [cx - pcx, cz - pcz]
          const key = `${cx},${cz}`
          if ((dx * dx + dz * dz > (r + 0.5) ** 2 || Math.max(Math.abs(dx), Math.abs(dz)) > r) && !this.chunks.has(key) && !this.loading.has(key) && !asked.has(key)) {
            asked.add(key)
            // 人脚下的先来，不排在镜头周围那一大圈后面；主岛（keep）照旧按离镜头多远
            wanted.push([x || z ? (cx - x) ** 2 + (cz - z) ** 2 : dx * dx + dz * dz, cx, cz])
          }
        }
    wanted.sort((a, b) => a[0] - b[0])
    for (const [d2, cx, cz] of wanted.slice(0, room)) this.load(cx, cz, d2)
  }

  /** 周围 8 个区块（先 z 后 x，不含自己）；没生成的是 undefined */
  private neighbors(c: Chunk): (Chunk | undefined)[] {
    const out: (Chunk | undefined)[] = []
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (dx || dz) out.push(this.chunks.get(`${c.cx + dx},${c.cz + dz}`))
    return out
  }

  /** 点亮一个区块：把周围 3×3 的方块发给 Worker，算光照和网格（v6） */
  private relight(c: Chunk): void {
    const nine: Chunk[] = []
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) nine.push(this.chunks.get(`${c.cx + dx},${c.cz + dz}`)!)
    const versions = nine.map((n) => n.version)
    const generation = this.generation
    c.lighting = true
    this.pool
      .call('light', {
        chunks: nine.map((n) => n.flat),
        greedy: this.greedy,
        cx: c.cx,
        cz: c.cz,
        spawn: this.world?.meta.source !== 'vanilla' && (this.wantsSpawn?.(c.cx, c.cz) ?? false)
      })
      .then((r) => {
        c.lighting = false
        if (generation !== this.generation || this.chunks.get(`${c.cx},${c.cz}`) !== c) return
        // 算的时候有方块变了（挖放方块、流体）：作废，下一帧重新算
        if (nine.some((n, i) => n.version !== versions[i])) return
        c.light = r.light
        this.lastLightMs = r.ms
        // 落定改的方块（v7，树叶的 distance）：直接写进去，不算玩家的改动、也不影响光照
        for (let k = 0; k < r.changes.length; k += 2) c.setRaw(r.changes[k], r.changes[k + 1])
        for (let sy = 0; sy < r.meshes.length; sy++) this.setSectionMesh(c, sy, r.meshes[sy])
        this.syncBorders(c)
        // v32：结构里自带的（堡垒遗迹里的猪灵）也在这时候放；wantsSpawn 说放过了的不再放
        if (r.spawns || c.made) this.onSpawns?.(c.cx, c.cz, r.spawns ?? [], c.made ?? [])
        c.made = null
      })
      .catch((e) => {
        c.lighting = false
        console.error(`区块 ${c.cx},${c.cz} 光照失败`, e)
      })
  }

  /**
   * 刚点亮的区块：把它边上一圈的亮度抄给已经点亮的邻居（邻居的光照数组里存着这一圈的副本）。
   * 一般两边算出来是一样的；邻居点亮之后这边的方块改过时才会不一样，那时邻居的网格也要重建
   */
  private syncBorders(c: Chunk): void {
    for (const n of this.neighbors(c)) {
      if (!n?.light) continue
      const dx = c.cx - n.cx
      const dz = c.cz - n.cz
      const touched = new Set<number>()
      for (let y = c.minY; y < c.minY + c.height; y++)
        for (let lz = -1; lz <= 16; lz++)
          for (let lx = -1; lx <= 16; lx++) {
            // n 的局部坐标 (lx, lz) 落在 c 里的格子
            const cx = lx - dx * 16
            const cz = lz - dz * 16
            if (cx < 0 || cx > 15 || cz < 0 || cz > 15) continue
            const v = c.light![c.lightIndex(cx, y, cz)]
            const i = n.lightIndex(lx, y, lz)
            if (n.light[i] !== v) {
              n.light[i] = v
              touched.add(n.sectionIndex(y))
            }
          }
      for (const sy of touched) for (const s of [sy - 1, sy, sy + 1]) if (s >= 0 && s < n.sections.length) this.dirty.add(`${n.cx},${n.cz},${s}`)
    }
  }

  /**
   * 在这里造一座结构、放一块模板（v32，/place）：Worker 算出改哪些格子，这里写进世界。没加载的区块里的部分不放
   * @returns 放了几格、跳过几格、自带哪些生物（调用的人去放）；没有这个名字返回 null
   */
  async place(kind: 'structure' | 'template', id: string, x: number, y: number, z: number, rot: Rot): Promise<{ placed: number; skipped: number; mobs: MadeMob[] } | null> {
    const key = this.info
    const r = await this.pool.call('build', { kind, id, x, y, z, rot })
    if (!r) return null
    if (this.info !== key) throw new Error('放到一半换了世界')
    let [placed, skipped] = [0, 0]
    const put = (i: number, a: Int32Array): boolean => {
      const [px, py, pz] = [a[i], a[i + 1], a[i + 2]]
      const old = this.getBlock(px, py, pz)
      if (old === null) {
        skipped++
        return false
      }
      let s = a[i + 3]
      // 水里的：能含水的含上
      const f = FLUIDS[old]
      if (f.source && f.kind === FluidKind.water && propOf(s, 'waterlogged') === 'false') s = withState(s, { waterlogged: true })
      if (s !== old && this.writeBlock(px, py, pz, s)) this.fluids.blockChanged(px, py, pz)
      placed++
      return true
    }
    for (let i = 0; i < r.cells.length; i += 4) put(i, r.cells)
    // 桥墩：从上往下，碰到实心的停
    const stopped = new Set<string>()
    const top = Array.from({ length: r.legs.length / 4 }, (_, i) => i * 4).sort((a, b) => r.legs[b + 1] - r.legs[a + 1])
    for (const i of top) {
      const k = `${r.legs[i]},${r.legs[i + 2]}`
      const old = this.getBlock(r.legs[i], r.legs[i + 1], r.legs[i + 2])
      if (stopped.has(k)) continue
      if (old !== null && isSolid(old)) stopped.add(k)
      else put(i, r.legs)
    }
    for (const [bx, by, bz, be] of r.blocks) {
      const s = this.getBlock(bx, by, bz)
      if (s !== null && createBlockEntity(NAME_BY_STATE[s])?.kind === be.kind) this.blockEntities.put(bx, by, bz, be)
    }
    this.flushRemesh()
    return { placed, skipped, mobs: r.mobs.filter((m) => this.getChunk(Math.floor(m.x), Math.floor(m.z))) }
  }

  /** 离 (x, z) 最近的结构（v29，/locate）：起点那个区块的角 */
  locate(x: number, z: number, id?: string): Promise<{ id: string; x: number; z: number } | null> {
    return this.pool.call('locate', { x: Math.floor(x), z: Math.floor(z), id })
  }

  /** 一个游戏 tick（由 Realm.tick 调用，一秒 20 次）：推进流体、红石、熔炉、漏斗 */
  tick(): void {
    this.gameTick++
    this.weather.tick()
    this.fluids.tick()
    this.redstone.tick()
    this.growth.tick()
    this.fire.tick()
    this.falling.tick()
    this.tickBlockEntities()
    if (this.daylightCycle) this.dayTime++
  }

  /**
   * 熔炉每 tick 烧一点（v10.3，原版 AbstractFurnaceBlockEntity.serverTick）。只算加载了的区块（原版也只 tick 加载的区块）；
   * 点着 / 灭了时改方块状态 lit（发光、贴图跟着变）。v26：酿造台也在这里
   */
  private tickBlockEntities(): void {
    this.movings.length = 0
    this.cages.length = 0
    this.beacons.length = 0
    for (const [x, y, z, be, key] of this.blockEntities.entries()) {
      if (be.kind === 'chest' || be.kind === 'comparator') continue
      const s = this.getBlock(x, y, z)
      if (s === null) continue
      if (be.kind === 'piston') {
        if (isMovingState(s)) this.redstone.tickMoving(x, y, z, be)
        else this.blockEntities.remove(x, y, z)
        if (this.movingAt(x, y, z) === be) this.movings.push({ x, y, z, m: be })
        continue
      }
      if (be.kind === 'spawner') {
        if (BLOCK_OF[s] !== SPAWNER) {
          this.blockEntities.remove(x, y, z)
          continue
        }
        this.cages.push({ x, y, z, be })
        this.hooks.cage?.(x, y, z, be)
        continue
      }
      if (be.kind === 'beacon') {
        if (BLOCK_OF[s] !== BEACON) {
          this.blockEntities.remove(x, y, z)
          heard.event('beaconOff', x, y, z)
          continue
        }
        this.beacons.push({ x, y, z, be })
        this.hooks.beacon?.(x, y, z, be)
        continue
      }
      if (be.kind === 'hopper') {
        hopperTick(this.hopperWorld, x, y, z, s, be)
        continue
      }
      if (be.kind === 'brewing') {
        const r = brewTick(be)
        const show = Object.fromEntries(r.bottles.map((b, i) => [`has_bottle_${i}`, String(b)]))
        if (Object.entries(show).some(([k, v]) => propOf(s, k) !== v)) this.setBlock(x, y, z, withState(s, show))
        if (r.done) heard.event('brew', x, y, z)
        if (r.done) this.hooks.brewed?.(x, y, z, r.left)
        if (r.changed) this.blockEntityChanged(x, y, z)
        continue
      }
      const r = furnaceTick(be)
      if (r.litChanged) this.setBlock(x, y, z, withState(s, { lit: be.litTimeRemaining > 0 }))
      if (r.changed) {
        this.world?.dirty.add(key)
        this.redstone.analogChanged(x, y, z)
      }
    }
    this.movingCount = this.movings.length
  }

  /** v22：漏斗、投掷器看到的世界 */
  readonly hopperWorld: HopperWorld = ((t: Terrain): HopperWorld => ({
    get: (x, y, z) => t.getBlock(x, y, z),
    entity: (x, y, z, name) => t.blockEntities.getOrCreate(x, y, z, name),
    items: (...box) => t.hooks.items?.(...box) ?? [],
    carts: (...box) => t.hooks.cartViews?.(...box) ?? [],
    fullBlock: (s) => COLLISION[s] === 1,
    changed: (x, y, z) => t.blockEntityChanged(x, y, z),
    get time() {
      return t.gameTick
    }
  }))(this)

  /** 方块实体被改了（界面里挪了东西）：下次自动保存时存这个区块 */
  blockEntityChanged(x: number, y: number, z: number): void {
    this.redstone.analogChanged(x, y, z) // v23：旁边的比较器
    this.world?.dirty.add(`${Math.floor(x / 16)},${Math.floor(z / 16)}`)
  }

  /** 画面用的时间：固定时间的维度用固定值，否则在两个 tick 之间插值 */
  renderTime(partialTick: number): number {
    return this.fixedTime ?? this.dayTime + (this.daylightCycle ? partialTick : 0)
  }

  /**
   * 原版存档（v8）：区域文件里有、并且生成完了的区块从存档读；否则按种子自己生成（和原版的结果一样，接得上）
   */
  private async loadVanilla(cx: number, cz: number, priority: number): Promise<ChunkData> {
    const region = await this.world!.region(cx, cz)
    const raw = region && regionChunk(region, cx, cz)
    if (raw) {
      const r = await this.pool.call('vanillaChunk', { cx, cz, compression: raw.compression, data: raw.data }, regionAffinity(cx, cz))
      for (const [book, add] of [
        [this.vanillaStats.substituted, r.substituted],
        [this.vanillaStats.unknown, r.unknown]
      ] as const)
        for (const [k, n] of Object.entries(add)) book.set(k, (book.get(k) ?? 0) + n)
      if (r.chunk) {
        this.vanillaStats.chunks++
        return r.chunk
      }
    }
    return this.gen.chunk(cx, cz, priority)
  }

  private load(cx: number, cz: number, priority: number): void {
    const key = `${cx},${cz}`
    const generation = this.generation
    this.loading.add(key)
    ;(this.world?.meta.source === 'vanilla' ? this.loadVanilla(cx, cz, priority) : this.gen.chunk(cx, cz, priority))
      .then((data) => {
        if (generation !== this.generation) return // 期间换了种子，结果作废
        this.loading.delete(key)
        this.onChunk(data)
      })
      .catch((e) => {
        if (generation !== this.generation) return // 换了种子：排着的任务作废，不是错误
        this.loading.delete(key)
        console.error(`区块 ${key} 生成失败`, e)
      })
  }

  private onChunk(data: ChunkData): void {
    const info = this.info!
    const sections = data.sections.map((d) => Section.fromData(d))
    const chunk = new Chunk(data.cx, data.cz, info.minY, info.height, sections, data.blocks)
    const key = `${data.cx},${data.cz}`
    this.chunks.set(key, chunk)
    this.lastChunkMs = data.ms
    chunk.made = data.mobs ?? null
    this.materials.writeTints(data.cx, data.cz, data.tints)
    // v10.3：原版存档的方块实体（这个区块以前没改过时才读；改过的以存档里我们自己存的为准）
    if (data.blockEntities) this.blockEntities.importVanilla(data.cx, data.cz, data.blockEntities)
    // v29：地牢、要塞的刷怪笼和箱子：以前没记过、也没被玩家动过的才放
    for (const [x, y, z, be] of data.made ?? []) {
      const i = Chunk.index(x - data.cx * 16, y, z - data.cz * 16, info.minY)
      if (!this.blockEntities.has(x, y, z) && !this.edits.get(key)?.has(i)) this.blockEntities.put(x, y, z, be)
    }

    // 玩家改过的方块写回去（网格、光照在点亮时一起算，这里不用管）
    const edits = this.edits.get(key)
    if (edits)
      for (const [i, type] of edits) {
        const lx = i & 15
        const lz = (i >> 4) & 15
        const y = (i >> 8) + chunk.minY
        chunk.set(lx, y, lz, type)
        this.fire.changed(data.cx * 16 + lx, y, data.cz * 16 + lz, type) // v20：存档里还在烧的火接着烧
        if (WAKES[type]) this.redstone.wake(data.cx * 16 + lx, y, data.cz * 16 + lz, type) // v23：计划刻不存档，重新约
        if (isMovingState(type) && !this.blockEntities.get(data.cx * 16 + lx, y, data.cz * 16 + lz)) chunk.set(lx, y, lz, BlockType.air) // v24：推到一半，却没有记着推的是什么：清掉
        if (isHopper(type)) this.blockEntities.getOrCreate(data.cx * 16 + lx, y, data.cz * 16 + lz, 'minecraft:hopper') // v22：以前放的漏斗没有记录
      }

    this.poi.scan(chunk) // v40：玩家改过的也写回去了才看
    // v41：结构里摆的、以前放的信标都没有记录
    chunk.sections.forEach((s, sy) => {
      const b = s.blocks
      if (b.palette.length && !b.palette.some((v) => BLOCK_OF[v] === BEACON)) return
      for (let i = 0; i < 4096; i++) if (BLOCK_OF[b.get(i)] === BEACON) this.blockEntities.getOrCreate(data.cx * 16 + (i & 15), chunk.minY + sy * 16 + (i >> 8), data.cz * 16 + ((i >> 4) & 15), 'minecraft:beacon')
    })

    // 含水层边上的水 / 岩浆：加载后马上更新一次，让它们流进旁边的洞里（原版的区块后处理）
    for (const i of data.fluidUpdates) {
      const x = data.cx * 16 + (i & 15)
      const z = data.cz * 16 + ((i >> 4) & 15)
      const y = (i >> 8) + chunk.minY
      const b = chunk.get(i & 15, y, (i >> 4) & 15)
      const kind = FLUID_KIND[b]
      if (kind !== FluidKind.none) this.fluids.schedule(x, y, z, kind as FluidKind.water | FluidKind.lava, 1)
    }
  }

  // ---------------------------------------------------------------- 方块读写

  getChunk(x: number, z: number): Chunk | undefined {
    return this.chunks.get(`${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`)
  }

  /** 世界坐标取方块；区块没加载时返回 null */
  getBlock(x: number, y: number, z: number): BlockType | null {
    const c = this.getChunk(x, z)
    if (!c) return null
    return c.get(x - c.cx * CHUNK_SIZE, y, z - c.cz * CHUNK_SIZE)
  }

  /** 只改数据，不重建网格、不通知邻居（v20：火变老，看不出来） */
  private setQuiet(x: number, y: number, z: number, s: number): void {
    const c = this.getChunk(x, z)
    if (!c) return
    const lx = x - c.cx * CHUNK_SIZE
    const lz = z - c.cz * CHUNK_SIZE
    c.set(lx, y, lz, s)
    this.edits.get(`${c.cx},${c.cz}`)?.set(Chunk.index(lx, y, lz, c.minY), s)
  }

  // ---------------------------------------------------------------- 天气要的（v20）

  /** 这一列雨落到哪一格（原版 Heightmap MOTION_BLOCKING）；没加载是 null */
  rainTop(x: number, z: number): number | null {
    const c = this.getChunk(x, z)
    return c ? c.top(x - c.cx * CHUNK_SIZE, z - c.cz * CHUNK_SIZE, MOTION_BLOCKING) : null
  }

  /** 这一列地面的群系气候：区块点亮以后第一次问时交给 Worker 算，算好之前是 null */
  climateAt(x: number, z: number): Climate | null {
    const c = this.getChunk(x, z)
    if (!c || !c.light) return null
    if (!c.climate) {
      c.climate = 'loading'
      const heights = new Int16Array(256)
      for (let i = 0; i < 256; i++) heights[i] = c.top(i & 15, i >> 4, MOTION_BLOCKING)
      this.pool.call('climate', { cx: c.cx, cz: c.cz, heights }).then(
        (r) => void (c.climate = r),
        () => void (c.climate = null)
      )
      return null
    }
    if (c.climate === 'loading') return null
    return c.climate.list[c.climate.cells[(z - c.cz * CHUNK_SIZE) * 16 + x - c.cx * CHUNK_SIZE]]
  }

  /** 会随机刻的区块（离玩家 128 格以内、点亮了） */
  private *tickingChunks(): Iterable<Chunk> {
    const p = this.camera.position
    for (const c of this.chunks.values()) if (c.light && (c.cx * 16 + 8 - p.x) ** 2 + (c.cz * 16 + 8 - p.z) ** 2 < 16384) yield c
  }

  /** 附近的避雷针：只在要落雷时找一次，看调色板就能跳过绝大多数 section */
  private *rods(x: number, z: number, radius: number): Iterable<[number, number, number]> {
    for (const c of this.chunks.values()) {
      if (Math.abs(c.cx * 16 + 8 - x) > radius + 8 || Math.abs(c.cz * 16 + 8 - z) > radius + 8) continue
      for (let sy = 0; sy < c.sections.length; sy++) {
        const palette = c.sections[sy].blocks.palette
        if (palette.length && !palette.some(isRod)) continue
        for (let i = 0; i < 4096; i++) if (isRod(c.flat[sy * 4096 + i])) yield [c.cx * 16 + (i & 15), c.minY + sy * 16 + (i >> 8), c.cz * 16 + ((i >> 4) & 15)]
      }
    }
  }

  /** 给碰撞用：没加载的区块当作实心，防止玩家掉进还没生成的地方 */
  isSolidAt(x: number, y: number, z: number): boolean {
    const b = this.getBlock(x, y, z)
    return b === null ? true : isSolid(b)
  }

  /** 玩家挖 / 放方块：改方块，通知周围的流体，马上重建网格 */
  setBlock(x: number, y: number, z: number, type: BlockType): void {
    if (!this.writeBlock(x, y, z, type)) return
    this.fluids.blockChanged(x, y, z)
    this.flushRemesh()
  }

  /**
   * 改一个方块：写进 section、记进 edits、把受影响的 section 标记为待重建。
   * 受影响的是方块本身所在的 section，加上它周围 3×3×3 范围碰到的
   * （邻居的面要不要画、角上的 AO、流体表面的高度都可能因为这个方块改变，可能跨到相邻 section / 区块）
   */
  writeBlock(x: number, y: number, z: number, type: BlockType): boolean {
    const c = this.getChunk(x, z)
    if (!c || !this.info) return false
    const lx = x - c.cx * CHUNK_SIZE
    const lz = z - c.cz * CHUNK_SIZE
    if (y < this.info.minY || y >= this.info.minY + this.info.height) return false
    const old = c.get(lx, y, lz)
    c.set(lx, y, lz, type)
    // v10.3：方块换成了别的方块，方块实体跟着没了（同一种方块只是状态变了，比如熔炉点着、箱子拼起来，保留）
    if (BLOCK_OF[old] !== BLOCK_OF[type]) {
      this.blockEntities.remove(x, y, z)
      // v22：漏斗没人打开过也要干活
      if (isHopper(type)) this.blockEntities.getOrCreate(x, y, z, 'minecraft:hopper')
      if (BLOCK_OF[type] === BEACON) this.blockEntities.getOrCreate(x, y, z, 'minecraft:beacon') // v41
      if (BLOCK_OF[type] === SPAWNER) this.blockEntities.getOrCreate(x, y, z, 'minecraft:spawner') // v29：空的笼子，用刷怪蛋点一下才知道刷什么
    }
    // 光照（v6）：区块已经点亮了才增量更新；没点亮的，点亮时会用新的方块算
    if (c.light && old !== type) updateLight(this.lightWorld, x, y, z, old, type)

    const key = `${c.cx},${c.cz}`
    this.world?.dirty.add(key) // v8：下次自动保存时存这个区块
    if (!this.edits.has(key)) this.edits.set(key, new Map())
    this.edits.get(key)!.set(Chunk.index(lx, y, lz, c.minY), type)

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const ny = y + dy
          if (ny < this.info.minY || ny >= this.info.minY + this.info.height) continue
          const nc = this.getChunk(x + dx, z + dz)
          if (nc) this.dirty.add(`${nc.cx},${nc.cz},${nc.sectionIndex(ny)}`)
        }
      }
    }
    // v22：不管是谁改的（玩家、活塞、流体、爆炸），旁边的沙子都要看一眼脚下
    if (old !== type) {
      this.falling.changed(x, y, z)
      this.redstone.observed(x, y, z, old) // v23：侦测器
      this.poi.changed(x, y, z, old, type) // v40
    }
    return true
  }

  /** 重建所有待重建的 section */
  flushRemesh(): void {
    if (this.dirty.size === 0) return
    const t0 = performance.now()
    for (const k of this.dirty) {
      const [cx, cz, sy] = k.split(',').map(Number)
      const c = this.chunks.get(`${cx},${cz}`)
      if (c) this.remeshSection(c, sy)
    }
    this.dirty.clear()
    this.lastRemeshMs = performance.now() - t0
  }

  /**
   * 给光照增量更新用的世界接口（v6）。改一格亮度时，除了自己的区块，旁边已点亮的区块存的那一圈副本也要改，
   * 并且所有“邻域里包含这一格”的 section 都要重建网格（平滑光照要看邻居的亮度）
   */
  private lightWorld: LightWorld = (() => {
    let last: Chunk | undefined
    const chunkAt = (x: number, z: number) => {
      const cx = Math.floor(x / 16)
      const cz = Math.floor(z / 16)
      if (last && last.cx === cx && last.cz === cz && this.chunks.get(`${cx},${cz}`) === last) return last
      return (last = this.chunks.get(`${cx},${cz}`))
    }
    const self = this
    return {
      get minY() {
        return self.info!.minY
      },
      get maxY() {
        return self.info!.minY + self.info!.height
      },
      get hasSky() {
        return self.info!.hasSkyLight
      },
      block: (x, y, z) => chunkAt(x, z)?.get(x & 15, y, z & 15) ?? BlockType.air,
      get: (x, y, z) => {
        const c = chunkAt(x, z)
        if (!c?.light || y < c.minY || y >= c.minY + c.height) return -1
        return c.light[c.lightIndex(x & 15, y, z & 15)]
      },
      set: (x, y, z, v) => {
        const c = chunkAt(x, z)
        if (!c?.light) return
        const lx = x & 15
        const lz = z & 15
        c.light[c.lightIndex(lx, y, lz)] = v
        for (let dz = -1; dz <= 1; dz++)
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dz === 0) continue
            const px = lx - dx * 16
            const pz = lz - dz * 16
            if (px < -1 || px > 16 || pz < -1 || pz > 16) continue
            const n = this.chunks.get(`${c.cx + dx},${c.cz + dz}`)
            if (n?.light) n.light[n.lightIndex(px, y, pz)] = v
          }
        for (let oz = -1; oz <= 1; oz++)
          for (let ox = -1; ox <= 1; ox++)
            for (let oy = -1; oy <= 1; oy++) {
              const yy = y + oy
              if (yy < c.minY || yy >= c.minY + c.height) continue
              const n = chunkAt(x + ox, z + oz)
              if (n?.light) this.dirty.add(`${n.cx},${n.cz},${n.sectionIndex(yy)}`)
            }
      }
    }
  })()

  /** 一格的天空光、方块光（F3 用）；区块没点亮时返回 null */
  lightAt(x: number, y: number, z: number): { sky: number; block: number } | null {
    const v = this.lightWorld.get(x, y, z)
    if (v < 0) return y >= (this.info?.minY ?? 0) + (this.info?.height ?? 0) && this.getChunk(x, z)?.light ? { sky: this.info!.hasSkyLight ? 15 : 0, block: 0 } : null
    return { sky: v & 15, block: v >> 4 }
  }

  /** 某一列最高的实心方块的 y；没加载时返回 null */
  topSolidY(x: number, z: number): number | null {
    const c = this.getChunk(x, z)
    if (!c) return null
    const lx = x - c.cx * CHUNK_SIZE
    const lz = z - c.cz * CHUNK_SIZE
    for (let sy = c.sections.length - 1; sy >= 0; sy--) {
      if (c.sections[sy].isEmpty) continue // 整段空气，直接跳过 16 格
      for (let ly = 15; ly >= 0; ly--) if (isSolid(c.sections[sy].get(lx, ly, lz))) return c.minY + sy * 16 + ly
    }
    return c.minY
  }

  /** 某一列最高的非空气方块的 y（v11.1 刷怪用，原版 Heightmap.Types.WORLD_SURFACE - 1）；没加载返回 null */
  topNonAirY(x: number, z: number): number | null {
    const c = this.getChunk(x, z)
    if (!c) return null
    const lx = x - c.cx * CHUNK_SIZE
    const lz = z - c.cz * CHUNK_SIZE
    for (let sy = c.sections.length - 1; sy >= 0; sy--) {
      if (c.sections[sy].isEmpty) continue
      for (let ly = 15; ly >= 0; ly--) if (c.sections[sy].get(lx, ly, lz) !== BlockType.air) return c.minY + sy * 16 + ly
    }
    return c.minY - 1
  }

  /** 从 fromY 往下找第一个“脚下实心、身体两格是空的”位置（v5.2：下界有天花板，不能站到顶上去） */
  floorBelow(x: number, z: number, fromY: number): number | null {
    const c = this.getChunk(x, z)
    if (!c) return null
    for (let y = fromY; y > c.minY + 1; y--) {
      const at = (yy: number) => this.getBlock(x, yy, z) ?? 0
      if (isSolid(at(y - 1)) && !isSolid(at(y)) && !isSolid(at(y + 1)) && FLUID_KIND[at(y)] === FluidKind.none) return y - 1
    }
    return null
  }

  // ---------------------------------------------------------------- 网格

  /** 在主线程重建一个 section 的网格 */
  remeshSection(c: Chunk, sy: number): void {
    if (!c.light) return // 还没点亮的区块没有网格，点亮时一起生成
    const hood = new Uint16Array(N * N * N)
    if (this.fillNeighborhood(c, sy, hood)) c.staleSections.delete(sy)
    else c.staleSections.add(sy)
    const light = new Uint8Array(N * N * N)
    fillLightHood(c.light, c.height, sy, this.info!.hasSkyLight, light)
    const m = meshSection(hood, { greedy: this.greedy, light, origin: [c.cx * CHUNK_SIZE, c.minY + sy * 16, c.cz * CHUNK_SIZE] })
    this.setSectionMesh(c, sy, m.opaque.indices.length + m.water.indices.length > 0 ? m : null)
  }

  /**
   * 填 18³ 的邻域：section 本身 + 四周一圈（可能在相邻的 section 或相邻的区块里）。
   * 先把周围 3×3 个区块取出来，避免每个方块都去 Map 里查一次。没加载的邻居当作空气。
   * 返回 false 表示有邻居区块没加载。
   */
  private fillNeighborhood(c: Chunk, sy: number, out: Uint16Array): boolean {
    const around: (Chunk | undefined)[] = []
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) around.push(this.chunks.get(`${c.cx + dx},${c.cz + dz}`))
    const y0 = c.minY + sy * 16
    for (let ly = -1; ly <= 16; ly++) {
      for (let lz = -1; lz <= 16; lz++) {
        const dz = lz < 0 ? -1 : lz > 15 ? 1 : 0
        for (let lx = -1; lx <= 16; lx++) {
          const dx = lx < 0 ? -1 : lx > 15 ? 1 : 0
          const n = around[(dz + 1) * 3 + (dx + 1)]
          out[nIndex(lx, ly, lz)] = n ? n.get(lx - dx * 16, y0 + ly, lz - dz * 16) : BlockType.air
        }
      }
    }
    return !around.includes(undefined)
  }

  private setSectionMesh(c: Chunk, sy: number, m: { opaque: SectionMesh; water: SectionMesh } | null): void {
    c.disposeSection(this.scene, sy)
    if (!m) return
    c.meshes[sy] = this.toMesh(m.opaque, this.materials.opaque, c, sy)
    c.waterMeshes[sy] = this.toMesh(m.water, this.materials.water, c, sy)
    if (c.waterMeshes[sy]) c.waterMeshes[sy]!.renderOrder = 1 // 水最后画
  }

  private geometry(a: SectionMesh): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(a.positions, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(a.uv, 2))
    g.setAttribute('info', new THREE.BufferAttribute(a.info, 4))
    g.setAttribute('light', new THREE.BufferAttribute(a.light, 2))
    g.setIndex(new THREE.BufferAttribute(a.indices, 1))
    return g
  }

  /**
   * 只画一个方块的网格（v22，掉下来的沙子）：放在一个空的 section 里照常生成，所以有没有资源包、什么形状，都和放着的时候一模一样。
   * 整个方块一个亮度。方块在 (at, at, at) 那一格，网格放在哪由调用的人定（v24：活塞头的杆会伸到旁边一格，坐标又不能是负的，所以要挪开）
   */
  blockMesh(s: number, sky: number, block: number, at = 0): THREE.Mesh {
    const hood = new Uint16Array(N * N * N)
    hood[nIndex(at, at, at)] = s
    const m = meshSection(hood, { light: new Uint8Array(N * N * N).fill(sky | (block << 4)) })
    const a = m.opaque.indices.length ? m.opaque : m.water
    const mesh = new THREE.Mesh(this.geometry(a), a === m.opaque ? this.materials.opaque : this.materials.water)
    mesh.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(at + 0.5, at + 0.5, at + 0.5), 1 + at)
    return mesh
  }

  private toMesh(a: SectionMesh, material: THREE.Material, c: Chunk, sy: number): THREE.Mesh | null {
    if (a.indices.length === 0) return null
    const g = this.geometry(a)
    // 位置是放大 16 倍存的，three 自己算出来的包围球会大 16 倍。
    // 一个 section 就是 16³ 的立方体，包围球直接写死（视锥剔除用它判断这个 section 在不在屏幕里）
    const S = 16 * POSITION_SCALE
    g.boundingBox = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(S, S, S))
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(8, 8, 8), 8 * Math.sqrt(3))
    const mesh = new THREE.Mesh(g, material)
    mesh.position.set(c.cx * CHUNK_SIZE, c.minY + sy * 16, c.cz * CHUNK_SIZE)
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()
    this.applyWire(mesh)
    this.scene.add(mesh)
    return mesh
  }

  /** F3 用的统计 */
  get stats() {
    let bytes = 0
    let meshBytes = 0
    let sectionMeshes = 0
    let vertices = 0
    let quads = 0
    for (const c of this.chunks.values()) {
      bytes += c.byteSize
      for (const m of [...c.meshes, ...c.waterMeshes]) {
        if (!m) continue
        sectionMeshes++
        const g = m.geometry
        for (const a of [g.attributes.position, g.attributes.uv, g.attributes.info, g.attributes.light, g.index!]) meshBytes += (a.array as Uint8Array).byteLength
        vertices += g.attributes.position.count
        quads += g.index!.count / 6
      }
    }
    const height = this.info?.height ?? 0
    let lit = 0
    for (const c of this.chunks.values()) if (c.light) lit++
    return {
      loaded: this.chunks.size,
      lit,
      loading: this.loading.size,
      /** 方块数据（调色板压缩后） */
      bytes,
      /** 同样的区块用 v0 的方式（每格 1 字节）要多少 */
      v0Bytes: this.chunks.size * 16 * 16 * height,
      meshBytes,
      fluidQueue: this.fluids.queued,
      sectionMeshes,
      vertices,
      quads
    }
  }
}

/** 区块所在的装饰区域（见 worker/pipeline.ts 的 REGION）→ 一个整数，用来挑 Worker */
function regionAffinity(cx: number, cz: number): number {
  const rx = Math.floor(cx / 4)
  const rz = Math.floor(cz / 4)
  return (Math.imul(rx, 73856093) ^ Math.imul(rz, 19349663)) >>> 0
}
