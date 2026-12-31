import type { BiomeData } from '../worldgen/biome/Biome'
import type { Climate } from '../../weather/precipitation'
import type { CreatureSpawner, SpawnedMob } from '../../entity/spawn'
import type { BakedModels } from '../models/bakery'
import type { PalettedData } from '../chunk/PalettedContainer'
import type { SectionMeshes } from './surface'
import type { Decoration, Proto } from './pipeline'
import type { BlockEntity } from '../../items/containers'
import type { MadeMob } from '../worldgen/structure/piece'
import type { Rot } from '../turnState'
import type { Built, StructureBoxes } from '../worldgen/structure/structures'

/**
 * 主线程 ↔ 地形 Worker 的消息格式。
 *
 * 每个方法登记 [参数, 返回值]：主线程 pool.call('chunk', {...}) 能拿到正确的返回类型，
 * Worker 里的处理函数也会被类型检查。
 */
export interface WorldInfo {
  seed: string
  settings: string
  /** 可选的 noise_settings（下拉框用） */
  allSettings: string[]
  /** 当前 noise_settings 的 router 字段（噪声图面板用） */
  routerFields: string[]
  minY: number
  height: number
  seaLevel: number
  /** 这个维度有没有天空光（v6：主世界有，下界、末地没有） */
  hasSkyLight: boolean
  /** 这个维度有没有地物（v10.2：没有时区块生成不需要“装饰”这一步） */
  features: boolean
  packs: { name: string; count: number }[]
}

export interface ChunkData {
  cx: number
  cz: number
  /** 每个 section 的方块（调色板 + 位压缩数组），从下往上 */
  sections: PalettedData[]
  /** 不压缩的方块（v6），下标 ((y - minY) * 16 + z) * 16 + x，算光照时要发给 Worker */
  blocks: Uint16Array
  /** 区块加载后要马上更新一次的流体（区块内编号，见 Chunk.index），让含水层边上的水流进洞里 */
  fluidUpdates: Int32Array
  /** 每一列草 / 树叶 / 水的颜色（v4）：[(lz*16+lx)*3 + 种类]*3 + RGB，种类 0 草 1 树叶 2 水 */
  tints: Uint8Array
  ms: number
  /** 原版存档的区块里读出来的方块实体（v10.3）：[x, y, z, 数据]；生成的区块没有 */
  blockEntities?: [number, number, number, BlockEntity][]
  /** 生成的区块里，结构、地牢放下的刷怪笼和箱子（v29） */
  made?: [number, number, number, BlockEntity][]
  /** 结构里自带的生物（v32） */
  mobs?: MadeMob[]
}

export interface Requests {
  /** 装上原版资源包烘焙好的方块模型（v7.1，主线程烘焙一次发给每个 Worker）；null = 没有资源包 */
  models: [{ models: BakedModels | null }, null]
  /**
   * 原版存档里的一个区块（v8）：压缩的 NBT → 方块。没生成完的区块返回 chunk = null（主线程改为自己生成）。
   * substituted / unknown：这个区块里换成代替品的、不认识的原版方块（名字 → 格数）
   */
  vanillaChunk: [
    { cx: number; cz: number; compression: number; data: Uint8Array },
    { chunk: ChunkData | null; substituted: Record<string, number>; unknown: Record<string, number> }
  ]
  /** 原版存档的一个区块里有哪些传送门方块（v28，区块内编号）；大多数区块看一眼调色板就知道没有 */
  vanillaPortals: [{ compression: number; data: Uint8Array }, Int32Array]
  /** 设置种子和 noise_settings，返回世界信息 */
  init: [{ seed: string; settings: string; /** v47：别的维度正开着，种子没变 */ beside?: boolean }, WorldInfo]
  /** 生成一个区块的方块（v6 起不再顺便生成网格）。v10.2 起游戏里改用下面三种任务，这个留给工具和对照用 */
  chunk: [{ cx: number; cz: number }, ChunkData]
  /** 区块生成的三种任务（v10.2，见 worker/tasks.ts）：原型 */
  proto: [{ cx: number; cz: number }, Proto]
  /** 装饰：protos 是周围 3×3 的原型（先 z 后 x），priors 是 decorationDeps 里每个区块的装饰 */
  decorate: [{ cx: number; cz: number; protos: Proto[]; priors: [number, number, Decoration][] }, Decoration]
  /** 组装：周围 3×3 的原型和装饰 → 最终区块；没有地物时 decorations 为 null */
  assemble: [{ cx: number; cz: number; protos: Proto[]; decorations: Decoration[] | null }, ChunkData]
  /**
   * 光照 + 网格（v6）：chunks 是周围 3×3 个区块的方块（先 z 后 x），返回中心区块 18×18 列的光照和每个 section 的网格。
   * greedy=false 时不合并面（对比用）。
   * v11：spawn=true 时顺便按原版放区块生成时的动物（第一次生成的区块才要，见 entity/spawn.ts）
   */
  light: [
    { chunks: Uint16Array[]; greedy: boolean; cx: number; cz: number; spawn?: boolean; /** false：没有画面，只要光照（v43） */ mesh?: boolean },
    { light: Uint8Array; meshes: SectionMeshes[]; changes: Int32Array; ms: number; spawns?: SpawnedMob[] }
  ]
  /** 天空和雾的颜色（v6）：玩家所在位置周围的生物群系 sky_color / fog_color 按原版 CubicSampler 平均 */
  skyColors: [{ x: number; y: number; z: number }, { sky: [number, number, number]; fog: [number, number, number]; /** v37：站在哪个群系（环境音） */ biome: string }]
  /**
   * 一个区块里每个 4×4×4 小格的群系会刷哪些怪物（v11.1，晚上刷怪用）：lists 是去重后的刷怪表，
   * cells[(qy × 4 + qz) × 4 + qx] 是 lists 的下标（qy 从世界最低处数）
   */
  monsterSpawners: [{ cx: number; cz: number }, { lists: CreatureSpawner[][]; cells: Uint8Array; slimy: boolean[]; costs: (BiomeData['spawnCosts'])[]; fortress?: StructureBoxes & { monsters: CreatureSpawner[] } }]
  /** 主岛的折跃门通到哪（v35，见 worker/gateway.ts）；cells 四个一组：x, y, z, 状态 */
  gateway: [{ at: [number, number, number] }, { door: [number, number, number]; cells: Int32Array }]
  /** 离 (x, z) 最近的结构（v29，/locate）；id 不写就是随便哪种，这个维度没有返回 null */
  locate: [{ x: number; z: number; id?: string }, { id: string; x: number; z: number } | null]
  /**
   * 一个区块每一列地面是什么群系、什么气候（v20，下雨还是下雪）：heights 是每一列的地面高度（lz × 16 + lx），
   * cells 同样的下标，值是 list 的下标
   */
  climate: [{ cx: number; cz: number; heights: Int16Array }, { list: Climate[]; cells: Uint8Array }]
  /** 凭空造一座结构、放一块模板（v32，/place）；没有这个名字返回 null */
  build: [{ kind: 'structure' | 'template'; id: string; x: number; y: number; z: number; rot: Rot }, Built | null]
  /** F3 调试屏的 NoiseRouter 一行 */
  f3: [{ x: number; y: number; z: number }, { line: string; biome: string }]
  /** 噪声图面板：以 (cx, cz) 为中心采一张 size×size 的俯视图 */
  slice: [{ field: string; cx: number; cy: number; cz: number; size: number; step: number }, { values: Float32Array; min: number; max: number }]
}

export type Method = keyof Requests
export type Params<M extends Method> = Requests[M][0]
export type Result<M extends Method> = Requests[M][1]

export interface RequestMessage<M extends Method = Method> {
  id: number
  method: M
  params: Params<M>
  /** 哪一间的（v47）；不写是第一间 */
  room?: number
}

export type ResponseMessage = { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string }
