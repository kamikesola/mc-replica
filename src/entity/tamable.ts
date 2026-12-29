import type { Vec3 } from '../control/physics'
import { AABB, noCollision } from '../control/physics'
import { inTag } from '../terrain/worldgen/feature/tags'
import { BLOCK_OF, NAME_BY_BLOCK } from '../terrain/blocks'
import type { Foe } from './brain'
import { Critter, CritterGoal, dist2, Hunt, Panic } from './critter'
import { JUMP, LOOK, MOVE } from './goals'
import { DYE, Mob, type MobPlayer, type MobSave } from './mob'
import { groundSpot } from './path'

/**
 * 认主人的动物（v39，原版 TamableAnimal）：狼和猫。
 *
 * 右键它让它坐下、站起来（ordered 是主人的话，sitting 是它真的坐着：站在水里、摔在半空的时候坐不下来）；
 * 站着就跟着主人，远了传送过去。主人记的是名字，不是“玩家”，以后好几个人玩也认得出来。
 */
export interface PetSave {
  owner?: string
  /** 主人让它坐着 */
  sit?: boolean
  collar?: number
  variant?: string
}

export abstract class Tamable extends Critter {
  owner: string | null = null
  ordered = false
  sitting = false
  /** 项圈的颜色（DYE 的第几个），认主以后是红的 */
  collar = 14
  /** 哪种花色 */
  abstract variant: string

  get tame(): boolean {
    return this.owner !== null
  }
  override get loves(): boolean {
    return true
  }
  override get persistent(): boolean {
    return this.kept || this.tame
  }

  /** 主人在这个世界里吗 */
  get master(): MobPlayer | null {
    const p = this.world?.player
    return p && this.owner !== null && (p.id ?? 'player') === this.owner ? p : null
  }
  ownedBy(who: string): boolean {
    return this.owner === who
  }

  /** 认主了 */
  tameTo(who: string): void {
    this.owner = who
    this.onTamed()
  }
  protected onTamed(): void {}
  /** 主人叫它坐下 / 站起来 */
  order(sit: boolean): void {
    this.ordered = sit
  }

  override mayAttack(f: Foe): boolean {
    return !(f === 'player' && this.master)
  }
  /** 主人要打的，它愿不愿意打（原版 wantsToAttack） */
  wantsToAttack(_f: Mob): boolean {
    return true
  }
  override packs(o: Critter): boolean {
    return o instanceof Tamable && o.owner === this.owner
  }

  /** 走不开：坐着、在车船上 */
  get stays(): boolean {
    return this.ordered || !!this.riding || !this.master
  }
  /** 离主人 12 格以外 */
  get lost(): boolean {
    const p = this.master
    return !!p && dist2(p, this.pos) >= 144
  }

  /** 传送到主人身边（原版 teleportToAroundBlockPos）：试 10 次，水平差 2..3 格、高低差 1 格以内 */
  warp(): boolean {
    const p = this.master
    if (!p) return false
    const d = this.dice
    const [x, y, z] = [Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)]
    for (let i = 0; i < 10; i++) {
      const dx = d.nextInt(7) - 3
      const dz = d.nextInt(7) - 3
      if (Math.abs(dx) < 2 && Math.abs(dz) < 2) continue
      if (this.land(x + dx, y + d.nextInt(3) - 1, z + dz)) return true
    }
    return false
  }
  private land(x: number, y: number, z: number): boolean {
    const w = this.world
    const below = NAME_BY_BLOCK[BLOCK_OF[w.block(x, y - 1, z)]]
    // 脚下是树叶的不去；那一格得走得了
    if (!groundSpot(w, x, y, z) || inTag(below, 'minecraft:leaves')) return false
    const at: Vec3 = { x: x + 0.5, y, z: z + 0.5 }
    const b = this.body.body
    const { pos } = this
    // 原版是拿碰撞箱平移一整格一整格的距离去试的
    const probe = { x: pos.x + (x - Math.floor(pos.x)), y: pos.y + (y - Math.floor(pos.y)), z: pos.z + (z - Math.floor(pos.z)) }
    if (!noCollision(AABB.body(probe, b.width, b.height).deflate(1e-7), w.shape)) return false
    const from = { ...pos }
    this.body.pos = at
    this.body.prevPos = { ...at }
    this.halt()
    this.warped(from)
    return true
  }
  protected warped(_from: Vec3): void {}

  /** 染项圈：颜色变了返回 true */
  protected dyeCollar(item: string): boolean | null {
    const i = DYES.get(item)
    if (i === undefined) return null
    if (i === this.collar) return false
    this.collar = i
    return true
  }

  override matches(o: Mob): boolean {
    return super.matches(o) && this.tame && o instanceof Tamable && o.tame
  }

  // ---------------------------------------------------------------- 存档

  override toJSON(): MobSave {
    const pet: PetSave = { variant: this.variant }
    if (this.owner !== null) Object.assign(pet, { owner: this.owner, collar: this.collar })
    if (this.ordered) pet.sit = true
    return { ...super.toJSON(), pet }
  }
  protected override restore(s: MobSave): void {
    const p = s.pet
    if (!p) return
    if (p.variant) this.variant = p.variant
    if (p.collar !== undefined) this.collar = p.collar
    if (p.owner !== undefined) {
      this.owner = p.owner
      this.onTamed()
    }
    this.ordered = this.sitting = !!p.sit
  }
}
const DYES = new Map(DYE.map((d, i) => [`minecraft:${d}_dye`, i]))

/** 坐下（原版 SitWhenOrderedToGoal） */
export class Sit extends CritterGoal<Tamable> {
  readonly uses = JUMP | MOVE
  canUse(): boolean {
    const m = this.m
    if (!m.tame || m.body.inWater || !m.body.onGround) return false
    const p = m.master
    if (!p) return true
    if (dist2(p, m.pos) < 144 && p.attacker) return false
    return m.ordered
  }
  override canContinue(): boolean {
    return this.m.ordered
  }
  override start(): void {
    this.m.halt()
    this.m.sitting = true
  }
  override stop(): void {
    this.m.sitting = false
  }
}

/** 跟着主人（原版 FollowOwnerGoal）：远过 from 格开始跟，近到 to 格停下 */
export class Follow extends CritterGoal<Tamable> {
  readonly uses = MOVE | LOOK
  constructor(
    m: Tamable,
    private readonly speed: number,
    private readonly from: number,
    private readonly to: number
  ) {
    super(m)
  }
  private next = 0
  private get gap(): number {
    const p = this.m.master
    return p ? dist2(p, this.m.pos) : 0
  }
  canUse(): boolean {
    return !this.m.stays && this.gap >= this.from ** 2
  }
  override canContinue(): boolean {
    return this.m.moving && !this.m.stays && this.gap > this.to ** 2
  }
  override start(): void {
    this.next = 0
    this.m.walkTo(this.m.master!, this.speed)
  }
  override stop(): void {
    this.m.halt()
  }
  override tick(): void {
    const { m } = this
    const p = m.master
    if (!p) return
    const far = m.lost
    if (!far) m.watch(p)
    if (--this.next > 0) return
    this.next = this.wait(10)
    if (far) m.warp()
    else m.walkTo(p, this.speed)
  }
}

/** 认了主的吓跑的时候，太远就传送回来（原版 TamableAnimalPanicGoal） */
export class PetPanic extends Panic {
  constructor(
    private readonly pet: Tamable,
    speed: number
  ) {
    super(pet, speed)
  }
  override tick(): void {
    if (!this.pet.stays && this.pet.lost) this.pet.warp()
  }
}

/** 帮主人打：谁打了主人（attacker），主人打了谁（struck） */
export class Defend extends Hunt {
  private done = -1
  constructor(
    private readonly pet: Tamable,
    private readonly side: 'attacker' | 'struck'
  ) {
    super(pet, false)
  }
  canUse(): boolean {
    const { pet } = this
    if (!pet.tame || pet.ordered) return false
    const h = pet.master?.[this.side]
    if (!h || h.at === this.done) return false
    this.prey = h.who
    return this.fair(h.who) && pet.wantsToAttack(h.who)
  }
  override start(): void {
    super.start()
    this.done = this.pet.master?.[this.side]?.at ?? -1
  }
}
