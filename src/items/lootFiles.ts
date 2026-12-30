import { offerLoot } from './lootLoader'

/**
 * 数据包里的战利品表文件（v42 从 lootLoader.ts 里分出来）：只有打包的时候才知道有哪些，所以只有浏览器里的游戏引进这个文件。
 * lootLoader.ts 自己不碰 import.meta，世界（control/realm.ts）在 node 里也能跑起来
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

offerLoot(files)
