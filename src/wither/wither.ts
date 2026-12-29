import type { MoveInput } from '../control/movement'
import { AABB, type Vec3 } from '../control/physics'
import { DICE, type Dice } from '../entity/goals'
import type { HurtBy, Mob, MobPlayer, MobSave, MobWorld } from '../entity/mob'
import { approachDeg } from '../entity/mob'
import { mobTarget, Monster, type HostileWorld } from '../entity/monster'
import { ThrownItem } from '../entity/thrown'
import { damageHas } from '../player/vitals'
import { BLOCK_OF, FLUID_KIND, FluidKind, isSolid, NAME_BY_BLOCK } from '../terrain/blocks'
import { inTag } from '../terrain/worldgen/feature/tags'
import { atan2, cos, sin } from '../terrain/worldgen/math/Mth'

/**
 * 凋灵（v41，原版 WitherBoss，1.21.4）。血 300，护甲 4，掉一颗下界之星、50 点经验。怎么叫出来见 summon.ts。
 *
 * 刚出来的 11 秒（220 tick）：什么都伤不到它，血从 100 慢慢长到 300，最后炸一下（7 级，比 TNT 大）。
 *
 * 三个头，各打各的：
 *   中间的  盯着目标：40 格以内离得最近的活物，亡灵除外；谁打了它就先打谁。20 格以内 2 秒吐一颗
 *   两边的  自己在 20 格以内随便挑一个，2 到 3 秒吐一颗。普通、困难难度下闲得太久，就往四周乱吐一颗蓝色的
 *   吐的是头颅（ThrownItem 的 wither_skull），一千颗里有一颗是蓝的：飞得慢，但是硬方块也炸得开
 *
 * 飞：一直往目标那边去，离 3 格停下；血多的时候停在目标头上 5 格，血少了落到和目标一样高。
 * 血剩一半以下（护甲亮起来）：箭射不中，也不飞高了。所以前半场用弓，后半场用剑。
 * 挨了打，1 秒以后把身子碰到的方块全撞碎，连黑曜石也撞得碎。
 *
 * 它不吃任何药水效果，不怕火，不会淹死，亡灵不打它、它也不打亡灵。被它弄死的，原地开一朵凋灵玫瑰。
 *
 * 和原版对过（tests/fixtures/wither41.json 的 fight、hurt、smash）：飞、三个头往哪转、盯着谁、什么时候吐、往哪吐。
 * 没有对过：没有目标的时候怎么闲逛。
 */

const f32 = Math.fround
const DEG = f32(180 / Math.PI)
const INVUL = 220
type Prey = 'player' | Mob

/** 亡灵（#minecraft:undead） */
export const isUndead = (kind: string): boolean => /^(skeleton|stray|wither_skeleton|skeleton_horse|bogged|zombie_horse|zombie|zombie_villager|zombified_piglin|zoglin|drowned|husk|wither|phantom)$/.test(kind)

const dist2 = (a: Vec3, b: Vec3) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2
/** 头慢慢转过去（原版 rotlerp） */
const turn = (from: number, to: number, max: number): number => {
  let d = f32(to - from) % 360
  if (d >= 180) d -= 360
  if (d < -180) d += 360
  return f32(from + Math.min(Math.max(d, -max), max))
}

export class Wither extends Monster {
  /** 刚出来，还有多少 tick 伤不到（原版 Invul） */
  invul = 0
  /** 三个头各盯着谁 */
  readonly prey: (Prey | null)[] = [null, null, null]
  /** 两边的头：转到哪、抬多少（度）；画的时候还要上一 tick 的 */
  readonly sideYaw = [0, 0]
  readonly sidePitch = [0, 0]
  prevSideYaw = [0, 0]
  prevSidePitch = [0, 0]
  /** 两边的头：第几 tick 再想，闲了几回 */
  readonly next = [0, 0]
  readonly idle = [0, 0]
  /** 还有几 tick 撞碎身边的方块 */
  smashIn = 0
  dice: Dice = DICE
  /** 上一 tick 身子朝哪（两边的头长在身子上） */
  trunk = 0
  /** 中间的头：看见目标多久了，还要几 tick 才吐 */
  private seen = 0
  private wait = -1
  private wanted: Vec3 | null = null
  /** 刚弄死的，要在那里种玫瑰 */
  private readonly graves: Vec3[] = []

  constructor(...args: ConstructorParameters<typeof Monster>) {
    super(...args)
    this.vitals.effectProof = true
    this.vitals.ward = this.ward
    this.trunk = this.yaw
  }

  /** 叫出来的（原版 makeInvulnerable） */
  arrive(): void {
    this.invul = INVUL
    this.vitals.health = this.vitals.maxHealth / 3
  }
  /** 血剩一半以下，护甲亮着 */
  get shielded(): boolean {
    return this.vitals.health <= this.vitals.maxHealth / 2
  }
  /** 血条多长 */
  get progress(): number {
    return this.invul > 0 ? 1 - this.invul / INVUL : this.vitals.health / this.vitals.maxHealth
  }
  override get mood(): string | null {
    return 'wither.ambient'
  }
  override get persistent(): boolean {
    return true
  }
  override get aloof(): boolean {
    return true
  }
  override xpReward(): number {
    return 50
  }

  // ---------------------------------------------------------------- 每 tick

  protected override beforeAi(world: MobWorld): void {
    super.beforeAi(world)
    this.vitals.air = 300
    this.vitals.fallDistance = 0
    this.plant(world)
    if (!this.dead) this.fly(this.body.velocity, world)
  }

  /** 追着中间那个头盯的飞（原版 aiStep 的前半段） */
  private fly(v: Vec3, world: MobWorld): void {
    v.y *= f32(0.6)
    const p = this.look(world, this.prey[0])
    if (p) {
      const { x, y, z } = this.pos
      if (y < p.y || (!this.shielded && y < p.y + 5)) {
        v.y = Math.max(0, v.y)
        v.y += 0.3 - v.y * f32(0.6)
      }
      const [dx, dz] = [p.x - x, p.z - z]
      const d2 = dx * dx + dz * dz
      if (d2 > 9) {
        const d = Math.sqrt(d2)
        v.x += (dx / d) * 0.3 - v.x * 0.6
        v.z += (dz / d) * 0.3 - v.z * 0.6
      }
    }
    if (v.x * v.x + v.z * v.z > 0.05) this.yaw = f32(f32(f32(atan2(v.z, v.x)) * DEG) - 90)
  }

  protected override ai(world: MobWorld, input: MoveInput): void {
    const h = world.hostile
    if (!h) return
    this.body.hovering = false
    if (this.invul <= 0) {
      this.pickMain(world)
      const p = this.hasTarget ? this.look(world, this.foe ?? 'player') : null
      if (p) this.shootMain(world, h, p)
      else {
        this.wait = -1
        this.seen = 0
        this.wander(world)
        this.lookAround(world, world.player)
      }
      this.steer()
    }
    this.think(world, h)
    input.forward = 0
    // 没目标的时候头跟着身子
    if (!this.hasTarget && !this.lookTarget) this.headYaw = approachDeg(this.headYaw, this.yaw, 10)
  }

  protected override afterTick(world: MobWorld): void {
    super.afterTick(world)
    this.prevSideYaw = [...this.sideYaw]
    this.prevSidePitch = [...this.sidePitch]
    for (const i of [0, 1]) {
      const p = this.look(world, this.prey[i + 1])
      if (!p) {
        this.sideYaw[i] = turn(this.sideYaw[i], this.trunk, 10)
        continue
      }
      const h = this.headPos(i + 1)
      const [dx, dy, dz] = [p.x - h.x, p.eyeY - h.y, p.z - h.z]
      const flat = Math.sqrt(dx * dx + dz * dz)
      this.sidePitch[i] = turn(this.sidePitch[i], f32(-(atan2(dy, flat) * DEG)), 40)
      this.sideYaw[i] = turn(this.sideYaw[i], f32(f32(atan2(dz, dx) * DEG) - 90), 10)
    }
    this.trunk = this.yaw
  }

  /** 第 i 个头在哪：0 中间，1、2 两边 */
  headPos(i: number): Vec3 {
    const { x, y, z } = this.pos
    if (i <= 0) return { x, y: y + 3, z }
    const a = f32(f32(this.trunk + 180 * (i - 1)) * f32(Math.PI / 180))
    return { x: x + cos(a) * 1.3, y: y + f32(2.2), z: z + sin(a) * 1.3 }
  }

  /** 盯着的那个现在在哪；不在了是 null */
  private look(world: MobWorld, who: Prey | null): MobPlayer | null {
    if (!who) return null
    if (who === 'player') return world.player
    if (who.removed) return null
    const { pos, body } = who.body
    return { x: pos.x, y: pos.y, z: pos.z, eyeY: pos.y + body.eye, held: null, alive: !who.dead, targetable: true, width: body.width, height: body.height }
  }

  // ---------------------------------------------------------------- 脑子

  /** 原版 customServerAiStep。只有这里用 dice，测试里换成按种子的 */
  think(world: MobWorld, h: HostileWorld): void {
    const { pos, dice } = this
    if (this.invul > 0) {
      if (--this.invul <= 0) {
        h.explode(this, pos.x, pos.y + this.body.body.eye, pos.z, 7)
        world.boom?.('entity.wither.spawn')
      }
      if (this.ticks % 10 === 0) this.vitals.heal(10)
      return
    }
    for (const i of [0, 1]) {
      if (this.ticks < this.next[i]) continue
      this.next[i] = this.ticks + 10 + dice.nextInt(10)
      if ((h.difficulty === 'normal' || h.difficulty === 'hard') && this.idle[i]++ > 15) {
        const r = (c: number, d: number) => dice.nextDouble() * (c + d - (c - d)) + (c - d)
        const [x, y, z] = [r(pos.x, 10), r(pos.y, 5), r(pos.z, 10)]
        this.shoot(h, i + 2, { x, y, z }, true)
        this.idle[i] = 0
      }
      const now = this.prey[i + 1]
      if (now) {
        const p = this.look(world, now)
        if (p && this.fights(p) && dist2(p, pos) <= 900 && this.sees(world, h, p)) {
          this.shootAt(h, i + 2, p)
          this.next[i] = this.ticks + 40 + dice.nextInt(20)
          this.idle[i] = 0
        } else this.prey[i + 1] = null
        continue
      }
      const near = this.around(world, h)
      if (near.length) this.prey[i + 1] = near[dice.nextInt(near.length)]
    }
    this.prey[0] = this.hasTarget ? (this.foe ?? 'player') : null
    if (this.smashIn > 0 && --this.smashIn === 0 && world.griefing !== false) this.smash(world, h)
    if (this.ticks % 20 === 0) this.vitals.heal(1)
  }

  private readonly preyable = (m: Mob): boolean => m !== this && !m.dead && !m.removed && !isUndead(m.kind)
  private readonly fights = (p: MobPlayer): boolean => p.alive && p.targetable !== false

  /** 20 格以内看得见的活物，亡灵不算（两边的头从里面挑） */
  private around(world: MobWorld, h: HostileWorld): Prey[] {
    const box = this.box.inflate(20, 8, 20)
    const out: Prey[] = (world.nearMobs?.(box) ?? []).filter(this.preyable)
    const p = world.player
    if (p && box.intersects(AABB.body(p, p.width ?? 0.6, p.height ?? 1.8))) out.push('player')
    return out.filter((w) => {
      const q = this.look(world, w)!
      return this.fights(q) && dist2(q, this.pos) <= 400 && this.sees(world, h, q)
    })
  }

  /** 把身子碰到的一圈撞碎 */
  private smash(world: MobWorld, h: HostileWorld): void {
    const w = Math.floor(this.body.body.width / 2 + 1)
    const t = Math.floor(this.body.body.height)
    const [x, y, z] = [Math.floor(this.pos.x), Math.floor(this.pos.y), Math.floor(this.pos.z)]
    let any = false
    for (let c = z - w; c <= z + w; c++)
      for (let b = y; b <= y + t; b++)
        for (let a = x - w; a <= x + w; a++) {
          const s = world.block(a, b, c)
          if (!breakable(NAME_BY_BLOCK[BLOCK_OF[s]]) || (FLUID_KIND[s] !== FluidKind.none && !isSolid(s) && /^minecraft:(water|lava)$/.test(NAME_BY_BLOCK[BLOCK_OF[s]]))) continue
          h.breakAt?.(a, b, c)
          any = true
        }
    if (any) this.noise.at('wither.break_block', 2, 1)
  }

  // ---------------------------------------------------------------- 中间的头

  /** 打谁：谁打了我；不然 40 格以内（上下 4 格）最近的，不用看得见 */
  private pickMain(world: MobWorld): void {
    if (this.hasTarget) {
      const p = this.look(world, this.foe ?? 'player')
      if (p && this.fights(p) && dist2(p, this.pos) <= this.followRange() ** 2) return
      this.hasTarget = false
      this.foe = null
    }
    if (this.ticks % 2) return
    const r = this.followRange()
    const box = this.box.inflate(r, 4, r)
    const list: Prey[] = (world.nearMobs?.(box) ?? []).filter(this.preyable)
    const p = world.player
    if (p && this.fights(p) && box.intersects(AABB.body(p, p.width ?? 0.6, p.height ?? 1.8))) list.push('player')
    let best: Prey | null = null
    let d = r * r
    for (const w of list) {
      const k = dist2(this.look(world, w)!, this.pos)
      if (k < d) [best, d] = [w, k]
    }
    if (!best) return
    this.foe = best === 'player' ? null : best
    this.hasTarget = true
  }

  /** 原版 RangedAttackGoal(1, 40, 20) */
  private shootMain(world: MobWorld, h: HostileWorld, p: MobPlayer): void {
    const seen = this.sees(world, h, p)
    this.seen = seen ? this.seen + 1 : 0
    this.wanted = dist2(p, this.pos) <= 400 && this.seen >= 5 ? null : { x: p.x, y: p.y, z: p.z }
    this.lookAt(p.x, p.eyeY, p.z, 30, 30)
    if (--this.wait === 0) {
      if (!seen) return
      this.shootAt(h, 0, p)
      this.wait = 40
    } else if (this.wait < 0) this.wait = 40
  }

  /** 从第 n 个头吐一颗：0 中间，2、3 是两边（原版就是这么编的，算位置的时候 2、3 → 右、左） */
  private shootAt(h: HostileWorld, n: number, p: MobPlayer): void {
    this.shoot(h, n, { x: p.x, y: p.y + (p.eyeY - p.y) * 0.5, z: p.z }, n === 0 && this.dice.nextFloat() < f32(0.001))
  }
  private shoot(h: HostileWorld, n: number, to: Vec3, blue: boolean): void {
    this.noise.at('wither.shoot', 2, 1 + (Math.random() - Math.random()) * 0.2)
    const from = this.headPos(n)
    const t = new ThrownItem('wither_skull', from.x, from.y, from.z, mobTarget(this))
    const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z]
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (l > 1e-5) t.velocity = { x: (dx / l) * 0.1, y: (dy / l) * 0.1, z: (dz / l) * 0.1 }
    t.blue = blue
    h.throwItem?.(t)
  }

  // ---------------------------------------------------------------- 闲着飘

  /** 平均 6 秒挑一个地方：8 格以内，离地 1 到 3 格（原版 WaterAvoidingRandomFlyingGoal，只学了个大概） */
  private wander(world: MobWorld): void {
    if (this.wanted || this.ticks % 2 || world.random() >= 1 / 60) return
    const r = () => Math.floor(world.random() * 17) - 8
    const [x, z] = [Math.floor(this.pos.x) + r(), Math.floor(this.pos.z) + r()]
    let y = Math.floor(this.pos.y) + 4
    for (let i = 0; i < 24 && !isSolid(world.block(x, y - 1, z)); i++) y--
    this.wanted = { x: x + 0.5, y: y + 1 + Math.floor(world.random() * 3), z: z + 0.5 }
  }
  /** 飘向想去的地方（原版 FlyingMoveControl）：这时候没有重力 */
  private steer(): void {
    const to = this.wanted
    if (!to) return
    const { x, y, z } = this.pos
    const [dx, dy, dz] = [to.x - x, to.y - y, to.z - z]
    if (dx * dx + dy * dy + dz * dz < 1) return void (this.wanted = null)
    const v = this.body.velocity
    this.body.hovering = true
    if (!this.hasTarget) this.yaw = approachDeg(this.yaw, (Math.atan2(dz, dx) * 180) / Math.PI - 90, 90)
    const d = Math.hypot(dx, dz) || 1
    v.x += (dx / d) * 0.012
    v.z += (dz / d) * 0.012
    v.y += Math.sign(dy) * 0.012
    if (this.body.horizontalCollision && !this.hasTarget) this.wanted = null
  }

  // ---------------------------------------------------------------- 挨打

  override hurtBy(type: string, amount: number, opts: HurtBy = {}): boolean {
    return !(opts.byMob && isUndead(opts.byMob.kind)) && super.hurtBy(type, amount, opts)
  }
  /** 伤不伤得到；伤得到就生气：1 秒以后撞碎方块，两边的头也更急着吐 */
  private readonly ward = (type: string): boolean => {
    if (this.dead || type === 'drown' || damageHas(type, 'is_fire') || damageHas(type, 'is_fall')) return false
    if (this.invul > 0 && !damageHas(type, 'bypasses_invulnerability')) return false
    if (this.shielded && /^(arrow|trident)$/.test(type)) return false
    if (this.smashIn <= 0) this.smashIn = 20
    for (const i of [0, 1]) this.idle[i] += 3
    return true
  }
  /** 谁打了我就打谁 */
  protected override onHurt(byPlayer: boolean, _byMob: boolean, who?: Mob): void {
    this.noActionTime = 0
    if (!byPlayer && !who) return
    this.foe = byPlayer ? null : who!
    this.hasTarget = true
  }
  /** 弄死了一个 */
  override killed(at: Vec3): void {
    this.graves.push({ ...at })
  }
  /** 种凋灵玫瑰（原版 LivingEntity.createWitherRose） */
  private plant(world: MobWorld): void {
    for (const p of this.graves.splice(0)) world.grave?.(p)
  }

  /** 下界之星：怎么死都掉一颗，地上能放 10 分钟 */
  override dropsOnDeath(world: MobWorld): void {
    world.spill?.({ item: 'minecraft:nether_star', count: 1 }, this.pos, true)
  }

  // ---------------------------------------------------------------- 存档

  override toJSON(): MobSave {
    return { ...super.toJSON(), ...(this.invul > 0 && { invul: this.invul }) }
  }
  protected override restore(s: MobSave): void {
    this.invul = s.invul ?? 0
  }
}

/** 撞得碎、蓝头颅炸得开：不是空气，也不在 #minecraft:wither_immune 里 */
export const breakable = (name: string): boolean => !/^minecraft:(cave_|void_)?air$/.test(name) && !inTag(name, 'minecraft:wither_immune')
