import type * as THREE from 'three'
import type { Camel } from './camel'
import type { Cube, ModelDef } from './models'
import { eachPixel, type Put } from './petArt'
import type { Stride } from './petRender'
import type { RGB } from './textures'

/** 骆驼的样子（v50）：方块多大、在哪照记得的原版客户端写（手上只有服务端，没有对照过），贴图、姿势是自己画的 */

const leg = (name: string, u: number, v: number, x: number, z: number) => ({ name, pivot: [x, 1, z] as [number, number, number], cubes: [[u, v, -2.5, 2, -2.5, 5, 21, 5]] as Cube[] })
const G = 0.05
export const CAMEL: ModelDef = {
  texture: 'entity/camel/camel',
  size: [128, 128],
  parts: [
    { name: 'body', pivot: [0, 4, 9.5], cubes: [[0, 25, -7.5, -12, -23.5, 15, 12, 27]] },
    { name: 'hump', parent: 'body', pivot: [0, -12, -10], cubes: [[74, 0, -4.5, -5, -5.5, 9, 5, 11]] },
    { name: 'tail', parent: 'body', pivot: [0, -9, 3.5], cubes: [[122, 0, -1.5, 0, 0, 3, 14, 0]] },
    { name: 'neck', parent: 'body', pivot: [0, -3, -19.5], cubes: [[60, 24, -3.5, -7, -15, 7, 8, 19], [21, 0, -3.5, -21, -15, 7, 14, 7], [50, 0, -2.5, -21, -21, 5, 5, 6]] },
    { name: 'left_ear', parent: 'neck', pivot: [2.5, -21, -9.5], cubes: [[45, 0, -0.5, 0.5, -1, 3, 1, 2]] },
    { name: 'right_ear', parent: 'neck', pivot: [-2.5, -21, -9.5], cubes: [[67, 0, -2.5, 0.5, -1, 3, 1, 2]] },
    leg('left_hind_leg', 58, 16, 4.9, 9.5),
    leg('right_hind_leg', 94, 16, -4.9, 9.5),
    leg('left_front_leg', 0, 0, 4.9, -10.5),
    leg('right_front_leg', 0, 26, -4.9, -10.5),
    { name: 'saddle', parent: 'body', pivot: [0, 0, 0], cubes: [[74, 64, -4.5, -17, -15.5, 9, 5, 11, G], [92, 114, -3.5, -20, -15.5, 7, 3, 11, G], [0, 89, -7.5, -12, -23.5, 15, 12, 27, G]] },
    { name: 'bridle', parent: 'neck', pivot: [0, 0, 0], cubes: [[60, 87, -3.5, -7, -15, 7, 8, 19, G], [21, 64, -3.5, -21, -15, 7, 14, 7, G], [50, 64, -2.5, -21, -21, 5, 5, 6, G], [74, 70, 2.5, -19, -18, 1, 2, 2], [74, 70, -3.5, -19, -18, 1, 2, 2, 0, true]] },
    { name: 'reins', parent: 'neck', pivot: [0, 0, 0], cubes: [[98, 42, 3.51, -18, -17, 0, 7, 15], [84, 57, -3.5, -18, -2, 7, 7, 0], [98, 42, -3.51, -18, -17, 0, 7, 15]] }
  ]
}

export const isCamelTexture = (t: string): boolean => t.startsWith('entity/camel/')

const FUR: RGB = [206, 156, 88]
const SHADE: RGB = [172, 122, 62]
const WOOL: RGB = [142, 94, 46]
const CLOTH: [RGB, RGB, RGB] = [[42, 92, 158], [226, 190, 82], [164, 48, 52]]
const STRAP: RGB = [104, 62, 34]

export function paintCamel(def: ModelDef, put: Put, noise: (x: number, y: number) => number): void {
  const g = (x: number, y: number) => 0.93 + noise(x, y) * 0.14
  for (const p of def.parts)
    p.cubes.forEach((c, n) =>
      eachPixel(def, c, (face, i, j, w, h, x, y) => {
        const k = g(x, y)
        const edge = i === 0 || j === 0 || i === w - 1 || j === h - 1
        if (p.name === 'saddle') {
          if (n < 2) return put(x, y, n === 1 ? STRAP : face === 'top' || edge ? STRAP : CLOTH[2], k)
          // 毯子：盖住背上中间一截，边上一圈花纹
          const side = face === 'left' || face === 'right'
          const at = face === 'top' ? j : face === 'left' ? w - 1 - i : i
          if (face === 'top' ? at < 7 || at > 19 : !side || at < 7 || at > 19 || j > 8) return
          const rim = at === 7 || at === 19 || (side && j === 8)
          return put(x, y, rim ? CLOTH[1] : (at + j) % 4 === 0 ? CLOTH[2] : CLOTH[0], k)
        }
        if (p.name === 'bridle') {
          if (n > 2) return put(x, y, CLOTH[1])
          if (n === 1 && (j === 3 || j === 4)) return put(x, y, STRAP, k)
          if (n === 2 && face !== 'front' && face !== 'back' && (face === 'top' || face === 'bottom' ? j === 3 : i === (face === 'left' ? 2 : 3))) return put(x, y, STRAP, k)
          return
        }
        if (p.name === 'reins') {
          if (j === 3) put(x, y, STRAP, k)
          return
        }
        if (p.name === 'hump') return put(x, y, face === 'top' || noise(x, y) > 0.6 ? WOOL : SHADE, k)
        if (p.name === 'tail') return put(x, y, j > 9 ? WOOL : SHADE, k)
        if (p.name.endsWith('ear')) return put(x, y, SHADE, k)
        if (p.name.endsWith('leg')) return put(x, y, j >= h - 2 || face === 'bottom' ? [92, 62, 40] : j > 8 && j < 12 ? SHADE : FUR, k)
        if (p.name === 'neck' && n === 2) {
          const nose = face === 'front' && j === 1 && (i === 1 || i === 3)
          if (nose) return put(x, y, [70, 42, 30])
          if (face === 'front' && j === 3) return put(x, y, [120, 78, 48])
          return put(x, y, FUR, k)
        }
        if (p.name === 'neck' && n === 1) {
          // 眼睛在头两边；脖子前面一溜长毛
          const e = face === 'left' ? i - 1 : face === 'right' ? w - 2 - i : -1
          if (e >= 0 && e <= 1 && j === 2) return put(x, y, e === 0 ? [24, 16, 14] : [236, 228, 210])
          return put(x, y, (face === 'front' && j > 5) || (face === 'top' && j > 3) ? WOOL : FUR, k)
        }
        if (p.name === 'neck') return put(x, y, face === 'bottom' ? WOOL : FUR, k)
        put(x, y, face === 'bottom' ? SHADE : face === 'top' && noise(x >> 1, y >> 1) > 0.55 ? SHADE : j > h - 3 && face !== 'top' ? SHADE : FUR, k)
      })
    )
}

const rad = Math.PI / 180
/** 摆姿势。背沉下去多少用的是坐在背上的人那一份（Camel.back），所以人总是贴着鞍 */
export function poseCamel(m: Camel, parts: Map<string, THREE.Object3D>, { pos, speed, headYaw, pitch, age, t }: Stride): void {
  const get = (n: string) => parts.get(n)!
  const s = m.scale
  const high = (m.type.height * s - 0.375 * s) / s
  // 前后各沉了多少（1/16 格）；站着是 0
  const [front, hind] = [true, false].map((f) => Math.max(0, (high - m.back(f, t - 1) / s) * 16))
  const body = get('body')
  const drop = (front + hind) / 2
  body.position.y += drop / 16
  body.rotation.x = Math.atan2(front - hind, 22)
  const cool = m.cooling ? (45 * (m.cooling - t)) / 55 : 0
  const neck = get('neck')
  neck.rotation.y = Math.min(Math.max(headYaw, -30 * rad), 30 * rad)
  neck.rotation.x = Math.min(Math.max(pitch / rad + cool, -25), 70) * rad - body.rotation.x + Math.sin(age * 0.05) * 0.02
  const gait = pos * 0.5
  const roll = Math.min(speed * 2, 1)
  body.rotation.z = Math.sin(gait) * 0.045 * roll
  get('tail').rotation.x = 0.1 + 0.35 * speed + Math.sin(age * 0.07) * 0.03
  get('tail').rotation.z = Math.sin(age * 0.09) * 0.12
  get('left_ear').rotation.z = 0.12 + Math.sin(age * 0.11) * 0.04
  get('right_ear').rotation.z = -get('left_ear').rotation.z
  for (const n of ['left_front_leg', 'right_front_leg', 'left_hind_leg', 'right_hind_leg']) {
    const [left, fore] = [n.startsWith('left'), n.includes('front')]
    const l = get(n)
    const sunk = fore ? front : hind
    l.position.y += sunk / 16
    // 腿就那么长，脚不离地：背越低，腿折得越平，都往前收
    const fold = Math.acos(Math.min(Math.max((23 - sunk) / 23, 0), 1))
    // 同一边的前后腿差不多一起迈（骆驼的走法）
    const step = Math.sin(gait + (left ? 0 : Math.PI) + (fore ? 0.5 : 0)) * 0.55 * roll
    l.rotation.x = m.dashing ? (fore ? -0.9 : 0.8) + Math.sin(age * 0.8) * 0.15 : step - fold
    if (!fore) l.position.z += (sunk / 19.7) * (6 / 16)
  }
  get('saddle').visible = get('bridle').visible = !!m.saddle
  get('reins').visible = !!m.saddle && m.riders.length > 0
}
