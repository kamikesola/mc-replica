import type { ModelDef } from './models'
import type { RGB } from './textures'

/**
 * 船、三叉戟、盾牌的贴图（v38），没有资源包时用，全是自己画的：
 *   船      一条条木板，板缝深一点，船帮上沿亮一道；箱子是深一点的木头，锁是灰的
 *   三叉戟  青绿色的杆，每隔几格一道亮的箍，叉尖浅一些
 *   盾牌    竖着的木板，四周一圈铁边，中间一颗铁钉
 */
const WOOD: Record<string, RGB> = {
  oak: [178, 142, 86],
  spruce: [118, 86, 50],
  birch: [204, 186, 128],
  jungle: [168, 122, 84],
  acacia: [180, 96, 52],
  cherry: [230, 180, 172],
  dark_oak: [74, 48, 24],
  pale_oak: [226, 216, 212],
  mangrove: [126, 58, 52],
  bamboo: [204, 178, 84]
}
/** 图标也用这几种颜色 */
export const woodColor = (wood: string): RGB => WOOD[wood] ?? WOOD.oak

type Put = (x: number, y: number, c: RGB, k?: number, a?: number) => void
type Rects = (c: ModelDef['parts'][number]['cubes'][number]) => [number, number, number, number][]

export const isGearTexture = (texture: string): boolean => /^entity\/((chest_)?boat\/|trident|shield_base)/.test(texture)

export function paintGear(def: ModelDef, put: Put, rects: Rects, noise: (x: number, y: number) => number): void {
  const [, dir, name] = def.texture.split('/')
  const wood = name ? woodColor(name) : null
  for (const p of def.parts)
    for (const c of p.cubes)
      for (const [x0, y0, x1, y1] of rects(c)) {
        const [w, h] = [x1 - x0, y1 - y0]
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) {
            const [i, j] = [x - x0, y - y0]
            const grain = 0.94 + noise(x >> 1, y) * 0.12
            if (dir === 'trident') {
              const spike = !p.name.startsWith('pole')
              put(x, y, spike ? (j === 0 ? [206, 244, 232] : [104, 178, 164]) : j % 6 === 1 ? [150, 214, 196] : [54, 122, 116], grain)
            } else if (dir === 'trident_riptide') {
              // 斜着往上绕的水纹，中间透明
              const a = Math.sin(((x + y * 1.5) / 16) * Math.PI * 2) + noise(x, y) * 0.5
              if (a > 0.35) put(x, y, [150, 214, 230], 1, Math.min(220, 90 + a * 90))
            } else if (dir === 'shield_base_nopattern') {
              const edge = Math.min(i, w - 1 - i, j, h - 1 - j)
              const plate = p.name === 'plate' && w > 8 && h > 16
              if (p.name === 'handle') put(x, y, [92, 64, 34], grain)
              else if (!plate) put(x, y, [138, 138, 142], grain)
              else if (edge === 0) put(x, y, j === 0 || i === 0 ? [186, 186, 190] : [112, 112, 118])
              else if (Math.abs(i - (w - 1) / 2) < 1.2 && Math.abs(j - (h - 1) / 2) < 1.2) put(x, y, [176, 176, 182])
              else put(x, y, i % 3 === 0 ? [104, 74, 40] : [142, 104, 60], grain)
            } else if (p.name.startsWith('chest')) {
              const edge = Math.min(i, w - 1 - i, j, h - 1 - j)
              put(x, y, p.name === 'chest_lock' ? [150, 150, 154] : edge === 0 ? [74, 48, 20] : j % 4 === 0 ? [138, 96, 42] : [164, 118, 56], grain)
            } else if (p.name.endsWith('paddle')) put(x, y, wood!, (w > 8 || h > 8 ? 1.02 : 0.9) * grain)
            else {
              // 木板沿着长边走，每 4 像素一条缝
              const along = w >= h
              const [s, t] = along ? [j, i] : [i, j]
              const seam = s % 4 === 3 || (t + (s >> 2) * 7) % 15 === 0
              put(x, y, wood!, (seam ? 0.72 : s % 4 === 0 ? 1.08 : 1) * grain)
            }
          }
      }
}
