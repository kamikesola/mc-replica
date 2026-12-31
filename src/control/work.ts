import { LEAD } from '../entity/leash'
import { sound, soundAt, within, wobble } from '../sound/bus'
import { broke, chipped, event, placed } from '../sound/blocks'
import { ladled } from '../sound/things'
import * as THREE from 'three'
import { complete, emptyFrame, withEye } from '../terrain/endPortal'
import { ROCKET } from './flight'
import { EnderEye } from '../entity/enderEye'
import type { ItemFrame } from '../entity/itemFrame'
import { shellBox } from '../entity/shulker'
import { BLOCK_OF, BLOCKS, BlockType, FLUIDS, FluidKind, HARDNESS, NAME_BY_BLOCK, NAME_BY_STATE, NEEDS_TOOL, parseState, propOf, withState } from '../terrain/blocks'
import { dropContents, popResource } from '../items/entities'
import { destroyProgress } from '../items/mining'
import { damageTool, isCorrectTool, miningSpeed } from '../items/tools'
import { blockOfItem, type ItemStack } from '../items/items'
import { facingOf, fitsHead, PISTON_HEAD } from '../terrain/piston'
import { chestPartnerDir, DIR_NAMES, DIR_VEC, type Dir, dirOf, opposite, placement, useBlock } from '../terrain/placement'
import { isConductor, toggleWire, useRedstone } from '../terrain/redstone'
import { isContainer } from '../items/containers'
import { isBox, unpackBox } from '../items/shulkerBox'
import { EXHAUSTION } from '../player/vitals'
import { guarded } from '../entity/piglins'
import { blockXp } from '../entity/orb'
import { ignitable } from '../terrain/fire'
import { catOn } from '../entity/cat'
import { toMud } from '../items/dispenser'
import { bucketLiquid, holdsWater, isSource, pour, scoop, useCauldron } from '../items/bucket'
import { digFactor } from '../player/effects'
import { GLASS_BOTTLE, isPotionItem, potionOf, WATER } from '../items/potions'
import { attributeValue, enchantBlockXp } from '../items/enchant'
import { blockInfo, type Face } from '../mod/script'
import { isBed } from '../player/bed'
import { collides, noCollision, EMPTY } from './physics'
import { raycast, type RayHit } from './raycast'
import { collisionBoxes } from './shapes'
import type { Person } from './person'
import { isPureFluid } from './aim'

const ENDER_EYE = 'minecraft:ender_eye'
/** 末影之眼找哪些结构（worldgen/structure/structures.ts 的 EYE_TARGETS；那边是 Worker 里的代码，主线程不引进来） */
const EYE_TARGETS = '#minecraft:eye_of_ender_located'

/**
 * 一个人对方块做的事（v42 从 Control 里搬出来）：挖、放、右键点一下，还有桶、瓶子、打火石、锄头、末影之眼。
 * 准星对着哪由 aim.ts 算；状态怎么定、挖多快、掉什么在 terrain/placement.ts、items/mining.ts、items/loot.ts
 */
export class Work {
  constructor(private readonly me: Person) {}

  /** 正在挖的方块（v10，生存模式）：位置、挖了多少（0..1） */
  mining: { x: number; y: number; z: number; state: number; progress: number; ticks: number } | null = null
  /** 挖掉一块后要等几个 tick 才能挖下一块（原版 destroyDelay = 5） */
  private destroyDelay = 0

  /** 打火石、火焰弹对着方块（原版 FlintAndSteelItem / FireChargeItem.useOn）：点着灭了的营火、蜡烛，否则在点到的那一面外面点火 */
  useIgniter(t: RayHit): boolean {
    const held = this.me.held
    if (held?.item !== 'minecraft:flint_and_steel' && held?.item !== 'minecraft:fire_charge') return false
    const s = this.me.terrain.getBlock(t.x, t.y, t.z)
    if (s === null) return false
    // v21：点 TNT（原版 TntBlock.useItemOn，点到哪一面都行）
    if (NAME_BY_STATE[s] === 'minecraft:tnt') {
      this.me.realm.primeAt(t.x, t.y, t.z)
      this.useUpIgniter(held)
      return true
    }
    if (propOf(s, 'lit') === 'false' && propOf(s, 'waterlogged') !== 'true' && /(campfire|candle|candle_cake)$/.test(NAME_BY_STATE[s])) this.me.realm.setAndUpdate(t.x, t.y, t.z, withState(s, { lit: true }))
    else {
      const [x, y, z] = [t.x + t.nx, t.y + t.ny, t.z + t.nz]
      // v28：黑曜石门框里悬空的地方也点得着，看人朝着哪边
      const fire = ignitable(this.me.realm.placeWorld, x, y, z, this.me.facingAxis)
      if (fire === null) return false
      this.me.realm.setAndUpdate(x, y, z, fire)
    }
    this.useUpIgniter(held)
    return true
  }

  /** 打火石掉 1 点耐久，火焰弹用掉一个 */
  useUpIgniter(held: ItemStack): void {
    // v37：点火的声音
    const at = this.me.player.pos
    if (held.item === 'minecraft:fire_charge') sound('item.firecharge.use', at, 1, wobble(0.2))
    else sound('item.flintandsteel.use', at, 1, within(0.8, 0.4))
    if (held.item !== 'minecraft:fire_charge') this.me.spend(1)
    else if (this.me.mode === 'survival') this.me.inventory.take(this.me.slot, 1)
  }

  breakBlock = () => {
    const t = this.me.aim.target!
    const type = this.me.terrain.getBlock(t.x, t.y, t.z)
    if (type === null || !BLOCKS[BLOCK_OF[type]].breakable) return
    // v16：mod 脚本的 breakBlock 事件；cancel 就不挖掉（不掉东西、工具不掉耐久）
    if (this.me.scripts?.listens('breakBlock') && this.me.scripts.emit('breakBlock', { x: t.x, y: t.y, z: t.z, block: blockInfo(type), item: this.me.heldInfo() }).cancelled) return
    // v21：unstable 的 TNT（只有命令放得出来）一挖就着
    if (NAME_BY_STATE[type] === 'minecraft:tnt' && propOf(type, 'unstable') === 'true' && this.me.mode === 'survival') return this.me.realm.primeAt(t.x, t.y, t.z)
    if (guarded(NAME_BY_STATE[type])) this.me.annoyPiglins(false) // v31
    // v10.3：箱子、熔炉里的东西撒出来（创造模式也撒，原版 Containers.dropContents 不看游戏模式）
    // v36：潜影盒不撒，整个掉下来（dropLoot）；创造模式里面有东西才掉
    const box = isBox(NAME_BY_STATE[type])
    if (box && this.me.mode === 'creative' && this.me.terrain.blockEntities.get(t.x, t.y, t.z)?.items.some(Boolean)) void this.me.realm.dropLoot(t.x, t.y, t.z, type)
    const be = this.me.terrain.blockEntities.remove(t.x, t.y, t.z)
    if (be && !box) for (const st of be.items) if (st) this.me.drops.push(...dropContents(t.x, t.y, t.z, st))
    if (be?.kind === 'furnace') this.me.realm.dropFurnaceXp(be, t.x + 0.5, t.y + 0.5, t.z + 0.5)
    // v24：创造模式挖活塞头，底座一起没了，不掉东西（原版 PistonHeadBlock.playerWillDestroy）
    if (this.me.mode === 'creative' && BLOCK_OF[type] === PISTON_HEAD) {
      const [dx, dy, dz] = DIR_VEC[facingOf(type)]
      const base = this.me.terrain.getBlock(t.x - dx, t.y - dy, t.z - dz)
      if (base !== null && fitsHead(base, type)) this.me.realm.setAndUpdate(t.x - dx, t.y - dy, t.z - dz, BlockType.air)
    }
    // 含水的方块挖掉以后留下水（原版：方块没了，流体状态还在）
    broke(t.x, t.y, t.z, type) // v37
    this.me.realm.setAndUpdate(t.x, t.y, t.z, FLUIDS[type].kind === FluidKind.water && FLUIDS[type].source && BLOCK_OF[type] !== BlockType.water ? BlockType.water : BlockType.air)
    if (this.me.mode !== 'survival') return
    // v10.1：要用工具的方块，手上不是对的工具就不掉东西（原版 Player.hasCorrectToolForDrops）
    const held = this.me.held
    // v10.4：挖掉一块加 0.005 消耗度——只在会掉东西时（原版是在 Block.playerDestroy 里加的，手上工具不对就不调用它）
    if (!NEEDS_TOOL[type] || isCorrectTool(held?.item, type)) {
      this.me.realm.dropLoot(t.x, t.y, t.z, type, held && { ...held })
      // v18：矿石、刷怪笼给经验（原版 Block.popExperience，方块正中间）
      this.me.entities.dropXp(t.x + 0.5, t.y + 0.5, t.z + 0.5, enchantBlockXp(held, blockXp(NAME_BY_BLOCK[BLOCK_OF[type]])))
      this.me.vitals.causeExhaustion(EXHAUSTION.mine)
    }
    // 工具掉耐久，用完就坏了（原版 ItemStack.mineBlock → hurtAndBreak）
    if (held && !damageTool(held, HARDNESS[type])) this.me.snap()
  }

  /** 箱子打不开：上面是能导电的方块（v10.3，原版 ChestBlock.isChestBlockedAt），或者坐着一只猫（v39）；大箱子另一半上面压着也打不开 */
  chestBlocked(x: number, y: number, z: number, s: number): boolean {
    const name = NAME_BY_BLOCK[BLOCK_OF[s]]
    if (name !== 'minecraft:chest' && name !== 'minecraft:trapped_chest') return false
    const above = (x: number, z: number) => {
      const a = this.me.terrain.getBlock(x, y + 1, z)
      return (a !== null && isConductor(a)) || catOn(this.me.entities.mobs, x, y, z)
    }
    if (above(x, z)) return true
    if (propOf(s, 'type') === 'single') return false
    const [dx, , dz] = DIR_VEC[chestPartnerDir(s)]
    return above(x + dx, z + dz)
  }

  /** 生存模式挖方块（v10，原版 MultiPlayerGameMode.continueDestroyBlock）：按住左键，每 tick 加一点进度（items/mining.ts） */
  tickMining() {
    if (this.destroyDelay > 0) {
      this.destroyDelay--
      return
    }
    const t = this.me.aim.target
    if (!this.me.input.dig || !t || this.me.using || this.me.vehicles.rowing) {
      this.mining = null
      return
    }
    const s = this.me.terrain.getBlock(t.x, t.y, t.z)
    if (s === null) return
    // v35：左键也一样
    if (NAME_BY_STATE[s] === 'minecraft:dragon_egg') {
      this.moveEgg(t.x, t.y, t.z, s)
      this.destroyDelay = 5
      return
    }
    const m = this.mining
    if (!m || m.x !== t.x || m.y !== t.y || m.z !== t.z || m.state !== s) this.mining = { x: t.x, y: t.y, z: t.z, state: s, progress: 0, ticks: 0 }
    // v10.1：手上的工具决定挖得多快、能不能掉东西（items/tools.ts）
    const tool = this.me.held?.item
    const noDrops = NEEDS_TOOL[s] === 1 && !isCorrectTool(tool, s)
    this.me.figure.swing()
    if (this.mining!.ticks++ % 4 === 0) chipped(t.x, t.y, t.z, s) // v37
    this.mining!.progress += destroyProgress(HARDNESS[s], noDrops, this.me.player.onGround, this.me.player.underWater, miningSpeed(tool, s), attributeValue(this.me.enchantMods, 'mining_efficiency', 0), attributeValue(this.me.enchantMods, 'submerged_mining_speed', 0.2)) * digFactor(this.me.vitals.effects)
    if (this.mining!.progress >= 1) {
      this.breakBlock()
      this.mining = null
      this.destroyDelay = 5
    }
  }

  /** 右键对着方块（v10.4 起返回有没有做了什么：没做的话就轮到吃东西） */
  placeBlock = (): boolean => {
    const t = this.me.aim.target!
    // v16：mod 脚本的 useBlock 事件，在原版的“用方块”之前（按着 Shift 也发，和原版 / Forge 一样，事件里能看 mc.player.sneaking）
    const sc = this.me.scripts
    if (sc?.listens('useBlock')) {
      const s = this.me.terrain.getBlock(t.x, t.y, t.z)
      if (s !== null && sc.emit('useBlock', { x: t.x, y: t.y, z: t.z, face: faceOf(t.nx, t.ny, t.nz), block: blockInfo(s), item: this.me.heldInfo() }).cancelled) return true
    }
    // v9：右键先“用”方块（开关门、活板门、栅栏门），按着 Shift 时不用、直接放
    if (!this.me.sneaking) {
      const s = this.me.terrain.getBlock(t.x, t.y, t.z)
      // v9.1：拉杆、按钮、中继器
      if (this.me.realm.leads.useFence(this.me, t.x, t.y, t.z)) return true // v51
      if (this.me.village.useBell(t.x, t.y, t.z, t, this.me.eyePosition.y + this.me.lookDirection.y * t.distance)) return true // v40
      if (this.me.realm.beacons.use(t.x, t.y, t.z, this.me.inventory, this.me.desk.watched ? this.me.desk.openBeacon : null)) return true // v41
      // v13：床 → 睡觉（或者在下界、末地爆炸）
      if (s !== null && isBed(s)) {
        this.me.bed.useBed(t.x, t.y, t.z)
        return true
      }
      // v10.1：工作台打开 3×3 合成界面
      if (s !== null && NAME_BY_BLOCK[BLOCK_OF[s]] === 'minecraft:crafting_table') {
        this.me.desk.openCrafting(t.x, t.y, t.z)
        return true
      }
      // v19：附魔台、铁砧、砂轮
      const screen = s === null ? undefined : ({ 'minecraft:enchanting_table': 'enchanting_table', 'minecraft:anvil': 'anvil', 'minecraft:chipped_anvil': 'anvil', 'minecraft:damaged_anvil': 'anvil', 'minecraft:grindstone': 'grindstone', 'minecraft:smithing_table': 'smithing_table' } as const)[NAME_BY_BLOCK[BLOCK_OF[s]]]
      if (screen) {
        this.me.desk.openStation(screen, t.x, t.y, t.z)
        return true
      }
      // v10.3：箱子、木桶、熔炉打开界面（箱子上面压着能导电的方块打不开，原版 ChestBlock.isChestBlockedAt；大箱子两半都要看）
      if (s !== null && (isContainer(NAME_BY_BLOCK[BLOCK_OF[s]]) || NAME_BY_STATE[s] === 'minecraft:ender_chest')) {
        // v42：没有人坐在键盘前的，打开了也没人看，只算用过了
        const seen = !this.chestBlocked(t.x, t.y, t.z, s) && !this.boxBlocked(t.x, t.y, t.z, s) && this.me.desk.openContainer(t.x, t.y, t.z)
        if (seen && /chest$|barrel$|shulker_box$/.test(NAME_BY_STATE[s])) this.me.annoyPiglins(true) // v31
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
      const used = s === null ? null : (useRedstone(s) ?? toggleWire(this.me.realm.placeWorld, t.x, t.y, t.z, s) ?? useBlock(s, this.me.yaw))
      if (used !== null) {
        this.me.realm.setAndUpdate(t.x, t.y, t.z, used)
        this.me.terrain.redstone.used(t.x, t.y, t.z) // v23：比较器换模式、阳光探测器反过来，马上重新算
        return true
      }
    }
    // v20：打火石、火焰弹
    if (this.useIgniter(t)) return true
    // v34：末影之眼放进末地传送门框架
    if (this.useEye(t)) return true
    // v35：末影水晶
    if (this.me.held?.item === 'minecraft:end_crystal' && this.me.useDelay <= 0 && this.me.realm.dragons.put(t.x, t.y, t.z)) {
      this.me.useDelay = 4
      if (this.me.mode === 'survival') this.me.inventory.take(this.me.slot, 1)
      return true
    }
    // v51：蹲着也能拿拴绳点栅栏（原版 LeadItem.useOn）
    if (this.me.held?.item === LEAD && this.me.realm.leads.useFence(this.me, t.x, t.y, t.z)) return true
    // v26：水瓶浇在泥土上（底面不行，原版 PotionItem.useOn）
    if (this.wetMud(t)) return true
    // v22：刷怪蛋：放在点到的那一面外面
    // v29：刷怪蛋点刷怪笼：以后就刷这一种（原版 SpawnEggItem.useOn）
    if (this.me.held?.item.endsWith('_spawn_egg') && this.me.realm.spawning.eggCage(this.me.held.item, t.x, t.y, t.z)) {
      this.me.useDelay = 4
      if (this.me.mode === 'survival') this.me.inventory.take(this.me.slot, 1)
      return true
    }
    if (this.me.held?.item.endsWith('_spawn_egg') && this.me.realm.spawning.useSpawnEgg(this.me.held.item, t.x + t.nx, t.y + t.ny, t.z + t.nz)) {
      if (this.me.mode === 'survival') this.me.inventory.take(this.me.slot, 1)
      return true
    }
    // v36：烟花火箭放在点到的地方；展示框挂在墙上
    if (this.me.held?.item === ROCKET && !this.me.player.gliding && this.me.useDelay <= 0) {
      const [x, y, z] = this.me.aim.hit
      this.me.realm.flight.launch({ x: x + t.nx * 0.15, y: y + t.ny * 0.15, z: z + t.nz * 0.15 }, this.me.held)
      this.me.useDelay = 4
      if (this.me.mode === 'survival') this.me.inventory.take(this.me.slot, 1)
      return true
    }
    if (this.me.held && this.me.useDelay <= 0 && this.me.realm.frames.put(t, this.me.held.item)) {
      this.me.useDelay = 4
      if (this.me.mode === 'survival') this.me.inventory.take(this.me.slot, 1)
      return true
    }
    // v25：矿车放到铁轨上
    if (this.me.vehicles.placeCart(t.x, t.y, t.z)) return true
    // v17：锄头、骨粉
    if (this.useOnBlock(t.x, t.y, t.z, t.ny)) return true
    const held = this.me.held
    const result = this.plan(t)
    if (!result) return false
    // v16：mod 脚本的 placeBlock 事件（门、床这种放两格的，事件里是第一格）；cancel 就不放，但这次右键算用掉了
    if (this.me.scripts?.listens('placeBlock')) {
      const [x, y, z, s] = result[0]
      if (this.me.scripts.emit('placeBlock', { x, y, z, block: blockInfo(s), item: this.me.heldInfo() }).cancelled) return true
    }
    for (const [x, y, z, s] of result) this.me.terrain.updateBlock(x, y, z, s)
    this.me.village.build(result[0][0], result[0][1], result[0][2]) // v40：搭好了铁傀儡
    this.me.terrain.redstone.placed(result[0][0], result[0][1], result[0][2])
    this.me.realm.bosses.summon(result[0][0], result[0][1], result[0][2]) // v41
    if (held?.item === 'minecraft:powder_snow_bucket') soundAt('item.bucket.empty_powder_snow', result[0][0], result[0][1], result[0][2])
    else placed(...result[0]) // v37
    // v36：潜影盒里的东西跟着放下去
    if (held?.contents) unpackBox(held, this.me.terrain.blockEntities.getOrCreate(result[0][0], result[0][1], result[0][2], held.item))
    if (this.me.mode === 'survival') {
      // v21：细雪桶放下去还剩一个桶
      if (held?.item === 'minecraft:powder_snow_bucket') this.me.inventory.slots[this.me.slot] = { item: 'minecraft:bucket', count: 1 }
      else this.me.inventory.take(this.me.slot, 1)
    }
    return true
  }

  /** 手上的方块放在这里会变成哪几格；放不下、手上的不是方块（木棍、钻石之类）是 null。只算不放（v46 拆出来：客人那边先看一眼） */
  plan(t: RayHit): readonly (readonly [number, number, number, number])[] | null {
    const { me } = this
    const block = me.held && blockOfItem(me.held.item)
    if (block === undefined || block === null) return null
    // v9：状态按原版的规则定（terrain/placement.ts）：楼梯的朝向和上下、台阶叠放、门和床放两格、火把插墙上……
    const result = placement(me.realm.placeWorld, { block, clicked: [t.x, t.y, t.z], face: dirOf(t.nx, t.ny, t.nz), hit: me.aim.hit, yaw: me.yaw, pitch: me.head.rotation.x, sneaking: me.sneaking })
    if (!result) return null
    // 不能把方块放进自己身体里
    const b = me.player.body
    for (const [x, y, z, s] of result)
      if (collides(me.player.pos, b.width, b.height, (bx, by, bz) => (bx === x && by === y && bz === z ? collisionBoxes(s) : EMPTY))) return null
    return result
  }

  useFrame(f: ItemFrame): boolean {
    if (this.me.useDelay > 0) return true
    const n = this.me.realm.frames.use(f, this.me.held)
    if (n === null) return false
    this.me.useDelay = 4
    if (n && this.me.mode === 'survival') this.me.inventory.take(this.me.slot, n)
    return true
  }

  /** 潜影盒前面挡着东西，盖子顶不开（原版 ShulkerBoxBlock.canOpen） */
  boxBlocked(x: number, y: number, z: number, s: number): boolean {
    if (!isBox(NAME_BY_STATE[s])) return false
    const up = DIR_NAMES.indexOf(propOf(s, 'facing') as 'up') as Dir
    return !noCollision(shellBox(opposite(up), 0, 0.5, { x: x + 0.5, y, z: z + 0.5 }).deflate(1e-6), this.me.realm.world.shape)
  }

  // ---------------------------------------------------------------- 种地（v17）

  /** 对着方块用锄头、骨粉；用上了返回 true */
  useOnBlock(x: number, y: number, z: number, ny: number): boolean {
    const held = this.me.held
    const s = this.me.terrain.getBlock(x, y, z)
    if (!held || s === null) return false
    if (held.item === 'minecraft:bone_meal') {
      if (!this.me.terrain.growth.boneMeal(x, y, z, s)) return false
      soundAt('item.bone_meal.use', x, y, z)
      if (this.me.mode === 'survival') this.me.inventory.take(this.me.slot, 1)
      return true
    }
    if (!/^minecraft:\w+_hoe$/.test(held.item)) return false
    // 原版 HoeItem.TILLABLES：草方块、泥土、土径 → 耕地，砂土 → 泥土（都不能点底面，上面要是空气）；缠根泥土 → 泥土，掉一个垂根
    const name = NAME_BY_BLOCK[BLOCK_OF[s]]
    let to: string
    if (name === 'minecraft:rooted_dirt') to = 'minecraft:dirt'
    else {
      if (ny < 0 || this.me.terrain.getBlock(x, y + 1, z) !== BlockType.air) return false
      if (/^minecraft:(grass_block|dirt|dirt_path)$/.test(name)) to = 'minecraft:farmland'
      else if (name === 'minecraft:coarse_dirt') to = 'minecraft:dirt'
      else return false
    }
    soundAt('item.hoe.till', x, y, z)
    this.me.realm.setAndUpdate(x, y, z, parseState(to)!)
    if (name === 'minecraft:rooted_dirt') this.me.drops.push(popResource(x, y, z, { item: 'minecraft:hanging_roots', count: 1 }))
    this.me.spend(1)
    return true
  }

  /** 原版 SweetBerryBushBlock：长到 2、3 级能摘，摘完回到 1 级；没熟透时拿着骨粉右键是撒骨粉 */
  pickBerries(x: number, y: number, z: number, s: number): boolean {
    if (NAME_BY_BLOCK[BLOCK_OF[s]] !== 'minecraft:sweet_berry_bush') return false
    const age = Number(propOf(s, 'age'))
    if (age < 2 || (age < 3 && this.me.held?.item === 'minecraft:bone_meal')) return false
    this.me.drops.push(popResource(x, y, z, { item: 'minecraft:sweet_berries', count: 1 + Math.floor(Math.random() * 2) + (age === 3 ? 1 : 0) }))
    this.me.realm.setAndUpdate(x, y, z, withState(s, { age: 1 }))
    soundAt('block.sweet_berry_bush.pick_berries', x, y, z, 1, within(0.8, 0.4))
    return true
  }

  // ---------------------------------------------------------------- 吃（v10.4）

  /** 点一下就完的（v38 起由 hands.ts 问） */
  useOnce(fresh: boolean): boolean {
    // v21：桶、鱼竿（按住不放不会一直倒来倒去、一直甩）；v38：船
    if (fresh && (this.useBucket() || this.me.angler.use() || this.fillBottle() || this.me.vehicles.placeBoat())) return true
    // v36：滑翔的时候用烟花：往前推一把
    const held = this.me.held
    if (held?.item === ROCKET && this.me.useDelay <= 0 && this.me.realm.flight.ride(this.me.flyer, held)) {
      this.me.useDelay = 4
      if (this.me.mode === 'survival') this.me.inventory.take(this.me.slot, 1)
      return true
    }
    // v49：胡萝卜钓竿、诡异菌钓竿：按住不放不算
    if (fresh && this.me.vehicles.flick()) return true
    // v18：鸡蛋、雪球、附魔之瓶；v34：末影之眼
    return this.me.throwHeld() || this.throwEye()
  }

  /** 龙蛋碰一下就挪到别处（原版 DragonEggBlock.teleport）：左右 15 格、上下 7 格里随便试一千次，找到空的就去 */
  moveEgg(x: number, y: number, z: number, s: number): void {
    const near = (n: number) => Math.floor(Math.random() * n) - Math.floor(Math.random() * n)
    for (let i = 0; i < 1000; i++) {
      const [a, b, c] = [x + near(16), y + near(8), z + near(16)]
      if (this.me.terrain.getBlock(a, b, c) !== BlockType.air) continue
      this.me.realm.setAndUpdate(a, b, c, s)
      this.me.realm.setAndUpdate(x, y, z, BlockType.air)
      for (let k = 0; k < 64; k++) {
        const t = Math.random()
        const r = () => Math.random() - 0.5
        this.me.realm.fx.onSwirl?.(a + (x - a) * t + r() + 0.5, b + (y - b) * t + Math.random(), c + (z - c) * t + r() + 0.5, 0xb35cff)
      }
      return
    }
  }

  /** 眼睛放进框架；一圈都齐了就开门 */
  useEye(t: { x: number; y: number; z: number }): boolean {
    const s = this.me.terrain.getBlock(t.x, t.y, t.z)
    if (this.me.held?.item !== ENDER_EYE || !emptyFrame(s) || this.me.useDelay > 0) return false
    this.me.useDelay = 4
    this.me.terrain.updateBlock(t.x, t.y, t.z, withEye(s!))
    if (this.me.mode === 'survival') this.me.inventory.take(this.me.slot, 1)
    for (let i = 0; i < 16; i++) this.me.realm.fx.onPuff?.(t.x + (5 + Math.random() * 6) / 16, t.y + 13 / 16, t.z + (5 + Math.random() * 6) / 16, 'smoke')
    const cells = complete((x, y, z) => this.me.terrain.getBlock(x, y, z), t.x, t.y, t.z)
    if (!cells) return true
    const [x, y, z] = cells[4]
    if (this.me.scripts?.listens('endPortal') && this.me.scripts.emit('endPortal', { x, y, z }).cancelled) return true
    for (const [x, y, z, s] of cells) this.me.terrain.updateBlock(x, y, z, s, false)
    sound('block.end_portal.spawn', this.me.player.pos, 1, 1, 'hostile', true) // v37：全世界都听得见
    return true
  }

  /** 正在问 Worker 要塞在哪 */
  private seeking = false

  /** 扔末影之眼（原版 EnderEyeItem.use）：往最近的要塞飞。对着框架不扔；这个维度没有要塞就什么都不发生 */
  throwEye(): boolean {
    if (this.me.held?.item !== ENDER_EYE) return false
    const t = this.me.aim.target
    const s = t && this.me.terrain.getBlock(t.x, t.y, t.z)
    if (this.me.useDelay > 0 || this.seeking || (s !== null && NAME_BY_STATE[s] === 'minecraft:end_portal_frame')) return true
    this.me.useDelay = 4
    this.seeking = true
    const p = this.me.player.pos
    void this.me.terrain
      .locate(p.x, p.z, EYE_TARGETS)
      .then((at) => {
        if (!at || this.me.held?.item !== ENDER_EYE || !this.me.spawned || this.me.vitals.dead) return
        const to = { x: at.x, y: 0, z: at.z }
        if (this.me.scripts?.listens('enderEye')) {
          const e = this.me.scripts.emit('enderEye', { ...to, structure: at.id })
          if (e.cancelled) return
          Object.assign(to, { x: Number(e.x) || 0, y: Number(e.y) || 0, z: Number(e.z) || 0 })
        }
        const { pos, body } = this.me.player
        const eye = new EnderEye(pos.x, pos.y + body.height / 2, pos.z)
        eye.aim(to)
        this.me.entities.eyes.push(eye)
        sound('entity.ender_eye.launch', pos, 1, within(0.33, 0.17), 'neutral')
        this.me.figure.swing()
        if (this.me.mode === 'survival') this.me.inventory.take(this.me.slot, 1)
      })
      .finally(() => (this.seeking = false))
    return true
  }

  /** 空瓶对着水：装一瓶水（原版 BottleItem.use）；水不会少 */
  fillBottle(): boolean {
    if (this.me.held?.item !== GLASS_BOTTLE || this.me.useDelay > 0) return false
    // v35：先看旁边有没有龙息（原版 BottleItem.use）
    if (this.me.realm.dragons.bottle(this.me.box)) {
      this.me.swapHeld('minecraft:dragon_breath')
      sound('item.bottle.fill_dragonbreath', this.me.player.pos, 1, 1, 'neutral')
      this.me.useDelay = 4
      return true
    }
    const p = this.me.eyePosition
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.me.head.quaternion)
    const t = raycast(p.x, p.y, p.z, dir.x, dir.y, dir.z, this.me.reach, (x, y, z) => {
      const b = this.me.terrain.getBlock(x, y, z)
      return b !== null && b !== BlockType.air && (!isPureFluid(b) || isSource(b))
    })
    if (!t || FLUIDS[this.me.realm.world.block(t.x, t.y, t.z)].kind !== FluidKind.water) return false
    this.me.swapHeld('minecraft:potion')
    sound('item.bottle.fill', this.me.player.pos, 1, 1, 'neutral')
    this.me.useDelay = 4
    return true
  }

  /** 水瓶浇在泥土上变成泥巴 */
  wetMud(t: RayHit): boolean {
    if (this.me.held?.item !== 'minecraft:potion' || potionOf(this.me.held) !== WATER || t.ny < 0) return false
    const s = this.me.terrain.getBlock(t.x, t.y, t.z)
    if (s === null || !toMud(s)) return false
    this.me.realm.setAndUpdate(t.x, t.y, t.z, parseState('minecraft:mud')!)
    for (let i = 0; i < 5; i++) this.me.realm.fx.onPuff?.(t.x + Math.random(), t.y + 1, t.z + Math.random(), 'splash')
    this.me.swapHeld(GLASS_BOTTLE)
    soundAt('entity.generic.splash', t.x, t.y, t.z)
    soundAt('item.bottle.empty', t.x, t.y, t.z)
    this.me.useDelay = 4
    return true
  }

  useCauldronAt(x: number, y: number, z: number, s: number): boolean {
    const held = this.me.held
    if (!held) return false
    if (isPotionItem(held.item) && potionOf(held) !== WATER) return false // v26：别的药水倒不进去
    const above = this.me.terrain.getBlock(x, y + 1, z)
    const r = useCauldron(s, held.item, above !== null && FLUIDS[above].kind === FluidKind.water)
    if (!r) return false
    const what = held.item
    if (r.state !== s) this.me.realm.setAndUpdate(x, y, z, r.state)
    if (r.item !== held.item) this.me.swapHeld(r.item)
    ladled(what, r.item, x, y, z) // v37
    this.me.useDelay = 4
    return true
  }

  /** 倒水、倒岩浆、舀起来（原版 BucketItem.use）；规则在 items/bucket.ts */
  useBucket(): boolean {
    const held = this.me.held
    const liquid = bucketLiquid(held?.item)
    if ((!liquid && held?.item !== 'minecraft:bucket') || this.me.useDelay > 0) return false
    // 空桶能对着水面、岩浆面；满桶的视线穿过它们
    const p = this.me.eyePosition
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.me.head.quaternion)
    const t = raycast(p.x, p.y, p.z, dir.x, dir.y, dir.z, this.me.reach, (x, y, z) => {
      const b = this.me.terrain.getBlock(x, y, z)
      return b !== null && b !== BlockType.air && (!isPureFluid(b) || (!liquid && isSource(b)))
    })
    if (!t) return false
    const s = this.me.terrain.getBlock(t.x, t.y, t.z)!
    if (!liquid) {
      const r = scoop(s, this.me.mode === 'creative')
      if (!r) return false
      this.me.realm.setAndUpdate(t.x, t.y, t.z, r.state)
      this.me.swapHeld(r.item)
      ladled('minecraft:bucket', r.item, t.x, t.y, t.z) // v37
      this.me.useDelay = 4
      return true
    }
    // 能含水的方块：水倒在它自己这一格；倒不进去（双层台阶）、或者倒的是岩浆，就倒在点到的那一面外面
    const cells: [number, number, number][] = [[t.x + t.nx, t.y + t.ny, t.z + t.nz]]
    if (liquid === 'water' && holdsWater(s)) cells.unshift([t.x, t.y, t.z])
    for (const [x, y, z] of cells) {
      const old = this.me.terrain.getBlock(x, y, z)
      const r = old === null ? null : pour(old, liquid)
      if (!r) continue
      if (liquid === 'water' && /nether/.test(this.me.terrain.info?.settings ?? '')) {
        event('fizz', x, y, z) // v37
        for (let i = 0; i < 8; i++) this.me.realm.fx.onPuff?.(x + Math.random(), y + Math.random(), z + Math.random(), 'smoke')
      } else {
        ladled(held!.item, 'minecraft:bucket', x, y, z)
        if (r.broken) void this.me.realm.dropLoot(x, y, z, old!)
        if (r.state !== old) this.me.realm.setAndUpdate(x, y, z, r.state)
      }
      if (this.me.mode === 'survival') this.me.inventory.slots[this.me.slot] = { item: 'minecraft:bucket', count: 1 }
      this.me.useDelay = 4
      return true
    }
    return false
  }
}

/** 准星点中的面 → 方向名（v16，给 mod 脚本） */
function faceOf(nx: number, ny: number, nz: number): Face {
  return ny > 0 ? 'up' : ny < 0 ? 'down' : nx > 0 ? 'east' : nx < 0 ? 'west' : nz > 0 ? 'south' : 'north'
}
