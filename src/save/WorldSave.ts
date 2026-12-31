import type { RideSave } from '../entity/fleet'
import type { MobSave } from '../entity/mob'
import type { VitalsSave } from '../player/vitals'
import type { XpSave } from '../player/xp'
import { fullStateName } from '../terrain/blocks'
import { readLevelDat, regionDir } from './anvil'
import { BlockMapper } from './blockMap'
import type { ChunkEdits, PlayerSave, SaveStore, WorldMeta } from './store'
import type { BlockEntity } from '../items/containers'
import { chunkKeyIn, type Dimension, dimensionOf, pickChunks, settingsOf } from './dimension'

/** 从存档里读出来的一个维度 */
export interface Opened {
  edits: Map<string, Map<number, number>>
  blockEntities: Map<string, [number, BlockEntity][]>
  entities: Map<string, MobSave[]>
  strays: Map<string, MobSave[]>
  carts: Map<string, RideSave[]>
}

/** 存的时候跟着区块一起写的世界信息 */
export type SavedState = { player: PlayerSave | null; dayTime: number; daylightCycle: boolean } & Partial<Pick<WorldMeta, 'dimension' | 'mode' | 'inventory' | 'difficulty' | 'weather' | 'rules' | 'travelers' | 'dragons' | 'frames' | 'caravan' | 'people' | 'absent'>>

/** 一个开着的维度里要存的东西 */
export interface Part {
  world: WorldSave
  edits: Map<string, Map<number, number>>
  blockEntities?: { save(key: string): [number, BlockEntity][] | undefined }
  entities?: { save(key: string): MobSave[] | undefined; strays?(key: string): MobSave[] | undefined; saveCarts?(key: string): RideSave[] | undefined; dirtyKeys(): string[] }
}

/**
 * 一个打开着的世界（v8）：从存储里读出玩家改过的方块，玩的时候记下哪些区块改了，定时存回去。
 *
 * 存的只是“改动”：区块 key → (区块内下标 → 状态)，和 Terrain.edits 是同一个东西。
 * 生成的世界：没改过的区块每次按种子重新生成（和原版的结果一样，所以不用存）。
 * 原版存档：区域文件整个存在 files 表里，没改过的区块从区域文件读，区域文件里没有的按存档的种子生成。
 */
export class WorldSave {
  /** 自上次保存以来改过的区块 */
  readonly dirty = new Set<string>()
  /** 区域文件（解析过的路径 → 内容；null = 没有这个文件），按需从存储里读 */
  private readonly regions = new Map<string, Promise<Uint8Array | null>>()

  private constructor(
    readonly store: SaveStore,
    /** 世界信息、正在存的那一次；几个维度一起开着的时候是同一份（v47） */
    private readonly book: { meta: WorldMeta; saving: Promise<void> | null },
    /** 这一个管的是哪个维度 */
    private dim: Dimension = book.meta.dimension ?? dimensionOf(book.meta.settings)
  ) {}
  get meta(): WorldMeta {
    return this.book.meta
  }
  set meta(m: WorldMeta) {
    this.book.meta = m
  }
  /** 同一个存档的另一个维度，和这个一起开着（v47） */
  async beside(dim: Dimension): Promise<{ world: WorldSave } & Opened> {
    const world = new WorldSave(this.store, this.book, dim)
    return { world, ...(await world.read()) }
  }

  /** 打开世界，返回它和玩家改过的方块（交给 Terrain.edits）、方块实体（v10.3，交给 Terrain.blockEntities） */
  static async open(store: SaveStore, id: string): Promise<({ world: WorldSave } & Opened) | null> {
    const meta = await store.getWorld(id)
    if (!meta) return null
    const world = new WorldSave(store, { meta, saving: null })
    const opened = await world.read()
    meta.lastPlayed = Date.now()
    await store.putWorld(meta)
    return { world, ...opened }
  }

  /** 管的是哪个维度；只开着一个的时候就是玩家在的那个（v28） */
  get dimension(): Dimension {
    return this.dim
  }

  /** 这个维度用的 noise_settings */
  get settings(): string {
    return settingsOf(this.meta.settings, this.dimension)
  }

  /**
   * 换到另一个维度（v28），返回那边的东西。之前要先 save 完（dirty 是旧维度的）。
   * 这里不写存储：下一次 save 才把新维度和新位置一起写进去，中途关掉页面的话还在原来那边
   */
  async enter(dim: Dimension): Promise<Opened> {
    const [from, was] = [this.meta.dimension, this.dim]
    this.meta = { ...this.meta, dimension: dim }
    this.dim = dim
    try {
      const opened = await this.read()
      this.dirty.clear()
      this.regions.clear()
      return opened
    } catch (e) {
      this.meta = { ...this.meta, dimension: from }
      this.dim = was
      throw e
    }
  }

  /** 读出现在这个维度改过的区块 */
  private async read(): Promise<Opened> {
    const raw = pickChunks(await this.store.getChunks(this.meta.id), this.meta.settings, this.dimension)
    const mapper = new BlockMapper()
    const edits = new Map<string, Map<number, number>>()
    const blockEntities = new Map<string, [number, BlockEntity][]>()
    const entities = new Map<string, MobSave[]>()
    const strays = new Map<string, MobSave[]>()
    const carts = new Map<string, RideSave[]>()
    for (const [key, e] of raw) {
      edits.set(key, decodeEdits(e, mapper))
      if (e.blockEntities) blockEntities.set(key, e.blockEntities)
      if (e.entities) entities.set(key, e.entities)
      if (e.strays?.length) strays.set(key, e.strays)
      if (e.carts?.length) carts.set(key, e.carts)
    }
    return { edits, blockEntities, entities, strays, carts }
  }

  /** 新建一个生成的世界（不存在才建） */
  static async ensure(store: SaveStore, init: { id: string; name: string; seed: string; settings: string }): Promise<WorldMeta> {
    const old = await store.getWorld(init.id)
    if (old) return old
    const now = Date.now()
    const meta: WorldMeta = { ...init, created: now, lastPlayed: now, source: 'generated', player: null, dayTime: 0, daylightCycle: true }
    await store.putWorld(meta)
    return meta
  }

  /**
   * 导入原版存档：files 是存档目录里的文件（路径相对于存档目录，比如 "region/r.0.0.mca"）。
   * 只存 level.dat 和三个维度的区域文件，别的（玩家数据、实体、POI……）用不上
   */
  static async importVanilla(store: SaveStore, files: { path: string; data: ArrayBuffer }[], settings = 'minecraft:overworld'): Promise<WorldMeta> {
    const level = files.find((f) => f.path === 'level.dat')
    if (!level) throw new Error('没有找到 level.dat：请选择存档目录（里面有 level.dat 和 region 文件夹的那一层）')
    const info = await readLevelDat(new Uint8Array(level.data))
    const id = `vanilla-${Date.now().toString(36)}`
    const keep = files.filter((f) => /^(region|DIM-1\/region|DIM1\/region)\/r\.-?\d+\.-?\d+\.mca$/.test(f.path))
    if (keep.length === 0) throw new Error('存档里没有区域文件（region/*.mca）')
    for (const f of keep) await store.putFile(id, f.path, f.data)
    const p = info.player
    const now = Date.now()
    const meta: WorldMeta = {
      id,
      name: info.name || '原版存档',
      seed: info.seed.toString(),
      settings: p && /nether/.test(p.dimension) ? 'minecraft:nether' : p && /end/.test(p.dimension) ? 'minecraft:end' : settings,
      created: now,
      lastPlayed: now,
      source: 'vanilla',
      player: p ? vanillaPlayer(p) : null,
      dayTime: info.dayTime % 24000,
      daylightCycle: true,
      weather: info.weather,
      rules: info.rules,
      ...(info.dragon ? { dragons: { fight: info.dragon } } : {}),
      difficulty: (['peaceful', 'easy', 'normal', 'hard'] as const)[info.difficulty] ?? 'normal',
      vanilla: { spawn: info.spawn, dataVersion: info.dataVersion, substituted: {}, unknown: {} }
    }
    await store.putWorld(meta)
    return meta
  }

  /** 原版存档：区块 (cx, cz) 所在的区域文件（当前维度），没有返回 null */
  region(cx: number, cz: number): Promise<Uint8Array | null> {
    const path = `${regionDir(this.settings)}/r.${cx >> 5}.${cz >> 5}.mca`
    let r = this.regions.get(path)
    if (!r) {
      r = this.store.getFile(this.meta.id, path).then((b) => (b ? new Uint8Array(b) : null))
      this.regions.set(path, r)
    }
    return r
  }

  /**
   * 把改过的区块和世界信息存回去。同一时间只存一次：上一次还没存完时，等它存完再存这一次
   * （不能直接返回上一次的 Promise —— 那一次存的是旧的玩家位置，这期间改的方块也不在里面）。
   * more：一起开着的别的维度（v47），和这个一次存完
   */
  async save(edits: Part['edits'], state: SavedState | (() => SavedState), blockEntities?: Part['blockEntities'], entities?: Part['entities'], more: readonly Part[] = []): Promise<void> {
    while (this.book.saving) await this.book.saving.catch(() => {})
    const chunks = new Map<string, ChunkEdits>()
    const parts: Part[] = [{ world: this, edits, blockEntities, entities }, ...more]
    const taken = parts.map((p) => [p.world, p.world.collect(p, chunks)] as const)
    this.meta = { ...this.meta, ...(typeof state === 'function' ? state() : state), lastPlayed: Date.now() }
    this.book.saving = (async () => {
      try {
        if (chunks.size) await this.store.putChunks(this.meta.id, chunks)
        await this.store.putWorld(this.meta)
      } catch (e) {
        for (const [w, keys] of taken) for (const k of keys) w.dirty.add(k) // 没存上，下次再试
        throw e
      } finally {
        this.book.saving = null
      }
    })()
    return this.book.saving
  }

  /** 这个维度里改过的区块，装进 out；返回是哪几个 */
  private collect({ edits, blockEntities, entities }: Part, out: Map<string, ChunkEdits>): string[] {
    for (const k of entities?.dirtyKeys() ?? []) this.dirty.add(k) // v11：动物进出过的区块也要存
    const keys = [...this.dirty]
    this.dirty.clear()
    for (const k of keys) {
      const e = edits.get(k)
      // v10.3：方块实体按区块一起存（存的是这一刻的副本，熔炉接着烧不影响这次保存）
      const be = blockEntities?.save(k)
      const en = entities?.save(k)
      // 只要动物那边认得这个区块，en 和 st 总有一个（哪怕是空的），所以车开走了以后旧的也会被盖掉
      const st = entities?.strays?.(k)
      const ca = entities?.saveCarts?.(k)
      if (e || be || en || st || ca?.length) out.set(chunkKeyIn(this.meta.settings, this.dimension, k), { ...(e ? encodeEdits(e) : { palette: [], entries: new Int32Array(0) }), ...(be ? { blockEntities: be } : {}), ...(en ? { entities: en } : {}), ...(st ? { strays: st } : {}), ...(ca?.length ? { carts: ca } : {}) })
    }
    return keys
  }
}

/** 区块内的改动 → 调色板格式 */
export function encodeEdits(e: Map<number, number>): ChunkEdits {
  const palette: string[] = []
  const index = new Map<number, number>()
  const entries = new Int32Array(e.size * 2)
  let n = 0
  for (const [i, s] of e) {
    let p = index.get(s)
    if (p === undefined) {
      p = palette.length
      palette.push(fullStateName(s))
      index.set(s, p)
    }
    entries[n++] = i
    entries[n++] = p
  }
  return { palette, entries }
}

export function decodeEdits(c: ChunkEdits, mapper = new BlockMapper()): Map<number, number> {
  const states = c.palette.map((p) => mapper.map(p))
  const out = new Map<number, number>()
  for (let k = 0; k < c.entries.length; k += 2) out.set(c.entries[k], states[c.entries[k + 1]])
  return out
}

/**
 * 原版玩家的朝向 → 我们的：原版 yaw 0 朝南（+z）、顺时针增加，pitch 正数往下看（都是角度）；
 * 我们的 yaw 0 朝北（-z）、逆时针增加，pitch 正数往上看（弧度）
 */
export function vanillaPlayer(p: { x: number; y: number; z: number; yaw: number; pitch: number; flying: boolean; vitals?: VitalsSave; xp?: XpSave }): PlayerSave {
  const out: PlayerSave = { x: p.x, y: p.y, z: p.z, yaw: Math.PI - (p.yaw * Math.PI) / 180, pitch: (-p.pitch * Math.PI) / 180, flying: p.flying }
  if (p.vitals) out.vitals = p.vitals
  if (p.xp) out.xp = p.xp
  return out
}
