import { modData, mods } from '../mod/content'
import { TRIM_PATTERNS } from '../items/trims'

/**
 * 纹饰长什么样（v33）。原版的贴图是 Mojang 的，不放进仓库：18 种样式都是自己画的，名字对得上，花纹不一样。
 *
 * 一张纹饰 = 和盔甲贴图同样大小（64×32）的一张“深浅图”：0 没有，1（最亮）到 8（最暗），上色时换成材料的 8 种颜色
 * （和原版的做法一样：一张灰度图 + 一条调色板）。
 *
 * 每种样式是一个函数：盔甲某一面上的一个像素要不要画。深浅自动算：花纹的上沿亮，下沿暗。
 * mod 的样式有两种给法：
 *   zip 里的 assets/<ns>/textures/trims/entity/humanoid/<名字>.png（和 humanoid_leggings/），原版资源包的格式
 *   trim_pattern 的 JSON 里写 "art"：几行字符画，画在盔甲的每一面正中间（# 普通，+ 亮，- 暗）
 */

export type TrimPart = 'helmet' | 'chestplate' | 'sleeves' | 'leggings' | 'boots'
export const [MASK_W, MASK_H] = [64, 32]

/** 盔甲盖住的每一面：[x0, y0, x1, y1]。和 textures.ts 的 paintArmor 盖住的地方一致 */
const FACES: Record<TrimPart, [number, number, number, number][]> = {
  helmet: [[0, 8, 8, 16], [8, 8, 16, 11], [16, 8, 24, 16], [24, 8, 32, 16], [8, 0, 16, 8]],
  chestplate: [[16, 20, 20, 32], [20, 21, 28, 32], [28, 20, 32, 32], [32, 20, 40, 32]],
  sleeves: [[40, 20, 44, 26], [44, 20, 48, 26], [48, 20, 52, 26], [52, 20, 56, 26]],
  boots: [[0, 26, 4, 32], [4, 26, 8, 32], [8, 26, 12, 32], [12, 26, 16, 32]],
  leggings: [[16, 27, 20, 32], [20, 27, 28, 32], [28, 27, 32, 32], [32, 27, 40, 32], [0, 20, 4, 29], [4, 20, 8, 29], [8, 20, 12, 29], [12, 20, 16, 29]]
}

/** u、v：在这一面上的位置；w、h：这一面多大 */
type Motif = (u: number, v: number, w: number, h: number) => boolean
/** 离中线多远：0 = 正中间（偶数宽的面中间两格都是 0） */
const off = (u: number, w: number): number => Math.floor(Math.abs(u - (w - 1) / 2))
const MOTIFS: Record<string, Motif> = {
  // 一排排铆钉，中间一道竖缝
  bolt: (u, v, w, h) => ((v === 0 || v === h - 1) && u % 3 === 0) || (off(u, w) === 0 && v > 1 && v < h - 2 && v % 3 !== 0),
  // 两道波浪
  coast: (u, v, _w, h) => [Math.floor(h / 3), Math.floor((h * 2) / 3) + 1].some((y) => v === y + [0, 1, 1, 0][u & 3] - 1),
  // 斜着的沙脊
  dune: (u, v) => (u + v * 2) % 7 < 2,
  // 一只眼睛
  eye: (u, v, w, h) => {
    const [x, y] = [off(u, w), off(v, h)]
    return x + y * 2 === Math.floor(w / 2) - 1 || (x === 0 && y === 0) || (y === 0 && x === Math.floor(w / 2) - 1)
  },
  // 一个个旋涡
  flow: (u, v) => ['.##.', '#..#', '#.#.', '...#', '##..'][v % 5]?.[(u + (Math.floor(v / 5) & 1) * 2) & 3] === '#',
  // 上下两圈箍，中间一排扣子
  host: (u, v, w, h) => v === 1 || v === h - 2 || (off(u, w) === 0 && v % 2 === 1),
  // 往上指的人字
  raiser: (u, v, w) => (v + 12 - off(u, w)) % 4 === 0,
  // 一根根肋骨，中间空一条
  rib: (u, v, w) => v % 3 === 1 && off(u, w) > 0,
  // 四周一圈框
  sentry: (u, v, w, h) => u === 0 || v === 0 || u === w - 1 || v === h - 1,
  // 台阶
  shaper: (u, v) => ((u >> 1) + (v >> 1)) % 3 === 0,
  // 密密的格子
  silence: (u, v, w, h) => (off(u, w) % 2 === 1 && v !== 0) || (v % 4 === 0 && h > 4) || (h <= 4 && v === h - 1),
  // 一个猪鼻子
  snout: (u, v, w, h) => {
    const [x, y] = [off(u, w), off(v, h)]
    const [a, b] = [Math.min(3, Math.floor(w / 2) - 1), Math.min(2, Math.floor((h - 1) / 2))]
    return x <= a && y <= b && (x === a || y === b || (x === Math.max(0, a - 2) && y === 0))
  },
  // 尖塔：底下宽，往上收
  spire: (u, v, w, h) => off(u, w) <= Math.floor((v * Math.floor(w / 2)) / h) - 1 || (off(u, w) === 0 && v > 0),
  // 垂下来的一片片鳞
  tide: (u, v) => [0, 1, 1, 0][(u + (Math.floor(v / 4) & 1) * 2) & 3] + 1 === v % 4 || v === 0,
  // 一个叉
  vex: (u, v, w, h) => Math.abs(off(u, w) - Math.round((off(v, h) * Math.floor(w / 2)) / Math.ceil(h / 2))) === 0,
  // 四个角
  ward: (u, v, w, h) => {
    const [x, y] = [Math.min(u, w - 1 - u), Math.min(v, h - 1 - v)]
    return (x === 0 && y < 3) || (y === 0 && x < 2) || (off(u, w) === 0 && off(v, h) === 0)
  },
  // 罗盘：一个十字，四头点一点
  wayfinder: (u, v, w, h) => (off(u, w) === 0 && off(v, h) < 3) || (off(v, h) === 0 && off(u, w) < 3) || (off(u, w) === Math.floor(w / 2) - 1 && off(v, h) === Math.floor((h - 1) / 2)),
  // 垂下来的藤
  wild: (u, v, w, h) => v < 1 + ((u * 5 + w) % 7) * (h / 8) && u % 2 === 0
}
/** 没见过的样式（mod 没给画） */
const PLAIN: Motif = (_u, v, _w, h) => v === 0 || v === h - 1

interface Art {
  /** 字符画 */
  art?: string[]
  /** PNG 解出来的整张深浅图：外面一层、护腿一层 */
  outer?: Uint8Array
  inner?: Uint8Array
}
const MOD_ART = new Map<string, Art>()
for (const [id, json] of modData('trim_pattern')) {
  const art = (json as { art?: unknown }).art
  if (Array.isArray(art) && art.every((r) => typeof r === 'string')) MOD_ART.set((TRIM_PATTERNS.get(id) ?? { asset: id }).asset, { art })
}
for (const m of mods())
  for (const [path, v] of Object.entries(m.files)) {
    const hit = /^assets\/([a-z0-9_.-]+)\/trims\/humanoid(_leggings)?\/(.+)$/.exec(path)
    if (!hit || typeof v !== 'string') continue
    const id = `${hit[1]}:${hit[3]}`
    MOD_ART.set(id, { ...MOD_ART.get(id), [hit[2] ? 'inner' : 'outer']: Uint8Array.from(atob(v), (c) => c.charCodeAt(0)) })
  }

const cache = new Map<string, Uint8Array>()
/** 一种样式在盔甲贴图上的深浅图。leggings：护腿那一张（原版也是分两张） */
export function trimMask(pattern: string, leggings: boolean): Uint8Array {
  const asset = TRIM_PATTERNS.get(pattern)?.asset ?? pattern
  const key = `${asset}|${leggings}`
  const hit = cache.get(key)
  if (hit) return hit
  const own = MOD_ART.get(asset)
  let out = leggings ? own?.inner : own?.outer
  if (!out) {
    out = new Uint8Array(MASK_W * MASK_H)
    for (const part of leggings ? (['leggings'] as const) : (['helmet', 'chestplate', 'sleeves', 'boots'] as const)) for (const f of FACES[part]) (own?.art ? drawArt : drawMotif)(out, f, own?.art ?? (MOTIFS[asset.replace('minecraft:', '')] ?? PLAIN))
  }
  cache.set(key, out)
  return out
}

function drawMotif(out: Uint8Array, [x0, y0, x1, y1]: number[], motif: string[] | Motif): void {
  const m = motif as Motif
  const [w, h] = [x1 - x0, y1 - y0]
  const on = (u: number, v: number) => u >= 0 && v >= 0 && u < w && v < h && m(u, v, w, h)
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) if (on(u, v)) out[(y0 + v) * MASK_W + x0 + u] = !on(u, v - 1) ? 2 : !on(u, v + 1) ? 5 : 3
}
/** 字符画放在这一面正中间，超出去的不要 */
function drawArt(out: Uint8Array, [x0, y0, x1, y1]: number[], art: string[] | Motif): void {
  const rows = art as string[]
  const width = Math.max(...rows.map((r) => r.length))
  const [dx, dy] = [x0 + Math.floor((x1 - x0 - width) / 2), y0 + Math.floor((y1 - y0 - rows.length) / 2)]
  rows.forEach((r, v) =>
    [...r].forEach((c, u) => {
      const k = { '#': 3, '+': 1, '-': 6 }[c]
      if (k && dx + u >= x0 && dx + u < x1 && dy + v >= y0 && dy + v < y1) out[(dy + v) * MASK_W + dx + u] = k
    })
  )
}

/** 材料的 8 种颜色，从亮到暗。dark：和盔甲同一种材料，整体压暗 */
export function trimShades(color: string, dark: boolean): [number, number, number][] {
  const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
  return [1.5, 1.22, 1, 0.86, 0.72, 0.58, 0.44, 0.3].map((k) => rgb.map((v) => Math.round((k > 1 ? v + (255 - v) * (k - 1) : v * k) * (dark ? 0.55 : 1))) as [number, number, number])
}

/** 图标（16×16）上点缀哪些像素：[x, y, 深浅]。和原版一样，图标不分样式 */
export const ICON_TRIM: Record<string, [number, number, number][]> = {
  helmet: [[5, 6, 3], [6, 7, 2], [7, 7, 1], [8, 7, 1], [9, 7, 2], [10, 6, 3], [7, 6, 2], [8, 6, 3], [7, 5, 3], [8, 5, 4]],
  chestplate: [[5, 5, 2], [6, 6, 2], [7, 7, 1], [8, 7, 2], [9, 6, 3], [10, 5, 3], [7, 8, 3], [8, 8, 4], [4, 4, 3], [11, 4, 4]],
  leggings: [[4, 2, 2], [5, 2, 2], [6, 2, 1], [7, 3, 1], [8, 3, 2], [9, 2, 2], [10, 2, 3], [11, 2, 4], [4, 9, 3], [11, 9, 4]],
  boots: [[3, 6, 2], [4, 6, 1], [5, 6, 3], [10, 6, 2], [11, 6, 1], [12, 6, 3], [4, 8, 3], [11, 8, 3]]
}
