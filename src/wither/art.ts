import type { ModelDef } from '../entity/models'
import { eachPixel, type Put } from '../entity/petArt'
import type { RGB } from '../entity/textures'
import { WITHER_MODEL, WITHER_SKULL } from './models'

/**
 * 凋灵的贴图（v41），没有资源包时用，全是自己画的：熏黑的骨头，有裂纹，眼睛和嘴里透着暗绿的光。
 * 伤不到的那 11 秒是同一张图换成发白的蓝色；护甲是一圈圈斜着的光纹，会滚动。
 */
const SOOT = { bone: [44, 41, 48] as RGB, crack: [22, 20, 25] as RGB, edge: [66, 62, 72] as RGB, glow: [150, 214, 168] as RGB }
const PALE = { bone: [142, 166, 196] as RGB, crack: [98, 124, 164] as RGB, edge: [196, 214, 236] as RGB, glow: [250, 252, 255] as RGB }

export const isWitherTexture = (t: string): boolean => t.startsWith('entity/wither/')

export function paintWither(def: ModelDef, put: Put, noise: (x: number, y: number) => number): void {
  if (def.texture.endsWith('_armor')) {
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++) {
        // 几道细细的弯线，别的地方是空的
        const line = (a: number) => Math.abs(Math.sin(a)) ** 9
        const bend = Math.sin((y * Math.PI) / 16) * 0.7
        const k = Math.min(1, line((x + y) * (Math.PI / 16) + bend) + line((x - y * 2) * (Math.PI / 32) - bend) * 0.8) * (0.8 + noise(x >> 1, y >> 1) * 0.2)
        put(x, y, [120 * k, 170 * k, 255 * k])
      }
    return
  }
  const c = def.texture.endsWith('_invulnerable') ? PALE : SOOT
  // 身子和扔出去的头颅画在同一张上
  for (const p of [...WITHER_MODEL.parts, { ...WITHER_SKULL.parts[0], name: 'skull' }])
    for (const cube of p.cubes)
      eachPixel(def, cube, (face, i, j, w, h, x, y) => {
        const skull = /head|skull/.test(p.name)
        if (skull && face === 'front') {
          const big = w === 8
          const eyes = big ? j === 3 && (i === 1 || i === 2 || i === 5 || i === 6) : j === 2 && (i === 0 || i === 1 || i === 4 || i === 5)
          if (eyes) return put(x, y, c.glow)
          if (big ? j === 2 && i > 0 && i < 7 && i !== 3 && i !== 4 : false) return put(x, y, c.crack)
          if (j === h - 2 && i > 0 && i < w - 1) return put(x, y, i % 2 ? c.glow : c.crack, 0.8)
        }
        const n = noise(x, y)
        const rim = j === 0 || i === 0 || i === w - 1
        put(x, y, n > 0.88 ? c.crack : rim && n > 0.35 ? c.edge : c.bone, 0.88 + n * 0.24)
      })
}
