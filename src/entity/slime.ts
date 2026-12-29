import { wobble } from '../sound/bus'
import { updateFluids, type MoveInput } from '../control/movement'
import { AABB } from '../control/physics'
import { attributeValue } from '../items/enchant'
import { FastLegacyRandom } from '../terrain/worldgen/random/FastLegacyRandom'
import { approachDeg, type Mob, type MobPlayer, type MobSave, type MobWorld } from './mob'
import { Monster, type HostileWorld } from './monster'
import type { MonsterKind } from './types'

/**
 * 史莱姆（v27，原版 Slime，1.21.4）。
 *
 * 大小（size）：自己刷出来的是 1、2、4。血 = 大小²，攻击 = 大小，速度 0.2 + 0.1 × 大小，碰撞箱 0.52 × 大小，经验 = 大小。
 * 走路靠跳：在地上等 10..29 下（追人时除以 3）跳一次，在空中朝着面向的方向飘；平时每 40..99 tick 换个方向。
 *   原版的“一直跳”这个目标每 2 tick 才跑一次，所以在地上等的时间实际是两倍，在空中也只有一半的 tick 在使劲。
 * 碰到玩家就掉血，不用先盯上他；最小的那种不伤人。
 * 死了、尸体消失的时候分裂成 2..4 只一半大的。只有最小的掉黏液球（战利品表的条件）。
 *
 * 一步一步和原版对过（tests/fixtures/monsters27.json 的 slime、split、size、spawn、chunk）。
 */

const f32 = Math.fround
export const MAX_SLIME = 127

export class Slime extends Monster {
  size = 1
  /** 压扁、拉长的程度（原版 squish：跳起来 1，落地 -0.5，慢慢回到 0），只管画 */
  squish = 0
  prevSquish = 0
  private targetSquish = 0
  private wasOnGround = false
  private jumpDelay = 0
  private turnIn = 0
  /** 想朝哪（刚出现的时候随便一个方向，原版 LivingEntity 的构造函数） */
  heading = Math.random() * 360
  private angry = false
  private speed = 0
  // 正在跑的目标（原版 GoalSelector）：每 2 tick 才换一次
  private floating = false
  private chasing = false
  private turning = false

  constructor(kind: MonsterKind, x: number, y: number, z: number, yaw = 0) {
    super(kind, x, y, z, yaw)
    if (kind === 'slime') this.vitals.immuneTo = ['oozing']
    this.setSize(1)
  }

  /** 改大小（原版 setSize）；heal：血也加满 */
  setSize(n: number, heal = true): void {
    this.size = Math.min(Math.max(Math.trunc(n), 1), MAX_SLIME)
    this.vitals.maxHealth = this.size * this.size
    if (heal) this.vitals.health = this.vitals.maxHealth
    this.syncBody()
  }

  get tiny(): boolean {
    return this.size <= 1
  }

  override get scale(): number {
    return this.size
  }

  override get movementSpeed(): number {
    return Math.max(0, attributeValue(this.vitals.effectMods, 'movement_speed', f32(f32(0.2) + f32(f32(0.1) * this.size))))
  }

  override xpReward(): number {
    return this.size
  }

  /** 碰到人会不会疼（原版 isDealsDamage）：最小的史莱姆不会 */
  protected get hurts(): boolean {
    return !this.tiny
  }
  /** 碰一下多疼（原版 getAttackDamage） */
  protected get sting(): number {
    return Math.max(0, attributeValue(this.vitals.effectMods, 'attack_damage', this.size))
  }
  /** 在地上等多久跳一次（原版 getJumpDelay） */
  protected jumpWait(r: () => number): number {
    return Math.floor(r() * 20) + 10
  }
  /** 压扁以后多快弹回来（原版 decreaseSquish） */
  protected readonly spring: number = 0.6

  protected override notices(p: MobPlayer): boolean {
    return Math.abs(p.y - this.pos.y) <= 4
  }

  override tick(world: MobWorld): void {
    this.prevSquish = this.squish
    this.squish += (this.targetSquish - this.squish) * 0.5
    super.tick(world)
    const g = this.body.onGround
    if (g && !this.wasOnGround) this.noise.at(this.noise.sized('squish'), this.noise.volume, wobble(0.2) / 0.8) // v37
    if (g !== this.wasOnGround) this.targetSquish = g ? -0.5 : 1
    this.wasOnGround = g
    this.targetSquish *= this.spring
  }

  protected override ai(world: MobWorld, input: MoveInput): void {
    const h = world.hostile
    const b = this.body
    const r = world.random
    const p = world.player
    updateFluids(b, world, false) // 原版先看在不在水里，再想往哪跳
    if (h) this.updateTarget(world, h, p)
    const target = this.hasTarget ? p : null

    const full = this.ticks <= 1 || this.ticks % 2 === 0
    const afloat = b.inWater || b.inLava
    if (full) {
      this.floating = afloat
      this.chasing = !!target
      this.turning = !target && (b.onGround || afloat || b.levitation !== null)
    }
    /** 想往前走（原版 MoveControl 的 MOVE_TO）：几倍速 */
    let want: number | null = null
    let jump = false
    if (this.floating) {
      if (r() < f32(0.8)) jump = true
      want = 1.2
    }
    if (this.chasing && target) {
      this.faceTarget(target)
      this.heading = this.yaw
      this.angry = this.hurts
    }
    if (this.turning && full) {
      if (--this.turnIn <= 0) {
        this.turnIn = Math.ceil((40 + Math.floor(r() * 60)) / 2)
        this.heading = Math.floor(r() * 360)
      }
      this.angry = false
    }
    if (!this.floating && !this.riding && full) want = 1

    // 原版 SlimeMoveControl
    this.yaw = approachDeg(this.yaw, this.heading, 90)
    this.headYaw = this.yaw
    if (want !== null) {
      this.speed = f32(want * this.movementSpeed)
      if (b.onGround) {
        if (this.jumpDelay-- <= 0) {
          this.jumpDelay = this.jumpWait(r)
          if (this.angry) this.jumpDelay = Math.trunc(this.jumpDelay / 3)
          jump = true
          this.noise.at(this.kind === 'slime' ? this.noise.sized('jump') : 'magma_cube.jump', this.noise.volume, wobble(0.2) * (this.tiny ? 1.4 : 0.8))
        } else this.speed = 0
      }
      input.forward = this.speed
    }
    b.mobSpeed = this.speed
    input.jump = jump
  }

  /** 身体直接转向玩家，每 tick 最多 10°（原版 Mob.lookAt） */
  private faceTarget(p: MobPlayer): void {
    const b = this.body
    const dx = p.x - b.pos.x
    const dz = p.z - b.pos.z
    this.yaw = approachDeg(this.yaw, (Math.atan2(dz, dx) * 180) / Math.PI - 90, 10)
  }

  /** 碰到玩家（原版 Player.aiStep → Slime.playerTouch）：玩家的碰撞箱扩大（1, 0.5, 1）碰得到、够得着、看得见 */
  protected override afterTick(world: MobWorld): void {
    super.afterTick(world)
    const p = world.player
    const h = world.hostile
    if (!h || !p || !p.alive || p.targetable === false || !this.hurts || this.dead) return
    const b = this.body
    const w = (p.width ?? 0.6) / 2 + 1
    const box = new AABB(p.x - w, p.y - 0.5, p.z - w, p.x + w, p.y + (p.height ?? 1.8) + 0.5, p.z + w)
    if (!box.intersects(AABB.body(b.pos, b.body.width, b.body.height)) || !this.inReach(p) || !this.sees(world, h, p)) return
    if (h.attackPlayer(this, this.sting)) this.noise.at('slime.attack', 1, wobble(0.2))
  }

  /** 分裂（原版 Slime.remove）：2..4 只一半大的，摆成 2×2 */
  override offspring(random: () => number): Mob[] {
    if (this.tiny) return []
    const out: Mob[] = []
    const f = f32(this.body.body.width / 2)
    const n = 2 + Math.floor(random() * 3)
    const { x, y, z } = this.pos
    for (let i = 0; i < n; i++) out.push(makeSlime(this.size >> 1, x + f32(((i % 2) - 0.5) * f), y + 0.5, z + f32(((i >> 1) - 0.5) * f), f32(random() * 360), this.kind as MonsterKind))
    return out
  }

  override toJSON(): MobSave {
    return { ...super.toJSON(), size: this.size }
  }

  protected override restore(s: MobSave): void {
    this.setSize(s.size ?? 1)
  }
}

/**
 * 岩浆怪（v30，原版 MagmaCube）：就是史莱姆，不一样的地方：
 *   护甲 = 大小 × 3，不怕火、摔不死；跳得高（多 0.1 × 大小），但是等 4 倍的时间才跳一次；
 *   最小的也伤人，每下多 2 点；在岩浆里照样蹦。大小 2 以上的才掉岩浆膏。
 * 和原版对过（tests/fixtures/nether30.json 的 cube）。
 */
export class MagmaCube extends Slime {
  protected override readonly spring = 0.9

  override setSize(n: number, heal = true): void {
    super.setSize(n, heal)
    this.vitals.armor = this.size * 3
    this.body.jumpExtra = f32(this.size * f32(0.1))
    this.body.lavaJump = f32(f32(0.22) + f32(this.size * f32(0.05)))
  }
  protected override get hurts(): boolean {
    return true
  }
  protected override get sting(): number {
    return super.sting + 2
  }
  protected override jumpWait(r: () => number): number {
    return super.jumpWait(r) * 4
  }
}

export function makeSlime(size: number, x: number, y: number, z: number, yaw: number, kind: MonsterKind = 'slime'): Slime {
  const s = new (kind === 'magma_cube' ? MagmaCube : Slime)(kind, x, y, z, yaw)
  s.setSize(size)
  return s
}

/** 带着渗浆死的放出几只（原版 OozingMobEffect）：两只；周围 2 格里最多 24 只（游戏规则 maxEntityCramming） */
export const oozeCount = (near: number): number => Math.min(Math.max(24 - near, 0), 2)

/** 自己刷出来的多大（原版 finalizeSpawn）：1、2、4 各三分之一；困难难度会大一点。special：区域难度的“特殊倍率”，0..1 */
export function naturalSize(random: () => number, special = 0): number {
  let i = Math.floor(random() * 3)
  if (i < 2 && random() < f32(f32(0.5) * special)) i++
  return 1 << i
}

/** 原版 DifficultyInstance.getSpecialMultiplier；我们的“区域难度”不算世界玩了多久：简单 0.75、普通 1.5、困难 2.25 */
export const specialMultiplier = (h: Pick<HostileWorld, 'difficulty'>): number => (h.difficulty === 'hard' ? 0.125 : 0)

/** 这个区块是不是史莱姆区块（原版 WorldgenRandom.seedSlimeChunk(x, z, 种子, 987234911)）：十个里有一个 */
export function slimeChunk(seed: bigint, cx: number, cz: number): boolean {
  const s = seed + BigInt(Math.imul(Math.imul(cx, cx), 4987142)) + BigInt(Math.imul(cx, 5947611)) + BigInt(Math.imul(cz, cz)) * 4392871n + BigInt(Math.imul(cz, 389711))
  return new FastLegacyRandom(BigInt.asIntN(64, s) ^ 987234911n).nextInt(10) === 0
}

/** 满月 1，新月 0（原版 DimensionType.MOON_BRIGHTNESS_PER_PHASE）：越圆沼泽里史莱姆越多 */
export const MOON_BRIGHTNESS = [1, 0.75, 0.5, 0.25, 0, 0.25, 0.5, 0.75]
