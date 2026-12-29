import { within } from '../sound/bus'
import type { MoveInput } from '../control/movement'
import { attributeValue } from '../items/enchant'
import type { ItemStack } from '../items/items'
import { potionEffects, potionStack } from '../items/potions'
import { damageHas } from '../player/vitals'
import type { MobPlayer, MobWorld } from './mob'
import { mobTarget, Monster, type HostileWorld } from './monster'
import { ThrownItem } from './thrown'
import type { MonsterKind } from './types'

/**
 * 女巫（v27，原版 Witch，1.21.4）。血 26，不用手打人，隔着 10 格以内扔喷溅药水，3 秒一瓶。
 *
 * 扔哪一瓶（原版 performRangedAttack），从上往下看：
 *   离 8 格以上、没减速          迟缓
 *   血还有 8 点以上、没中毒       剧毒
 *   3 格以内、没虚弱              25% 的概率虚弱
 *   别的                          伤害
 * 自己喝药（原版 aiStep，每 tick 看一次）：在水里憋气 → 水肺；着火 → 抗火；受伤 → 治疗；玩家离 11 格以上 → 迅捷。
 *   喝 32 tick，喝的时候站着不动（速度 −0.25，正好减到 0），也不扔
 * 魔法、荆棘只受 15%，自己的药水伤不到自己。
 *
 * 和原版对过（tests/fixtures/monsters27.json 的 witch、resist）。
 */

const f32 = Math.fround
/** 多久扔一瓶、多远开始扔（原版 RangedAttackGoal(this, 1.0, 60, 10.0F)） */
const INTERVAL = 60
const RADIUS2 = 100

/** 该扔哪一瓶；d：玩家离多远（水平，算上他正往哪走） */
export function pickPotion(d: number, health: number, has: (effect: string) => boolean, random: () => number): string {
  if (d >= 8 && !has('slowness')) return 'slowness'
  if (health >= 8 && !has('poison')) return 'poison'
  if (d <= 3 && !has('weakness') && random() < 0.25) return 'weakness'
  return 'harming'
}

export class Witch extends Monster {
  /** 正在喝的那瓶 */
  drinking: ItemStack | null = null
  private drinkTicks = 0
  private attackTime = -1
  /** 上次被火烧到以后过了多少 tick（原版 getLastDamageSource 记 40 tick） */
  private sinceFire = 100

  constructor(kind: MonsterKind, x: number, y: number, z: number, yaw = 0) {
    super(kind, x, y, z, yaw)
    this.vitals.resist = (type) => (/^(magic|indirect_magic|sonic_boom|thorns)$/.test(type) ? 0.15 : 1)
    this.vitals.onHurt = (type) => {
      this.sinceFire = damageHas(type, 'is_fire') ? 0 : 100
    }
  }

  override get movementSpeed(): number {
    return Math.max(0, attributeValue(this.vitals.effectMods, 'movement_speed', this.type.attributes!.movement_speed - (this.drinking ? 0.25 : 0)))
  }

  protected override ai(world: MobWorld, input: MoveInput): void {
    const h = world.hostile
    const b = this.body
    const p = world.player
    const r = world.random
    if (b.inWater && b.waterHeight > 0.4 && r() < 0.8) input.jump = true
    if (!h) return
    this.updateTarget(world, h, p)
    if (this.hasTarget) this.throwTick(world, h, p!)
    else {
      if (this.goal === 'throw') {
        this.seeTime = 0
        this.attackTime = -1
        this.setGoal('idle')
      }
      this.idleTick(world, h)
      this.lookAround(world, p)
    }
    this.goalTicks++
    this.followPath(input)
  }

  /** 原版 RangedAttackGoal.tick：走到 10 格以内、看见 5 tick 以上就站住，每 60 tick 扔一瓶 */
  private throwTick(world: MobWorld, h: HostileWorld, p: MobPlayer): void {
    const b = this.body
    this.setGoal('throw')
    const d2 = (p.x - b.pos.x) ** 2 + (p.y - b.pos.y) ** 2 + (p.z - b.pos.z) ** 2
    const seen = this.sees(world, h, p)
    this.seeTime = seen ? this.seeTime + 1 : 0
    if (d2 <= RADIUS2 && this.seeTime >= 5) this.path = null
    else {
      const key = `${Math.floor(p.x)},${Math.floor(p.y + 0.01)},${Math.floor(p.z)}`
      if (!this.path || this.bowTargetBlock !== key) {
        this.bowTargetBlock = key
        this.navigate(world, { x: Math.floor(p.x), y: Math.floor(p.y + 0.01), z: Math.floor(p.z) }, 1.0, Math.floor(this.followRange() * 16))
      }
    }
    this.lookAt(p.x, p.eyeY, p.z, 30, 30)
    if (--this.attackTime === 0) {
      if (!seen) return
      this.throwPotion(world, h, p)
      this.attackTime = INTERVAL
    } else if (this.attackTime < 0) this.attackTime = INTERVAL
  }

  private throwPotion(world: MobWorld, h: HostileWorld, p: MobPlayer): void {
    if (this.drinking) return
    const b = this.body
    const dx = p.x + (p.velocity?.x ?? 0) - b.pos.x
    const dy = p.eyeY - f32(1.1) - b.pos.y
    const dz = p.z + (p.velocity?.z ?? 0) - b.pos.z
    const d = Math.sqrt(dx * dx + dz * dz)
    const potion = pickPotion(d, p.health ?? 20, (e) => p.hasEffect?.(e) ?? false, world.random)
    const t = new ThrownItem('splash_potion', b.pos.x, b.pos.y + b.body.eye - 0.1, b.pos.z, mobTarget(this), potionStack('minecraft:splash_potion', potion))
    t.shoot(dx, dy + d * 0.2, dz, 0.75, 8, world.random)
    this.noise.at('witch.throw', 1, within(0.8, 0.4))
    h.throwItem?.(t)
  }

  protected override afterTick(world: MobWorld): void {
    super.afterTick(world)
    if (this.sinceFire < 100) this.sinceFire++
    const h = world.hostile
    if (this.dead || !h) return
    const r = world.random
    if (this.drinking) {
      if (this.drinkTicks-- <= 0) {
        for (const [id, amp, ticks] of potionEffects(this.drinking)) this.vitals.addEffect(id, amp, ticks)
        this.drinking = null
      }
    } else {
      const potion = this.wants(world, r)
      if (potion) {
        this.drinking = potionStack('minecraft:potion', potion)
        this.drinkTicks = 32
        this.noise.at('witch.drink', 1, within(0.8, 0.4))
      }
    }
    if (r() < 7.5e-4) h.sparkle?.(this)
  }

  private wants(world: MobWorld, r: () => number): string | null {
    const v = this.vitals
    const has = (e: string) => v.effects.has(e)
    if (r() < f32(0.15) && this.body.eyeInWater && !has('water_breathing')) return 'water_breathing'
    if (r() < f32(0.15) && (v.onFire || this.sinceFire <= 40) && !has('fire_resistance')) return 'fire_resistance'
    if (r() < f32(0.05) && v.health < v.maxHealth) return 'healing'
    const p = this.hasTarget ? world.player : null
    if (r() < 0.5 && p && !has('speed') && (p.x - this.pos.x) ** 2 + (p.y - this.pos.y) ** 2 + (p.z - this.pos.z) ** 2 > 121) return 'swiftness'
    return null
  }
}
