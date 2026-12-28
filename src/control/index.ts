import * as THREE from 'three'
import type { PlayerSave, RespawnPoint } from '../save/store'
import { END_PORTAL, END_SPAWN, complete, emptyFrame, platform, withEye } from '../terrain/endPortal'
import { GATEWAY, type Cell } from '../terrain/gateway'
import { Dragons } from './dragons'
import { Flight, glides, ROCKET, type Flyer } from './flight'
import { Frames } from './frames'
import { Projectiles } from './projectiles'
import { Crystal } from '../entity/dragon/crystal'
import type { Dragon, DragonPart } from '../entity/dragon/dragon'
import { EnderEye } from '../entity/enderEye'
import type { ItemFrame } from '../entity/itemFrame'
import { shellBox, Shulker } from '../entity/shulker'
import { infested } from '../entity/silverfish'
import { createMob } from '../entity/bestiary'
import { Figure } from '../player/figure'
import { clipBlocks } from '../entity/clip'
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js'
import Player, { PHYSICS, POSES } from '../player'
import type Terrain from '../terrain'
import { BLOCK_OF, BLOCKS, BlockType, FLUIDS, FluidKind, HARDNESS, HOTBAR, NAME_BY_BLOCK, NAME_BY_STATE, NEEDS_TOOL, parseState, propOf, SOLID, withState } from '../terrain/blocks'
import { dropContents, ItemEntity, popResource, scatterItem, throwItem } from '../items/entities'
import { Inventory, sameItem, withCount } from '../items/inventory'
import { destroyProgress } from '../items/mining'
import { canBreakInCreative, damageOnAttack, damageTool, isCorrectTool, miningSpeed, wear } from '../items/tools'
import { blockOfItem, isItem, itemOfBlock, maxStack, type ItemStack } from '../items/items'
import { builtinLoot } from '../items/builtinLoot'
import { BARTER, hasLootTables, loadLootTable, lootTables } from '../items/lootLoader'
import { facingOf, fitsHead, isMovingState, movingShape, PISTON_HEAD, type PushBody } from '../terrain/piston'
import { chestPartnerDir, DIR_NAMES, DIR_VEC, type Dir, dirOf, inTag, opposite, placement, useBlock, vanillaYaw, type PlaceWorld } from '../terrain/placement'
import { bestNeighborSignal, isConductor, targetPower, toggleWire, TOUCHABLE, useRedstone } from '../terrain/redstone'
import { isContainer, takeFurnaceXp, type ChestEntity, type FurnaceEntity, type SpawnerEntity } from '../items/containers'
import { isBox, packBox, unpackBox } from '../items/shulkerBox'
import { fluidAt, type MoveInput } from './movement'
import { livingTick, type LivingWorld } from '../player/living'
import { DAMAGE, damageHas, EXHAUSTION, FOODS, Vitals, type Difficulty, type FoodInfo } from '../player/vitals'
import { EntityManager } from '../entity'
import type { Mob, MobWorld } from '../entity/mob'
import { mobTarget, Monster, withinCall, type HostileWorld } from '../entity/monster'
import { Enderman } from '../entity/enderman'
import { ZombifiedPiglin } from '../entity/piglin'
import { BrainMob } from '../entity/brainMob'
import { makeSlime, naturalSize, oozeCount, Slime } from '../entity/slime'
import { spawnerActive, spawnerTick } from '../entity/spawner'
import { FastLegacyRandom } from '../terrain/worldgen/random/FastLegacyRandom'
import { inFortress } from '../terrain/worldgen/structure/structures'
import type { Result } from '../terrain/worker/protocol'
import { landing } from '../entity/teleport'
import { Arrow, type ArrowTarget, type ArrowWorld } from '../entity/arrow'
import { armorSlotOf, armorStats, hurtArmor } from '../items/armor'
import { bowFov, bowPower } from '../items/bow'
import { chargeTicks, CROSSBOW, CROSSBOW_SPEED, pierceLevel, shotAngles } from '../items/crossbow'
import { angerNearby, guarded, Piglin, SAFE_ARMOR } from '../entity/piglins'
import { Experience } from '../player/xp'
import { blockXp, ExperienceOrb } from '../entity/orb'
import { ignitable, isFire } from '../terrain/fire'
import { survives } from '../terrain/plants'
import type { WeatherKind } from '../weather/cycle'
import type { LightningBolt } from '../weather/lightning'
import { isAnimalKind, isMobKind, isMonsterKind } from '../entity/types'
import { castHook, FishingHook, mathRandom, pullHooked, reelVelocity, type HookFx, type HookTarget, type HookWorld } from '../entity/fishing'
import { cartOnRail, CART_SIZE, dismountSpot, isCartKind, Minecart, type CartBody, type CartKind, type CartWorld } from '../entity/cart'
import { isRail, isSlope, shapeOf } from '../terrain/rails'
import { FALLING_SIZE, FallingBlock, type FallingBlockWorld } from '../entity/fallingBlock'
import { dispense, facingDir, toMud, type DispenseWorld } from '../items/dispenser'
import { containerAt, addItem } from '../items/hopper'
import { chainFuse, TNT_POWER, TNT_SIZE, type PrimedTnt } from '../entity/tnt'
import { bucketLiquid, holdsWater, isSource, pour, scoop, useCauldron } from '../items/bucket'
import { hitFace, THROWN, ThrownItem, thrownKind } from '../entity/thrown'
import type { Drenched } from '../entity/splash'
import { digFactor, isInstant, mixColor } from '../player/effects'
import { GLASS_BOTTLE, isPotionItem, potionColor, potionEffects, potionOf, potionStack, TIPPED_ARROW, WATER } from '../items/potions'
import { ammoUse, attributeValue, enchantAttributes, enchantBlockXp, enchantDamage, enchantLevel, enchantKnockback, fishingLuck, fishingSpeed, hasEnchantEffect, postAttack, projectileFire, xpRepair, type EnchantContext, type Equipment, type PostAttack, type Slot } from '../items/enchant'
import type { NaturalWorld, SpawnCost } from '../entity/natural'
import { type CreatureSpawner, validSpawnOn } from '../entity/spawn'
import { explodedBlocks, explosionHit } from '../entity/explosion'
import { lineOfSight } from '../entity/clip'
import { type Dimension, fixedTime, moonPhase, serverSkyDarken } from '../sky/formulas'
import { type Axis, type Box, isPortal, nearest, PORTAL_COOLDOWN, PORTAL_DELAY, portalSpawn, PortalTimer, type PortalFrame, type Pos, rectangleAt, scaled, searchRadius } from '../terrain/portal'
import { type Arrival, type ArrivalWorld, comeOut, type Entry, entryOf, otherSide, PortalArrival, type Traveler } from './travel'
import { loadMob } from '../entity/bestiary'
import type { Sight } from '../sky'
import { cos as mthCos } from '../terrain/worldgen/math/Mth'
import { blockLootTable } from '../mod/content'
import { RANDOM_TICKING } from '../terrain/growth'
import { blockInfo, itemInfo, type ItemInfo, type CartHandle, type MobHandle, type Face, type GameBridge, type ScriptHost } from '../mod/script'
import {
  bedAt,
  bedWorks,
  checkSleep,
  fallbackStandUp,
  findStandUpPosition,
  footOf,
  isBed,
  lookAtYaw,
  nextMorning,
  PLAYER_BODY,
  SET_SPAWN_MESSAGE,
  SLEEP_MESSAGES,
  sleepPos,
  SPAWN_NOT_VALID_MESSAGE,
  tickSleepCounter,
  DEEP_SLEEP,
  type BedState,
  type Facing
} from '../player/bed'
import { attackDamage, attackStrength, weaponStats } from '../entity/combat'
import { pushBody, type Mover, type MoverSize } from '../entity/move'
import { AABB, collides, noCollision, EMPTY, FULL_CUBE, type Vec3 } from './physics'
import { raycast, type RayHit } from './raycast'
import { collisionBoxes } from './shapes'

/** 原版默认视野 70°（竖直方向） */
const BASE_FOV = 70

/**
 * Control：键盘鼠标输入 → 玩家移动、挖方块、放方块（对应原项目的 Control 类）。
 *
 * 按键：
 *   WASD 移动 · 空格 跳 / 游泳上浮 / 飞行上升 · Shift 潜行 / 飞行下降
 *   双击 W 或按住 R 疾跑 · 双击空格或按 F 切换飞行
 *   左键 挖 · 右键 放 · 数字键 / 滚轮 选方块
 *
 * v2：物理改成和原版一样的固定步长——每秒 20 个 tick，每个 tick 跑一遍 movement.ts。
 * 屏幕每秒刷新 60 次甚至更多，两个 tick 之间的画面用插值补出来：
 *
 *   帧时间累加到 acc 里，满 0.05 秒就跑一个 tick
 *   画面位置 = lerp(上一个 tick 的位置, 这个 tick 的位置, acc / 0.05)
 *
 * 这样物理结果和帧率无关（30 帧和 144 帧跳得一样高），画面也不会一顿一顿的。
 *
 * 位置约定：player.pos 是脚底中心，相机在脚底 + 眼高。
 */
/** 脚本改过 items 就按改过的；没动过的保留磨损、附魔（v21 钓鱼，v31 和猪灵换东西） */
function fromScript(items: ItemInfo[], was: ItemStack[]): ItemStack[] {
  return items
    .filter((i) => isItem(i.id))
    .map((i) => was.find((st) => st.item === i.id && st.count === i.count) ?? { item: i.id, count: Math.max(1, Math.min(Math.floor(i.count), maxStack(i.id))), ...(i.potion && { potion: i.potion }) })
}

const ENDER_EYE = 'minecraft:ender_eye'
/** 末影之眼找哪些结构（worldgen/structure/structures.ts 的 EYE_TARGETS；那边是 Worker 里的代码，主线程不引进来） */
const EYE_TARGETS = '#minecraft:eye_of_ender_located'
/** 走进末地传送门：到了末地站在哪 */
const END_ARRIVAL: Arrival = { kind: 'at', x: END_SPAWN.x, y: END_SPAWN.y, z: END_SPAWN.z, yaw: END_SPAWN.yaw, platform: true }

export default class Control {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  player: Player
  terrain: Terrain
  control: PointerLockControls
  /**
   * 鼠标转动的是这个“头”，不是相机本身。相机每帧从头复制朝向，再叠加视角摇晃。
   * 如果直接转相机，摇晃造成的倾斜会被鼠标控制器当成玩家自己转的，越积越歪。
   */
  head = new THREE.Object3D()

  /** 出生点找好之前不移动（区块还没加载完） */
  spawned = false
  /** 当前选中的物品栏格子 0..8 */
  slot = 0
  /** 准星打在方块面上的那一点（世界坐标，v9） */
  hit: [number, number, number] = [0, 0, 0]
  /**
   * 游戏模式（v10）：创造（瞬间挖掉、方块用不完、能飞、不掉东西）或生存（挖要时间、掉东西、放方块要用背包里的）
   */
  mode: 'creative' | 'survival' = 'creative'
  /** 背包（v10）：0..8 是物品栏 */
  inventory = new Inventory()
  /** 背包界面里“拿在鼠标上”的东西（v10） */
  cursor: ItemStack | null = null
  /** 地上的物品（v10） */
  drops: ItemEntity[] = []
  /** 正在挖的方块（v10，生存模式）：位置、挖了多少（0..1） */
  mining: { x: number; y: number; z: number; state: number; progress: number } | null = null
  /**
   * 打开界面（v10.1）：右键工作台时调用，UI 那边打开 3×3 的合成界面
   */
  /** 右键打开界面（v10.1 工作台；v10.3 箱子、木桶、熔炉：带方块的位置） */
  onOpenScreen: ((screen: { kind: 'crafting_table' } | { kind: 'container' | 'enchanting_table' | 'anvil' | 'grindstone' | 'smithing_table'; x: number; y: number; z: number }) => void) | null = null
  /** 生命值、饥饿、氧气、着火、药水效果（v10.4） */
  vitals = new Vitals()
  /** 经验（v18） */
  xp = new Experience()
  /** 附魔台的种子（v19，原版 enchantmentSeed）：没附魔之前三个选项一直不变 */
  enchantSeed = (Math.random() * 4294967296) | 0
  /** 动物冒小心心、绿星星（v18，game.ts 画） */
  onSparkle: ((x: number, y: number, z: number, kind: 'heart' | 'happy') => void) | null = null
  /** 动物（v11） */
  entities: EntityManager
  /** 准星对着的动物（v11）：比方块近时它优先，左键打它、右键剪毛 / 挤奶 */
  mobTarget: Mob | null = null
  /** 准星对着的矿车（v25） */
  cartTarget: Minecart | null = null
  /** v30：准星对着的大火球（恶魂吐的）：左键打回去 */
  ballTarget: ThrownItem | null = null
  /** v35：准星对着的末影龙的一块、末影水晶 */
  dragonTarget: DragonPart | Crystal | null = null
  /** v35：末影龙、末影水晶、折跃门（control/dragons.ts） */
  readonly dragons: Dragons
  /** v36：飞着的东西砸到了会怎样（control/projectiles.ts）；鞘翅和烟花（flight.ts）；展示框（frames.ts） */
  readonly projectiles: Projectiles
  readonly flight: Flight
  readonly frames: Frames
  /** v36：准星对着的展示框 */
  frameTarget: ItemFrame | null = null
  /** v36：末影箱里的东西：每个人一份，在哪个末影箱都一样 */
  enderChest: ChestEntity = { kind: 'chest', items: new Array(27).fill(null) }
  /** 坐着的矿车（v25） */
  riding: Minecart | null = null
  /** 右键箱子矿车、漏斗矿车（v25）：UI 打开它的界面 */
  onOpenCart: ((c: Minecart) => void) | null = null
  /** 攻击冷却（v11，原版 attackStrengthTicker）：上次攻击 / 换物品以后过了多少 tick */
  attackTicker = 0
  private lastHeld: string | undefined
  /** 正在吃 / 喝的东西（v10.4，原版 useItem）：哪一格、什么、还剩几 tick */
  /**
   * 正在用的东西（按住右键）：吃（v10.4）、拉弓（v12）。remaining / total 给 HUD 画进度；
   * 弓没有用完的时候，ticks 是拉了多少 tick（原版 getTicksUsingItem），total 是 20（拉满）
   */
  using: { slot: number; item: string; remaining: number; total: number; kind?: 'eat' | 'bow' | 'crossbow'; ticks?: number } | null = null
  /** 死了（v10.4）：UI 显示死亡界面 */
  onDeath: ((message: string) => void) | null = null
  private rightDown = false
  /** 吃完一个后要隔 4 tick 才能接着吃下一个（原版 rightClickDelay） */
  private useDelay = 0
  /** 挖掉一块后要等几个 tick 才能挖下一块（原版 destroyDelay = 5） */
  private destroyDelay = 0
  private leftDown = false

  /** 当前格子里的物品 */
  get held(): ItemStack | null {
    return this.inventory.slots[this.slot]
  }
  /** v33：自己的身子（第三人称、背包里的人像） */
  readonly figure = new Figure()
  /** v33：F5：0 第一人称，1 从背后看，2 从前面看 */
  perspective: 0 | 1 | 2 = 0
  /** 准星对准的方块 */
  target: RayHit | null = null
  /** 最远能够到 5 格（原版生存模式 4.5，这里放宽一点） */
  reach = 5
  /** 视角摇晃（原版“视角摇晃”选项，默认开） */
  bobbing = true

  /** 还没跑掉的时间（秒），满 1 tick 就跑一次 */
  private acc = 0
  /** 两个 tick 之间走到哪儿了（0..1），画面插值用（v6：时间也按它插值，太阳动得平滑） */
  get partialTick(): number {
    return this.acc / PHYSICS.TICK
  }
  /** 眼高：切换站 / 蹲时每 tick 走一半，看起来是平滑蹲下（原版 Camera.tick） */
  private eye = 1.62
  private prevEye = 1.62
  /** 视野倍数：疾跑 1.15、飞行 1.1，每 tick 走一半（原版 GameRenderer.tickFov） */
  private fovMod = 1
  private prevFovMod = 1

  private keys = new Set<string>()
  private lastTap: Record<string, number> = {}
  private sprintByDoubleTap = false
  private world: LivingWorld

  /** 眼睛在什么里面（UI 用来切换雾） */
  get medium(): 'air' | 'water' | 'lava' {
    return this.player.underLava ? 'lava' : this.player.underWater ? 'water' : 'air'
  }

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, player: Player, terrain: Terrain) {
    // v12：护甲管用的伤害 → 身上的盔甲掉耐久（下界合金不怕火）
    this.vitals.onArmorHurt = (type, amount) => {
      if (this.mode === 'survival') hurtArmor(this.inventory.armor, amount, damageHas(type, 'is_fire'))
    }
    // v19：附魔看身上穿的、手上拿的；绑定诅咒脱不下来（创造模式能脱）
    this.vitals.equipment = () => this.equipment
    this.inventory.stuckOn = (st) => this.mode === 'survival' && hasEnchantEffect(st, 'prevent_armor_change')
    // v13：受伤会把人弄醒（原版 hurtServer 一开头 stopSleeping，伤害被无敌时间挡掉也一样；sleepCounter 不动，接着淡出）
    this.vitals.beforeHurt = () => {
      if (this.sleeping) this.stopSleeping()
    }
    this.scene = scene
    this.camera = camera
    this.player = player
    this.terrain = terrain
    this.head.rotation.order = 'YXZ'
    this.control = new PointerLockControls(this.head as unknown as THREE.Camera, document.body)
    this.entities = new EntityManager({
      ready: (cx, cz) => !!terrain.chunks.get(`${cx},${cz}`)?.light,
      loaded: (cx, cz) => terrain.chunks.has(`${cx},${cz}`),
      world: () => this.mobWorld(),
      addDrop: (e) => this.drops.push(e),
      loot: { tables: lootTables, has: hasLootTables, load: loadLootTable },
      arrowWorld: () => this.arrowWorld(),
      orbWorld: () => ({
        shape: this.world.shape,
        block: this.world.block,
        fluidAt: (x, y, z) => fluidAt(this.world, x, y, z),
        player: this.vitals.dead ? null : { pos: this.player.pos, eyeHeight: this.player.body.eye },
        random: Math.random
      }),
      thrownWorld: () => this.projectiles.world(),
      frame: (m) => void this.frames.add(m.x, m.y, m.z, Math.max(0, DIR_NAMES.indexOf(m.nbt.facing as 'down')) as Dir, m.nbt.item ? { item: String(m.nbt.item), count: 1 } : null),
      eyeDone: (e) => this.eyeDone(e),
      living: () => this.drenched(null, true),
      gone: (m) => this.lastWord(m.vitals, m.pos, m.body.body.height, m),
      moverWorld: () => this.world,
      explodeTnt: (t) => this.explodeTnt(t),
      fallingWorld: () => this.fallingWorld(),
      natural: () => this.naturalWorld(),
      mayConvert: (m, to) => this.mayConvert(m, to),
      cartWorld: () => this.cartEnv()
    })
    this.world = {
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
    }
    this.dragons = new Dragons({
      terrain,
      entities: this.entities,
      shape: this.world.shape,
      scripts: () => this.scripts,
      player: () => (this.vitals.dead ? null : this.mobWorld().player),
      mortal: () => this.mode === 'survival' && !this.vitals.dead,
      body: () => ({ pos: this.player.pos, velocity: this.player.velocity, width: this.player.body.width, height: this.player.body.height }),
      hurtPlayer: (name, type, amount, from) => void this.hurtByMob({ name }, type, amount, from),
      griefing: () => this.mobGriefing,
      explode: (x, y, z, r, o) => this.explode(null, x, y, z, r, { keepBlocks: !o.blocks, damage: o.byPlayer ? 'player_explosion' : 'explosion', byPlayer: o.byPlayer, from: o.source }),
      boom: (x, y, z, r) => this.onExplode?.(x, y, z, r),
      occupied: (box) => {
        for (const b of this.bodies()) if (b.box.intersects(box)) return true
        return false
      }
    })
    this.frames = new Frames({ terrain, shape: this.world.shape, scripts: () => this.scripts, drop: (at, st) => void this.drops.push(new ItemEntity(st, at, { x: Math.random() * 0.2 - 0.1, y: 0.2, z: Math.random() * 0.2 - 0.1 }, 10)) })
    this.flight = new Flight({ shape: this.world.shape, loaded: (x, z) => !!terrain.getChunk(x, z), scripts: () => this.scripts, targets: () => [...(this.vitals.dead ? [] : [this.playerArrowTarget()]), ...this.entities.mobs.filter((m) => !m.dead).map(mobTarget)] })
    this.projectiles = new Projectiles({
      terrain,
      entities: this.entities,
      dragons: () => this.dragons,
      scripts: () => this.scripts,
      shape: this.world.shape,
      block: this.world.block,
      inWater: (x, y, z) => fluidAt(this.world, x, y, z) === 'water',
      player: this.playerArrowTarget(),
      playerBody: player,
      dead: () => this.vitals.dead,
      survival: () => this.mode === 'survival',
      vitals: this.vitals,
      griefing: () => this.mobGriefing,
      look: () => this.lookDirection,
      others: () => [...this.cartTargets(), ...this.frames.targets((o) => !!o && o === this.playerTargetCache)],
      drenched: (owner, cloud) => this.drenched(owner, cloud),
      hurtPlayer: (name, type, amount, from, by) => this.hurtByMob({ name }, type, amount, from, by),
      explode: (x, y, z, r, o) => this.explode(null, x, y, z, r, o),
      set: this.setAndUpdate,
      prime: (x, y, z) => this.primeAt(x, y, z),
      bullseye: (h, at, ticks) => this.hitTarget(h, at, ticks),
      pearl: (t) => this.pearlHit(t),
      swirl: (x, y, z, color, burst) => this.onSwirl?.(x, y, z, color, burst)
    })
    // v17：自己掉的方块（没了支撑的植物、腐烂的树叶）、耕地变泥土、天黑的程度
    terrain.onDrop = (x, y, z, s) => void this.dropLoot(x, y, z, s)
    terrain.onPushUp = (x, y, z) => this.pushUp(x, y, z)
    terrain.skyDarken = () => this.skyDarken
    // v20：天气
    Object.assign(terrain.hooks, {
      difficulty: () => ['peaceful', 'easy', 'normal', 'hard'].indexOf(this.difficulty),
      randomTickSpeed: () => this.scripts?.ticker.speed ?? 3,
      onBolt: (b: LightningBolt) => this.struck(b),
      prime: (x: number, y: number, z: number) => void this.entities.primeTnt(x, y, z),
      portalMob: (x: number, y: number, z: number, r: { nextInt(n: number): number }) => this.portalMob(x, y, z, r), // v30
      living: (x: number, y: number, z: number) => this.livingNear(x, y, z),
      // v22：沙子掉下来、发射器喷东西、漏斗吸地上的
      fall: (x: number, y: number, z: number, s: number) => void this.entities.falling.push(new FallingBlock(x, y, z, s)),
      dispense: (x: number, y: number, z: number, s: number) => this.dispense(x, y, z, s),
      items: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
        const box = new AABB(x0, y0, z0, x1, y1, z1)
        return this.drops.filter((d) => !d.removed && d.box.intersects(box))
      },
      // v23：压力板上有几个；mod 听信号
      pressing: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
        const box = new AABB(x0, y0, z0, x1, y1, z1)
        const n = { all: 0, living: 0, arrows: 0 }
        for (const b of this.bodies()) {
          if (!b.box.intersects(box)) continue
          n.all++
          if (b.kind === 'living') n.living++
          if (b.kind === 'arrow') n.arrows++
        }
        return n
      },
      signal: (x: number, y: number, z: number, s: number, power: number) => this.scripts?.signal(x, y, z, s, power),
      // v24：活塞推实体；mod 能拦下来
      near: (region: AABB) => this.pushables(region),
      // v25：探测铁轨看的是格子里缩 0.2 的那一块（原版 getSearchBB）
      carts: (x: number, y: number, z: number) => {
        const box = new AABB(x + 0.2, y, z + 0.2, x + 0.8, y + 0.8, z + 0.8)
        const on = this.entities.carts.filter((c) => !c.removed && c.box.intersects(box))
        return { count: on.length, fullness: on.find((c) => c.items.length)?.fullness ?? 0 }
      },
      cartViews: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
        const box = new AABB(x0, y0, z0, x1, y1, z1)
        return this.entities.carts.filter((c) => !c.removed && c.items.length && c.box.intersects(box)).map((c) => c.view(() => {}))
      },
      // v26：酿好了；龙息剩的空瓶掉出来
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
      cage: (x: number, y: number, z: number, be: SpawnerEntity) => this.cage(x, y, z, be),
      unpack: (be: ChestEntity) => this.unpackLoot(be),
      beforeStrike: (x: number, y: number, z: number) => !this.scripts?.listens('lightning') || !this.scripts.emit('lightning', { x, y, z }).cancelled
    })
    terrain.weather.onChange = (weather) => this.scripts?.listens('weather') && this.scripts.emit('weather', { weather })
    this.vitals.creative = this.mode === 'creative' // v29：没开存档直接进来的时候以前没设，创造模式也会死
    this.initKeyboard()
    this.initMouse()
    // 创造模式的默认物品栏：v1 起的那 9 种方块
    HOTBAR.forEach((b, i) => {
      const item = itemOfBlock(b)
      if (item) this.inventory.slots[i] = { item, count: 1 }
    })
  }

  /** 换模式（v10）：生存模式不能飞 */
  setMode(mode: 'creative' | 'survival'): void {
    this.mode = mode
    if (mode === 'survival') this.player.flying = false
    this.mining = null
    this.vitals.creative = mode === 'creative'
  }

  /** 难度（v10.4）：和平不饿、自动回血；简单饿到 10 点停，普通饿到 1 点停，困难会饿死 */
  get difficulty(): Difficulty {
    return this.vitals.difficulty
  }

  set difficulty(d: Difficulty) {
    this.vitals.difficulty = d
  }

  /** 玩家脚底位置（F3、噪声图用） */
  get feet(): Vec3 {
    return this.player.pos
  }

  set feet(v: Vec3) {
    this.teleport(v.x, v.y, v.z)
  }

  /** 瞬移（调试、出生用）：位置、上一 tick 位置一起改，速度清零 */
  teleport(x: number, y: number, z: number): void {
    this.leaveCart(false)
    this.player.pos = { x, y, z }
    this.player.prevPos = { x, y, z }
    this.player.velocity = { x: 0, y: 0, z: 0 }
  }

  /** 朝向（绕 y 轴的角度，弧度） */
  get yaw(): number {
    return new THREE.Euler().setFromQuaternion(this.head.quaternion, 'YXZ').y
  }

  // ---------------------------------------------------------------- mod 脚本（v16）

  /** mod 脚本（game.ts 加载好以后设）；没有 mod 脚本时什么都不做 */
  scripts: ScriptHost | null = null

  private heldInfo() {
    return itemInfo(this.held)
  }

  /** 右键用手上的东西之前：mod 脚本 cancel 了返回 true */
  private scriptUseItem(): boolean {
    return !!this.scripts?.listens('useItem') && this.scripts.emit('useItem', { item: this.heldInfo() }).cancelled
  }

  /** 给 mod 脚本的接口（mod/script.ts 的 GameBridge） */
  scriptBridge(): GameBridge {
    const self = this
    const player = {
      get x() {
        return self.player.pos.x
      },
      get y() {
        return self.player.pos.y
      },
      get z() {
        return self.player.pos.z
      },
      get health() {
        return self.vitals.health
      },
      get maxHealth() {
        return self.vitals.maxHealth
      },
      get food() {
        return self.vitals.food.foodLevel
      },
      get mode() {
        return self.mode
      },
      get sneaking() {
        return self.keys.has('ShiftLeft') || self.keys.has('ShiftRight')
      },
      get held() {
        return self.held
      },
      // v36
      get gliding() {
        return self.player.gliding
      },
      get velocity() {
        return self.player.velocity
      },
      setVelocity: (x: number, y: number, z: number) => void (this.player.velocity = { x, y, z }),
      get level() {
        return self.xp.level
      },
      get totalXp() {
        return self.xp.total
      },
      giveXp: (n: number) => this.xp.add(n),
      giveLevels: (n: number) => this.xp.addLevels(n),
      setHeld: (st: ItemStack | null) => void (this.inventory.slots[this.slot] = st),
      setHealth: (h: number) => this.vitals.setHealth(h),
      consumeHeld: (n: number) => {
        if (this.mode === 'survival' && n > 0) this.inventory.take(this.slot, n)
      },
      teleport: (x: number, y: number, z: number) => this.teleport(x, y, z),
      // v26
      effects: () => [...this.vitals.effects].map(([id, e]) => ({ id: `minecraft:${id}`, amplifier: e.amplifier, duration: e.duration })),
      addEffect: (id: string, amplifier: number, ticks: number) => {
        if (isInstant(id)) this.vitals.applyInstant(id, amplifier)
        else return this.vitals.addEffect(id, amplifier, ticks)
        return true
      },
      removeEffect: (id: string | null) => {
        if (id !== null) return this.vitals.removeEffect(id)
        const any = this.vitals.effects.size > 0
        this.vitals.clearEffects()
        return any
      }
    }
    return {
      getBlock: (x, y, z) => this.terrain.getBlock(x, y, z),
      setBlock: (x, y, z, s) => {
        if (this.terrain.getBlock(x, y, z) === null) return false
        this.terrain.updateBlock(x, y, z, s)
        return true
      },
      dropItem: (x, y, z, st) => void this.drops.push(popResource(x, y, z, st)),
      dropXp: (x, y, z, n) => this.entities.dropXp(x + 0.5, y + 0.5, z + 0.5, n),
      give: (st) => {
        const left = this.inventory.addStack({ ...st })
        if (left > 0) this.throwStack({ ...st, count: left })
      },
      message: (text, where) => this.onMessage?.(text, where),
      player: () => player,
      chunks: () => this.terrain.chunks.values(),
      getTime: () => this.terrain.dayTime,
      setTime: (t) => void (this.terrain.dayTime = t),
      // v17：作物、树苗、草、树叶……
      vanillaTicking: RANDOM_TICKING,
      vanillaRandomTick: (x, y, z, s) => this.terrain.growth.randomTick(x, y, z, s),
      // v20：天气、闪电、生物、游戏规则
      getWeather: () => this.terrain.weather.state.kind,
      setWeather: (kind, ticks) => this.terrain.weather.state.set(kind, this.terrain.weather.random, ticks),
      isRainingAt: (x, y, z) => this.terrain.weather.rainingAt(x, y, z),
      strikeLightning: (x, y, z, visualOnly) => this.terrain.weather.strike(x, y, z, visualOnly) !== null,
      // v22：让一格方块掉下来；容器里的东西
      fall: (x, y, z) => {
        const s = this.terrain.getBlock(x, y, z)
        if (s === null || s === BlockType.air || isPureFluid(s)) return false
        this.terrain.fall(x, y, z, s)
        return true
      },
      container: (x, y, z) => containerAt(this.terrain.hopperWorld, x, y, z),
      signalAt: (x, y, z) => bestNeighborSignal(this.terrain.placeWorld, x, y, z),
      listenSignal: (b) => void this.terrain.redstone.listening.add(b),
      carts: (x, y, z, r) => {
        const d = (c: Minecart) => Math.hypot(c.pos.x - x, c.pos.y - y, c.pos.z - z)
        return this.entities.carts.filter((c) => !c.removed && d(c) <= r).sort((a, b) => d(a) - d(b)).map((c) => this.cartHandle(c))
      },
      insert: (x, y, z, st) => {
        const c = containerAt(this.terrain.hopperWorld, x, y, z)
        return c ? (addItem(null, c, st, null)?.count ?? 0) : st.count
      },
      splash: (x, y, z, potion, lingering) => {
        const t = new ThrownItem(lingering ? 'lingering_potion' : 'splash_potion', x, y, z, null, potionStack(lingering ? 'minecraft:lingering_potion' : 'minecraft:splash_potion', potion))
        this.projectiles.shatter(t, { x: Math.floor(x), y: Math.floor(y) - 1, z: Math.floor(z), nx: 0, ny: 1, nz: 0 })
      },
      // v28
      dimension: () => this.terrain.dimension,
      changeDimension: (to, at) => this.changeDimension(to, at && { kind: 'at', ...at }),
      // v29
      locate: (x, z, id) => this.terrain.locate(x, z, id),
      // v32
      place: async (kind, id, x, y, z, rot) => {
        const r = await this.terrain.place(kind, id, x, y, z, rot)
        return r && { blocks: r.placed, skipped: r.skipped, mobs: r.mobs.filter((m) => this.entities.putMade(m)).length }
      },
      spawner: (x, y, z) => {
        const s = this.terrain.getBlock(x, y, z)
        const be = s !== null && NAME_BY_STATE[s] === 'minecraft:spawner' ? this.terrain.blockEntities.getOrCreate(x, y, z, 'minecraft:spawner') : null
        return be?.kind === 'spawner' ? be : null
      },
      setSpawner: (x, y, z, kind) => isMobKind(kind) && this.setCage(x, y, z, kind),
      // v30
      mobs: (x, y, z, r) => {
        const far = (p: Vec3) => Math.hypot(p.x - x, p.y - y, p.z - z)
        const dragons = this.dragons.list.filter((o) => !o.dead && far(o.pos) <= r)
        return [...this.entities.mobs.filter((m) => !m.dead && far(m.pos) <= r), ...dragons].sort((a, b) => far(a.pos) - far(b.pos)).map((m) => ('partList' in m ? this.dragonHandle(m) : this.mobHandle(m)))
      },
      fireball: (x, y, z, d, power) => {
        const t = new ThrownItem(power === null ? 'small_fireball' : 'fireball', x, y, z, null)
        const l = Math.hypot(d.x, d.y, d.z)
        t.velocity = { x: (d.x / l) * 0.1, y: (d.y / l) * 0.1, z: (d.z / l) * 0.1 }
        if (power !== null) t.power = power
        this.entities.thrown.push(t)
      },
      explode: (x, y, z, power, fire) => this.explode(null, x, y, z, power, { fire, damage: 'explosion' }),
      summon: (kind, x, y, z, opts) => {
        // v21：点着的 TNT 也能放
        if (kind === 'tnt') {
          const t = this.entities.primeTnt(0, 0, 0)
          t.pos = { x, y, z }
          t.prevPos = { x, y, z }
          return true
        }
        // v25：矿车
        if (isCartKind(kind)) {
          this.entities.carts.push(new Minecart(kind, x, y, z))
          return true
        }
        // v35
        if (kind === 'ender_dragon') return this.dragons.summon(x, y, z), true
        if (kind === 'firework_rocket') return !!this.flight.launch({ x, y, z }, { item: ROCKET, count: 1 }) // v36
        if (kind === 'end_crystal') return !!this.dragons.crystals.push(new Crystal(x, y, z))
        if (!isAnimalKind(kind) && !isMonsterKind(kind)) return false
        const m = this.entities.summon(kind, x, y, z, Math.random() * 360)
        if (opts?.size !== undefined && m instanceof Slime) m.setSize(opts.size)
        if (opts?.carrying !== undefined && m instanceof Enderman) m.carried = opts.carrying
        return true
      },
      rules: this.rules
    }
  }

  mobGriefing = true
  /** v30：游戏规则 doMobSpawning：关了以后不自己刷怪（刷怪笼照刷） */
  doMobSpawning = true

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
    // v28：站在传送门里多少 tick 才走
    playersNetherPortalDefaultDelay: { type: 'number', get: () => this.portalDelay.survival, set: (v) => (this.portalDelay.survival = Math.max(0, Number(v))) },
    playersNetherPortalCreativeDelay: { type: 'number', get: () => this.portalDelay.creative, set: (v) => (this.portalDelay.creative = Math.max(0, Number(v))) },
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
    return { weather: w.state.toJSON(), rules: { weatherCycle: w.cycle, fireTick: this.terrain.fire.enabled, snowLayers: w.snowLayers, mobGriefing: this.mobGriefing, mobSpawning: this.doMobSpawning, portalDelay: { ...this.portalDelay } } }
  }

  /**
   * 闪电劈到的（原版 LightningBolt.tick：水平 ±3、下 3 上 9 的盒子）：活物 5 点伤害、点着 8 秒，苦力怕变成闪电苦力怕；
   * 物品、经验球只有 5 点生命值，直接没了
   */
  private struck(b: LightningBolt): void {
    const box = new AABB(b.x - 3, b.y - 3, b.z - 3, b.x + 3, b.y + 9, b.z + 3)
    for (const m of this.entities.mobs) if (!m.dead && box.intersects(AABB.body(m.pos, m.body.body.width, m.body.body.height))) this.zap(m)
    for (const d of this.drops) if (box.intersects(d.box)) d.removed = true
    for (const c of [...this.entities.carts]) if (box.intersects(c.box)) this.entities.hurtCart(c, 5)
    for (const o of this.entities.orbs) if (box.intersects(o.box)) o.removed = true
    const p = this.player
    const v = this.vitals
    if (this.mode === 'survival' && !v.dead && box.intersects(AABB.body(p.pos, p.body.width, p.body.height))) {
      if (++v.fireTicks === 0) v.ignite(160)
      v.hurt('lightning_bolt', 5)
    }
  }

  /** v30：猪被劈了变成僵尸猪灵（原版 Pig.thunderHit），不疼也不着火；和平模式不变 */
  private zap(m: Mob): void {
    if (m.kind !== 'pig' || this.difficulty === 'peaceful') return m.thunderHit()
    if (!this.mayConvert(m, 'zombified_piglin')) return m.thunderHit()
    this.entities.convert(m, 'zombified_piglin')
  }

  private mayConvert(m: Mob, to: string): boolean {
    return !this.scripts?.listens('convert') || !this.scripts.emit('convert', { from: `minecraft:${m.kind}`, to: `minecraft:${to}`, x: m.pos.x, y: m.pos.y, z: m.pos.z }).cancelled
  }

  /** v31：惹了附近的猪灵：开箱子要被看见，挖金子不用（原版 PiglinAi.angerNearbyPiglins） */
  private annoyPiglins(seen: boolean): void {
    if (this.entities.mobs.some((m) => m instanceof Piglin)) angerNearby(this.mobWorld(), this.entities.mobs, seen)
  }

  /** v30：主世界的传送门里走出一只僵尸猪灵 */
  private portalMob(x: number, y: number, z: number, r: { nextInt(n: number): number }): void {
    if (this.terrain.dimension !== 'overworld' || !this.doMobSpawning) return
    const difficulty = ['peaceful', 'easy', 'normal', 'hard'].indexOf(this.difficulty)
    const at = portalSpawn(this.terrain.portalWorld, x, y, z, difficulty, (n) => r.nextInt(n), (s) => validSpawnOn(s, 'zombified_piglin'))
    if (!at) return
    const [px, py, pz] = [at[0] + 0.5, at[1], at[2] + 0.5]
    if (this.scripts?.listens('spawn') && this.scripts.emit('spawn', { entity: 'minecraft:zombified_piglin', x: px, y: py, z: pz, spawner: null }).cancelled) return
    const m = this.entities.summon('zombified_piglin', px, py, pz, Math.random() * 360)
    if (Math.random() < 0.05) {
      m.age = -1
      m.syncBody()
    }
    this.entities.touch(m)
    this.timerOf(m).cooldown = PORTAL_COOLDOWN.other // 不会马上又走回去
  }

  /** 这一列附近（水平 3 格）看得到天的活物站在哪（原版 findLightningTargetAround） */
  private livingNear(x: number, y: number, z: number): [number, number, number][] {
    const box = new AABB(x - 3, y - 3, z - 3, x + 4, 1e6, z + 4)
    const out: [number, number, number][] = []
    const look = (pos: Vec3, w: number, h: number) => {
      if (!box.intersects(AABB.body(pos, w, h))) return
      const at: [number, number, number] = [Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z)]
      if ((this.terrain.lightAt(...at)?.sky ?? 0) >= 15) out.push(at)
    }
    for (const m of this.entities.mobs) if (!m.dead) look(m.pos, m.body.body.width, m.body.body.height)
    if (!this.vitals.dead) look(this.player.pos, this.player.body.width, this.player.body.height)
    return out
  }

  /** 打火石、火焰弹对着方块（原版 FlintAndSteelItem / FireChargeItem.useOn）：点着灭了的营火、蜡烛，否则在点到的那一面外面点火 */
  private useIgniter(t: RayHit): boolean {
    const held = this.held
    if (held?.item !== 'minecraft:flint_and_steel' && held?.item !== 'minecraft:fire_charge') return false
    const s = this.terrain.getBlock(t.x, t.y, t.z)
    if (s === null) return false
    // v21：点 TNT（原版 TntBlock.useItemOn，点到哪一面都行）
    if (NAME_BY_STATE[s] === 'minecraft:tnt') {
      this.primeAt(t.x, t.y, t.z)
      this.useUpIgniter(held)
      return true
    }
    if (propOf(s, 'lit') === 'false' && propOf(s, 'waterlogged') !== 'true' && /(campfire|candle|candle_cake)$/.test(NAME_BY_STATE[s])) this.setAndUpdate(t.x, t.y, t.z, withState(s, { lit: true }))
    else {
      const [x, y, z] = [t.x + t.nx, t.y + t.ny, t.z + t.nz]
      // v28：黑曜石门框里悬空的地方也点得着，看人朝着哪边
      const fire = ignitable(this.placeWorld, x, y, z, this.facingAxis)
      if (fire === null) return false
      this.setAndUpdate(x, y, z, fire)
    }
    this.useUpIgniter(held)
    return true
  }

  /** 打火石掉 1 点耐久，火焰弹用掉一个 */
  private useUpIgniter(held: ItemStack): void {
    if (this.mode !== 'survival') return
    if (held.item === 'minecraft:fire_charge') this.inventory.take(this.slot, 1)
    else if (!damageOnAttack(held, 1)) this.inventory.slots[this.slot] = null
  }

  // ---------------------------------------------------------------- 输入

  initKeyboard = () => {
    document.addEventListener('keydown', (e) => {
      if (!this.control.isLocked) return
      if (e.code === 'F3' || e.code === 'F5' || e.code === 'Tab') e.preventDefault()
      if (e.repeat) return
      if (e.code === 'F5') this.perspective = ((this.perspective + 1) % 3) as 0 | 1 | 2 // v33
      this.keys.add(e.code)
      const now = performance.now()
      // 原版双击判定是 7 tick = 0.35 秒
      const doubleTap = now - (this.lastTap[e.code] ?? 0) < 350
      this.lastTap[e.code] = now

      if (e.code === 'KeyW' && doubleTap) this.sprintByDoubleTap = true
      if ((e.code === 'Space' && doubleTap) || e.code === 'KeyF') this.toggleFly()
      if (e.code === 'KeyQ') this.dropHeld(e.ctrlKey)
      if (e.code.startsWith('Digit')) {
        const n = Number(e.code.slice(5))
        if (n >= 1 && n <= 9) this.slot = n - 1
      }
    })
    document.addEventListener('keyup', (e) => {
      this.keys.delete(e.code)
      if (e.code === 'KeyW') this.sprintByDoubleTap = false
    })
    // 失去焦点时清空按键，防止切回来后人物一直往前走
    window.addEventListener('blur', () => this.keys.clear())
    this.control.addEventListener('unlock', () => this.keys.clear())
  }

  initMouse = () => {
    document.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.leftDown = true
      if (e.button === 2) this.rightDown = true
      if (this.vitals.dead || this.sleeping) return
      if (e.button === 0 && this.control.isLocked) this.figure.swing() // v33：左键总要挥一下
      // v11：准星对着动物：左键打，右键用手上的东西（剪刀剪毛、桶挤奶）；没用上的话接着走下面（比如拿着食物就吃）
      if (this.control.isLocked && this.mobTarget) {
        if (e.button === 0) return this.attack(this.mobTarget)
        if (e.button === 2 && this.interactMob(this.mobTarget)) return this.figure.swing()
      }
      if (this.control.isLocked && this.cartTarget) {
        if (e.button === 0) return this.attackCart(this.cartTarget)
        if (e.button === 2 && this.interactCart(this.cartTarget)) return
      }
      if (this.control.isLocked && this.ballTarget && e.button === 0) {
        this.attackTicker = 0
        return this.projectiles.hit(this.ballTarget)
      }
      // v36：展示框
      if (this.control.isLocked && this.frameTarget) {
        if (e.button === 0) return this.frames.hit(this.frameTarget, { player: true, keep: this.mode === 'creative' })
        if (e.button === 2 && this.useFrame(this.frameTarget)) return this.figure.swing()
      }
      if (this.control.isLocked && this.dragonTarget && e.button === 0) return this.attackDragon(this.dragonTarget)
      // v10.4：右键先“用”准星对着的方块（开门、开箱子、放方块）；什么都没发生（手上是食物，或者对着空气）就开始吃
      // v16：mod 脚本的 useItem 事件在吃、拉弓之前，cancel 就什么都不做
      if (e.button === 2 && this.control.isLocked) {
        if (this.target && this.placeBlock()) this.figure.swing()
        else if (!this.scriptUseItem()) this.startUsing()
      }
      if (!this.control.isLocked || !this.target) return
      // 创造模式点一下就挖掉；生存模式按住左键慢慢挖（在 tick 里）
      // v10.1：创造模式拿着剑挖不动（原版 SwordItem.canAttackBlock）
      if (e.button === 0 && this.mode === 'creative' && canBreakInCreative(this.held?.item)) this.breakBlock()
      if (e.button === 1) this.pickBlock()
    })
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.leftDown = false
      if (e.button === 2) this.rightDown = false
    })
    document.addEventListener('contextmenu', (e) => e.preventDefault())
    document.addEventListener(
      'wheel',
      (e) => {
        if (!this.control.isLocked) return
        this.slot = (this.slot + (e.deltaY > 0 ? 1 : -1) + 9) % 9
      },
      { passive: true }
    )
  }

  toggleFly = () => {
    if (this.mode === 'survival') return
    this.player.flying = !this.player.flying
    this.player.velocity.y = 0
  }

  /** 这一 tick 的输入 */
  private readInput(): MoveInput {
    // v13：躺在床上动不了（原版 Player.isImmobile）
    const k = this.sleeping ? new Set<string>() : this.keys
    const axis = (a: string, b: string) => (k.has(a) ? 1 : 0) - (k.has(b) ? 1 : 0)
    return {
      forward: axis('KeyW', 'KeyS'),
      left: axis('KeyA', 'KeyD'),
      jump: k.has('Space'),
      sneak: k.has('ShiftLeft') || k.has('ShiftRight'),
      sprint: (k.has('KeyR') || (!this.sleeping && this.sprintByDoubleTap)) && !this.vitals.effects.has('blindness'), // v26：看不见跑不起来
      yaw: this.yaw,
      usingItem: this.using !== null,
      canSprint: this.mode === 'creative' || this.vitals.food.foodLevel > 6,
      pitch: (-this.head.rotation.x * 180) / Math.PI,
      glider: glides(this.inventory.armor[2])
    }
  }

  // ---------------------------------------------------------------- 挖 / 放

  /** 方块世界的读接口（v9，给 terrain/placement.ts 用） */
  private get placeWorld(): PlaceWorld {
    return this.terrain.placeWorld
  }
  /** 写一格并通知邻居（v9）：门的另一半、栅栏的连接、楼梯拐弯……；v9.1 起红石也跟着算（Terrain.updateBlock） */
  private setAndUpdate = (x: number, y: number, z: number, s: number) => this.terrain.updateBlock(x, y, z, s)

  breakBlock = () => {
    const t = this.target!
    const type = this.terrain.getBlock(t.x, t.y, t.z)
    if (type === null || !BLOCKS[BLOCK_OF[type]].breakable) return
    // v16：mod 脚本的 breakBlock 事件；cancel 就不挖掉（不掉东西、工具不掉耐久）
    if (this.scripts?.listens('breakBlock') && this.scripts.emit('breakBlock', { x: t.x, y: t.y, z: t.z, block: blockInfo(type), item: this.heldInfo() }).cancelled) return
    // v21：unstable 的 TNT（只有命令放得出来）一挖就着
    if (NAME_BY_STATE[type] === 'minecraft:tnt' && propOf(type, 'unstable') === 'true' && this.mode === 'survival') return this.primeAt(t.x, t.y, t.z)
    if (guarded(NAME_BY_STATE[type])) this.annoyPiglins(false) // v31
    // v10.3：箱子、熔炉里的东西撒出来（创造模式也撒，原版 Containers.dropContents 不看游戏模式）
    // v36：潜影盒不撒，整个掉下来（dropLoot）；创造模式里面有东西才掉
    const box = isBox(NAME_BY_STATE[type])
    if (box && this.mode === 'creative' && this.terrain.blockEntities.get(t.x, t.y, t.z)?.items.some(Boolean)) void this.dropLoot(t.x, t.y, t.z, type)
    const be = this.terrain.blockEntities.remove(t.x, t.y, t.z)
    if (be && !box) for (const st of be.items) if (st) this.drops.push(...dropContents(t.x, t.y, t.z, st))
    if (be?.kind === 'furnace') this.dropFurnaceXp(be, t.x + 0.5, t.y + 0.5, t.z + 0.5)
    // v24：创造模式挖活塞头，底座一起没了，不掉东西（原版 PistonHeadBlock.playerWillDestroy）
    if (this.mode === 'creative' && BLOCK_OF[type] === PISTON_HEAD) {
      const [dx, dy, dz] = DIR_VEC[facingOf(type)]
      const base = this.terrain.getBlock(t.x - dx, t.y - dy, t.z - dz)
      if (base !== null && fitsHead(base, type)) this.setAndUpdate(t.x - dx, t.y - dy, t.z - dz, BlockType.air)
    }
    // 含水的方块挖掉以后留下水（原版：方块没了，流体状态还在）
    this.setAndUpdate(t.x, t.y, t.z, FLUIDS[type].kind === FluidKind.water && FLUIDS[type].source && BLOCK_OF[type] !== BlockType.water ? BlockType.water : BlockType.air)
    if (this.mode !== 'survival') return
    // v10.1：要用工具的方块，手上不是对的工具就不掉东西（原版 Player.hasCorrectToolForDrops）
    const held = this.held
    // v10.4：挖掉一块加 0.005 消耗度——只在会掉东西时（原版是在 Block.playerDestroy 里加的，手上工具不对就不调用它）
    if (!NEEDS_TOOL[type] || isCorrectTool(held?.item, type)) {
      this.dropLoot(t.x, t.y, t.z, type, held && { ...held })
      // v18：矿石、刷怪笼给经验（原版 Block.popExperience，方块正中间）
      this.entities.dropXp(t.x + 0.5, t.y + 0.5, t.z + 0.5, enchantBlockXp(held, blockXp(NAME_BY_BLOCK[BLOCK_OF[type]])))
      this.vitals.causeExhaustion(EXHAUSTION.mine)
    }
    // 工具掉耐久，用完就坏了（原版 ItemStack.mineBlock → hurtAndBreak）
    if (held && !damageTool(held, HARDNESS[type])) this.inventory.slots[this.slot] = null
  }

  /** 熔炉里攒的经验（v18）：拿走产物时掉在玩家脚下，挖掉熔炉时掉在方块中间 */
  dropFurnaceXp(be: FurnaceEntity, x: number, y: number, z: number): void {
    for (const n of takeFurnaceXp(be)) this.entities.dropXp(x, y, z, n)
  }

  /** 眼睛的位置（v10.3：容器界面离方块太远就关掉） */
  get eyePosition(): Vec3 {
    const p = this.player.pos
    return { x: p.x, y: p.y + this.eye, z: p.z }
  }

  /** 箱子打不开：上面是能导电的方块（v10.3，原版 ChestBlock.isChestBlockedAt）；大箱子另一半上面压着也打不开 */
  private chestBlocked(x: number, y: number, z: number, s: number): boolean {
    const name = NAME_BY_BLOCK[BLOCK_OF[s]]
    if (name !== 'minecraft:chest' && name !== 'minecraft:trapped_chest') return false
    const above = (x: number, z: number) => {
      const a = this.terrain.getBlock(x, y + 1, z)
      return a !== null && isConductor(a)
    }
    if (above(x, z)) return true
    if (propOf(s, 'type') === 'single') return false
    const [dx, , dz] = DIR_VEC[chestPartnerDir(s)]
    return above(x + dx, z + dz)
  }

  /** 把一组东西从眼前扔出去（v10.1：合成剩下的、关界面时放不下的） */
  throwStack(st: ItemStack) {
    const p = this.player.pos
    this.drops.push(throwItem({ x: p.x, y: p.y + this.eye, z: p.z }, this.yaw, this.head.rotation.x, st))
  }

  /**
   * 生存模式挖掉方块后掉东西（v10）：按原版的战利品表（items/loot.ts）；v10.1 起表里的 match_tool 看 tool（手上的物品）。
   * 没有战利品表（没放数据包）时掉方块自己
   */
  private async dropLoot(x: number, y: number, z: number, s: number, tool?: ItemStack | null) {
    if (infested(s) && !enchantLevel(tool ?? null, 'silk_touch')) this.hatch(x, y, z) // v34
    // v36：潜影盒带着里面的东西；不管用什么挖、怎么没的都掉
    if (isBox(NAME_BY_STATE[s])) return void this.drops.push(popResource(x, y, z, packBox(NAME_BY_STATE[s], this.terrain.blockEntities.get(x, y, z) ?? this.terrain.blockEntities.justRemoved(x, y, z))))
    for (const st of await this.lootOf(s, tool)) this.drops.push(popResource(x, y, z, st))
  }

  private async lootOf(s: number, tool?: ItemStack | null): Promise<ItemStack[]> {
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

  /** 生存模式挖方块（v10，原版 MultiPlayerGameMode.continueDestroyBlock）：按住左键，每 tick 加一点进度（items/mining.ts） */
  private tickMining() {
    if (this.destroyDelay > 0) {
      this.destroyDelay--
      return
    }
    const t = this.target
    if (!this.leftDown || !t || !this.control.isLocked) {
      this.mining = null
      return
    }
    const s = this.terrain.getBlock(t.x, t.y, t.z)
    if (s === null) return
    // v35：左键也一样
    if (NAME_BY_STATE[s] === 'minecraft:dragon_egg') {
      this.moveEgg(t.x, t.y, t.z, s)
      this.destroyDelay = 5
      return
    }
    const m = this.mining
    if (!m || m.x !== t.x || m.y !== t.y || m.z !== t.z || m.state !== s) this.mining = { x: t.x, y: t.y, z: t.z, state: s, progress: 0 }
    // v10.1：手上的工具决定挖得多快、能不能掉东西（items/tools.ts）
    const tool = this.held?.item
    const noDrops = NEEDS_TOOL[s] === 1 && !isCorrectTool(tool, s)
    this.figure.swing()
    this.mining!.progress += destroyProgress(HARDNESS[s], noDrops, this.player.onGround, this.player.underWater, miningSpeed(tool, s), attributeValue(this.enchantMods, 'mining_efficiency', 0), attributeValue(this.enchantMods, 'submerged_mining_speed', 0.2)) * digFactor(this.vitals.effects)
    if (this.mining!.progress >= 1) {
      this.breakBlock()
      this.mining = null
      this.destroyDelay = 5
    }
  }

  /** 地上的物品：物理、被捡起来（原版 Player.touch → ItemEntity.playerTouch：玩家的碰撞箱四周放大 1、上下 0.5） */
  private tickDrops() {
    const pb = AABB.body(this.player.pos, this.player.body.width, this.player.body.height)
    const reach = new AABB(pb.minX - 1, pb.minY - 0.5, pb.minZ - 1, pb.maxX + 1, pb.maxY + 0.5, pb.maxZ + 1)
    for (const d of this.drops) {
      // 没加载的区块里的物品不动
      if (this.terrain.getBlock(Math.floor(d.pos.x), Math.floor(d.pos.y), Math.floor(d.pos.z)) === null) continue
      d.tick(this.world)
      if (d.mergeTick) d.mergeWith(this.drops)
      if (d.removed) continue
      // v20：掉进火里、岩浆里的东西烧掉（下界合金的不怕）
      const at = this.terrain.getBlock(Math.floor(d.pos.x), Math.floor(d.pos.y), Math.floor(d.pos.z))
      if (at !== null && !/netherite|ancient_debris/.test(d.stack.item)) {
        if (isFire(at)) d.health -= NAME_BY_STATE[at] === 'minecraft:soul_fire' ? 2 : 1
        else if (FLUIDS[at].kind === FluidKind.lava) d.health -= 4
        if (d.health <= 0) d.removed = true
      }
      if (d.removed) continue
      const b = d.box
      if (d.pickupDelay === 0 && b.maxX > reach.minX && b.minX < reach.maxX && b.maxY > reach.minY && b.minY < reach.maxY && b.maxZ > reach.minZ && b.minZ < reach.maxZ) {
        const left = this.inventory.addStack(d.stack)
        if (left === 0) d.removed = true
        else d.stack.count = left
      }
    }
    this.drops = this.drops.filter((d) => !d.removed)
  }

  /** Q：扔掉手上的一个（Ctrl+Q 扔一整组） */
  dropHeld(all = false) {
    const st = this.inventory.take(this.slot, all ? 64 : 1)
    if (!st) return
    if (this.mode === 'creative' && !all) this.inventory.addStack(st) // 创造模式手上的不会少
    const p = this.player.pos
    this.drops.push(throwItem({ x: p.x, y: p.y + this.eye, z: p.z }, this.yaw, this.head.rotation.x, st))
  }

  /** 右键对着方块（v10.4 起返回有没有做了什么：没做的话就轮到吃东西） */
  placeBlock = (): boolean => {
    const t = this.target!
    // v16：mod 脚本的 useBlock 事件，在原版的“用方块”之前（按着 Shift 也发，和原版 / Forge 一样，事件里能看 mc.player.sneaking）
    const sc = this.scripts
    if (sc?.listens('useBlock')) {
      const s = this.terrain.getBlock(t.x, t.y, t.z)
      if (s !== null && sc.emit('useBlock', { x: t.x, y: t.y, z: t.z, face: faceOf(t.nx, t.ny, t.nz), block: blockInfo(s), item: this.heldInfo() }).cancelled) return true
    }
    // v9：右键先“用”方块（开关门、活板门、栅栏门），按着 Shift 时不用、直接放
    if (!this.keys.has('ShiftLeft') && !this.keys.has('ShiftRight')) {
      const s = this.terrain.getBlock(t.x, t.y, t.z)
      // v9.1：拉杆、按钮、中继器
      // v13：床 → 睡觉（或者在下界、末地爆炸）
      if (s !== null && isBed(s)) {
        this.useBed(t.x, t.y, t.z)
        return true
      }
      // v10.1：工作台打开 3×3 合成界面
      if (s !== null && NAME_BY_BLOCK[BLOCK_OF[s]] === 'minecraft:crafting_table' && this.onOpenScreen) {
        this.onOpenScreen({ kind: 'crafting_table' })
        return true
      }
      // v19：附魔台、铁砧、砂轮
      const screen = s === null ? undefined : ({ 'minecraft:enchanting_table': 'enchanting_table', 'minecraft:anvil': 'anvil', 'minecraft:chipped_anvil': 'anvil', 'minecraft:damaged_anvil': 'anvil', 'minecraft:grindstone': 'grindstone', 'minecraft:smithing_table': 'smithing_table' } as const)[NAME_BY_BLOCK[BLOCK_OF[s]]]
      if (screen && this.onOpenScreen) {
        this.onOpenScreen({ kind: screen, x: t.x, y: t.y, z: t.z })
        return true
      }
      // v10.3：箱子、木桶、熔炉打开界面（箱子上面压着能导电的方块打不开，原版 ChestBlock.isChestBlockedAt；大箱子两半都要看）
      if (s !== null && (isContainer(NAME_BY_BLOCK[BLOCK_OF[s]]) || NAME_BY_STATE[s] === 'minecraft:ender_chest') && this.onOpenScreen) {
        if (!this.chestBlocked(t.x, t.y, t.z, s) && !this.boxBlocked(t.x, t.y, t.z, s)) {
          this.onOpenScreen({ kind: 'container', x: t.x, y: t.y, z: t.z })
          if (/chest$|barrel$|shulker_box$/.test(NAME_BY_STATE[s])) this.annoyPiglins(true) // v31
        }
        return true
      }
      // v35：龙蛋点一下就跑
      if (s !== null && NAME_BY_STATE[s] === 'minecraft:dragon_egg') {
        this.moveEgg(t.x, t.y, t.z, s)
        return true
      }
      // v21：炼药锅
      if (s !== null && this.useCauldronAt(t.x, t.y, t.z, s)) return true
      // v17：甜浆果丛摘果子
      if (s !== null && this.pickBerries(t.x, t.y, t.z, s)) return true
      const used = s === null ? null : (useRedstone(s) ?? toggleWire(this.placeWorld, t.x, t.y, t.z, s) ?? useBlock(s, this.yaw))
      if (used !== null) {
        this.setAndUpdate(t.x, t.y, t.z, used)
        this.terrain.redstone.used(t.x, t.y, t.z) // v23：比较器换模式、阳光探测器反过来，马上重新算
        return true
      }
    }
    // v20：打火石、火焰弹
    if (this.useIgniter(t)) return true
    // v34：末影之眼放进末地传送门框架
    if (this.useEye(t)) return true
    // v35：末影水晶
    if (this.held?.item === 'minecraft:end_crystal' && this.useDelay <= 0 && this.dragons.put(t.x, t.y, t.z)) {
      this.useDelay = 4
      if (this.mode === 'survival') this.inventory.take(this.slot, 1)
      return true
    }
    // v26：水瓶浇在泥土上（底面不行，原版 PotionItem.useOn）
    if (this.wetMud(t)) return true
    // v22：刷怪蛋：放在点到的那一面外面
    // v29：刷怪蛋点刷怪笼：以后就刷这一种（原版 SpawnEggItem.useOn）
    if (this.held?.item.endsWith('_spawn_egg') && this.eggCage(this.held.item, t.x, t.y, t.z)) {
      this.useDelay = 4
      if (this.mode === 'survival') this.inventory.take(this.slot, 1)
      return true
    }
    if (this.held?.item.endsWith('_spawn_egg') && this.useSpawnEgg(this.held.item, t.x + t.nx, t.y + t.ny, t.z + t.nz)) {
      if (this.mode === 'survival') this.inventory.take(this.slot, 1)
      return true
    }
    // v36：烟花火箭放在点到的地方；展示框挂在墙上
    if (this.held?.item === ROCKET && !this.player.gliding && this.useDelay <= 0) {
      const [x, y, z] = this.hit
      this.flight.launch({ x: x + t.nx * 0.15, y: y + t.ny * 0.15, z: z + t.nz * 0.15 }, this.held)
      this.useDelay = 4
      if (this.mode === 'survival') this.inventory.take(this.slot, 1)
      return true
    }
    if (this.held && this.useDelay <= 0 && this.frames.put(t, this.held.item)) {
      this.useDelay = 4
      if (this.mode === 'survival') this.inventory.take(this.slot, 1)
      return true
    }
    // v25：矿车放到铁轨上
    if (this.placeCart(t.x, t.y, t.z)) return true
    // v17：锄头、骨粉
    if (this.useOnBlock(t.x, t.y, t.z, t.ny)) return true
    // v10：手上的物品放下去是哪个方块（木棍、钻石之类放不下去）
    const held = this.held
    const block = held && blockOfItem(held.item)
    if (block === undefined || block === null) return false
    // v9：状态按原版的规则定（terrain/placement.ts）：楼梯的朝向和上下、台阶叠放、门和床放两格、火把插墙上……
    const result = placement(this.placeWorld, {
      block,
      clicked: [t.x, t.y, t.z],
      face: dirOf(t.nx, t.ny, t.nz),
      hit: this.hit,
      yaw: this.yaw,
      pitch: this.head.rotation.x,
      sneaking: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
    })
    if (!result) return false
    // 不能把方块放进自己身体里
    const b = this.player.body
    for (const [x, y, z, s] of result)
      if (collides(this.player.pos, b.width, b.height, (bx, by, bz) => (bx === x && by === y && bz === z ? collisionBoxes(s) : EMPTY))) return false
    // v16：mod 脚本的 placeBlock 事件（门、床这种放两格的，事件里是第一格）；cancel 就不放，但这次右键算用掉了
    if (this.scripts?.listens('placeBlock')) {
      const [x, y, z, s] = result[0]
      if (this.scripts.emit('placeBlock', { x, y, z, block: blockInfo(s), item: this.heldInfo() }).cancelled) return true
    }
    for (const [x, y, z, s] of result) this.terrain.updateBlock(x, y, z, s)
    this.terrain.redstone.placed(result[0][0], result[0][1], result[0][2])
    // v36：潜影盒里的东西跟着放下去
    if (held?.contents) unpackBox(held, this.terrain.blockEntities.getOrCreate(result[0][0], result[0][1], result[0][2], held.item))
    if (this.mode === 'survival') {
      // v21：细雪桶放下去还剩一个桶
      if (held?.item === 'minecraft:powder_snow_bucket') this.inventory.slots[this.slot] = { item: 'minecraft:bucket', count: 1 }
      else this.inventory.take(this.slot, 1)
    }
    return true
  }

  // ---------------------------------------------------------------- 鞘翅、展示框、潜影盒（v36，规则在 flight.ts、frames.ts、items/shulkerBox.ts）

  /** 会飞的自己 */
  private flyerCache: Flyer | null = null
  get flyer(): Flyer {
    return (this.flyerCache ??= {
      body: this.player,
      vitals: this.vitals,
      chest: () => this.inventory.armor[2],
      look: () => ({ xRot: (-this.head.rotation.x * 180) / Math.PI, yRot: 180 - (this.head.rotation.y * 180) / Math.PI }),
      spends: () => this.mode === 'survival'
    })
  }

  private useFrame(f: ItemFrame): boolean {
    if (this.useDelay > 0) return true
    const n = this.frames.use(f, this.held)
    if (n === null) return false
    this.useDelay = 4
    if (n && this.mode === 'survival') this.inventory.take(this.slot, n)
    return true
  }

  /** 潜影贝像方块一样挡路 */
  private shells(box: AABB): AABB[] {
    const out: AABB[] = []
    for (const m of this.entities.mobs) if (m instanceof Shulker && !m.dead && m.box.intersects(box)) out.push(m.box)
    return out
  }

  /** 潜影盒前面挡着东西，盖子顶不开（原版 ShulkerBoxBlock.canOpen） */
  private boxBlocked(x: number, y: number, z: number, s: number): boolean {
    if (!isBox(NAME_BY_STATE[s])) return false
    const up = DIR_NAMES.indexOf(propOf(s, 'facing') as 'up') as Dir
    return !noCollision(shellBox(opposite(up), 0, 0.5, { x: x + 0.5, y, z: z + 0.5 }).deflate(1e-6), this.world.shape)
  }

  // ---------------------------------------------------------------- 种地（v17）

  /** 对着方块用锄头、骨粉；用上了返回 true */
  private useOnBlock(x: number, y: number, z: number, ny: number): boolean {
    const held = this.held
    const s = this.terrain.getBlock(x, y, z)
    if (!held || s === null) return false
    if (held.item === 'minecraft:bone_meal') {
      if (!this.terrain.growth.boneMeal(x, y, z, s)) return false
      if (this.mode === 'survival') this.inventory.take(this.slot, 1)
      return true
    }
    if (!/^minecraft:\w+_hoe$/.test(held.item)) return false
    // 原版 HoeItem.TILLABLES：草方块、泥土、土径 → 耕地，砂土 → 泥土（都不能点底面，上面要是空气）；缠根泥土 → 泥土，掉一个垂根
    const name = NAME_BY_BLOCK[BLOCK_OF[s]]
    let to: string
    if (name === 'minecraft:rooted_dirt') to = 'minecraft:dirt'
    else {
      if (ny < 0 || this.terrain.getBlock(x, y + 1, z) !== BlockType.air) return false
      if (/^minecraft:(grass_block|dirt|dirt_path)$/.test(name)) to = 'minecraft:farmland'
      else if (name === 'minecraft:coarse_dirt') to = 'minecraft:dirt'
      else return false
    }
    this.setAndUpdate(x, y, z, parseState(to)!)
    if (name === 'minecraft:rooted_dirt') this.drops.push(popResource(x, y, z, { item: 'minecraft:hanging_roots', count: 1 }))
    if (this.mode === 'survival' && !damageOnAttack(held, 1)) this.inventory.slots[this.slot] = null
    return true
  }

  /** 原版 SweetBerryBushBlock：长到 2、3 级能摘，摘完回到 1 级；没熟透时拿着骨粉右键是撒骨粉 */
  private pickBerries(x: number, y: number, z: number, s: number): boolean {
    if (NAME_BY_BLOCK[BLOCK_OF[s]] !== 'minecraft:sweet_berry_bush') return false
    const age = Number(propOf(s, 'age'))
    if (age < 2 || (age < 3 && this.held?.item === 'minecraft:bone_meal')) return false
    this.drops.push(popResource(x, y, z, { item: 'minecraft:sweet_berries', count: 1 + Math.floor(Math.random() * 2) + (age === 3 ? 1 : 0) }))
    this.setAndUpdate(x, y, z, withState(s, { age: 1 }))
    return true
  }

  /** 踩坏耕地（原版 FarmBlock.fallOn）：摔得越高越容易，跳一下（1.25 格）是 75%；太小的生物（鸡）踩不坏 */
  private trample(x: number, y: number, z: number, distance: number, size: number): void {
    const s = this.terrain.getBlock(x, y, z)
    if (s === null || NAME_BY_BLOCK[BLOCK_OF[s]] !== 'minecraft:farmland') return
    if (Math.random() < distance - 0.5 && size > 0.512) this.terrain.growth.toDirt(x, y, z)
  }

  /** 耕地（15/16 高）变成完整的泥土：站在上面的抬上来，不然会陷进去 1/16 格 */
  private pushUp(x: number, y: number, z: number): void {
    const lift = (pos: Vec3, width: number) => {
      const h = width / 2
      if (pos.x + h > x && pos.x - h < x + 1 && pos.z + h > z && pos.z - h < z + 1 && pos.y >= y + 0.9 && pos.y < y + 1) pos.y = y + 1
    }
    lift(this.player.pos, this.player.body.width)
    for (const m of this.entities.mobs) lift(m.pos, m.body.body.width)
    for (const d of this.drops) lift(d.pos, 0.25)
  }

  /**
   * 选方块（v8.1，原版的鼠标中键）：把准星指着的方块放进当前这一格物品栏。
   * 原版拿到的是物品，放下去是默认状态；我们也放默认状态（原木照样按点的面定朝向）
   */
  pickBlock = () => {
    const t = this.target
    if (!t) return
    const s = this.terrain.getBlock(t.x, t.y, t.z)
    if (s === null || s === BlockType.air || isPureFluid(s)) return
    // v10：选的是物品（贴墙的火把 → 火把，红石线 → 红石粉）
    this.pickItem(itemOfBlock(s))
  }
  private pickItem(item: string | null | undefined): void {
    if (!item) return
    const slots = this.inventory.slots
    const i = slots.findIndex((st) => st?.item === item)
    if (i >= 0 && i < 9) this.slot = i
    else if (i >= 9) {
      // 生存模式：背包里有，换到当前格子（原版 pickSlot）
      ;[slots[this.slot], slots[i]] = [slots[i], slots[this.slot]]
    } else if (this.mode === 'creative') slots[this.slot] = { item, count: 1 }
  }

  // ---------------------------------------------------------------- 吃（v10.4）

  /** 开始吃手上的东西（原版 Item.use → startUsingItem）：不饿就吃不了，金苹果、紫颂果之类总能吃 */
  private startUsing(fresh = true): void {
    const held = this.held
    // v21：桶、鱼竿（按住不放不会一直倒来倒去、一直甩）
    if (fresh && (this.useBucket() || this.useRod() || this.fillBottle())) return
    // v12：拿着盔甲右键 → 穿上（和身上那件交换）
    if (held && armorSlotOf(held.item) >= 0 && this.useDelay <= 0) {
      if (this.inventory.equipFromHand(this.slot)) this.useDelay = 4
      return
    }
    // v12：弓（原版 BowItem.use）：背包里有箭（创造模式不用箭）才能拉
    if (held?.item === 'minecraft:bow' && !this.using && this.useDelay <= 0) {
      if (this.mode !== 'creative' && this.arrowSlot() < 0) return
      this.using = { slot: this.slot, item: held.item, remaining: 20, total: 20, kind: 'bow', ticks: 0 }
      return
    }
    // v31：弩：上好弦了就射，不然开始拉（要有箭）
    if (held?.item === CROSSBOW && !this.using && this.useDelay <= 0) {
      if (held.charged) this.shootCrossbow(held)
      else if (this.mode === 'creative' || this.arrowSlot() >= 0) this.using = { slot: this.slot, item: held.item, remaining: chargeTicks(held), total: chargeTicks(held), kind: 'crossbow', ticks: 0 }
      return
    }
    // v36：滑翔的时候用烟花：往前推一把
    if (held?.item === ROCKET && this.useDelay <= 0 && this.flight.ride(this.flyer, held)) {
      this.useDelay = 4
      if (this.mode === 'survival') this.inventory.take(this.slot, 1)
      return
    }
    // v18：鸡蛋、雪球、附魔之瓶
    if (this.throwHeld()) return
    if (this.throwEye()) return // v34
    const food = edible(held)
    if (!held || !food || this.using || this.useDelay > 0 || this.cooldowns.has(held.item) || !this.vitals.canEat(food)) return
    this.using = { slot: this.slot, item: held.item, remaining: food.ticks, total: food.ticks }
  }

  /**
   * 每 tick：按着右键就一直吃；换了格子、松开右键就停下（进度清零）。
   * 剩余 tick 减到 0 吃完（原版 updateUsingItem → completeUsingItem）
   */
  private tickUsing(): void {
    if (this.useDelay > 0) this.useDelay--
    for (const [k, n] of this.cooldowns) if (n <= 1) this.cooldowns.delete(k)
      else this.cooldowns.set(k, n - 1)
    const u = this.using
    if (!u) {
      if (this.rightDown && this.control.isLocked && !this.vitals.dead && (!this.target || this.held?.item && (edible(this.held) || this.held.item === 'minecraft:bow' || this.held.item === CROSSBOW || this.held.item === ROCKET || thrownKind(this.held.item)))) this.startUsing(false)
      return
    }
    // v12：弓：按着就一直拉（拉满 20 tick 以后不再变）；松开右键射出去（原版 releaseUsing）；换了格子就放下不射
    if (u.kind === 'bow') {
      if (this.vitals.dead || this.slot !== u.slot || this.held?.item !== u.item) {
        this.using = null
        return
      }
      if (!this.rightDown || !this.control.isLocked) {
        this.using = null
        this.releaseBow(u.ticks!)
        return
      }
      u.ticks!++
      u.remaining = Math.max(0, 20 - u.ticks!)
      return
    }
    // v31：弩：拉满了松开才算上好弦
    if (u.kind === 'crossbow') {
      const same = !this.vitals.dead && this.slot === u.slot && this.held?.item === u.item
      if (!same || !this.rightDown || !this.control.isLocked) {
        this.using = null
        if (same && u.ticks! >= u.total) this.loadCrossbow()
        return
      }
      u.ticks!++
      u.remaining = Math.max(0, u.total - u.ticks!)
      return
    }
    if (!this.rightDown || !this.control.isLocked || this.vitals.dead || this.slot !== u.slot || this.held?.item !== u.item) {
      this.using = null
      return
    }
    if (--u.remaining > 0) return
    this.using = null
    this.useDelay = 4
    const food = edible(this.held)!
    this.drink(this.held!)
    this.vitals.eat(food)
    if (food.teleport) {
      this.teleportRandomly(food.teleport)
      this.cooldowns.set('minecraft:chorus_fruit', 20) // v27
    }
    // v16：mod 脚本的 eat 事件（吃完以后、手上的还没少）
    if (this.scripts?.listens('eat')) this.scripts.emit('eat', { item: { ...this.heldInfo()!, count: 1 } })
    // 生存模式：少一个；碗、玻璃瓶放回这一格（这一格还有别的就塞进背包，塞不下扔出去）
    if (this.mode === 'survival') {
      this.inventory.take(u.slot, 1)
      if (food.remainder) {
        const rest = { item: food.remainder, count: 1 }
        if (!this.inventory.slots[u.slot]) this.inventory.slots[u.slot] = rest
        else if (this.inventory.addStack(rest) > 0) this.throwStack(rest)
      }
    }
  }

  /**
   * 紫颂果（原版 TeleportRandomlyConsumeEffect + LivingEntity.randomTeleport）：试 16 次，
   * 每次在周围 16 格的范围里随机挑一点，往下找到能站的方块，站得下、不在液体里就传送过去
   */
  private teleportRandomly(diameter: number): void {
    const p = this.player
    const minY = this.world.minY
    const maxY = minY + (this.terrain.info?.height ?? 384) - 1
    for (let i = 0; i < 16; i++) {
      const x = p.pos.x + (Math.random() - 0.5) * diameter
      const y = Math.min(Math.max(p.pos.y + Math.floor(Math.random() * diameter) - diameter / 2, minY), maxY)
      const z = p.pos.z + (Math.random() - 0.5) * diameter
      if (this.terrain.getBlock(Math.floor(x), Math.floor(y), Math.floor(z)) === null) continue
      // v27：落脚的规则和末影人用同一份（entity/teleport.ts）
      const at = landing(this.world, { x, y, z }, p.body.width, p.body.height)
      if (!at) continue
      if (!this.mayTeleport('minecraft:player', p.pos, at, p.body)) return
      this.teleport(at.x, at.y, at.z)
      this.vitals.fallDistance = 0
      return
    }
  }

  // ---------------------------------------------------------------- 死亡、重生（v10.4）

  private deathHandled = false

  /** 死了：背包里的东西撒一地（原版 Player.dropEquipment → Inventory.dropAll；创造模式也撒），显示死亡界面 */
  private die(): void {
    this.deathHandled = true
    this.using = null
    this.mining = null
    if (this.sleeping) this.stopSleeping()
    this.leaveCart()
    // 先让 UI 关掉背包（手上、合成格子里的东西放回背包），再一起撒出去
    this.onDeath?.(deathMessage(this.vitals.lastDamage, this.vitals.lastAttacker, this.vitals.lastClimbable))
    const eye = this.eyePosition
    for (const slots of [this.inventory.slots, this.inventory.armor])
      slots.forEach((st, i) => {
        if (!st) return
        if (!hasEnchantEffect(st, 'prevent_equipment_drop')) this.drops.push(scatterItem(eye, st)) // v19：消失诅咒的直接没了
        slots[i] = null
      })
    if (this.cursor) {
      this.drops.push(scatterItem(eye, this.cursor))
      this.cursor = null
    }
    // v18：掉 等级 × 7 点经验（最多 100），剩下的没了；分数留着给死亡界面
    const p = this.player.pos
    this.entities.dropXp(p.x, p.y, p.z, this.xp.deathReward)
    const score = this.xp.score
    this.xp.reset()
    this.xp.score = score
  }

  /**
   * 重生：满血满饥饿值。v13：有床的重生点就去床边（原版 ServerPlayer.findRespawnPositionAndUseSpawnBlock），
   * 先瞬移过去等区块加载好，trySpawn 再看床还在不在、旁边能不能站；否则回世界出生点附近
   */
  respawn(): void {
    this.lastWord(this.vitals, this.player.pos, this.player.body.height)
    this.vitals.respawn()
    this.xp.reset()
    this.deathHandled = false
    const p = this.player
    p.velocity = { x: 0, y: 0, z: 0 }
    p.flying = false
    p.gliding = false
    p.sprinting = false
    p.stuck = null
    this.resume = null
    // v28：死在别的维度：先回重生点所在的维度
    const home = this.respawnPoint ? 'overworld' : this.spawnDimension
    if (home !== this.terrain.dimension) return this.leave(home, { kind: 'spawn' })
    this.goToSpawn()
  }

  private goToSpawn(): void {
    const p = this.player
    this.spawned = false
    this.bedRespawn = this.respawnPoint
    if (this.bedRespawn) {
      this.teleport(this.bedRespawn.x + 0.5, this.bedRespawn.y + 1, this.bedRespawn.z + 0.5)
      return
    }
    // 先瞬移到出生点上空，让那边的区块加载起来（死的地方可能很远），trySpawn 再找落脚的地方
    this.teleport(this.spawnCenter.x + 0.5, p.pos.y, this.spawnCenter.z + 0.5)
  }

  // ---------------------------------------------------------------- 床（v13，规则在 player/bed.ts）

  /** 正在睡的床：床头的位置和朝向；null 是醒着 */
  sleeping: { head: [number, number, number]; facing: Facing } | null = null
  /** 原版 sleepCounter：睡着时 0 → 100（屏幕慢慢变暗）；被叫醒后从 100 数到 110（淡出） */
  sleepCounter = 0
  /** 重生点（原版 respawnPosition + respawnAngle）：床头的位置，设的时候人脸朝哪（原版角度） */
  respawnPoint: RespawnPoint | null = null
  /** 死了以后要去床边重生：等那边的区块加载好再找站的地方 */
  private bedRespawn: RespawnPoint | null = null
  /** 提示文字：'actionbar' 在快捷栏上方（原版 displayClientMessage(…, true)），'chat' 在左下角（系统消息） */
  onMessage: ((text: string, where: 'actionbar' | 'chat') => void) | null = null
  /** 躺下 / 起来：UI 显示或者收起“离开床”按钮 */
  onSleep: ((sleeping: boolean) => void) | null = null

  /** 原版 Level.isDay：时间不固定（不是下界、末地）而且 skyDarken < 4 */
  get isDay(): boolean {
    return fixedTime(this.terrain.info?.settings ?? '') === null && this.skyDarken < 4
  }

  /** 右键床（原版 BedBlock.useWithoutItem） */
  private useBed(x: number, y: number, z: number): void {
    const b = bedAt(this.world, x, y, z)
    if (!b) return
    // 下界、末地：床（两半都）没了，在床头那一格的中心爆炸，威力 5，带火（原版“刻意的游戏设计”）
    if (!bedWorks(this.terrain.info?.settings ?? '')) {
      const [fx, fy, fz] = footOf(b)
      this.setAndUpdate(b.head[0], b.head[1], b.head[2], BlockType.air)
      if (isBed(this.world.block(fx, fy, fz))) this.setAndUpdate(fx, fy, fz, BlockType.air)
      this.explode(null, b.head[0] + 0.5, b.head[1] + 0.5, b.head[2] + 0.5, 5, { fire: true, damage: 'bad_respawn_point' })
      return
    }
    if (b.occupied) {
      this.onMessage?.(SLEEP_MESSAGES.occupied, 'actionbar')
      return
    }
    if (this.sleeping || this.vitals.dead) return
    // 史莱姆不算（原版只看 Monster 类，史莱姆不是）
    const monsters = this.entities.mobs.filter((m) => m instanceof Monster && m.kind !== 'slime' && !m.dead).map((m) => AABB.body(m.pos, m.body.body.width, m.body.body.height))
    const { problem, setSpawn } = checkSleep(this.world, b, { natural: true, isDay: this.isDay, creative: this.mode === 'creative', pos: this.player.pos, monsters })
    if (setSpawn) this.setRespawn(b.head)
    if (problem) {
      if (SLEEP_MESSAGES[problem]) this.onMessage?.(SLEEP_MESSAGES[problem], 'actionbar')
      return
    }
    this.startSleeping(b)
  }

  /** 原版 ServerPlayer.setRespawnPosition：换了位置才提示“已设置重生点”；朝向每次都更新 */
  private setRespawn(head: [number, number, number]): void {
    const [x, y, z] = head
    const old = this.respawnPoint
    this.respawnPoint = { x, y, z, angle: Math.fround(vanillaYaw(this.yaw)) }
    if (!old || old.x !== x || old.y !== y || old.z !== z) this.onMessage?.(SET_SPAWN_MESSAGE, 'chat')
  }

  /** 躺下（原版 LivingEntity.startSleeping + Player.startSleepInBed）：床变成“已占用”，人躺到床头，速度清零 */
  private startSleeping(b: BedState): void {
    const s = this.world.block(...b.head)
    this.setAndUpdate(b.head[0], b.head[1], b.head[2], withState(s, { occupied: 'true' }))
    const p = this.player
    p.pose = 'sleeping'
    p.sprinting = false
    p.pos = sleepPos(b.head)
    p.prevPos = { ...p.pos }
    p.velocity = { x: 0, y: 0, z: 0 }
    this.sleeping = { head: b.head, facing: b.facing }
    this.sleepCounter = 0
    this.using = null
    this.mining = null
    this.onSleep?.(true)
  }

  /**
   * 起来（原版 LivingEntity.stopSleeping）：床还在的话变回“没人睡”，在床边找地方站（找不到就站到床头上面），脸朝床；
   * 然后站起来。sleepCounter 由调用的地方决定（被叫醒的话设成 100，从全黑淡出）
   */
  stopSleeping(): void {
    const bed = this.sleeping
    if (!bed) return
    const p = this.player
    const s = this.world.block(...bed.head)
    if (isBed(s)) {
      this.setAndUpdate(bed.head[0], bed.head[1], bed.head[2], withState(s, { occupied: 'false' }))
      const facing = String(propOf(s, 'facing')) as Facing
      const v = findStandUpPosition(this.world, PLAYER_BODY, bed.head, facing, vanillaYaw(this.yaw)) ?? fallbackStandUp(bed.head)
      this.teleport(v.x, v.y, v.z)
      this.setVanillaRotation(lookAtYaw(v, bed.head))
    }
    p.pose = 'standing'
    this.sleeping = null
    this.onSleep?.(false)
  }

  /** 原版 Player.stopSleepInBed：起来，sleepCounter = 立刻 ? 0 : 100 */
  wakeUp(immediately = false): void {
    if (!this.sleeping) return
    this.stopSleeping()
    this.sleepCounter = immediately ? 0 : 100
  }

  /** 每 tick：跳过夜晚 → 数 sleepCounter、天亮了醒来 → 床没了就起来 */
  private tickSleep(): void {
    // 原版 ServerLevel.tick：所有玩家都睡熟了（≥ 100 tick）→ 开着昼夜循环的话跳到第二天早上；不管开没开都叫醒
    if (this.sleeping && this.sleepCounter >= DEEP_SLEEP) {
      if (this.terrain.daylightCycle) this.terrain.dayTime = nextMorning(this.terrain.dayTime)
      this.wakeUp()
      this.terrain.weather.onWakeUp() // v20：睡一觉雨就停了
    }
    // 原版 Player.tick
    this.sleepCounter = tickSleepCounter(this.sleepCounter, !!this.sleeping)
    if (this.sleeping && this.isDay) this.wakeUp()
    // 原版 LivingEntity.tick：checkBedExists（床被挖掉、炸掉）
    if (this.sleeping && !isBed(this.world.block(...this.sleeping.head))) this.stopSleeping()
  }

  /** 用原版的 yRot（角度）设朝向，抬头低头归零 */
  private setVanillaRotation(yRot: number): void {
    this.head.rotation.set(0, ((180 - yRot) * Math.PI) / 180, 0)
  }

  // ---------------------------------------------------------------- 出生点

  /**
   * 在原点附近找一块陆地站上去。区块还没生成好时返回 false，下一帧再试。
   * 出生点周围全是海时，就在海面上空开着飞行模式出生。
   */
  trySpawn = (): boolean => {
    const info = this.terrain.info
    if (!info || this.travelling) return false
    if (this.arrival) return this.tryArrive()
    // v8：存档里有玩家的位置 → 回到那里（等脚下的区块点亮了再开始物理，免得掉下去）
    const r0 = this.resume
    if (r0) {
      this.teleport(r0.x, r0.y, r0.z)
      this.head.rotation.set(r0.pitch, r0.yaw, 0)
      this.player.flying = r0.flying
      this.player.gliding = !!r0.gliding // v36
      const ready = !!this.terrain.getChunk(Math.floor(r0.x), Math.floor(r0.z))?.light
      this.portal.cooldown = r0.portalCooldown ?? 0 // v28
      if (ready && r0.riding) this.rideBack = 20 // 车要等第一个 tick 才放回来
      // v13：存档时正在睡觉 → 进游戏时从床上起来（原版会接着睡；这里直接起床，免得床一直是“已被占用”）
      if (ready && r0.sleeping) {
        const [x, y, z] = r0.sleeping
        const b = bedAt(this.world, x, y, z)
        this.sleeping = { head: [x, y, z], facing: b?.facing ?? 'north' }
        this.stopSleeping()
      }
      return ready
    }
    // v13：在床边重生
    const bed = this.bedRespawn
    if (bed) {
      if (!this.terrain.getChunk(bed.x, bed.z)?.light) return false
      this.bedRespawn = null
      const s = this.world.block(bed.x, bed.y, bed.z)
      const v = isBed(s) && bedWorks(info.settings) ? findStandUpPosition(this.world, PLAYER_BODY, [bed.x, bed.y, bed.z], String(propOf(s, 'facing')) as Facing, bed.angle) : null
      if (v) {
        this.teleport(v.x, v.y, v.z)
        this.setVanillaRotation(lookAtYaw(v, [bed.x, bed.y, bed.z]))
        return true
      }
      // 床没了 / 被挡住：提示，忘掉这个重生点，回世界出生点（原版 TeleportTransition.missingRespawnBlock）
      this.respawnPoint = null
      this.onMessage?.(SPAWN_NOT_VALID_MESSAGE, 'chat')
      this.teleport(this.spawnCenter.x + 0.5, this.player.pos.y, this.spawnCenter.z + 0.5)
      return false
    }
    const { x: sx, z: sz } = this.landNear ?? this.spawnCenter
    for (let r = 0; r <= 48; r += 4) {
      for (let i = 0; i < Math.max(1, r * 2); i++) {
        const a = (i / Math.max(1, r * 2)) * Math.PI * 2
        const x = sx + Math.floor(Math.cos(a) * r)
        const z = sz + Math.floor(Math.sin(a) * r)
        // 下界有基岩天花板：从天花板下面往下找落脚点（v5.2）
        const top = /nether/.test(info.settings) ? this.terrain.floorBelow(x, z, 120) : this.terrain.topSolidY(x, z)
        if (top === null) {
          if (!this.terrain.getChunk(x, z)) {
            // 还没加载：人先过去，那边的区块才会加载（v28：以前导入的存档出生点离原点远的话一直等不到）
            if (r === 0) this.teleport(sx + 0.5, this.player.pos.y, sz + 0.5)
            return false
          }
          continue
        }
        if (top >= info.seaLevel || /end/.test(info.settings)) {
          this.teleport(x + 0.5, top + 1, z + 0.5)
          this.landNear = null
          return true
        }
      }
    }
    this.teleport(sx + 0.5, info.seaLevel + 10, sz + 0.5)
    this.landNear = null
    this.player.flying = true
    return true
  }

  // ---------------------------------------------------------------- 去另一个维度（v28，规则在 terrain/portal.ts 和 travel.ts）

  /** 玩家和传送门：站了多久、走过来以后的冷却 */
  readonly portal = new PortalTimer(PORTAL_COOLDOWN.player)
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
  private landNear: { x: number; z: number } | null = null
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

  /** 人水平朝着哪个轴 */
  private get facingAxis(): Axis {
    const d = this.lookDirection
    return Math.abs(d.x) > Math.abs(d.z) ? 'x' : 'z'
  }

  /** 去另一个维度；mod 拦下来了、已经在路上了返回 false。how 不写就在对应的坐标附近找地方站 */
  changeDimension(to: Dimension, how?: Arrival): boolean {
    const from = this.terrain.dimension
    if (to === from || this.travelling || this.arrival || this.leaving || !this.spawned || !this.terrain.world || this.vitals.dead) return false
    if (this.scripts?.listens('dimension') && this.scripts.emit('dimension', { entity: 'minecraft:player', from, to }).cancelled) return false
    if (!how && to === 'end') how = END_ARRIVAL // v34
    if (!how) {
      const p = this.player.pos
      const [x, z] = from === 'end' || to === 'end' ? [Math.floor(p.x), Math.floor(p.z)] : scaled(p.x, p.z, to === 'nether')
      this.landNear = { x, z }
      how = { kind: 'near' }
    }
    this.leaving = { to, how }
    return true
  }

  /** 真的走了：手上的事都停下，交给 game.ts 换维度 */
  private leave(to: Dimension, how: Arrival): void {
    this.leaving = null
    if (this.sleeping) this.stopSleeping()
    this.leaveCart()
    this.using = null
    this.mining = null
    this.hook = null
    this.target = this.mobTarget = this.cartTarget = this.ballTarget = this.dragonTarget = null
    this.momentum = { ...this.player.velocity }
    this.arrival = how
    this.destination = to
    this.travelling = true
    this.spawned = false
    this.terrain.keep = 0 // v35
    this.onTravel?.(to)
  }

  /** 旧的维度存好了、新的读出来了：地上的东西先收起来，换成那边的 */
  swapWorld(from: Dimension, to: Dimension): void {
    this.away.set(from, { drops: this.drops, orbs: this.entities.orbs })
    const there = this.away.get(to)
    this.drops = there?.drops ?? []
    this.away.delete(to)
    this.arrivedOrbs = there?.orbs ?? []
    this.resetSpawners()
  }
  private arrivedOrbs: ExperienceOrb[] = []

  /** 那边的世界准备好了：portals 是周围的传送门。接下来每帧 trySpawn 里等区块、找门 */
  arrive(portals: Pos[]): void {
    this.entities.orbs = this.arrivedOrbs
    this.knownPortals = portals
    const a = this.arrival
    this.landed = null
    if (a?.kind === 'portal') {
      this.gate = new PortalArrival(this.arrivalWorld, this.terrain.dimension, a.entry, portals)
      const [x, y, z] = this.gate.where
      this.teleport(x + 0.5, y, z + 0.5)
    }
    this.travelling = false
  }

  /** 没走成（旧的维度没存上）：留在原地 */
  stay(): void {
    this.travelling = false
    this.arrival = null
    this.landNear = null
    this.spawned = true
    this.portal.cooldown = this.portal.delay
    this.onMessage?.('这边的世界没存上，先不过去', 'chat')
  }

  /** 过去以后的坐标附近要加载哪些传送门（读原版存档的区域文件用） */
  get searchAround(): [x: number, z: number, radius: number] {
    const to = this.terrain.dimension
    const a = this.arrival
    const [x, z] = a?.kind === 'portal' ? scaled(a.entry.x, a.entry.z, to === 'nether') : [0, 0]
    return [x, z, a?.kind === 'portal' ? searchRadius(to === 'nether') : 0]
  }

  private tryArrive(): boolean {
    const a = this.arrival!
    if (a.kind === 'spawn') {
      this.arrival = null
      this.goToSpawn()
      return false
    }
    if (a.kind === 'near') {
      this.arrival = null
      const { x, z } = this.landNear!
      this.teleport(x + 0.5, this.player.pos.y, z + 0.5)
      return false
    }
    if (a.kind === 'gateway') {
      // 先过去，那边的区块才会加载
      this.teleport(a.exit[0] + 0.5, a.exit[1], a.exit[2] + 0.5)
      const out = this.dragons.exit(a.exit, a.exact)
      if (!out) return false
      this.teleport(out.x, out.y, out.z)
      this.player.velocity = this.momentum
      this.portal.cooldown = this.portal.delay
      if (a.pearl && this.mode === 'survival') this.vitals.hurt('ender_pearl', 5)
    } else if (a.kind === 'at') {
      this.teleport(a.x, a.y, a.z)
      if (!this.terrain.getChunk(Math.floor(a.x), Math.floor(a.z))?.light) return false
      if (a.platform && !this.layPlatform()) return false
      if (a.yaw !== undefined) this.head.rotation.y = ((180 - a.yaw) * Math.PI) / 180
      this.player.velocity = this.momentum
      this.portal.cooldown = this.portal.delay
    } else {
      const p = this.player
      if (!this.landed) {
        const r = this.gate!.finish(p.body)
        if (!r) return false
        this.landed = r
        // 原版的 yaw 顺时针增加，我们的逆时针；速度跟着转
        if (r.turn) {
          this.head.rotation.y -= Math.PI / 2
          this.momentum = { x: -this.momentum.z, y: this.momentum.y, z: this.momentum.x }
        }
      }
      const { x, y, z } = this.landed.pos
      this.teleport(x, y, z)
      if (!this.terrain.getChunk(Math.floor(x), Math.floor(z))?.light) return false
      p.velocity = this.momentum
      this.portal.cooldown = this.portal.delay
    }
    this.arrival = this.gate = this.landed = null
    this.vitals.fallDistance = 0
    this.releaseTravelers()
    return true
  }

  private readonly arrivalWorld: ArrivalWorld = ((c: Control): ArrivalWorld => ({
    get: (x, y, z) => c.terrain.getBlock(x, y, z),
    get minY() {
      return c.terrain.portalWorld.minY
    },
    get maxY() {
      return c.terrain.portalWorld.maxY
    },
    loaded: (cx, cz) => c.terrain.chunks.has(`${cx},${cz}`),
    put: (x, y, z, s) => c.terrain.updateBlock(x, y, z, s, false),
    fill: (cells, s) => c.terrain.fillPortal(cells, s),
    boxes: (r) => c.boxesIn(r)
  }))(this)

  /** 这个范围里方块的碰撞箱 */
  private *boxesIn(r: Box): Generator<Box> {
    for (let x = Math.floor(r[0]); x <= Math.floor(r[3]); x++)
      for (let y = Math.floor(r[1]) - 1; y <= Math.floor(r[4]); y++)
        for (let z = Math.floor(r[2]); z <= Math.floor(r[5]); z++) for (const b of this.world.shape(x, y, z)) yield [x + b.minX, y + b.minY, z + b.minZ, x + b.maxX, y + b.maxY, z + b.maxZ]
  }

  private timerOf(e: object): PortalTimer {
    let t = this.timers.get(e)
    if (!t) this.timers.set(e, (t = new PortalTimer(PORTAL_COOLDOWN.other)))
    return t
  }

  // ---------------------------------------------------------------- 末地（v34，规则在 terrain/endPortal.ts）

  /** 这一 tick 掉进了末地传送门的：玩家、生物、掉落物 */
  private readonly falling = new Set<object>()

  private fallThrough(walker: object): void {
    const t = walker instanceof PortalTimer ? walker : this.timerOf(walker)
    if (t.cooldown === 0) this.falling.add(walker)
    t.cooldown = t.delay
  }

  /** 掉进末地传送门的马上走，不用等（原版 EndPortalBlock 的 getPortalTransitionTime 是 0） */
  private tickEndPortals(): void {
    if (!this.falling.size) return
    const gone = new Set(this.falling)
    this.falling.clear()
    const to: Dimension = this.terrain.dimension === 'end' ? 'overworld' : 'end'
    if (gone.has(this.portal) && !this.riding && !this.vitals.dead && !this.sleeping) this.changeDimension(to, to === 'end' ? END_ARRIVAL : { kind: 'spawn' })
    if (!this.terrain.world) return
    const entry = (p: Vec3): Entry & { by: 'end' } => ({ x: p.x, y: p.y, z: p.z, axis: 'x', rel: { x: 0, y: 0, z: 0 }, by: 'end' })
    for (const m of this.entities.mobs) {
      if (!gone.has(m) || m.riding || m.dead || this.travelers.length >= 256 || !this.mayCross(`minecraft:${m.kind}`, to)) continue
      this.travelers.push({ ...entry(m.pos), to, mob: m.toJSON() })
      this.entities.take(m)
    }
    for (const d of this.drops) {
      if (!gone.has(d) || !this.mayCross('minecraft:item', to)) continue
      this.itemTravelers.push({ ...entry(d.pos), to, item: d })
      this.drops = this.drops.filter((o) => o !== d)
    }
  }

  /** 铺出生平台；区块还没好返回 false */
  private layPlatform(): boolean {
    for (const [x, z] of [[98, -2], [102, -2], [98, 2], [102, 2]]) if (!this.terrain.getChunk(x, z)?.light) return false
    for (const [x, y, z, s] of platform((x, y, z) => this.terrain.getBlock(x, y, z))) {
      const old = this.terrain.getBlock(x, y, z)
      if (old !== null && old !== BlockType.air) void this.dropLoot(x, y, z, old)
      this.terrain.updateBlock(x, y, z, s)
    }
    return true
  }

  // ---------------------------------------------------------------- 折跃门、末影龙（v35，规则在 control/dragons.ts）

  /** 等这一 tick 跑完再走 */
  private warping: { exit: Cell; exact: boolean; pearl: boolean } | null = null

  /** 玩家走折跃门：同一个维度里，等那边的区块加载好再出来 */
  private warp(w: { exit: Cell; exact: boolean; pearl: boolean }): void {
    this.warping = null
    if (!this.spawned || this.vitals.dead || this.travelling || this.arrival || this.leaving || this.terrain.dimension !== 'end') return
    if (this.sleeping) this.stopSleeping()
    this.leaveCart()
    this.using = null
    this.mining = null
    this.hook = null
    this.target = this.mobTarget = this.cartTarget = this.ballTarget = this.dragonTarget = null
    this.momentum = { ...this.player.velocity }
    this.arrival = { kind: 'gateway', ...w }
    this.destination = 'end'
    this.spawned = false
  }

  /** 走进了 (x, y, z) 的折跃门：玩家、生物、掉落物 */
  private throughGate(walker: object, x: number, y: number, z: number): void {
    const t = walker instanceof PortalTimer ? walker : this.timerOf(walker)
    const wait = t.cooldown > 0
    t.cooldown = t.delay
    if (wait) return
    if (t === this.portal) {
      if (!this.riding && !this.vitals.dead && !this.sleeping) this.dragons.enter(x, y, z, (exit, exact) => (this.warping = { exit, exact, pearl: false }))
      return
    }
    this.dragons.enter(x, y, z, (exit, exact) => {
      const at = (p: Vec3) => ({ x: p.x, y: p.y, z: p.z, axis: 'x' as const, rel: { x: 0, y: 0, z: 0 }, by: 'gateway' as const, exit, exact, to: 'end' as const })
      if (walker instanceof ItemEntity) {
        if (!this.drops.includes(walker)) return
        this.itemTravelers.push({ ...at(walker.pos), item: walker })
        this.drops = this.drops.filter((d) => d !== walker)
      } else {
        const m = walker as Mob
        if (m.dead || m.riding || this.travelers.length >= 256 || !this.entities.mobs.includes(m)) return
        this.travelers.push({ ...at(m.pos), mob: m.toJSON() })
        this.entities.take(m)
      }
      this.releaseTravelers()
    })
  }

  /** 珍珠飞进折跃门：人跟着过去，摔 5 点（原版是珍珠先过去、落地了人再过去，结果一样） */
  private pearlsThroughGates(): void {
    if (this.terrain.dimension !== 'end') return
    for (const t of this.entities.thrown) {
      if (t.kind !== 'ender_pearl' || t.removed || !t.owner || t.owner !== this.playerTargetCache) continue
      const at = this.dragons.gateBetween(t.prevPos, t.pos)
      if (!at) continue
      t.removed = true
      this.dragons.enter(...at, (exit, exact) => (this.warping = { exit, exact, pearl: true }))
    }
  }

  /**
   * 打龙、打水晶（原版 Player.attack 对着 EnderDragonPart、EndCrystal）：
   * 冷却、锋利照算，但是不会暴击（暴击只认“活物”，龙的一块不算），也不会往后退
   */
  private attackDragon(o: DragonPart | Crystal): void {
    const p = this.player
    const w = this.weapon
    const h = attackStrength(this.attackTicker, w.speed)
    const victim = o instanceof Crystal ? 'end_crystal' : 'ender_dragon'
    const ctx: EnchantContext = { damage: 'player_attack', direct: true, victim, attacker: 'player', directAttacker: 'player' }
    const a = attackDamage(w.damage, h, { falling: false, onGround: p.onGround, inWater: p.inWater, sprinting: p.sprinting, blind: false })
    a.damage += (enchantDamage(this.held, w.damage, ctx) - w.damage) * h
    if (this.scripts?.listens('attack')) {
      const e = this.scripts.emit('attack', { target: { type: `minecraft:${victim}`, ...o.pos, health: o instanceof Crystal ? 0 : o.dragon.vitals.health }, item: this.heldInfo(), damage: a.damage })
      if (e.cancelled) return
      a.damage = Number(e.damage) || 0
    }
    this.attackTicker = 0
    if (a.damage <= 0) return
    if (o instanceof Crystal) return void this.dragons.hitCrystal(o, { byPlayer: true })
    if (!o.hurt('player_attack', a.damage, { byPlayer: true, from: p.pos })) return
    if (a.sprintKnockback) {
      p.velocity.x *= 0.6
      p.velocity.z *= 0.6
      p.sprinting = false
    }
    this.vitals.causeExhaustion(0.1)
    const held = this.held
    if (held && this.mode === 'survival' && !damageOnAttack(held)) this.inventory.slots[this.slot] = null
  }

  /** 龙蛋碰一下就挪到别处（原版 DragonEggBlock.teleport）：左右 15 格、上下 7 格里随便试一千次，找到空的就去 */
  private moveEgg(x: number, y: number, z: number, s: number): void {
    const near = (n: number) => Math.floor(Math.random() * n) - Math.floor(Math.random() * n)
    for (let i = 0; i < 1000; i++) {
      const [a, b, c] = [x + near(16), y + near(8), z + near(16)]
      if (this.terrain.getBlock(a, b, c) !== BlockType.air) continue
      this.setAndUpdate(a, b, c, s)
      this.setAndUpdate(x, y, z, BlockType.air)
      for (let k = 0; k < 64; k++) {
        const t = Math.random()
        const r = () => Math.random() - 0.5
        this.onSwirl?.(a + (x - a) * t + r() + 0.5, b + (y - b) * t + Math.random(), c + (z - c) * t + r() + 0.5, 0xb35cff)
      }
      return
    }
  }

  /** 给 mod 脚本的末影龙（v35） */
  private dragonHandle(d: Dragon): MobHandle {
    const alive = () => !d.dead && !d.removed && this.dragons.list.includes(d)
    return Object.freeze({
      type: 'minecraft:ender_dragon',
      get x() {
        return d.pos.x
      },
      get y() {
        return d.pos.y
      },
      get z() {
        return d.pos.z
      },
      get health() {
        return d.vitals.health
      },
      get maxHealth() {
        return d.vitals.maxHealth
      },
      baby: false,
      size: null,
      holding: null,
      get hunting() {
        return d.phase.name === 'strafing' || d.phase.name === 'charging'
      },
      get removed() {
        return !alive()
      },
      provoke: () => {
        const p = this.mobWorld().player
        if (!alive() || !p?.targetable || d.phase.name === 'dying') return false
        d.strafe(null, p)
        return true
      },
      calm: () => {
        if (alive() && d.phase.name !== 'dying') d.setPhase('holding')
      },
      hurt: (n: number) => alive() && d.hurt('head', 'player_attack', n, { byPlayer: true }),
      setVelocity: (x: number, y: number, z: number) => {
        if ([x, y, z].every(Number.isFinite)) d.velocity = { x, y, z }
      },
      remove: () => {
        if (alive()) d.removed = true
      }
    })
  }

  /** 眼睛放进框架；一圈都齐了就开门 */
  private useEye(t: { x: number; y: number; z: number }): boolean {
    const s = this.terrain.getBlock(t.x, t.y, t.z)
    if (this.held?.item !== ENDER_EYE || !emptyFrame(s) || this.useDelay > 0) return false
    this.useDelay = 4
    this.terrain.updateBlock(t.x, t.y, t.z, withEye(s!))
    if (this.mode === 'survival') this.inventory.take(this.slot, 1)
    for (let i = 0; i < 16; i++) this.onPuff?.(t.x + (5 + Math.random() * 6) / 16, t.y + 13 / 16, t.z + (5 + Math.random() * 6) / 16, 'smoke')
    const cells = complete((x, y, z) => this.terrain.getBlock(x, y, z), t.x, t.y, t.z)
    if (!cells) return true
    const [x, y, z] = cells[4]
    if (this.scripts?.listens('endPortal') && this.scripts.emit('endPortal', { x, y, z }).cancelled) return true
    for (const [x, y, z, s] of cells) this.terrain.updateBlock(x, y, z, s, false)
    return true
  }

  /** 正在问 Worker 要塞在哪 */
  private seeking = false

  /** 扔末影之眼（原版 EnderEyeItem.use）：往最近的要塞飞。对着框架不扔；这个维度没有要塞就什么都不发生 */
  private throwEye(): boolean {
    if (this.held?.item !== ENDER_EYE) return false
    const t = this.target
    const s = t && this.terrain.getBlock(t.x, t.y, t.z)
    if (this.useDelay > 0 || this.seeking || (s !== null && NAME_BY_STATE[s] === 'minecraft:end_portal_frame')) return true
    this.useDelay = 4
    this.seeking = true
    const p = this.player.pos
    void this.terrain
      .locate(p.x, p.z, EYE_TARGETS)
      .then((at) => {
        if (!at || this.held?.item !== ENDER_EYE || !this.spawned || this.vitals.dead) return
        const to = { x: at.x, y: 0, z: at.z }
        if (this.scripts?.listens('enderEye')) {
          const e = this.scripts.emit('enderEye', { ...to, structure: at.id })
          if (e.cancelled) return
          Object.assign(to, { x: Number(e.x) || 0, y: Number(e.y) || 0, z: Number(e.z) || 0 })
        }
        const { pos, body } = this.player
        const eye = new EnderEye(pos.x, pos.y + body.height / 2, pos.z)
        eye.aim(to)
        this.entities.eyes.push(eye)
        this.figure.swing()
        if (this.mode === 'survival') this.inventory.take(this.slot, 1)
      })
      .finally(() => (this.seeking = false))
    return true
  }

  private eyeDone(e: EnderEye): void {
    const { x, y, z } = e.pos
    if (e.done === 'drop') this.drops.push(new ItemEntity({ item: ENDER_EYE, count: 1 }, { x, y, z }, { x: Math.random() * 0.2 - 0.1, y: 0.2, z: Math.random() * 0.2 - 0.1 }))
    else for (let i = 0; i < 8; i++) this.onSwirl?.(x, y, z, 0x4fa58a, true)
  }

  /** 虫蛀的石头碎了：钻出来一只蠹虫（原版 InfestedBlock.spawnAfterBreak） */
  private hatch(x: number, y: number, z: number): void {
    if (this.difficulty === 'peaceful') return
    this.entities.mobs.push(createMob('silverfish', x + 0.5, y, z + 0.5))
    for (let i = 0; i < 6; i++) this.onPuff?.(x + Math.random(), y + Math.random() * 0.5, z + Math.random(), 'smoke')
  }

  /** 每 tick 开头：站够时间的就走 */
  private tickPortals(): void {
    this.tickEndPortals()
    const p = this.player
    const to = otherSide(this.terrain.dimension)
    if (this.portal.tick(this.mode === 'creative' ? this.portalDelay.creative : this.portalDelay.survival, !this.riding && !this.vitals.dead && !this.sleeping) && to) {
      const entry = entryOf(this.terrain.portalWorld, this.portal.entry!, p.pos, p.body)
      if (entry) this.changeDimension(to, { kind: 'portal', entry })
    }
    for (const m of this.entities.mobs) {
      const t = this.timers.get(m)
      if (!t?.tick(0, !m.riding && !m.dead) || !to || !this.terrain.world || this.travelers.length >= 256) continue
      const entry = entryOf(this.terrain.portalWorld, t.entry!, m.pos, m.body.body)
      if (!entry || !this.mayCross(`minecraft:${m.kind}`, to)) continue
      this.travelers.push({ ...entry, to, mob: m.toJSON() })
      this.entities.take(m)
    }
    for (const d of this.drops) {
      const t = this.timers.get(d)
      if (!t?.tick(0) || !to || !this.terrain.world) continue
      const entry = entryOf(this.terrain.portalWorld, t.entry!, d.pos, { width: ItemEntity.SIZE, height: ItemEntity.SIZE }, false)
      if (!entry || !this.mayCross('minecraft:item', to)) continue
      this.itemTravelers.push({ ...entry, to, item: d })
      this.drops = this.drops.filter((o) => o !== d)
    }
    if (this.terrain.gameTick % 100 === 0) this.releaseTravelers()
  }

  private mayCross(entity: string, to: Dimension): boolean {
    return !this.scripts?.listens('dimension') || !this.scripts.emit('dimension', { entity, from: this.terrain.dimension, to }).cancelled
  }

  /** 从别的维度走过来的生物、掉落物：它们那扇门这边对应的门加载好了，就从里面出来 */
  private releaseTravelers(): void {
    const here = this.terrain.dimension
    if (![...this.travelers, ...this.itemTravelers].some((t) => t.to === here)) return
    const w = this.terrain.portalWorld
    // 拆掉了的不算；没加载的还不知道，留着
    const portals = [...this.knownPortals, ...this.terrain.ownPortals()].filter((p) => (w.get(...p) === null ? true : isPortal(w.get(...p))))
    const exit = (t: Entry & Pick<Traveler, 'by' | 'exit' | 'exact'>, body: { width: number; height: number }) => {
      if (t.by === 'end') return this.endExit()
      if (t.by === 'gateway') {
        const pos = this.dragons.exit(t.exit!, !!t.exact)
        return pos && { pos, turn: 0 }
      }
      const [x, z] = scaled(t.x, t.z, here === 'nether')
      const at = nearest(portals, x, Math.floor(t.y), z, searchRadius(here === 'nether'))
      const rect = at && this.terrain.getChunk(at[0], at[2])?.light ? rectangleAt(w, ...at) : null
      return rect && comeOut(this.arrivalWorld, rect, t, body)
    }
    this.travelers = this.travelers.filter((t) => {
      if (t.to !== here) return true
      const m = loadMob(t.mob)
      const out = exit(t, m.body.body)
      if (!out) return true
      const back = loadMob({ ...t.mob, ...out.pos, yaw: t.mob.yaw + out.turn })
      this.timerOf(back).cooldown = PORTAL_COOLDOWN.other
      this.entities.mobs.push(back)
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
      this.drops.push(t.item)
      return false
    })
  }

  /** 走末地传送门过来的生物、掉落物从哪出来：末地在平台上方，主世界在出生点（v34） */
  private endExit(): { pos: Vec3; turn: number } | null {
    if (this.terrain.dimension === 'end') return this.layPlatform() ? { pos: { x: END_SPAWN.x, y: END_SPAWN.y + 1, z: END_SPAWN.z }, turn: 0 } : null
    const { x, z } = this.spawnCenter
    const top = this.terrain.getChunk(x, z)?.light ? this.terrain.topSolidY(x, z) : null
    return top === null ? null : { pos: { x: x + 0.5, y: top + 1, z: z + 0.5 }, turn: 0 }
  }

  onMote: ((x: number, y: number, z: number, dx: number, dy: number, dz: number) => void) | null = null
  /** 传送门冒紫色的小点（原版 NetherPortalBlock.animateTick：每 tick 在周围随便看一千多格，碰到就冒 4 个） */
  private tickPortalFx(): void {
    if (!this.onMote) return
    const p = this.player.pos
    const r = () => Math.floor(Math.random() * 16) - Math.floor(Math.random() * 16)
    const [px, py, pz] = [Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)]
    for (let i = 0; i < 667; i++) {
      const [x, y, z] = [px + r(), py + r(), pz + r()]
      const s = this.terrain.getBlock(x, y, z)
      if (!isPortal(s)) continue
      for (let k = 0; k < 4; k++) {
        const side = (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.9)
        const flat = Math.random()
        const along = propOf(s!, 'axis') === 'x'
        this.onMote(x + (along ? flat : 0.5 + side), y + Math.random(), z + (along ? 0.5 + side : flat), along ? 0 : -side, (Math.random() - 0.5) * 0.5, along ? -side : 0)
      }
    }
  }

  /** 存档里的玩家（v8）：出生时直接回到这里 */
  resume: PlayerSave | null = null
  /** 没有存档的玩家时，在这一点附近找地方出生（v8：原版存档的出生点；生成的世界是原点） */
  spawnCenter = { x: 0, z: 0 }

  /** 存档用（v8）：玩家现在的位置、朝向、是否在飞 */
  get saveState(): PlayerSave {
    const p = this.player.pos
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: this.head.rotation.y,
      pitch: this.head.rotation.x,
      flying: this.player.flying,
      vitals: this.vitals.toJSON(),
      xp: this.xp.toJSON(),
      enchantSeed: this.enchantSeed,
      // v13：重生点、正在睡的床
      ...(this.respawnPoint ? { spawn: this.respawnPoint } : {}),
      ...(this.sleeping ? { sleeping: this.sleeping.head } : {}),
      ...(this.portal.cooldown ? { portalCooldown: this.portal.cooldown } : {}),
      ...(this.riding ? { riding: true } : {}),
      ...(this.player.gliding ? { gliding: true } : {}),
      ...(this.enderChest.items.some(Boolean) ? { enderChest: this.enderChest.items } : {})
    }
  }

  // ---------------------------------------------------------------- 每帧

  update = (dt: number) => {
    if (!this.spawned) {
      this.spawned = this.trySpawn()
      this.render(1)
      return
    }
    // 卡顿太久（切到别的标签页再回来）就不补了，最多补 5 个 tick
    this.acc = Math.min(this.acc + dt, PHYSICS.TICK * 5)
    while (this.acc >= PHYSICS.TICK) {
      this.acc -= PHYSICS.TICK
      this.tick()
      if (this.leaving) this.leave(this.leaving.to, this.leaving.how)
      if (this.warping) this.warp(this.warping)
      if (!this.spawned) return this.render(1) // 走了、或者重生去了
    }
    this.render(this.acc / PHYSICS.TICK)
    this.updateTarget()
  }

  /** 一个 tick：物理 + 镜头的平滑量 */
  private tick() {
    const p = this.player
    const v = this.vitals
    // v13：睡觉（原版 ServerLevel.tick 开头跳过夜晚，Player.tick 开头数 sleepCounter、天亮了醒来，LivingEntity.tick 床没了就醒）
    this.tickSleep()
    this.tickPortals()
    // v10.4：移动 + 摔落、溺水、着火、饥饿（player/living.ts）
    if (this.rideBack > 0) this.sitBack()
    if (this.riding && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && !this.sleeping) this.leaveCart()
    if (this.flight.waits(p)) p.prevPos = { ...p.pos } // v36
    else {
      livingTick(p, v, this.readInput(), this.world)
      this.flight.fly(this.flyer)
    }
    this.steerCart()
    if (v.dead && !this.deathHandled) this.die()
    // v11：攻击冷却；换了手上的东西重新开始（原版 Player.tick 里比较主手物品）
    this.attackTicker++
    if (this.held?.item !== this.lastHeld) {
      this.lastHeld = this.held?.item
      this.attackTicker = 0
    }
    this.dragons.tick() // v35
    this.entities.tick()
    this.flight.tick() // v36：烟花推人是在人动完以后
    this.frames.tick()
    this.pearlsThroughGates()
    this.sit()
    this.touchBlocks()
    this.tickPortalFx()
    this.terrain.tick()
    // v16：mod 脚本的 tick 事件、随机刻
    this.scripts?.tick()
    // v10：挖方块、地上的物品
    if (this.mode === 'survival' && !v.dead && !this.sleeping) this.tickMining()
    if (!this.sleeping) this.tickUsing()
    this.updateArmor()
    this.tickHook()
    for (const t of this.entities.tnts) this.onPuff?.(t.pos.x, t.pos.y + 1, t.pos.z, 'smoke')
    this.tickSwirls()
    this.figure.tick(p.prevPos, p.pos, 180 - (this.head.rotation.y * 180) / Math.PI, (-this.head.rotation.x * 180) / Math.PI, p.flying, p.riding)
    this.figure.flap(p.gliding, p.pose === 'crouching', p.velocity) // v36
    this.pickUpArrows()
    this.pickUpXp()
    this.tickDrops()
    if (!p.sprinting) this.sprintByDoubleTap = false // 撞墙停下后，要重新双击才能再跑

    this.prevEye = this.eye
    this.eye += (p.body.eye - this.eye) * 0.5

    // 视野：飞行 ×1.1；移动速度属性 / 0.1 → (h + 1) / 2，疾跑时 (1.3 + 1) / 2 = 1.15
    let fov = p.flying ? 1.1 : 1
    fov *= (p.speedAttribute / PHYSICS.WALK_SPEED + 1) / 2
    // v12：拉弓时视野变窄（原版 getFieldOfViewModifier：1 - min(拉的 tick / 20, 1)² × 0.15）
    if (this.using?.kind === 'bow') fov *= bowFov(this.using.ticks!)
    const sick = v.effects.get('nausea')
    this.prevSpin = this.spin
    // v28：站在传送门里也会，还更快（原版 LocalPlayer.handleConfusionTransitionEffect）
    this.spin = Math.min(1, Math.max(0, this.spin + (this.portal.inside ? 0.0125 : sick && (sick.duration === -1 || sick.duration > 60) ? 0.0066666667 : -0.05)))
    this.prevFovMod = this.fovMod
    this.fovMod += (fov - this.fovMod) * 0.5
  }

  /** 眼睛怎么样（v26，sky 用）：夜视快没了会一闪一闪（原版 getNightVisionScale）；失明、黑暗 */
  get sight(): Sight {
    const fx = this.vitals.effects
    if (!fx.size) return NO_SIGHT
    const nv = fx.get('night_vision')
    const left = nv ? (nv.duration === -1 ? Infinity : nv.duration - this.partialTick) : 0
    const nightVision = !nv ? (fx.has('conduit_power') && this.player.underWater ? 1 : 0) : left > 200 ? 1 : 0.7 + Math.sin(left * Math.PI * 0.2) * 0.3
    const b = fx.get('blindness') ?? fx.get('darkness')
    if (!b) return { nightVision, blind: null }
    const near = fx.has('blindness')
    return { nightVision, blind: { distance: near ? 5 : 15, factor: b.duration === -1 ? 1 : Math.min(1, b.duration / 20), start: near ? 0.25 : 0.75 } }
  }

  /** 反胃：画面扭来扭去（v26，原版 spinningEffectIntensity：慢慢变强，快结束时很快变弱） */
  private spin = 0
  private prevSpin = 0
  /** 传送门的紫色盖住多少屏幕（v28，原版 Gui.renderPortalOverlay）；反胃的时候不盖 */
  get portalVeil(): number {
    const f = this.prevSpin + (this.spin - this.prevSpin) * this.partialTick
    if (f <= 0 || this.vitals.effects.has('nausea')) return 0
    return f < 1 ? f ** 4 * 0.8 + 0.2 : 1
  }
  private spun = false

  /** 把插值后的位置、朝向、摇晃、视野放到相机上。t = 0..1，表示在两个 tick 之间的位置 */
  private render(t: number) {
    const p = this.player
    const lerp = (a: number, b: number) => a + (b - a) * t
    const eye = lerp(this.prevEye, this.eye)
    this.camera.position.set(lerp(p.prevPos.x, p.pos.x), lerp(p.prevPos.y, p.pos.y) + eye, lerp(p.prevPos.z, p.pos.z))
    this.camera.quaternion.copy(this.head.quaternion)
    // v13：躺在床上（原版 Camera.setup）：朝着床脚的方向平视（床的朝向 − 180°），再往上抬 0.3
    if (this.sleeping) {
      const y = (180 - (FACING_YROT[this.sleeping.facing] - 180)) * (Math.PI / 180)
      this.camera.quaternion.setFromEuler(new THREE.Euler(0, y, 0, 'YXZ'))
      this.camera.position.y += 0.3
      return
    }

    // v33：第三人称（原版 Camera.setup）：往后退 4 格，撞着墙就停；从前面看是转过身来
    if (this.perspective && !this.sleeping) {
      if (this.perspective === 2) this.camera.quaternion.setFromEuler(new THREE.Euler(-this.head.rotation.x, this.head.rotation.y + Math.PI, 0, 'YXZ'))
      this.camera.position.addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(this.camera.quaternion), this.cameraRoom())
    }

    // 视角摇晃（原版 GameRenderer.bobView）：随走过的距离左右晃、上下颠，幅度是 bob
    if (this.bobbing) {
      const g = p.walkDist - p.prevWalkDist
      const h = -(p.walkDist + g * t) * Math.PI
      const i = lerp(p.prevBob, p.bob)
      const deg = Math.PI / 180
      this.camera.rotateX(-Math.abs(Math.cos(h - 0.2) * i) * 5 * deg)
      this.camera.rotateZ(-Math.sin(h) * i * 3 * deg)
      this.camera.translateX(-Math.sin(h) * i * 0.5)
      this.camera.translateY(Math.abs(Math.cos(h) * i))
    }

    // v10.4：受伤时镜头歪一下（原版 GameRenderer.bobHurt：f = sin(((受伤动画 - t) / 10)⁴ × π)，绕视线转 -14° × f）
    const ht = this.vitals.hurtTime
    if (ht > 0 && !this.vitals.dead) {
      const g = Math.max(0, ht - t) / 10
      this.camera.rotateZ((-Math.sin(g * g * g * g * Math.PI) * 14 * Math.PI) / 180)
    }
    // 死了：镜头往一边倒（原版死亡时整个人倒下）
    if (this.vitals.dead) this.camera.rotateZ((-80 * Math.PI) / 180)

    // 视野：疾跑时变宽；眼睛在水下时变窄（原版 ×6/7）
    let fov = BASE_FOV * lerp(this.prevFovMod, this.fovMod)
    if (p.underWater) fov *= 6 / 7
    const spin = lerp(this.prevSpin, this.spin)
    if (Math.abs(this.camera.fov - fov) > 1e-3 || spin > 0 || this.spun) {
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
      this.spun = spin > 0
      if (spin > 0) {
        // 原版 GameRenderer.renderLevel：绕斜着的轴转过去、横着压扁一点、再转回来
        const g = 5 / (spin * spin + 5) - spin * 0.04
        const axis = new THREE.Vector3(0, Math.SQRT1_2, Math.SQRT1_2)
        const a = ((this.vitals.tickCount + t) * (this.vitals.effects.has('nausea') ? 7 : 20) * Math.PI) / 180
        this.camera.projectionMatrix
          .multiply(new THREE.Matrix4().makeRotationAxis(axis, a))
          .multiply(new THREE.Matrix4().makeScale(1 / (g * g), 1, 1))
          .multiply(new THREE.Matrix4().makeRotationAxis(axis, -a))
        this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert()
      }
    }
  }

  /** v33：锻造台做好了一件（ui 调） */
  smithed(x: number, y: number, z: number, used: (ItemStack | null)[], result: ItemStack): void {
    if (this.scripts?.listens('smith')) this.scripts.emit('smith', { x, y, z, items: used.map((st) => itemInfo(st && { ...st, count: 1 })), result: itemInfo(result)! })
  }

  /** 镜头能退多远（原版 Camera.getMaxZoom）：镜头四周 0.1 格的八个角都不能进墙里 */
  private cameraRoom(): number {
    const from = this.camera.position
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(this.camera.quaternion)
    let room = 4
    for (let i = 0; i < 8; i++) {
      const [x, y, z] = [0, 1, 2].map((b) => ((i >> b) & 1 ? 0.1 : -0.1))
      const a = { x: from.x + x, y: from.y + y, z: from.z + z }
      const hit = clipBlocks(this.world.shape, a, { x: a.x + back.x * room, y: a.y + back.y * room, z: a.z + back.z * room })
      if (hit) room = Math.min(room, Math.hypot(hit.x - from.x, hit.y - from.y, hit.z - from.z))
    }
    return room
  }

  /** 射线从眼睛出发（不带摇晃），方向是头的朝向 */
  private updateTarget() {
    if (this.sleeping) {
      this.target = null
      this.mobTarget = null
      this.cartTarget = null
      this.ballTarget = null
      this.dragonTarget = null
      this.frameTarget = null
      this.terrain.highlight.hide()
      return
    }
    const p = this.player
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.head.quaternion)
    const t = this.acc / PHYSICS.TICK
    const ox = p.prevPos.x + (p.pos.x - p.prevPos.x) * t
    const oy = p.prevPos.y + (p.pos.y - p.prevPos.y) * t + this.prevEye + (this.eye - this.prevEye) * t
    const oz = p.prevPos.z + (p.pos.z - p.prevPos.z) * t
    this.target = raycast(ox, oy, oz, dir.x, dir.y, dir.z, this.reach, (x, y, z) => {
      const b = this.terrain.getBlock(x, y, z)
      return b !== null && b !== BlockType.air && !isPureFluid(b) && outline(b)
    })
    // 射线打在面上的那一点（v9：放台阶、楼梯、门时要知道点在面上哪个位置）
    if (this.target) this.hit = [ox + dir.x * this.target.distance, oy + dir.y * this.target.distance, oz + dir.z * this.target.distance]
    // v11：动物比方块近就选动物（攻击距离 3，创造模式 5；原版 entity_interaction_range）
    const reach = Math.min(this.mode === 'creative' ? 5 : 3, this.target?.distance ?? Infinity)
    const mob = this.entities.pick({ x: ox, y: oy, z: oz }, dir, reach)
    // v25：矿车也一样；自己坐着的那辆点不到
    const cart = this.entities.pickCart({ x: ox, y: oy, z: oz }, dir, reach, this.player)
    this.mobTarget = mob && !(cart && cart.dist < mob.dist) ? mob.mob : null
    this.cartTarget = this.mobTarget ? null : (cart?.cart ?? null)
    // v30：大火球
    const near = (this.mobTarget ? mob?.dist : cart?.dist) ?? Infinity
    const ball = this.projectiles.pick({ x: ox, y: oy, z: oz }, dir, Math.min(reach, near))
    this.ballTarget = ball?.ball ?? null
    if (ball) this.mobTarget = this.cartTarget = null
    // v35：龙的一块、水晶
    const big = this.dragons.pick({ x: ox, y: oy, z: oz }, dir, Math.min(reach, ball?.dist ?? near))
    this.dragonTarget = big?.what ?? null
    if (big) this.mobTarget = this.cartTarget = this.ballTarget = null
    // v36：展示框：贴在墙上，比墙近一点点
    const taken = this.mobTarget || this.cartTarget || this.ballTarget || this.dragonTarget
    this.frameTarget = taken ? null : (this.frames.pick({ x: ox, y: oy, z: oz }, dir, reach)?.what ?? null)
    if (taken || this.frameTarget) this.target = null
    if (this.target) {
      const { x, y, z } = this.target
      this.terrain.highlight.show(x, y, z, outline(this.terrain.getBlock(x, y, z) ?? 0))
    }
    else this.terrain.highlight.hide()
  }

  // ---------------------------------------------------------------- 打动物（v11）

  /** 攻击冷却的进度 0..1（原版 getAttackStrengthScale(0.5)；HUD 准星下面的小条用） */
  get attackStrength(): number {
    return attackStrength(this.attackTicker, this.weapon.speed)
  }

  /** 手上的东西的攻击力和攻击速度；v26：加上力量、虚弱、急迫、挖掘疲劳 */
  private get weapon(): { damage: number; speed: number } {
    const w = weaponStats(this.held?.item)
    const mods = this.vitals.effectMods
    if (!mods.length) return w
    return { damage: Math.max(0, Math.fround(attributeValue(mods, 'attack_damage', w.damage))), speed: Math.max(0, attributeValue(mods, 'attack_speed', w.speed)) }
  }

  /**
   * 左键打（原版 Player.attack，数的部分在 entity/combat.ts）：
   * 打中了：疾跑一击多一级击退然后停止疾跑；加 0.1 消耗度；剑掉 1 点耐久，别的工具掉 2 点
   */
  private attack(m: Mob): void {
    const p = this.player
    const w = this.weapon
    const h = attackStrength(this.attackTicker, w.speed)
    const ctx = (victim: string): EnchantContext => ({ damage: 'player_attack', direct: true, victim, attacker: 'player', directAttacker: 'player' })
    const a = attackDamage(w.damage, h, {
      falling: this.vitals.fallDistance > 0,
      onGround: p.onGround,
      inWater: p.inWater,
      sprinting: p.sprinting,
      blind: this.vitals.effects.has('blindness')
    })
    // 横扫（v19，原版 Player.attack 的 flag3）：拿着剑、冷却好了、站在地上没怎么动、不是暴击也不是疾跑一击
    const moved = Math.hypot(p.pos.x - p.prevPos.x, p.pos.z - p.prevPos.z)
    const sweep = h > 0.9 && !a.crit && !a.sprintKnockback && p.onGround && moved < p.speedAttribute * 2.5 && !!this.held?.item.endsWith('_sword')
    const swing = a.damage
    // v19：锋利这些：加的那部分只乘冷却进度，不算暴击
    a.damage += (enchantDamage(this.held, w.damage, ctx(m.kind)) - w.damage) * h
    // v16：mod 脚本的 attack 事件：能改伤害（e.damage），cancel 就当没打（攻击冷却也不重置）
    if (this.scripts?.listens('attack')) {
      const mp = m.body.pos
      const e = this.scripts.emit('attack', { target: { type: `minecraft:${m.kind}`, x: mp.x, y: mp.y, z: mp.z, health: m.vitals.health }, item: this.heldInfo(), damage: a.damage })
      if (e.cancelled) return
      a.damage = Number(e.damage) || 0
    }
    this.attackTicker = 0
    if (a.damage <= 0) return
    const yaw = Math.PI - this.head.rotation.y // 原版 yRot（弧度）
    const knock = enchantKnockback(this.held, ctx(m.kind)) + (a.sprintKnockback ? 1 : 0)
    m.hitWith = { weapon: this.held && { ...this.held }, melee: true }
    if (!m.hurtByPlayerAttack(a.damage, p.pos, knock, yaw)) return
    this.afterAttack(postAttack(this.equipment, 'attacker', ctx(m.kind)), m)
    if (sweep) this.sweepAttack(m, swing, h, yaw, ctx)
    if (knock > 0) {
      p.velocity.x *= 0.6
      p.velocity.z *= 0.6
      p.sprinting = false
    }
    this.vitals.causeExhaustion(0.1)
    const held = this.held
    if (held && this.mode === 'survival' && !damageOnAttack(held)) this.inventory.slots[this.slot] = null
  }

  /**
   * 横扫（v19）：打中的那只旁边 1 格、离玩家 3 格以内的也挨一下：1 点 + 横扫之刃的比例 × 这一下的伤害，击退 0.4
   */
  private sweepAttack(first: Mob, damage: number, h: number, yaw: number, ctx: (v: string) => EnchantContext): void {
    const p = this.player.pos
    const b = first.body.body
    const box = AABB.body(first.pos, b.width, b.height)
    const near = new AABB(box.minX - 1, box.minY - 0.25, box.minZ - 1, box.maxX + 1, box.maxY + 0.25, box.maxZ + 1)
    const base = 1 + attributeValue(this.enchantMods, 'sweeping_damage_ratio', 0) * damage
    for (const m of this.entities.mobs) {
      if (m === first || m.dead || !near.intersects(AABB.body(m.pos, m.body.body.width, m.body.body.height))) continue
      if ((m.pos.x - p.x) ** 2 + (m.pos.y - p.y) ** 2 + (m.pos.z - p.z) ** 2 >= 9) continue
      m.hitWith = { weapon: this.held && { ...this.held }, melee: true }
      if (m.hurtByPlayerAttack(enchantDamage(this.held, base, ctx(m.kind)) * h, p, 0.8, yaw)) this.afterAttack(postAttack(this.equipment, 'attacker', ctx(m.kind)), m)
    }
    this.onSweep?.(p.x - Math.sin(this.head.rotation.y), p.y + 0.9, p.z - Math.cos(this.head.rotation.y))
  }

  /** 横扫的刀光（v19，game.ts 画） */
  onSweep: ((x: number, y: number, z: number) => void) | null = null

  /** 打中以后附魔做的事（v19）：m 是打中的 / 打人的那只 */
  private afterAttack(list: PostAttack[], m: Mob): void {
    for (const e of list) {
      if (e.on === 'item') {
        // 荆棘：那件盔甲掉耐久
        const i = (['feet', 'legs', 'chest', 'head'] as Slot[]).indexOf(e.slot)
        const st = i >= 0 ? this.inventory.armor[i] : this.held
        if (!st || this.mode !== 'survival' || wear(st, e.amount)) continue
        if (i >= 0) this.inventory.armor[i] = null
        else this.inventory.slots[this.slot] = null
      } else if (e.do === 'ignite') m.vitals.ignite(e.seconds * 20)
      else if (e.do === 'effect') m.vitals.addEffect(e.id, e.amplifier, e.ticks)
      else m.hurtBy(e.type, e.amount, { from: this.player.pos, byPlayer: true })
    }
  }

  /** 右键动物：剪刀剪羊毛、桶挤牛奶（原版 Sheep / Cow.mobInteract）。做了什么返回 true */
  private interactMob(m: Mob): boolean {
    const held = this.held
    if (!held || m.dead) return false
    // v18：喂爱吃的：大的求爱，小的长大一点
    // v31：给猪灵金锭
    if (m instanceof Piglin && m.offer(this.mobWorld(), held)) {
      if (this.mode === 'survival') this.inventory.take(this.slot, 1)
      return true
    }
    if (m.likes(held.item) && m.feed(this.mobWorld())) {
      if (this.mode === 'survival') this.inventory.take(this.slot, 1)
      return true
    }
    // v20：打火石、火焰弹点苦力怕：它就在原地炸
    if (m instanceof Monster && m.kind === 'creeper' && /^minecraft:(flint_and_steel|fire_charge)$/.test(held.item)) {
      m.ignited = true
      this.useUpIgniter(held)
      return true
    }
    if (m.isBaby) return false
    if (held.item === 'minecraft:shears' && m.kind === 'sheep' && !m.sheared) {
      this.entities.shear(m)
      if (this.mode === 'survival' && !damageOnAttack(held, 1)) this.inventory.slots[this.slot] = null
      return true
    }
    if (held.item === 'minecraft:bucket' && m.kind === 'cow') {
      this.swapHeld('minecraft:milk_bucket')
      return true
    }
    return false
  }

  /** 动物看到的世界（v11）：方块、玩家在哪、手上拿着什么 */
  private mobWorld(): MobWorld {
    const p = this.player.pos
    return {
      ...this.world,
      minY: this.world.minY,
      player: {
        x: p.x,
        y: p.y,
        z: p.z,
        eyeY: p.y + this.eye,
        held: this.held?.item ?? null,
        alive: !this.vitals.dead,
        // v11.1：怪物只打生存模式的玩家；潜行时发现距离 × 0.8
        targetable: this.mode === 'survival' && !this.vitals.dead && this.difficulty !== 'peaceful',
        sneaking: this.player.pose === 'crouching',
        invisible: this.vitals.effects.has('invisibility'),
        armorPieces: this.inventory.armor.filter(Boolean).length,
        head: this.inventory.armor[3]?.item ?? null,
        width: this.player.body.width,
        height: this.player.body.height,
        // v27：末影人看他往哪看，女巫看他的血和效果
        look: this.lookDirection,
        health: this.vitals.health,
        velocity: this.player.velocity,
        hasEffect: (id) => this.vitals.effects.has(id),
        gold: this.inventory.armor.some((s) => !!s && SAFE_ARMOR.has(s.item)),
        knockbackResistance: this.knockbackResistance
      },
      // v31
      nearMobs: (box) => this.entities.mobs.filter((m) => !m.dead && box.intersects(AABB.body(m.pos, m.body.body.width, m.body.body.height))),
      items: (box) => this.drops.filter((d) => !d.removed && box.intersects(d.box)),
      piglinSafe: this.terrain.dimension === 'nether',
      gameTime: this.terrain.gameTick,
      toss: (st, from, v) => void this.drops.push(new ItemEntity(st, from, v, 10)),
      spill: (st, at) => void this.drops.push(new ItemEntity(st, at, { x: Math.random() * 0.2 - 0.1, y: 0.2, z: Math.random() * 0.2 - 0.1 }, 10)),
      barter: (m) => this.barter(m),
      hostile: this.hostileWorld(),
      griefing: this.mobGriefing,
      crowded: (box, except) =>
        this.entities.mobs.some((m) => m !== except && !m.dead && box.intersects(AABB.body(m.pos, m.body.body.width, m.body.body.height))) || this.entities.carts.some((c) => !c.removed && box.intersects(c.box)),
      love: { mate: (m) => this.entities.findMate(m), breed: (a, b) => this.breed(a, b) },
      sparkle: (m, kind, n) => this.sparkle(m, kind, n),
      setBlock: (x, y, z, s) => this.terrain.updateBlock(x, y, z, s),
      grass: GRASS,
      drop: (item, x, y, z) => this.drops.push(new ItemEntity({ item, count: 1 }, { x, y, z }, { x: (Math.random() - Math.random()) * 0.1, y: 0.2, z: (Math.random() - Math.random()) * 0.1 }, 10)),
      random: Math.random,
      adultNear: (m) => {
        let best: Mob | null = null
        let bd = 64
        for (const o of this.entities.mobs) {
          if (o === m || o.kind !== m.kind || o.isBaby || o.dead) continue
          const d = (o.pos.x - m.pos.x) ** 2 + (o.pos.y - m.pos.y) ** 2 + (o.pos.z - m.pos.z) ** 2
          if (d < bd) {
            bd = d
            best = o
          }
        }
        return best?.pos ?? null
      }
    }
  }

  /** 猪灵看完金锭了，扔回来什么（v31）；mod 能改 */
  private barter(m: Mob): ItemStack[] {
    let items = lootTables.gift(BARTER) ?? []
    if (this.scripts?.listens('barter')) {
      const e = this.scripts.emit('barter', { x: m.pos.x, y: m.pos.y, z: m.pos.z, items: items.map((st) => itemInfo(st)!) })
      items = e.cancelled ? [] : fromScript(e.items, items)
    }
    return items
  }

  // ---------------------------------------------------------------- 经验、繁殖、扔东西（v18）

  /**
   * 捡经验球（原版 Player.aiStep → ExperienceOrb.playerTouch）：玩家的碰撞箱扩大（1, 0.5, 1）碰到的球里随机一个，
   * 每 2 tick 最多吃一份
   */
  private pickUpXp(): void {
    if (this.xp.takeDelay > 0) this.xp.takeDelay--
    if (this.vitals.dead || this.xp.takeDelay > 0) return
    const p = this.player
    const w = p.body.width / 2
    const box = new AABB(p.pos.x - w - 1, p.pos.y - 0.5, p.pos.z - w - 1, p.pos.x + w + 1, p.pos.y + p.body.height + 0.5, p.pos.z + w + 1)
    const near = this.entities.orbs.filter((o) => !o.removed && box.intersects(o.box))
    if (!near.length) return
    const o = near[Math.floor(Math.random() * near.length)]
    this.xp.takeDelay = 2
    // v19：先给有经验修补的东西修耐久，剩下的才是自己的
    const left = this.mend(o.value)
    if (left > 0) this.xp.add(left)
    if (--o.count <= 0) o.removed = true
  }

  /** 经验修补（v19，原版 ExperienceOrb.repairPlayerItems）：坏了的里随机挑一件，每点经验修 2 点耐久；修好了还有剩就接着挑 */
  private mend(points: number): number {
    while (points > 0) {
      const list = Object.values(this.equipment).filter((st): st is ItemStack => !!st?.damage && hasEnchantEffect(st, 'repair_with_xp'))
      if (!list.length) return points
      const st = list[Math.floor(Math.random() * list.length)]
      const can = xpRepair(st, points)
      const n = Math.min(can, st.damage!)
      if (n <= 0) return points
      st.damage! -= n
      if (!st.damage) delete st.damage
      points -= Math.trunc((points * n) / can)
    }
    return 0
  }

  /** 生宝宝；妈妈头上冒一圈心 */
  private breed(a: Mob, b: Mob): void {
    this.entities.breed(a, b)
    this.sparkle(a, 'heart', 7)
  }

  /** 原版 getRandomX(1) / getRandomY() + 0.5 / getRandomZ(1)：身体周围随机的位置 */
  private sparkle(m: Mob, kind: 'heart' | 'happy', n: number): void {
    const { width, height } = m.body.body
    const r = () => (Math.random() * 2 - 1) * width
    for (let i = 0; i < n; i++) this.onSparkle?.(m.pos.x + r(), m.pos.y + Math.random() * height + 0.5, m.pos.z + r(), kind)
  }

  /** 手上是鸡蛋、雪球、附魔之瓶（v26：喷溅药水、滞留药水）就扔出去（原版 Projectile.spawnProjectileFromRotation）：从眼睛下面 0.1 格，加上玩家自己的速度 */
  private throwHeld(): boolean {
    const kind = thrownKind(this.held?.item)
    if (!kind || this.useDelay > 0 || this.cooldowns.has(this.held!.item)) return false
    const p = this.player
    const t = new ThrownItem(kind, p.pos.x, p.pos.y + this.eye - 0.1, p.pos.z, this.playerArrowTarget(), isPotionItem(this.held!.item) ? withCount(this.held!, 1) : null)
    // 附魔之瓶往上抬 20°：原版只改竖直分量，水平的不变，再归一化
    const { x: pitch, y: yaw } = this.head.rotation
    const h = Math.cos(pitch)
    const { speed, lift } = THROWN[kind]
    t.shoot(-Math.sin(yaw) * h, Math.sin(pitch + (lift * Math.PI) / 180), -Math.cos(yaw) * h, speed, 1, Math.random)
    t.velocity.x += p.velocity.x
    t.velocity.z += p.velocity.z
    if (!p.onGround) t.velocity.y += p.velocity.y
    this.entities.thrown.push(t)
    this.useDelay = 4
    if (kind === 'ender_pearl') this.cooldowns.set('minecraft:ender_pearl', 20) // v27：一秒扔一颗
    if (this.mode === 'survival') this.inventory.take(this.slot, 1)
    return true
  }

  // ---------------------------------------------------------------- 药水（v26）

  /** 药水砸碎、药水云碰得到的：玩家和所有活着的生物。owner：谁扔的（玩家扔的疼了会还手） */
  private drenched(owner: ThrownItem['owner'], cloud = false): Drenched[] {
    const p = this.player
    const byPlayer = !!owner && owner === this.playerTargetCache
    const thrower = (owner as { mob?: Mob } | null)?.mob ?? null // v27：女巫扔的
    const by = thrower instanceof Monster ? thrower.name : undefined
    const out: Drenched[] = this.entities.mobs
      .filter((m) => !m.dead)
      .map((m) => ({ key: m, pos: m.pos, width: m.body.body.width, height: m.body.body.height, vitals: m.vitals, hurt: (n, from) => void m.hurtBy('indirect_magic', m === thrower ? 0 : n, { from, byPlayer, by, potion: cloud ? undefined : 'other' }), sensitive: m.kind === 'enderman' || m.kind === 'blaze' ? (from) => void m.hurtBy('indirect_magic', 1, { from, byPlayer, by, potion: 'water' }) : undefined }))
    if (!cloud) out.push(...this.dragons.drenched(byPlayer)) // v35
    if (!this.vitals.dead) out.push({ key: p, pos: p.pos, width: p.body.width, height: p.body.height, vitals: this.vitals, hurt: (n, from) => void this.hurtByMob({ name: by ?? '' }, 'indirect_magic', n, from, thrower) })
    return out
  }

  /** 冒一点药水的颜色（game.ts 画） */
  onSwirl: ((x: number, y: number, z: number, color: number, burst?: boolean) => void) | null = null

  /** 喝下去：效果加到自己身上（瞬间的马上起作用） */
  private drink(st: ItemStack): void {
    if (st.item !== 'minecraft:potion') return
    for (const [id, amp, ticks] of potionEffects(st)) {
      if (isInstant(id)) this.vitals.applyInstant(id, amp)
      else this.vitals.addEffect(id, amp, ticks)
    }
  }

  /** 空瓶对着水：装一瓶水（原版 BottleItem.use）；水不会少 */
  private fillBottle(): boolean {
    if (this.held?.item !== GLASS_BOTTLE || this.useDelay > 0) return false
    // v35：先看旁边有没有龙息（原版 BottleItem.use）
    if (this.dragons.bottle()) {
      this.swapHeld('minecraft:dragon_breath')
      this.useDelay = 4
      return true
    }
    const p = this.eyePosition
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.head.quaternion)
    const t = raycast(p.x, p.y, p.z, dir.x, dir.y, dir.z, this.reach, (x, y, z) => {
      const b = this.terrain.getBlock(x, y, z)
      return b !== null && b !== BlockType.air && (!isPureFluid(b) || isSource(b))
    })
    if (!t || FLUIDS[this.world.block(t.x, t.y, t.z)].kind !== FluidKind.water) return false
    this.swapHeld('minecraft:potion')
    this.useDelay = 4
    return true
  }

  /** 水瓶浇在泥土上变成泥巴 */
  private wetMud(t: RayHit): boolean {
    if (this.held?.item !== 'minecraft:potion' || potionOf(this.held) !== WATER || t.ny < 0) return false
    const s = this.terrain.getBlock(t.x, t.y, t.z)
    if (s === null || !toMud(s)) return false
    this.setAndUpdate(t.x, t.y, t.z, parseState('minecraft:mud')!)
    for (let i = 0; i < 5; i++) this.onPuff?.(t.x + Math.random(), t.y + 1, t.z + Math.random(), 'splash')
    this.swapHeld(GLASS_BOTTLE)
    this.useDelay = 4
    return true
  }

  /**
   * 带着效果死的，从世界里消失的那一刻（原版 MobEffect.onMobRemoved）：
   *   蓄风  炸开一阵风，只推人不伤人；盘丝  身边留下两三张蜘蛛网
   *   渗浆（v27）  放出两只中等的史莱姆；旁边 2 格里已经有 24 只就不放了
   * 寄生要放出蠹虫，这种生物还没做
   */
  private lastWord(v: Vitals, pos: Vec3, height: number, dead?: Mob): void {
    if (v.effects.has('wind_charged')) this.windBurst(pos.x, pos.y + height / 2, pos.z, 3 + Math.random() * 2, dead)
    if (v.effects.has('oozing')) {
      const w = (dead?.body.body.width ?? this.player.body.width) / 2 + 2
      const near = new AABB(pos.x - w, pos.y - 2, pos.z - w, pos.x + w, pos.y + height + 2, pos.z + w)
      const have = this.entities.mobs.filter((m) => m !== dead && !m.dead && m.kind === 'slime' && near.intersects(AABB.body(m.pos, m.body.body.width, m.body.body.height))).length
      for (let i = oozeCount(have); i > 0; i--) this.entities.mobs.push(makeSlime(2, pos.x, pos.y + 0.5, pos.z, Math.random() * 360))
    }
    if (v.effects.has('weaving')) {
      let left = 2 + Math.floor(Math.random() * 2)
      const [x, y, z] = [Math.floor(pos.x), Math.floor(pos.y - 1e-5), Math.floor(pos.z)]
      const web = parseState('minecraft:cobweb')!
      const r = () => Math.floor(Math.random() * 3) - 1
      for (let i = 0; i < 15 && left > 0; i++) {
        const [a, b, c] = [x + r(), y + r(), z + r()]
        const s = this.terrain.getBlock(a, b, c)
        const below = this.terrain.getBlock(a, b - 1, c)
        if (s === null || below === null || !inTag('replaceable', s) || !SOLID[below]) continue
        this.setAndUpdate(a, b, c, web)
        left--
      }
    }
  }

  /** 一阵风：周围的东西往外推，方块和血都不掉（原版 AbstractWindCharge 的爆炸，击退 × 1.22） */
  private windBurst(x: number, y: number, z: number, r: number, source?: Mob): void {
    const center = { x, y, z }
    const push = (v: Vec3, pos: Vec3, eyeY: number, w: number, h: number) => {
      const hit = explosionHit(this.world.shape, center, r, pos, eyeY, w, h)
      if (!hit) return
      v.x += hit.push.x * 1.22
      v.y += hit.push.y * 1.22
      v.z += hit.push.z * 1.22
    }
    const p = this.player
    if (!this.vitals.dead && !(this.mode === 'creative' && p.flying)) push(p.velocity, p.pos, p.pos.y + this.eye, p.body.width, p.body.height)
    for (const m of this.entities.mobs) if (m !== source && !m.dead) push(m.body.velocity, m.pos, m.pos.y + m.body.body.eye, m.body.body.width, m.body.body.height)
    for (const d of this.drops) push(d.vel, d.pos, d.pos.y + 0.2125, 0.25, 0.25)
    for (let i = 0; i < 24; i++) this.onPuff?.(x + (Math.random() - 0.5) * r, y + (Math.random() - 0.5) * r * 0.6, z + (Math.random() - 0.5) * r, 'smoke')
  }

  /** 每 tick：身上有效果的冒一点颜色（隐身的少冒一些），药水云里满是颜色 */
  private tickSwirls(): void {
    const draw = this.onSwirl
    if (!draw) return
    const glow = (v: Vitals, pos: Vec3, w: number, h: number) => {
      if (!v.effects.size || v.dead || Math.floor(Math.random() * (v.effects.has('invisibility') ? 15 : 4)) !== 0) return
      const list = [...v.effects.keys()]
      const color = mixColor([[list[Math.floor(Math.random() * list.length)], 0]])
      if (color !== null) draw(pos.x + (Math.random() - 0.5) * w, pos.y + Math.random() * h, pos.z + (Math.random() - 0.5) * w, color)
    }
    // 自己的只冒在腰以下：第一人称，贴着眼睛的会糊住整个屏幕
    glow(this.vitals, this.player.pos, this.player.body.width, this.player.body.height * 0.5)
    for (const m of this.entities.mobs) glow(m.vitals, m.pos, m.body.body.width, m.body.body.height)
    for (const c of this.entities.clouds) {
      const r = c.waiting ? 0.2 : c.radius
      // 原版每 tick 画 π r² 个
      for (let n = c.waiting ? 2 : Math.ceil(Math.PI * r * r); n > 0; n--) {
        const a = Math.random() * Math.PI * 2
        const d = Math.sqrt(Math.random()) * r
        draw(c.pos.x + Math.cos(a) * d, c.pos.y, c.pos.z + Math.sin(a) * d, c.color)
      }
    }
    for (const a of this.entities.arrows) if (a.tip && (!a.inGround || a.life % 5 === 0)) draw(a.pos.x, a.pos.y, a.pos.z, potionColor(a.tip))
  }

  // ---------------------------------------------------------------- 桶（v21）

  /**
   * 手上的一个换成 item（原版 ItemUtils.createFilledResult）：只有一个就地换，一组就少一个、新的放进背包（放不下扔出去）；
   * 创造模式手上的不变，背包里没有 item 才加一个
   */
  private swapHeld(item: string): void {
    const st = { item, count: 1 }
    const slots = this.inventory.slots
    if (this.mode === 'creative') {
      if (!slots.some((s) => s?.item === item)) this.inventory.addStack(st)
    } else if (this.held!.count === 1) slots[this.slot] = st
    else {
      this.inventory.take(this.slot, 1)
      if (this.inventory.addStack(st) > 0) this.throwStack(st)
    }
  }

  private useCauldronAt(x: number, y: number, z: number, s: number): boolean {
    const held = this.held
    if (!held) return false
    if (isPotionItem(held.item) && potionOf(held) !== WATER) return false // v26：别的药水倒不进去
    const above = this.terrain.getBlock(x, y + 1, z)
    const r = useCauldron(s, held.item, above !== null && FLUIDS[above].kind === FluidKind.water)
    if (!r) return false
    if (r.state !== s) this.setAndUpdate(x, y, z, r.state)
    if (r.item !== held.item) this.swapHeld(r.item)
    this.useDelay = 4
    return true
  }

  /** 倒水、倒岩浆、舀起来（原版 BucketItem.use）；规则在 items/bucket.ts */
  private useBucket(): boolean {
    const held = this.held
    const liquid = bucketLiquid(held?.item)
    if ((!liquid && held?.item !== 'minecraft:bucket') || this.useDelay > 0) return false
    // 空桶能对着水面、岩浆面；满桶的视线穿过它们
    const p = this.eyePosition
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.head.quaternion)
    const t = raycast(p.x, p.y, p.z, dir.x, dir.y, dir.z, this.reach, (x, y, z) => {
      const b = this.terrain.getBlock(x, y, z)
      return b !== null && b !== BlockType.air && (!isPureFluid(b) || (!liquid && isSource(b)))
    })
    if (!t) return false
    const s = this.terrain.getBlock(t.x, t.y, t.z)!
    if (!liquid) {
      const r = scoop(s, this.mode === 'creative')
      if (!r) return false
      this.setAndUpdate(t.x, t.y, t.z, r.state)
      this.swapHeld(r.item)
      this.useDelay = 4
      return true
    }
    // 能含水的方块：水倒在它自己这一格；倒不进去（双层台阶）、或者倒的是岩浆，就倒在点到的那一面外面
    const cells: [number, number, number][] = [[t.x + t.nx, t.y + t.ny, t.z + t.nz]]
    if (liquid === 'water' && holdsWater(s)) cells.unshift([t.x, t.y, t.z])
    for (const [x, y, z] of cells) {
      const old = this.terrain.getBlock(x, y, z)
      const r = old === null ? null : pour(old, liquid)
      if (!r) continue
      if (liquid === 'water' && /nether/.test(this.terrain.info?.settings ?? '')) for (let i = 0; i < 8; i++) this.onPuff?.(x + Math.random(), y + Math.random(), z + Math.random(), 'smoke')
      else {
        if (r.broken) void this.dropLoot(x, y, z, old!)
        if (r.state !== old) this.setAndUpdate(x, y, z, r.state)
      }
      if (this.mode === 'survival') this.inventory.slots[this.slot] = { item: 'minecraft:bucket', count: 1 }
      this.useDelay = 4
      return true
    }
    return false
  }

  // ---------------------------------------------------------------- 矿车（v25）

  private cartEnv(): Omit<CartWorld, 'carts' | 'bodies' | 'eject'> & { player(): CartBody | null; ejectPlayer(c: Minecart): void } {
    const t = this.terrain
    const p = this.player
    return {
      ...this.world,
      minY: this.world.minY,
      conductor: (x, y, z) => isConductor(t.getBlock(x, y, z) ?? BlockType.air),
      touched: (x, y, z, s) => t.redstone.touched(x, y, z, s),
      hopper: t.hopperWorld,
      explode: (c, power) => {
        // 点着的 TNT 矿车不炸铁轨，也不炸铁轨下面的方块（撞上、摔下来炸的没点着，照炸）
        const track = (x: number, y: number, z: number) => isRail(t.getBlock(x, y, z))
        const spared = c.fuse >= 0 ? (x: number, y: number, z: number) => track(x, y, z) || track(x, y + 1, z) : undefined
        this.explode(null, c.pos.x, c.pos.y, c.pos.z, power, { damage: 'explosion', decay: this.tntDecay, spared })
      },
      broken: (c, item) => {
        const at = { ...c.pos }
        if (item) this.drops.push(new ItemEntity({ item: `minecraft:${c.kind}`, count: 1 }, at, { x: Math.random() * 0.2 - 0.1, y: 0.2, z: Math.random() * 0.2 - 0.1 }, 10))
        for (const st of c.items) if (st) this.drops.push(...dropContents(at.x, at.y, at.z, st))
        c.items.fill(null)
      },
      player: () => (this.vitals.dead || this.sleeping ? null : { key: p, box: AABB.body(p.pos, p.body.width, p.body.height), pos: p.pos, velocity: p.velocity, rides: false, riding: !!this.riding }),
      ejectPlayer: () => this.leaveCart()
    }
  }

  /** 给 mod 脚本的生物（v30）：读到的都是现在的 */
  private mobHandle(m: Mob): MobHandle {
    const self = this
    const alive = () => !m.dead && !m.removed && self.entities.mobs.includes(m)
    return Object.freeze({
      type: `minecraft:${m.kind}`,
      get x() {
        return m.pos.x
      },
      get y() {
        return m.pos.y
      },
      get z() {
        return m.pos.z
      },
      get health() {
        return m.vitals.health
      },
      get maxHealth() {
        return m.vitals.maxHealth
      },
      get baby() {
        return m.isBaby
      },
      get size() {
        return m instanceof Slime ? m.size : null
      },
      get holding() {
        return m.mainHand
      },
      get hunting() {
        return m instanceof Monster && m.hasTarget && !m.foe && (!(m instanceof BrainMob) || m.brain.get('attack_target') === 'player')
      },
      get removed() {
        return !alive()
      },
      provoke: () => {
        if (!alive() || !(m instanceof Monster) || this.mode !== 'survival') return false
        if (m instanceof ZombifiedPiglin) m.provoke()
        else if (m instanceof BrainMob) m.provoke(this.mobWorld())
        else m.join()
        return true
      },
      calm: () => {
        if (m instanceof ZombifiedPiglin) m.forgive()
        else if (m instanceof BrainMob) m.calm()
        else if (m instanceof Monster) m.hasTarget = false
      },
      hurt: (n: number) => alive() && m.hurtBy('generic', n),
      setVelocity: (x: number, y: number, z: number) => {
        if ([x, y, z].every(Number.isFinite)) m.body.velocity = { x, y, z }
      },
      remove: () => {
        if (alive()) this.entities.take(m)
      }
    })
  }

  /** 给 mod 脚本的 */
  private cartHandle(c: Minecart): CartHandle {
    const self = this
    return Object.freeze({
      type: `minecraft:${c.kind}`,
      get x() {
        return c.pos.x
      },
      get y() {
        return c.pos.y
      },
      get z() {
        return c.pos.z
      },
      get vx() {
        return c.velocity.x
      },
      get vy() {
        return c.velocity.y
      },
      get vz() {
        return c.velocity.z
      },
      get rider() {
        const m = self.entities.riderOf(c)
        return m ? `minecraft:${m.kind}` : c.rider ? 'minecraft:player' : null
      },
      get removed() {
        return c.removed
      },
      setVelocity: (x: number, y: number, z: number) => {
        if ([x, y, z].every(Number.isFinite)) c.velocity = { x, y, z }
      },
      eject: () => (c.rider === this.player ? this.leaveCart() : void (c.rider = null))
    })
  }

  /** 手上是矿车、对着铁轨：放上去（原版 MinecartItem.useOn） */
  private placeCart(x: number, y: number, z: number): boolean {
    const kind = this.held?.item.replace('minecraft:', '')
    const s = this.terrain.getBlock(x, y, z)
    if (!kind || !isCartKind(kind) || !isRail(s)) return false
    this.entities.carts.push(cartOnRail(kind, x, y, z, s))
    if (this.mode === 'survival') this.inventory.take(this.slot, 1)
    return true
  }

  /** 右键矿车：坐上去；箱子、漏斗矿车打开；熔炉矿车加煤、往前推 */
  private interactCart(c: Minecart): boolean {
    const sneaking = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
    if (this.scripts?.listens('useCart') && this.scripts.emit('useCart', { cart: { type: `minecraft:${c.kind}`, ...c.pos }, item: this.heldInfo() }).cancelled) return true
    if (c.kind === 'minecart') {
      if (sneaking || c.rider || this.sleeping) return false
      this.rideCart(c)
      return true
    }
    if (c.items.length) {
      this.onOpenCart?.(c)
      if (c.kind === 'chest_minecart') this.annoyPiglins(true)
      return true
    }
    if (c.kind !== 'furnace_minecart') return false
    if (/^minecraft:(char)?coal$/.test(this.held?.item ?? '') && c.fuel + 3600 <= 32000) {
      if (this.mode === 'survival') this.inventory.take(this.slot, 1)
      c.fuel += 3600
    }
    const p = this.player.pos
    if (c.fuel > 0) c.push = { x: c.pos.x - p.x, z: c.pos.z - p.z }
    return true
  }

  rideCart(c: Minecart): void {
    this.leaveCart()
    const p = this.player
    c.rider = p
    this.riding = c
    p.riding = true
    p.flying = false
    p.sprinting = false
    p.pose = 'standing'
    this.sit()
    this.onMessage?.('按左 Shift 键下车', 'actionbar')
  }

  /** 下车；place 是 false 就留在原地（传送走的） */
  leaveCart(place = true): void {
    const c = this.riding
    if (!c) return
    const p = this.player
    this.riding = null
    p.riding = false
    c.steer = null
    if (c.rider === p) c.rider = null
    p.velocity = { x: 0, y: 0, z: 0 }
    if (!place) return
    p.pos = c.removed ? { ...p.pos, y: Math.max(p.pos.y, c.pos.y) } : dismountSpot(this.world, c, p.body.width, [POSES.standing.height, POSES.crouching.height])
    if (collides(p.pos, POSES.standing.width, POSES.standing.height, this.world.shape)) p.pose = 'crouching'
  }

  /** 跟着车走 */
  private sit(): void {
    const c = this.riding
    if (!c) return
    if (c.removed || c.rider !== this.player || this.vitals.dead) return this.leaveCart()
    this.player.pos = c.seat(Math.fround(0.6))
    this.player.velocity = { x: 0, y: 0, z: 0 }
  }

  /** 坐着按方向键：停着的车慢慢推起来 */
  private steerCart(): void {
    const c = this.riding
    if (!c) return
    const { forward: f, left: l, yaw } = this.readInput()
    const n = Math.max(1, Math.hypot(f, l))
    c.steer = f || l ? { x: (-Math.sin(yaw) * f - Math.cos(yaw) * l) / n, z: (-Math.cos(yaw) * f + Math.sin(yaw) * l) / n } : null
  }

  /** 读档：存的时候坐在车上，等车加载好了坐回去 */
  private rideBack = 0
  private sitBack(): void {
    this.rideBack--
    if (this.riding) return
    const p = this.player.pos
    const d = (c: Minecart) => (c.pos.x - p.x) ** 2 + (c.pos.y - p.y) ** 2 + (c.pos.z - p.z) ** 2
    const near = this.entities.carts.filter((c) => c.kind === 'minecart' && !c.rider && d(c) < 4).sort((a, b) => d(a) - d(b))[0]
    if (!near) return
    this.rideBack = 0
    this.rideCart(near)
  }

  /** 左键打矿车（原版 Player.attack → VehicleEntity.hurtServer）：空手几下就碎，冷却好了打得重一些 */
  private attackCart(c: Minecart): void {
    const w = this.weapon
    const h = attackStrength(this.attackTicker, w.speed)
    let damage = w.damage * (0.2 + h * h * 0.8)
    if (this.scripts?.listens('attack')) {
      // 矿车没有生命值：给还差几点伤害就碎
      const e = this.scripts.emit('attack', { target: { type: `minecraft:${c.kind}`, ...c.pos, health: Math.max(0, 4 - c.damage / 10) }, item: this.heldInfo(), damage })
      if (e.cancelled) return
      damage = Number(e.damage) || 0
    }
    this.attackTicker = 0
    if (damage > 0) this.entities.hurtCart(c, damage, { creative: this.mode === 'creative' })
  }

  /** 箭、雪球能砸到的矿车 */
  private cartTargets() {
    return this.entities.carts
      .filter((c) => !c.removed && c !== this.riding)
      .map((c) => ({
        pos: c.pos,
        width: CART_SIZE.width,
        height: CART_SIZE.height,
        kind: c.kind,
        hurtByArrow: (d: number, a: Arrow) => {
          const { x, y, z } = a.velocity
          this.entities.hurtCart(c, d, a.burning ? { ignites: true, blast: x * x + y * y + z * z } : {})
          return true
        },
        // 火焰弹烧，大火球 6 点（v30），别的只是晃一下
        hurtByThrown: (t: ThrownItem) => this.entities.hurtCart(c, t.kind === 'small_fireball' ? 5 : t.kind === 'fireball' ? 6 : 0, { ignites: t.isFire })
      }))
  }

  // ---------------------------------------------------------------- TNT（v21）

  /** 冒烟、水花（game.ts 画） */
  onPuff: ((x: number, y: number, z: number, kind: 'smoke' | 'flame' | HookFx) => void) | null = null

  /** 玩家点着这一格的 TNT */
  private primeAt(x: number, y: number, z: number): void {
    this.setAndUpdate(x, y, z, BlockType.air)
    this.entities.primeTnt(x, y, z, undefined, true)
  }

  /** 引线到头（原版 PrimedTnt.explode）：4 级，炸掉的方块全都掉东西（游戏规则 tntExplosionDropDecay 默认关） */
  private explodeTnt(t: PrimedTnt): void {
    const { x, y, z } = t.center
    this.explode(null, x, y, z, TNT_POWER, { damage: t.byPlayer ? 'player_explosion' : 'explosion', decay: this.tntDecay })
  }
  private tntDecay = false

  // ---------------------------------------------------------------- 沙子、发射器（v22）

  private fallingWorld(): FallingBlockWorld {
    const t = this.terrain
    const info = t.info
    return {
      shape: this.world.shape,
      block: this.world.block,
      get: (x, y, z) => t.getBlock(x, y, z),
      minY: info?.minY ?? -64,
      maxY: (info?.minY ?? -64) + (info?.height ?? 384) - 1,
      survives: (x, y, z, s) => survives(this.placeWorld, x, y, z, s),
      living: () => [
        ...(this.vitals.dead ? [] : [{ pos: this.player.pos, width: this.player.body.width, height: this.player.body.height, hurt: (n: number) => void this.hurtByMob({ name: '' }, 'falling_anvil', n, null) }]),
        ...this.entities.mobs.filter((m) => !m.dead).map((m) => ({ pos: m.pos, width: m.body.body.width, height: m.body.body.height, hurt: (n: number) => void m.hurtBy('falling_anvil', n) }))
      ],
      random: Math.random,
      place: (x, y, z, s) => t.updateBlock(x, y, z, s, false),
      // 碎了：掉的是方块自己，不看战利品表（沙砾不会变成燧石）
      drop: (x, y, z, s) => {
        const item = itemOfBlock(s)
        if (item) this.drops.push(new ItemEntity({ item, count: 1 }, { x, y, z }, { x: Math.random() * 0.2 - 0.1, y: 0.2, z: Math.random() * 0.2 - 0.1 }, 10))
      }
    }
  }

  /** 发射器、投掷器喷一次；规则在 items/dispenser.ts */
  private dispense(x: number, y: number, z: number, s: number): void {
    const t = this.terrain
    const be = t.blockEntities.getOrCreate(x, y, z, NAME_BY_BLOCK[BLOCK_OF[s]])
    if (!be) return
    const inCell = (cx: number, cy: number, cz: number, p: Vec3, w: number, h: number) => new AABB(cx, cy, cz, cx + 1, cy + 1, cz + 1).intersects(AABB.body(p, w, h))
    const w: DispenseWorld = {
      get: (x, y, z) => t.getBlock(x, y, z),
      set: (x, y, z, s) => t.updateBlock(x, y, z, s, false),
      random: t.weather.random,
      evaporates: /nether/.test(t.info?.settings ?? ''),
      before: (st) => {
        if (!this.scripts?.listens('dispense')) return null
        const e = this.scripts.emit('dispense', { x, y, z, face: DIR_NAMES[facingDir(s)], block: blockInfo(s), item: itemInfo(st)!, consume: 0 })
        return e.cancelled ? Math.max(0, Math.floor(Number(e.consume)) || 0) : null
      },
      item: (e) => void this.drops.push(e),
      prime: (x, y, z) => void this.entities.primeTnt(x, y, z),
      container: (x, y, z) => containerAt(t.hopperWorld, x, y, z),
      rocket: (st, at, v) => void this.flight.launch(at, st, Math.random, v), // v36
      filled: (x, y, z, st) => unpackBox(st, t.blockEntities.getOrCreate(x, y, z, st.item)),
      boneMeal: (x, y, z, s) => t.growth.boneMeal(x, y, z, s),
      washed: (x, y, z, s) => void this.dropLoot(x, y, z, s),
      shoot: (kind, st, p, d, power, uncertainty) => {
        if (kind === 'arrow') {
          const a = new Arrow(p.x, p.y, p.z, null)
          a.pickup = 'allowed'
          if (st.item === TIPPED_ARROW) a.tip = st
          a.shoot(d.x, d.y, d.z, power, uncertainty, Math.random)
          this.entities.arrows.push(a)
          return
        }
        const o = new ThrownItem(kind, p.x, p.y, p.z, null, isPotionItem(st.item) ? st : null)
        o.shoot(d.x, d.y, d.z, power, uncertainty, Math.random)
        this.entities.thrown.push(o)
      },
      shear: (x, y, z) => {
        const m = this.entities.mobs.find((m) => m.kind === 'sheep' && !m.dead && !m.isBaby && !m.sheared && inCell(x, y, z, m.pos, m.body.body.width, m.body.body.height))
        if (m) void this.entities.shear(m)
        return !!m
      },
      equip: (x, y, z, st) => {
        const slot = armorSlotOf(st.item)
        const p = this.player
        if (this.vitals.dead || this.inventory.armor[slot] || !inCell(x, y, z, p.pos, p.body.width, p.body.height)) return false
        this.inventory.armor[slot] = st
        return true
      },
      spawnEgg: (item, x, y, z) => this.useSpawnEgg(item, x, y, z),
      cart: (item, x, y, z) => void this.entities.carts.push(new Minecart(item as CartKind, x, y, z))
    }
    const [dx, dy, dz] = DIR_VEC[facingDir(s)]
    if (dispense(w, be, x, y, z, s)) for (let i = 0; i < 3; i++) this.onPuff?.(x + 0.5 + dx * 0.7, y + 0.5 + dy * 0.7, z + 0.5 + dz * 0.7, 'smoke')
    t.blockEntityChanged(x, y, z)
  }

  /** 射中标靶（v23）：越靠近正中信号越强 */
  private hitTarget(h: { x: number; y: number; z: number; nx: number; ny: number; nz: number }, at: Vec3, ticks: number): void {
    this.terrain.redstone.hitTarget(h.x, h.y, h.z, targetPower(dirOf(h.nx, h.ny, h.nz), at.x - h.x, at.y - h.y, at.z - h.z), ticks)
  }

  /** 会压到东西的实体（v23）：玩家、生物、掉落物、经验球、箭、扔出去的、TNT、掉下来的方块 */
  private *bodies(): Iterable<{ kind: 'living' | 'arrow' | 'other'; box: AABB; walker?: PortalTimer | object }> {
    const p = this.player
    // walker：能走传送门的（v28）
    if (!this.vitals.dead) yield { kind: 'living', box: AABB.body(p.pos, p.body.width, p.body.height), walker: this.portal }
    const e = this.entities
    for (const m of e.mobs) if (!m.dead) yield { kind: 'living', box: AABB.body(m.pos, m.body.body.width, m.body.body.height), walker: m }
    for (const d of this.drops) if (!d.removed) yield { kind: 'other', box: d.box, walker: d }
    for (const a of e.arrows) if (!a.removed) yield { kind: 'arrow', box: a.box() }
    for (const o of e.orbs) if (!o.removed) yield { kind: 'other', box: AABB.body(o.pos, 0.5, 0.5) }
    for (const o of e.thrown) if (!o.removed) yield { kind: 'other', box: AABB.body(o.pos, 0.25, 0.25) }
    for (const o of e.tnts) if (!o.removed) yield { kind: 'other', box: AABB.body(o.pos, TNT_SIZE.width, TNT_SIZE.height) }
    for (const o of e.falling) if (!o.removed) yield { kind: 'other', box: AABB.body(o.pos, FALLING_SIZE.width, FALLING_SIZE.height) }
    for (const c of e.carts) if (!c.removed) yield { kind: 'other', box: c.box }
  }

  /** region 里能被活塞推的（v24）：和 bodies 一样，外加怎么推 */
  private pushables(region: AABB): PushBody[] {
    const out: PushBody[] = []
    const add = (key: object, e: Mover, size: MoverSize, step = 0) => {
      if (AABB.body(e.pos, size.width, size.height).intersects(region)) out.push(pushBody(key, e, size, this.world, step))
    }
    const p = this.player
    if (!this.vitals.dead && !this.sleeping && !this.riding) add(p, p, p.body, 0.6)
    const e = this.entities
    for (const m of e.mobs) if (!m.dead && !m.riding) add(m, m.body, m.body.body, 0.6)
    for (const d of this.drops) if (!d.removed) add(d, d, { width: ItemEntity.SIZE, height: ItemEntity.SIZE })
    for (const o of e.orbs) if (!o.removed) add(o, o, { width: 0.5, height: 0.5 })
    for (const o of e.tnts) if (!o.removed) add(o, o, TNT_SIZE)
    for (const o of e.falling) if (!o.removed) add(o, o, FALLING_SIZE)
    for (const c of e.carts) if (!c.removed) add(c, c, CART_SIZE)
    for (const a of e.arrows) if (!a.removed) add(a, { pos: a.pos, velocity: a.velocity, onGround: false }, { width: 0.5, height: 0.5 })
    return out
  }

  /** 踩着的压力板、插着箭的按钮（v23，原版 Entity.applyEffectsFromBlocks → entityInside） */
  private touchBlocks(): void {
    const t = this.terrain
    for (const { box: b, walker } of this.bodies()) {
      for (let y = Math.floor(b.minY + 1e-7); y <= Math.floor(b.maxY - 1e-7); y++)
        for (let z = Math.floor(b.minZ + 1e-7); z <= Math.floor(b.maxZ - 1e-7); z++)
          for (let x = Math.floor(b.minX + 1e-7); x <= Math.floor(b.maxX - 1e-7); x++) {
            const s = t.getBlock(x, y, z)
            if (s !== null && TOUCHABLE[s]) t.redstone.touched(x, y, z, s)
            else if (walker && s === GATEWAY) this.throughGate(walker, x, y, z) // v35
            else if (walker && s !== null && BLOCK_OF[s] === END_PORTAL) {
              if (b.minY < y + 0.75 && b.maxY > y + 0.375) this.fallThrough(walker) // v34：中间薄薄的一层
            } else if (walker && isPortal(s)) (walker instanceof PortalTimer ? walker : this.timerOf(walker)).touch(x, y, z) // v28
          }
    }
  }

  private eggCage(item: string, x: number, y: number, z: number): boolean {
    const kind = /^minecraft:(\w+)_spawn_egg$/.exec(item)?.[1]
    return !!kind && isMobKind(kind) && this.setCage(x, y, z, kind)
  }

  /** 刷怪笼改成刷这一种；那里不是刷怪笼返回 false */
  private setCage(x: number, y: number, z: number, kind: string): boolean {
    const s = this.terrain.getBlock(x, y, z)
    if (s === null || NAME_BY_STATE[s] !== 'minecraft:spawner') return false
    const be = this.terrain.blockEntities.getOrCreate(x, y, z, 'minecraft:spawner')
    if (be?.kind !== 'spawner') return false
    be.mob = `minecraft:${kind}`
    this.terrain.blockEntityChanged(x, y, z)
    return true
  }

  /** 刷怪蛋（v22）：放在 (x, y, z) 这一格；只认得做了的那几种生物 */
  private useSpawnEgg(item: string, x: number, y: number, z: number): boolean {
    const kind = /^minecraft:(\w+)_spawn_egg$/.exec(item)?.[1]
    if (!kind || (!isAnimalKind(kind) && !isMonsterKind(kind))) return false
    if (isMonsterKind(kind) && this.difficulty === 'peaceful' && kind !== 'piglin' && kind !== 'hoglin') return true
    this.entities.summon(kind, x + 0.5, y, z + 0.5, Math.random() * 360)
    return true
  }

  // ---------------------------------------------------------------- 钓鱼（v21）

  /** 甩出去的浮标 */
  hook: FishingHook | null = null

  /** 鱼竿（原版 FishingRodItem.use）：没甩就甩出去，甩了就收回来 */
  private useRod(): boolean {
    const held = this.held
    if (held?.item !== 'minecraft:fishing_rod' || this.useDelay > 0) return false
    this.useDelay = 4
    if (this.hook) {
      const wear = this.reel(this.hook, held)
      this.hook = null
      if (this.mode === 'survival' && wear > 0 && !damageOnAttack(held, wear)) this.inventory.slots[this.slot] = null
      return true
    }
    void loadLootTable('minecraft:gameplay/fishing')
    const p = this.player.pos
    const c = castHook({ x: p.x, y: p.y + this.eye, z: p.z }, vanillaYaw(this.yaw), (-this.head.rotation.x * 180) / Math.PI)
    this.hook = new FishingHook(c.pos, c.velocity, fishingLuck(held), fishingSpeed(held))
    return true
  }

  /** 收线（原版 FishingHook.retrieve）：钩着东西就拽过来，正咬着就钓上来；返回鱼竿掉几点耐久 */
  private reel(h: FishingHook, rod: ItemStack): number {
    const p = this.player.pos
    let wear = 0
    if (h.hooked) {
      pullHooked(h, p)
      wear = h.hooked.item ? 3 : 5
    } else if (h.nibble > 0) {
      this.land(h, rod)
      wear = 1
    }
    return h.onGround ? 2 : wear
  }

  /** 钓上来：从浮标那里飞过来，每样东西 1..6 点经验掉在玩家身边 */
  private land(h: FishingHook, rod: ItemStack): void {
    const biome = this.terrain.climateAt(Math.floor(h.pos.x), Math.floor(h.pos.z))?.id
    let stacks = lootTables.fishing({ luck: h.luck, open: h.open, biome }) ?? []
    if (this.scripts?.listens('fish')) {
      const e = this.scripts.emit('fish', { x: h.pos.x, y: h.pos.y, z: h.pos.z, items: stacks.map((st) => itemInfo(st)!), rod: itemInfo(rod)!, openWater: h.open })
      if (e.cancelled) return
      stacks = fromScript(e.items, stacks)
    }
    const p = this.player.pos
    for (const st of stacks) {
      this.drops.push(new ItemEntity(st, h.pos, reelVelocity(h.pos, p), 0))
      this.entities.orbs.push(new ExperienceOrb(p.x, p.y + 0.5, p.z + 0.5, 1 + Math.floor(Math.random() * 6)))
    }
  }

  /** 每 tick：浮标自己动；人死了、换了东西、走远了就收掉 */
  private tickHook(): void {
    const h = this.hook
    if (!h) return
    if (this.vitals.dead || this.held?.item !== 'minecraft:fishing_rod' || h.tooFar(this.player.pos)) {
      this.hook = null
      return
    }
    h.tick(this.hookWorld())
    if (h.removed) this.hook = null
  }

  private hookWorld(): HookWorld {
    return {
      ...this.world,
      rainingAt: (x, y, z) => this.terrain.weather.rainingAt(x, y, z),
      seesSky: (x, y, z) => (this.terrain.lightAt(x, y, z)?.sky ?? 15) >= 15,
      targets: () => [
        ...this.entities.mobs.filter((m) => !m.dead).map((m): HookTarget => ({
          get pos() {
            return m.pos
          },
          get velocity() {
            return m.body.velocity
          },
          width: m.body.body.width,
          height: m.body.body.height,
          gone: () => m.dead || m.removed
        })),
        ...this.entities.carts.map((c): HookTarget => ({
          get pos() {
            return c.pos
          },
          get velocity() {
            return c.velocity
          },
          width: CART_SIZE.width,
          height: CART_SIZE.height,
          gone: () => c.removed
        })),
        ...this.drops.map((d): HookTarget => ({ pos: d.pos, velocity: d.vel, width: ItemEntity.SIZE, height: ItemEntity.SIZE, gone: () => d.removed, item: true }))
      ],
      random: mathRandom,
      fx: (kind, x, y, z, n) => {
        const count = kind === 'enter' || kind === 'bite' ? 8 : kind === 'trail' ? 2 : n
        const spread = kind === 'bite' || kind === 'enter' ? 0.25 : kind === 'splash' ? 0.1 : 0.03
        for (let i = 0; i < count; i++) this.onPuff?.(x + (Math.random() - 0.5) * 2 * spread, y, z + (Math.random() - 0.5) * 2 * spread, kind)
      }
    }
  }

  // ---------------------------------------------------------------- 弓和盔甲（v12）

  /** 背包里第一组箭（原版 Player.getProjectile：先看手上，再从第 0 格往后找） */
  private arrowSlot(): number {
    if (isArrow(this.inventory.slots[this.slot]?.item)) return this.slot
    return this.inventory.slots.findIndex((s) => isArrow(s?.item))
  }

  /**
   * 松开弓（原版 BowItem.releaseUsing → ProjectileWeaponItem.shoot）：力度 < 0.1 不射。
   * 箭从眼睛下面 0.1 格出发，朝着视线方向，速度 = 力度 × 3，散布 1；拉满是暴击箭；再加上玩家自己的速度（在地上时不加竖直的）。
   * 生存模式：用掉一支箭、弓掉 1 点耐久，射出去的箭能捡回来；创造模式：不用箭，射出去的捡不回来
   */
  private releaseBow(ticks: number): void {
    const power = bowPower(ticks)
    if (power < 0.1) return
    const survival = this.mode === 'survival'
    let used = 0
    const i = this.arrowSlot()
    const ammo = i < 0 ? null : withCount(this.inventory.slots[i]!, 1)
    if (survival) {
      if (!ammo) return
      // v19：无限：背包里有一支就行，射不完；射出去的也捡不回来（v26：药箭不算）
      used = ammoUse(this.held, ammo.item)
      if (used > 0) this.inventory.take(i, used)
    }
    const p = this.player
    const a = new Arrow(p.pos.x, p.pos.y + this.eye - 0.1, p.pos.z, this.playerArrowTarget(), 2, '玩家')
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.head.quaternion)
    a.shoot(dir.x, dir.y, dir.z, power * 3, 1, Math.random)
    a.velocity.x += p.velocity.x
    a.velocity.z += p.velocity.z
    if (!p.onGround) a.velocity.y += p.velocity.y
    a.crit = power === 1
    a.fromPlayer = true
    if (ammo?.item === TIPPED_ARROW) a.tip = ammo
    a.pickup = used > 0 ? 'allowed' : 'creative'
    a.weapon = this.held && { ...this.held }
    a.burning = projectileFire(this.held) > 0
    this.entities.arrows.push(a)
    this.useDelay = 4
    if (survival) {
      const bow = this.inventory.slots[this.slot]
      if (bow && !damageOnAttack(bow, 1)) this.inventory.slots[this.slot] = null
    }
  }

  /** 弩上好弦（v31）：用掉一支箭，多重射击也只要一支 */
  private loadCrossbow(): void {
    const held = this.held
    const i = this.arrowSlot()
    const ammo = i < 0 ? null : this.inventory.slots[i]!
    if (!held || (!ammo && this.mode !== 'creative')) return
    held.charged = { item: ammo?.item ?? 'minecraft:arrow', ...(ammo?.potion && { potion: ammo.potion }) }
    if (this.mode === 'survival') this.inventory.take(i, 1)
    this.useDelay = 4
  }

  /** 射（v31，原版 CrossbowItem.performShooting）：朝着视线；多重射击的另外两支往左右偏，绕着头顶的方向转 */
  private shootCrossbow(held: ItemStack): void {
    const p = this.player
    const ammo = held.charged!
    delete held.charged
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.head.quaternion)
    const weapon = withCount(held, 1)
    shotAngles(held).forEach((deg, i) => {
      const a = new Arrow(p.pos.x, p.pos.y + this.eye - 0.1, p.pos.z, this.playerArrowTarget(), 2, '玩家')
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.head.quaternion).applyAxisAngle(up, (deg * Math.PI) / 180)
      a.shoot(dir.x, dir.y, dir.z, CROSSBOW_SPEED, 1, Math.random)
      a.velocity.x += p.velocity.x
      a.velocity.z += p.velocity.z
      if (!p.onGround) a.velocity.y += p.velocity.y
      a.crit = a.fromPlayer = true
      a.pierce = pierceLevel(held)
      if (ammo.item === TIPPED_ARROW) a.tip = { ...ammo, count: 1 }
      a.pickup = i === 0 && this.mode === 'survival' ? 'allowed' : 'creative'
      a.weapon = weapon
      this.entities.arrows.push(a)
    })
    this.useDelay = 4
    if (this.mode === 'survival' && !damageOnAttack(held, shotAngles(held).length)) this.inventory.slots[this.slot] = null
  }

  /** 玩家作为箭的目标（射手自己刚射出的箭射不到自己；别人的箭能射中他） */
  private playerTargetCache: ArrowTarget | null = null
  private playerArrowTarget(): ArrowTarget {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this
    return (this.playerTargetCache ??= {
      vitals: this.vitals,
      get pos() {
        return self.player.pos
      },
      get width() {
        return self.player.body.width
      },
      get height() {
        return self.player.body.height
      },
      hurtByArrow: (d: number, a: Arrow) => {
        if (this.vitals.dead) return false
        const k = a.knockbackDir
        return this.hurtByMob({ name: a.ownerName === '玩家' ? '' : (a.ownerName ?? '') }, 'arrow', d, { x: this.player.pos.x - k.x, z: this.player.pos.z - k.z }, (a.owner as { mob?: Mob } | null)?.mob ?? null)
      },
      // v36：潜影贝的导弹：4 点，再飘 10 秒
      hurtByThrown: (t: ThrownItem) => {
        if (t.kind !== 'shulker_bullet' || this.vitals.dead) return
        const by = (t.owner as { mob?: Mob } | null)?.mob ?? null
        const l = Math.hypot(t.velocity.x, t.velocity.z) || 1
        if (this.hurtByMob({ name: by instanceof Monster ? by.name : '' }, 'mob_projectile', 4, { x: this.player.pos.x - t.velocity.x / l, z: this.player.pos.z - t.velocity.z / l }, by)) this.vitals.addEffect('levitation', 0, 200)
      }
    } as ArrowTarget)
  }

  /**
   * 捡箭（原版 AbstractArrow.playerTouch）：玩家的碰撞箱扩大（1, 0.5, 1）碰到插在地里的箭：
   * 生存模式射的放进背包（放不下就不捡），创造模式射的只是消失（创造模式的人碰到才消失）
   */
  private pickUpArrows(): void {
    if (this.vitals.dead) return
    const p = this.player
    const w = p.body.width / 2
    const box = new AABB(p.pos.x - w - 1, p.pos.y - 0.5, p.pos.z - w - 1, p.pos.x + w + 1, p.pos.y + p.body.height + 0.5, p.pos.z + w + 1)
    for (const a of this.entities.arrows) {
      if (!a.pickable || !box.intersects(a.box())) continue
      if (a.pickup === 'creative') {
        if (this.mode === 'creative') a.removed = true
        continue
      }
      if (this.mode === 'creative' || this.inventory.addStack(a.tip ?? { item: 'minecraft:arrow', count: 1 }) === 0) a.removed = true
    }
  }

  /** 身上穿的盔甲 → 护甲值、韧性（每 tick；原版装备变了就重新算属性） */
  private updateArmor(): void {
    const st = armorStats(this.inventory.armor)
    this.vitals.armor = st.armor
    this.vitals.toughness = st.toughness
    this.knockbackResistance = st.knockbackResistance
    // v19：附魔给的属性
    const mods = (this.enchantMods = enchantAttributes(this.equipment))
    const at = (name: string, base: number) => attributeValue(mods, name, base)
    this.player.sneakMultiplier = Math.min(at('sneaking_speed', PHYSICS.SNEAK_MULTIPLIER), 1)
    this.player.waterEfficiency = Math.min(at('water_movement_efficiency', 0), 1)
    this.vitals.oxygenBonus = at('oxygen_bonus', 0)
    this.vitals.burningTime = Math.max(0, at('burning_time', 1))
  }
  /** 附魔给的属性加成（v19，每 tick 重新算） */
  private enchantMods: [string, number, string][] = []
  /** 身上穿的、手上拿的（v19，附魔看它） */
  get equipment(): Equipment {
    const [feet, legs, chest, head] = this.inventory.armor
    return { mainhand: this.held, feet, legs, chest, head }
  }
  /** 击退抗性（v12：下界合金每件 0.1） */
  knockbackResistance = 0

  // ---------------------------------------------------------------- 怪物（v11.1）

  /** 爆炸了（main.ts 画烟） */
  onExplode: ((x: number, y: number, z: number, radius: number) => void) | null = null

  /**
   * 原版 Level.skyDarken（服务端 updateSkyBrightness）：
   * 0.5 + 2 × clamp(cos(太阳角度 × 2π), -0.25, 0.25) → (1 - 它) × 11 取整。白天 0，晚上 11，黄昏在中间；
   * v20：再乘上天气的系数，中午下雨是 3，雷暴是 5（所以雷暴时白天也能睡觉、怪物不怕太阳）
   */
  get skyDarken(): number {
    const { rain, thunder } = this.terrain.weather.levels(1)
    return serverSkyDarken(fixedTime(this.terrain.info?.settings ?? '') ?? this.terrain.dayTime, mthCos, rain, thunder)
  }

  private hostileWorld(): HostileWorld {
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
      attackPlayer: (m, damage) => this.hurtByMob(m, 'mob_attack', damage, m.pos),
      ignitePlayer: (ticks) => {
        if (this.mode === 'survival') this.vitals.ignite(ticks)
      },
      push: (v) => {
        if (this.mode !== 'survival') return
        const w = this.player.velocity
        w.x += v.x
        w.y += v.y
        w.z += v.z
      },
      afflict: (id, amp, ticks) => {
        if (this.mode === 'survival') this.vitals.addEffect(id, amp, ticks)
      },
      shoot: (a) => this.entities.arrows.push(a),
      explode: (m, x, y, z, r) => this.explode(m, x, y, z, r, { keepBlocks: !this.mobGriefing }),
      // v34
      breakAt: (x, y, z) => {
        const s = this.terrain.getBlock(x, y, z)
        if (s === null) return
        this.setAndUpdate(x, y, z, BlockType.air)
        void this.dropLoot(x, y, z, s)
      },
      // v27
      throwItem: (t) => void this.entities.thrown.push(t),
      // v36：潜影贝
      prey: () => ({ at: () => (this.vitals.dead ? null : this.player.pos), height: () => this.player.body.height }),
      adopt: (m) => void this.entities.mobs.push(m),
      shove: (by, box, v) => {
        for (const b of this.pushables(box)) if (b.key !== by && !(b.key instanceof Shulker)) b.move(v.x, v.y, v.z)
      },
      teleport: (m, from, to) => this.mayTeleport(`minecraft:${m.kind}`, from, to, m.body.body),
      dropBlock: (state, at) => void this.dropCarried(state, at),
      sparkle: (m) => {
        for (let i = 0; i < 12; i++) this.onSwirl?.(m.pos.x + (Math.random() - 0.5) * 0.5, m.pos.y + m.body.body.height + 0.3 + Math.random() * 0.3, m.pos.z + (Math.random() - 0.5) * 0.5, 0x9b30c8)
      }
    }
  }

  // ---------------------------------------------------------------- 刷怪笼、战利品箱（v29）

  /** 刷怪笼的一个 tick：玩家在 16 格以内才冒火、才刷 */
  private cage(x: number, y: number, z: number, be: SpawnerEntity): void {
    const p = this.vitals.dead ? null : { ...this.player.pos, width: this.player.body.width, height: this.player.body.height }
    if (!spawnerActive(p, x, y, z)) return
    const spark = (r: number) => {
      const at = () => 0.5 + (Math.random() - 0.5) * r
      const [a, b, c] = [x + at(), y + at(), z + at()]
      this.onPuff?.(a, b, c, 'smoke')
      this.onPuff?.(a, b, c, 'flame')
    }
    // 原版每 tick 各冒一个；我们的粒子大一点，隔几 tick 冒一次
    if (this.terrain.gameTick % 4 === 0) spark(1)
    if (!this.terrain.getChunk(x, z)?.light) return
    const out = spawnerTick(
      {
        hostile: this.hostileWorld(),
        difficulty: this.difficulty,
        state: (a, b, c) => this.terrain.getBlock(a, b, c) ?? BlockType.air,
        player: p,
        mobs: this.entities.mobs,
        random: Math.random,
        finish: (m) => {
          if (m instanceof Slime) m.setSize(naturalSize(Math.random))
          if ((m.kind === 'zombie' || m.kind === 'zombified_piglin') && Math.random() < 0.05) {
            m.age = -1
            m.syncBody()
          }
        },
        allow: (m) => !this.scripts?.listens('spawn') || !this.scripts.emit('spawn', { entity: `minecraft:${m.kind}`, x: m.pos.x, y: m.pos.y, z: m.pos.z, spawner: { x, y, z } }).cancelled
      },
      x,
      y,
      z,
      be
    )
    if (out.length) for (let i = 0; i < 12; i++) spark(2)
    for (const m of out) {
      this.entities.touch(m)
      for (let i = 0; i < 6; i++) this.onPuff?.(m.pos.x + (Math.random() - 0.5) * 0.8, m.pos.y + Math.random() * 1.6, m.pos.z + (Math.random() - 0.5) * 0.8, 'smoke')
    }
  }

  /** 第一次有人碰到的战利品箱：按种子把东西摇出来（原版 RandomizableContainer.unpackLootTable） */
  private unpackLoot(be: ChestEntity): void {
    const { table, seed } = be.loot!
    const n = BigInt(seed)
    const items = lootTables.chest(table, new FastLegacyRandom(n === 0n ? BigInt(Math.floor(Math.random() * 2 ** 48)) : n), be.items.length)
    delete be.loot
    if (items) items.forEach((st, i) => (be.items[i] ??= st))
  }

  // ---------------------------------------------------------------- 末影人、末影珍珠（v27）

  /** 传送之前问一下 mod；可以的话两头冒紫色的星星。返回能不能去 */
  private mayTeleport(entity: string, from: Vec3, to: Vec3, body: { width: number; height: number }): boolean {
    if (this.scripts?.listens('teleport') && this.scripts.emit('teleport', { entity, from: { ...from }, to: { ...to } }).cancelled) return false
    for (let i = 0; i < 48; i++) {
      const k = i / 47
      const r = () => (Math.random() - 0.5) * body.width * 2
      this.onSwirl?.(from.x + (to.x - from.x) * k + r(), from.y + (to.y - from.y) * k + Math.random() * body.height, from.z + (to.z - from.z) * k + r(), 0xc05cf0)
    }
    return true
  }

  /** 末影人死了，手里的方块掉出来：按精准采集的镐子挖下来的掉（草方块还是草方块） */
  private async dropCarried(state: number, at: Vec3): Promise<void> {
    const tool: ItemStack = { item: 'minecraft:diamond_axe', count: 1, ench: { 'minecraft:silk_touch': 1 } }
    for (const st of await this.lootOf(state, tool)) this.drops.push(new ItemEntity(st, { ...at }, { x: Math.random() * 0.2 - 0.1, y: 0.2, z: Math.random() * 0.2 - 0.1 }, 10))
  }

  /** 往哪看（单位向量） */
  private get lookDirection(): Vec3 {
    const { x: pitch, y: yaw } = this.head.rotation
    return { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) }
  }

  /** 末影珍珠砸到东西（原版 ThrownEnderpearl.onHit）：人到它上一 tick 在的地方，摔 5 点 */
  private pearlHit(t: ThrownItem): void {
    if (t.owner !== this.playerTargetCache || !t.owner || this.vitals.dead || this.sleeping) return
    const to = { ...t.prevPos }
    if (!this.mayTeleport('minecraft:player', this.player.pos, to, this.player.body)) return
    this.leaveCart()
    this.teleport(to.x, to.y, to.z)
    this.vitals.fallDistance = 0
    if (this.mode === 'survival') this.vitals.hurt('ender_pearl', 5)
  }

  /** 用过以后要等多久才能再用（原版 ItemCooldowns）：物品 → 还剩几 tick */
  readonly cooldowns = new Map<string, number>()

  /**
   * 玩家被怪物伤到（原版 LivingEntity.hurtServer）：伤害随难度变（vitals.ts）；这一下是“新的一击”（不是无敌时间里补的差值）
   * 就往远离 from 的方向退 0.4（原版 knockback：水平速度减半再加，在地上竖直速度变成至少 0.4）
   */
  private hurtByMob(m: { name: string }, type: string, damage: number, from: { x: number; z: number } | null, by: Mob | null = m instanceof Monster ? m : null): boolean {
    if (this.mode !== 'survival') return false
    if (!this.vitals.hurt(type, damage, m.name || undefined)) return false
    // v19：荆棘：谁打的谁疼（箭算射箭的骷髅）
    if (by && !by.dead) this.afterAttack(postAttack(this.equipment, 'victim', { damage: type, direct: type === 'mob_attack', victim: 'player', attacker: by.kind }), by)
    if (from && this.vitals.hurtTime === 10) {
      const p = this.player
      let dx = from.x - p.pos.x
      let dz = from.z - p.pos.z
      while (dx * dx + dz * dz < 1e-4) {
        dx = (Math.random() - Math.random()) * 0.01
        dz = (Math.random() - Math.random()) * 0.01
      }
      // 原版 LivingEntity.knockback：强度 × (1 - 击退抗性)
      const k = 0.4 * (1 - this.knockbackResistance)
      if (k > 0) {
        const l = Math.hypot(dx, dz)
        const v = p.velocity
        v.x = v.x / 2 - (dx / l) * k
        v.z = v.z / 2 - (dz / l) * k
        if (p.onGround) v.y = Math.min(0.4, v.y / 2 + k)
      }
    }
    return true
  }

  /** 箭能射中的：玩家（创造模式射中了也不受伤，箭弹开）和所有活着的生物 */
  private arrowWorld(): ArrowWorld {
    const player = this.playerArrowTarget()
    return {
      shape: this.world.shape,
      block: this.world.block,
      rainingAt: this.world.rainingAt,
      // v21：着火的箭射中 TNT
      onHitBlock: (a, x, y, z, s) => {
        if (a.burning && NAME_BY_STATE[s] === 'minecraft:tnt') this.primeAt(x, y, z)
        if (NAME_BY_STATE[s] === 'minecraft:target') this.hitTarget({ x, y, z, ...hitFace(this.world.shape, { ...a.pos, bx: x, by: y, bz: z }, a.velocity) }, a.pos, 20)
      },
      targets: () => [...(this.vitals.dead ? [] : [player]), ...this.entities.mobs.filter((m) => !m.dead).map(mobTarget), ...this.cartTargets(), ...this.frames.targets((o) => !!o && o === this.playerTargetCache), ...this.projectiles.targets(), ...this.dragons.targets()]
    }
  }

  /**
   * 爆炸（v11.1，原版 ServerExplosion.explode；数在 entity/explosion.ts）：
   * 先算哪些方块会炸掉，再伤到周围的生物（伤害、往外推），最后把方块炸掉、按战利品表掉东西（每样 1 / 半径 的概率留下）。
   * 地上的物品被炸到也会没（原版物品只有 5 点生命值）
   *
   * v13：source 可以是 null（下界的床），damage 是伤害类型（苦力怕 player_explosion，床 bad_respawn_point）；
   * decay = false（v21，TNT）：炸掉的方块全都掉东西，不按 1 / 半径 丢掉
   * by、byPlayer（v30）：没有 source 但是知道算谁的（恶魂的火球；玩家打回去的）
   * fire：炸掉的每一格，1/3 的概率在“这格是空气、下面是实心方块”时点火（原版 createFire；下面是灵魂沙、灵魂土就是灵魂火）
   */
  private explode(source: Monster | null, x: number, y: number, z: number, r: number, opts: { fire?: boolean; damage?: string; decay?: boolean; keepBlocks?: boolean; by?: string; byPlayer?: boolean; /** v35：自己炸的水晶 */ from?: object; spared?(x: number, y: number, z: number): boolean } = {}): void {
    const damage = opts.damage ?? 'player_explosion'
    const by = source?.name ?? opts.by ?? ''
    const info = this.terrain.info
    const center = { x, y, z }
    const blocks = opts.keepBlocks ? [] : explodedBlocks({ block: this.world.block, minY: info?.minY ?? -64, maxY: (info?.minY ?? -64) + (info?.height ?? 384), spared: opts.spared }, x, y, z, r, Math.random)
    const shape = this.world.shape
    // 玩家：创造模式不受伤；在飞的创造模式玩家也不会被推
    const p = this.player
    const hp = explosionHit(shape, center, r, p.pos, p.pos.y + this.eye, p.body.width, p.body.height)
    if (hp) {
      this.hurtByMob(source ?? { name: by }, damage, hp.damage, null)
      if (!(this.mode === 'creative' && p.flying)) {
        // v19：爆炸保护：推得轻一些
        const k = 1 - Math.min(Math.max(attributeValue(this.enchantMods, 'explosion_knockback_resistance', 0), 0), 1)
        p.velocity.x += hp.push.x * k
        p.velocity.y += hp.push.y * k
        p.velocity.z += hp.push.z * k
      }
    }
    for (const m of this.entities.mobs) {
      if (m === source || m.dead) continue
      const b = m.body.body
      const h = explosionHit(shape, center, r, m.pos, m.pos.y + b.eye, b.width, b.height)
      if (!h) continue
      m.hurtBy(damage, h.damage, { by: by || undefined, byPlayer: opts.byPlayer })
      // v20：闪电苦力怕炸死的第一只怪物掉头（原版 Creeper.canDropMobsSkull）
      const head = ({ zombie: 'zombie_head', skeleton: 'skeleton_skull', wither_skeleton: 'wither_skeleton_skull', creeper: 'creeper_head' } as Record<string, string>)[m.kind]
      if (m.dead && source?.powered && !source.droppedHead && head) {
        source.droppedHead = true
        this.drops.push(popResource(Math.floor(m.pos.x), Math.floor(m.pos.y), Math.floor(m.pos.z), { item: `minecraft:${head}`, count: 1 }))
      }
      m.body.velocity.x += h.push.x
      m.body.velocity.y += h.push.y
      m.body.velocity.z += h.push.z
    }
    this.dragons.blast(center, r, damage, { source: opts.from, byPlayer: opts.byPlayer }) // v35
    this.frames.blast(center, r, (at) => lineOfSight(shape, center, at)) // v36
    // v21：点着的 TNT 不怕炸，只会被推开（方向按脚下算，它没有眼睛）；经验球和掉落物一样只有 5 点生命值
    for (const t of this.entities.tnts) {
      const h = t.removed ? null : explosionHit(shape, center, r, t.pos, t.pos.y, TNT_SIZE.width, TNT_SIZE.height)
      if (!h) continue
      t.velocity.x += h.push.x
      t.velocity.y += h.push.y
      t.velocity.z += h.push.z
    }
    // v22：正在掉的沙子也一样
    for (const f of this.entities.falling) {
      const h = f.removed ? null : explosionHit(shape, center, r, f.pos, f.pos.y + FALLING_SIZE.height * 0.85, FALLING_SIZE.width, FALLING_SIZE.height)
      if (!h) continue
      f.velocity.x += h.push.x
      f.velocity.y += h.push.y
      f.velocity.z += h.push.z
    }
    // v25：矿车会被炸碎；TNT 矿车会被引着
    for (const c of [...this.entities.carts]) {
      const h = c.removed ? null : explosionHit(shape, center, r, c.pos, c.pos.y + CART_SIZE.height * 0.85, CART_SIZE.width, CART_SIZE.height)
      if (!h) continue
      this.entities.hurtCart(c, h.damage, { ignites: true })
      c.velocity.x += h.push.x
      c.velocity.y += h.push.y
      c.velocity.z += h.push.z
    }
    for (const o of this.entities.orbs) {
      const h = explosionHit(shape, center, r, o.pos, o.pos.y + 0.425, 0.5, 0.5)
      if (h && h.damage >= 5) o.removed = true
    }
    this.drops = this.drops.filter((d) => {
      const h = explosionHit(shape, center, r, d.pos, d.pos.y + 0.2125, 0.25, 0.25)
      if (!h) return true
      if (h.damage >= 5) {
        d.removed = true
        return false
      }
      d.vel.x += h.push.x
      d.vel.y += h.push.y
      d.vel.z += h.push.z
      return true
    })
    // 方块：打乱顺序（原版 Util.shuffle），炸掉、掉东西
    for (let i = blocks.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[blocks[i], blocks[j]] = [blocks[j], blocks[i]]
    }
    const lost: [number, number, number, number][] = []
    for (const [bx, by, bz] of blocks) {
      const s = this.terrain.getBlock(bx, by, bz)
      if (s === null || s === BlockType.air || !BLOCKS[BLOCK_OF[s]].breakable) continue
      const be = this.terrain.blockEntities.remove(bx, by, bz)
      const box = isBox(NAME_BY_STATE[s])
      if (box) this.drops.push(popResource(bx, by, bz, packBox(NAME_BY_STATE[s], be))) // v36
      else if (be) for (const st of be.items) if (st) this.drops.push(...dropContents(bx, by, bz, st))
      if (be?.kind === 'furnace') this.dropFurnaceXp(be, bx + 0.5, by + 0.5, bz + 0.5)
      // 网格等这一帧结束一起重建（v21：TNT 一炸两三百格）
      this.terrain.updateBlock(bx, by, bz, BlockType.air, false)
      // v21：旁边的 TNT 点着，引线很短，也不掉东西（原版 TntBlock.wasExploded）
      if (NAME_BY_STATE[s] === 'minecraft:tnt') this.entities.primeTnt(bx, by, bz, chainFuse(), opts.damage === 'player_explosion')
      else if (!box) lost.push([bx, by, bz, s])
    }
    void this.dropExploded(lost, opts.decay === false ? undefined : r)
    if (opts.fire)
      for (const [bx, by, bz] of blocks) {
        if (Math.floor(Math.random() * 3) !== 0) continue
        const below = this.terrain.getBlock(bx, by - 1, bz)
        if (this.terrain.getBlock(bx, by, bz) !== BlockType.air || below === null || !SOLID[below]) continue
        const soul = /soul_(sand|soil)$/.test(NAME_BY_BLOCK[BLOCK_OF[below]])
        this.setAndUpdate(bx, by, bz, parseState(soul ? 'minecraft:soul_fire' : 'minecraft:fire')!)
      }
    this.onExplode?.(x, y, z, r)
  }

  /**
   * 炸掉的方块掉东西：r 给了就每样 1 / r 的概率留下。同样的东西先并成一堆再掉（原版 addOrAppendStack，一堆最多 16 个），
   * 不然 TNT 炸一下石头地上就是一百多个掉落物
   */
  private async dropExploded(lost: [number, number, number, number][], r?: number): Promise<void> {
    const loot = hasLootTables()
    if (loot) await Promise.all([...new Set(lost.map(([, , , s]) => blockLootTable(NAME_BY_BLOCK[BLOCK_OF[s]])))].map(loadLootTable))
    const keep = () => r === undefined || Math.random() <= 1 / r
    const piles: { at: [number, number, number]; st: ItemStack }[] = []
    for (const [x, y, z, s] of lost) {
      let stacks = loot ? lootTables.blockDrops(s, undefined, r) : null
      stacks ??= builtinLoot(s, undefined)?.filter(keep) ?? null
      if (stacks === null) {
        const item = itemOfBlock(s)
        stacks = item && keep() ? [{ item, count: 1 }] : []
      }
      for (const st of stacks) {
        let left = st.count
        const max = Math.min(16, maxStack(st.item))
        for (const p of piles) {
          if (left <= 0) break
          const n = sameItem(p.st, st) ? Math.min(left, max - p.st.count) : 0
          if (n <= 0) continue
          p.st = withCount(p.st, p.st.count + n)
          left -= n
        }
        if (left > 0) piles.push({ at: [x, y, z], st: withCount(st, left) })
      }
    }
    for (const { at, st } of piles) this.drops.push(popResource(...at, st))
  }

  /** 刷怪看到的世界（还没出生、没有地形信息时不刷） */
  private naturalWorld(): NaturalWorld | null {
    const info = this.terrain.info
    if (!this.spawned || !info || !this.doMobSpawning) return null
    const terrain = this.terrain
    const p = this.player.pos
    return {
      hostile: this.hostileWorld(),
      difficulty: this.difficulty,
      minY: info.minY,
      state: (x, y, z) => terrain.getBlock(x, y, z) ?? BlockType.air,
      surface: (x, z) => terrain.topNonAirY(x, z),
      slimy: (x, y, z) => this.spawnersAt(x, y, z)?.slimy ?? false,
      cost: (x, y, z, type) => this.spawnersAt(x, y, z)?.costs?.[`minecraft:${type}`],
      seed: BigInt(info.seed),
      moonPhase: moonPhase(terrain.dayTime),
      allow: (m) => !this.scripts?.listens('spawn') || !this.scripts.emit('spawn', { entity: `minecraft:${m.kind}`, x: m.pos.x, y: m.pos.y, z: m.pos.z, spawner: null }).cancelled,
      monsters: (x, y, z) => this.monsterSpawners(x, y, z),
      chunks: () => {
        const out: [number, number][] = []
        for (const c of terrain.chunks.values()) if (c.light) out.push([c.cx, c.cz])
        return out
      },
      player: this.vitals.dead ? null : { x: p.x, y: p.y, z: p.z },
      spawn: this.spawnCenter,
      mobs: this.entities.mobs,
      random: Math.random
    }
  }

  /** 每个区块里每个 4×4×4 小格会刷哪些怪物（Worker 算，第一次问的时候还没有，返回 null） */
  private spawners = new Map<string, Result<'monsterSpawners'> | null>()
  private monsterSpawners(x: number, y: number, z: number): CreatureSpawner[] | null {
    return this.spawnersAt(x, y, z)?.list ?? null
  }
  private spawnersAt(x: number, y: number, z: number): { list: CreatureSpawner[]; slimy: boolean; costs?: Record<string, SpawnCost> } | null {
    const cx = Math.floor(x / 16)
    const cz = Math.floor(z / 16)
    const key = `${cx},${cz}`
    const v = this.spawners.get(key)
    if (v === undefined) {
      this.spawners.set(key, null)
      if (this.spawners.size > 4096) this.spawners.clear()
      this.terrain.pool.call('monsterSpawners', { cx, cz }).then((r) => this.spawners.set(key, r), () => this.spawners.delete(key))
      return null
    }
    if (!v) return null
    const qy = (y - (this.terrain.info?.minY ?? -64)) >> 2
    const i = v.cells[(qy * 4 + ((z & 15) >> 2)) * 4 + ((x & 15) >> 2)]
    // v29：要塞里、要塞的下界砖上面，刷的是要塞的怪
    const f = v.fortress
    if (f && inFortress(f, x, y, z, NAME_BY_STATE[this.terrain.getBlock(x, y - 1, z) ?? 0] === 'minecraft:nether_bricks')) return { list: f.monsters, slimy: false, costs: v.costs[i] }
    return v.lists[i] ? { list: v.lists[i], slimy: v.slimy[i], costs: v.costs[i] } : null
  }

  /** 换世界时清掉缓存的刷怪表 */
  resetSpawners(): void {
    this.spawners.clear()
  }

  /** 面朝方向（F3 用），和原版一样用 东南西北 */
  get facing(): string {
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.head.quaternion)
    if (Math.abs(dir.x) > Math.abs(dir.z)) return dir.x > 0 ? 'east (+X)' : 'west (-X)'
    return dir.z > 0 ? 'south (+Z)' : 'north (-Z)'
  }
}

export { collisionBoxes }

/** 只是水或岩浆（不是含水的方块）：准星穿过去（v9：含水的楼梯、海草也能选中了） */
const isPureFluid = (s: number) => NAME_BY_STATE[s] === 'minecraft:water' || NAME_BY_STATE[s] === 'minecraft:lava'

/** 死亡信息（原版 death.attack.*，这里只写了会遇到的几种） */
const DEATH_MESSAGES: Record<string, string> = {
  fall: '摔死了',
  stalagmite: '被石笋刺穿了',
  drown: '淹死了',
  lava: '试图在熔岩里游泳',
  onFire: '被烧死了',
  inFire: '浴火焚身',
  hotFloor: '发现了地板是熔岩做的',
  inWall: '在墙里窒息而亡',
  outOfWorld: '掉出了这个世界',
  cactus: '被戳死了',
  sweetBerryBush: '被甜浆果丛戳死了',
  starve: '饿死了',
  magic: '被魔法杀死了',
  indirectMagic: '被魔法杀死了',
  wither: '凋零了',
  lightningBolt: '被闪电击中',
  anvil: '被坠落的铁砧压扁了',
  fireball: '被火球烧死了'
}
/** 从什么上摔下来（v13，原版 death.fell.accident.*，zh_cn） */
const FELL_FROM: Record<string, string> = {
  ladder: '梯子',
  vine: '藤蔓',
  weeping_vines: '垂泪藤',
  weeping_vines_plant: '垂泪藤',
  twisting_vines: '缠怨藤',
  twisting_vines_plant: '缠怨藤',
  scaffolding: '脚手架'
}

/** 原版 Direction.toYRot：南 0、西 90、北 180、东 270 */
const FACING_YROT: Record<Facing, number> = { south: 0, west: 90, north: 180, east: 270 }

function deathMessage(type: string | null, by: string | null, climbed: string | null = null): string {
  const id = type ? (DAMAGE[type]?.message ?? type) : 'generic'
  if (id === 'fall' && climbed) return `玩家从${FELL_FROM[climbed] ?? '某个可攀爬物'}上摔了下来`
  // v11.1：被怪物杀死（原版 death.attack.mob / arrow / explosion.player，zh_cn）
  if (by && id === 'mob') return `玩家被${by}杀死了`
  if (by && id === 'fireball') return `玩家被${by}用火球烧死了` // v30
  if (by && id === 'arrow') return `玩家被${by}射杀`
  if (by && id === 'explosion.player') return `玩家被${by}炸死了`
  // v13：下界、末地里睡觉（原版 death.attack.badRespawnPoint，链接文字加方括号）
  if (id === 'badRespawnPoint') return '玩家被[刻意的游戏设计]杀死了'
  if (id === 'explosion' || id === 'explosion.player') return '玩家爆炸了'
  return '玩家' + (DEATH_MESSAGES[id] ?? '死了')
}

/** 准星认的形状有多高：铁轨很矮，上面的矿车才点得到（原版 BaseRailBlock.getShape）；别的方块还是按整格算 */
const outline = (s: number): number => (!isRail(s) ? 1 : isSlope(shapeOf(s)) ? 0.5 : 0.125)

/** 能吃能喝的（v26：药水喝 32 tick，剩个空瓶，什么时候都能喝） */
const POTION_DRINK: FoodInfo = { nutrition: 0, saturation: 0, ticks: 32, canAlwaysEat: true, drink: true, remainder: GLASS_BOTTLE }
const edible = (st: ItemStack | null): FoodInfo | undefined => (!st ? undefined : st.item === 'minecraft:potion' ? POTION_DRINK : FOODS[st.item])

const NO_SIGHT: Sight = { nightVision: 0, blind: null }

/** 弓能用的箭 */
const isArrow = (item: string | undefined): boolean => item === 'minecraft:arrow' || item === TIPPED_ARROW

/** 羊吃草：草方块变成泥土 */
const GRASS = { tall: BlockType.short_grass, dirt: BlockType.dirt }

/** 准星点中的面 → 方向名（v16，给 mod 脚本） */
function faceOf(nx: number, ny: number, nz: number): Face {
  return ny > 0 ? 'up' : ny < 0 ? 'down' : nx > 0 ? 'east' : nx < 0 ? 'west' : nz > 0 ? 'south' : 'north'
}
