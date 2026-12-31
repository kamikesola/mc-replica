/**
 * 地形的重活（v14 起叫 worker.ts，v43 从里面分出来）：收一条请求，算出结果。
 *
 * 为什么不在主线程做：原版主世界一个区块要算 10 万个方块的密度，会卡掉好几帧。
 * 谁来跑、数据包从哪读，这里不管：浏览器里是 Web Worker（worker.ts），node 里是线程（server/thread.ts）。
 */
import type { BiomeData } from '../worldgen/biome/Biome'
import { type NoiseSettingsInfo, Worldgen } from '../worldgen'
import { peaksAndValleys } from '../worldgen/density/peaksAndValleys'
import type { Method, Params, Requests, RequestMessage, ResponseMessage, Result } from './protocol'
import { spawnForChunk, type CreatureSpawner, type SpawnedMob, type SpawnLevel } from '../../entity/spawn'
import { LP } from '../light/LightEngine'
import { BlockType } from '../blocks'
import { chunkFromBlocks, chunkSource, generateChunk, meshChunk } from './surface'
import { assembleTask, decorateTask, decorationBuffers, protoBuffers, protoTask } from './tasks'
import { chunkNbt, decodeChunk, portalCells } from '../../save/anvil'
import { BlockMapper } from '../../save/blockMap'
import { linkGateway } from './gateway'
import { structureBoxes } from '../worldgen/structure/structures'
import { settleFences, settleLeaves } from '../worldgen/feature/settle'
import { gaussianSampleRgb } from '../../sky/formulas'
import { setModels } from '../models'
import type { Climate } from '../../weather/precipitation'
import CLIMATES from '../../weather/climates.json'

/**
 * 一起开着的几个维度（v47）：每个 Ground 有自己的一间（worker/crew.ts 的 room），请求里写着是哪一间的。
 * 种子是同一个，噪声、群系按 noise_settings 分开缓存，所以共用一份 Worldgen
 */
const rooms = new Map<number, { settingsId: string; settings: NoiseSettingsInfo }>()
let settingsId = ''
/** 维度有没有天空光：noise_settings 是下界、末地的没有（原版 dimension_type 的 has_skylight） */
const hasSkyLight = (id: string) => !/nether|end/.test(id)
let settings: NoiseSettingsInfo | null = null

/** 群系的气候：有原版数据包用它的，没有的查 climates.json 里的数 */
function climateOf(wg: Worldgen, id: string): Climate {
  const known = wg.registry.biome.has(id) ? undefined : (CLIMATES as unknown as Record<string, [number, boolean, 'none' | 'frozen']>)[id.replace('minecraft:', '')]
  if (known) return { id, temperature: known[0], precipitation: known[1], temperatureModifier: known[2] }
  const { temperature, temperatureModifier, precipitation } = wg.biome(id)
  return { id, temperature, temperatureModifier, precipitation }
}

type Handler<M extends Method> = (wg: Worldgen, p: Params<M>) => [Result<M>, Transferable[]] | Promise<[Result<M>, Transferable[]]>

const handlers: { [M in Method]: Handler<M> } = {
  models(_wg, p) {
    setModels(p.models)
    return [null, []]
  },

  init(wg, p) {
    // 别的维度正开着、种子又一样：它们缓存的还有用，不重来
    const seed = rooms.size && p.beside ? wg.seed : wg.setSeed(p.seed)
    const all = [...wg.settings.keys()]
    // 指定的不存在时：有原版主世界就用原版，否则用 demo 的简化地形
    // v28：下界也一样，没有原版的就用简化的；v34：末地也是
    const spare = /nether/.test(p.settings) ? ['minecraft:nether', 'demo:nether_lite'] : /end/.test(p.settings) ? ['minecraft:end', 'demo:end_lite'] : ['minecraft:overworld', 'demo:overworld_lite']
    settingsId = all.includes(p.settings) ? p.settings : (spare.find((id) => all.includes(id)) ?? all[0])
    settings = wg.getSettings(settingsId)
    return [
      {
        seed: seed.toString(),
        settings: settingsId,
        allSettings: all,
        routerFields: Object.keys(settings.router),
        minY: settings.minY,
        height: settings.worldHeight,
        seaLevel: settings.seaLevel,
        hasSkyLight: hasSkyLight(settingsId),
        features: chunkSource(wg, settingsId, settings).hasFeatures,
        packs: wg.packs
      },
      []
    ]
  },

  async vanillaChunk(_wg, p) {
    if (!settings) throw new Error('还没有 init')
    const [id, s] = [settingsId, settings]
    const mapper = new BlockMapper()
    const d = decodeChunk(await chunkNbt(p.compression, p.data), s.minY, s.worldHeight, mapper)
    if (!d.full) return [{ chunk: null, substituted: {}, unknown: {} }, []]
    const chunk = { ...chunkFromBlocks(_wg, id, s, p.cx, p.cz, d.blocks), blockEntities: d.blockEntities }
    const buffers: ArrayBufferLike[] = [chunk.tints.buffer, chunk.blocks.buffer]
    for (const s of chunk.sections) if (s.data) buffers.push(s.data.buffer)
    return [{ chunk, substituted: Object.fromEntries(mapper.substituted), unknown: Object.fromEntries(mapper.unknown) }, buffers as Transferable[]]
  },

  async vanillaPortals(_wg, p) {
    if (!settings) throw new Error('还没有 init')
    const { minY, worldHeight } = settings
    const list = portalCells(await chunkNbt(p.compression, p.data), minY, worldHeight)
    return [list, [list.buffer]]
  },

  chunk(wg, p) {
    if (!settings) throw new Error('还没有 init')
    const r = generateChunk(wg, settingsId, settings, p.cx, p.cz, { mesh: false })
    // 所有数组的底层内存直接“转移”给主线程，不复制
    const buffers: ArrayBufferLike[] = [r.fluidUpdates.buffer, r.tints.buffer, r.blocks.buffer]
    for (const s of r.sections) if (s.data) buffers.push(s.data.buffer)
    const { meshes: _, ...data } = r
    return [data, buffers as Transferable[]]
  },

  // ---- v10.2：区块生成的三种任务（主线程 terrain/generator.ts 调度，每样只算一次）
  proto(wg, p) {
    if (!settings) throw new Error('还没有 init')
    const r = protoTask(wg, settingsId, settings, p.cx, p.cz)
    return [r, protoBuffers(r) as Transferable[]]
  },

  decorate(wg, p) {
    if (!settings) throw new Error('还没有 init')
    const r = decorateTask(wg, settingsId, settings, p.cx, p.cz, p.protos, p.priors)
    return [r, decorationBuffers(r) as Transferable[]]
  },

  assemble(wg, p) {
    if (!settings) throw new Error('还没有 init')
    const r = assembleTask(wg, settingsId, settings, p.cx, p.cz, p.protos, p.decorations)
    const buffers: ArrayBufferLike[] = [r.fluidUpdates.buffer, r.tints.buffer, r.blocks.buffer]
    for (const s of r.sections) if (s.data) buffers.push(s.data.buffer)
    return [r, buffers as Transferable[]]
  },

  light(_wg, p) {
    if (!settings) throw new Error('还没有 init')
    const t0 = performance.now()
    // v7：先“落定”（树叶的 distance，见 settle.ts），改了哪些格子要告诉主线程
    const before = p.chunks[4].slice()
    settleLeaves(p.chunks, settings.worldHeight)
    settleFences(p.chunks, settings.worldHeight)
    const changes: number[] = []
    for (let i = 0; i < before.length; i++) if (before[i] !== p.chunks[4][i]) changes.push(i, p.chunks[4][i])
    const r: Requests['light'][1] = { ...meshChunk(p.chunks, settings.worldHeight, hasSkyLight(settingsId), { greedy: p.greedy, none: p.mesh === false }, [p.cx * 16, settings.minY, p.cz * 16]), changes: Int32Array.from(changes), ms: 0 }
    // v11：区块生成时放的动物（只在主世界：下界的炽足兽我们还没做）
    if (p.spawn && settingsId.includes('overworld')) r.spawns = chunkSpawns(_wg, settingsId, settings, p.cx, p.cz, p.chunks, r.light)
    const buffers: ArrayBufferLike[] = [r.light.buffer, r.changes.buffer]
    for (const m of r.meshes) {
      if (!m) continue
      for (const part of [m.opaque, m.water]) buffers.push(part.positions.buffer, part.uv.buffer, part.info.buffer, part.light.buffer, part.indices.buffer)
    }
    r.ms = performance.now() - t0
    return [r, buffers as Transferable[]]
  },

  skyColors(wg, p) {
    const biomes = wg.biomes(settingsId)
    // 原版 ClientLevel.getSkyColor / FogRenderer：(位置 - 2) / 4 换成 quart 坐标，周围 6×6×6 个群系按高斯核加权
    const at = (pick: (b: ReturnType<Worldgen['biome']>) => number) =>
      gaussianSampleRgb((p.x - 2) * 0.25, (p.y - 2) * 0.25, (p.z - 2) * 0.25, (qx, qy, qz) => pick(wg.biome(biomes.noiseBiome(qx, qy, qz))))
    return [{ sky: at((b) => b.skyColor), fog: at((b) => b.fogColor), biome: biomes.noiseBiome(p.x >> 2, p.y >> 2, p.z >> 2) }, []]
  },

  climate(wg, p) {
    const biomes = wg.biomes(settingsId)
    const cells = new Uint8Array(256)
    const list: Climate[] = []
    const index = new Map<string, number>()
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        const i = lz * 16 + lx
        const id = biomes.getBiome(p.cx * 16 + lx, p.heights[i], p.cz * 16 + lz)
        let k = index.get(id)
        if (k === undefined) {
          index.set(id, (k = list.length))
          list.push(climateOf(wg, id))
        }
        cells[i] = k
      }
    return [{ list, cells }, [cells.buffer]]
  },

  monsterSpawners(wg, p) {
    if (!settings) throw new Error('还没有 init')
    const biomes = wg.biomes(settingsId)
    const qh = settings.worldHeight >> 2
    const cells = new Uint8Array(qh * 16)
    const lists: CreatureSpawner[][] = []
    const slimy: boolean[] = [] // v27：标签 allows_surface_slime_spawns
    const costs: BiomeData['spawnCosts'][] = [] // v30
    const index = new Map<string, number>()
    for (let qy = 0; qy < qh; qy++)
      for (let qz = 0; qz < 4; qz++)
        for (let qx = 0; qx < 4; qx++) {
          const id = biomes.noiseBiome(p.cx * 4 + qx, (settings.minY >> 2) + qy, p.cz * 4 + qz)
          let i = index.get(id)
          if (i === undefined) {
            i = lists.length
            index.set(id, i)
            lists.push(wg.biome(id).monsters)
            costs.push(wg.biome(id).spawnCosts)
            slimy.push(/^minecraft:(mangrove_)?swamp$/.test(id))
          }
          cells[(qy * 4 + qz) * 4 + qx] = i
        }
    // v29：伸到这个区块里来的要塞：里面刷的是另一张表
    const src = chunkSource(wg, settingsId, settings)
    const near = src.structures.touching(p.cx, p.cz).filter((s) => src.structures.monstersOf(s.id))
    const own = near.length ? src.structures.monstersOf(near[0].id)! : null
    const fortress = own ? { ...structureBoxes(near, p.cx, p.cz, own.rule), monsters: own.monsters } : undefined
    return [{ lists, cells, slimy, costs, fortress }, [cells.buffer]]
  },

  locate(wg, p) {
    if (!settings) throw new Error('还没有 init')
    return [chunkSource(wg, settingsId, settings).structures.nearest(p.x, p.z, p.id), []]
  },

  gateway(wg, p) {
    if (!settings) throw new Error('还没有 init')
    const r = linkGateway(chunkSource(wg, settingsId, settings), settings, p.at)
    return [r, [r.cells.buffer]]
  },

  build(wg, p) {
    if (!settings) throw new Error('还没有 init')
    const r = chunkSource(wg, settingsId, settings).structures.buildAt(p.kind, p.id, p.x, p.y, p.z, p.rot)
    return [r, r ? [r.cells.buffer, r.legs.buffer] : []]
  },

  f3(wg, p) {
    // 与游戏里 F3 调试屏同格式；原版用 DecimalFormat("0.000")
    const fmt = (v: number) => (Object.is(v, -0) ? 0 : v).toFixed(3)
    const ctx = { blockX: p.x, blockY: p.y, blockZ: p.z }
    const fields = [
      ['T', 'temperature'],
      ['V', 'vegetation'],
      ['C', 'continents'],
      ['E', 'erosion'],
      ['D', 'depth'],
      ['W', 'ridges'],
      ['AS', 'initial_density_without_jaggedness'],
      ['N', 'final_density']
    ] as const
    const parts: string[] = []
    for (const [label, field] of fields) {
      const v = wg.router(settingsId, field).compute(ctx)
      parts.push(`${label}: ${fmt(v)}`)
      if (label === 'W') parts.push(`PV: ${fmt(peaksAndValleys(v))}`) // F3 里的 PV 是拿 W 现算的
    }
    // 生物群系：和原版 F3 的 "Biome: minecraft:plains" 一样，是脚下这个方块位置的群系
    return [{ line: 'NoiseRouter ' + parts.join(' '), biome: wg.biomes(settingsId).getBiome(p.x, p.y, p.z) }, []]
  },

  slice(wg, p) {
    const f = wg.sampler({ kind: 'router', settings: settingsId, field: p.field })
    const values = new Float32Array(p.size * p.size)
    const ctx = { blockX: 0, blockY: p.cy, blockZ: 0 }
    let min = Infinity
    let max = -Infinity
    for (let j = 0; j < p.size; j++) {
      for (let i = 0; i < p.size; i++) {
        ctx.blockX = Math.floor(p.cx + (i - p.size / 2) * p.step)
        ctx.blockZ = Math.floor(p.cz + (j - p.size / 2) * p.step)
        const v = f(ctx)
        values[j * p.size + i] = v
        if (v < min) min = v
        if (v > max) max = v
      }
    }
    return [{ values, min, max }, [values.buffer]]
  }
}

/** 处理一条请求：要发回去的话，和里面可以直接转移的内存 */
export async function answer(ready: Promise<Worldgen>, { id, method, params, room = 0 }: RequestMessage): Promise<[ResponseMessage, Transferable[]]> {
  try {
    const wg = await ready
    // 每个处理函数都在第一次 await 之前读完这两个，所以换过来就不会串
    ;({ settingsId, settings } = rooms.get(room) ?? { settingsId: '', settings: null })
    const job = (handlers[method] as Handler<Method>)(wg, params)
    if (method === 'init') rooms.set(room, { settingsId, settings: settings! })
    const [result, transfer] = await job
    return [{ id, ok: true, result }, transfer]
  } catch (err) {
    return [{ id, ok: false, error: (err as Error).message }, []]
  }
}

/** v11：用光照任务手上的 3×3 区块和光照，按原版放动物（entity/spawn.ts） */
function chunkSpawns(wg: Worldgen, settingsId: string, s: NoiseSettingsInfo, cx: number, cz: number, nine: Uint16Array[], light: Uint8Array): SpawnedMob[] {
  const biomes = wg.biomes(settingsId)
  const level: SpawnLevel = {
    minY: s.minY,
    height: s.worldHeight,
    seaLevel: s.seaLevel,
    ceiling: /nether/.test(settingsId),
    state: (x, y, z) => {
      if (y < s.minY || y >= s.minY + s.worldHeight) return BlockType.air
      const lx = x - cx * 16
      const lz = z - cz * 16
      return nine[(Math.floor(lz / 16) + 1) * 3 + Math.floor(lx / 16) + 1][((y - s.minY) * 16 + (lz & 15)) * 16 + (lx & 15)]
    },
    brightness: (x, y, z) => {
      const v = light[((y - s.minY) * LP + z - cz * 16 + 1) * LP + x - cx * 16 + 1]
      return Math.max(v & 15, v >> 4)
    },
    biome: (x, y, z) => biomes.getBiome(x, y, z),
    creatures: (b) => {
      const d = wg.biome(b)
      return { spawners: d.creatures, probability: d.creatureProbability }
    },
    biomeInTag: (b, tag) => tag.endsWith('polar_bears_spawn_on_alternate_blocks') && /frozen_ocean$/.test(b)
  }
  return spawnForChunk(level, wg.seed, cx, cz)
}
