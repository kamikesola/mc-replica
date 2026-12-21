import ARMOR_DATA from './armor.json'
import type { ItemStack } from './items'
import { maxDamage } from './tools'

/**
 * 盔甲（v12，原版 1.21.4 的 minecraft:equippable 组件 + attribute_modifiers）。
 *
 * 能穿的物品（tools/vanilla/gen-items.py → armor.json，34 种）：皮革 / 锁链 / 金 / 铁 / 钻石 / 下界合金的头盔、胸甲、护腿、靴子，
 * 海龟壳，还有能戴在头上的南瓜、头颅，能穿在胸口的鞘翅（没有护甲值）。
 *
 * 穿在身上的四件加起来就是护甲值、盔甲韧性、击退抗性（原版属性 armor / armor_toughness / knockback_resistance；
 * 护甲最多 30、韧性最多 20）。受伤时（原版 CombatRules.getDamageAfterAbsorb）：
 *   有效护甲 = clamp(护甲值 - 伤害 / (2 + 韧性 / 4), 护甲值 × 0.2, 20)
 *   伤害 × (1 - 有效护甲 / 25)
 * 护甲值取整数（原版 getArmorValue 是 floor）。所以伤害越大护甲越不管用，韧性让它掉得慢一些。
 * 玩家每受一次伤（护甲管用的伤害：摔落、饿死、溺水这些不算），每件盔甲掉 max(1, floor(伤害 / 4)) 点耐久（原版 hurtArmor，
 * 伤害是减伤前的）；下界合金不怕火（着火、岩浆不掉耐久），鞘翅受伤不掉耐久。生物穿的盔甲不掉耐久（原版只有玩家这样）。
 * 和原版服务端对照过减伤（tests/fixtures/armor12.json：19 种盔甲 × 伤害类型 × 伤害）。
 */

export type ArmorSlot = 'feet' | 'legs' | 'chest' | 'head'
/** 背包里盔甲格的顺序和原版 Inventory.armor 一样：0 脚、1 腿、2 胸、3 头 */
export const ARMOR_SLOTS: ArmorSlot[] = ['feet', 'legs', 'chest', 'head']

export interface ArmorInfo {
  slot: ArmorSlot
  armor?: number
  toughness?: number
  knockbackResistance?: number
  /** 不怕哪一类伤害（原版 damage_resistant：下界合金是 is_fire） */
  resistantTo?: string
  /** 受伤不掉耐久（鞘翅） */
  noDamageOnHurt?: boolean
}

export const ARMOR = new Map<string, ArmorInfo>(Object.entries(ARMOR_DATA as Record<string, ArmorInfo>))

/** 这个物品穿在哪（0..3，和 ARMOR_SLOTS 对应）；不能穿返回 -1 */
export function armorSlotOf(item: string | undefined): number {
  const a = item ? ARMOR.get(item) : undefined
  return a ? ARMOR_SLOTS.indexOf(a.slot) : -1
}

export interface ArmorStats {
  /** 护甲值（整数） */
  armor: number
  toughness: number
  knockbackResistance: number
}

const f32 = Math.fround

/** 穿着这几件（再加上生物本身的护甲值 base）一共多少护甲、韧性、击退抗性（原版属性的范围：护甲 0..30、韧性 0..20、击退抗性 0..1） */
export function armorStats(worn: readonly (ItemStack | null)[], base = 0): ArmorStats {
  let armor = base
  let toughness = 0
  let kb = 0
  for (const st of worn) {
    const a = st ? ARMOR.get(st.item) : undefined
    if (!a) continue
    armor += a.armor ?? 0
    toughness += a.toughness ?? 0
    kb += a.knockbackResistance ?? 0
  }
  return { armor: Math.floor(Math.min(Math.max(armor, 0), 30)), toughness: Math.min(Math.max(toughness, 0), 20), knockbackResistance: Math.min(Math.max(kb, 0), 1) }
}

/** 原版 CombatRules.getDamageAfterAbsorb（没有附魔）：float 一步一步算 */
export function damageAfterArmor(damage: number, armor: number, toughness: number): number {
  const f = f32(2 + f32(f32(toughness) / 4))
  const a = f32(armor)
  const f1 = Math.min(Math.max(f32(a - f32(damage / f)), f32(a * f32(0.2))), 20)
  const f2 = f32(f1 / 25)
  return f32(damage * f32(1 - f2))
}

/**
 * 玩家受伤时盔甲掉耐久（原版 LivingEntity.doHurtEquipment）：每件 max(1, floor(伤害 / 4))。
 * fireDamage：这一下是不是火（着火、岩浆、火焰……，下界合金不掉）。坏了的那一格设成 null，返回坏了几件
 */
export function hurtArmor(worn: (ItemStack | null)[], damage: number, fireDamage: boolean): number {
  if (damage <= 0) return 0
  const n = Math.trunc(Math.max(1, f32(damage / 4)))
  let broken = 0
  worn.forEach((st, i) => {
    const a = st ? ARMOR.get(st.item) : undefined
    const max = st ? maxDamage(st.item) : 0
    if (!st || !a || a.noDamageOnHurt || !max) return
    if (a.resistantTo === 'is_fire' && fireDamage) return
    st.damage = (st.damage ?? 0) + n
    if (st.damage >= max) {
      worn[i] = null
      broken++
    }
  })
  return broken
}
