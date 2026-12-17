import DATA from './entities.json'

/**
 * 生物的种类（v11）。entities.json 由 tools/vanilla/gen-entities.py 从原版导出：
 *   大小（宽、高、眼高）            EntityType 的注册代码
 *   放置类型、高度图、生成规则      SpawnPlacements 的注册代码
 *   属性（血量、速度……）            原版服务端里召唤出来读（只有我们做了的四种）
 * 主世界区块生成会放的所有动物都在里面：没做的（马、兔子……）也要知道大小和规则，它们会消耗随机数。
 */
export interface EntityTypeInfo {
  width: number
  height: number
  eyeHeight: number
  placement: string
  heightmap: string
  rule: { kind: 'tag'; tag: string } | { kind: 'turtle' } | { kind: 'polar_bear'; biomeTag: string; tag: string } | { kind: 'unknown' }
  immune?: string[]
  attributes?: { max_health: number; movement_speed: number; step_height: number; safe_fall_distance: number; jump_strength: number; gravity: number }
  health?: number
  /** 爱吃的东西（物品标签 pig_food……）：拿在手上它会跟着你走 */
  food?: string[]
}

export const ENTITY_TYPES = DATA.types as unknown as Record<string, EntityTypeInfo>

/** 武器 / 工具：[攻击力加成, 攻击速度加成]（原版物品组件 attribute_modifiers，主手） */
export const WEAPONS = DATA.weapons as unknown as Record<string, [number, number]>

/** 我们做了的动物（v11）：能看见、能打、会走 */
export const MOB_KINDS = ['pig', 'cow', 'sheep', 'chicken'] as const
export type MobKind = (typeof MOB_KINDS)[number]
export const isMobKind = (t: string): t is MobKind => (MOB_KINDS as readonly string[]).includes(t)
