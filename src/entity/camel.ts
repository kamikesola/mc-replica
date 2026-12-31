import { jumpFactorAt, onPos, type MoveInput } from '../control/movement'
import { speedFactor } from '../control/ground'
import { AABB, collide, noCollision, type Vec3 } from '../control/physics'
import type { ItemStack } from '../items/items'
import { BLOCK_OF, NAME_BY_BLOCK } from '../terrain/blocks'
import { inTag } from '../terrain/worldgen/feature/tags'
import { cos, sin } from '../terrain/worldgen/math/Mth'
import { Breed, CritterGoal, dist2, Float, FollowParent, LookAround, Panic, Tempt, Watch, type Hand, type Used } from './critter'
import { MOVE } from './goals'
import { Mob, wrapDeg, type MobSave, type MobWorld } from './mob'
import type { Mount } from './mount'
import { overFences } from './path'
import { Ridden } from './ridden'

/**
 * 骆驼（v50，原版 Camel）：沙漠村庄里有一只。背上坐两个人，前面的牵着走；自己站累了会坐下，坐够了再站起来。
 * 装了鞍不用驯服。按住跳跃键不是跳，是往前冲一大步，冲完要歇 55 tick。迈得过一格半高的坎：栅栏拦不住它。
 *
 * 骑着走、冲、坐下站起来的每一 tick 和原版对过（tests/fixtures/camel50.json）。
 */
const f32 = Math.fround
/** 坐下去、站起来各要多少 tick */
export const SIT = 40
export const STAND = 52
/** 冲完歇多久 */
const DASH = 55
/** 坐着矮多少 */
const LOWER = f32(1.43)

export class Camel extends Ridden {
  readonly tamed = true
  override readonly seats = 2
  protected override readonly saddleNoise = 'camel.saddle'
  /** 坐着（正往下坐也算） */
  sits = false
  /** 换成现在这个姿势多久了 */
  poseAge = STAND + 1
  /** 正在往前冲；冲了多久了 */
  dashing = false
  sinceDash = 1000
  /** 有人牵着的时候，这一 tick 动身之前在不在水里（原版有人骑的，动完不重新看水） */
  private wade = false

  constructor(...a: ConstructorParameters<typeof Ridden>) {
    super(...a)
    const flinch = this.vitals.onHurt
    // 挨了打马上站起来
    this.vitals.onHurt = (...x) => {
      this.rise()
      flinch?.(...x)
    }
    this.goals
      .add(0, new Float(this))
      .add(1, new Bolt(this, 4))
      .add(2, new Breed(this, 1))
      .add(3, new Tempt(this, 2.5, (i) => this.likes(i), false, undefined, 3.5))
      .add(4, new Follow(this, 2.5))
      .add(5, new Loiter(this))
      .add(6, new Watch(this, 6))
      .add(7, new LookAround(this))
  }

  override get scale(): number {
    return this.isBaby ? f32(0.45) : 1
  }
  /** 坐着的时候身子矮一截 */
  override syncBody(): void {
    super.syncBody()
    if (!this.sits) return
    const [t, s] = [this.type, this.scale]
    this.body.fixedBody = { width: t.width * s, height: f32(t.height - LOWER) * s, eye: f32(0.845) * s }
  }

  // ---------------------------------------------------------------- 坐下、站起来

  /** 正在往下坐、往上站 */
  get shifting(): boolean {
    return this.poseAge < (this.sits ? SIT : STAND)
  }
  /** 坐着、还没站稳：走不了 */
  get rooted(): boolean {
    return this.sits || this.shifting
  }
  private pose(sits: boolean, age: number): void {
    const was = this.body.body.height
    this.sits = sits
    this.poseAge = age
    this.syncBody()
    if (this.world) this.unfold(this.body.body.height - was)
  }
  /** 变高了：以身子中间为准往上下两头长，踩着地就只往上长（原版 fudgePositionAfterSizeChange）；浮在水里、在空中才看得出来 */
  private unfold(more: number): void {
    if (more <= 0) return
    const { pos, body } = this.body
    const { shape } = this.world
    const at = (y: number) => AABB.body({ ...pos, y }, body.width, body.height)
    if (noCollision(at(pos.y), shape)) pos.y += collide(at(pos.y), { x: 0, y: -more / 2, z: 0 }, shape, 0, false).y
    else if (noCollision(at(pos.y - more), shape)) pos.y += collide(at(pos.y - more), { x: 0, y: more / 2, z: 0 }, shape, 0, false).y - more
  }
  sitDown(): void {
    if (this.sits) return
    this.noise.at('camel.sit', this.noise.volume, this.noise.pitch)
    this.pose(true, 0)
  }
  standUp(): void {
    if (!this.sits) return
    this.noise.at('camel.stand', this.noise.volume, this.noise.pitch)
    this.pose(false, 0)
  }
  /** 一下子就站好了 */
  rise(): void {
    this.pose(false, STAND + 1)
  }

  // ---------------------------------------------------------------- 右键

  override use(world: MobWorld, hand: Hand): Used | null {
    this.world = world
    if (hand.sneaking && !this.isBaby) return { open: true }
    if (hand.item && this.canSaddle && hand.item === 'minecraft:saddle' && !this.saddle) {
      this.putSaddle({ item: hand.item, count: 1 })
      return { take: 1 }
    }
    if (hand.item && this.likes(hand.item)) return this.munch() ? { take: 1 } : null
    return this.riders.length < this.seats && !this.isBaby ? { ride: true } : null
  }
  ready({ item, sneaking }: Parameters<Mount['ready']>[0]): boolean {
    return !!this.saddle && !this.dead && !this.riders.length && !this.isBaby && !sneaking && !(item && this.likes(item))
  }
  /** 吃仙人掌 */
  private munch(): boolean {
    const v = this.vitals
    const hurt = v.health < v.maxHealth
    if (hurt) v.heal(2)
    const love = this.age === 0 && this.love <= 0
    if (love) {
      this.love = 600
      this.world.sparkle?.(this, 'heart', 7)
    }
    if (this.isBaby) {
      this.world.sparkle?.(this, 'happy', 1)
      this.ageUp(10, false)
    }
    if (!hurt && !love && !this.isBaby) return false
    this.noise.at('camel.eat', 1, 1 + (Math.random() - Math.random()) * 0.2)
    return true
  }
  private get fit(): boolean {
    return !this.riders.length && !this.riding && !this.isBaby && this.vitals.health >= this.vitals.maxHealth && this.love > 0
  }
  override matches(o: Mob): boolean {
    return o instanceof Camel && this.fit && o.fit
  }

  // ---------------------------------------------------------------- 骑

  override get springy(): boolean {
    return super.springy && !this.rooted
  }
  override get cooling(): number {
    return Math.max(0, DASH - this.sinceDash)
  }
  override jump(n: number): void {
    if (!this.cooling && this.body.onGround) super.jump(n)
  }
  override jumped(): void {
    this.noise.at('camel.dash', this.noise.volume, this.noise.pitch)
    // 脚不着地、冲不出去的也要歇（原版 onSyncedDataUpdated）
    if (!this.dashing && !this.cooling) this.sinceDash = 0
    this.dashing = true
  }

  protected override think(_world: MobWorld, input: MoveInput): void {
    if (!this.driven) return
    const b = this.body
    this.wade = b.inWater || b.inLava
    this.drive(input)
  }
  private drive(input: MoveInput): void {
    const { left, forward, yaw, pitch, sprint } = this.reins!
    const b = this.body
    const still = this.rooted
    this.path = null
    if (!still) {
      this.yaw = yaw
      this.pitch = pitch * 0.5
      input.left = left * 0.5
      input.forward = forward > 0 ? forward : forward * 0.25
    }
    this.headYaw = this.yaw
    input.deg = this.yaw
    if (b.onGround) {
      const { spring } = this
      if (spring > 0) {
        this.sinceDash = 0
        this.dashing = true
        input.kick = () => this.dash(spring)
      }
      this.spring = 0
    }
    if (forward > 0 && this.sits && !this.shifting) this.standUp()
    const speed = f32(f32(this.movementSpeed) + (sprint && !this.cooling ? f32(0.1) : 0))
    b.mobSpeed = speed
    b.airSpeed = f32(speed * f32(0.1))
    this.plant(input)
  }
  /** 坐着、没站稳：脚不动 */
  private plant(input: MoveInput): void {
    const b = this.body
    if (!this.rooted || !b.onGround) return
    b.velocity.x = b.velocity.z = 0
    input.forward = input.left = 0
  }
  /** 往前冲一大步（原版 executeRidersJump） */
  private dash(spring: number): void {
    const b = this.body
    const v = b.velocity
    const rad = f32(Math.PI / 180)
    const flat = cos(f32(this.pitch * rad))
    const a = f32(-this.yaw * rad)
    const [x, z] = [f32(sin(a) * flat), f32(cos(a) * flat)]
    const n = Math.sqrt(x * x + z * z)
    const w = this.world
    const at = (p: readonly number[]) => w.block(p[0], p[1], p[2])
    const under = speedFactor(at([Math.floor(b.pos.x), Math.floor(b.pos.y), Math.floor(b.pos.z)]), at(onPos(b, w, f32(0.500001))))
    const k = f32(f32(22.2222) * spring) * this.movementSpeed * f32(under)
    v.x += (x / n) * k
    v.z += (z / n) * k
    v.y += f32(f32(1.4285) * spring) * f32(f32(f32(this.type.attributes!.jump_strength) * jumpFactorAt(b, w)) + b.jumpBoost)
  }

  /** 要走：坐着的先站起来（原版 CamelMoveControl） */
  protected override followPath(input: MoveInput): void {
    if (this.moving && this.sits && !this.shifting) this.standUp()
    if (this.moving) super.followPath(input)
    if (!this.driven) this.plant(input)
  }
  override tick(world: MobWorld): void {
    this.poseAge++
    super.tick(world)
  }
  protected override afterTick(world: MobWorld): void {
    super.afterTick(world)
    const b = this.body
    if (!this.driven) b.airSpeed = null
    if (this.dashing && this.cooling < 50 && (b.onGround || (this.driven ? this.wade : b.inWater || b.inLava) || this.riding)) {
      this.dashing = false
      // 原版的脾气：在空中待得太久，歇够了才落地的，落地又得从头歇一遍
      if (!this.cooling) this.sinceDash = 0
    }
    if (++this.sinceDash === DASH) this.noise.at('camel.dash_ready', 1)
    if (this.rooted) {
      const off = wrapDeg(this.yaw - this.headYaw)
      this.headYaw += off - Math.min(Math.max(off, -30), 30)
    }
    if (this.sits && b.inWater) this.rise()
  }
  protected override readonly neck = 30
  protected override readonly feet = overFences

  /**
   * 坐在背上哪（原版 getPassengerAttachmentPoint）：两个人的时候后面那个往后挪；
   * 起身、坐下的时候前后两个人不是一起动的：起身先抬后半身，坐下先跪前腿
   */
  seat(attach: number, who?: object): Vec3 {
    const first = this.riders.indexOf(who ?? this.riders[0] ?? this) <= 0
    const s = this.scale
    const pair = this.riders.length > 1
    const along = f32(f32((!pair || first ? 0.5 : f32(-0.7)) + (pair && !first && who instanceof Mob && who.loves ? f32(0.2) : 0)) * s)
    const a = f32(-this.yaw * f32(Math.PI / 180))
    return { x: this.pos.x + along * sin(a), y: this.pos.y + f32(this.back(first)) - attach, z: this.pos.z + along * cos(a) }
  }
  /** 背有多高（原版 getBodyAnchorAnimationYOffset）；late：两刻之间过了多少（画的时候用） */
  back(front: boolean, late = 0): number {
    const s = f32(this.scale)
    const up = f32(this.body.fixedBody!.height - f32(f32(0.375) * s))
    const drop = f32(s * LOWER)
    const rest = f32(drop - f32(s * f32(0.2)))
    const low = f32(drop - rest)
    if (!this.shifting) return this.sits ? up + low : up
    const [whole, half, part] = this.sits ? [SIT, 28, front ? 0.5 : f32(0.1)] : [STAND, front ? 24 : 32, front ? f32(0.6) : f32(0.35)]
    const t = Math.min(Math.max(f32(this.poseAge + late), 0), whole)
    const early = t < half
    const k = f32(early ? t / half : (t - half) / (whole - half))
    const mid = f32(drop - f32(f32(part) * rest))
    const [from, to] = this.sits ? (early ? [drop, mid] : [mid, low]) : early ? [f32(low - drop), f32(low - mid)] : [f32(low - mid), 0]
    return up + f32(from + f32(k * f32(to - from)))
  }

  // ---------------------------------------------------------------- 声音、存档

  tread(under: number): { id: string; volume: number } {
    return { id: inTag(NAME_BY_BLOCK[BLOCK_OF[under]], 'camel_sand_step_sound_blocks') ? 'entity.camel.step_sand' : 'entity.camel.step', volume: 1 }
  }
  override toJSON(): MobSave {
    return { ...super.toJSON(), camel: { ...(this.saddle ? { saddle: this.saddle } : {}), sits: this.sits, pose: this.poseAge } }
  }
  protected override restore(s: MobSave): void {
    const c = s.camel
    if (!c) return
    this.saddle = c.saddle ?? null
    this.pose(!!c.sits, c.pose)
  }
}
export interface CamelSave {
  saddle?: ItemStack
  sits: boolean
  pose: number
}

/** 吓跑：先一下子站起来 */
class Bolt extends Panic {
  override start(): void {
    ;(this.m as Camel).rise()
    super.start()
  }
}
class Follow extends FollowParent {
  override canUse(): boolean {
    return !(this.m as Camel).rooted && super.canUse() && dist2(this.parent!, this.m.pos) >= 25
  }
}

/** 没事干（原版 CamelAi 里空闲时的那一组）：闲逛、走到看着的人跟前、坐下或者站起来、发一会儿呆，随便挑一样，做不成就换下一样 */
class Loiter extends CritterGoal<Camel> {
  readonly uses = MOVE
  private idle = 0
  canUse(): boolean {
    if (this.m.moving) return false
    const list = [() => this.wander(), () => this.approach(), () => this.settle(), () => this.dream()]
    while (list.length) if (list.splice(Math.floor(this.r * list.length), 1)[0]()) return true
    return false
  }
  private wander(): boolean {
    const to = this.m.rooted ? null : this.m.roam(10, 7, true)
    return !!to && this.m.walkTo(to, 2)
  }
  private approach(): boolean {
    const { m } = this
    const p = m.world.player
    if (m.rooted || !p?.alive || dist2(p, m.pos) > 36 || dist2(p, m.pos) < 9) return false
    return m.walkTo(p, 2)
  }
  private settle(): boolean {
    const { m } = this
    if (m.body.inWater || m.poseAge < 400 || !m.body.onGround || m.led || m.driven) return false
    if (m.sits) m.standUp()
    else if (!m.panicking) m.sitDown()
    return true
  }
  private dream(): boolean {
    this.idle = this.wait(30 + Math.floor(this.r * 31))
    return true
  }
  override canContinue(): boolean {
    return this.m.moving || this.idle > 0
  }
  override tick(): void {
    this.idle--
  }
  override stop(): void {
    this.idle = 0
    this.m.halt()
  }
}
