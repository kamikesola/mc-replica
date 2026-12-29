import { wobble } from '../sound/bus'
import type { MoveInput } from '../control/movement'
import { inRain } from '../player/living'
import type { MobPlayer, MobWorld } from './mob'
import { mobTarget, Monster, type HostileWorld } from './monster'
import { ThrownItem } from './thrown'
import type { MonsterKind } from './types'

/**
 * 烈焰人（v29，原版 Blaze，1.21.4）。血 20，不怕火和岩浆，摔不死；怕水、怕雪球。发现玩家的距离是 48 格，掉 10 点经验。
 *
 * 打人（原版 BlazeAttackGoal），身上着火的时候就是要开火了：
 *   2 格以内      近身打，1 秒一下（伤害 6）
 *   看得见        蓄力 60 tick（冒火）→ 每 6 tick 一发，连着三发 → 歇 100 tick，再从头来
 *   看不见        飞过去；5 tick 还看不见就停下
 * 火球从胸口出来，对着玩家身体中间，左右的偏差是 2.297 × √距离 / 2，所以离得越远打得越散，竖直方向不偏。
 *
 * 飞：往下掉的时候速度 × 0.6，所以是慢慢飘下来的；玩家的眼睛比它高出“一段”以上就往上升，这一段每 100 tick 重新抽一次
 * （0.5 上下，最多差 6.9 格），所以它一会儿高一会儿低。
 *
 * 和原版对过（tests/fixtures/fortress29.json 的 blaze、rise、fly）。
 */

const f32 = Math.fround
const LIFT = 0.30000001192092896
const SPREAD = 2.297

/** 原版 RandomSource.triangle */
const triangle = (mean: number, dev: number, random: () => number): number => mean + dev * (random() - random())

export class Blaze extends Monster {
  /** 在冒火（原版 isCharged）：正要开火，或者正在连发 */
  charged = false
  /** 连发到第几步：1 蓄力，2..4 三发 */
  private step = 0
  private attackTime = 0
  private lastSeen = 0
  /** 玩家要比它高出多少才往上飞 */
  private above = 0.5
  private aboveTicks = 0

  constructor(kind: MonsterKind, x: number, y: number, z: number, yaw = 0) {
    super(kind, x, y, z, yaw)
  }

  override xpReward(): number {
    return 10
  }

  override tick(world: MobWorld): void {
    super.tick(world)
    // 怕水（原版 LivingEntity.aiStep 最后：isSensitiveToWater）
    if (!this.dead && (this.body.inWater || inRain(this.body, world))) this.vitals.hurt('drown', 1)
  }

  protected override beforeAi(world: MobWorld): void {
    const v = this.body.velocity
    if (!this.body.onGround && v.y < 0) v.y *= 0.6
    super.beforeAi(world)
  }

  protected override ai(world: MobWorld, input: MoveInput): void {
    const h = world.hostile
    if (!h) return
    const p = world.player
    this.updateTarget(world, h, p)
    const target = this.hasTarget && p?.alive ? p : null
    if (target) {
      if (this.goal !== 'blaze') {
        this.setGoal('blaze')
        this.step = 0
      }
      this.attack(world, h, target)
    } else {
      if (this.goal === 'blaze') {
        this.charged = false
        this.lastSeen = 0
        this.setGoal('idle')
      }
      this.idleTick(world, h)
      this.lookAround(world, p)
    }
    this.goalTicks++
    this.rise(world.random, target)
    this.followPath(input)
  }

  /** 每 tick 一次。只有自己的随机数和冷却，测试里直接调 */
  attack(world: MobWorld, h: HostileWorld, p: MobPlayer): void {
    const b = this.body
    this.attackTime--
    const seen = this.sees(world, h, p)
    this.lastSeen = seen ? 0 : this.lastSeen + 1
    const d2 = (p.x - b.pos.x) ** 2 + (p.y - b.pos.y) ** 2 + (p.z - b.pos.z) ** 2
    if (d2 < 4) {
      if (!seen) return
      if (this.attackTime <= 0) {
        this.attackTime = 20
        this.swing()
        this.doHurtTarget(world, h)
      }
      this.moveStraight(p.x, p.y, p.z, 1)
    } else if (d2 < this.followRange() ** 2 && seen) {
      if (this.attackTime <= 0) {
        this.step++
        if (this.step === 1) {
          this.attackTime = 60
          this.charged = true
        } else if (this.step <= 4) this.attackTime = 6
        else {
          this.attackTime = 100
          this.step = 0
          this.charged = false
        }
        if (this.step > 1) this.shoot(world.random, h, p, d2)
      }
      this.lookAt(p.x, p.eyeY, p.z, 10, 10)
    } else if (this.lastSeen < 5) this.moveStraight(p.x, p.y, p.z, 1)
  }

  private shoot(random: () => number, h: HostileWorld, p: MobPlayer, d2: number): void {
    const b = this.body
    const middle = b.pos.y + b.body.height * 0.5
    const dev = SPREAD * Math.sqrt(Math.sqrt(d2)) * 0.5
    const dx = triangle(p.x - b.pos.x, dev, random)
    const dy = p.y + (p.height ?? 1.8) * 0.5 - middle
    const dz = triangle(p.z - b.pos.z, dev, random)
    const t = new ThrownItem('small_fireball', b.pos.x, middle + 0.5, b.pos.z, mobTarget(this))
    const l = Math.hypot(dx, dy, dz) || 1
    t.velocity = { x: (dx / l) * 0.1, y: (dy / l) * 0.1, z: (dz / l) * 0.1 }
    this.noise.at('blaze.shoot', 2, wobble(0.2))
    h.throwItem?.(t)
  }

  /** 原版 customServerAiStep：玩家的眼睛够高就往上飞 */
  rise(random: () => number, target: MobPlayer | null): void {
    if (--this.aboveTicks <= 0) {
      this.aboveTicks = 100
      this.above = f32(triangle(0.5, 6.891, random))
    }
    const b = this.body
    if (target && target.eyeY > b.pos.y + b.body.eye + this.above) b.velocity.y += (LIFT - b.velocity.y) * LIFT
  }

  /** 挨了玩家的打：旁边的都来帮忙（原版 HurtByTargetGoal.setAlertOthers） */
  protected override onHurt(byPlayer: boolean, byMob: boolean): void {
    super.onHurt(byPlayer, byMob)
    if (byPlayer) this.called = true
  }
  private called = false

  protected override updateTarget(world: MobWorld, h: HostileWorld, p: MobPlayer | null): void {
    if (this.called) {
      this.called = false
      if (p?.targetable !== false) for (const m of h.friends?.(this, this.followRange()) ?? []) m.join()
    }
    super.updateTarget(world, h, p)
  }
}
