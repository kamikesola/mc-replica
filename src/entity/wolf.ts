import type { MoveInput } from '../control/movement'
import { FOODS, damageHas } from '../player/vitals'
import { inRain } from '../player/living'
import type { ItemStack } from '../items/items'
import type { Foe } from './brain'
import { mixWool } from './breed'
import { Avoid, Critter, CritterGoal, dist2, Float, Breed, Leap, LookAround, Melee, Nearest, notice, Revenge, SCORCHED, Stroll, Watch, type Hand, type Used } from './critter'
import { LOOK } from './goals'
import { Llama } from './llama'
import { type HurtBy, Mob, type MobPlayer, type MobSave, type MobWorld } from './mob'
import { Defend, Follow, PetPanic, Sit, Tamable } from './tamable'

/**
 * 狼（v39，原版 Wolf）。
 *
 * 野的：谁打它，整群一起上，记仇 20..39 秒；自己会去咬羊，见了骷髅也咬。
 * 骨头喂三次里有一次认主：血从 8 变成 40，坐下。主人打谁它咬谁，谁打主人它咬谁；苦力怕和恶魂不碰。
 * 狼铠：伤害全由它挨着，挨一点掉一点耐久，摔死、溺水这些挡不住。
 */

/** 九种花色各住在哪（原版 WolfVariants），别的群系都是 pale。和原版一个群系一个群系对过 */
const HOMES: [RegExp, string][] = [
  [/^(windswept_)?savanna(_plateau)?$/, 'spotted'],
  [/^grove$/, 'snowy'],
  [/^old_growth_pine_taiga$/, 'black'],
  [/^snowy_taiga$/, 'ashen'],
  [/jungle$/, 'rusty'],
  [/^forest$/, 'woods'],
  [/^old_growth_spruce_taiga$/, 'chestnut'],
  [/badlands$/, 'striped']
]
export const WOLF_VARIANTS = ['pale', 'spotted', 'snowy', 'black', 'ashen', 'rusty', 'woods', 'chestnut', 'striped']
export const wolfOf = (biome: string | null | undefined): string => HOMES.find(([r]) => r.test((biome ?? '').replace('minecraft:', '')))?.[1] ?? 'pale'

export const WOLF_ARMOR = 'minecraft:wolf_armor'
const ARMOR_USES = 64
/** 狼铠挡不住的（原版标签 bypasses_wolf_armor） */
const PIERCES = /^(cramming|drown|dry_out|freeze|in_wall|indirect_magic|magic|outside_border|starve|thorns|wither)$/
/** 裂了几道（原版 Crackiness.WOLF_ARMOR）：还剩 95%、69%、32% 以下 */
export const cracks = (st: ItemStack): number => {
  const left = (ARMOR_USES - (st.damage ?? 0)) / ARMOR_USES
  return left < 0.32 ? 3 : left < 0.69 ? 2 : left < 0.95 ? 1 : 0
}

export interface WolfSave {
  anger?: number
  armor?: ItemStack
}

export class Wolf extends Tamable {
  variant = 'pale'
  armor: ItemStack | null = null
  /** 还记仇多少 tick */
  anger = 0
  private grudge: Foe | null = null
  /** 歪着头讨吃的 */
  begging = false
  tilt = 0
  prevTilt = 0
  /** 抖水：湿了、上岸以后抖 2 秒 */
  wet = false
  shaking = false
  shake = 0
  prevShake = 0

  constructor(...a: ConstructorParameters<typeof Critter>) {
    super(...a)
    const wild = (f: () => Foe | null) => () => (this.tame ? null : f())
    this.goals
      .add(1, new Float(this))
      .add(1, new PetPanic(this, 1.5))
      .add(2, new Sit(this))
      .add(3, new Avoid(this, () => this.wary(), 1.5, 1.5)) // v51：羊驼
      .add(4, new Leap(this, 0.4))
      .add(5, new Melee(this, 1, true))
      .add(6, new Follow(this, 1, 10, 2))
      .add(7, new Breed(this, 1))
      .add(8, new Stroll(this, 1))
      .add(9, new Beg(this, 8))
      .add(10, new Watch(this, 8))
      .add(10, new LookAround(this))
    this.targets
      .add(1, new Defend(this, 'attacker'))
      .add(2, new Defend(this, 'struck'))
      .add(3, new Revenge(this))
      .add(4, new Nearest(this, (r) => (this.angryAt('player') ? notice(this, r) : null)))
      .add(5, new Nearest(this, wild(() => this.nearest(16, (m) => /^(sheep|rabbit|fox)$/.test(m.kind)))))
      .add(7, new Nearest(this, () => this.nearest(16, (m) => /^(skeleton|wither_skeleton|stray|bogged)$/.test(m.kind))))
    this.vitals.soak = (type, amount) => this.soak(type, amount)
    this.vitals.onCry = (type, died) => (!died && this.armor && !PIERCES.test(type) ? this.noise.item('item.wolf_armor.damage') : this.noise.cry(died))
  }

  override get headTilt(): number {
    return this.sitting ? 20 : 40
  }

  override alarming(type: string): boolean {
    return SCORCHED.test(type)
  }

  // ---------------------------------------------------------------- 生气

  /** 羊驼：力气越大越怕（原版 WolfAvoidEntityGoal）；看上了就不打别的了 */
  private wary(): MobPlayer | null {
    if (this.tame) return null
    const m = this.nearest(24, (o) => o instanceof Llama, 3) as Llama | null
    if (!m || m.strength < this.dice.nextInt(5)) return null
    this.foe = null
    return this.being(m)
  }
  get angry(): boolean {
    return this.anger > 0
  }
  angryAt(f: Foe): boolean {
    return this.angry && this.grudge === f
  }
  enrage(f: Foe): void {
    this.grudge = f
    this.anger = 20 * (20 + this.dice.nextInt(20))
  }
  calm(): void {
    this.anger = 0
    this.grudge = this.foe = this.hurtWho = null
  }

  override wantsToAttack(m: Mob): boolean {
    if (/^(creeper|ghast|armor_stand)$/.test(m.kind)) return false
    if (m instanceof Wolf) return !m.tame || m.owner !== this.owner
    return !(m instanceof Tamable && m.tame) && !(m as { tamed?: boolean }).tamed
  }

  protected override think(world: MobWorld, _input: MoveInput): void {
    // 盯上了新的：记仇（原版 updatePersistentAnger）
    if (!this.foe && this.grudge && this.grudge !== 'player') this.calm()
    else if (this.foe && this.foe !== this.grudge) this.enrage(this.foe)
    if (this.anger > 0 && this.foe !== 'player' && --this.anger === 0) this.calm()
    const b = this.body
    if (this.wet && !this.shaking && !this.moving && b.onGround && !this.drenched(world)) {
      this.shaking = true
      this.shake = this.prevShake = 0
    }
  }
  private drenched(world: MobWorld): boolean {
    return this.body.inWater || inRain(this.body, world)
  }

  protected override afterTick(world: MobWorld): void {
    this.prevTilt = this.tilt
    this.tilt += ((this.begging ? 1 : 0) - this.tilt) * 0.4
    if (this.drenched(world)) {
      this.wet = true
      if (this.shaking) this.shaking = false
      this.shake = this.prevShake = 0
    } else if (this.shaking) {
      if (this.shake === 0) this.noise.at('wolf.shake', this.noise.volume, 1 + (Math.random() - Math.random()) * 0.2)
      this.prevShake = this.shake
      this.shake += 0.05
      if (this.prevShake >= 2) {
        this.wet = this.shaking = false
        this.shake = this.prevShake = 0
      }
    }
  }

  /** 尾巴翘多高（弧度）：生气竖起来，认了主的看血量，野的耷拉着 */
  get tail(): number {
    if (this.angry) return 1.5393804
    if (!this.tame) return Math.PI / 5
    const max = this.vitals.maxHealth
    return (0.55 - ((max - this.vitals.health) / max) * 0.4) * Math.PI
  }

  override get mood(): string | null {
    if (this.angry) return 'wolf.growl'
    if (Math.random() >= 1 / 3) return 'wolf.ambient'
    return this.tame && this.vitals.health < 20 ? 'wolf.whine' : 'wolf.pant'
  }

  // ---------------------------------------------------------------- 挨打

  override hurtBy(type: string, amount: number, opts: HurtBy = {}): boolean {
    if (!super.hurtBy(type, amount, opts)) return false
    this.ordered = false
    return true
  }
  /** 狼铠替它挨：返回 true 就不掉血 */
  private soak(type: string, amount: number): boolean {
    const a = this.armor
    if (!a || PIERCES.test(type) || damageHas(type, 'bypasses_invulnerability')) return false
    const was = cracks(a)
    const n = Math.ceil(amount)
    a.damage = (a.damage ?? 0) + n
    if (a.damage >= ARMOR_USES) {
      this.armor = null
      this.noise.item('item.wolf_armor.break')
    } else if (cracks(a) !== was) this.noise.item('item.wolf_armor.crack')
    return true
  }

  /** 狼咬过的，也算是主人打的（掉经验、掉玩家打死才掉的东西） */
  override strike(f: Foe): boolean {
    if (!super.strike(f)) return false
    if (f !== 'player' && this.tame) f.hurtByPlayer = 0
    return true
  }
  override get belongings(): ItemStack[] {
    return this.armor ? [this.armor] : []
  }

  protected override onTamed(): void {
    this.vitals.maxHealth = this.tame ? 40 : 8
    if (this.tame) this.vitals.health = 40
  }

  // ---------------------------------------------------------------- 右键

  override use(world: MobWorld, hand: Hand): Used | null {
    this.world = world
    const { item } = hand
    const v = this.vitals
    const mine = this.ownedBy(hand.by)
    if (this.tame) {
      if (this.likes(item ?? undefined) && v.health < v.maxHealth) {
        // 原版先吃掉再看这东西多有营养：手上最后一个已经没了，只按 1 算
        v.heal(2 * (hand.last ? 1 : (FOODS[item!]?.nutrition ?? 1)))
        return this.eaten(hand)
      }
      const dyed = mine && item ? this.dyeCollar(item) : null
      if (dyed) return { take: 1 }
      if (dyed === null) {
        if (item === WOLF_ARMOR && !this.armor && mine && !this.isBaby) {
          this.armor = { item, count: 1 }
          this.noise.item('item.armor.equip_wolf')
          return { take: 1 }
        }
        if (item === 'minecraft:shears' && mine && this.armor) {
          world.spill?.(this.armor, this.pos)
          this.armor = null
          this.noise.item('item.armor.unequip_wolf')
          return { wear: 1 }
        }
        if (item === 'minecraft:armadillo_scute' && this.sitting && this.armor?.damage && mine) {
          this.armor.damage = Math.max(0, this.armor.damage - 8)
          if (!this.armor.damage) delete this.armor.damage
          this.noise.item('item.wolf_armor.repair')
          return { take: 1 }
        }
        const fed = this.nibble(hand)
        if (fed || !mine) return fed
        this.order(!this.ordered)
        this.hop = false
        this.halt()
        this.foe = null
        return {}
      }
      // 颜色一样：什么也不发生，也不坐下
      return this.nibble(hand)
    }
    if (item === 'minecraft:bone' && !this.angry) {
      if (this.dice.nextInt(3) === 0 && world.mayTame?.(this) !== false) {
        this.tameTo(hand.by)
        this.halt()
        this.foe = null
        this.order(true)
        world.sparkle?.(this, 'heart', 7)
      } else world.sparkle?.(this, 'smoke', 7)
      return { take: 1 }
    }
    return this.nibble(hand)
  }

  override matches(o: Mob): boolean {
    return super.matches(o) && !(o as Wolf).sitting
  }
  override foal(o: Mob, baby: Mob): void {
    if (!(o instanceof Wolf) || !(baby instanceof Wolf)) return
    baby.variant = (this.dice.nextBoolean() ? this : o).variant
    if (!this.tame) return
    baby.tameTo(this.owner!)
    baby.collar = mixWool(this.collar, o.collar, this.world.random)
  }

  // ---------------------------------------------------------------- 存档

  override toJSON(): MobSave {
    const wolf: WolfSave = {}
    if (this.armor) wolf.armor = this.armor
    if (this.anger) wolf.anger = this.anger
    return { ...super.toJSON(), ...(Object.keys(wolf).length ? { wolf } : {}) }
  }
  protected override restore(s: MobSave): void {
    super.restore(s)
    this.armor = s.wolf?.armor ?? null
    this.anger = s.wolf?.anger ?? 0
    if (this.anger) this.grudge = 'player'
  }
}

/** 看着拿骨头、拿肉的人，歪头（原版 BegGoal） */
class Beg extends CritterGoal<Wolf> {
  readonly uses = LOOK
  constructor(
    m: Wolf,
    private readonly range: number
  ) {
    super(m)
  }
  private time = 0
  private get who(): MobPlayer | null {
    const p = this.m.world.player
    return p?.alive && dist2(p, this.m.pos) <= this.range ** 2 && [p.held, p.off].some((i) => i === 'minecraft:bone' || this.m.likes(i ?? undefined)) ? p : null
  }
  canUse(): boolean {
    return !!this.who
  }
  override canContinue(): boolean {
    return this.time > 0 && !!this.who
  }
  override start(): void {
    this.m.begging = true
    this.time = this.wait(40 + Math.floor(this.r * 40))
  }
  override stop(): void {
    this.m.begging = false
  }
  override tick(): void {
    this.m.watch(this.m.world.player!)
    this.time--
  }
}
