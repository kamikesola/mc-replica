import DATA from '../items/potions.json'

/**
 * 药水效果的规则（v26，原版 MobEffectInstance / MobEffect）。只有数和规则，谁身上有什么效果在 vitals.ts。
 *
 * 同一种效果只能有一个在起作用。再来一个的时候：
 *   等级更高        换成新的；新的先到期的话，旧的藏在后面，新的到期以后接着用（喝了迅捷 II 再等它过去，迅捷 I 还在）
 *   等级一样        取时间长的
 *   等级低、时间长  藏在后面
 * 藏着的时间也在走，而且能藏一串。时长 -1 是永远。
 *
 * 加速、力量这些是属性加成（potions.json 的 effects.*.mods，从原版导出），每级一份；和附魔的加成放在一起算（items/enchant.ts 的 attributeValue）。
 */

/** amplifier 0 = I 级 */
export interface EffectInstance {
  amplifier: number
  duration: number
  hidden?: EffectInstance
}

/** 一种效果：[效果, 等级, 时长]（数据、mod、命令里都这么写） */
export type EffectSpec = [string, number, number]

const TABLE = DATA.effects as unknown as Record<string, { color: number; mods: Record<string, [number, string]> }>

/** 原版 isShorterDurationThan */
const shorter = (a: EffectInstance, b: EffectInstance): boolean => a.duration !== -1 && (a.duration < b.duration || b.duration === -1)

/** 原版 MobEffectInstance.update：身上已经有 e，又来了一个 n。返回起作用的那个变了没有 */
export function updateEffect(e: EffectInstance, n: EffectInstance): boolean {
  if (n.amplifier > e.amplifier) {
    if (shorter(n, e)) e.hidden = { ...e }
    e.amplifier = n.amplifier
    e.duration = n.duration
    return true
  }
  if (!shorter(e, n)) return false
  if (n.amplifier === e.amplifier) {
    e.duration = n.duration
    return true
  }
  if (e.hidden) updateEffect(e.hidden, n)
  else e.hidden = { amplifier: n.amplifier, duration: n.duration }
  return false
}

function countDown(e: EffectInstance): void {
  if (e.hidden) countDown(e.hidden)
  if (e.duration !== -1 && e.duration !== 0) e.duration--
}

/** 过了 1 tick（原版 MobEffectInstance.tick 的后半段）：到期了而后面藏着一个，就换成它。返回还在不在 */
export function passTick(e: EffectInstance): { alive: boolean; swapped: boolean } {
  countDown(e)
  let swapped = false
  if (e.duration === 0 && e.hidden) {
    const h = e.hidden
    e.amplifier = h.amplifier
    e.duration = h.duration
    if (h.hidden) e.hidden = h.hidden
    else delete e.hidden
    swapped = true
  }
  return { alive: e.duration === -1 || e.duration > 0, swapped }
}

export const isInstant = (id: string): boolean => id === 'instant_health' || id === 'instant_damage' || id === 'saturation'

const OPS: Record<string, string> = { ADD_VALUE: 'add_value', ADD_MULTIPLIED_BASE: 'add_multiplied_base', ADD_MULTIPLIED_TOTAL: 'add_multiplied_total' }

/** 身上的效果给的属性加成：[属性, 多少, 怎么加]，和 enchantAttributes 一个格式 */
export function effectAttributes(effects: Iterable<[string, EffectInstance]>): [string, number, string][] {
  const out: [string, number, string][] = []
  for (const [id, e] of effects) for (const [attr, [v, op]] of Object.entries(TABLE[id]?.mods ?? {})) out.push([attr, v * (e.amplifier + 1), OPS[op]])
  return out
}

/** 挖得多快（原版 Player.getDestroySpeed 里的急迫、潮涌能量、挖掘疲劳），乘在工具的速度上 */
export function digFactor(effects: ReadonlyMap<string, EffectInstance>): number {
  const haste = Math.max(effects.get('haste')?.amplifier ?? -1, effects.get('conduit_power')?.amplifier ?? -1)
  const tired = effects.get('mining_fatigue')
  return (haste >= 0 ? 1 + (haste + 1) * 0.2 : 1) * (tired ? [0.3, 0.09, 0.0027, 8.1e-4][Math.min(tired.amplifier, 3)] : 1)
}

/** 一堆效果混起来的颜色（原版 PotionContents.getColorOptional）：按 等级 + 1 加权平均；没有效果返回 null */
export function mixColor(effects: Iterable<readonly [string, number, ...unknown[]]>): number | null {
  let r = 0
  let g = 0
  let b = 0
  let n = 0
  for (const [id, amplifier] of effects) {
    const c = TABLE[id]?.color
    if (c === undefined) continue
    const k = amplifier + 1
    r += k * ((c >> 16) & 255)
    g += k * ((c >> 8) & 255)
    b += k * (c & 255)
    n += k
  }
  return n ? (Math.floor(r / n) << 16) | (Math.floor(g / n) << 8) | Math.floor(b / n) : null
}

/** 中文名（原版 zh_cn 的 effect.minecraft.*） */
export const EFFECT_NAMES: Record<string, string> = {
  speed: '迅捷',
  slowness: '缓慢',
  haste: '急迫',
  mining_fatigue: '挖掘疲劳',
  strength: '力量',
  instant_health: '瞬间治疗',
  instant_damage: '瞬间伤害',
  jump_boost: '跳跃提升',
  nausea: '反胃',
  regeneration: '生命恢复',
  resistance: '抗性提升',
  fire_resistance: '抗火',
  water_breathing: '水下呼吸',
  invisibility: '隐身',
  blindness: '失明',
  night_vision: '夜视',
  hunger: '饥饿',
  weakness: '虚弱',
  poison: '中毒',
  wither: '凋零',
  health_boost: '生命提升',
  absorption: '伤害吸收',
  saturation: '饱和',
  glowing: '发光',
  levitation: '飘浮',
  luck: '幸运',
  unluck: '霉运',
  slow_falling: '缓降',
  conduit_power: '潮涌能量',
  dolphins_grace: '海豚的恩惠',
  bad_omen: '不祥之兆',
  hero_of_the_village: '村庄英雄',
  darkness: '黑暗',
  trial_omen: '试炼之兆',
  raid_omen: '袭击之兆',
  wind_charged: '蓄风',
  weaving: '盘丝',
  oozing: '渗浆',
  infested: '寄生'
}
export const isEffect = (id: string): boolean => id in TABLE

const ROMAN = ['', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
/** “迅捷 II” */
export const effectName = (id: string, amplifier: number): string => (EFFECT_NAMES[id] ?? id) + (amplifier ? ` ${ROMAN[amplifier] ?? amplifier + 1}` : '')

/** “1:30”；永远的是 ∞ */
export function effectTime(ticks: number): string {
  if (ticks === -1) return '∞'
  const s = Math.floor(ticks / 20)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
