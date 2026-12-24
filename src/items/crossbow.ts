import { enchantLevel } from './enchant'
import type { ItemStack } from './items'

/**
 * 弩（v31，原版 CrossbowItem）。
 *
 * 按住右键拉弦，拉满了松开就上好了弦，箭留在弩里；再按一下右键射出去。上好弦的弩可以一直放着，换别的东西、存档都不会松。
 * 拉满要 25 tick，快速装填每级少 5 tick。箭速 3.15（弓拉满是 3），都是暴击箭。
 * 多重射击：一支箭射出三支，左右各偏 10°，只有中间那支能捡回来，耐久掉 3 点。穿透：一支箭能打中 等级 + 1 只。
 */

export const CROSSBOW = 'minecraft:crossbow'
export const CROSSBOW_SPEED = 3.15

const f32 = Math.fround

/** 拉满要多少 tick（原版 getChargeDuration） */
export const chargeTicks = (st: ItemStack | null | undefined): number => Math.floor(f32(Math.max(f32(f32(1.25) - f32(f32(0.25) * enchantLevel(st, 'quick_charge'))), 0) * 20))

/** 每支箭偏多少度；第一支是正的 */
export const shotAngles = (st: ItemStack | null | undefined): number[] => (enchantLevel(st, 'multishot') > 0 ? [0, -10, 10] : [0])
export const pierceLevel = (st: ItemStack | null | undefined): number => enchantLevel(st, 'piercing')
