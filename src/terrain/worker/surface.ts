import type { Beard } from '../worldgen/structure/beard'
import { STATE_BITS, BLOCK_BY_NAME, BlockType, NAME_BY_STATE } from '../blocks'
import PalettedContainer, { type PalettedData } from '../chunk/PalettedContainer'
import { meshSection, N, nIndex, type MeshOptions, type SectionMesh } from '../mesh/mesher'
import { fillLightHood, lightChunk } from '../light/LightEngine'
import { ChunkSource } from './pipeline'
import type { CarveTarget } from '../worldgen/carver/Carver'
import type { SurfaceInput } from '../worldgen/surface/SurfaceSystem'
import { type Aquifer, Fluid, foliageColor, grassColor, NoiseChunk, type NoiseSettingsInfo, type Worldgen } from '../worldgen'

/**
 * 生成一个区块：密度 → 方块 → 网格。
 *
 *   1. NoiseChunk 按原版规则算出每个方块的 final_density，> 0 是石头；
 *      ≤ 0 的地方交给含水层（v3）决定是空气、水、岩浆，还是含水层之间的石头墙
 *   2. 临时的“地表规则”：把最上面几层石头换成草/土/沙
 *   3. 切成 16³ 的 section，每段用调色板压缩，并生成贪婪网格
 *
 * 第 1 步与原版一致（v0 的密度函数 + v3 的含水层）；第 2 步是我自己写的近似版，
 * 原版的地表规则（surface_rule）依赖生物群系，留到 v4 再做。
 *
 * 为了让区块边上的面也能正确剔除，这里多算一圈：实际生成 18×18 列（区块 16×16 + 四周各 1），
 * 中间 16×16 交给主线程保存，外面一圈只用来判断“邻居是不是实心”。
 */

const PAD = 1
const W = 16 + PAD * 2 // 18

/** 坐标哈希 → 0..1，用来做基岩、深板岩过渡这种“看起来随机但每次都一样”的东西 */
function hash01(x: number, y: number, z: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  return (h >>> 0) / 4294967296
}

/** 一个 section 的网格；整段没有面时为 null */
export type SectionMeshes = { opaque: SectionMesh; water: SectionMesh } | null

const FLUID_BLOCK = [BlockType.air, BlockType.water, BlockType.lava]

export interface ProtoChunk {
  /** blocks[((y - minY) * 16 + lz) * 16 + lx]：地形 + 含水层 + 矿脉 + 地表，还没有地物 */
  blocks: Uint16Array
  /** 生成完马上要“流一下”的流体（区块内下标） */
  fluidUpdates: Int32Array
}

/**
 * 区块的“原型”（原版 ProtoChunk 在 surface 状态时的样子）：
 *   1. NoiseChunk 按原版规则算出每个方块的 final_density，> 0 是石头；
 *      ≤ 0 的地方交给含水层（v3）决定是空气、水、岩浆；石头里再问一次矿脉（v5）
 *   2. 地表：有原版 surface_rule 就用（v4），否则用 v0~v3 的临时规则
 * 地物（v5）在这之后、由 ChunkSource 用周围 3×3 个原型来放。
 */
export function protoChunk(wg: Worldgen, settingsId: string, s: NoiseSettingsInfo, cx: number, cz: number, aquifer: Aquifer = wg.aquifer(settingsId, cx, cz), beard: Beard | null = null): ProtoChunk {
  const H = s.height
  const minY = s.minY
  const sea = s.seaLevel
  const blocks = new Uint16Array(16 * 16 * s.worldHeight)
  const bidx = (lx: number, y: number, lz: number) => ((y - minY) * 16 + lz) * 16 + lx
  const wx0 = cx * 16
  const wz0 = cz * 16

  // ---- 1. 密度 → 石头 / 空气 / 流体 / 矿脉
  const noise = new NoiseChunk(wg.router(settingsId, 'final_density'), {
    x0: wx0,
    z0: wz0,
    sizeX: 16,
    sizeZ: 16,
    minY,
    height: H,
    cellWidth: s.cellWidth,
    cellHeight: s.cellHeight
  })
  const fluidUpdates: number[] = []
  // 矿脉（v5）：密度 > 0 的格子先问矿脉（原版 NoiseChunk 的 MaterialRuleList：含水层 → 矿脉 → 默认方块）
  const vein = wg.oreVeinifier(settingsId, (fn) => noise.wrap(fn))
  // 密度 > 0 放 noise_settings 的 default_block（主世界石头，下界下界岩，末地末地石；v5.2 起用上，之前一律是石头）
  const solid = BLOCK_BY_NAME[s.defaultBlock] ?? BlockType.stone
  const vctx = { blockX: 0, blockY: 0, blockZ: 0 }
  noise.forEach(
    (x, y, z, raw) => {
      const density = beard ? raw + beard(x, y, z) : raw // v34：要塞周围的地形
      const f = aquifer.computeSubstance(x, y, z, density)
      let b: number
      if (f !== null) b = FLUID_BLOCK[f]
      else if (vein) {
        vctx.blockX = x
        vctx.blockY = y
        vctx.blockZ = z
        const v = vein(vctx)
        b = v === null ? solid : BLOCK_BY_NAME[v]
      } else b = solid
      const i = bidx(x - wx0, y, z - wz0)
      blocks[i] = b
      if (f !== null && f !== Fluid.air && aquifer.shouldScheduleFluidUpdate) fluidUpdates.push(i)
    },
    { x0: wx0, x1: wx0 + 16, z0: wz0, z1: wz0 + 16 }
  )

  // ---- 2. 地表
  const surface = wg.surfaceSystem(settingsId)
  const biomes = wg.biomes(settingsId)
  const heights = new Int32Array(256)
  for (let lz = 0; lz < 16; lz++)
    for (let lx = 0; lx < 16; lx++) {
      let y = minY + H - 1
      while (y >= minY && blocks[bidx(lx, y, lz)] === BlockType.air) y--
      heights[lz * 16 + lx] = y
    }
  if (surface) {
    const surfaceInput: SurfaceInput = {
      chunkX: cx,
      chunkZ: cz,
      minY,
      height: H,
      column: (lx, lz) => ({
        get: (y) => (y < minY || y >= minY + H ? 'minecraft:air' : NAME_BY_STATE[blocks[bidx(lx, y, lz)]]),
        set: (y, name) => {
          if (y < minY || y >= minY + H) return
          blocks[bidx(lx, y, lz)] = BLOCK_BY_NAME[name] ?? BlockType.stone
          // 原版 ProtoChunk.setBlockState 会更新高度图：侵蚀恶地的石柱放下去以后，这一列的地表从柱顶开始算
          if (name !== 'minecraft:air' && y > heights[lz * 16 + lx]) heights[lz * 16 + lx] = y
        }
      }),
      heightAt: (lx, lz) => heights[lz * 16 + lx],
      biome: (x, y, z) => biomes.getBiome(x, y, z),
      coldEnoughToSnow: (b, x, y, z) => biomes.coldEnoughToSnow(b, x, y, z),
      warmerThan01: (b, x, y, z) => biomes.temperature(b, x, y, z) > Math.fround(0.1),
      preliminarySurfaceLevel: wg.preliminarySurface(settingsId)
    }
    surface.buildSurface(surfaceInput)

    // ---- 3. 洞穴雕刻器（v5.1）
    const carvers = wg.carversAt(settingsId)
    if (carvers) {
      const fluidNames = ['minecraft:air', 'minecraft:water', 'minecraft:lava']
      const target: CarveTarget = {
        cx,
        cz,
        minY,
        height: H,
        get: (x, y, z) => NAME_BY_STATE[blocks[bidx(x - wx0, y, z - wz0)]],
        set: (x, y, z, name) => {
          const lx = x - wx0
          const lz = z - wz0
          blocks[bidx(lx, y, lz)] = BLOCK_BY_NAME[name] ?? BlockType.stone
          // 高度图跟着更新（原版 ProtoChunk 在这个阶段更新 WG 高度图）
          const c = lz * 16 + lx
          if (name === 'minecraft:air' && y === heights[c]) {
            let yy = y - 1
            while (yy >= minY && blocks[bidx(lx, yy, lz)] === BlockType.air) yy--
            heights[c] = yy
          } else if (name !== 'minecraft:air' && y > heights[c]) heights[c] = y
        },
        substance: (x, y, z) => {
          const f = aquifer.computeSubstance(x, y, z, 0)
          return f === null ? null : { block: fluidNames[f], scheduleFluidUpdate: aquifer.shouldScheduleFluidUpdate }
        },
        markFluid: (x, y, z) => fluidUpdates.push(bidx(x - wx0, y, z - wz0)),
        topMaterial: (x, y, z, fluid) => surface.topMaterial(surfaceInput, x, y, z, fluid)
      }
      carvers(target)
    }
  } else {
    if (/nether/.test(settingsId)) netherSurface(blocks, wx0, wz0, minY, H, sea)
    else if (!/end/.test(settingsId)) temporarySurface(blocks, wx0, wz0, minY, H, sea) // v34：末地全是末地石，底下是空的
  }
  return { blocks, fluidUpdates: Int32Array.from(fluidUpdates) }
}

/**
 * 没有结构、没挖洞、没铺地表的时候，(x, z) 这一列第一格空的有多高（v40，原版 getBaseHeight(WORLD_SURFACE_WG)）。
 * 村庄拼路要一格一格问，只算这一列所在的 4×4，比算整个区块省得多
 */
export function groundSampler(wg: Worldgen, settingsId: string, s: NoiseSettingsInfo): (x: number, z: number) => number {
  const cells = new Map<string, NoiseChunk>()
  const [w, h] = [s.cellWidth, s.cellHeight]
  let water: { key: string; aquifer: Aquifer } | null = null
  return (x, z) => {
    const [cx, cz] = [Math.floor(x / w) * w, Math.floor(z / w) * w]
    const k = `${cx},${cz}`
    let n = cells.get(k)
    if (!n) {
      if (cells.size > 2000) cells.clear()
      cells.set(k, (n = new NoiseChunk(wg.router(settingsId, 'final_density'), { x0: cx, z0: cz, sizeX: w, sizeZ: w, minY: s.minY, height: s.height, cellWidth: w, cellHeight: h })))
    }
    const at = `${x >> 4},${z >> 4}`
    if (water?.key !== at) water = { key: at, aquifer: wg.aquifer(settingsId, x >> 4, z >> 4) }
    const c = { blockX: x, blockY: 0, blockZ: z }
    for (let y = s.minY + s.height - 1; y >= s.minY; y--) {
      c.blockY = y
      if (water.aquifer.computeSubstance(x, y, z, n.at(c)) !== Fluid.air) return y + 1
    }
    return s.minY
  }
}

/** generateChunk 的选项 */
export interface ChunkOptions extends MeshOptions {
  /** 放地物（v5，默认放）。false 时等于 v4 的结果 */
  features?: boolean
  /** 生成网格（默认生成，没有光照、按白天露天算）。游戏里是 false：v6 起网格等光照算完再生成（meshChunk） */
  mesh?: boolean
}

/** 每个 Worldgen 一个区块源（缓存原型和装饰结果） */
const sources = new WeakMap<Worldgen, Map<string, ChunkSource>>()
export function chunkSource(wg: Worldgen, settingsId: string, s: NoiseSettingsInfo): ChunkSource {
  let m = sources.get(wg)
  if (!m) sources.set(wg, (m = new Map()))
  const key = `${settingsId}|${wg.seed}`
  let src = m.get(key)
  if (!src) {
    // 换了种子，旧的都没用了；几个维度一起开着的时候轮流来问，各留各的（v47）
    for (const k of m.keys()) if (!k.endsWith(`|${wg.seed}`)) m.delete(k)
    m.set(key, (src = new ChunkSource(wg, settingsId, s)))
  }
  return src
}

/**
 * 生成一个区块：原型 → 地物 → 颜色 → 网格。
 *
 * 为了让区块边上的面也能正确剔除，网格用 18×18 列（区块 16×16 + 四周各 1）：
 * 外面一圈来自邻居区块（原型 + 已经算出来的装饰），只用来判断“邻居是不是实心”。
 */
export function generateChunk(wg: Worldgen, settingsId: string, s: NoiseSettingsInfo, cx: number, cz: number, opts: ChunkOptions = {}) {
  const mesh = opts.mesh !== false
  const t0 = performance.now()
  const H = s.worldHeight
  const minY = s.minY
  const src = chunkSource(wg, settingsId, s)
  const features = opts.features !== false && src.hasFeatures

  // padded[((y-minY)*W + pz)*W + px]，px/pz = 局部坐标 + 1
  const padded = new Uint16Array(W * W * H)
  const pidx = (px: number, y: number, pz: number) => ((y - minY) * W + pz) * W + px
  for (let dz = -1; dz <= 1; dz++)
    for (let dx = -1; dx <= 1; dx++) {
      const blocks = features ? src.withDecorations(cx + dx, cz + dz, cx, cz) : src.proto(cx + dx, cz + dz).blocks
      // 这个邻居在 padded 里占哪些列
      const lx0 = dx < 0 ? 15 : 0
      const lx1 = dx > 0 ? 0 : 15
      const lz0 = dz < 0 ? 15 : 0
      const lz1 = dz > 0 ? 0 : 15
      for (let y = 0; y < H; y++)
        for (let lz = lz0; lz <= lz1; lz++)
          for (let lx = lx0; lx <= lx1; lx++) padded[(y * W + (lz + dz * 16 + PAD)) * W + lx + dx * 16 + PAD] = blocks[(y * 16 + lz) * 16 + lx]
    }
  // 要更新的流体：含水层边上的（原型里记下的），加上地物放的泉、湖边上挨着空气的水 / 岩浆（原版放泉时 scheduleTick）
  const fluidUpdates: number[] = [...src.proto(cx, cz).fluidUpdates]
  if (features) {
    const seen = new Set(fluidUpdates)
    for (let y = minY + 1; y < minY + H; y++)
      for (let lz = 0; lz < 16; lz++)
        for (let lx = 0; lx < 16; lx++) {
          const b = padded[pidx(lx + PAD, y, lz + PAD)]
          if (b !== BlockType.water && b !== BlockType.lava) continue
          const open =
            padded[pidx(lx + PAD - 1, y, lz + PAD)] === BlockType.air ||
            padded[pidx(lx + PAD + 1, y, lz + PAD)] === BlockType.air ||
            padded[pidx(lx + PAD, y, lz + PAD - 1)] === BlockType.air ||
            padded[pidx(lx + PAD, y, lz + PAD + 1)] === BlockType.air ||
            padded[pidx(lx + PAD, y - 1, lz + PAD)] === BlockType.air
          const i = ((y - minY) * 16 + lz) * 16 + lx
          if (open && !seen.has(i)) fluidUpdates.push(i)
        }
  }
  const biomes = wg.biomes(settingsId)
  const wx0 = cx * 16 - PAD
  const wz0 = cz * 16 - PAD
  // 方块位置 → 生物群系（BiomeManager 要算 64 位整数，按位置缓存）
  const biomeMemo = new Map<number, string>()
  const biomeAt = (x: number, y: number, z: number) => {
    const k = ((x - wx0 + 4) * 64 + (z - wz0 + 4)) * 1024 + (y - minY)
    let b = biomeMemo.get(k)
    if (b === undefined) biomeMemo.set(k, (b = biomes.getBiome(x, y, z)))
    return b
  }
  // 每一列最高的非空气方块
  const heights = new Int32Array(W * W)
  for (let pz = 0; pz < W; pz++)
    for (let px = 0; px < W; px++) {
      let y = minY + H - 1
      while (y >= minY && padded[pidx(px, y, pz)] === BlockType.air) y--
      heights[pz * W + px] = y
    }

  // ---- 2.5 每一列草、树叶、水的颜色（v4）：周围 5×5 列的生物群系颜色取平均（原版默认的“生物群系过渡”半径 2）
  const tints = biomeTints(wg, cx, cz, (x, z) => {
    // 这一列用最近的区块内的列的地表高度
    const lx = Math.min(15, Math.max(0, x - cx * 16))
    const lz = Math.min(15, Math.max(0, z - cz * 16))
    return biomeAt(x, Math.max(minY, heights[(lz + PAD) * W + lx + PAD]), z)
  })


  // ---- 3. 切成 section：压缩 + 生成网格
  const sectionCount = H >> 4
  const sections: PalettedData[] = []
  const meshes: SectionMeshes[] = []
  const values = new Uint16Array(4096)
  const hood = new Uint16Array(N * N * N) // 18³ 邻域，给网格生成用
  // 中间 16×16 列的最终方块（v6：主线程留一份不压缩的，算光照时发给 Worker）
  const flat = new Uint16Array(16 * 16 * H)
  for (let y = 0; y < H; y++)
    for (let lz = 0; lz < 16; lz++) flat.set(padded.subarray((y * W + lz + PAD) * W + PAD, (y * W + lz + PAD) * W + PAD + 16), (y * 16 + lz) * 16)
  const at = (px: number, y: number, pz: number) => (y < minY || y >= minY + H ? BlockType.air : padded[pidx(px, y, pz)])

  for (let sy = 0; sy < sectionCount; sy++) {
    const y0 = minY + sy * 16
    // 中间 16³ → 调色板容器（段内下标 (y*16+z)*16+x）
    for (let ly = 0; ly < 16; ly++)
      for (let lz = 0; lz < 16; lz++)
        for (let lx = 0; lx < 16; lx++) values[(ly * 16 + lz) * 16 + lx] = padded[pidx(lx + PAD, y0 + ly, lz + PAD)]
    const container = PalettedContainer.fromValues(values, STATE_BITS)
    sections.push(container.toData())

    // 整段都是空气：没有任何面，跳过网格；v6 起网格在算完光照之后才生成（见 meshChunk），这里可以不生成
    if (!mesh || (container.isSingle && container.palette[0] === BlockType.air)) {
      meshes.push(null)
      continue
    }
    for (let ly = -1; ly <= 16; ly++)
      for (let lz = -1; lz <= 16; lz++)
        for (let lx = -1; lx <= 16; lx++) hood[nIndex(lx, ly, lz)] = at(lx + PAD, y0 + ly, lz + PAD)
    const m = meshSection(hood, opts)
    meshes.push(m.opaque.indices.length + m.water.indices.length > 0 ? m : null)
  }

  const blockEntities = features ? src.blockEntities(cx, cz, flat) : []
  const mobs = features ? src.madeMobs(cx, cz) : []
  return { cx, cz, sections, blocks: flat, meshes, fluidUpdates: Int32Array.from(fluidUpdates), tints, ms: performance.now() - t0, ...(blockEntities.length ? { made: blockEntities } : {}), ...(mobs.length ? { mobs } : {}) }
}

/**
 * 光照 + 网格（v6）：输入周围 3×3 个区块的最终方块（先 z 后 x），算出中心区块的光照，再生成它每个 section 的网格。
 * 区块要等它周围 8 个都生成好了才能做这一步——光会从邻居照过来，网格边上的面和亮度也要看邻居。
 */
export function meshChunk(chunks: Uint16Array[], H: number, sky: boolean, opts: MeshOptions = {}, origin: [number, number, number] = [0, 0, 0]): { light: Uint8Array; meshes: SectionMeshes[] } {
  const light = lightChunk(chunks, H, sky)
  const meshes: SectionMeshes[] = []
  if (opts.none) return { light, meshes }
  const hood = new Uint16Array(N * N * N)
  const hoodLight = new Uint8Array(N * N * N)
  const center = chunks[4]
  for (let sy = 0; sy < H >> 4; sy++) {
    // 整段空气：没有面
    let empty = true
    for (let i = sy * 4096; i < sy * 4096 + 4096 && empty; i++) if (center[i] !== BlockType.air) empty = false
    if (empty) {
      meshes.push(null)
      continue
    }
    for (let ly = -1; ly <= 16; ly++) {
      const y = sy * 16 + ly
      for (let lz = -1; lz <= 16; lz++) {
        const dz = lz < 0 ? 0 : lz > 15 ? 2 : 1
        for (let lx = -1; lx <= 16; lx++) {
          const dx = lx < 0 ? 0 : lx > 15 ? 2 : 1
          hood[nIndex(lx, ly, lz)] = y < 0 || y >= H ? BlockType.air : chunks[dz * 3 + dx][(y * 16 + (lz & 15)) * 16 + (lx & 15)]
        }
      }
    }
    fillLightHood(light, H, sy, sky, hoodLight)
    const m = meshSection(hood, { ...opts, light: hoodLight, origin: [origin[0], origin[1] + sy * 16, origin[2]] })
    meshes.push(m.opaque.indices.length + m.water.indices.length > 0 ? m : null)
  }
  return { light, meshes }
}

/**
 * v0~v3 的临时地表规则，现在只给没有 surface_rule 的 noise_settings（demo 的简化地形）用：
 * 水下是沙 / 沙砾，海边是沙滩，其他是草 + 3 层土；y < 0 深板岩（0..7 过渡），最底下几层基岩。
 */
function temporarySurface(padded: Uint16Array, wx0: number, wz0: number, minY: number, H: number, sea: number) {
  const pidx = (px: number, y: number, pz: number) => ((y - minY) * 16 + pz) * 16 + px
  for (let pz = 0; pz < 16; pz++) {
    for (let px = 0; px < 16; px++) {
      const wx = wx0 + px
      const wz = wz0 + pz
      // 找这一列最高的石头（水、岩浆不算）
      let top = minY - 1
      for (let y = minY + H - 1; y >= minY; y--) {
        if (padded[pidx(px, y, pz)] === BlockType.stone) {
          top = y
          break
        }
      }

      // 表层：水下是沙/沙砾，海边是沙滩，其他是草 + 3 层土
      if (top >= minY) {
        const underwater = top + 1 < minY + H && padded[pidx(px, top + 1, pz)] === BlockType.water
        const beach = !underwater && top <= sea + 1 && top >= sea - 2
        for (let d = 0; d < 4 && top - d >= minY; d++) {
          const y = top - d
          if (padded[pidx(px, y, pz)] !== BlockType.stone) break // 碰到洞穴就停
          let b: BlockType
          if (underwater) b = top < sea - 8 ? BlockType.gravel : BlockType.sand
          else if (beach) b = BlockType.sand
          else b = d === 0 ? BlockType.grass : BlockType.dirt
          padded[pidx(px, y, pz)] = b
        }
      }

      // 深层：y<0 换成深板岩（0..7 之间随机过渡），最底下几层基岩
      for (let y = minY; y < Math.min(8, minY + H); y++) {
        const i = pidx(px, y, pz)
        if (padded[i] !== BlockType.stone) continue
        if (y < 0 || hash01(wx, y, wz) < (8 - y) / 8) padded[i] = BlockType.deepslate
      }
      for (let y = minY; y < minY + 5; y++) {
        if (y === minY || hash01(wx, y + 1000, wz) < (minY + 5 - y) / 5) padded[pidx(px, y, pz)] = BlockType.bedrock
      }
    }
  }
}

/**
 * 简化下界的表面（v28，公开版的 demo 用；放了原版数据包时用原版的地表规则和地物）：
 * 上下两层基岩，岩浆海边上是灵魂沙和沙砾，洞顶吊着荧石，下界岩里夹着石英和金矿。全按坐标算，区块之间接得上
 */
function netherSurface(blocks: Uint16Array, wx0: number, wz0: number, minY: number, H: number, sea: number) {
  const at = (px: number, y: number, pz: number) => ((y - minY) * 16 + pz) * 16 + px
  const [rack, soul, gravel, glow, quartz, gold] = ['netherrack', 'soul_sand', 'gravel', 'glowstone', 'nether_quartz_ore', 'nether_gold_ore'].map((n) => BLOCK_BY_NAME[`minecraft:${n}`])
  const top = minY + H - 1
  // 一团一团的东西：每 N×N 格一团，圆心在格子里随便挪，返回离最近的圆心多远（按半径算，< 1 在里面）
  const blob = (x: number, z: number, N: number, salt: number, r0: number, r1: number): number => {
    let best = 9
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const gx = Math.floor(x / N) + i
        const gz = Math.floor(z / N) + j
        const r = r0 + hash01(gx, salt + 2, gz) * (r1 - r0)
        best = Math.min(best, Math.hypot(x - (gx + hash01(gx, salt, gz)) * N, z - (gz + hash01(gx, salt + 1, gz)) * N) / r)
      }
    return best
  }
  for (let pz = 0; pz < 16; pz++)
    for (let px = 0; px < 16; px++) {
      const wx = wx0 + px
      const wz = wz0 + pz
      const shore = blob(wx, wz, 24, 7001, 5, 13)
      const pebbles = blob(wx, wz, 20, 7101, 2, 7)
      const lamp = blob(wx, wz, 22, 7201, 1.5, 3.6)
      for (let y = top; y >= minY; y--) {
        const i = at(px, y, pz)
        if (blocks[i] !== rack) continue
        const above = y < top ? blocks[at(px, y + 1, pz)] : rack
        const under = y > minY ? blocks[at(px, y - 1, pz)] : rack
        if ((above === BlockType.air || above === BlockType.lava) && y < sea + 6 && y >= sea - 3) {
          // 岸边：3 格厚的灵魂沙或者沙砾
          const b = pebbles < 1 ? gravel : shore < 1 ? soul : rack
          if (b !== rack) for (let d = 0; d < 3 && y - d >= minY && blocks[at(px, y - d, pz)] === rack; d++) blocks[at(px, y - d, pz)] = b
        } else if (under === BlockType.air && y > sea + 24 && lamp < 1) {
          // 洞顶：荧石往下吊，越靠中间越长
          const n = Math.round((1 - lamp) * 4 + hash01(wx, y, wz) * 1.5)
          for (let d = 1; d <= n && y - d > sea + 8 && blocks[at(px, y - d, pz)] === BlockType.air; d++) blocks[at(px, y - d, pz)] = glow
        } else {
          const h = hash01(wx >> 1, y >> 1, wz >> 1) // 2×2×2 一小簇
          if (h < 0.012) blocks[i] = hash01(wx, y, wz) < 0.7 ? quartz : rack
          else if (h > 0.996) blocks[i] = hash01(wx, y, wz) < 0.7 ? gold : rack
        }
      }
      for (let d = 0; d < 5; d++) {
        if (d === 0 || hash01(wx, minY + d + 1000, wz) < (5 - d) / 5) blocks[at(px, minY + d, pz)] = BlockType.bedrock
        if (d === 0 || hash01(wx, top - d + 2000, wz) < (5 - d) / 5) blocks[at(px, top - d, pz)] = BlockType.bedrock
      }
    }
}

/** 每一列草 / 树叶 / 水的颜色：5×5 列取平均，结果是 16×16×3 种×RGB */
function biomeTints(wg: Worldgen, cx: number, cz: number, biomeOf: (x: number, z: number) => string): Uint8Array {
  const R = 2
  const S = 16 + R * 2
  const colors = new Int32Array(S * S * 3)
  for (let dz = 0; dz < S; dz++) {
    for (let dx = 0; dx < S; dx++) {
      const x = cx * 16 - R + dx
      const z = cz * 16 - R + dz
      const b = wg.biome(biomeOf(x, z))
      const i = (dz * S + dx) * 3
      colors[i] = grassColor(b, x, z)
      colors[i + 1] = foliageColor(b)
      colors[i + 2] = b.waterColor
    }
  }
  const out = new Uint8Array(16 * 16 * 9)
  const n = (2 * R + 1) * (2 * R + 1)
  for (let lz = 0; lz < 16; lz++)
    for (let lx = 0; lx < 16; lx++)
      for (let k = 0; k < 3; k++) {
        let r = 0
        let g = 0
        let b = 0
        for (let dz = -R; dz <= R; dz++)
          for (let dx = -R; dx <= R; dx++) {
            const c = colors[((lz + R + dz) * S + (lx + R + dx)) * 3 + k]
            r += (c >> 16) & 255
            g += (c >> 8) & 255
            b += c & 255
          }
        const o = ((lz * 16 + lx) * 3 + k) * 3
        out[o] = Math.floor(r / n)
        out[o + 1] = Math.floor(g / n)
        out[o + 2] = Math.floor(b / n)
      }
  return out
}

/**
 * 已有的方块（v8：从原版存档读出来的区块）→ 和 generateChunk 一样的结果：section、不压缩的方块、生物群系颜色。
 * 生物群系按种子算（和原版一样，所以不用读存档里的 biomes）；流体已经流定了，不用再更新
 */
export function chunkFromBlocks(wg: Worldgen, settingsId: string, s: NoiseSettingsInfo, cx: number, cz: number, flat: Uint16Array) {
  const t0 = performance.now()
  const H = s.worldHeight
  const minY = s.minY
  const biomes = wg.biomes(settingsId)
  // 每一列最高的非空气方块（颜色取地表的生物群系）
  const heights = new Int32Array(256)
  for (let i = 0; i < 256; i++) {
    let y = H - 1
    while (y >= 0 && flat[y * 256 + i] === BlockType.air) y--
    heights[i] = minY + Math.max(0, y)
  }
  const tints = biomeTints(wg, cx, cz, (x, z) => {
    const lx = Math.min(15, Math.max(0, x - cx * 16))
    const lz = Math.min(15, Math.max(0, z - cz * 16))
    return biomes.getBiome(x, heights[lz * 16 + lx], z)
  })
  const sections: PalettedData[] = []
  for (let sy = 0; sy < H >> 4; sy++) sections.push(PalettedContainer.fromValues(flat.subarray(sy * 4096, sy * 4096 + 4096), STATE_BITS).toData())
  return { cx, cz, sections, blocks: flat, fluidUpdates: new Int32Array(0), tints, ms: performance.now() - t0 }
}
