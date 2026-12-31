import type { RideSave } from '../entity/fleet'
import type { MobSave } from '../entity/mob'
import type { VitalsSave } from '../player/vitals'
import type { XpSave } from '../player/xp'
import type { WeatherSave } from '../weather/cycle'
import type { Dimension } from '../sky/formulas'
import type { Traveler } from '../control/travel'
import type { DragonsSave } from '../control/dragons'
import type { FramesSave } from '../control/frames'
import type { CaravanSave } from '../village/caravan'
/**
 * 存档的存储（v8）：浏览器里是 IndexedDB，测试里是内存。
 *
 * 三张表：
 *   worlds   每个世界一条：名字、种子、维度、玩家、时间……（WorldMeta）
 *   chunks   玩家改过的区块：键 "世界id|cx,cz"（v28：不是老家的维度前面加名字，"世界id|nether:cx,cz"），值是这个区块里改过的方块（ChunkEdits）
 *   files    导入的原版存档的文件：键 "世界id|region/r.0.0.mca"，值是文件内容（ArrayBuffer）
 *
 * 只存“和生成结果不一样的地方”，所以一个刚建好的世界几乎不占空间；原版存档要把区域文件整个存进来。
 */
import type { BlockEntity } from '../items/containers'
import type { Inventory } from '../items/inventory'
import type { ItemStack } from '../items/items'

export interface PlayerSave {
  x: number
  y: number
  z: number
  /** 我们的朝向（弧度，three.js 的 Euler YXZ） */
  yaw: number
  pitch: number
  flying: boolean
  /** 生命值、饥饿、氧气、效果（v10.4） */
  vitals?: VitalsSave
  /** 经验（v18） */
  xp?: XpSave
  /** 附魔台的种子（v19） */
  enchantSeed?: number
  /** 重生点（v13，床头的位置） */
  spawn?: RespawnPoint
  /** 存档时正在睡的床（v13，床头的位置）：进游戏时从这张床上起来 */
  sleeping?: [number, number, number]
  /** 刚从传送门过来（v28，原版 PortalCooldown）：站在门里退出再进，不会又被送回去 */
  portalCooldown?: number
  /** 坐在矿车上（v25）：进游戏时坐回最近的那辆 */
  riding?: boolean
  /** v36：正张着鞘翅；末影箱里的东西 */
  gliding?: boolean
  enderChest?: (ItemStack | null)[]
}

/** 不坐在键盘前的一个人（v42，见 control/puppet.ts）：名字就是他的 id */
export interface SavedPerson {
  name: string
  dimension: Dimension
  mode: 'creative' | 'survival'
  inventory: ReturnType<Inventory['toJSON']>
  at: PlayerSave
}

/** 重生点（v13，原版 respawnPosition + respawnAngle）：床头那一格，设的时候人脸朝哪（原版角度） */
export interface RespawnPoint {
  x: number
  y: number
  z: number
  angle: number
}

export interface WorldMeta {
  id: string
  name: string
  seed: string
  /** 建存档时的 noise_settings（老家的维度） */
  settings: string
  /** 玩家现在在哪个维度（v28；没有就是老家，见 dimension.ts） */
  dimension?: Dimension
  /** 走进传送门、等着在那边出来的生物（v28，见 control/travel.ts） */
  travelers?: Traveler[]
  /** 末影龙的战斗、末影水晶（v35，见 control/dragons.ts）；没有就是还没去过末地 */
  dragons?: DragonsSave
  /** 展示框（v36，见 control/frames.ts） */
  frames?: FramesSave
  /** 流浪商人下次什么时候来（v51，见 village/caravan.ts） */
  caravan?: CaravanSave
  /** 别的人（v42）；没有就是只有自己 */
  people?: SavedPerson[]
  /** 来做过客的人（v43）：不在的时候东西替他们留着 */
  absent?: SavedPerson[]
  created: number
  lastPlayed: number
  /** generated：我们自己生成的；vanilla：导入的原版存档（没存的区块按它的种子生成） */
  source: 'generated' | 'vanilla'
  player: PlayerSave | null
  dayTime: number
  daylightCycle: boolean
  /** 游戏模式、背包（v10；旧存档没有，按创造模式、默认物品栏） */
  mode?: 'creative' | 'survival'
  inventory?: ({ item: string; count: number } | null)[]
  /** 难度（v10.4；旧存档没有，按普通） */
  difficulty?: 'peaceful' | 'easy' | 'normal' | 'hard'
  /** 天气（v20；旧存档没有，按晴天、下一 tick 抽时间）和几个游戏规则 */
  weather?: WeatherSave
  rules?: { weatherCycle: boolean; fireTick: boolean; snowLayers: number; mobGriefing?: boolean; mobSpawning?: boolean; sleepers?: number; traders?: boolean; portalDelay?: { survival: number; creative: number } }
  /** 导入的原版存档：level.dat 里的出生点、数据版本、导入时换掉的方块 */
  vanilla?: { spawn: { x: number; y: number; z: number }; dataVersion: number; substituted: Record<string, number>; unknown: Record<string, number> }
}

/**
 * 一个区块里改过的方块，用调色板存（和原版一样）：状态写成字符串（"minecraft:oak_log[axis=x]"），
 * 这样以后状态编号变了，旧存档也能读
 */
export interface ChunkEdits {
  palette: string[]
  /** [区块内下标, 调色板下标, 区块内下标, 调色板下标, ...]，下标见 Chunk.index */
  entries: Int32Array
  /**
   * 方块实体（v10.3）：[区块内下标, 数据]。有这个字段（哪怕是空数组）就以它为准；
   * 没有的（v10.3 以前的存档、原版存档里没改过的区块）不覆盖原版存档里的
   */
  blockEntities?: [number, BlockEntity][]
  /**
   * 动物（v11）：这个区块里的动物。有这个字段（哪怕是空数组）就说明区块生成时放过动物了，以后不再放
   */
  entities?: MobSave[]
  /**
   * 走进来的生物（v18）：区块还没放过动物（还没点亮，或者是导入的原版存档，那里不放），但里面有生物。
   * 单独存，不能算进 entities，不然这个区块以后就不放动物了
   */
  strays?: MobSave[]
  /** 矿车（v25） */
  carts?: RideSave[]
}

export interface SaveStore {
  listWorlds(): Promise<WorldMeta[]>
  getWorld(id: string): Promise<WorldMeta | undefined>
  putWorld(w: WorldMeta): Promise<void>
  /** 删除世界和它的区块、文件 */
  deleteWorld(id: string): Promise<void>
  getChunks(world: string): Promise<Map<string, ChunkEdits>>
  putChunks(world: string, chunks: Map<string, ChunkEdits>): Promise<void>
  getFile(world: string, path: string): Promise<ArrayBuffer | undefined>
  putFile(world: string, path: string, data: ArrayBuffer): Promise<void>
  listFiles(world: string): Promise<string[]>
}

/** 测试用 */
export class MemoryStore implements SaveStore {
  worlds = new Map<string, WorldMeta>()
  chunks = new Map<string, ChunkEdits>()
  files = new Map<string, ArrayBuffer>()
  async listWorlds() {
    return [...this.worlds.values()].map((w) => structuredClone(w))
  }
  async getWorld(id: string) {
    const w = this.worlds.get(id)
    return w && structuredClone(w)
  }
  async putWorld(w: WorldMeta) {
    this.worlds.set(w.id, structuredClone(w))
  }
  async deleteWorld(id: string) {
    this.worlds.delete(id)
    for (const m of [this.chunks, this.files]) for (const k of [...m.keys()]) if (k.startsWith(id + '|')) m.delete(k)
  }
  async getChunks(world: string) {
    const out = new Map<string, ChunkEdits>()
    for (const [k, v] of this.chunks) if (k.startsWith(world + '|')) out.set(k.slice(world.length + 1), structuredClone(v))
    return out
  }
  async putChunks(world: string, chunks: Map<string, ChunkEdits>) {
    for (const [k, v] of chunks) this.chunks.set(`${world}|${k}`, structuredClone(v))
  }
  async getFile(world: string, path: string) {
    return this.files.get(`${world}|${path}`)
  }
  async putFile(world: string, path: string, data: ArrayBuffer) {
    this.files.set(`${world}|${path}`, data)
  }
  async listFiles(world: string) {
    return [...this.files.keys()].filter((k) => k.startsWith(world + '|')).map((k) => k.slice(world.length + 1))
  }
}

/** IndexedDB 版 */
export class IdbStore implements SaveStore {
  private db: Promise<IDBDatabase>

  constructor(name = 'mc-replica') {
    this.db = new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        db.createObjectStore('worlds', { keyPath: 'id' })
        db.createObjectStore('chunks')
        db.createObjectStore('files')
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }

  /** 在一个事务里做事，事务完成后 resolve */
  private async tx<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => Promise<T> | T): Promise<T> {
    const db = await this.db
    const t = db.transaction(stores, mode)
    const done = new Promise<void>((resolve, reject) => {
      t.oncomplete = () => resolve()
      t.onerror = () => reject(t.error)
      t.onabort = () => reject(t.error)
    })
    const r = await fn(t)
    await done
    return r
  }

  private static req<T>(r: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
  }

  /** 键在 "世界id|" 开头的范围 */
  private static range(world: string) {
    return IDBKeyRange.bound(world + '|', world + '|￿')
  }

  listWorlds() {
    return this.tx(['worlds'], 'readonly', (t) => IdbStore.req(t.objectStore('worlds').getAll() as IDBRequest<WorldMeta[]>))
  }
  getWorld(id: string) {
    return this.tx(['worlds'], 'readonly', (t) => IdbStore.req(t.objectStore('worlds').get(id) as IDBRequest<WorldMeta | undefined>))
  }
  putWorld(w: WorldMeta) {
    return this.tx(['worlds'], 'readwrite', (t) => void t.objectStore('worlds').put(w))
  }
  deleteWorld(id: string) {
    return this.tx(['worlds', 'chunks', 'files'], 'readwrite', (t) => {
      t.objectStore('worlds').delete(id)
      t.objectStore('chunks').delete(IdbStore.range(id))
      t.objectStore('files').delete(IdbStore.range(id))
    })
  }
  getChunks(world: string) {
    return this.tx(['chunks'], 'readonly', async (t) => {
      const s = t.objectStore('chunks')
      const [keys, values] = await Promise.all([IdbStore.req(s.getAllKeys(IdbStore.range(world))), IdbStore.req(s.getAll(IdbStore.range(world)))])
      const out = new Map<string, ChunkEdits>()
      keys.forEach((k, i) => out.set(String(k).slice(world.length + 1), values[i] as ChunkEdits))
      return out
    })
  }
  putChunks(world: string, chunks: Map<string, ChunkEdits>) {
    return this.tx(['chunks'], 'readwrite', (t) => {
      const s = t.objectStore('chunks')
      for (const [k, v] of chunks) s.put(v, `${world}|${k}`)
    })
  }
  getFile(world: string, path: string) {
    return this.tx(['files'], 'readonly', (t) => IdbStore.req(t.objectStore('files').get(`${world}|${path}`) as IDBRequest<ArrayBuffer | undefined>))
  }
  putFile(world: string, path: string, data: ArrayBuffer) {
    return this.tx(['files'], 'readwrite', (t) => void t.objectStore('files').put(data, `${world}|${path}`))
  }
  listFiles(world: string) {
    return this.tx(['files'], 'readonly', async (t) => (await IdbStore.req(t.objectStore('files').getAllKeys(IdbStore.range(world)))).map((k) => String(k).slice(world.length + 1)))
  }
}
