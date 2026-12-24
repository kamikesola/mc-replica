import { LootTables } from './loot'
import { modData } from '../mod/content'
import FISHING from './fishingLoot.json'
import CHESTS from './chestLoot.json'

/**
 * 读方块的战利品表（v10，主线程，按需）。放在数据包里，和世界生成数据一样（见 datapacks/README.md）：
 *   datapacks/vanilla/loot_table/blocks/*.json              （从 jar 的 data/minecraft/ 里拷出来）
 *   datapacks/vanilla/data/minecraft/loot_table/blocks/*.json（标准数据包结构）
 * 没有这些文件时，挖掉的方块掉它自己（Control 里处理）。
 */
const files: Record<string, () => Promise<unknown>> =
  import.meta.env.MODE === 'public'
    ? {}
    : {
        ...import.meta.glob('/datapacks/*/loot_table/blocks/*.json', { import: 'default' }),
        ...import.meta.glob('/datapacks/*/data/minecraft/loot_table/blocks/*.json', { import: 'default' }),
        // v11：生物死了掉什么、剪羊毛掉什么（羊按颜色有子表：entities/sheep/white……）
        ...import.meta.glob('/datapacks/*/loot_table/{entities,shearing}/**/*.json', { import: 'default' }),
        ...import.meta.glob('/datapacks/*/data/minecraft/loot_table/{entities,shearing}/**/*.json', { import: 'default' })
      }

/** "minecraft:blocks/stone"、"minecraft:entities/sheep/white" → 加载函数 */
const byName = new Map<string, () => Promise<unknown>>()
for (const [path, load] of Object.entries(files)) byName.set(`minecraft:${path.split('/loot_table/')[1].replace('.json', '')}`, load)
// v14：mod 的战利品表（data/<命名空间>/loot_table/…，已经读进来了），名字是 <命名空间>:blocks/…；也能覆盖原版的表
for (const [id, json] of modData('loot_table')) byName.set(id, () => Promise.resolve(json))

/** v31：和猪灵换东西的表；自己带了一份 */
export const BARTER = 'minecraft:gameplay/piglin_bartering'

const tables = new Map<string, Record<string, unknown>>()
export const lootTables = new LootTables(tables)

// v29：箱子一打开就要摇，来不及等：自己带的先放好，数据包、mod 的开始读
for (const [name, t] of Object.entries(CHESTS)) if (!byName.has(name)) tables.set(name, t as Record<string, unknown>)
for (const name of byName.keys()) if (name.includes(':chests/') || name === BARTER) void loadLootTable(name)

/** 有没有战利品表可用 */
export const hasLootTables = () => byName.size > 0

/** 确保这张表读进来了（第一次挖某种方块时读）；v11：表里引用的别的表也一起读 */
export async function loadLootTable(name: string): Promise<void> {
  if (tables.has(name)) return
  // v21：钓鱼的表自己带了一份，数据包、mod 里有就用它们的
  const own = (FISHING as Record<string, unknown>)[name]
  const load = byName.get(name) ?? (own ? () => Promise.resolve(own) : undefined)
  if (!load) return
  const t = (await load()) as Record<string, unknown>
  tables.set(name, t)
  // 引用别的表的条目：{"type": "minecraft:loot_table", "value": "minecraft:entities/sheep/white"}（value 是字符串的只有这种）
  const refs = [...JSON.stringify(t).matchAll(/"value":"([a-z0-9_.-]+:[\w/]+)"/g)].map((m) => m[1])
  await Promise.all(refs.map((r) => loadLootTable(r)))
}
