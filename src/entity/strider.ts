import type { MoveInput } from '../control/movement'
import { AABB, type Vec3 } from '../control/physics'
import { onPosLegacy } from '../control/movement'
import { attributeValue } from '../items/enchant'
import type { ItemStack } from '../items/items'
import { inRain, type LivingWorld } from '../player/living'
import { FLUID_KIND, FluidKind, FLUIDS } from '../terrain/blocks'
import { cos } from '../terrain/worldgen/math/Mth'
import { Breed, Critter, CritterGoal, FollowParent, LookAround, Panic, Tempt, Watch, type Hand, type Used } from './critter'
import { MOVE } from './goals'
import type { MobSave, MobWorld } from './mob'
import { heedsLure, type Lured, type Reins, SADDLE, saddleUp, seatOn, thud, trot, untrot } from './mount'
import { onLava } from './path'

/**
 * 炽足兽（v49，原版 Strider）：在岩浆上走，离开岩浆就冷得发抖，走得慢。拿诡异菌钓竿骑着它过岩浆海。
 *
 * 岩浆对它是硬的：最上面那一格岩浆，下半格当成方块（原版 LiquidBlock.getCollisionShape），脚从上面来才踩得住；沉下去了就慢慢浮上来。
 * 骑着走的每一 tick 和原版对过（tests/fixtures/mounts49.json）。
 */
const f32 = Math.fround
const lava = (w: Pick<LivingWorld, 'block'>, x: number, y: number, z: number) => FLUID_KIND[w.block(x, y, z)] === FluidKind.lava
const CRUST = [new AABB(0, 0, 0, 1, 0.5, 1)]
/** 冷的时候慢多少（原版 suffocating_modifier） */
const CHILL = f32(0.34)

export class Strider extends Critter implements Lured {
  readonly lure = 'minecraft:warped_fungus_on_a_stick'
  readonly riders: object[] = []
  readonly items: (ItemStack | null)[] = []
  reins: Reins | null = null
  saddle: ItemStack | null = null
  boosting = false
  boostTime = 0
  boostTotal = 0
  readonly seats = 1
  readonly thuds: Lured['thuds'] = new Map()
  /** 冷得发抖 */
  cold = false
  /** 这一 tick 开始的时候湿着 */
  private wet = false
  private readonly tempt = new Tempt(this, 1.4, (i) => i === 'minecraft:warped_fungus' || i === this.lure)

  constructor(...a: ConstructorParameters<typeof Critter>) {
    super(...a)
    this.body.lavaWalker = true
    this.vitals.fell = (far, n, soft) => thud(this, n, far, soft)
    this.goals
      .add(1, new Panic(this, 1.65))
      .add(2, new Breed(this, 1))
      .add(3, this.tempt)
      .add(4, new ToLava(this))
      .add(5, new FollowParent(this, 1))
      .add(7, new Wander(this))
      .add(8, new Watch(this, 8))
      .add(8, new LookAround(this))
  }

  // ---------------------------------------------------------------- 骑

  heeds(held: string | null, off: string | null): boolean {
    return heedsLure(this, held, off)
  }
  get driven(): boolean {
    return !!this.riders.length && !!this.saddle && !!this.reins && !this.dead
  }
  override get idle(): boolean {
    return this.driven
  }
  /** 冷了先打折，再算迅捷、缓慢 */
  override get movementSpeed(): number {
    const base = this.type.attributes!.movement_speed
    return Math.max(0, attributeValue(this.vitals.effectMods, 'movement_speed', this.cold ? base + base * -CHILL : base))
  }
  get pace0(): number {
    return this.movementSpeed * f32(this.cold ? 0.35 : 0.55)
  }
  ready({ item, sneaking, off = null }: Parameters<Lured['ready']>[0]): boolean {
    return this.heeds(item, off) && !this.riders.length && !sneaking
  }
  override use(world: MobWorld, hand: Hand): Used | null {
    this.world = world
    const got = saddleUp(this, hand)
    if (got) return got
    const fed = this.nibble(hand)
    if (fed) this.noise.at('strider.eat', 1, 1 + (Math.random() - Math.random()) * 0.2)
    return fed
  }
  protected override think(_world: MobWorld, input: MoveInput): void {
    if (this.driven) trot(this, input)
  }

  // ---------------------------------------------------------------- 岩浆

  protected override beforeAi(world: MobWorld): void {
    super.beforeAi(world)
    const b = this.body
    const { x, y, z } = b.pos
    // 骑在另一只上面的，下面那只冷它就冷
    const under = this.riding
    this.cold = !(lava(world, Math.floor(x), Math.floor(y), Math.floor(z)) || lava(world, ...onPosLegacy(b, this.ground(world))) || b.lavaHeight > 0) || (under instanceof Strider && under.cold)
    this.wet = b.inWater || inRain(b, world)
    if (Math.floor(world.random() * 140) === 0 && this.tempt.running) this.noise.call('strider.happy')
    else if (Math.floor(world.random() * 60) === 0 && this.panicking) this.noise.call('strider.retreat')
  }
  /** 它脚下的地：岩浆也算（原版 EntityCollisionContext） */
  protected override ground<W extends LivingWorld>(world: W): W {
    const { pos } = this.body
    const crust = (x: number, y: number, z: number) => pos.y > y + 0.5 - 1e-5 && FLUIDS[world.block(x, y, z)].source && lava(world, x, y, z) && !lava(world, x, y + 1, z)
    const shape = Object.assign((x: number, y: number, z: number) => (crust(x, y, z) ? CRUST : world.shape(x, y, z)), { reach: world.shape.reach, solids: world.shape.solids })
    return Object.create(world, { shape: { value: shape } }) as W
  }
  /** 沉在岩浆里：往上浮（原版 floatStrider） */
  protected override afterTick(world: MobWorld): void {
    super.afterTick(world)
    if (!this.driven) untrot(this)
    const b = this.body
    // 怕水，怕雨。走进水里那一刻就疼；有人骑着的晚一刻（原版那时候等客户端报了位置才看水）
    if (!this.dead && (this.driven ? this.wet : b.inWater || inRain(b, world))) this.vitals.hurt('drown', 1)
    if (!b.inLava) return
    const [x, y, z] = [Math.floor(b.pos.x), Math.floor(b.pos.y), Math.floor(b.pos.z)]
    if (b.pos.y > y + 0.5 - 1e-5 && !lava(world, x, y + 1, z)) b.onGround = true
    else {
      b.velocity.x *= 0.5
      b.velocity.y = b.velocity.y * 0.5 + 0.05
      b.velocity.z *= 0.5
    }
  }

  /** 踩一步响什么；每步比别的生物早一点（原版 nextStep） */
  tread(): { id: string; volume: number; brisk: boolean } {
    return { id: this.body.inLava ? 'entity.strider.step_lava' : 'entity.strider.step', volume: 1, brisk: true }
  }
  override get mood(): string | null {
    return this.panicking || this.tempt.running ? null : 'strider.ambient'
  }

  protected override readonly feet = onLava
  /** 喜欢岩浆；已经在岩浆里了就不想上岸（原版 getWalkTargetValue） */
  protected override walkValue(world: MobWorld, x: number, y: number, z: number): number {
    return lava(world, x, y, z) ? 10 : this.body.inLava ? -Infinity : 0
  }

  // ---------------------------------------------------------------- 能坐的东西（Vehicle）

  get velocity(): Vec3 {
    return this.body.velocity
  }
  drop(who: object): void {
    const i = this.riders.indexOf(who)
    if (i >= 0) this.riders.splice(i, 1)
    if (!this.riders.length) this.reins = null
  }
  /** 走起来一颠一颠的（原版 getPassengerAttachmentPoint） */
  seat(attach: number): Vec3 {
    const k = Math.min(0.25, f32(this.walkSpeed))
    const bob = f32(f32(f32(f32(0.12) * cos(f32(f32(this.walkPos) * 1.5))) * 2) * k)
    return seatOn(this.pos, this.type.height * this.scale + f32(bob * this.scale), attach)
  }

  // ---------------------------------------------------------------- 身上的东西、存档

  override get belongings(): ItemStack[] {
    return this.saddle ? [this.saddle] : []
  }
  override toJSON(): MobSave {
    return { ...super.toJSON(), ...(this.saddle ? { saddled: true } : {}) }
  }
  protected override restore(s: MobSave): void {
    if (s.saddled) this.saddle = { item: SADDLE, count: 1 }
  }
}

/** 上了岸就去找岩浆（原版 StriderGoToLavaGoal）：左右 8 格、上下 2 格 */
class ToLava extends CritterGoal<Strider> {
  readonly uses = MOVE
  private to: { x: number; y: number; z: number } | null = null
  private next = 0
  private tries = 0
  private good(x: number, y: number, z: number): boolean {
    return lava(this.m.world, x, y, z) && FLUID_KIND[this.m.world.block(x, y + 1, z)] === FluidKind.none && this.m.world.shape(x, y + 1, z).length === 0
  }
  canUse(): boolean {
    if (this.m.body.inLava || this.next-- > 0) return false
    this.next = this.wait(200 + Math.floor(this.r * 200))
    this.to = this.find()
    return !!this.to
  }
  private find() {
    const { pos } = this.m
    const [x, y, z] = [Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z)]
    // 从近到远一圈一圈找，先看同一层，再看上一层下一层
    for (const dy of [0, 1, -1, 2, -2])
      for (let l = 0; l < 8; l++)
        for (let dx = 0; dx <= l; dx = dx > 0 ? -dx : 1 - dx)
          for (let dz = dx < l && dx > -l ? l : 0; dz <= l; dz = dz > 0 ? -dz : 1 - dz) if (this.good(x + dx, y + dy - 1, z + dz)) return { x: x + dx, y: y + dy - 1, z: z + dz }
    return null
  }
  override canContinue(): boolean {
    return !this.m.body.inLava && !!this.to && this.good(this.to.x, this.to.y, this.to.z) && this.tries < 1200
  }
  override start(): void {
    this.tries = 0
    this.m.walkTo(this.to!, 1)
  }
  override tick(): void {
    if (++this.tries % 20 === 0) this.m.walkTo(this.to!, 1)
  }
}

/** 到处走走（原版 RandomStrollGoal，平均 60 刻一次，不躲水的那种） */
class Wander extends CritterGoal<Strider> {
  readonly uses = MOVE
  private to: { x: number; y: number; z: number } | null = null
  canUse(): boolean {
    if (!this.chance(this.wait(60))) return false
    this.to = this.m.roam(10, 7, false)
    return !!this.to
  }
  override canContinue(): boolean {
    return this.m.moving
  }
  override start(): void {
    this.m.walkTo(this.to!, 1)
  }
  override stop(): void {
    this.m.halt()
  }
}

