import type { MoveInput } from '../control/movement'
import { AABB, type ShapeFn, type Vec3 } from '../control/physics'
import { collisionBoxes } from '../control/shapes'
import { attributeValue } from '../items/enchant'
import { inRain } from '../player/living'
import { damageHas } from '../player/vitals'
import { BlockType, COLLISION, FLUID_KIND, FluidKind, fullStateName, NAME_BY_STATE, parseState, propOf, withState } from '../terrain/blocks'
import { survives } from '../terrain/plants'
import { inTag } from '../terrain/worldgen/feature/tags'
import { clipBlocks } from './clip'
import { approachDeg, visibility, type HurtBy, type MobPlayer, type MobSave, type MobWorld } from './mob'
import { Monster, type HostileWorld } from './monster'
import { blocksMotion, landing } from './teleport'
import type { MonsterKind } from './types'

/**
 * 末影人（v27，原版 EnderMan，1.21.4）。血 40，一下 7 点，平时不惹人。
 *
 * 什么时候打人：准星对着它的眼睛（64 格以内、中间没有方块；越远要求越准），或者打了它。戴着雕刻过的南瓜就不怕看。
 *   对上眼 3 个“目标 tick”（约 5 tick）以后才盯上：这之间把眼睛移开就没事。盯上以后速度 0.3 → 0.45。
 *   你看着它、它离你 16 格以内：它站住不动；4 格以内还看着它：它传送走。离你 16 格以上、30 tick 没被看：传送到你旁边。
 * 躲：箭、雪球、药水瓶都打不着它（先传送走，试 64 次）；不是活物造成的伤害（摔、火、淹）有 90% 的概率传送走。
 * 怕水：泡在水里、淋着雨每 tick 掉 1 点（受伤有无敌时间，所以是半秒一次）；大白天在露天会忘了要打谁，传送走。
 * 搬方块：每 20 tick 左右有一次机会从旁边 4×3×4 里拿走一块（#enderman_holdable），拿着的时候偶尔放下。
 *   手里有东西的不会自己消失，死了会掉出来。
 *
 * 和原版对过（tests/fixtures/monsters27.json 的 tele、stare、ender、hurt、take、put）。
 */

const f32 = Math.fround
const dist2 = (a: Vec3, b: Vec3) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2

/** 末影人拿得走吗（方块标签 enderman_holdable） */
export const holdable = (s: number): boolean => inTag(NAME_BY_STATE[s], 'minecraft:enderman_holdable')

/**
 * 玩家在不在看它的眼睛（原版 isLookingAtMe(玩家, 0.025, 随距离变严, 不看方块形状, 眼睛的高度)）：
 * 视线和“玩家眼睛 → 它的眼睛”的夹角的余弦 > 1 - 0.025 / 距离
 */
export function staredAt(p: MobPlayer, eye: Vec3, clear: (a: Vec3, b: Vec3) => boolean): boolean {
  if (!p.look || p.head === 'minecraft:carved_pumpkin') return false
  const from = { x: p.x, y: p.eyeY, z: p.z }
  const d = Math.sqrt(dist2(from, eye))
  if (d > 128) return false
  const dot = d < 1e-4 ? 0 : (p.look.x * (eye.x - from.x) + p.look.y * (eye.y - from.y) + p.look.z * (eye.z - from.z)) / d
  return dot > 1 - 0.025 / d && clear(from, eye)
}

/** 挑方块时挡视线的形状：有碰撞箱的按碰撞箱，花草这些按中间一小块（原版用的是轮廓） */
const PLANT: readonly AABB[] = [new AABB(0.2, 0, 0.2, 0.8, 0.8, 0.8)]
const outline = (w: MobWorld): ShapeFn => (x, y, z) => {
  const s = w.block(x, y, z)
  if (s === BlockType.air) return []
  const c = collisionBoxes(s)
  return c.length || FLUID_KIND[s] !== FluidKind.none ? c : PLANT
}

export class Enderman extends Monster {
  /** 手里的方块 */
  carried: number | null = null
  /** 被盯着看了，还没翻脸（原版 hasBeenStaredAt）：嘴张开、发抖 */
  stared = false
  /** 盯着看的那个目标（原版 EndermanLookForPlayerGoal）：没有、对上眼了、在追 */
  private hunt: 'none' | 'pending' | 'chase' = 'none'
  private aggroIn = 0
  private unwatched = 0
  /** 站住不动（被看着） */
  private frozen = false
  /** 还记仇多少 tick（原版 persistentAnger 20..39 秒，追着人的时候不减） */
  private anger = 0
  private targetSince = 0
  private taking = false
  private placing = false
  /** 这一 tick 里被烫了、摔了：等走完再传送 */
  private startled = 0
  private inTick = false
  private world: MobWorld | null = null
  private byLiving = false

  constructor(kind: MonsterKind, x: number, y: number, z: number, yaw = 0) {
    super(kind, x, y, z, yaw)
    this.body.stepHeight = this.type.attributes!.step_height
    const v = this.vitals
    const hurt = v.hurt.bind(v)
    // 原版 hurtServer：不是活物造成的，不管伤没伤到，都有 9/10 的概率传送走
    v.hurt = (type, amount, by) => {
      const ok = hurt(type, amount, by)
      if (!this.byLiving && !by && !v.dead) {
        if (this.inTick) this.startled++
        else this.flee()
      }
      return ok
    }
  }

  override get movementSpeed(): number {
    return Math.max(0, attributeValue(this.vitals.effectMods, 'movement_speed', this.type.attributes!.movement_speed + (this.hasTarget ? f32(0.15) : 0)))
  }

  private get eye(): Vec3 {
    const b = this.body
    return { x: b.pos.x, y: b.pos.y + b.body.eye, z: b.pos.z }
  }

  staredBy(p: MobPlayer, h: Pick<HostileWorld, 'lineOfSight'>): boolean {
    return staredAt(p, this.eye, (a, b) => h.lineOfSight(a, b))
  }

  override tick(world: MobWorld): void {
    this.world = world
    this.inTick = true
    super.tick(world)
    const b = this.body
    // 怕水（原版 LivingEntity.aiStep 最后：isSensitiveToWater）
    if (!this.dead && (b.inWater || inRain(b, world))) this.vitals.hurt('drown', 1)
    this.inTick = false
    for (; this.startled > 0; this.startled--) this.flee()
  }

  private flee(): void {
    if (this.world && Math.floor(this.world.random() * 10) !== 0) this.teleportRandomly(this.world)
  }

  protected override ai(world: MobWorld, input: MoveInput): void {
    const h = world.hostile
    const b = this.body
    const p = world.player
    const r = world.random
    if (b.inWater && b.waterHeight > 0.4 && r() < 0.8) input.jump = true
    if (!h) return
    const full = this.ticks <= 1 || this.ticks % 2 === 0
    if (this.anger > 0 && !this.hasTarget) this.anger--
    this.huntTick(world, h, p, full)
    const target = this.hasTarget ? p : null
    // 大白天在露天（原版 customServerAiStep）：忘了要打谁，传送走
    if (h.isDay && this.ticks >= this.targetSince + 600) {
      const f = this.magic(world)
      const at = { x: Math.floor(b.pos.x), y: Math.floor(b.pos.y), z: Math.floor(b.pos.z) }
      if (f > 0.5 && this.seesSky(h, at) && r() * 30 < (f - 0.4) * 2) {
        this.forget()
        this.teleportRandomly(world)
        return
      }
    }
    if (full) {
      this.frozen = !!target && dist2(b.pos, target) <= 256 && this.staredBy(target, h)
      this.moveBlocks(world, r)
    }
    let looked = true
    if (target && this.frozen) {
      this.setGoal('freeze')
      this.path = null
      this.lookAt(target.x, target.eyeY, target.z)
    } else if (target) this.meleeTick(world, h, target, 1.0)
    else {
      this.idleTick(world, h)
      looked = false
    }
    if (this.hunt === 'pending' && p) {
      this.lookAt(p.x, p.eyeY, p.z, 10, 10)
      looked = true
    }
    if (this.goal !== 'melee') this.aggressive = false
    this.goalTicks++
    if (!looked) this.lookAround(world, p)
    this.followPath(input)
    if (!looked && !this.lookTarget) this.headYaw = approachDeg(this.headYaw, this.yaw, 10)
  }

  // ---------------------------------------------------------------- 盯上谁

  private huntTick(world: MobWorld, h: HostileWorld, p: MobPlayer | null, full: boolean): void {
    const ok = !!p && p.alive && p.targetable !== false
    if (!ok) return this.forget()
    const annoyed = () => this.staredBy(p, h) || this.anger > 0
    // 挨了打（原版 HurtByTargetGoal）：离开 64 格、60 tick 看不见就算了
    if (this.hasTarget && this.hunt !== 'chase') {
      const lost = dist2(this.pos, p) > this.followRange() ** 2
      this.unseen = this.sees(world, h, p) ? 0 : this.unseen + 1
      if (lost || this.unseen > 60) this.hasTarget = false
    }
    if (!full) return
    if (this.hunt === 'pending' && !annoyed()) this.hunt = 'none'
    if (this.hunt === 'none') {
      const range = Math.max(this.followRange() * visibility(p, this.kind), 2)
      if (dist2(this.pos, p) <= range * range && this.sees(world, h, p) && annoyed()) {
        this.hunt = 'pending'
        this.aggroIn = 3
        this.unwatched = 0
        this.stared = true
      } else if (!this.hasTarget) this.stared = false
    }
    if (this.hunt === 'pending') {
      if (--this.aggroIn <= 0) {
        this.hunt = 'chase'
        this.target()
      }
    } else if (this.hunt === 'chase' && !this.riding) {
      if (this.staredBy(p, h)) {
        if (dist2(this.pos, p) < 16) this.teleportRandomly(world)
        this.unwatched = 0
      } else if (dist2(this.pos, p) > 256 && this.unwatched++ >= 15 && this.teleportTowards(world, p)) this.unwatched = 0
    }
  }

  private target(): void {
    if (!this.hasTarget) {
      this.targetSince = this.ticks
      this.glare()
    }
    this.hasTarget = true
    this.unseen = 0
    if (this.anger <= 0) this.anger = 400 + Math.floor((this.world?.random() ?? 0.5) * 381)
  }

  /** v37：被盯翻脸了那一声（原版 playStareSound，20 秒里最多一次） */
  private glare(): void {
    if (!this.stared || this.ticks < this.glared + 400) return
    this.glared = this.ticks
    this.noise.at('enderman.stare', 2.5)
  }
  private glared = -400
  override get mood(): string {
    return `enderman.${this.hasTarget ? 'scream' : 'ambient'}`
  }

  private forget(): void {
    this.hasTarget = false
    this.hunt = 'none'
    this.stared = false
    this.targetSince = 0
  }

  protected override onHurt(byPlayer: boolean, _byMob: boolean): void {
    this.noActionTime = 0
    if (byPlayer && this.world?.player?.targetable !== false) this.target()
  }

  // ---------------------------------------------------------------- 躲

  override hurtBy(type: string, amount: number, opts: HurtBy = {}): boolean {
    this.byLiving = !!(opts.by || opts.byPlayer)
    try {
      if (!opts.potion && !damageHas(type, 'is_projectile')) return super.hurtBy(type, amount, opts)
      this.byLiving = true // 下面自己会躲
      const hit = opts.potion === 'water' && super.hurtBy(type, amount, opts)
      if (this.world) for (let i = 0; i < 64; i++) if (this.teleportRandomly(this.world)) return true
      return hit
    } finally {
      this.byLiving = false
    }
  }

  /** 原版 teleport()：前后左右 32 格、上下 32 格里随便一点 */
  teleportRandomly(world: MobWorld): boolean {
    if (this.dead) return false
    const r = world.random
    const { x, y, z } = this.pos
    const tx = x + (r() - 0.5) * 64
    const ty = y + (Math.floor(r() * 64) - 32)
    return this.teleportTo(world, tx, ty, z + (r() - 0.5) * 64)
  }

  /** 原版 teleportTowards：朝玩家那边 16 格，再随机偏一点 */
  private teleportTowards(world: MobWorld, p: MobPlayer): boolean {
    const r = world.random
    const { x, y, z } = this.pos
    let dx = x - p.x
    let dy = y + this.body.body.height * 0.5 - p.eyeY
    let dz = z - p.z
    const l = Math.hypot(dx, dy, dz) || 1
    dx /= l
    dy /= l
    dz /= l
    const tx = x + (r() - 0.5) * 8 - dx * 16
    const ty = y + (Math.floor(r() * 16) - 8) - dy * 16
    return this.teleportTo(world, tx, ty, z + (r() - 0.5) * 8 - dz * 16)
  }

  teleportTo(world: MobWorld, x: number, y: number, z: number): boolean {
    const h = world.hostile
    // 没加载的地方不去
    if (h && !h.light(Math.floor(x), Math.floor(y), Math.floor(z))) return false
    let by = Math.floor(y)
    while (by > world.minY && !blocksMotion(world.block(Math.floor(x), by, Math.floor(z)))) by--
    const floor = world.block(Math.floor(x), by, Math.floor(z))
    if (!blocksMotion(floor) || FLUID_KIND[floor] === FluidKind.water) return false
    const b = this.body
    const at = landing(world, { x, y, z }, b.body.width, b.body.height)
    if (!at) return false
    const from = { ...b.pos }
    if (h?.teleport?.(this, from, at) === false) return false
    this.noise.at('enderman.teleport', 1) // v37：两头都响
    b.pos = at
    b.prevPos = { ...at }
    this.noise.at('enderman.teleport', 1)
    this.path = null
    return true
  }

  // ---------------------------------------------------------------- 搬方块

  /** 原版 EndermanTakeBlockGoal / EndermanLeaveBlockGoal：每 2 tick 看一次 */
  private moveBlocks(world: MobWorld, r: () => number): void {
    if (world.griefing === false) return
    const roll = (was: boolean, n: number) => (was && Math.floor(r() * n) === 0) || Math.floor(r() * n) === 0
    if (this.carried !== null) {
      this.taking = false
      this.placing = roll(this.placing, 1000)
      if (this.placing) this.placeBlock(world)
    } else {
      this.placing = false
      this.taking = roll(this.taking, 10)
      if (this.taking) this.takeBlock(world)
    }
  }

  takeBlock(world: MobWorld): boolean {
    const r = world.random
    const { x: px, y: py, z: pz } = this.pos
    const x = Math.floor(px - 2 + r() * 4)
    const y = Math.floor(py + r() * 3)
    const z = Math.floor(pz - 2 + r() * 4)
    const s = world.block(x, y, z)
    if (!holdable(s)) return false
    // 中间不能隔着别的方块
    const hit = clipBlocks(outline(world), { x: Math.floor(px) + 0.5, y: y + 0.5, z: Math.floor(pz) + 0.5 }, { x: x + 0.5, y: y + 0.5, z: z + 0.5 })
    if (!hit || hit.bx !== x || hit.by !== y || hit.bz !== z) return false
    world.setBlock(x, y, z, BlockType.air)
    this.carried = parseState(NAME_BY_STATE[s]) ?? s
    return true
  }

  placeBlock(world: MobWorld): boolean {
    const r = world.random
    const { x: px, y: py, z: pz } = this.pos
    const x = Math.floor(px - 1 + r() * 2)
    const y = Math.floor(py + r() * 2)
    const z = Math.floor(pz - 1 + r() * 2)
    if (this.carried === null) return false
    const under = world.block(x, y - 1, z)
    if (world.block(x, y, z) !== BlockType.air || under === BlockType.air || NAME_BY_STATE[under] === 'minecraft:bedrock' || COLLISION[under] !== 1) return false
    let s = this.carried
    if (propOf(s, 'snowy') !== undefined) s = withState(s, { snowy: inTag(NAME_BY_STATE[world.block(x, y + 1, z)], 'minecraft:snow') })
    const light = world.hostile ? (a: number, b: number, c: number) => world.hostile!.light(a, b, c) : () => null
    if (!survives({ get: world.block, light }, x, y, z, s)) {
      // 原版放之前先按四周修一下状态：花、蘑菇待不住就变成空气，然后“放下”这个空气——手里的花就这么没了。仙人掌不会，只是放不下
      if (NAME_BY_STATE[s] === 'minecraft:cactus') return false
      s = BlockType.air
    }
    const cell = new AABB(x, y, z, x + 1, y + 1, z + 1)
    const p = world.player
    if (p) {
      const w = (p.width ?? 0.6) / 2
      if (cell.intersects(new AABB(p.x - w, p.y, p.z - w, p.x + w, p.y + (p.height ?? 1.8), p.z + w))) return false
    }
    if (world.crowded?.(cell, this)) return false
    world.setBlock(x, y, z, s)
    this.carried = null
    return true
  }

  override dropsOnDeath(world: MobWorld): void {
    if (this.carried !== null) world.hostile?.dropBlock?.(this.carried, { ...this.pos })
    this.carried = null
  }

  override get dodges(): boolean {
    return true
  }

  override get persistent(): boolean {
    return this.kept || this.carried !== null
  }

  override toJSON(): MobSave {
    const out = super.toJSON()
    if (this.carried !== null) out.carried = fullStateName(this.carried)
    return out
  }

  protected override restore(s: MobSave): void {
    this.carried = s.carried ? (parseState(s.carried) ?? null) : null
  }
}
