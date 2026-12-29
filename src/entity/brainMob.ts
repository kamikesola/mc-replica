import type { MoveInput } from '../control/movement'
import { AABB, type Vec3 } from '../control/physics'
import { Brain, kindOf, seen, spotAt, type Foe, type Spot, type Tick, type Walk } from './brain'
import { approachDeg, visibility, type HurtBy, type MobWorld } from './mob'
import { Monster, type HostileWorld } from './monster'
import { FLUID_KIND, FluidKind } from '../terrain/blocks'
import { standable, type PathNode } from './path'

/**
 * 用“大脑”的生物（v31）：猪灵、猪灵蛮兵、疣猪兽、僵尸疣猪兽都继承它。
 * 这里是大脑要用的身体：看得见谁、打得着谁、怎么走过去。打人的目标可以是玩家，也可以是别的生物。
 */
export abstract class BrainMob extends Monster {
  // 每一种有自己的行为，这里只管转
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly brain: Brain<any> = new Brain()
  /** 最近一次被谁打了（原版 lastDamageSource，40 tick 就忘） */
  lastHurt: { by: Foe | null; age: number } | null = null
  /** 挑地方用的随机数。原版每只生物有自己的；平时用世界的，对照的时候分开 */
  own: (() => number) | null = null
  protected world: MobWorld | null = null

  // ---------------------------------------------------------------- 每 tick

  override tick(world: MobWorld): void {
    this.world = world
    if (this.lastHurt && ++this.lastHurt.age > 40) this.lastHurt = null
    super.tick(world)
  }

  protected override ai(world: MobWorld, input: MoveInput): void {
    if (!world.hostile) return
    this.brain.tick(this, world, input)
    this.decide(world)
    this.hasTarget = this.brain.has('attack_target')
    if (!this.brain.has('look_target')) {
      this.headYaw = approachDeg(this.headYaw, this.yaw, 10)
      this.pitch = 0
    }
    if (input.forward === 0) this.followPath(input)
  }

  /** 挑现在该是什么状态（原版各自的 updateActivity） */
  protected abstract decide(world: MobWorld): void

  /** 大脑管找目标，不用 Monster 那一套 */
  override join(): void {}

  // ---------------------------------------------------------------- 看

  gaze(p: Vec3): void {
    this.lookAt(p.x, p.y, p.z)
  }

  /** 眼睛到那一点没有方块挡着（128 格以内） */
  clearTo(world: MobWorld, p: Vec3): boolean {
    const a = { x: this.pos.x, y: this.pos.y + this.body.body.eye, z: this.pos.z }
    return Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z) <= 128 && !!world.hostile?.lineOfSight(a, p)
  }

  /**
   * 能不能当目标（原版 Sensor.isEntityTargetable / isEntityAttackable / …IgnoringLineOfSight）：
   *   combat：要打他，所以创造模式的玩家不算；sight：要看得见。已经在打的，隐身、潜行都没用
   */
  canTarget(world: MobWorld, f: Foe, { combat, sight }: { combat: boolean; sight: boolean }): boolean {
    const p = f === this ? null : seen(world, f)
    if (!p || !p.alive || (combat && p.targetable === false)) return false
    const k = this.brain.get('attack_target') === f ? 1 : visibility(p, this.kind)
    const d = Math.max(this.followRange() * k, 2)
    if ((p.x - this.pos.x) ** 2 + (p.y - this.pos.y) ** 2 + (p.z - this.pos.z) ** 2 > d * d) return false
    return !sight || this.clearTo(world, { x: p.x, y: p.eyeY, z: p.z })
  }

  get sightRange(): number {
    return this.followRange()
  }

  dist2To(p: Vec3): number {
    return (p.x - this.pos.x) ** 2 + (p.y - this.pos.y) ** 2 + (p.z - this.pos.z) ** 2
  }

  /** 离得不到 d 格（原版 Entity.closerThan） */
  within(world: MobWorld, f: Foe, d: number): boolean {
    const p = seen(world, f)
    return !!p && this.dist2To(p) < d * d
  }

  /** 两个里近的那个；一样近是后一个 */
  nearer(world: MobWorld, a: Foe | undefined, b: Foe): Foe {
    if (!a) return b
    const [p, q] = [seen(world, a), seen(world, b)]
    return p && q && this.dist2To(p) < this.dist2To(q) ? a : b
  }

  // ---------------------------------------------------------------- 走

  /** 最远走到几格以外 */
  protected get pathRange(): number {
    return Math.max(this.followRange(), 16)
  }
  /** 找一条路到那一格（空中的点先落到地上，原版 GroundPathNavigation.createPath）；返回走不走得到头，找不到路是 null */
  routeTo(world: MobWorld, at: Vec3, speed: number): boolean | null {
    const to: PathNode = { x: Math.floor(at.x), y: Math.floor(at.y + 0.01), z: Math.floor(at.z) }
    if (world.shape(to.x, to.y, to.z).length === 0) while (to.y > world.minY && world.shape(to.x, to.y - 1, to.z).length === 0 && !standable(world, to.x, to.y, to.z, 1)) to.y--
    if (!this.navigate(world, to, speed, this.opensDoors ? 1500 : undefined)) return null
    // 原版只搜走得到 followRange 格以内的（至少 16 格）。这里的路是横平竖直的：没掉头的一段算斜着走的长度
    const limit = this.pathRange
    let done = 0
    let [x, z] = [Math.floor(this.pos.x), Math.floor(this.pos.z)]
    let leg = { x: 0, z: 0 }
    for (const [i, p] of this.path!.entries()) {
      const [dx, dz] = [p.x - x, p.z - z]
      if (dx * leg.x < 0 || dz * leg.z < 0) {
        done += octile(leg)
        leg = { x: 0, z: 0 }
      }
      leg.x += dx
      leg.z += dz
      ;[x, z] = [p.x, p.z]
      if (done + octile(leg) < limit) continue
      this.path!.length = i
      if (i === 0) return null
      break
    }
    const end = this.path![this.path!.length - 1]
    return end.x === to.x && end.y === to.y && end.z === to.z
  }
  get moving(): boolean {
    return !!this.path && this.path.length > 0
  }
  /** 卡住了，自己放弃的（走完了的话路是空的，不是没有） */
  get stuck(): boolean {
    return !this.path
  }
  halt(): void {
    this.path = null
  }
  /** 到了没有：按格子算，三个方向加起来不超过 close */
  arrived(world: MobWorld, w: Walk): boolean {
    const p = spotAt(world, w.to)
    if (!p) return false
    const f = Math.floor
    return Math.abs(f(p.x) - f(this.pos.x)) + Math.abs(f(p.y) - f(this.pos.y)) + Math.abs(f(p.z) - f(this.pos.z)) <= w.close
  }

  /** 随便挑个地方（原版 LandRandomPos.getPos） */
  somewhere(world: MobWorld, h: number, v: number): Vec3 | null {
    const r = this.own ?? world.random
    const n = (k: number) => Math.floor(r() * (2 * k + 1)) - k
    return this.pick(world, () => ({ x: n(h), y: n(v), z: n(h) }))
  }
  /** 试 10 次，要最合适的。挑中的那格脚下得是整块（悬在半空的不要）；埋在地里的往上挪到地面 */
  private pick(world: MobWorld, offset: () => Vec3 | null): Vec3 | null {
    let best: PathNode | null = null
    let score = -Infinity
    const solid = (x: number, y: number, z: number) => world.shape(x, y, z).length > 0
    for (let i = 0; i < 10; i++) {
      const o = offset()
      if (!o) continue
      const [x, z] = [Math.floor(this.pos.x + o.x), Math.floor(this.pos.z + o.z)]
      let y = Math.floor(this.pos.y + o.y)
      if (y <= world.minY || !solid(x, y - 1, z)) continue
      while (y < world.minY + 384 && solid(x, y, z)) y++
      if (!standable(world, x, y, z, 1) || FLUID_KIND[world.block(x, y, z)] !== FluidKind.none) continue
      const s = this.walkValue(world, x, y, z)
      if (s > score) [best, score] = [{ x, y, z }, s]
    }
    return center(best)
  }

  /** 往那个方向（左右各 90° 以内）挑个地方（原版 getPosAway / getPosTowards）：试 10 次，要最合适的 */
  toward(world: MobWorld, h: number, v: number, dx: number, dz: number): Vec3 | null {
    const r = this.own ?? world.random
    return this.pick(world, () => {
      const a = Math.atan2(dz, dx) - Math.PI / 2 + (2 * Math.fround(r()) - 1) * (Math.PI / 2)
      const d = Math.sqrt(r()) * Math.SQRT2 * h
      const [x, z] = [-d * Math.sin(a), d * Math.cos(a)]
      return Math.abs(x) > h || Math.abs(z) > h ? null : { x: Math.floor(x), y: Math.floor(r() * (2 * v + 1)) - v, z: Math.floor(z) }
    })
  }

  // ---------------------------------------------------------------- 打

  /** 够得着吗（碰撞箱水平扩一圈和他的相交） */
  reaches(world: MobWorld, f: Foe): boolean {
    const p = seen(world, f)
    return !!p && this.inReach(p)
  }

  /** 手里是能射的，就不上去打（原版 isHoldingUsableNonMeleeWeapon） */
  get shooter(): boolean {
    return false
  }

  /** 挥一下，打上去（原版 doHurtTarget）；返回伤没伤到 */
  hit(world: MobWorld, f: Foe): boolean {
    this.swing()
    return this.strike(world, world.hostile!, f, this.attackDamage())
  }
  protected strike(_world: MobWorld, h: HostileWorld, f: Foe, damage: number): boolean {
    if (f === 'player') return h.attackPlayer(this, damage)
    return f.hurtBy('mob_attack', damage, { from: this.pos, by: this.name, byMob: this })
  }

  // ---------------------------------------------------------------- 挨打

  override hurtBy(type: string, amount: number, opts: HurtBy = {}): boolean {
    if (!super.hurtBy(type, amount, opts)) return false
    const by: Foe | null = opts.byPlayer ? 'player' : (opts.byMob ?? null)
    this.lastHurt = { by, age: 0 }
    // 一下打死了也算：照样会叫上同伴
    if (by && this.world?.hostile) this.attackedBy(this.world, by)
    return true
  }
  protected override onHurt(): void {
    this.noActionTime = 0
  }
  /** 盯上玩家、让它算了（给 mod 脚本） */
  provoke(_world: MobWorld): void {
    this.brain.set('attack_target', 'player', 200)
  }
  calm(): void {
    this.brain.forget('attack_target', 'angry_at', 'walk_target')
    this.hasTarget = false
  }

  /** 被谁打了，该怎么办 */
  protected abstract attackedBy(world: MobWorld, by: Foe): void

  /** 周围的活物，近的在前（原版 NearestLivingEntitySensor） */
  around(world: MobWorld): Foe[] {
    const r = this.followRange()
    const b = AABB.body(this.pos, this.body.body.width, this.body.body.height)
    const box = new AABB(b.minX - r, b.minY - r, b.minZ - r, b.maxX + r, b.maxY + r, b.maxZ + r)
    const list: Foe[] = [...(world.nearMobs?.(box) ?? [])].filter((m) => m !== this && !m.dead)
    const p = world.player
    if (p?.alive && box.intersects(AABB.body(p, p.width ?? 0.6, p.height ?? 1.8))) list.push('player')
    const d = new Map(list.map((f) => [f, this.dist2To(seen(world, f)!)]))
    return list.sort((a, b) => d.get(a)! - d.get(b)!)
  }
}

const center = (n: PathNode | null): Vec3 | null => n && { x: n.x + 0.5, y: n.y, z: n.z + 0.5 }

/** 八个方向都能走的话有多远 */
const octile = ({ x, z }: { x: number; z: number }): number => {
  const [a, b] = [Math.abs(x), Math.abs(z)]
  return Math.max(a, b) + Math.min(a, b) * (Math.SQRT2 - 1)
}

/** 看着谁 */
export const lookAt = <E>(t: Tick<E>, s: Spot): void => t.brain.set('look_target', s)
export { kindOf }
