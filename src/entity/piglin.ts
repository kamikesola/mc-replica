import type { MoveInput } from '../control/movement'
import { attributeValue } from '../items/enchant'
import type { MobPlayer, MobSave, MobWorld } from './mob'
import { Monster, type HostileWorld } from './monster'

/**
 * 僵尸猪灵（v30，原版 ZombifiedPiglin，1.21.4）。血 20，护甲 2，拿着金剑，不怕火。5% 是小的。
 *
 * 平时不理人。打了它一下：它记仇 20..39 秒，周围 35 格（上下 10 格）的同伴马上一起上。
 *   追着人的时候这个时间不减，追丢了才开始减；减完之前再看见你，接着追。
 *   只要它追着你、看得见你，每 4..6 秒再喊一次附近的同伴。
 *   你死了它就不记仇了（游戏规则 forgiveDeadPlayers，原版默认开着）。
 * 生气的时候走得快一点（+0.05，小的不加），而且怎么死的都算你打死的，会掉经验和稀有的东西。
 *
 * 和原版对过（tests/fixtures/nether30.json 的 anger、piglin）。
 */

/** 原版 TimeUtil.rangeOfSeconds：a..b 秒 */
const seconds = (r: () => number, a: number, b: number) => a * 20 + Math.floor(r() * (b * 20 - a * 20 + 1))

export class ZombifiedPiglin extends Monster {
  /** 还记仇多少 tick */
  anger = 0
  private alertIn = 0
  /** 记住的就是现在这个目标（原版 persistentAngerTarget） */
  private grudge = false
  private world: MobWorld | null = null
  /** v37：盯上人以后过几 tick 吼第一声（原版 playFirstAngerSoundIn，0..20） */
  private mad = false
  private roarIn = 0

  get angry(): boolean {
    return this.anger > 0
  }

  override get movementSpeed(): number {
    const base = this.type.attributes!.movement_speed
    const fast = !this.isBaby && this.angry ? 0.05 : 0
    const s = Math.max(0, attributeValue(this.vitals.effectMods, 'movement_speed', base + fast))
    return this.isBaby ? Math.fround(s * 1.5) : s
  }

  /** 只找惹过它的 */
  protected override notices(_p: MobPlayer): boolean {
    return this.angry
  }

  override tick(world: MobWorld): void {
    this.world = world
    super.tick(world)
    if (this.hasTarget && !this.mad) this.roarIn = Math.floor(Math.random() * 21)
    this.mad = this.hasTarget
    if (this.mad && this.roarIn > 0 && --this.roarIn === 0 && !this.dead) this.noise.at('zombified_piglin.angry', 2, this.noise.pitch * 1.8)
  }
  override get mood(): string {
    return `zombified_piglin.${this.angry ? 'angry' : 'ambient'}`
  }

  protected override ai(world: MobWorld, input: MoveInput): void {
    super.ai(world, input)
    if (world.hostile) this.resent(world, world.hostile)
  }

  /** 原版 customServerAiStep */
  resent(world: Pick<MobWorld, 'random' | 'player'>, h: HostileWorld): void {
    const p = world.player
    if (p && !p.alive && this.angry) this.forgive()
    // 原版 updatePersistentAnger
    if (this.hasTarget && !this.grudge) {
      this.grudge = true
      this.anger = seconds(world.random, 20, 39)
    }
    if (this.anger > 0 && !this.hasTarget && --this.anger === 0) this.forgive()
    if (this.hasTarget && p) {
      if (this.alertIn > 0) this.alertIn--
      else {
        if (this.sees(world as MobWorld, h, p)) this.alert(world.random, h)
        this.alertIn = seconds(world.random, 4, 6)
      }
    }
    if (this.angry) this.hurtByPlayer = 0
  }

  /** 消气了 */
  forgive(): void {
    this.anger = 0
    this.grudge = false
    this.hasTarget = false
  }

  /** 盯上他（原版 setTarget）：之前没有目标的话，过几秒喊同伴 */
  provoke(random: () => number = Math.random): void {
    if (this.dead) return
    if (!this.hasTarget) this.alertIn = seconds(random, 4, 6)
    this.join()
  }

  private alert(random: () => number, h: HostileWorld): void {
    for (const o of h.friends?.(this, this.followRange()) ?? []) if (o instanceof ZombifiedPiglin && !o.hasTarget) o.provoke(random)
  }

  /** 挨了玩家的打：自己上，旁边的也上（原版 HurtByTargetGoal.setAlertOthers） */
  protected override onHurt(byPlayer: boolean, byMob: boolean): void {
    const calm = !this.hasTarget
    super.onHurt(byPlayer, byMob)
    if (!byPlayer) return
    const r = this.world?.random ?? Math.random
    if (calm) this.alertIn = seconds(r, 4, 6)
    if (this.world?.hostile) this.alert(r, this.world.hostile)
  }

  override toJSON(): MobSave {
    return this.anger > 0 ? { ...super.toJSON(), anger: this.anger } : super.toJSON()
  }

  protected override restore(s: MobSave): void {
    this.anger = s.anger ?? 0
    this.grudge = this.anger > 0
  }
}
