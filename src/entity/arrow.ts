import { struck } from '../sound/things'
import { AABB, type ShapeFn, type Vec3 } from '../control/physics'
import { FLUID_KIND, FluidKind } from '../terrain/blocks'
import { boxContains, clipBlocks, segmentBox } from './clip'
import { enchantDamage, type EnchantContext } from '../items/enchant'
import type { ItemStack } from '../items/items'
import type { Vitals } from '../player/vitals'
import { tipHit } from './splash'
import { ARROW_SIZE } from './types'

/**
 * 箭（v11.1，原版 AbstractArrow / Arrow，1.21.4）：骷髅射出来的。
 *
 * 每 tick（不在地里时）：
 *   1. 从现在的位置到“位置 + 速度”连一条线：先找撞到的方块（clip），再看这一段上有没有先撞到的生物
 *      （生物的碰撞箱往外扩 0.3；刚射出来、还没离开射手的碰撞箱之前不会射到射手自己）
 *   2. 走到撞到的那一点（没撞到就走完整段）
 *        撞到生物：伤害 = ceil(速度 × 基础伤害)，受伤了就消失；没伤到（无敌时间里）就弹回来（速度 × -0.1）
 *        撞到方块：插进去，往回退 0.05 格，速度清零
 *   3. 速度 × 0.99（在水里 × 0.6），然后竖直速度 - 0.05
 * 插在地里：方块没了就掉下来；插 1200 tick（1 分钟）消失。骷髅的箭捡不起来（原版 pickup = DISALLOWED）。
 * v12：玩家用弓射的箭插在地里以后，走过去能捡回来（pickup = ALLOWED；创造模式射的只是消失，不给东西）；
 *      拉满弓射出的是暴击箭：伤害再加 nextInt(伤害 / 2 + 2)。
 * 运动和命中用原版服务端对照过（tests/fixtures/explosion11.1.json 里的 arrows）。
 */

export interface ArrowTarget {
  /** 脚下的位置 */
  pos: Vec3
  width: number
  height: number
  /** v36：占的地方不是“脚下中心 + 宽高”的（潜影贝）写在这里 */
  box?: AABB
  /** v19：是什么（力量附魔看射中的是谁） */
  kind?: string
  /** 被射中：返回有没有受伤；v27：'missed' 是躲开了（末影人），箭接着飞 */
  hurtByArrow(damage: number, arrow: Arrow): boolean | 'missed'
  /** v38：坐在哪：和射手坐一条船的，箭刚射出来的时候不会打到（原版 Projectile.canHitEntity） */
  readonly ride?: object | null
  /** v39：是哪只生物（骑着马射箭不会射到自己的马） */
  readonly mob?: object
  /** v26：药箭射中了，效果加到它身上（矿车没有） */
  vitals?: Vitals
}

export interface ArrowWorld {
  shape: ShapeFn
  block(x: number, y: number, z: number): number
  /** v20：淋得到雨（着火的箭会灭） */
  rainingAt?(x: number, y: number, z: number): boolean
  /** 这一段路上可能射中的（玩家、生物） */
  targets(): ArrowTarget[]
  /** v42：射中了，马上要扣血 */
  onHitTarget?(a: Arrow, t: ArrowTarget): void
  /** v21：插进方块（着火的箭点着 TNT） */
  onHitBlock?(a: Arrow, x: number, y: number, z: number, state: number): void
}

export class Arrow {
  pos: Vec3
  prevPos: Vec3
  velocity: Vec3
  /** 原版 yRot / xRot（度）：画箭的朝向 */
  yaw = 0
  pitch = 0
  prevYaw = 0
  prevPitch = 0
  inGround = false
  /** 插在地里的那个方块和它当时的状态（方块变了就掉下来） */
  private stuckIn: { x: number; y: number; z: number; state: number } | null = null
  /** 插在地里多久了（原版 life，到 1200 消失） */
  life = 0
  /** 插进去时抖一下（原版 shakeTime，7 → 0） */
  shake = 0
  removed = false
  /** 伤害类型；水里每 tick 剩多少速度（v38：三叉戟不一样） */
  readonly damageType: string = 'arrow'
  protected readonly waterDrag: number = Math.fround(0.6)
  /** 还没离开射手的碰撞箱（原版 leftOwner）：这之前射不到射手 */
  private leftOwner = false
  /** 能不能捡（v12，原版 Pickup）：骷髅的不能；玩家生存模式射的能；创造模式射的只有创造模式的人碰到会消失 */
  pickup: 'disallowed' | 'allowed' | 'creative' = 'disallowed'
  /** 暴击箭（v12：拉满弓） */
  crit = false
  /** 玩家射的（v12：射死的生物算“被玩家打死”，会还手） */
  fromPlayer = false
  /** 用哪把弓射的（v19：力量、冲击） */
  weapon: ItemStack | null = null
  /** 箭在着火（v19：火矢）：射中的也着火 5 秒 */
  burning = false
  /** v31：穿透：还能打中几只（弩的附魔，等级 + 1）；已经打中过的不再打 */
  pierce = 0
  private readonly pierced = new Set<ArrowTarget>()
  /** v26：药箭（捡回来还是它；插在地里半分钟药就没了） */
  tip: ItemStack | null = null

  constructor(
    x: number,
    y: number,
    z: number,
    readonly owner: ArrowTarget | null,
    /** 基础伤害（原版 baseDamage：骷髅射的是 2 + 难度 × 0.11 附近的随机数） */
    public baseDamage = 2,
    /** 谁射的（受伤、死亡信息用） */
    readonly ownerName: string | null = null
  ) {
    this.pos = { x, y, z }
    this.prevPos = { x, y, z }
    this.velocity = { x: 0, y: 0, z: 0 }
  }

  /**
   * 射出去（原版 Projectile.shoot）：方向归一化，每个分量加一点三角分布的随机偏差（散布 × 0.0172275），再乘以速度。
   * 朝向跟着速度
   */
  shoot(dx: number, dy: number, dz: number, speed: number, inaccuracy: number, random: () => number): void {
    const l = Math.hypot(dx, dy, dz)
    const tri = () => 0.0172275 * inaccuracy * (random() - random())
    const vx = (dx / l + tri()) * speed
    const vy = (dy / l + tri()) * speed
    const vz = (dz / l + tri()) * speed
    this.velocity = { x: vx, y: vy, z: vz }
    this.yaw = this.prevYaw = (Math.atan2(vx, vz) * 180) / Math.PI
    this.pitch = this.prevPitch = (Math.atan2(vy, Math.hypot(vx, vz)) * 180) / Math.PI
  }

  box(p: Vec3 = this.pos): AABB {
    const h = ARROW_SIZE.width / 2
    return new AABB(p.x - h, p.y, p.z - h, p.x + h, p.y + ARROW_SIZE.height, p.z + h)
  }

  tick(world: ArrowWorld): void {
    this.prevPos = { ...this.pos }
    this.prevYaw = this.yaw
    this.prevPitch = this.pitch
    if (this.shake > 0) this.shake--

    if (this.inGround && this.stuckIn) {
      const s = this.stuckIn
      // 插着的方块没了（被挖掉）：掉下来（原版 startFalling：速度是一点随机数）
      if (world.block(s.x, s.y, s.z) !== s.state) {
        this.inGround = false
        this.stuckIn = null
        this.velocity = { x: Math.random() * 0.2, y: Math.random() * 0.2, z: Math.random() * 0.2 }
        this.life = 0
      } else {
        this.rest()
        return
      }
    }

    const v = this.velocity
    const from = { ...this.pos }
    // 水里的阻力在移动之前就算了（原版看的是上一 tick 结束时在不在水里）
    const inWater = FLUID_KIND[world.block(Math.floor(from.x), Math.floor(from.y), Math.floor(from.z))] === FluidKind.water
    if (this.burning && (inWater || world.rainingAt?.(Math.floor(from.x), Math.floor(from.y), Math.floor(from.z)))) this.burning = false
    // 这一 tick 走的是 tick 开始时的速度；水里的阻力改的是下一 tick 的速度
    const to = { x: from.x + v.x, y: from.y + v.y, z: from.z + v.z }
    if (inWater) {
      v.x *= this.waterDrag
      v.y *= this.waterDrag
      v.z *= this.waterDrag
    }
    const block = clipBlocks(world.shape, from, to)
    const end = block ? { x: block.x, y: block.y, z: block.z } : to
    let hit = this.strikes ? this.findTarget(world, from, end) : null
    // v31：穿透的箭打中了接着飞，同一 tick 可能打中好几只
    while (hit && this.pierce > 0 && !this.removed) {
      world.onHitTarget?.(this, hit.target)
      this.hitTarget(hit.target)
      hit = this.removed ? null : this.findTarget(world, hit.at, end)
    }
    if (hit) {
      this.pos = hit.at
      world.onHitTarget?.(this, hit.target)
      this.hitTarget(hit.target)
    } else if (!this.removed) {
      this.pos = end
      if (block) this.hitBlock(block.bx, block.by, block.bz, world.block(block.bx, block.by, block.bz), world)
    }
    if (this.removed) return
    if (!this.inGround) {
      // 阻力、重力（原版 applyInertia(0.99) → applyGravity）
      const w = this.velocity
      if (!inWater) {
        // 原版 applyInertia(0.99F)：float 的 0.99
        w.x *= Math.fround(0.99)
        w.y *= Math.fround(0.99)
        w.z *= Math.fround(0.99)
      }
      w.y -= 0.05
      this.updateRotation()
    }
    // 离开射手了吗（原版 Projectile.checkLeftOwner：箭的碰撞箱顺着速度拉长、再扩 1 格，碰不到射手了）
    if (!this.leftOwner && this.owner) {
      const o = this.owner
      const w = this.velocity
      const a = this.box().expandTowards(w.x, w.y, w.z)
      const grown = new AABB(a.minX - 1, a.minY - 1, a.minZ - 1, a.maxX + 1, a.maxY + 1, a.maxZ + 1)
      const ob = o.box ?? new AABB(o.pos.x - o.width / 2, o.pos.y, o.pos.z - o.width / 2, o.pos.x + o.width / 2, o.pos.y + o.height, o.pos.z + o.width / 2)
      if (!grown.intersects(ob)) this.leftOwner = true
    }
  }

  /** 插在地里过了 1 tick（原版 tickDespawn）：1 分钟消失，半分钟药没了 */
  protected rest(): void {
    if (++this.life >= 1200) this.removed = true
    if (this.life >= 600) this.tip = null
  }
  /** 还能不能射中生物 */
  protected get strikes(): boolean {
    return true
  }
  /** 扎进方块的声音 */
  protected thud(): void {
    struck(this.pos, this.weapon?.item === 'minecraft:crossbow')
  }

  /** 原版 updateRotation：朝向慢慢转到速度方向（每 tick 走 20%） */
  private updateRotation(): void {
    const v = this.velocity
    const yaw = (Math.atan2(v.x, v.z) * 180) / Math.PI
    const pitch = (Math.atan2(v.y, Math.hypot(v.x, v.z)) * 180) / Math.PI
    this.pitch = lerpRot(0.2, this.prevPitch, pitch)
    this.yaw = lerpRot(0.2, this.prevYaw, yaw)
  }

  /** 原版 ProjectileUtil.getEntityHitResult：线段上最先碰到的目标（碰撞箱扩 0.3） */
  private findTarget(world: ArrowWorld, from: Vec3, to: Vec3): { target: ArrowTarget; at: Vec3 } | null {
    const dx = to.x - from.x
    const dy = to.y - from.y
    const dz = to.z - from.z
    let best: { target: ArrowTarget; at: Vec3 } | null = null
    let bestT = Infinity
    for (const t of world.targets()) {
      if ((!this.leftOwner && this.owner && (t === this.owner || (!!this.owner.ride && (t.ride === this.owner.ride || t.mob === this.owner.ride)))) || this.pierced.has(t)) continue
      const h = t.width / 2 + 0.3
      const box = t.box?.inflate(0.3, 0.3, 0.3) ?? new AABB(t.pos.x - h, t.pos.y - 0.3, t.pos.z - h, t.pos.x + h, t.pos.y + t.height + 0.3, t.pos.z + h)
      const k = boxContains(box, from) ? 0 : segmentBox(from, dx, dy, dz, box)
      if (k !== null && k < bestT) {
        bestT = k
        best = { target: t, at: { x: from.x + dx * k, y: from.y + dy * k, z: from.z + dz * k } }
      }
    }
    return best
  }

  protected hitTarget(t: ArrowTarget): void {
    if (this.pierce > 0) {
      if (this.pierced.size > this.pierce) {
        this.removed = true
        return
      }
      this.pierced.add(t)
    }
    const v = this.velocity
    // 原版：速度的长度先变成 float，再乘基础伤害（double），向上取整
    const base = this.weapon ? enchantDamage(this.weapon, this.baseDamage, this.context(t.kind)) : this.baseDamage
    let damage = Math.ceil(Math.min(Math.max(Math.fround(Math.hypot(v.x, v.y, v.z)) * base, 0), 2147483647))
    if (this.crit) damage += Math.floor(Math.random() * (Math.floor(damage / 2) + 2))
    const hurt = t.hurtByArrow(damage, this)
    if (hurt === 'missed') return
    if (hurt) {
      struck(this.pos, this.weapon?.item === 'minecraft:crossbow') // v37
      if (this.tip && t.vitals) tipHit(t.vitals, this.tip)
      if (this.pierce <= 0) this.removed = true
      return
    }
    // 没伤到（原版 deflect：速度 × -0.1，转 180°）
    v.x *= -0.1
    v.y *= -0.1
    v.z *= -0.1
    this.yaw += 180
    this.prevYaw += 180
  }

  /** v19：附魔的条件看这些 */
  context(victim: string | undefined): EnchantContext {
    return { damage: this.damageType, direct: false, victim, attacker: this.fromPlayer ? 'player' : undefined, directAttacker: this.damageType }
  }

  /** 原版 onHitBlock：往回退 0.05 格（按速度的符号），速度清零，插进去，抖 7 tick */
  private hitBlock(x: number, y: number, z: number, state: number, world?: ArrowWorld): void {
    world?.onHitBlock?.(this, x, y, z, state)
    this.thud()
    const v = this.velocity
    // 原版 scale(0.05F)：float 的 0.05
    const k = Math.fround(0.05)
    this.pos.x -= Math.sign(v.x) * k
    this.pos.y -= Math.sign(v.y) * k
    this.pos.z -= Math.sign(v.z) * k
    this.velocity = { x: 0, y: 0, z: 0 }
    this.inGround = true
    this.stuckIn = { x, y, z, state }
    this.shake = 7
    this.life = 0
  }

  /** 玩家碰到能不能捡（原版 playerTouch：插在地里、不抖了） */
  get pickable(): boolean {
    return this.inGround && this.shake <= 0 && this.pickup !== 'disallowed'
  }

  /** 被射中的生物往箭飞的方向退（原版 calculateHorizontalHurtKnockbackDirection：水平速度方向） */
  get knockbackDir(): { x: number; z: number } {
    const l = Math.hypot(this.velocity.x, this.velocity.z)
    return l < 1e-7 ? { x: 0, z: 0 } : { x: this.velocity.x / l, z: this.velocity.z / l }
  }
}

/** 原版 Projectile.lerpRotation：角度差先绕到 ±180 以内，再插值 */
export function lerpRot(t: number, from: number, to: number): number {
  while (to - from < -180) from -= 360
  while (to - from >= 180) from += 360
  return from + (to - from) * t
}
