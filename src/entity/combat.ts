import { WEAPONS } from './types'

/**
 * 玩家打生物的数（v11，原版 Player.attack / getAttackStrengthScale）。纯函数，测试直接调用。
 */

const f32 = Math.fround

/** 攻击力（原版 attack_damage 属性：空手 1，加上主手武器的加成）和攻击速度（4，加上加成；剑 1.6、斧 0.8~1） */
export function weaponStats(item: string | undefined): { damage: number; speed: number } {
  const w = item ? WEAPONS[item] : undefined
  // 属性是 double 算的（4 + (-2.4000000953674316) = 1.5999999046325684），用的时候才转 float
  return { damage: f32(1 + (w?.[0] ?? 0)), speed: 4 + (w?.[1] ?? 0) }
}

/** 攻击冷却的进度 0..1（原版 getAttackStrengthScale(0.5)：冷却时间 = 20 / 攻击速度 tick；上次攻击、换物品后从 0 开始数） */
export function attackStrength(ticker: number, speed: number): number {
  const delay = f32((1 / speed) * 20) // 原版 (float)(1.0 / 攻击速度 × 20.0)
  return Math.min(Math.max(f32(f32(ticker + 0.5) / delay), 0), 1)
}

export interface AttackInfo {
  damage: number
  crit: boolean
  /** 疾跑一击：多一级击退 */
  sprintKnockback: boolean
}

/**
 * 伤害（原版 Player.attack）：
 *   攻击力 × (0.2 + 进度² × 0.8)：冷却没好就打，最少只有两成
 *   进度 > 0.9 且在往下掉、不在地上 / 水里、没在疾跑、没失明 → 暴击 ×1.5
 *   进度 > 0.9 且在疾跑 → 多一级击退
 */
export function attackDamage(
  base: number,
  strength: number,
  state: { falling: boolean; onGround: boolean; inWater: boolean; sprinting: boolean; blind: boolean }
): AttackInfo {
  let damage = f32(base * f32(0.2 + f32(f32(strength * strength) * 0.8)))
  const full = strength > 0.9
  const crit = full && state.falling && !state.onGround && !state.inWater && !state.sprinting && !state.blind
  if (crit) damage = f32(damage * 1.5)
  return { damage, crit, sprintKnockback: full && state.sprinting }
}
