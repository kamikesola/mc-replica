import { wobble } from '../sound/bus'
import type { MoveInput } from '../control/movement'
import { AABB, noCollision, type Vec3 } from '../control/physics'
import type { HurtBy, MobPlayer, MobWorld } from './mob'
import { approachDeg } from './mob'
import { mobTarget, Monster, type HostileWorld } from './monster'
import { ThrownItem } from './thrown'

/**
 * 恶魂（v30，原版 Ghast，1.21.4）。4 格见方，血 10，不怕火、摔不死，掉 5 点经验。
 *
 * 没有重力（原版 FlyingMob）：每 tick 速度 × 0.91，自己不动就慢慢停下来。
 * 飘来飘去（RandomFloatAroundGoal + GhastMoveControl）：没地方去、离得不到 1 格、超过 60 格 → 在 ±16 格里随便挑一点；
 *   每 2..6 tick 看一次这条路上放不放得下它整个身子，放得下就往那边推 0.1，放不下就不去了。
 * 找人：100 格以内、看得见，而且高低差不超过 4 格。所以站得比它高很多或者低很多，它不会主动找上来。
 * 开火（GhastShootFireballGoal）：64 格以内看得见就蓄力，第 20 tick 吐一颗大火球，再等 60 tick 才能吐下一颗；看不见了蓄的力慢慢退回去。
 *   蓄力超过 10 tick 就睁开眼、张开嘴。
 *
 * 它自己不怕火，也就不怕别的恶魂的火球；玩家打回去的那颗例外，伤害 1000。
 *
 * 和原版对过（tests/fixtures/nether30.json 的 ghast、float、steer）。
 */

const f32 = Math.fround

export class Ghast extends Monster {
  /** 蓄了多久（原版 chargeTime）：吐完变成 -40 */
  charge = 0
  /** 想飘到哪；null 是没有（原版 MoveControl 的 WAIT） */
  wanted: Vec3 | null = null
  private pushIn = 0

  constructor(...args: ConstructorParameters<typeof Monster>) {
    super(...args)
    this.body.drifting = true
  }

  /** 睁着眼、张着嘴（原版 isCharging） */
  get charging(): boolean {
    return this.charge > 10
  }

  /** 玩家打回来的火球：挨上就死（原版写死的 1000），也不管它怕不怕火 */
  override hurtBy(type: string, amount: number, opts: HurtBy = {}): boolean {
    if (type !== 'fireball' || !opts.byPlayer) return super.hurtBy(type, amount, opts)
    this.vitals.fireImmune = false
    const ok = super.hurtBy(type, 1000, opts)
    this.vitals.fireImmune = true
    return ok
  }

  protected override notices(p: MobPlayer): boolean {
    return Math.abs(p.y - this.pos.y) <= 4
  }

  protected override ai(world: MobWorld, _input: MoveInput): void {
    const h = world.hostile
    if (!h) return
    // 原版先把很小的速度清零，再想事情
    const v = this.body.velocity
    for (const k of ['x', 'y', 'z'] as const) if (Math.abs(v[k]) < 0.003) v[k] = 0
    this.updateTarget(world, h, world.player)
    const target = this.hasTarget ? world.player : null
    // 原版的 Goal 每 2 tick 才检查一次要不要开始
    if (this.ticks <= 1 || this.ticks % 2 === 0) this.wander(world.random)
    this.face(target)
    this.aim(world, h, target)
    this.steer(world)
    // 头跟着身体转，每 tick 最多 10°（原版 LookControl）；吐火球的方向看的是头
    this.headYaw = approachDeg(this.headYaw, this.yaw, 10)
  }

  /** 挑下一个要去的地方 */
  wander(random: () => number): void {
    const p = this.pos
    if (this.wanted) {
      const d = (this.wanted.x - p.x) ** 2 + (this.wanted.y - p.y) ** 2 + (this.wanted.z - p.z) ** 2
      if (d >= 1 && d <= 3600) return
    }
    const r = () => f32((f32(random()) * 2 - 1) * 16)
    this.wanted = { x: p.x + r(), y: p.y + r(), z: p.z + r() }
  }

  /** 身体朝着飘的方向；有目标、64 格以内就朝着他 */
  face(p: MobPlayer | null): void {
    const { pos, velocity: v } = this.body
    if (!p) this.yaw = (-Math.atan2(v.x, v.z) * 180) / Math.PI
    else if ((p.x - pos.x) ** 2 + (p.y - pos.y) ** 2 + (p.z - pos.z) ** 2 < 4096) this.yaw = (-Math.atan2(p.x - pos.x, p.z - pos.z) * 180) / Math.PI
  }

  aim(world: MobWorld, h: HostileWorld, p: MobPlayer | null): void {
    if (!p) {
      this.charge = 0
      return
    }
    const { x, y, z } = this.pos
    if ((p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2 < 4096 && this.sees(world, h, p)) {
      if (++this.charge === 10) this.noise.at('ghast.warn', 10, wobble(0.2)) // v37：先叫一声，半秒以后才吐
      if (this.charge === 20) {
        this.shoot(h, p)
        this.charge = -40
      }
    } else if (this.charge > 0) this.charge--
  }

  /** 从嘴前面 4 格吐出来，对着玩家的身体中间 */
  private shoot(h: HostileWorld, p: MobPlayer): void {
    const { x, y, z } = this.pos
    const a = (this.headYaw * Math.PI) / 180
    const [ox, oz] = [x - Math.sin(a) * 4, z + Math.cos(a) * 4]
    const oy = y + this.body.body.height * 0.5 + 0.5
    const t = new ThrownItem('fireball', ox, oy, oz, mobTarget(this))
    const [dx, dy, dz] = [p.x - ox, p.y + (p.height ?? 1.8) * 0.5 - oy, p.z - oz]
    const l = Math.hypot(dx, dy, dz) || 1
    t.velocity = { x: (dx / l) * 0.1, y: (dy / l) * 0.1, z: (dz / l) * 0.1 }
    this.noise.at('ghast.shoot', 10, wobble(0.2))
    h.throwItem?.(t)
  }

  /** 往想去的地方推一下（原版 GhastMoveControl） */
  steer(world: Pick<MobWorld, 'shape' | 'random'>): void {
    const to = this.wanted
    if (!to || this.pushIn-- > 0) return
    this.pushIn += Math.floor(world.random() * 5) + 2
    const { pos, velocity: v } = this.body
    const d = Math.hypot(to.x - pos.x, to.y - pos.y, to.z - pos.z)
    const k = d < 1e-5 ? 0 : 1 / d
    const n = { x: (to.x - pos.x) * k, y: (to.y - pos.y) * k, z: (to.z - pos.z) * k }
    let box = AABB.body(pos, this.body.body.width, this.body.body.height)
    for (let i = 1; i < Math.ceil(d); i++) {
      box = box.move(n.x, n.y, n.z)
      if (!noCollision(box, world.shape)) {
        this.wanted = null
        return
      }
    }
    v.x += n.x * 0.1
    v.y += n.y * 0.1
    v.z += n.z * 0.1
  }
}
