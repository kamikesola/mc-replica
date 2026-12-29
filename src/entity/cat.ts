import { FOODS } from '../player/vitals'
import { AABB, type Vec3 } from '../control/physics'
import { BLOCK_OF, NAME_BY_BLOCK, NAME_BY_STATE, propOf } from '../terrain/blocks'
import { mixWool } from './breed'
import { Avoid, Breed, Critter, CritterGoal, dist2, Float, Leap, Nearest, Stroll, Tempt, Watch, type Hand, type Used } from './critter'
import { JUMP, LOOK, MOVE } from './goals'
import type { Mob, MobPlayer, MobSave, MobWorld } from './mob'
import { Follow, PetPanic, Sit, Tamable } from './tamable'

/**
 * 猫和豹猫（v39，原版 Cat、Ocelot）。
 *
 * 都怕人：16 格内有人就跑。拿着生鱼蹲着别动，它会自己过来；人一动就吓跑。
 * 猫喂三次里有一次认主，认了主跟着人、睡觉的时候趴到床上，早上可能叼来点东西；还爱坐在箱子、熔炉、床上。
 * 豹猫不认主，喂熟了只是不再怕人，不会自己消失。苦力怕见了它们俩都躲（monster.ts）。
 */

export const CAT_VARIANTS = ['tabby', 'black', 'red', 'siamese', 'british_shorthair', 'calico', 'persian', 'ragdoll', 'white', 'jellie', 'all_black']
const FISH = (i: string) => i === 'minecraft:cod' || i === 'minecraft:salmon'
/** 早上叼来的（没有原版战利品表时用；[东西, 权重]） */
export const GIFTS: [string, number][] = [['rabbit_hide', 10], ['rabbit_foot', 10], ['chicken', 10], ['feather', 10], ['rotten_flesh', 10], ['string', 10], ['phantom_membrane', 2]]

/** 16 格内的生人（原版 AvoidEntityGoal(Player, 16, 0.8, 1.33)）：创造模式的不怕 */
const stranger = (m: Critter) => (): MobPlayer | null => {
  const p = m.world.player
  return p?.alive && p.targetable !== false && Math.abs(p.y - m.pos.y) <= 4 && dist2(p, m.pos) <= 256 && m.canSee(p) ? p : null
}

export class Cat extends Tamable {
  variant = 'black'
  /** 趴着（和主人睡觉、趴床上）、抬头看（relaxed：快睡着了） */
  lying = false
  relaxed = false
  lie = 0
  prevLie = 0
  private readonly shy = new Avoid(this, stranger(this), 0.8, 1.33)
  private readonly tempt = new CatTempt(this)

  constructor(...a: ConstructorParameters<typeof Critter>) {
    super(...a)
    this.goals
      .add(1, new Float(this))
      .add(1, new PetPanic(this, 1.5))
      .add(2, new Sit(this))
      .add(3, new Bedtime(this))
      .add(4, this.tempt)
      .add(5, new GoLie(this))
      .add(6, new Follow(this, 1, 10, 5))
      .add(7, new GoSit(this))
      .add(8, new Leap(this, 0.3))
      .add(9, new Pounce(this))
      .add(10, new Breed(this, 0.8))
      .add(11, new Stroll(this, 0.8))
      .add(12, new Watch(this, 10))
    this.targets.add(1, new Nearest(this, () => (this.tame ? null : this.nearest(16, (m) => m.kind === ('rabbit' as string)))))
    this.goals.add(4, this.shy)
  }

  protected override onTamed(): void {
    if (this.tame) this.goals.remove(this.shy)
  }
  override get fades(): boolean {
    return !this.tame && this.ticks > 2400
  }
  override get mood(): string | null {
    if (!this.tame) return 'cat.stray_ambient'
    if (this.love > 0) return 'cat.purr'
    return Math.random() < 0.25 ? 'cat.purreow' : 'cat.ambient'
  }

  protected override think(): void {
    // 慢慢靠近的时候是蹲着走的，跑的时候快（原版 customServerAiStep 看 MoveControl 的速度）
    this.crouched = this.moving && this.pace === 0.6
    if (this.tempt.running && !this.tame && this.ticks % 100 === 0) this.noise.at('cat.beg_for_food', 1)
    if ((this.lying || this.relaxed) && this.ticks % 5 === 0) this.noise.at('cat.purr', Math.fround(0.6 + 0.4 * (Math.random() - Math.random())))
  }
  crouched = false

  protected override afterTick(): void {
    this.prevLie = this.lie
    this.lie = this.lying ? Math.min(1, this.lie + 0.15) : Math.max(0, this.lie - 0.22)
  }

  override use(world: MobWorld, hand: Hand): Used | null {
    this.world = world
    const { item } = hand
    const v = this.vitals
    if (this.tame) {
      if (!this.ownedBy(hand.by)) return this.nibble(hand)
      const dyed = item ? this.dyeCollar(item) : null
      if (dyed) return { take: 1 }
      if (dyed === null && item && this.likes(item) && v.health < v.maxHealth) {
        v.heal(hand.last ? 1 : (FOODS[item]?.nutrition ?? 1)) // 最后一条：和狼一样
        this.noise.at('cat.eat', 1)
        return { take: 1 }
      }
      const fed = this.nibble(hand)
      if (fed) return fed
      this.order(!this.ordered)
      return {}
    }
    if (item && this.likes(item)) {
      const won = this.dice.nextInt(3) === 0 && world.mayTame?.(this) !== false
      if (won) {
        this.tameTo(hand.by)
        this.order(true)
      }
      world.sparkle?.(this, won ? 'heart' : 'smoke', 7)
      this.noise.at('cat.eat', 1)
      return { take: 1 }
    }
    return this.nibble(hand)
  }

  override matches(o: Mob): boolean {
    return super.matches(o)
  }
  override foal(o: Mob, baby: Mob): void {
    if (!(o instanceof Cat) || !(baby instanceof Cat)) return
    baby.variant = (this.dice.nextBoolean() ? this : o).variant
    if (!this.tame) return
    baby.tameTo(this.owner!)
    baby.order(false)
    baby.collar = mixWool(this.collar, o.collar, this.world.random)
  }
}

/** 拿着鱼慢慢引过来；偶尔（平均 600 tick 一次）会信任这个人一阵子，这时候人动了它也不跑 */
class CatTempt extends Tempt {
  private trusts = false
  constructor(private readonly cat: Cat) {
    super(cat, 0.6, FISH, true, () => !cat.tame)
  }
  override scares = (): boolean => !this.cat.tame && !this.trusts
  override tick(): void {
    super.tick()
    if (!this.trusts && this.chance(this.wait(600))) this.trusts = true
    else if (this.trusts && this.chance(this.wait(500))) this.trusts = false
  }
}

/** 悄悄靠近、扑上去（原版 OcelotAttackGoal） */
class Pounce extends CritterGoal {
  readonly uses = MOVE | LOOK
  override readonly everyTick = true
  private cool = 0
  canUse(): boolean {
    return !!this.m.foe
  }
  override canContinue(): boolean {
    const p = this.m.foe && this.m.being(this.m.foe)
    return !!p?.alive && dist2(p, this.m.pos) <= 225
  }
  override stop(): void {
    this.m.halt()
  }
  override tick(): void {
    const { m } = this
    const p = m.foe && m.being(m.foe)
    if (!p) return
    m.watch(p, 30, 30)
    const near = (m.body.body.width * 2) ** 2
    const d = dist2(p, m.pos)
    const speed = d > near && d < 16 ? 1.33 : d < 225 ? 0.6 : 0.8
    if (m.ticks % 4 === 0 || !m.moving) m.walkTo(p, speed)
    m.pace = speed
    this.cool = Math.max(this.cool - 1, 0)
    if (d > near || this.cool > 0) return
    this.cool = 20
    m.strike(m.foe!)
  }
}

const nameAt = (w: MobWorld, x: number, y: number, z: number): string => NAME_BY_BLOCK[BLOCK_OF[w.block(x, y, z)]]
const isBed = (n: string) => n.endsWith('_bed')

/** 走到一种方块上去（原版 MoveToBlockGoal） */
abstract class ToBlock extends CritterGoal<Cat> {
  readonly uses: number = MOVE | JUMP
  private next = 0
  private tries = 0
  private stay = 0
  protected at: Vec3 | null = null
  constructor(
    cat: Cat,
    private readonly speed: number,
    private readonly range: number,
    private readonly tall: number
  ) {
    super(cat)
  }
  protected abstract fits(x: number, y: number, z: number): boolean
  protected pause(): number {
    return this.wait(200 + Math.floor(this.r * 200))
  }
  canUse(): boolean {
    if (!this.m.tame || this.m.ordered) return false
    if (this.next > 0) {
      this.next--
      return false
    }
    this.next = this.pause()
    return this.look()
  }
  /** 从近到远找一圈 */
  private look(): boolean {
    const [x, y, z] = [Math.floor(this.m.pos.x), Math.floor(this.m.pos.y), Math.floor(this.m.pos.z)]
    for (let k = 0; k <= this.tall; k = k > 0 ? -k : 1 - k)
      for (let l = 0; l < this.range; l++)
        for (let i = 0; i <= l; i = i > 0 ? -i : 1 - i)
          for (let j = i < l && i > -l ? l : 0; j <= l; j = j > 0 ? -j : 1 - j)
            if (this.fits(x + i, y + k - 1, z + j)) {
              this.at = { x: x + i, y: y + k - 1, z: z + j }
              return true
            }
    return false
  }
  override canContinue(): boolean {
    return !this.m.ordered && this.tries >= -this.stay && this.tries <= 1200 && !!this.at && this.fits(this.at.x, this.at.y, this.at.z)
  }
  override start(): void {
    this.go()
    this.tries = 0
    this.stay = Math.floor(this.r * (Math.floor(this.r * 1200) + 1200)) + 1200
    this.m.sitting = false
  }
  private go(): void {
    const { x, y, z } = this.at!
    this.m.walkTo({ x: x + 0.5, y: y + 1, z: z + 0.5 }, this.speed)
  }
  /** 到了没有 */
  protected there = false
  override tick(): void {
    const { x, y, z } = this.at!
    this.there = dist2({ x: x + 0.5, y: y + 1 + 0.5, z: z + 0.5 }, { ...this.m.pos, y: this.m.pos.y + 0.5 }) < 1
    if (this.there) this.tries--
    else if (++this.tries % 40 === 0 || !this.m.moving) this.go()
  }
}
/** 趴到床上（原版 CatLieOnBedGoal） */
class GoLie extends ToBlock {
  constructor(cat: Cat) {
    super(cat, 1.1, 8, 6)
  }
  protected override pause(): number {
    return 40
  }
  protected fits(x: number, y: number, z: number): boolean {
    const w = this.m.world
    return isBed(nameAt(w, x, y, z)) && w.block(x, y + 1, z) === 0
  }
  override stop(): void {
    this.m.lying = false
  }
  override tick(): void {
    super.tick()
    this.m.sitting = false
    this.m.lying = this.there
  }
}
/** 坐到箱子（没开着的）、点着的熔炉、床脚上（原版 CatSitOnBlockGoal） */
class GoSit extends ToBlock {
  constructor(cat: Cat) {
    super(cat, 0.8, 8, 1)
  }
  protected fits(x: number, y: number, z: number): boolean {
    const w = this.m.world
    if (w.block(x, y + 1, z) !== 0) return false
    const s = w.block(x, y, z)
    const n = NAME_BY_STATE[s]
    if (n === 'minecraft:chest') return !w.opened?.(x, y, z)
    if (n === 'minecraft:furnace') return propOf(s, 'lit') === 'true'
    return isBed(n) && propOf(s, 'part') !== 'head'
  }
  override stop(): void {
    this.m.sitting = false
  }
  override tick(): void {
    super.tick()
    this.m.sitting = this.there
  }
}

/** 主人睡觉的时候过去趴着，早上叼来一样东西（原版 CatRelaxOnOwnerGoal） */
class Bedtime extends CritterGoal<Cat> {
  readonly uses = 0
  private at: Vec3 | null = null
  private near = 0
  private get sleeper(): MobPlayer | null {
    const p = this.m.master
    return p?.sleeping !== undefined ? p : null
  }
  canUse(): boolean {
    const { m } = this
    const p = this.sleeper
    if (!m.tame || m.ordered || !p || dist2(p, m.pos) > 100) return false
    const [x, y, z] = [Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)]
    const s = m.world.block(x, y, z)
    if (!isBed(NAME_BY_BLOCK[BLOCK_OF[s]])) return false
    // 床脚那边（原版 朝向的反方向）
    const [dx, dz] = { north: [0, 1], south: [0, -1], west: [1, 0], east: [-1, 0] }[propOf(s, 'facing')!] ?? [0, 0]
    this.at = { x: x + dx, y, z: z + dz }
    return !this.taken()
  }
  private taken(): boolean {
    const a = this.at!
    return this.m.around(12).some((o) => o instanceof Cat && (o.lying || o.relaxed) && Math.abs(o.pos.x - a.x - 0.5) < 2.5 && Math.abs(o.pos.y - a.y) < 2.5 && Math.abs(o.pos.z - a.z - 0.5) < 2.5)
  }
  override canContinue(): boolean {
    return this.m.tame && !this.m.ordered && !!this.sleeper && !!this.at && !this.taken()
  }
  override start(): void {
    this.m.sitting = false
    this.m.walkTo(this.at!, 1.1)
  }
  override stop(): void {
    const { m } = this
    m.lying = m.relaxed = false
    const t = m.world.timeOfDay ?? 0
    if ((m.master?.slept ?? 0) >= 100 && t > 0.77 && t < 0.8 && this.r < 0.7) this.gift()
    this.near = 0
    m.halt()
  }
  private gift(): void {
    const { m } = this
    const a = (m.yaw * Math.PI) / 180
    m.world.gift?.({ x: m.pos.x - Math.sin(a), y: m.pos.y, z: m.pos.z + Math.cos(a) })
  }
  override tick(): void {
    const { m } = this
    const p = this.sleeper
    if (!p || !this.at) return
    m.sitting = false
    if (dist2(p, m.pos) >= 2.5) {
      m.lying = false
      if (!m.moving) m.walkTo(this.at, 1.1)
      return
    }
    if (++this.near > this.wait(16)) {
      m.lying = true
      m.relaxed = false
    } else {
      m.watch(p, 45, 45)
      m.relaxed = true
    }
  }
}

/** 这一格上面坐着猫吗：坐着的话箱子打不开（原版 ChestBlock.isCatSittingOnChest） */
export function catOn(mobs: readonly Mob[], x: number, y: number, z: number): boolean {
  const box = new AABB(x, y + 1, z, x + 1, y + 2, z + 1)
  return mobs.some((m) => m instanceof Cat && m.sitting && !m.dead && m.box.intersects(box))
}

export class Ocelot extends Critter {
  trusting = false
  crouched = false
  private readonly shy = new Avoid(this, stranger(this), 0.8, 1.33)
  private readonly tempt = new Tempt(this, 0.6, FISH, true)

  constructor(...a: ConstructorParameters<typeof Critter>) {
    super(...a)
    this.tempt.scares = () => !this.trusting
    this.goals
      .add(1, new Float(this))
      .add(3, this.tempt)
      .add(4, this.shy)
      .add(7, new Leap(this, 0.3))
      .add(8, new Pounce(this))
      .add(9, new Breed(this, 0.8))
      .add(10, new Stroll(this, 0.8))
      .add(11, new Watch(this, 10))
    this.targets.add(1, new Nearest(this, () => this.nearest(16, (m) => m.kind === 'chicken')))
  }
  override get panicking(): boolean {
    return false
  }
  trust(): void {
    this.trusting = true
    this.goals.remove(this.shy)
  }
  override get fades(): boolean {
    return !this.trusting && this.ticks > 2400
  }
  protected override think(): void {
    this.crouched = this.moving && this.pace === 0.6
  }
  override use(world: MobWorld, hand: Hand): Used | null {
    this.world = world
    const p = world.player
    if ((this.tempt.running || !this.ticks) && !this.trusting && hand.item && this.likes(hand.item) && p && dist2(p, this.pos) < 9) {
      const won = this.dice.nextInt(3) === 0
      if (won) this.trust()
      world.sparkle?.(this, won ? 'heart' : 'smoke', 7)
      return { take: 1 }
    }
    return this.nibble(hand)
  }
  override toJSON(): MobSave {
    return { ...super.toJSON(), ...(this.trusting ? { trusting: true } : {}) }
  }
  protected override restore(s: MobSave): void {
    if (s.trusting) this.trust()
  }
}
