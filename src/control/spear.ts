import type { ArrowTarget } from '../entity/arrow'
import type { Mob } from '../entity/mob'
import { riptideStrength, Trident, type Thrower, type TridentSave } from '../entity/trident'
import { enchantLevel } from '../items/enchant'
import { ItemEntity } from '../items/entities'
import type { ItemStack } from '../items/items'
import { maxDamage } from '../items/tools'
import { sound } from '../sound/bus'
import { cos, sin } from '../terrain/worldgen/math/Mth'
import { PLAYER_ID, type Me } from './me'
import { AABB, collide, type ShapeFn, type Vec3 } from './physics'

export const TRIDENT = 'minecraft:trident'
/** 至少要举多久才扔得出去 */
export const AIM = 10
/** 激流转多少 tick */
const SPIN = 20
const f32 = Math.fround
const DEG = f32(0.017453292)

/** 快坏了的（还剩最后 1 点）不能扔（原版 nextDamageWillBreak） */
const fragile = (st: ItemStack): boolean => (st.damage ?? 0) >= maxDamage(TRIDENT) - 1

/** 激流那一下往哪推（原版 TridentItem.releaseUsing）：看的方向 × 力度 */
export function riptidePush(yaw: number, pitch: number, strength: number): Vec3 {
  const [y, p] = [f32(f32(yaw) * DEG), f32(f32(pitch) * DEG)]
  const x = f32(-sin(y) * cos(p))
  const u = f32(-sin(p))
  const z = f32(cos(y) * cos(p))
  const l = f32(Math.sqrt(f32(f32(f32(x * x) + f32(u * u)) + f32(z * z))))
  const k = f32(strength / l)
  return { x: f32(x * k), y: f32(u * k), z: f32(z * k) }
}

/**
 * 三叉戟（v38，原版 TridentItem）：按住 10 tick 以上松手扔出去；带激流的要在水里或者雨里，把人自己推出去，
 * 转 20 tick，碰到谁打谁一下。扔出去以后怎么飞在 entity/trident.ts
 */
export class Spear {
  constructor(
    private readonly me: Me,
    private readonly h: {
      shape: ShapeFn
      /** 脚下或者头上在下雨 */
      raining(): boolean
      seesSky(x: number, y: number, z: number): boolean
      /** 引一道雷 */
      strike(x: number, y: number, z: number): void
      attack(m: Mob, damage: number): void
    }
  ) {}

  private get wet(): boolean {
    return this.me.player.inWater || this.h.raining()
  }

  /** 举不举得起来 */
  ready(st: ItemStack): boolean {
    return !fragile(st) && (riptideStrength(st) <= 0 || this.wet)
  }

  /** 松手：举了 ticks 这么久 */
  release(st: ItemStack, ticks: number): boolean {
    const me = this.me
    const push = riptideStrength(st)
    if (ticks < AIM || (push > 0 && !this.wet) || fragile(st)) return false
    // v38：mod 脚本的 trident 事件：cancel 就不扔
    if (me.scripts?.listens('trident') && me.scripts.emit('trident', { item: me.heldInfo(), riptide: push > 0 }).cancelled) return false
    me.useDelay = 4
    if (push > 0) this.spin(st, push)
    else this.throw(st)
    return true
  }

  private get angles(): { yaw: number; pitch: number } {
    const r = this.me.head.rotation
    return { yaw: 180 - (r.y * 180) / Math.PI, pitch: (-r.x * 180) / Math.PI }
  }

  /** 扔出去：速度 2.5，散布 1，加上人自己的速度；先掉 1 点耐久再飞出去 */
  private throw(held: ItemStack): void {
    const me = this.me
    const p = me.player
    const slot = me.slot
    me.spend(1)
    const st = { ...(me.inventory.slots[slot] ?? held), count: 1 }
    const t = new Trident(st, p.pos.x, p.pos.y + me.eye - 0.1, p.pos.z, me.playerArrowTarget(), this.thrower)
    const { yaw, pitch } = this.angles
    const [y, q] = [(yaw * Math.PI) / 180, (pitch * Math.PI) / 180]
    t.shoot(-Math.sin(y) * Math.cos(q), -Math.sin(q), Math.cos(y) * Math.cos(q), 2.5, 1, Math.random)
    t.velocity.x += p.velocity.x
    t.velocity.z += p.velocity.z
    if (!p.onGround) t.velocity.y += p.velocity.y
    t.fromPlayer = true
    t.pickup = me.mode === 'creative' ? 'creative' : 'allowed'
    this.adopt(t)
    if (me.mode === 'survival') me.inventory.take(slot, 1)
    sound('item.trident.throw', p.pos, 1, 1, 'players')
  }

  /** 忠诚的飞回到自己这里 */
  private get thrower(): Thrower {
    const { me } = this
    return (this.throwerCache ??= {
      eye: () => ({ x: me.player.pos.x, y: me.player.pos.y + me.eye, z: me.player.pos.z }),
      here: () => !me.vitals.dead,
      ...(me.id && me.id !== PLAYER_ID ? { id: me.id, name: me.name } : {})
    })
  }
  private throwerCache: Thrower | null = null
  /** 存着的回来了 */
  load(s: TridentSave): Trident {
    return this.adopt(Trident.load(s, this.me.playerArrowTarget(), this.thrower))
  }
  private adopt(t: Trident): Trident {
    this.me.entities.arrows.push(t)
    t.onAbandon = (o) => void this.me.drops.push(new ItemEntity(o.item, { ...o.pos, y: o.pos.y + 0.1 }, { x: Math.random() * 0.2 - 0.1, y: 0.2, z: Math.random() * 0.2 - 0.1 }, 10))
    t.onStrike = (o, _at, target) => this.channel(o.item, target)
    return t
  }

  /** 引雷：雷暴天，打中的那个头顶看得见天 */
  private channel(st: ItemStack, target: ArrowTarget): void {
    if (enchantLevel(st, 'channeling') <= 0 || !target.vitals) return
    const { x, y, z } = target.pos
    this.bolt(x, y, z)
  }
  /** 扎在避雷针上也引雷 */
  stuck(t: Trident, x: number, y: number, z: number, block: string): void {
    if (block === 'minecraft:lightning_rod' && enchantLevel(t.item, 'channeling') > 0) this.bolt(x + 0.5, y + 1, z + 0.5)
  }
  private bolt(x: number, y: number, z: number): void {
    if (!this.me.terrain.weather.isThundering || !this.h.seesSky(Math.floor(x), Math.floor(y), Math.floor(z))) return
    this.h.strike(x, y, z)
    sound('item.trident.thunder', { x, y, z }, 5, 1, 'weather')
  }

  // ---------------------------------------------------------------- 激流

  private spin(st: ItemStack, push: number): void {
    const me = this.me
    const p = me.player
    const { yaw, pitch } = this.angles
    me.spend(1)
    const v = riptidePush(yaw, pitch, push)
    p.velocity.x += v.x
    p.velocity.y += v.y
    p.velocity.z += v.z
    p.spinTicks = SPIN
    p.flying = false
    if (p.onGround) {
      const up = collide(AABB.body(p.pos, p.body.width, p.body.height), { x: 0, y: 1.1999999284744263, z: 0 }, this.h.shape, 0, true)
      p.pos = { ...p.pos, y: p.pos.y + up.y }
      p.onGround = false
    }
    sound(`item.trident.riptide_${Math.min(3, Math.max(1, enchantLevel(st, 'riptide')))}`, p.pos, 1, 1, 'players')
  }

  /** 每 tick 移动以后（原版 checkAutoSpinAttack）：碰到生物打一下、弹开；撞墙就停 */
  tick(): void {
    const me = this.me
    const p = me.player
    if (p.spinTicks <= 0) return
    p.spinTicks--
    const [a, b] = [AABB.body(p.prevPos, p.body.width, p.body.height), AABB.body(p.pos, p.body.width, p.body.height)]
    const swept = new AABB(Math.min(a.minX, b.minX), Math.min(a.minY, b.minY), Math.min(a.minZ, b.minZ), Math.max(a.maxX, b.maxX), Math.max(a.maxY, b.maxY), Math.max(a.maxZ, b.maxZ))
    const m = me.entities.mobs.find((o) => !o.dead && o.box.intersects(swept))
    if (m) {
      this.h.attack(m, 8)
      p.spinTicks = 0
      for (const k of ['x', 'y', 'z'] as const) p.velocity[k] *= -0.2
    } else if (p.horizontalCollision) p.spinTicks = 0
  }
}
