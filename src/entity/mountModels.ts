import type { Cube, ModelDef, PartDef } from './models'
import { eachPixel, type Put } from './petArt'
import type { RGB } from './textures'

/** 炽足兽的样子、猪和它的鞍（v49）：方块多大、在哪照记得的原版客户端写（手上只有服务端，没有对照过），贴图是自己画的 */

const D = Math.PI / 180
/** 背上的毛：一片一片没有厚度的，左右各三片 */
const hair = (name: string, v: number, x: number, y: number, deg: number): PartDef => ({
  name,
  parent: 'body',
  pivot: [x, y, -8],
  rot: [0, 0, deg * D],
  cubes: [x < 0 ? [16, v, -12, 0, 0, 12, 0, 16, 0, true] : [16, v, 0, 0, 0, 12, 0, 16]]
})
export const striderModel = (texture: string, grow = 0): ModelDef => ({
  texture,
  size: [64, 128],
  parts: [
    { name: 'right_leg', pivot: [-4, 8, 0], cubes: [[0, 32, -2, 0, -2, 4, 17, 4, grow]] },
    { name: 'left_leg', pivot: [4, 8, 0], cubes: [[0, 55, -2, 0, -2, 4, 17, 4, grow]] },
    { name: 'body', pivot: [0, 1, 0], cubes: [[0, 0, -8, -6, -8, 16, 14, 16, grow]] },
    hair('right_bottom_bristle', 65, -8, 4, -70),
    hair('right_middle_bristle', 49, -8, -1, -65),
    hair('right_top_bristle', 33, -8, -5, -50),
    hair('left_top_bristle', 33, 8, -6, 50),
    hair('left_middle_bristle', 49, 8, -2, 65),
    hair('left_bottom_bristle', 65, 8, 3, 70)
  ]
})
export const STRIDER = striderModel('entity/strider/strider')
export const STRIDER_COLD = striderModel('entity/strider/strider_cold')
/** 鞍没有毛，稍微大一点点，免得和身子打架 */
export const STRIDER_SADDLE: ModelDef = { ...striderModel('entity/strider/strider_saddle', 0.02), parts: striderModel('', 0.02).parts.filter((p) => !p.name.endsWith('bristle')) }
/** 猪的鞍：同一个猪，胀大半格像素 */
export const pigSaddle = (pig: ModelDef): ModelDef => ({ ...pig, texture: 'entity/pig/pig_saddle', parts: pig.parts.map((p) => ({ ...p, cubes: p.cubes.map((c) => [c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], 0.5, c[9]] as Cube) })) })

export const isMountTexture = (t: string): boolean => /^entity\/(strider\/|pig\/pig_saddle)/.test(t)

const LEATHER: [RGB, RGB, RGB] = [[158, 86, 46], [122, 62, 32], [84, 42, 22]]
const IRON: RGB = [186, 188, 194]

export function paintMount(def: ModelDef, put: Put, noise: (x: number, y: number) => number): void {
  const g = (x: number, y: number) => 0.92 + noise(x, y) * 0.16
  if (def.texture.endsWith('pig_saddle')) {
    // 身子是竖着画的：back 面朝上，左右两边是肚子两侧
    const c = def.parts.find((p) => p.name === 'body')!.cubes[0]
    eachPixel(def, c, (face, i, j, w, _h, x, y) => {
      if (face === 'back' && j >= 2 && j <= 8) put(x, y, j === 2 || j === 8 || i === 0 || i === w - 1 ? LEATHER[2] : LEATHER[(i + j) % 3 === 0 ? 1 : 0], g(x, y))
      if ((face === 'left' || face === 'right') && j >= 4 && j <= 6) put(x, y, j === 5 && (face === 'left' ? i : w - 1 - i) === 2 ? IRON : LEATHER[1], g(x, y))
    })
    return
  }
  const cold = def.texture.endsWith('_cold')
  const saddle = def.texture.endsWith('_saddle')
  const [skin, dark, belly, tuft]: RGB[] = cold ? [[138, 104, 128], [104, 76, 100], [170, 148, 162], [196, 176, 186]] : [[158, 52, 54], [118, 34, 40], [196, 118, 104], [226, 196, 176]]
  for (const p of def.parts)
    for (const c of p.cubes) {
      if (p.name.endsWith('bristle')) {
        // 一撮一撮的长毛，越往外越稀；片是平的，上下两面都画
        eachPixel(def, c, (_f, i, j, w, _h, x, y) => {
          const out = p.name.startsWith('right') ? w - 1 - i : i
          if (j % 3 !== 2 && out < 6 + ((j * 7) % 6)) put(x, y, out > 7 ? tuft : dark, g(x, y))
        })
        continue
      }
      eachPixel(def, c, (face, i, j, w, h, x, y) => {
        const leg = p.name.endsWith('leg')
        if (saddle) {
          if (leg) return
          if (face === 'top' && i >= 3 && i <= 12 && j >= 4 && j <= 13) return put(x, y, i === 3 || i === 12 || j === 4 || j === 13 ? LEATHER[2] : LEATHER[(i + j) % 4 === 0 ? 1 : 0], g(x, y))
          // 肚带，正面垂下来两条缰绳
          if ((face === 'left' || face === 'right') && i >= 6 && i <= 8) return put(x, y, i === 7 && j === 6 ? IRON : LEATHER[1], g(x, y))
          if (face === 'front' && (i === 3 || i === 12) && j < 9) put(x, y, LEATHER[2], g(x, y))
          return
        }
        if (leg) return put(x, y, j >= h - 3 ? dark : j % 5 === 4 ? dark : skin, g(x, y))
        if (face === 'front') {
          // 眼睛离得很开，嘴往下撇
          const e = Math.min(i, w - 1 - i)
          if (j >= 5 && j <= 6 && e >= 1 && e <= 2) return put(x, y, e === 1 ? [240, 236, 226] : [30, 20, 24])
          if ((j === 10 && i >= 4 && i <= 11) || (j === 11 && (i === 3 || i === 12))) return put(x, y, [70, 22, 28])
        }
        const spot = noise((x >> 1) + 5, (y >> 1) + 3) > 0.78
        put(x, y, face === 'bottom' || (face !== 'top' && j > h - 4) ? belly : spot ? dark : skin, g(x, y))
      })
    }
}
