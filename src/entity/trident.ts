import type { Vec3 } from '../control/physics'
import { enchantDamage, enchantLevel } from '../items/enchant'
import type { ItemStack } from '../items/items'
import { sound } from '../sound/bus'
import { Arrow, lerpRot, type ArrowTarget, type ArrowWorld } from './arrow'

/** 谁扔的：忠诚的三叉戟要飞回到他那里 */
export interface Thrower {
  /** 眼睛在哪 */
  eye(): Vec3
  /** 还在不在（死了就不飞回来，掉在原地） */
  here(): boolean
  /** v42：是哪个人（存档记着）、死亡信息里怎么叫；坐在键盘前的不写 id */
  id?: string
  name?: string
}

export interface TridentSave {
  kind: 'trident'
  item: ItemStack
  x: number
  y: number
  z: number
  vx?: number
  vy?: number
  vz?: number
  yaw: number
  pitch: number
  dealt?: boolean
  pickup: Arrow['pickup']
  /** 是玩家扔的 */
  mine?: boolean
  /** v42：是哪个人的；坐在键盘前的不写 */
  by?: string
}

/**
 * 扔出去的三叉戟（v38）：移植自原版 1.21.4 的 ThrownTrident。飞、撞方块和箭一样，不一样的是：
 *   水里不减速（× 0.99）；打中生物 8 点（穿刺看打的是谁），打中以后往回弹一点掉下来，不会再打第二下
 *   忠诚：打中了、或者插在地里超过 4 tick，就穿墙飞回主人手里，等级越高越快；放着也不会消失
 */
export class Trident extends Arrow {
  override readonly damageType = 'trident'
  protected override readonly waterDrag = Math.fround(0.99)
  /** 打中过了 */
  dealt = false
  /** 正在往回飞：穿墙，不受重力 */
  returning = false
  /** 往回飞了多久（画的时候转圈用） */
  back = 0
  private grounded = 0
  /** 主人死了，掉成物品（control 放） */
  onAbandon: ((t: Trident) => void) | null = null
  /** 打中生物以后（引雷） */
  onStrike: ((t: Trident, at: Vec3, target: ArrowTarget) => void) | null = null

  constructor(
    readonly item: ItemStack,
    x: number,
    y: number,
    z: number,
    owner: ArrowTarget | null,
    public thrower: Thrower | null = null
  ) {
    super(x, y, z, owner, 8, owner ? (thrower?.name ?? '玩家') : null)
    this.weapon = item
  }

  get loyalty(): number {
    return Math.min(127, enchantLevel(this.item, 'loyalty'))
  }

  override tick(world: ArrowWorld): void {
    if (this.grounded > 4) this.dealt = true
    const n = this.loyalty
    if (n > 0 && (this.dealt || this.returning) && this.thrower) {
      if (!this.thrower.here()) {
        if (this.pickup === 'allowed') this.onAbandon?.(this)
        this.removed = true
        return
      }
      this.returning = true
      this.inGround = false
      const eye = this.thrower.eye()
      const [dx, dy, dz] = [eye.x - this.pos.x, eye.y - this.pos.y, eye.z - this.pos.z]
      this.pos.y += dy * 0.015 * n
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const k = l < 1e-5 ? 0 : (0.05 * n) / l
      const v = this.velocity
      this.velocity = { x: v.x * 0.95 + dx * k, y: v.y * 0.95 + dy * k, z: v.z * 0.95 + dz * k }
      if (this.back === 0) sound('item.trident.return', this.pos, 10, 1, 'neutral')
      this.back++
    }
    if (this.returning) return this.fly()
    const was = this.inGround
    super.tick(world)
    this.grounded = was ? this.grounded + 1 : 0
  }

  /** 穿墙飞一步，尾巴朝前 */
  private fly(): void {
    this.prevPos = { ...this.pos }
    this.prevYaw = this.yaw
    this.prevPitch = this.pitch
    this.grounded = 0
    if (this.shake > 0) this.shake--
    const v = this.velocity
    this.pos = { x: this.pos.x + v.x, y: this.pos.y + v.y, z: this.pos.z + v.z }
    this.pitch = lerpRot(0.2, this.prevPitch, (Math.atan2(v.y, Math.hypot(v.x, v.z)) * 180) / Math.PI)
    this.yaw = lerpRot(0.2, this.prevYaw, (Math.atan2(-v.x, -v.z) * 180) / Math.PI)
    const k = Math.fround(0.99)
    v.x *= k
    v.y *= k
    v.z *= k
  }

  protected override get strikes(): boolean {
    return !this.dealt
  }
  protected override rest(): void {
    if (this.pickup !== 'allowed' || this.loyalty <= 0) super.rest()
  }
  protected override thud(): void {
    sound('item.trident.hit_ground', this.pos, 1, 1.2 / (Math.random() * 0.2 + 0.9), 'neutral')
  }

  protected override hitTarget(t: ArrowTarget): void {
    const damage = enchantDamage(this.item, 8, this.context(t.kind))
    this.dealt = true
    const hurt = t.hurtByArrow(damage, this)
    if (hurt === 'missed') return
    if (hurt) this.onStrike?.(this, { ...this.pos }, t)
    const v = this.velocity
    v.x *= -0.5 * 0.02
    v.y *= -0.5 * 0.2
    v.z *= -0.5 * 0.02
    this.yaw += 180
    this.prevYaw += 180
    sound('item.trident.hit', this.pos, 1, 1, 'neutral')
  }

  override get pickable(): boolean {
    return (this.inGround || this.returning) && this.shake <= 0 && this.pickup !== 'disallowed'
  }

  save(): TridentSave {
    const v = this.velocity
    return {
      kind: 'trident',
      item: { ...this.item },
      ...this.pos,
      ...(v.x || v.y || v.z ? { vx: v.x, vy: v.y, vz: v.z } : {}),
      yaw: this.yaw,
      pitch: this.pitch,
      pickup: this.pickup,
      ...(this.dealt ? { dealt: true } : {}),
      ...(this.fromPlayer ? { mine: true } : {}),
      ...(this.fromPlayer && this.thrower?.id ? { by: this.thrower.id } : {})
    }
  }
  static load(s: TridentSave, owner: ArrowTarget | null, thrower: Thrower | null): Trident {
    const t = new Trident(s.item, s.x, s.y, s.z, s.mine ? owner : null, s.mine ? thrower : null)
    t.velocity = { x: s.vx ?? 0, y: s.vy ?? 0, z: s.vz ?? 0 }
    t.yaw = t.prevYaw = s.yaw
    t.pitch = t.prevPitch = s.pitch
    t.pickup = s.pickup
    t.dealt = !!s.dealt
    t.fromPlayer = !!s.mine
    return t
  }
}

/** 激流：把人往看的方向推多快（原版 trident_spin_attack_strength：1.5 + 每级 0.75） */
export const riptideStrength = (st: ItemStack | null | undefined): number => {
  const n = enchantLevel(st, 'riptide')
  return n ? Math.fround(1.5 + Math.fround(0.75 * (n - 1))) : 0
}
