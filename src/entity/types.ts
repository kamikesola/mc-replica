import DATA from './entities.json'

/**
 * 生物的种类（v11）。entities.json 由 tools/vanilla/gen-entities.py 从原版导出：
 *   大小（宽、高、眼高）            EntityType 的注册代码
 *   放置类型、高度图、生成规则      SpawnPlacements 的注册代码
 *   属性（血量、速度……）            原版服务端里召唤出来读（只有我们做了的几种）
 * 主世界区块生成会放的所有动物都在里面：没做的（马、兔子……）也要知道大小和规则，它们会消耗随机数。
 * v11.1：加上我们做了的四种怪物（规则都是 monster：够暗、不是和平模式）和箭的大小。
 * v27：史莱姆（大小、属性写的是最小的那种，规则是 slime：沼泽、史莱姆区块）、女巫、末影人。
 * v29：烈焰人（规则是 any_light：不用等天黑）。
 * v30：僵尸猪灵、凋灵骷髅、岩浆怪、恶魂（除了凋灵骷髅都不看亮度，规则见 natural.ts 的 freeRule）。
 * v31：猪灵、猪灵蛮兵、疣猪兽、僵尸疣猪兽（前两种的规则 piglin：脚下不是下界疣块）。
 * v34：蠹虫（只从刷怪笼和虫蛀的石头里出来）。
 * v36：潜影贝（只在末地城里，跟着结构放）。
 * v39：马、驴、骡、狼、猫、豹猫的血量、速度、爱吃什么。
 * v40：村民、铁傀儡、僵尸村民。
 * v41：凋灵（自己不会刷，要人叫出来）。
 * v49：炽足兽（刷在岩浆面上）。
 * v51：羊驼、行商羊驼、流浪商人、雪傀儡。
 */
export interface EntityTypeInfo {
  width: number
  height: number
  eyeHeight: number
  placement: string
  heightmap: string
  rule: { kind: 'tag'; tag: string } | { kind: 'turtle' } | { kind: 'polar_bear'; biomeTag: string; tag: string } | { kind: 'monster' } | { kind: 'slime' } | { kind: 'any_light' } | { kind: 'ocelot' } | { kind: 'strider' } | { kind: 'any' } | { kind: 'ghast' } | { kind: 'zombified_piglin' } | { kind: 'piglin' } | { kind: 'unknown' }
  immune?: string[]
  /** v29：不怕火和岩浆（烈焰人） */
  fireImmune?: boolean
  attributes?: {
    max_health: number
    movement_speed: number
    step_height: number
    safe_fall_distance: number
    jump_strength: number
    gravity: number
    /** 怪物才有（v11.1）：攻击力、护甲、跟踪距离（多远能发现玩家） */
    attack_damage?: number
    armor?: number
    follow_range?: number
    attack_knockback?: number
    knockback_resistance?: number
  }
  health?: number
  /** 爱吃的东西（物品标签 pig_food……）：拿在手上它会跟着你走 */
  food?: string[]
}

export const ENTITY_TYPES = DATA.types as unknown as Record<string, EntityTypeInfo>

/** 武器 / 工具：[攻击力加成, 攻击速度加成]（原版物品组件 attribute_modifiers，主手） */
export const WEAPONS = DATA.weapons as unknown as Record<string, [number, number]>

/** 箭的大小（v11.1，骷髅射的） */
export const ARROW_SIZE = (DATA as unknown as { arrow: { width: number; height: number } }).arrow

/** 我们做了的动物（v11）：能看见、能打、会走 */
export const ANIMAL_KINDS = ['pig', 'cow', 'sheep', 'chicken', 'horse', 'donkey', 'mule', 'wolf', 'cat', 'ocelot', 'strider', 'camel', 'llama', 'trader_llama'] as const
/** 我们做了的怪物（v11.1；v27 加了史莱姆、女巫、末影人，v29 加了烈焰人；v30 加了下界的四种，v31 加了猪灵和疣猪兽）：晚上、暗处自己生成，会打玩家 */
export const MONSTER_KINDS = ['zombie', 'skeleton', 'creeper', 'spider', 'slime', 'witch', 'enderman', 'blaze', 'zombified_piglin', 'wither_skeleton', 'magma_cube', 'ghast', 'piglin', 'piglin_brute', 'hoglin', 'zoglin', 'silverfish', 'shulker', 'zombie_villager', 'wither'] as const
/** v40：村里的，不是动物也不是怪物 */
export const FOLK_KINDS = ['villager', 'iron_golem', 'wandering_trader', 'snow_golem'] as const
export const MOB_KINDS = [...ANIMAL_KINDS, ...MONSTER_KINDS, ...FOLK_KINDS] as const
export type AnimalKind = (typeof ANIMAL_KINDS)[number]
export type MonsterKind = (typeof MONSTER_KINDS)[number]
export type FolkKind = (typeof FOLK_KINDS)[number]
export type MobKind = AnimalKind | MonsterKind | FolkKind
export const isMobKind = (t: string): t is MobKind => (MOB_KINDS as readonly string[]).includes(t)
export const isAnimalKind = (t: string): t is AnimalKind => (ANIMAL_KINDS as readonly string[]).includes(t)
export const isMonsterKind = (t: string): t is MonsterKind => (MONSTER_KINDS as readonly string[]).includes(t)

/** 中文名（死亡信息、F3 用；原版 zh_cn 的 entity.minecraft.*） */
export const MOB_NAMES: Record<MobKind, string> = {
  pig: '猪',
  cow: '牛',
  sheep: '羊',
  chicken: '鸡',
  horse: '马',
  camel: '骆驼',
  llama: '羊驼',
  trader_llama: '行商羊驼',
  donkey: '驴',
  mule: '骡',
  wolf: '狼',
  cat: '猫',
  ocelot: '豹猫',
  strider: '炽足兽',
  zombie: '僵尸',
  skeleton: '骷髅',
  creeper: '苦力怕',
  spider: '蜘蛛',
  slime: '史莱姆',
  witch: '女巫',
  enderman: '末影人',
  blaze: '烈焰人',
  zombified_piglin: '僵尸猪灵',
  wither_skeleton: '凋灵骷髅',
  magma_cube: '岩浆怪',
  ghast: '恶魂',
  piglin: '猪灵',
  piglin_brute: '猪灵蛮兵',
  hoglin: '疣猪兽',
  zoglin: '僵尸疣猪兽',
  silverfish: '蠹虫',
  shulker: '潜影贝',
  zombie_villager: '僵尸村民',
  wither: '凋灵',
  villager: '村民',
  iron_golem: '铁傀儡',
  wandering_trader: '流浪商人',
  snow_golem: '雪傀儡'
}

/** 小的眼睛多高：这几种原版单独写了，别的是大的一半（v31） */
export const BABY_EYE: Partial<Record<MobKind, number>> = { zombie: 0.93, zombie_villager: 0.93, zombified_piglin: 0.97, piglin: 0.97 }

/** 手里拿着什么（v30）：打人的伤害加上它的；被玩家打死有 8.5% 的概率掉下来 */
export const HOLDING: Partial<Record<MobKind, string>> = { skeleton: 'minecraft:bow', zombified_piglin: 'minecraft:golden_sword', wither_skeleton: 'minecraft:stone_sword' }
