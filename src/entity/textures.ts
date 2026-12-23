import { cubeFaces, type Cube, type ModelDef } from './models'

/**
 * 没有资源包时动物的贴图（v11）：按模型的盒子 UV 自己画一张（原版贴图是 Mojang 的，不放进仓库）。
 * 每个面填底色 + 一点杂色，脸上画眼睛、鼻子；有资源包时 render.ts 会用原版贴图盖掉它。
 */

type RGB = [number, number, number]

const COLORS: Record<string, { base: RGB; parts?: Record<string, RGB> }> = {
  'entity/pig/pig': { base: [244, 182, 186] },
  'entity/cow/cow': { base: [70, 52, 40], parts: { horn: [220, 220, 210] } },
  'entity/sheep/sheep': { base: [216, 180, 160] },
  'entity/sheep/sheep_fur': { base: [236, 236, 236] },
  'entity/chicken': { base: [245, 245, 245], parts: { beak: [235, 170, 40], red_thing: [200, 30, 30], leg: [230, 160, 40] } },
  // v11.1 怪物：绿皮肤、青衣服、蓝裤子的僵尸；灰白的骷髅；绿色的苦力怕；深褐色的蜘蛛
  'entity/zombie/zombie': { base: [92, 140, 72], parts: { body: [40, 150, 160], leg: [70, 60, 160] } },
  'entity/skeleton/skeleton': { base: [196, 196, 196] },
  'entity/creeper/creeper': { base: [94, 170, 74] },
  'entity/spider/spider': { base: [56, 46, 40], parts: { body1: [48, 40, 34] } },
  'entity/spider_eyes': { base: [0, 0, 0] },
  'entity/minecart': { base: [112, 112, 118] }
}

/** 确定的杂色：同一个像素每次画出来一样 */
function noise(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) & 255) / 255
}

export function paintTexture(def: ModelDef): HTMLCanvasElement | OffscreenCanvas {
  const [w, h] = def.size
  const canvas = typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: w, height: h }) : new OffscreenCanvas(w, h)
  const g = canvas.getContext('2d') as CanvasRenderingContext2D
  const img = g.createImageData(w, h)
  if (def.texture === 'entity/creeper/creeper_armor') {
    // v20：闪电苦力怕身上的电：首尾相接的蓝色波纹
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const a = Math.sin(((x + y * 2) / 64) * Math.PI * 4) + Math.sin(((x * 3 - y * 2) / 64) * Math.PI * 2) + noise(x, y) * 0.8
        const k = Math.max(0, Math.min(1, a * 0.7))
        img.data.set([40 * k, 130 * k, 255 * k, 255], (y * w + x) * 4)
      }
    g.putImageData(img, 0, 0)
    return canvas as HTMLCanvasElement
  }
  const style = COLORS[def.texture] ?? { base: [200, 200, 200] as RGB }
  const set = (x: number, y: number, c: RGB, k = 1) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return
    const i = (y * w + x) * 4
    img.data[i] = Math.min(255, c[0] * k)
    img.data[i + 1] = Math.min(255, c[1] * k)
    img.data[i + 2] = Math.min(255, c[2] * k)
    img.data[i + 3] = 255
  }
  const rect = (u0: number, v0: number, u1: number, v1: number, c: RGB, spots?: RGB) => {
    for (let y = Math.min(v0, v1); y < Math.max(v0, v1); y++)
      for (let x = Math.min(u0, u1); x < Math.max(u0, u1); x++) {
        // 牛：大块的白斑；苦力怕：一块块深浅不一的绿
        const spot = spots && noise(x >> 2, y >> 2) > 0.62
        const mottled = def.texture === 'entity/creeper/creeper' ? 0.75 + noise(x >> 1, y >> 1) * 0.4 : 0.9 + noise(x, y) * 0.15
        set(x, y, spot ? spots : c, mottled)
      }
  }
  // 蜘蛛的眼睛：只画眼睛，别的地方透明
  if (def.texture === 'entity/spider_eyes') {
    spiderEyes(def.parts[0].cubes[0], set)
    g.putImageData(img, 0, 0)
    return canvas as HTMLCanvasElement
  }
  for (const p of def.parts) {
    if (p.name === 'hat') continue // 帽子那一层透明（原版僵尸的贴图上也是空的）
    const pc: RGB = style.parts?.[p.name] ?? (p.name.endsWith('leg') && style.parts?.leg ? style.parts.leg : style.base)
    for (const c of p.cubes) {
      const tiny = c[5] * c[6] * c[7] <= 3 // 角这种很小的块
      const color = tiny && style.parts?.horn ? style.parts.horn : pc
      for (const f of cubeFaces(c)) rect(f.uvs[1][0], f.uvs[0][1], f.uvs[0][0], f.uvs[2][1], color, def.texture === 'entity/cow/cow' && !tiny ? [235, 235, 230] : undefined)
    }
  }
  // v25：矿车：每块板四周一圈深色的边，中间两道横的凹槽
  if (def.texture === 'entity/minecart') minecartPlates(def, set)
  // 脸：头的第一个块的北面（模型的 -z），画眼睛和鼻子
  const head = def.parts.find((p) => p.name === 'head')?.cubes[0]
  if (head && def.texture !== 'entity/sheep/sheep_fur') face(head, def.texture, set)
  // 猪鼻子：鼻子那个块的正面颜色深一点，两个鼻孔
  const snout = def.texture === 'entity/pig/pig' ? def.parts[0].cubes[1] : undefined
  if (snout) {
    const [u, v, , , , w, h, d] = snout
    for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) set(u + d + x, v + d + y, [225, 130, 140])
    set(u + d, v + d + 1, [120, 50, 60])
    set(u + d + w - 1, v + d + 1, [120, 50, 60])
  }
  g.putImageData(img, 0, 0)
  return canvas as HTMLCanvasElement
}

function minecartPlates(def: ModelDef, set: (x: number, y: number, c: RGB, k?: number) => void): void {
  for (const c of [def.parts[0].cubes[0], def.parts[1].cubes[0]])
    for (const f of cubeFaces(c)) {
      const [x0, x1] = [f.uvs[1][0], f.uvs[0][0]].sort((a, b) => a - b)
      const [y0, y1] = [f.uvs[0][1], f.uvs[2][1]].sort((a, b) => a - b)
      if (x1 - x0 < 8 || y1 - y0 < 4) continue
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const edge = Math.min(x - x0, x1 - 1 - x, y - y0, y1 - 1 - y)
          if (edge === 0) set(x, y, [70, 70, 76], 0.95 + noise(x, y) * 0.1)
          else if (edge === 1 && y === y0 + 1) set(x, y, [150, 150, 158])
          else if ((y - y0) % 4 === 0) set(x, y, [92, 92, 98])
        }
    }
}

function face(c: Cube, texture: string, set: (x: number, y: number, c: RGB, k?: number) => void): void {
  const [u, v, , , , w, h, d] = c
  const fx = u + d // 脸的左上角
  const fy = v + d
  const eye = (x: number, y: number) => {
    set(fx + x, fy + y, [255, 255, 255])
    set(fx + x + 1, fy + y, [20, 20, 20])
  }
  if (texture === 'entity/chicken') {
    set(fx, fy + 1, [20, 20, 20])
    set(fx + w - 1, fy + 1, [20, 20, 20])
    return
  }
  const dark: RGB = [16, 16, 16]
  const px = (pts: [number, number][], c: RGB) => pts.forEach(([x, y]) => set(fx + x, fy + y, c))
  if (texture === 'entity/creeper/creeper') {
    // 苦力怕的脸：两只方眼睛，下面一张“凸”字形的嘴
    px([[1, 2], [2, 2], [1, 3], [2, 3], [5, 2], [6, 2], [5, 3], [6, 3], [3, 4], [4, 4], [3, 5], [4, 5], [2, 5], [5, 5], [2, 6], [5, 6], [2, 7], [5, 7], [3, 6], [4, 6]], dark)
    return
  }
  if (texture === 'entity/zombie/zombie') {
    px([[1, 4], [2, 4], [5, 4], [6, 4]], dark)
    px([[2, 6], [3, 6], [4, 6], [5, 6]], [60, 90, 50])
    return
  }
  if (texture === 'entity/skeleton/skeleton') {
    px([[1, 3], [2, 3], [1, 4], [2, 4], [5, 3], [6, 3], [5, 4], [6, 4], [3, 5], [4, 5]], [40, 40, 40])
    px([[1, 6], [2, 6], [3, 6], [4, 6], [5, 6], [6, 6]], [90, 90, 90])
    return
  }
  if (texture === 'entity/spider/spider') {
    spiderEyes(c, set)
    return
  }
  eye(0, Math.floor(h / 2) - 1)
  eye(w - 2, Math.floor(h / 2) - 1)
  if (texture === 'entity/cow/cow') for (let x = 2; x < w - 2; x++) for (let y = h - 3; y < h; y++) set(fx + x, fy + y, [200, 170, 150])
  if (texture === 'entity/sheep/sheep') for (let x = 2; x < w - 2; x++) set(fx + x, fy + h - 2, [150, 110, 100])
}

/** 蜘蛛头正面的 8 只红眼睛（两只大的、六只小的） */
function spiderEyes(c: Cube, set: (x: number, y: number, c: RGB, k?: number) => void): void {
  const [u, v, , , , , , d] = c
  const fx = u + d
  const fy = v + d
  const red: RGB = [200, 20, 20]
  for (const [x, y] of [[1, 3], [2, 3], [5, 3], [6, 3], [1, 2], [6, 2], [2, 1], [5, 1], [3, 2], [4, 2]]) set(fx + x, fy + y, red)
}
