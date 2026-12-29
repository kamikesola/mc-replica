import { NAME_BY_STATE, propOf, STATE_COUNT, STATES } from '../blocks'
import { collisionBoxes } from '../../control/shapes'
import PROPS from './lightProps.json'
import { vanillaIndex } from '../states'
import { modBlock } from '../../mod/content'

/**
 * 光照引擎（v6）：天空光和方块光，移植自原版 1.21.4 的 SkyLightEngine / BlockLightEngine。
 *
 * 每个方块有两个光照属性（从原版 jar 导出，见 tools/vanilla/gen-blocks.py；v6 时是 gen-light.py）：
 *   lightBlock     光穿过它要减多少：完全不透明的方块 15；水、树叶、冰 1；空气、花草 0
 *   lightEmission  自己发多亮的光：岩浆、萤石 15；发光地衣 7；岩浆块 3
 *
 * 光从亮处往 6 个方向扩散，每走一格：新亮度 = 亮度 − max(1, 目标方块的 lightBlock)。
 * 一格的最终亮度 = 所有光源沿所有路径传过来的最大值（这是一个“不动点”，和计算顺序无关——
 * 所以虽然原版是多线程、边加载边算的，我们也能逐格对上）。
 *
 * 光源：
 *   方块光  发光方块自己那一格 = lightEmission
 *   天空光  每一列从世界顶往下，第一个 lightBlock ≠ 0 的方块之上全是 15（原版 ChunkSkyLightSources）。
 *           注意水面：水的 lightBlock 是 1，所以最上面一格水是 14，往下每格再减 1
 *
 * 形状遮挡：原版有几种不完整的方块按形状挡光（useShapeForLightOcclusion）：台阶、楼梯、雪层、耕地、土径、活塞……
 * 光从一格走到旁边一格，要穿过两格挨着的那两个面；两个面合起来盖满了就过不去。所以楼梯铺的屋顶不漏光（v40；以前只认底面完整的雪层和下半台阶），
 * 树叶上的雪层下面会暗 1 级。天空光往下找光源也按这个算。
 *
 * 实现：按亮度分桶的广度优先（先处理 15 的，再 14 的……）。代价都是正整数，所以一格第一次被取出来时亮度就是最终值，
 * 每格最多展开一次。
 */

/**
 * 状态 → lightBlock / lightEmission（v7 起按状态：洞穴藤蔓有浆果才发光，海泡菜越多越亮，含水的方块挡 1 级光）。
 * 表里一个方块要么是一组值（所有状态一样），要么按状态顺序一个列表。不在表里的（不应该有）按“不透明、不发光”算
 */
export const LIGHT_BLOCK = new Uint8Array(STATE_COUNT).fill(15)
export const LIGHT_EMISSION = new Uint8Array(STATE_COUNT)
for (let s = 0; s < STATE_COUNT; s++) {
  // v14：mod 方块：挡光、发光写在 mod.json 里
  const m = modBlock(NAME_BY_STATE[s] ?? '')
  if (m) {
    LIGHT_BLOCK[s] = m.lightBlock
    LIGHT_EMISSION[s] = m.light
    continue
  }
  const p = (PROPS as unknown as Record<string, number[] | number[][]>)[NAME_BY_STATE[s] ?? '']
  if (!p) continue
  // v8.1：按状态的列表是原版的顺序（tools/vanilla/gen-blocks.py）
  const v = (Array.isArray(p[0]) ? (p as number[][])[vanillaIndex(STATES, s)] : p) as number[]
  LIGHT_BLOCK[s] = v[0]
  LIGHT_EMISSION[s] = v[1]
}

/**
 * 按形状挡光的状态，六个面各挡住哪几个四分之一（v40，原版 getFaceOcclusionShape）：一个面 4 位，顺序是下、上、北、南、西、东。
 * 台阶、楼梯的面都是整整的几个四分之一；从碰撞箱算出来，和原版每一个状态对过。
 */
export const FACES = new Uint32Array(STATE_COUNT)
const SHAPED = /_stairs$|_slab$|^minecraft:(snow|farmland|dirt_path|piston|sticky_piston|piston_head|enchanting_table|end_portal_frame|daylight_detector|lectern|stonecutter|sculk_sensor|calibrated_sculk_sensor|sculk_shrieker)$/
for (let s = 0; s < STATE_COUNT; s++) {
  const name = NAME_BY_STATE[s]
  if (!SHAPED.test(name)) continue
  if (/_slab$/.test(name) && propOf(s, 'type') === 'double') continue
  if (/piston$/.test(name) && propOf(s, 'extended') !== 'true') continue
  if (name === 'minecraft:piston_head') {
    FACES[s] = 15 << (['down', 'up', 'north', 'south', 'west', 'east'].indexOf(propOf(s, 'facing')!) * 4)
    continue
  }
  // 雪层的碰撞箱比看见的矮一层
  const boxes = name === 'minecraft:snow' ? [{ minX: 0, minY: 0, minZ: 0, maxX: 1, maxY: Number(propOf(s, 'layers')) / 8, maxZ: 1 }] : collisionBoxes(s)
  let bits = 0
  for (const b of boxes) {
    const [lo, hi] = [[b.minX, b.minY, b.minZ], [b.maxX, b.maxY, b.maxZ]]
    for (let d = 0; d < 6; d++) {
      const a = [1, 2, 0][d >> 1]
      if (d & 1 ? hi[a] < 1 : lo[a] > 0) continue
      const [u, v] = [a === 0 ? 1 : 0, a === 2 ? 1 : 2]
      for (let i = 0; i < 4; i++) {
        const [p, q] = [(i & 1) / 2, (i >> 1) / 2]
        if (lo[u] <= p && hi[u] >= p + 0.5 && lo[v] <= q && hi[v] >= q + 0.5) bits |= 1 << (d * 4 + i)
      }
    }
  }
  FACES[s] = bits
}
/** 光从 a 往 d 走进 b，被两个面合起来挡住了吗。d：0 下、1 上、2 北、3 南、4 西、5 东 */
export const shut = (f: Uint32Array, a: number, b: number, d: number): boolean => (((f[a] >>> (d * 4)) | (f[b] >>> ((d ^ 1) * 4))) & 15) === 15

/**
 * 一个区域的光照。
 * @param grid  方块，下标 (y * D + z) * W + x，宽 W、深 D、高 H
 * @param sky   是否有天空光（原版 dimension_type 的 has_skylight：主世界有，下界和末地没有）
 * @returns     每格一个字节：低 4 位天空光，高 4 位方块光
 */
export function lightRegion(grid: Uint16Array, W: number, D: number, H: number, sky: boolean, lb = LIGHT_BLOCK, em = LIGHT_EMISSION, occ = FACES): Uint8Array {
  const out = new Uint8Array(grid.length)
  const level = new Uint8Array(grid.length)
  const buckets = new Buckets()

  // ---- 方块光：发光方块是光源
  for (let i = 0; i < grid.length; i++) {
    const e = em[grid[i]]
    if (e > 0) {
      level[i] = e
      buckets.push(e, i)
    }
  }
  spread(grid, level, buckets, W, D, H, lb, occ)
  for (let i = 0; i < grid.length; i++) out[i] = level[i] << 4

  if (!sky) return out

  // ---- 天空光：每列的光源下界（这一格和它上面都是 15）
  level.fill(0)
  const src = skySources(grid, W, D, H, lb, occ)
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) {
      const s = src[z * W + x]
      for (let y = s; y < H; y++) level[(y * D + z) * W + x] = 15
    }
  // 只有挨着“不是 15”的格子的光源格才需要往外扩：每列最下面那一格（往下），以及比旁边那一列的光源高出来的部分（往旁边）
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) {
      const s = src[z * W + x]
      let top = s
      if (x > 0) top = Math.max(top, src[z * W + x - 1])
      if (x < W - 1) top = Math.max(top, src[z * W + x + 1])
      if (z > 0) top = Math.max(top, src[(z - 1) * W + x])
      if (z < D - 1) top = Math.max(top, src[(z + 1) * W + x])
      for (let y = s; y < Math.min(top, H); y++) buckets.push(15, (y * D + z) * W + x)
      if (s > 0 && s === top && s < H) buckets.push(15, (s * D + z) * W + x)
    }
  spread(grid, level, buckets, W, D, H, lb, occ)
  for (let i = 0; i < grid.length; i++) out[i] |= level[i]
  return out
}

/**
 * 每一列的天空光源下界：从上往下第一个 lightBlock ≠ 0 的方块的上面一格；整列都透明则是 0。
 * 底面挡光的方块（雪层、楼梯）：光源停在它这一格
 */
export function skySources(grid: Uint16Array, W: number, D: number, H: number, lb = LIGHT_BLOCK, occ = FACES): Int16Array {
  const src = new Int16Array(W * D)
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) src[z * W + x] = columnSource(grid, (y) => (y * D + z) * W + x, H, lb, occ)
  return src
}

/** 一列的天空光源下界（at(y) 给出这一列第 y 格的下标） */
export function columnSource(grid: Uint16Array, at: (y: number) => number, H: number, lb = LIGHT_BLOCK, occ = FACES): number {
  let y = H - 1
  while (y >= 0 && lb[grid[at(y)]] === 0 && (y === H - 1 || !shut(occ, grid[at(y + 1)], grid[at(y)], 0))) y--
  return y + 1
}

/** 按亮度从高到低扩散（原版 LightEngine.propagateIncrease） */
function spread(grid: Uint16Array, level: Uint8Array, buckets: Buckets, W: number, D: number, H: number, lb: Uint8Array, occ: Uint32Array): void {
  const plane = W * D
  for (let l = 15; l >= 2; l--) {
    const q = buckets.take(l)
    for (let k = 0; k < q.length; k++) {
      const i = q[k]
      if (level[i] !== l) continue // 后来又被更亮的光照到了，这条作废
      const x = i % W
      const z = Math.floor(i / W) % D
      const y = Math.floor(i / plane)
      const b = grid[i]
      if (x > 0 && !shut(occ, b, grid[i - 1], 4)) relax(i - 1)
      if (x < W - 1 && !shut(occ, b, grid[i + 1], 5)) relax(i + 1)
      if (z > 0 && !shut(occ, b, grid[i - W], 2)) relax(i - W)
      if (z < D - 1 && !shut(occ, b, grid[i + W], 3)) relax(i + W)
      if (y > 0 && !shut(occ, b, grid[i - plane], 0)) relax(i - plane)
      if (y < H - 1 && !shut(occ, b, grid[i + plane], 1)) relax(i + plane)
    }
    function relax(n: number) {
      if (l - 1 <= level[n]) return
      const nl = l - Math.max(1, lb[grid[n]])
      if (nl > level[n]) {
        level[n] = nl
        if (nl > 1) buckets.push(nl, n) // 1 再往外就是 0，不用再扩
      }
    }
  }
}

/** 16 个桶，每个是一段可增长的 Int32Array */
class Buckets {
  private data: Int32Array[] = Array.from({ length: 16 }, () => new Int32Array(1024))
  private len = new Int32Array(16)
  push(l: number, i: number): void {
    let a = this.data[l]
    if (this.len[l] === a.length) {
      const b = new Int32Array(a.length * 2)
      b.set(a)
      this.data[l] = a = b
    }
    a[this.len[l]++] = i
  }
  /** 取出一个桶（处理期间新进来的同级元素也会被取到：桶在处理时只会收到更低的级别） */
  take(l: number): Int32Array {
    const a = this.data[l].subarray(0, this.len[l])
    this.len[l] = 0
    return a
  }
}

/** 区块光照的布局：16×16 加四周各 1 格（网格生成要用到邻居的亮度），下标 ((y * 18) + z + 1) * 18 + x + 1 */
export const LP = 18

/**
 * 一个区块的光照：输入周围 3×3 个区块的最终方块（下标 (y * 16 + z) * 16 + x，顺序先 z 后 x），
 * 输出中心区块加四周一圈（18×18 列）的光照。
 * 光最多传 15 格，3×3 足够让中心区块和它外面的一圈都是精确值。
 */
export function lightChunk(chunks: Uint16Array[], H: number, sky: boolean, lb = LIGHT_BLOCK, em = LIGHT_EMISSION, occ = FACES): Uint8Array {
  const W = 48
  const grid = new Uint16Array(W * W * H)
  for (let dz = 0; dz < 3; dz++)
    for (let dx = 0; dx < 3; dx++) {
      const c = chunks[dz * 3 + dx]
      for (let y = 0; y < H; y++)
        for (let z = 0; z < 16; z++) grid.set(c.subarray((y * 16 + z) * 16, (y * 16 + z) * 16 + 16), (y * W + dz * 16 + z) * W + dx * 16)
    }
  const all = lightRegion(grid, W, W, H, sky, lb, em, occ)
  const out = new Uint8Array(LP * LP * H)
  for (let y = 0; y < H; y++)
    for (let z = 0; z < LP; z++) out.set(all.subarray((y * W + 15 + z) * W + 15, (y * W + 15 + z) * W + 15 + LP), (y * LP + z) * LP)
  return out
}

/**
 * 网格生成要的 18³ 光照邻域（下标同 mesher 的 nIndex）：从区块的 18×18 列光照里取第 sy 个 section 和上下各一层。
 * 世界底下当成全黑，世界顶上面是露天（有天空光的维度是 15）
 */
export function fillLightHood(light: Uint8Array, H: number, sy: number, sky: boolean, out: Uint8Array): void {
  const N = 18
  for (let ly = -1; ly <= 16; ly++) {
    const y = sy * 16 + ly
    const dst = (ly + 1) * N * N
    if (y < 0) out.fill(0, dst, dst + N * N)
    else if (y >= H) out.fill(sky ? 15 : 0, dst, dst + N * N)
    else out.set(light.subarray(y * LP * LP, (y + 1) * LP * LP), dst)
  }
}
