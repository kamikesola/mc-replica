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
  'entity/chicken': { base: [245, 245, 245], parts: { beak: [235, 170, 40], red_thing: [200, 30, 30], leg: [230, 160, 40] } }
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
        // 牛：大块的白斑
        const spot = spots && noise(x >> 2, y >> 2) > 0.62
        set(x, y, spot ? spots : c, 0.9 + noise(x, y) * 0.15)
      }
  }
  for (const p of def.parts) {
    const pc: RGB = style.parts?.[p.name] ?? (p.name.endsWith('leg') && style.parts?.leg ? style.parts.leg : style.base)
    for (const c of p.cubes) {
      const tiny = c[5] * c[6] * c[7] <= 3 // 角这种很小的块
      const color = tiny && style.parts?.horn ? style.parts.horn : pc
      for (const f of cubeFaces(c)) rect(f.uvs[1][0], f.uvs[0][1], f.uvs[0][0], f.uvs[2][1], color, def.texture === 'entity/cow/cow' && !tiny ? [235, 235, 230] : undefined)
    }
  }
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
  eye(0, Math.floor(h / 2) - 1)
  eye(w - 2, Math.floor(h / 2) - 1)
  if (texture === 'entity/cow/cow') for (let x = 2; x < w - 2; x++) for (let y = h - 3; y < h; y++) set(fx + x, fy + y, [200, 170, 150])
  if (texture === 'entity/sheep/sheep') for (let x = 2; x < w - 2; x++) set(fx + x, fy + h - 2, [150, 110, 100])
}
