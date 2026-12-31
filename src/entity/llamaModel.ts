import type * as THREE from 'three'
import { carpetOf, Llama, LLAMA_COATS, type TraderLlama } from './llama'
import type { Mob } from './mob'
import { DYE } from './mob'
import type { Cube, ModelDef, PartDef } from './models'
import { eachPixel, type Put } from './petArt'
import type { Stride } from './petRender'
import type { RGB } from './textures'
import { DYE_RGB } from '../village/trades'

/** 羊驼的样子（v51）：方块多大、在哪照记得的原版客户端写（手上只有服务端，没有对照过），贴图是自己画的。背上的地毯是同样的模型胀大半格再套一层 */

const HALF = Math.PI / 2
const leg = (name: string, x: number, z: number, g: number): PartDef => ({ name, pivot: [x, 10, z], cubes: [[29, 29, -2, 0, -2, 4, 14, 4, g]] as Cube[] })
const parts = (g = 0): PartDef[] => [
  { name: 'head', pivot: [0, 7, -6], cubes: [[0, 0, -2, -14, -10, 4, 4, 9, g], [0, 14, -4, -16, -6, 8, 18, 6, g], [17, 0, -4, -19, -4, 3, 3, 2, g], [17, 0, 1, -19, -4, 3, 3, 2, g]] },
  { name: 'body', pivot: [0, 5, 2], rot: [HALF, 0, 0], cubes: [[29, 0, -6, -10, -7, 12, 18, 10, g]] },
  { name: 'right_chest', pivot: [-8.5, 3, 3], rot: [0, HALF, 0], cubes: [[45, 28, -3, 0, 0, 8, 8, 3, g]] },
  { name: 'left_chest', pivot: [5.5, 3, 3], rot: [0, HALF, 0], cubes: [[45, 41, -3, 0, 0, 8, 8, 3, g]] },
  leg('right_hind_leg', -3.5, 6, g),
  leg('left_hind_leg', 3.5, 6, g),
  leg('right_front_leg', -3.5, -5, g),
  leg('left_front_leg', 3.5, -5, g)
]
const skin = (coat: string): ModelDef => ({ texture: `entity/llama/${coat}`, size: [128, 64], parts: parts() })
const SKINS = LLAMA_COATS.map(skin)
export const LLAMA = SKINS[0]
const decors = new Map<string, ModelDef>()
const decor = (name: string): ModelDef => {
  let d = decors.get(name)
  if (!d) decors.set(name, (d = { texture: `entity/equipment/llama_body/${name}`, size: [128, 64], parts: parts(0.5) }))
  return d
}

export const llamaSkin = (m: Llama): ModelDef => SKINS[m.coat] ?? LLAMA
export const llamaKey = (m: Llama): string => `${m.coat},${m.armor?.item ?? ''}`
/** 背上的地毯；商人的羊驼不铺也有自己的一套 */
export function llamaLayers(m: Llama): { def: ModelDef }[] {
  const c = carpetOf(m.armor?.item)
  return c ? [{ def: decor(c) }] : m.kind === 'trader_llama' ? [{ def: decor('trader_llama') }] : []
}
export const isLlama = (m: Mob): m is Llama | TraderLlama => m instanceof Llama

export function poseLlama(m: Llama, get: Map<string, THREE.Object3D>, { pos, speed, headYaw, pitch }: Stride): void {
  get.get('head')!.rotation.set(pitch, headYaw, 0)
  const swing = (phase: number) => Math.cos(pos * 0.6662 + phase) * 1.4 * speed
  get.get('right_hind_leg')!.rotation.x = get.get('left_front_leg')!.rotation.x = swing(0)
  get.get('left_hind_leg')!.rotation.x = get.get('right_front_leg')!.rotation.x = swing(Math.PI)
  for (const n of ['right_chest', 'left_chest']) get.get(n)!.visible = m.chested
}

// ---------------------------------------------------------------- 画

export const isLlamaTexture = (t: string): boolean => /^entity\/(llama\/|equipment\/llama_body\/)/.test(t)

const COAT: Record<string, [RGB, RGB]> = {
  creamy: [[222, 196, 150], [192, 162, 114]],
  white: [[232, 228, 220], [204, 198, 188]],
  brown: [[132, 86, 54], [102, 64, 40]],
  gray: [[150, 148, 150], [116, 114, 118]]
}
const dim = (c: RGB, k: number): RGB => c.map((v) => Math.round(v * k)) as RGB

export function paintLlama(def: ModelDef, put: Put, noise: (x: number, y: number) => number): void {
  const [, , last, name] = def.texture.split('/')
  const k = (x: number, y: number) => 0.92 + noise(x, y) * 0.16
  if (def.texture.startsWith('entity/llama/')) {
    const [fur, dark] = COAT[last]
    for (const p of def.parts)
      p.cubes.forEach((c, n) =>
        eachPixel(def, c, (face, i, j, w, h, x, y) => {
          if (p.name.endsWith('chest')) {
            const edge = i === 0 || j === 0 || i === w - 1 || j === h - 1
            return put(x, y, edge ? [92, 62, 34] : j === 3 && face === 'back' && (i === 3 || i === 4) ? [180, 180, 184] : [150, 108, 60], k(x, y))
          }
          if (p.name.endsWith('leg')) return put(x, y, j >= h - 2 || face === 'bottom' ? [70, 54, 44] : j > 8 ? dark : fur, k(x, y))
          if (p.name === 'body') return put(x, y, noise(x >> 1, y >> 1) > 0.62 ? dark : fur, k(x, y))
          // 头：0 是嘴，1 是脖子和脑袋，后面两个是耳朵
          if (n === 0) {
            if (face === 'front') return put(x, y, j === 0 && (i === 1 || i === 2) ? [64, 44, 40] : j === 2 ? [110, 78, 68] : dim(fur, 0.95))
            return put(x, y, face === 'top' ? fur : dark, k(x, y))
          }
          if (n > 1) return put(x, y, face === 'front' && i === 1 && j > 0 ? [196, 148, 132] : fur, k(x, y))
          if (face === 'front' && j === 3 && (i <= 1 || i >= w - 2)) return put(x, y, i === 0 || i === w - 1 ? [238, 234, 226] : [34, 24, 22])
          put(x, y, j < 3 || noise(x, y >> 1) > 0.66 ? dark : fur, k(x, y))
        })
      )
    return
  }
  // 地毯：背上一整块，两边垂下来一截，脖子上一圈
  const trader = name === 'trader_llama'
  const at = (DYE as readonly string[]).indexOf(name)
  const v = DYE_RGB[at] ?? 0x3f6fae
  const main: RGB = trader ? [52, 96, 170] : [(v >> 16) & 255, (v >> 8) & 255, v & 255]
  const trim: RGB = trader ? [222, 182, 72] : main[0] + main[1] + main[2] > 600 ? dim(main, 0.6) : [236, 228, 208]
  const spot: RGB = trader ? [186, 52, 56] : dim(main, 0.72)
  for (const p of def.parts)
    p.cubes.forEach((c, n) =>
      eachPixel(def, c, (face, i, j, w, _h, x, y) => {
        if (p.name === 'body') {
          // 身子的方块是横过来的：它的背面朝上，正面朝下
          if (j < 3 || j > 14) return
          const down = face === 'left' ? w - 1 - i : face === 'right' ? i : face === 'back' ? 0 : -1
          if (down < 0 || down > 6) return
          const rim = j === 3 || j === 14 || down === 6
          if (down === 6 && j % 2) return // 穗子
          const mid = face === 'back' ? Math.abs(i - (w - 1) / 2) : 6 + down
          return put(x, y, rim ? trim : (Math.floor(mid) + j) % 4 === 0 ? spot : main, k(x, y))
        }
        if (p.name === 'head' && n === 1 && j > 11 && j < 15 && face !== 'top' && face !== 'bottom') put(x, y, j === 13 ? main : trim, k(x, y))
      })
    )
}
