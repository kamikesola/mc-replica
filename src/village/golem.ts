import type { MoveInput } from '../control/movement'
import { AABB } from '../control/physics'
import type { Mob, MobPlayer, MobSave, MobWorld } from '../entity/mob'
import { Monster, type HostileWorld } from '../entity/monster'
import { isMonsterKind } from '../entity/types'
import { Villager } from './villager'

/** 裂成什么样（原版 Crackiness.GOLEM）：血量过了哪条线 */
export type Crack = 'none' | 'low' | 'medium' | 'high'
export const crackOf = (part: number): Crack => (part < 0.25 ? 'high' : part < 0.5 ? 'medium' : part < 0.75 ? 'low' : 'none')

const dist2 = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2

/**
 * 铁傀儡（v40，原版 IronGolem）：血 100，打一下 7.5..21.5，把人往天上抛；怪物来了就打（苦力怕除外），摔不伤，推不动。
 *   谁打了它、谁在旁边村民那里名声到了 −100，就打谁；玩家自己搭的不打玩家
 *   闲着的时候在村子里慢慢转，走远了会回来
 *   铁锭右键能补 25 点血
 */
export class IronGolem extends Monster {
  /** 玩家搭的 */
  made = false
  /** 挥胳膊的动画（原版 attackAnimationTick：10 → 0） */
  smash = 0
  private angry = 0
  private wasCrack: Crack = 'none'

  constructor(kind: never, x: number, y: number, z: number, yaw = 0) {
    super(kind, x, y, z, yaw)
    this.body.stepHeight = 1
  }

  override get evil(): boolean {
    return false
  }
  override get persistent(): boolean {
    return true
  }
  override get peaceable(): boolean {
    return true
  }
  override get mood(): string | null {
    return null
  }
  get crack(): Crack {
    return crackOf(this.vitals.health / this.vitals.maxHealth)
  }
  protected override walkValue(): number {
    return 0
  }
  override xpReward(): number {
    return 0
  }
  override join(): void {}

  protected override beforeAi(world: MobWorld): void {
    super.beforeAi(world)
    if (this.smash > 0) this.smash--
    if (this.angry > 0 && --this.angry === 0 && this.hasTarget && !this.foe) this.hasTarget = false
    if (this.vitals.air < 300) this.vitals.air = 300 // 不用换气
    this.vitals.fallDistance = 0
  }

  // ---------------------------------------------------------------- 打谁

  protected override updateTarget(world: MobWorld, h: HostileWorld, p: MobPlayer | null): void {
    if (this.hasTarget) {
      const range = this.followRange()
      const ok = !!p && p.alive && p.targetable !== false && dist2(this.pos, p) <= range * range
      if (ok && this.sees(world, h, p)) this.unseen = 0
      else if (!ok || ++this.unseen > 60) this.giveUp()
      if (this.hasTarget) return
    }
    if (this.ticks % 2) return
    if (this.defend(world)) return
    const me = world.player
    if (me && this.angry > 0 && me.alive && me.targetable !== false && !this.made && dist2(this.pos, me) <= 256 && this.sees(world, h, me)) return this.aim(null)
    if (world.random() >= 1 / 5) return
    const { x, y, z } = this.pos
    const near = (world.nearMobs?.(new AABB(x - 16, y - 4, z - 16, x + 16, y + 4, z + 16)) ?? []).filter((m) => !m.dead && isMonsterKind(m.kind) && m.kind !== 'creeper' && dist2(m.pos, this.pos) <= 256)
    near.sort((a, b) => dist2(a.pos, this.pos) - dist2(b.pos, this.pos))
    if (near[0]) this.aim(near[0])
  }
  /** 替村民出头（原版 DefendVillageTargetGoal）：10 格以内哪个村民恨透了谁 */
  private defend(world: MobWorld): boolean {
    const p = world.player
    if (!p?.id || !p.alive || p.targetable === false || this.made) return false
    const b = this.box
    const box = new AABB(b.minX - 10, b.minY - 8, b.minZ - 10, b.maxX + 10, b.maxY + 8, b.maxZ + 10)
    if (!box.intersects(new AABB(p.x - 0.3, p.y, p.z - 0.3, p.x + 0.3, p.y + 1.8, p.z + 0.3))) return false
    if (!world.nearMobs?.(box).some((m) => m instanceof Villager && m.gossip.reputation(p.id!) <= -100)) return false
    this.aim(null)
    return true
  }
  private aim(foe: Mob | null): void {
    this.foe = foe
    this.hasTarget = true
    this.unseen = 0
  }
  private giveUp(): void {
    this.hasTarget = false
    this.foe = null
    this.setGoal('idle')
  }
  protected override onHurt(byPlayer: boolean, _byMob: boolean, who?: Mob): void {
    this.noActionTime = 0
    if (byPlayer && !this.made) {
      this.angry = 400 + Math.floor(Math.random() * 381)
      this.aim(null)
    } else if (who && who !== this && !(who instanceof IronGolem) && who.kind !== 'creeper') this.aim(who)
    const now = this.crack
    if (now !== this.wasCrack && this.vitals.health > 0) this.noise.call('iron_golem.damage')
    this.wasCrack = now
  }

  // ---------------------------------------------------------------- 打、走

  protected override ai(world: MobWorld, input: MoveInput): void {
    super.ai(world, input)
    if (this.goal !== 'melee' && this.vitals.health > 0) this.wasCrack = this.crack
  }

  protected override doHurtTarget(world: MobWorld, h: HostileWorld): void {
    this.smash = 10
    const f = this.attackDamage()
    const damage = f > 0 ? f / 2 + Math.floor(world.random() * Math.trunc(f)) : f
    this.noise.call('iron_golem.attack')
    if (this.foe) {
      if (!this.foe.hurtBy('mob_attack', damage, { from: this.pos, by: this.name, byMob: this })) return
      this.foe.body.velocity.y += Math.fround(0.4) * Math.max(0, 1 - (this.foe.type.attributes?.knockback_resistance ?? 0))
    } else if (h.attackPlayer(this, damage)) h.push?.({ x: 0, y: Math.fround(0.4) * Math.max(0, 1 - (world.player?.knockbackResistance ?? 0)), z: 0 })
  }

  /** 闲着（原版 MoveBackToVillageGoal、GolemRandomStrollInVillageGoal）：0.6 倍速在村里转；想要铁傀儡的村民、有人用的床和工作方块旁边去得多 */
  protected override idleTick(world: MobWorld): void {
    if (this.goal === 'melee') this.setGoal('idle')
    if (this.goal === 'stroll') {
      if (!this.path?.length || this.goalTicks > 400) this.setGoal('idle')
      return
    }
    const r = world.random
    const v = world.village
    const away = !!v && !v.poi.inVillage(this.pos)
    if (r() >= (away ? 1 / 30 : 1 / 240)) return
    let to: { x: number; y: number; z: number } | null = null
    const spots = v?.poi.near(this.pos, away ? 64 : 32, (p) => p.free < p.max) ?? []
    if (spots.length && (away || r() < 0.7)) {
      const p = away ? spots[0] : spots[Math.floor(r() * spots.length)]
      to = { x: p.x, y: p.y, z: p.z }
    }
    to ??= this.randomPos(world, 10, 7, true)
    if (!to) return
    this.setGoal('stroll')
    if (!this.navigate(world, to, 0.6)) this.setGoal('idle')
  }

  // ---------------------------------------------------------------- 修、存

  /** 拿铁锭修（原版 mobInteract）：满血就不用 */
  repair(): boolean {
    const v = this.vitals
    if (this.dead || v.health >= v.maxHealth) return false
    v.health = Math.min(v.maxHealth, v.health + 25)
    this.noise.at('iron_golem.repair', 1, 1 + (Math.random() - Math.random()) * 0.2)
    return true
  }

  override toJSON(): MobSave {
    return { ...super.toJSON(), golem: { made: this.made, anger: this.angry || undefined } }
  }
  protected override restore(s: MobSave): void {
    this.made = s.golem?.made ?? false
    this.angry = s.golem?.anger ?? 0
  }
}

// ---------------------------------------------------------------- 自己搭一只

type Look = (x: number, y: number, z: number) => string
/** 南瓜放在这，底下是不是搭好的铁傀儡（原版 CarvedPumpkinBlock 的图案）：是的话给出这几格和它站的地方 */
export function golemAt(name: Look, x: number, y: number, z: number): { cells: [number, number, number][]; at: [number, number, number] } | null {
  const iron = (a: number, b: number, c: number) => name(a, b, c) === 'minecraft:iron_block'
  if (!iron(x, y - 1, z) || !iron(x, y - 2, z)) return null
  for (const [dx, dz] of [[1, 0], [0, 1]]) {
    if (!iron(x + dx, y - 1, z + dz) || !iron(x - dx, y - 1, z - dz)) continue
    // 胳膊上面、下面那四格得空着
    if ([[1, 0], [-1, 0], [1, -2], [-1, -2]].some(([k, j]) => !/^minecraft:(cave_|void_)?air$/.test(name(x + dx * k, y + j, z + dz * k)))) continue
    return { cells: [[x, y, z], [x, y - 1, z], [x, y - 2, z], [x + dx, y - 1, z + dz], [x - dx, y - 1, z - dz]], at: [x + 0.5, y - 1.95, z + 0.5] }
  }
  return null
}
