import { damageAfterArmor } from '../items/armor'
import { damageImmune, damageProtection, type Equipment } from '../items/enchant'
import { effectAttributes, passTick, updateEffect, type EffectInstance } from './effects'
import type { Blow } from '../control/guard'
import DATA from './vitals.json'

/**
 * 生命值、饥饿、氧气、着火、药水效果（v10.4）。只有数据和规则，不碰方块、不碰 DOM，Node 里的测试可以直接跑。
 *
 * 对应原版的几处代码：
 *   FoodData                 饥饿值、饱和度、消耗度，自然回血、饿肚子
 *   LivingEntity.hurtServer  受伤：无敌时间、抗性提升、伤害吸收
 *   LivingEntity.baseTick    窒息、溺水（氧气）、受伤动画和无敌时间倒数、药水效果
 *   Entity.baseTick          着火、岩浆、掉出世界
 *   MobEffect 的几个子类     生命恢复、中毒、凋零、饥饿、饱和、伤害吸收、瞬间治疗 / 伤害（v26）
 *                            效果怎么叠、属性加成在 effects.ts
 *
 * 数都在 vitals.json 里，由 tools/vanilla/gen-vitals.py 从原版的字节码和数据里导出。
 * 原版的生命值、饱和度、消耗度都是 float：这里每次算完都用 Math.fround 截成 float，和原版逐位一样。
 *
 * 哪一步在 tick 的什么时候做，在 player/living.ts。
 */

const f32 = Math.fround

export type Difficulty = 'peaceful' | 'easy' | 'normal' | 'hard'

export const FOOD = DATA.food
export const EXHAUSTION = DATA.exhaustion

export interface DamageType {
  exhaustion: number
  /** 死亡信息的 id（原版 death.attack.<message>） */
  message: string
  tags: string[]
  /** v11.1：打玩家时随难度变（原版 DamageScaling）；没有这个字段就是 never */
  scaling?: 'always' | 'when_caused_by_living_non_player'
}
export const DAMAGE = DATA.damage as unknown as Record<string, DamageType>

export function damageHas(type: string, tag: string): boolean {
  return DAMAGE[type]?.tags.includes(tag) ?? false
}

export interface EffectInfo {
  color: string
  kind: 'good' | 'bad' | 'neutral'
  /** 生命恢复、中毒、凋零：每隔 interval >> 等级 tick 起一次作用 */
  interval?: number
}
export const EFFECTS = DATA.effects as unknown as Record<string, EffectInfo>

export interface FoodInfo {
  nutrition: number
  saturation: number
  /** 吃多久（tick），一般 32 */
  ticks: number
  canAlwaysEat?: boolean
  drink?: boolean
  /** [效果, 等级, 时长, 概率] */
  effects?: [string, number, number, number][]
  removeEffects?: string[]
  clearEffects?: boolean
  /** 紫颂果：随机传送，范围是边长 16 的方块 */
  teleport?: number
  /** 吃完剩下的东西：碗、玻璃瓶 */
  remainder?: string
}
export const FOODS = DATA.foods as unknown as Record<string, FoodInfo>

// ---------------------------------------------------------------- 饥饿

/** 原版 FoodData */
export class FoodData {
  foodLevel = FOOD.maxFood
  saturation = FOOD.startSaturation
  exhaustion = 0
  tickTimer = 0

  /** 吃东西：饥饿值加上去（最多 20），饱和度加上去（不能超过饥饿值） */
  eat(nutrition: number, saturation: number): void {
    this.foodLevel = Math.min(Math.max(nutrition + this.foodLevel, 0), FOOD.maxFood)
    this.saturation = f32(Math.min(Math.max(f32(saturation + this.saturation), 0), this.foodLevel))
  }

  /** 按“饱和度系数”吃（原版 eat(int, float)，饱和效果用）：饱和度 = 饥饿值 × 系数 × 2 */
  eatModifier(nutrition: number, modifier: number): void {
    this.eat(nutrition, f32(f32(nutrition * modifier) * 2))
  }

  addExhaustion(x: number): void {
    this.exhaustion = f32(Math.min(f32(this.exhaustion + x), FOOD.exhaustionCap))
  }

  get needsFood(): boolean {
    return this.foodLevel < FOOD.maxFood
  }

  /**
   * 每 tick（原版 FoodData.tick）：
   *   消耗度攒够 4 → 扣 1 点饱和度；饱和度没了就扣 1 点饥饿值（和平模式不扣）
   *   自然回血：饥饿值满 20 且有饱和度 → 每 10 tick 回 饱和度/6（最多 1 点），扣同样多的消耗度
   *             饥饿值 ≥ 18 → 每 80 tick 回 1 点，扣 6 消耗度
   *   饿肚子：饥饿值 0 → 每 80 tick 掉 1 点血；简单停在 10 点，普通停在 1 点，困难会饿死
   */
  tick(v: Vitals): void {
    if (this.exhaustion > FOOD.exhaustionPerPoint) {
      this.exhaustion = f32(this.exhaustion - FOOD.exhaustionPerPoint)
      if (this.saturation > 0) this.saturation = f32(Math.max(this.saturation - 1, 0))
      else if (v.difficulty !== 'peaceful') this.foodLevel = Math.max(this.foodLevel - 1, 0)
    }
    const regen = v.naturalRegeneration
    if (regen && this.saturation > 0 && v.isHurt && this.foodLevel >= FOOD.saturatedRegenFood) {
      if (++this.tickTimer >= FOOD.saturatedRegenInterval) {
        const f = Math.min(this.saturation, FOOD.saturatedRegenMax)
        v.heal(f32(f / 6))
        v.causeExhaustion(f)
        this.tickTimer = 0
      }
    } else if (regen && this.foodLevel >= FOOD.regenFood && v.isHurt) {
      if (++this.tickTimer >= FOOD.regenInterval) {
        v.heal(1)
        v.causeExhaustion(FOOD.regenExhaustion)
        this.tickTimer = 0
      }
    } else if (this.foodLevel <= 0) {
      if (++this.tickTimer >= FOOD.starveInterval) {
        if (v.health > FOOD.starveEasyFloor || v.difficulty === 'hard' || (v.health > 1 && v.difficulty === 'normal')) v.hurt('starve', 1)
        this.tickTimer = 0
      }
    } else this.tickTimer = 0
  }
}

// ---------------------------------------------------------------- 生命

/**
 * 会受伤的东西：玩家（isPlayer），测试里也用来模拟原版的猪（isPlayer = false，没有饥饿）。
 */
export class Vitals {
  health = 20
  /** 没有效果时的生命上限（v26：生命提升每级 +4） */
  baseHealth = 20
  /** 伤害吸收（金心），由伤害吸收效果给 */
  absorption = 0
  food = new FoodData()
  air = 300
  maxAir = 300
  /**
   * 还要烧多少 tick（原版 remainingFireTicks）。> 0 在着火；≤ 0 没着火。
   * 不在火里时会被设成 -fireImmuneTicks：玩家 -20，所以玩家碰到火要先过 20 tick 才会着起来
   */
  fireTicks = 0
  fireImmuneTicks = 20
  /** 摔落距离（格，float）：往下走时累加，落地时算伤害然后清零 */
  fallDistance = 0
  /** 受伤后 20 tick 内（实际看 > 10）只吃比上次更大的伤害的差值（原版 invulnerableTime / lastHurt） */
  invulnerableTime = 0
  lastHurt = 0
  /** 受伤动画（10 → 0）：HUD 的心闪一下 */
  hurtTime = 0
  effects = new Map<string, EffectInstance>()
  tickCount = 0
  dead = false
  /** 最后一次受的伤（死亡信息用） */
  lastDamage: string | null = null
  /** 最后爬过的东西（v13：梯子、藤蔓……；落地就清掉）：摔死时的死亡信息用 */
  lastClimbable: string | null = null
  /** 最后一次是谁打的（v11.1：死亡信息“被僵尸杀死了”；生物的中文名） */
  lastAttacker: string | null = null
  /** 护甲值（v11.1，原版 armor 属性：僵尸 2；v12：玩家穿的盔甲加起来，control/person.ts 每 tick 更新） */
  armor = 0
  /** 盔甲韧性（v12：钻石每件 2、下界合金每件 3） */
  toughness = 0
  /** v49：挨了一下，无敌时间里的也算（生物的腿蹬一下） */
  onFlinch: (() => void) | null = null
  /** 护甲管用的伤害打到身上时（v12：玩家的盔甲掉耐久，原版 hurtArmor）：伤害是减伤前的 */
  onArmorHurt: ((type: string, amount: number) => void) | null = null

  /** v19：身上穿的、手上拿的（算附魔减伤）；生物没有 */
  equipment: (() => Equipment) | null = null
  /** v19：水下呼吸（原版 oxygen_bonus 属性）：每 tick 有 n / (n + 1) 的机会不耗氧气 */
  oxygenBonus = 0
  /** v19：着火烧多久（原版 burning_time 属性，火焰保护每级 −15%） */
  burningTime = 1

  isPlayer = true
  /** v26：亡灵（僵尸、骷髅）：治疗和伤害反过来，中毒、生命恢复没用（原版 inverted_healing_and_harm、ignores_poison_and_regen） */
  undead = false
  /** v26：别的加不上的效果（蜘蛛不怕中毒） */
  immuneTo: readonly string[] = []
  /** v41：这种伤害伤得到吗；不管从哪来的都先问它（凋灵） */
  ward: ((type: string) => boolean) | null = null
  /** v41：什么效果都加不上（凋灵） */
  effectProof = false
  /** v27：这种伤害打几折（女巫不太怕魔法）；没有就是照扣 */
  resist: ((type: string) => number) | null = null
  /** 摔不伤（v11：鸡） */
  fallDamageImmune = false
  /** v29：不怕火（烈焰人）：火、岩浆、火球都伤不到，也点不着 */
  fireImmune = false
  /** 创造模式（原版 abilities.invulnerable）：只有掉出世界、/kill 能伤到；不饿；不摔 */
  creative = false
  difficulty: Difficulty = 'normal'
  /** 游戏规则 naturalRegeneration */
  naturalRegeneration = true
  /** 生命值变化时 HUD 用（原版 Gui 里的 lastHealth / healthBlinkTime） */
  onHurt: ((type: string, amount: number) => void) | null = null
  /** v13：受伤之前（过了免疫、和平模式 0 伤害、抗火这几关以后，原版在这里 stopSleeping）。control/person.ts 用它把玩家叫醒 */
  beforeHurt: (() => void) | null = null
  /** v38：举着盾：挡住这一下返回 true（在难度算完以后、护甲之前）；blocked：挡住了，不在无敌时间里 */
  shield: ((type: string, amount: number, blow?: Blow) => boolean) | null = null
  onBlocked: (() => void) | null = null
  /** v37：喊疼、死的那一声：无敌时间里又挨了更重的一下不喊（原版 hurtServer 的 v7） */
  onCry: ((type: string, died: boolean) => void) | null = null
  /** v37：摔下来要掉血了（在掉血之前） */
  onLanded: ((damage: number) => void) | null = null
  /** v39：摔多高才疼（原版 safe_fall_distance）、疼打几折（fall_damage_multiplier）：马是 6 格、一半 */
  safeFall = 3
  fallScale = 1
  /** v39：落地了，摔了多远、该掉多少血（可能是 0） */
  fell: ((distance: number, damage: number, multiplier: number) => void) | null = null
  /** v39：有东西替它挨（狼铠）：返回 true 就不掉血 */
  soak: ((type: string, amount: number) => boolean) | null = null

  get maxHealth(): number {
    const e = this.effects.get('health_boost')
    return e ? this.baseHealth + 4 * (e.amplifier + 1) : this.baseHealth
  }
  set maxHealth(n: number) {
    this.baseHealth = n
  }

  get isHurt(): boolean {
    return this.health > 0 && this.health < this.maxHealth
  }

  get onFire(): boolean {
    return this.fireTicks > 0
  }

  setHealth(h: number): void {
    this.health = f32(Math.min(Math.max(h, 0), this.maxHealth))
  }

  heal(n: number): void {
    if (this.health > 0) this.setHealth(f32(this.health + n))
  }

  /** 伤害吸收的上限：伤害吸收效果每级 4 点（原版 max_absorption 属性） */
  get maxAbsorption(): number {
    const e = this.effects.get('absorption')
    return e ? 4 * (e.amplifier + 1) : 0
  }

  setAbsorption(a: number): void {
    this.absorption = f32(Math.min(Math.max(a, 0), this.maxAbsorption))
  }

  /** 加消耗度（原版 Player.causeFoodExhaustion）：创造模式不加 */
  causeExhaustion(x: number): void {
    if (this.isPlayer && !this.creative) this.food.addExhaustion(x)
  }

  // ---------------------------------------------------------------- 受伤

  /** 免疫这种伤害吗（原版 isInvulnerableTo）：创造模式除了掉出世界都免疫 */
  isInvulnerableTo(type: string): boolean {
    if (this.equipment && damageImmune(this.equipment(), type)) return true // v19：冰霜行者不怕岩浆块
    return this.isPlayer && this.creative && !damageHas(type, 'bypasses_invulnerability')
  }

  /**
   * 受伤（原版 LivingEntity.hurtServer）。返回有没有受到伤害。
   *
   * 无敌时间：受伤后 invulnerableTime = 20，每 tick 减 1。大于 10 的时候（也就是受伤后的 10 tick 内）
   * 再受伤，只有比上次大的伤害才算，而且只扣差值。所以站在仙人掌边上不是每 tick 掉血，而是每 10 tick 掉 1 点。
   *
   * v11.1 by：是哪只怪物（或者它射的箭、它的爆炸）造成的。玩家被怪物伤到时伤害随难度变（原版 Player.hurtServer）：
   *   和平 0（不受伤）、简单 min(伤害 / 2 + 1, 伤害)、普通不变、困难 ×1.5；爆炸不管是谁都变
   * v38 blow：从哪来的（盾牌看它在不在前面）
   */
  hurt(type: string, amount: number, by?: string, blow?: Blow): boolean {
    if (this.dead || this.isInvulnerableTo(type) || this.ward?.(type) === false) return false
    if (this.isPlayer) {
      const sc = DAMAGE[type]?.scaling
      if (sc === 'always' || (sc === 'when_caused_by_living_non_player' && by)) amount = scaleForDifficulty(amount, this.difficulty)
    }
    if (this.isPlayer && amount === 0) return false
    if (damageHas(type, 'is_fire') && (this.fireImmune || this.effects.has('fire_resistance'))) return false
    this.beforeHurt?.()
    amount = f32(Math.max(amount, 0))
    // v38：盾牌挡住的：伤害变成 0，但是照样进入无敌时间
    if (amount > 0 && this.shield?.(type, amount, blow)) {
      if (this.invulnerableTime > 10 && !damageHas(type, 'bypasses_cooldown')) return false
      this.lastHurt = 0
      this.invulnerableTime = 20
      this.onBlocked?.()
      return false
    }
    this.onFlinch?.()
    let fresh = false
    if (this.invulnerableTime > 10 && !damageHas(type, 'bypasses_cooldown')) {
      if (amount <= this.lastHurt) return false
      this.actuallyHurt(type, f32(amount - this.lastHurt))
      this.lastHurt = amount
    } else {
      fresh = true
      this.lastHurt = amount
      this.invulnerableTime = 20
      this.actuallyHurt(type, amount)
      this.hurtTime = 10
    }
    this.lastDamage = type
    this.lastAttacker = by ?? null
    this.onHurt?.(type, amount)
    if (this.health <= 0) this.dead = true
    if (fresh) this.onCry?.(type, this.dead)
    return true
  }

  /** 真正扣血（原版 actuallyHurt）：护甲减伤 → 抗性提升减伤 → 先扣伤害吸收 → 再扣生命值；玩家扣了血才加消耗度 */
  private actuallyHurt(type: string, amount: number): void {
    if (this.soak?.(type, amount)) return
    amount = this.afterArmor(type, amount)
    amount = this.afterResistance(type, amount)
    if (this.resist) amount = f32(amount * f32(this.resist(type)))
    const g = f32(Math.max(amount - this.absorption, 0))
    this.setAbsorption(f32(this.absorption - f32(amount - g)))
    if (g !== 0) {
      this.causeExhaustion(DAMAGE[type].exhaustion)
      this.setHealth(f32(this.health - g))
      this.setAbsorption(f32(this.absorption - g))
    }
  }

  /**
   * 护甲（v11.1，原版 CombatRules.getDamageAfterAbsorb；v12 加上韧性，见 items/armor.ts）：
   * 有效护甲 = clamp(护甲 - 伤害 / (2 + 韧性 / 4), 护甲 × 0.2, 20)，减伤 有效护甲 / 25。摔落、饿死这些无视护甲
   */
  private afterArmor(type: string, amount: number): number {
    if (damageHas(type, 'bypasses_armor')) return amount
    this.onArmorHurt?.(type, amount)
    if (this.armor <= 0) return amount
    return damageAfterArmor(amount, this.armor, this.toughness)
  }

  /** 抗性提升：每级减 20%（原版 getDamageAfterMagicAbsorb；饿死无视效果，掉出世界无视抗性） */
  private afterResistance(type: string, amount: number): number {
    if (damageHas(type, 'bypasses_effects')) return amount
    const r = this.effects.get('resistance')
    if (r && !damageHas(type, 'bypasses_resistance')) {
      const i = (r.amplifier + 1) * 5
      amount = f32(Math.max(f32(f32(amount * (25 - i)) / 25), 0))
    }
    if (amount <= 0) return 0
    // v19：保护类附魔（原版 CombatRules.getDamageAfterMagicAbsorb）：最多算 20 点，每点减 4%
    if (!this.equipment || damageHas(type, 'bypasses_enchantments')) return amount
    const p = Math.min(Math.max(damageProtection(this.equipment(), type), 0), 20)
    return p > 0 ? f32(amount * f32(1 - f32(p / 25))) : amount
  }

  // ---------------------------------------------------------------- 摔落

  /**
   * 摔落伤害（原版 LivingEntity.causeFallDamage / calculateFallDamage）：
   * 伤害 = ceil((摔落距离 - 3) × 方块的系数)，3 是原版的 safe_fall_distance 属性（v26：跳跃提升每级 +1）。
   * 创造模式（能飞的玩家）不摔。
   */
  causeFallDamage(distance: number, multiplier: number, type = 'fall'): void {
    if ((this.isPlayer && this.creative) || this.fallDamageImmune) return
    const safe = this.safeFall + (this.effects.get('jump_boost')?.amplifier ?? -1) + 1
    const i = Math.ceil(f32(f32(distance - safe) * multiplier) * this.fallScale)
    this.fell?.(distance, Math.max(i, 0), multiplier)
    if (i <= 0) return
    this.onLanded?.(i)
    this.hurt(type, i)
  }

  // ---------------------------------------------------------------- 着火

  /** 点着，至少烧 ticks（原版 igniteForTicks：只会变长不会变短） */
  ignite(ticks: number): void {
    ticks = Math.ceil(ticks * this.burningTime)
    if (this.fireTicks < ticks) this.fireTicks = ticks
  }

  /** 灭火（原版 clearFire / extinguishFire） */
  clearFire(): void {
    this.fireTicks = Math.min(0, this.fireTicks)
  }

  // ---------------------------------------------------------------- 药水效果

  /** v26：这种效果加得上吗（原版 canBeAffected） */
  canHave(id: string): boolean {
    return !this.effectProof && !(this.undead && (id === 'poison' || id === 'regeneration')) && !this.immuneTo.includes(id)
  }

  /**
   * 加一个效果（原版 addEffect；和已有的怎么叠见 effects.ts 的 updateEffect）。返回起作用的变了没有。
   * 伤害吸收：每喝一次都把金心补满（原版 AbsorptionMobEffect.onEffectStarted），哪怕没有换成新的
   */
  addEffect(id: string, amplifier: number, duration: number): boolean {
    if (!this.canHave(id)) return false
    const old = this.effects.get(id)
    const changed = old ? updateEffect(old, { amplifier, duration }) : !!this.effects.set(id, { amplifier, duration })
    if (id === 'absorption') this.setAbsorption(Math.max(this.absorption, 4 * (amplifier + 1)))
    this.clampToMax()
    return changed
  }

  removeEffect(id: string): boolean {
    if (!this.effects.delete(id)) return false
    this.clampToMax()
    return true
  }

  /** 生命提升、伤害吸收没了或者变弱了：多出来的心没了（原版 onAttributeUpdated） */
  private clampToMax(): void {
    if (this.health > this.maxHealth) this.health = this.maxHealth
    if (this.absorption > this.maxAbsorption) this.setAbsorption(this.absorption)
  }

  /** v26：身上的效果给的属性加成 */
  get effectMods(): [string, number, string][] {
    return this.effects.size ? effectAttributes(this.effects) : NO_MODS
  }

  /**
   * v26：瞬间治疗、瞬间伤害（原版 HealOrHarmMobEffect.applyInstantenousEffect）：治疗 4、8、16……，伤害 6、12、24……，亡灵反过来。
   * scale：喷溅药水离得远就弱一些，滞留药水是一半。hurt：谁来扣血（生物那边还要管击退、算谁打的）
   */
  applyInstant(id: string, amplifier: number, scale = 1, hurt: (amount: number) => void = (n) => void this.hurt('magic', n)): void {
    const heals = (id === 'instant_health') !== this.undead
    if (heals) this.heal(Math.trunc(scale * Math.max(4 << amplifier, 0) + 0.5))
    else hurt(Math.trunc(scale * (6 << amplifier) + 0.5))
  }

  clearEffects(): void {
    for (const id of [...this.effects.keys()]) this.removeEffect(id)
  }

  /**
   * 每 tick 走一遍效果（原版 tickEffects → MobEffectInstance.tickServer）：
   * 先看这一 tick 要不要起作用（用的是减之前的剩余时间，永远的看活了多少 tick），起作用返回 false 的效果直接去掉；
   * 再把剩余时间减 1，减到 0 去掉（v26：或者换成后面藏着的）
   */
  tickEffects(): void {
    for (const [id, e] of [...this.effects]) {
      if (shouldApply(id, e.duration === -1 ? this.tickCount : e.duration, e.amplifier) && !this.applyEffect(id, e.amplifier)) {
        this.removeEffect(id)
        continue
      }
      const { alive, swapped } = passTick(e)
      if (!alive) this.removeEffect(id)
      else if (swapped) this.clampToMax()
    }
  }

  private applyEffect(id: string, amp: number): boolean {
    switch (id) {
      case 'regeneration':
        if (this.health < this.maxHealth) this.heal(1)
        return true
      case 'poison':
        if (this.health > 1) this.hurt('magic', 1)
        return true
      case 'wither':
        this.hurt('wither', 1)
        return true
      case 'hunger':
        this.causeExhaustion(f32(0.005 * (amp + 1)))
        return true
      case 'saturation':
        if (this.isPlayer) this.food.eatModifier(amp + 1, 1)
        return true
      case 'instant_health':
      case 'instant_damage':
        // 药箭射中、/effect 给的：下一 tick 起作用
        this.applyInstant(id, amp)
        return true
      case 'absorption':
        // 金心被打光了，效果也就结束了
        return this.absorption > 0
    }
    return true
  }

  // ---------------------------------------------------------------- 吃

  canEat(food: FoodInfo): boolean {
    return !!food.canAlwaysEat || this.creative || this.food.needsFood
  }

  /** 吃完一个（原版 FoodProperties.onConsume + Consumable 的 on_consume_effects）。random 给测试换成固定的 */
  eat(food: FoodInfo, random: () => number = Math.random): void {
    this.food.eat(food.nutrition, food.saturation)
    for (const [id, amp, dur, p] of food.effects ?? []) if (random() < p) this.addEffect(id, amp, dur)
    for (const id of food.removeEffects ?? []) this.removeEffect(id)
    if (food.clearEffects) this.clearEffects()
  }

  // ---------------------------------------------------------------- 存档

  toJSON(): VitalsSave {
    return {
      health: this.health,
      absorption: this.absorption,
      food: this.food.foodLevel,
      saturation: this.food.saturation,
      exhaustion: this.food.exhaustion,
      foodTimer: this.food.tickTimer,
      air: this.air,
      fire: this.fireTicks,
      fallDistance: this.fallDistance,
      effects: saveEffects(this.effects)
    }
  }

  load(s: Partial<VitalsSave>): void {
    // 先加效果再设金心：金心的上限看伤害吸收效果
    loadEffects(this.effects, s.effects)
    this.health = f32(s.health ?? 20)
    this.setAbsorption(s.absorption ?? 0)
    this.food.foodLevel = s.food ?? 20
    this.food.saturation = f32(s.saturation ?? 5)
    this.food.exhaustion = f32(s.exhaustion ?? 0)
    this.food.tickTimer = s.foodTimer ?? 0
    this.air = s.air ?? 300
    this.fireTicks = s.fire ?? -this.fireImmuneTicks
    this.fallDistance = f32(s.fallDistance ?? 0)
    this.dead = this.health <= 0
  }

  /** 重生：满血、满饥饿值、清掉效果（原版是新建一个玩家） */
  respawn(): void {
    this.load({})
    this.invulnerableTime = 0
    this.lastHurt = 0
    this.hurtTime = 0
    this.lastDamage = null
    this.lastAttacker = null
  }
}

/** 原版 Player.hurtServer 里按难度改伤害（float） */
export function scaleForDifficulty(amount: number, d: Difficulty): number {
  if (d === 'peaceful') return 0
  if (d === 'easy') return Math.min(f32(f32(amount / 2) + 1), amount)
  if (d === 'hard') return f32(f32(amount * 3) / 2)
  return amount
}

export interface VitalsSave {
  health: number
  absorption: number
  food: number
  saturation: number
  exhaustion: number
  foodTimer: number
  air: number
  fire: number
  fallDistance: number
  effects: EffectsSave
}

/** 效果 → [等级, 剩余 tick]；v26：后面藏着的接着写 [等级, 剩余, 等级, 剩余……] */
export type EffectsSave = Record<string, number[]>

export function saveEffects(effects: ReadonlyMap<string, EffectInstance>): EffectsSave {
  const flat = (e: EffectInstance): number[] => [e.amplifier, e.duration, ...(e.hidden ? flat(e.hidden) : [])]
  return Object.fromEntries([...effects].map(([k, e]) => [k, flat(e)]))
}

export function loadEffects(into: Map<string, EffectInstance>, s: EffectsSave | undefined): void {
  into.clear()
  const read = (a: number[]): EffectInstance => ({ amplifier: a[0], duration: a[1], ...(a.length > 3 ? { hidden: read(a.slice(2)) } : {}) })
  for (const [k, a] of Object.entries(s ?? {})) if (EFFECTS[k] && a.length >= 2) into.set(k, read(a))
}

const NO_MODS: [string, number, string][] = []

/** 这一 tick 效果起不起作用（原版 MobEffect.shouldApplyEffectTickThisTick） */
export function shouldApply(id: string, duration: number, amplifier: number): boolean {
  const n = EFFECTS[id]?.interval
  if (n !== undefined) {
    const k = n >> amplifier
    return k > 0 ? duration % k === 0 : true
  }
  return id === 'hunger' || id === 'saturation' || id === 'absorption' || id === 'instant_health' || id === 'instant_damage'
}
