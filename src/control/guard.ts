import type { Mob } from '../entity/mob'
import { wear } from '../items/tools'
import { damageHas } from '../player/vitals'
import { sound } from '../sound/bus'
import { cos, sin } from '../terrain/worldgen/math/Mth'
import type { Me } from './me'

export const SHIELD = 'minecraft:shield'
/** 举起来要过几 tick 才挡得住（原版 LivingEntity.getItemBlockingWith） */
export const RAISE = 5
/** 被斧头打掉要歇多久 */
export const DISABLED = 100

/** 伤是从哪来的 */
export interface Blow {
  /** 直接打到的那个东西在哪（人、箭、炸的地方）；不知道就挡不住 */
  at: { x: number; z: number } | null
  /** 谁动的手（拿着斧头的能把盾打掉） */
  by?: Pick<Mob, 'kind' | 'mainHand'> | { kind: 'player'; mainHand: string | null } | null
  /** 是箭这种飞过来的 */
  projectile?: boolean
}

/** 盾牌挡不住的：原版 #bypasses_shield = #bypasses_armor + 掉下来的铁砧、钟乳石 */
export const piercesShield = (type: string): boolean => damageHas(type, 'bypasses_armor') || type === 'falling_anvil' || type === 'falling_stalactite'

/** 在不在前面（原版 isDamageSourceBlocked）：yaw 是头朝哪（度）；正好在 90° 的边上不算 */
export function faces(self: { x: number; z: number }, yaw: number, at: { x: number; z: number }): boolean {
  const a = Math.fround(-Math.fround(yaw) * Math.fround(0.017453292))
  const [vx, vz] = [sin(a), cos(a)]
  const [dx, dz] = [self.x - at.x, self.z - at.z]
  const l = Math.sqrt(dx * dx + dz * dz)
  return l >= 1e-5 && (dx / l) * vx + (dz / l) * vz < 0
}

/** 挡一下，盾掉多少耐久：不到 3 点不掉，不然 1 + 伤害取整 */
export const shieldWear = (amount: number): number => (amount >= 3 ? 1 + Math.floor(amount) : 0)

/**
 * 盾牌（v38，原版 ShieldItem、LivingEntity.isDamageSourceBlocked、Player.blockUsingShield）：
 * 举着的时候前面来的伤害一点都不受，盾掉耐久；拿斧头的能把盾打掉，5 秒举不起来
 */
export class Guard {
  constructor(
    private readonly me: Me,
    private readonly h: {
      /** 正举着：在哪一格、举了多少 tick */
      raised(): { slot: number; ticks: number } | null
      lower(): void
      cooldown(item: string, ticks: number): void
    }
  ) {}

  get blocking(): boolean {
    return (this.h.raised()?.ticks ?? 0) >= RAISE
  }

  /** 挡这一下；返回 true 就是挡住了 */
  block(type: string, amount: number, blow: Blow | undefined): boolean {
    const me = this.me
    const up = this.h.raised()
    if (!up || up.ticks < RAISE || amount <= 0 || !blow?.at || piercesShield(type)) return false
    if (!faces(me.player.pos, 180 - (me.head.rotation.y * 180) / Math.PI, blow.at)) return false
    // v38：mod 脚本的 shield 事件：cancel 就是没挡住
    if (me.scripts?.listens('shield') && me.scripts.emit('shield', { damage: amount, type, attacker: blow.by ? `minecraft:${blow.by.kind}` : null }).cancelled) return false
    const st = me.inventory.slots[up.slot]
    const n = shieldWear(amount)
    const axe = !blow.projectile && !!blow.by?.mainHand?.endsWith('_axe')
    if (st && n && me.mode === 'survival' && !wear(st, n)) {
      me.inventory.slots[up.slot] = null
      this.h.lower()
      sound('item.shield.break', me.player.pos, 0.8, 0.8 + Math.random() * 0.4, 'players')
    }
    if (axe) {
      this.h.cooldown(SHIELD, DISABLED)
      this.h.lower()
      sound('item.shield.break', me.player.pos, 0.8, 0.8 + Math.random() * 0.4, 'players')
    }
    return true
  }
  /** 挡住的那一声（无敌时间里接着挨打不响） */
  clang(): void {
    sound('item.shield.block', this.me.player.pos, 1, 0.8 + Math.random() * 0.4, 'players')
  }
}
