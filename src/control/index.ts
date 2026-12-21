import * as THREE from 'three'
import type { PlayerSave } from '../save/store'
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js'
import Player, { PHYSICS } from '../player'
import type Terrain from '../terrain'
import { BLOCK_OF, BLOCKS, BlockType, FLUIDS, FluidKind, HARDNESS, HOTBAR, NAME_BY_BLOCK, NAME_BY_STATE, NEEDS_TOOL, propOf } from '../terrain/blocks'
import { dropContents, ItemEntity, popResource, scatterItem, throwItem } from '../items/entities'
import { Inventory } from '../items/inventory'
import { destroyProgress } from '../items/mining'
import { canBreakInCreative, damageOnAttack, damageTool, isCorrectTool, miningSpeed } from '../items/tools'
import { blockOfItem, itemOfBlock, type ItemStack } from '../items/items'
import { hasLootTables, loadLootTable, lootTables } from '../items/lootLoader'
import { chestPartnerDir, DIR_VEC, dirOf, placement, useBlock, type PlaceWorld } from '../terrain/placement'
import { isConductor, useRedstone } from '../terrain/redstone'
import { hasBlockEntity } from '../items/containers'
import { type MoveInput } from './movement'
import { livingTick, type LivingWorld } from '../player/living'
import { DAMAGE, damageHas, EXHAUSTION, FOODS, Vitals, type Difficulty } from '../player/vitals'
import { EntityManager } from '../entity'
import type { Mob, MobWorld } from '../entity/mob'
import { mobTarget, type HostileWorld, type Monster } from '../entity/monster'
import { Arrow, type ArrowTarget, type ArrowWorld } from '../entity/arrow'
import { armorSlotOf, armorStats, hurtArmor } from '../items/armor'
import { bowFov, bowPower } from '../items/bow'
import type { NaturalWorld } from '../entity/natural'
import type { CreatureSpawner } from '../entity/spawn'
import { explodedBlocks, explosionHit } from '../entity/explosion'
import { lineOfSight } from '../entity/clip'
import { fixedTime, serverSkyDarken } from '../sky/formulas'
import { cos as mthCos } from '../terrain/worldgen/math/Mth'
import { attackDamage, attackStrength, weaponStats } from '../entity/combat'
import { AABB, collides, EMPTY, FULL_CUBE, type Vec3 } from './physics'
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
  onOpenScreen: ((screen: { kind: 'crafting_table' } | { kind: 'container'; x: number; y: number; z: number }) => void) | null = null
  /** 生命值、饥饿、氧气、着火、药水效果（v10.4） */
  vitals = new Vitals()
  /** 动物（v11） */
  entities: EntityManager
  /** 准星对着的动物（v11）：比方块近时它优先，左键打它、右键剪毛 / 挤奶 */
  mobTarget: Mob | null = null
  /** 攻击冷却（v11，原版 attackStrengthTicker）：上次攻击 / 换物品以后过了多少 tick */
  attackTicker = 0
  private lastHeld: string | undefined
  /** 正在吃 / 喝的东西（v10.4，原版 useItem）：哪一格、什么、还剩几 tick */
  /**
   * 正在用的东西（按住右键）：吃（v10.4）、拉弓（v12）。remaining / total 给 HUD 画进度；
   * 弓没有用完的时候，ticks 是拉了多少 tick（原版 getTicksUsingItem），total 是 20（拉满）
   */
  using: { slot: number; item: string; remaining: number; total: number; kind?: 'eat' | 'bow'; ticks?: number } | null = null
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
      natural: () => this.naturalWorld()
    })
    this.world = {
      // 没加载的区块当作实心，防止掉进还没生成的地方
      // v8.1：每个状态用原版的碰撞箱（台阶、栅栏、雪层、灵魂沙……），见 collisionBoxes
      shape: (x, y, z) => {
        const b = terrain.getBlock(x, y, z)
        return b === null ? FULL_CUBE : collisionBoxes(b)
      },
      block: (x, y, z) => terrain.getBlock(x, y, z) ?? BlockType.bedrock,
      get minY() {
        return terrain.info?.minY ?? -64
      }
    }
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
    this.player.pos = { x, y, z }
    this.player.prevPos = { x, y, z }
    this.player.velocity = { x: 0, y: 0, z: 0 }
  }

  /** 朝向（绕 y 轴的角度，弧度） */
  get yaw(): number {
    return new THREE.Euler().setFromQuaternion(this.head.quaternion, 'YXZ').y
  }

  // ---------------------------------------------------------------- 输入

  initKeyboard = () => {
    document.addEventListener('keydown', (e) => {
      if (!this.control.isLocked) return
      if (e.code === 'F3' || e.code === 'Tab') e.preventDefault()
      if (e.repeat) return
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
      if (this.vitals.dead) return
      // v11：准星对着动物：左键打，右键用手上的东西（剪刀剪毛、桶挤奶）；没用上的话接着走下面（比如拿着食物就吃）
      if (this.control.isLocked && this.mobTarget) {
        if (e.button === 0) return this.attack(this.mobTarget)
        if (e.button === 2 && this.interactMob(this.mobTarget)) return
      }
      // v10.4：右键先“用”准星对着的方块（开门、开箱子、放方块）；什么都没发生（手上是食物，或者对着空气）就开始吃
      if (e.button === 2 && this.control.isLocked && (!this.target || !this.placeBlock())) this.startUsing()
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
    const k = this.keys
    const axis = (a: string, b: string) => (k.has(a) ? 1 : 0) - (k.has(b) ? 1 : 0)
    return {
      forward: axis('KeyW', 'KeyS'),
      left: axis('KeyA', 'KeyD'),
      jump: k.has('Space'),
      sneak: k.has('ShiftLeft') || k.has('ShiftRight'),
      sprint: k.has('KeyR') || this.sprintByDoubleTap,
      yaw: this.yaw,
      usingItem: this.using !== null,
      canSprint: this.mode === 'creative' || this.vitals.food.foodLevel > 6
    }
  }

  // ---------------------------------------------------------------- 挖 / 放

  /** 方块世界的读接口（v9，给 terrain/placement.ts 用） */
  private placeWorld: PlaceWorld = { get: (x, y, z) => this.terrain.getBlock(x, y, z) }
  /** 写一格并通知邻居（v9）：门的另一半、栅栏的连接、楼梯拐弯……；v9.1 起红石也跟着算（Terrain.updateBlock） */
  private setAndUpdate = (x: number, y: number, z: number, s: number) => this.terrain.updateBlock(x, y, z, s)

  breakBlock = () => {
    const t = this.target!
    const type = this.terrain.getBlock(t.x, t.y, t.z)
    if (type === null || !BLOCKS[BLOCK_OF[type]].breakable) return
    // v10.3：箱子、熔炉里的东西撒出来（创造模式也撒，原版 Containers.dropContents 不看游戏模式）
    const be = this.terrain.blockEntities.remove(t.x, t.y, t.z)
    if (be) for (const st of be.items) if (st) this.drops.push(...dropContents(t.x, t.y, t.z, st))
    // 含水的方块挖掉以后留下水（原版：方块没了，流体状态还在）
    this.setAndUpdate(t.x, t.y, t.z, FLUIDS[type].kind === FluidKind.water && FLUIDS[type].source && BLOCK_OF[type] !== BlockType.water ? BlockType.water : BlockType.air)
    if (this.mode !== 'survival') return
    // v10.1：要用工具的方块，手上不是对的工具就不掉东西（原版 Player.hasCorrectToolForDrops）
    const held = this.held
    // v10.4：挖掉一块加 0.005 消耗度——只在会掉东西时（原版是在 Block.playerDestroy 里加的，手上工具不对就不调用它）
    if (!NEEDS_TOOL[type] || isCorrectTool(held?.item, type)) {
      this.dropLoot(t.x, t.y, t.z, type, held?.item)
      this.vitals.causeExhaustion(EXHAUSTION.mine)
    }
    // 工具掉耐久，用完就坏了（原版 ItemStack.mineBlock → hurtAndBreak）
    if (held && !damageTool(held, HARDNESS[type])) this.inventory.slots[this.slot] = null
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
  private async dropLoot(x: number, y: number, z: number, s: number, tool?: string) {
    const name = NAME_BY_BLOCK[BLOCK_OF[s]].replace('minecraft:', 'minecraft:blocks/')
    let stacks: ItemStack[] | null = null
    if (hasLootTables()) {
      await loadLootTable(name)
      stacks = lootTables.blockDrops(s, tool)
    }
    if (stacks === null) {
      const item = itemOfBlock(s)
      stacks = item ? [{ item, count: 1 }] : []
    }
    for (const st of stacks) this.drops.push(popResource(x, y, z, st))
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
    const m = this.mining
    if (!m || m.x !== t.x || m.y !== t.y || m.z !== t.z || m.state !== s) this.mining = { x: t.x, y: t.y, z: t.z, state: s, progress: 0 }
    // v10.1：手上的工具决定挖得多快、能不能掉东西（items/tools.ts）
    const tool = this.held?.item
    const noDrops = NEEDS_TOOL[s] === 1 && !isCorrectTool(tool, s)
    this.mining!.progress += destroyProgress(HARDNESS[s], noDrops, this.player.onGround, this.player.underWater, miningSpeed(tool, s))
    if (this.mining!.progress >= 1) {
      this.breakBlock()
      this.mining = null
      this.destroyDelay = 5
    }
  }

  /** 地上的物品：物理、被捡起来（原版 Player.touch → ItemEntity.playerTouch：玩家的碰撞箱四周放大 1、上下 0.5） */
  private tickDrops() {
    const inWater = (p: Vec3) => {
      const b = this.terrain.getBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))
      return b !== null && FLUIDS[b].kind === FluidKind.water
    }
    const pb = AABB.body(this.player.pos, this.player.body.width, this.player.body.height)
    const reach = new AABB(pb.minX - 1, pb.minY - 0.5, pb.minZ - 1, pb.maxX + 1, pb.maxY + 0.5, pb.maxZ + 1)
    for (const d of this.drops) {
      // 没加载的区块里的物品不动
      if (this.terrain.getBlock(Math.floor(d.pos.x), Math.floor(d.pos.y), Math.floor(d.pos.z)) === null) continue
      d.tick(this.world.shape, inWater)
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
    // v9：右键先“用”方块（开关门、活板门、栅栏门），按着 Shift 时不用、直接放
    if (!this.keys.has('ShiftLeft') && !this.keys.has('ShiftRight')) {
      const s = this.terrain.getBlock(t.x, t.y, t.z)
      // v9.1：拉杆、按钮、中继器
      // v10.1：工作台打开 3×3 合成界面
      if (s !== null && NAME_BY_BLOCK[BLOCK_OF[s]] === 'minecraft:crafting_table' && this.onOpenScreen) {
        this.onOpenScreen({ kind: 'crafting_table' })
        return true
      }
      // v10.3：箱子、木桶、熔炉打开界面（箱子上面压着能导电的方块打不开，原版 ChestBlock.isChestBlockedAt；大箱子两半都要看）
      if (s !== null && hasBlockEntity(NAME_BY_BLOCK[BLOCK_OF[s]]) && this.onOpenScreen) {
        if (!this.chestBlocked(t.x, t.y, t.z, s)) this.onOpenScreen({ kind: 'container', x: t.x, y: t.y, z: t.z })
        return true
      }
      const used = s === null ? null : (useRedstone(s) ?? useBlock(s, this.yaw))
      if (used !== null) {
        this.setAndUpdate(t.x, t.y, t.z, used)
        return true
      }
    }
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
    for (const [x, y, z, s] of result) this.terrain.updateBlock(x, y, z, s)
    if (this.mode === 'survival') this.inventory.take(this.slot, 1)
    return true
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
    const item = itemOfBlock(s)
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
  private startUsing(): void {
    const held = this.held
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
    const food = held && FOODS[held.item]
    if (!food || this.using || this.useDelay > 0 || !this.vitals.canEat(food)) return
    this.using = { slot: this.slot, item: held.item, remaining: food.ticks, total: food.ticks }
  }

  /**
   * 每 tick：按着右键就一直吃；换了格子、松开右键就停下（进度清零）。
   * 剩余 tick 减到 0 吃完（原版 updateUsingItem → completeUsingItem）
   */
  private tickUsing(): void {
    if (this.useDelay > 0) this.useDelay--
    const u = this.using
    if (!u) {
      if (this.rightDown && this.control.isLocked && !this.vitals.dead && (!this.target || this.held?.item && (FOODS[this.held.item] || this.held.item === 'minecraft:bow'))) this.startUsing()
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
    if (!this.rightDown || !this.control.isLocked || this.vitals.dead || this.slot !== u.slot || this.held?.item !== u.item) {
      this.using = null
      return
    }
    if (--u.remaining > 0) return
    this.using = null
    this.useDelay = 4
    const food = FOODS[u.item]
    this.vitals.eat(food)
    if (food.teleport) this.teleportRandomly(food.teleport)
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
      let y = Math.min(Math.max(p.pos.y + Math.floor(Math.random() * diameter) - diameter / 2, minY), maxY)
      const z = p.pos.z + (Math.random() - 0.5) * diameter
      const bx = Math.floor(x)
      const bz = Math.floor(z)
      if (this.terrain.getBlock(bx, Math.floor(y), bz) === null) continue
      let by = Math.floor(y)
      while (by > minY && !collisionBoxes(this.world.block(bx, by - 1, bz)).length) by--
      if (!collisionBoxes(this.world.block(bx, by - 1, bz)).length) continue
      y = by
      const b = p.body
      const pos = { x, y, z }
      if (collides(pos, b.width, b.height, this.world.shape)) continue
      const box = AABB.body(pos, b.width, b.height)
      let liquid = false
      for (let yy = Math.floor(box.minY); yy <= Math.floor(box.maxY); yy++) if (FLUIDS[this.world.block(bx, yy, bz)].kind !== FluidKind.none) liquid = true
      if (liquid) continue
      this.teleport(x, y, z)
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
    // 先让 UI 关掉背包（手上、合成格子里的东西放回背包），再一起撒出去
    this.onDeath?.(deathMessage(this.vitals.lastDamage, this.vitals.lastAttacker))
    const eye = this.eyePosition
    for (const slots of [this.inventory.slots, this.inventory.armor])
      slots.forEach((st, i) => {
        if (!st) return
        this.drops.push(scatterItem(eye, st))
        slots[i] = null
      })
    if (this.cursor) {
      this.drops.push(scatterItem(eye, this.cursor))
      this.cursor = null
    }
  }

  /** 重生：满血满饥饿值，回到出生点附近（原版重生点；没有床，所以总是世界出生点） */
  respawn(): void {
    this.vitals.respawn()
    this.deathHandled = false
    const p = this.player
    p.velocity = { x: 0, y: 0, z: 0 }
    p.flying = false
    p.sprinting = false
    p.stuck = null
    this.resume = null
    this.spawned = false
    // 先瞬移到出生点上空，让那边的区块加载起来（死的地方可能很远），trySpawn 再找落脚的地方
    this.teleport(this.spawnCenter.x + 0.5, p.pos.y, this.spawnCenter.z + 0.5)
  }

  // ---------------------------------------------------------------- 出生点

  /**
   * 在原点附近找一块陆地站上去。区块还没生成好时返回 false，下一帧再试。
   * 出生点周围全是海时，就在海面上空开着飞行模式出生。
   */
  trySpawn = (): boolean => {
    const info = this.terrain.info
    if (!info) return false
    // v8：存档里有玩家的位置 → 回到那里（等脚下的区块点亮了再开始物理，免得掉下去）
    const r0 = this.resume
    if (r0) {
      this.teleport(r0.x, r0.y, r0.z)
      this.head.rotation.set(r0.pitch, r0.yaw, 0)
      this.player.flying = r0.flying
      return !!this.terrain.getChunk(Math.floor(r0.x), Math.floor(r0.z))?.light
    }
    const { x: sx, z: sz } = this.spawnCenter
    for (let r = 0; r <= 48; r += 4) {
      for (let i = 0; i < Math.max(1, r * 2); i++) {
        const a = (i / Math.max(1, r * 2)) * Math.PI * 2
        const x = sx + Math.floor(Math.cos(a) * r)
        const z = sz + Math.floor(Math.sin(a) * r)
        // 下界有基岩天花板：从天花板下面往下找落脚点（v5.2）
        const top = /nether/.test(info.settings) ? this.terrain.floorBelow(x, z, 120) : this.terrain.topSolidY(x, z)
        if (top === null) {
          if (!this.terrain.getChunk(x, z)) return false // 还没加载
          continue
        }
        if (top >= info.seaLevel || /end/.test(info.settings)) {
          this.teleport(x + 0.5, top + 1, z + 0.5)
          return true
        }
      }
    }
    this.teleport(sx + 0.5, info.seaLevel + 10, sz + 0.5)
    this.player.flying = true
    return true
  }

  /** 存档里的玩家（v8）：出生时直接回到这里 */
  resume: PlayerSave | null = null
  /** 没有存档的玩家时，在这一点附近找地方出生（v8：原版存档的出生点；生成的世界是原点） */
  spawnCenter = { x: 0, z: 0 }

  /** 存档用（v8）：玩家现在的位置、朝向、是否在飞 */
  get saveState(): PlayerSave {
    const p = this.player.pos
    return { x: p.x, y: p.y, z: p.z, yaw: this.head.rotation.y, pitch: this.head.rotation.x, flying: this.player.flying, vitals: this.vitals.toJSON() }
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
    }
    this.render(this.acc / PHYSICS.TICK)
    this.updateTarget()
  }

  /** 一个 tick：物理 + 镜头的平滑量 */
  private tick() {
    const p = this.player
    const v = this.vitals
    // v10.4：移动 + 摔落、溺水、着火、饥饿（player/living.ts）
    livingTick(p, v, this.readInput(), this.world)
    if (v.dead && !this.deathHandled) this.die()
    // v11：攻击冷却；换了手上的东西重新开始（原版 Player.tick 里比较主手物品）
    this.attackTicker++
    if (this.held?.item !== this.lastHeld) {
      this.lastHeld = this.held?.item
      this.attackTicker = 0
    }
    this.entities.tick()
    this.terrain.tick()
    // v10：挖方块、地上的物品
    if (this.mode === 'survival' && !v.dead) this.tickMining()
    this.tickUsing()
    this.updateArmor()
    this.pickUpArrows()
    this.tickDrops()
    if (!p.sprinting) this.sprintByDoubleTap = false // 撞墙停下后，要重新双击才能再跑

    this.prevEye = this.eye
    this.eye += (p.body.eye - this.eye) * 0.5

    // 视野：飞行 ×1.1；移动速度属性 / 0.1 → (h + 1) / 2，疾跑时 (1.3 + 1) / 2 = 1.15
    let fov = p.flying ? 1.1 : 1
    fov *= (p.speedAttribute / PHYSICS.WALK_SPEED + 1) / 2
    // v12：拉弓时视野变窄（原版 getFieldOfViewModifier：1 - min(拉的 tick / 20, 1)² × 0.15）
    if (this.using?.kind === 'bow') fov *= bowFov(this.using.ticks!)
    this.prevFovMod = this.fovMod
    this.fovMod += (fov - this.fovMod) * 0.5
  }

  /** 把插值后的位置、朝向、摇晃、视野放到相机上。t = 0..1，表示在两个 tick 之间的位置 */
  private render(t: number) {
    const p = this.player
    const lerp = (a: number, b: number) => a + (b - a) * t
    const eye = lerp(this.prevEye, this.eye)
    this.camera.position.set(lerp(p.prevPos.x, p.pos.x), lerp(p.prevPos.y, p.pos.y) + eye, lerp(p.prevPos.z, p.pos.z))
    this.camera.quaternion.copy(this.head.quaternion)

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
    if (Math.abs(this.camera.fov - fov) > 1e-3) {
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
    }
  }

  /** 射线从眼睛出发（不带摇晃），方向是头的朝向 */
  private updateTarget() {
    const p = this.player
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.head.quaternion)
    const t = this.acc / PHYSICS.TICK
    const ox = p.prevPos.x + (p.pos.x - p.prevPos.x) * t
    const oy = p.prevPos.y + (p.pos.y - p.prevPos.y) * t + this.prevEye + (this.eye - this.prevEye) * t
    const oz = p.prevPos.z + (p.pos.z - p.prevPos.z) * t
    this.target = raycast(ox, oy, oz, dir.x, dir.y, dir.z, this.reach, (x, y, z) => {
      const b = this.terrain.getBlock(x, y, z)
      return b !== null && b !== BlockType.air && !isPureFluid(b)
    })
    // 射线打在面上的那一点（v9：放台阶、楼梯、门时要知道点在面上哪个位置）
    if (this.target) this.hit = [ox + dir.x * this.target.distance, oy + dir.y * this.target.distance, oz + dir.z * this.target.distance]
    // v11：动物比方块近就选动物（攻击距离 3，创造模式 5；原版 entity_interaction_range）
    const reach = Math.min(this.mode === 'creative' ? 5 : 3, this.target?.distance ?? Infinity)
    this.mobTarget = this.entities.pick({ x: ox, y: oy, z: oz }, dir, reach)?.mob ?? null
    if (this.mobTarget) this.target = null
    if (this.target) this.terrain.highlight.show(this.target.x, this.target.y, this.target.z)
    else this.terrain.highlight.hide()
  }

  // ---------------------------------------------------------------- 打动物（v11）

  /** 攻击冷却的进度 0..1（原版 getAttackStrengthScale(0.5)；HUD 准星下面的小条用） */
  get attackStrength(): number {
    return attackStrength(this.attackTicker, weaponStats(this.held?.item).speed)
  }

  /**
   * 左键打（原版 Player.attack，数的部分在 entity/combat.ts）：
   * 打中了：疾跑一击多一级击退然后停止疾跑；加 0.1 消耗度；剑掉 1 点耐久，别的工具掉 2 点
   */
  private attack(m: Mob): void {
    const p = this.player
    const w = weaponStats(this.held?.item)
    const h = attackStrength(this.attackTicker, w.speed)
    this.attackTicker = 0
    const a = attackDamage(w.damage, h, {
      falling: this.vitals.fallDistance > 0,
      onGround: p.onGround,
      inWater: p.inWater,
      sprinting: p.sprinting,
      blind: this.vitals.effects.has('blindness')
    })
    if (a.damage <= 0) return
    const yaw = Math.PI - this.head.rotation.y // 原版 yRot（弧度）
    if (!m.hurtByPlayerAttack(a.damage, p.pos, a.sprintKnockback ? 1 : 0, yaw)) return
    if (a.sprintKnockback) {
      p.velocity.x *= 0.6
      p.velocity.z *= 0.6
      p.sprinting = false
    }
    this.vitals.causeExhaustion(0.1)
    const held = this.held
    if (held && this.mode === 'survival' && !damageOnAttack(held)) this.inventory.slots[this.slot] = null
  }

  /** 右键动物：剪刀剪羊毛、桶挤牛奶（原版 Sheep / Cow.mobInteract）。做了什么返回 true */
  private interactMob(m: Mob): boolean {
    const held = this.held
    if (!held || m.isBaby || m.dead) return false
    if (held.item === 'minecraft:shears' && m.kind === 'sheep' && !m.sheared) {
      this.entities.shear(m)
      if (this.mode === 'survival' && !damageOnAttack(held, 1)) this.inventory.slots[this.slot] = null
      return true
    }
    if (held.item === 'minecraft:bucket' && m.kind === 'cow') {
      // 原版 ItemUtils.createFilledResult：创造模式不消耗桶，背包里没有牛奶就加一桶
      const milk = { item: 'minecraft:milk_bucket', count: 1 }
      if (this.mode === 'creative') {
        if (!this.inventory.slots.some((s) => s?.item === milk.item)) this.inventory.addStack(milk)
      } else if (held.count === 1) this.inventory.slots[this.slot] = milk
      else {
        this.inventory.take(this.slot, 1)
        if (this.inventory.addStack(milk) > 0) this.throwStack(milk)
      }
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
        targetable: this.mode === 'survival' && !this.vitals.dead,
        sneaking: this.player.pose === 'crouching',
        width: this.player.body.width,
        height: this.player.body.height
      },
      hostile: this.hostileWorld(),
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

  // ---------------------------------------------------------------- 弓和盔甲（v12）

  /** 背包里第一组箭（原版 Player.getProjectile：先看手上，再从第 0 格往后找） */
  private arrowSlot(): number {
    const held = this.inventory.slots[this.slot]
    if (held?.item === 'minecraft:arrow') return this.slot
    return this.inventory.slots.findIndex((s) => s?.item === 'minecraft:arrow')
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
    if (survival) {
      const i = this.arrowSlot()
      if (i < 0) return
      this.inventory.take(i, 1)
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
    a.pickup = survival ? 'allowed' : 'creative'
    this.entities.arrows.push(a)
    this.useDelay = 4
    if (survival) {
      const bow = this.inventory.slots[this.slot]
      if (bow && !damageOnAttack(bow, 1)) this.inventory.slots[this.slot] = null
    }
  }

  /** 玩家作为箭的目标（射手自己刚射出的箭射不到自己；别人的箭能射中他） */
  private playerTargetCache: ArrowTarget | null = null
  private playerArrowTarget(): ArrowTarget {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this
    return (this.playerTargetCache ??= {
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
        return this.hurtByMob({ name: a.ownerName === '玩家' ? '' : (a.ownerName ?? '') }, 'arrow', d, { x: this.player.pos.x - k.x, z: this.player.pos.z - k.z })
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
      if (this.mode === 'creative' || this.inventory.add('minecraft:arrow', 1) === 0) a.removed = true
    }
  }

  /** 身上穿的盔甲 → 护甲值、韧性（每 tick；原版装备变了就重新算属性） */
  private updateArmor(): void {
    const st = armorStats(this.inventory.armor)
    this.vitals.armor = st.armor
    this.vitals.toughness = st.toughness
    this.knockbackResistance = st.knockbackResistance
  }
  /** 击退抗性（v12：下界合金每件 0.1） */
  knockbackResistance = 0

  // ---------------------------------------------------------------- 怪物（v11.1）

  /** 爆炸了（main.ts 画烟） */
  onExplode: ((x: number, y: number, z: number, radius: number) => void) | null = null

  /**
   * 原版 Level.skyDarken（服务端 updateSkyBrightness）：
   * 0.5 + 2 × clamp(cos(太阳角度 × 2π), -0.25, 0.25) → (1 - 它) × 11 取整。白天 0，晚上 11，黄昏在中间
   */
  get skyDarken(): number {
    return serverSkyDarken(fixedTime(this.terrain.info?.settings ?? '') ?? this.terrain.dayTime, mthCos)
  }

  private hostileWorld(): HostileWorld {
    const darken = this.skyDarken
    const fixed = fixedTime(this.terrain.info?.settings ?? '') !== null
    return {
      difficulty: this.difficulty,
      skyDarken: darken,
      isDay: !fixed && darken < 4,
      light: (x, y, z) => this.terrain.lightAt(x, y, z),
      lineOfSight: (a, b) => lineOfSight(this.world.shape, a, b),
      attackPlayer: (m, damage) => this.hurtByMob(m, 'mob_attack', damage, m.pos),
      ignitePlayer: (ticks) => {
        if (this.mode === 'survival') this.vitals.ignite(ticks)
      },
      shoot: (a) => this.entities.arrows.push(a),
      explode: (m, x, y, z, r) => this.explode(m, x, y, z, r)
    }
  }

  /**
   * 玩家被怪物伤到（原版 LivingEntity.hurtServer）：伤害随难度变（vitals.ts）；这一下是“新的一击”（不是无敌时间里补的差值）
   * 就往远离 from 的方向退 0.4（原版 knockback：水平速度减半再加，在地上竖直速度变成至少 0.4）
   */
  private hurtByMob(m: { name: string }, type: string, damage: number, from: { x: number; z: number } | null): boolean {
    if (this.mode !== 'survival') return false
    if (!this.vitals.hurt(type, damage, m.name || undefined)) return false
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
      targets: () => [...(this.vitals.dead ? [] : [player]), ...this.entities.mobs.filter((m) => !m.dead).map(mobTarget)]
    }
  }

  /**
   * 爆炸（v11.1，原版 ServerExplosion.explode；数在 entity/explosion.ts）：
   * 先算哪些方块会炸掉，再伤到周围的生物（伤害、往外推），最后把方块炸掉、按战利品表掉东西（每样 1 / 半径 的概率留下）。
   * 地上的物品被炸到也会没（原版物品只有 5 点生命值）
   */
  private explode(source: Monster, x: number, y: number, z: number, r: number): void {
    const info = this.terrain.info
    const center = { x, y, z }
    const blocks = explodedBlocks({ block: this.world.block, minY: info?.minY ?? -64, maxY: (info?.minY ?? -64) + (info?.height ?? 384) }, x, y, z, r, Math.random)
    const shape = this.world.shape
    // 玩家：创造模式不受伤；在飞的创造模式玩家也不会被推
    const p = this.player
    const hp = explosionHit(shape, center, r, p.pos, p.pos.y + this.eye, p.body.width, p.body.height)
    if (hp) {
      this.hurtByMob(source, 'player_explosion', hp.damage, null)
      if (!(this.mode === 'creative' && p.flying)) {
        p.velocity.x += hp.push.x
        p.velocity.y += hp.push.y
        p.velocity.z += hp.push.z
      }
    }
    for (const m of this.entities.mobs) {
      if (m === source || m.dead) continue
      const b = m.body.body
      const h = explosionHit(shape, center, r, m.pos, m.pos.y + b.eye, b.width, b.height)
      if (!h) continue
      m.hurtBy('player_explosion', h.damage, { by: source.name })
      m.body.velocity.x += h.push.x
      m.body.velocity.y += h.push.y
      m.body.velocity.z += h.push.z
    }
    this.drops = this.drops.filter((d) => {
      const h = explosionHit(shape, center, r, d.pos, d.pos.y + 0.2125, 0.25, 0.25)
      if (!h) return true
      if (h.damage >= 5) return false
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
    for (const [bx, by, bz] of blocks) {
      const s = this.terrain.getBlock(bx, by, bz)
      if (s === null || s === BlockType.air || !BLOCKS[BLOCK_OF[s]].breakable) continue
      const be = this.terrain.blockEntities.remove(bx, by, bz)
      if (be) for (const st of be.items) if (st) this.drops.push(...dropContents(bx, by, bz, st))
      this.setAndUpdate(bx, by, bz, BlockType.air)
      this.dropExploded(bx, by, bz, s, r)
    }
    this.onExplode?.(x, y, z, r)
  }

  private async dropExploded(x: number, y: number, z: number, s: number, r: number) {
    let stacks: ItemStack[] | null = null
    if (hasLootTables()) {
      await loadLootTable(NAME_BY_BLOCK[BLOCK_OF[s]].replace('minecraft:', 'minecraft:blocks/'))
      stacks = lootTables.blockDrops(s, undefined, r)
    }
    if (stacks === null) {
      const item = itemOfBlock(s)
      stacks = item && Math.random() <= 1 / r ? [{ item, count: 1 }] : []
    }
    for (const st of stacks) if (st.count > 0) this.drops.push(popResource(x, y, z, st))
  }

  /** 刷怪看到的世界（还没出生、没有地形信息时不刷） */
  private naturalWorld(): NaturalWorld | null {
    const info = this.terrain.info
    if (!this.spawned || !info) return null
    const terrain = this.terrain
    const p = this.player.pos
    return {
      hostile: this.hostileWorld(),
      difficulty: this.difficulty,
      minY: info.minY,
      state: (x, y, z) => terrain.getBlock(x, y, z) ?? BlockType.air,
      surface: (x, z) => terrain.topNonAirY(x, z),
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
  private spawners = new Map<string, { lists: CreatureSpawner[][]; cells: Uint8Array } | null>()
  private monsterSpawners(x: number, y: number, z: number): CreatureSpawner[] | null {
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
    return v.lists[i] ?? null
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
  wither: '凋零了'
}
function deathMessage(type: string | null, by: string | null): string {
  const id = type ? (DAMAGE[type]?.message ?? type) : 'generic'
  // v11.1：被怪物杀死（原版 death.attack.mob / arrow / explosion.player，zh_cn）
  if (by && id === 'mob') return `玩家被${by}杀死了`
  if (by && id === 'arrow') return `玩家被${by}射杀`
  if (by && id === 'explosion.player') return `玩家被${by}炸死了`
  if (id === 'explosion' || id === 'explosion.player') return '玩家爆炸了'
  return '玩家' + (DEATH_MESSAGES[id] ?? '死了')
}

/** 羊吃草：草方块变成泥土 */
const GRASS = { tall: BlockType.short_grass, dirt: BlockType.dirt }
