import type * as THREE from 'three'
import type { Mob } from '../entity/mob'
import type { Cube, ModelDef, PartDef } from '../entity/models'
import { eachPixel, type Put } from '../entity/petArt'
import type { Stride } from '../entity/petRender'
import type { RGB } from '../entity/textures'
import { VILLAGER } from './models'
import { SnowGolem } from './snowman'
import { Trader } from './trader'

/** 流浪商人、雪傀儡的样子（v51）。商人和村民是一个模子；雪傀儡的方块照记得的原版客户端写，贴图是自己画的 */

const S = -0.5
const SNOW: PartDef[] = [
  { name: 'head', pivot: [0, 4, 0], cubes: [[0, 0, -4, -8, -4, 8, 8, 8, S]] },
  { name: 'left_arm', pivot: [5, 6, 1], rot: [0, 0, 1], cubes: [[32, 0, -1, 0, -1, 12, 2, 2, S]] },
  { name: 'right_arm', pivot: [-5, 6, -1], rot: [0, Math.PI, -1], cubes: [[32, 0, -1, 0, -1, 12, 2, 2, S]] },
  { name: 'upper_body', pivot: [0, 13, 0], cubes: [[0, 16, -5, -10, -5, 10, 10, 10, S]] },
  { name: 'lower_body', pivot: [0, 24, 0], cubes: [[0, 36, -6, -12, -6, 12, 12, 12, S]] }
]
export const OUTSIDERS: Record<'wandering_trader' | 'snow_golem', ModelDef> = {
  wandering_trader: { texture: 'entity/wandering_trader', size: [64, 64], parts: VILLAGER },
  snow_golem: { texture: 'entity/snow_golem', size: [64, 64], parts: SNOW }
}
/** 头上的南瓜：原版画的是方块，这里是自己的一张小贴图 */
const PUMPKIN: ModelDef = {
  texture: 'entity/snow_golem/pumpkin_head',
  size: [64, 32],
  parts: SNOW.map((p) => ({ ...p, cubes: p.name === 'head' ? ([[0, 0, -5, -10.5, -5, 10, 10, 10]] as Cube[]) : [] }))
}
export const outsiderKey = (m: Mob): string => (m instanceof SnowGolem ? String(m.bare) : '')
export const outsiderLayers = (m: Mob): { def: ModelDef }[] => (m instanceof SnowGolem && !m.bare ? [{ def: PUMPKIN }] : [])

export function poseOutsider(m: Trader | SnowGolem, parts: Map<string, THREE.Object3D>, { pos, speed, headYaw }: Stride): void {
  const get = (n: string) => parts.get(n)!
  if (m instanceof Trader) {
    const swing = (phase: number) => Math.cos(pos * 0.6662 + phase) * 1.4 * speed * 0.5
    get('right_leg').rotation.x = swing(0)
    get('left_leg').rotation.x = swing(Math.PI)
    return
  }
  const a = headYaw * 0.25
  const [s, c] = [Math.sin(a), Math.cos(a)]
  get('upper_body').rotation.y = a
  const [l, r] = [get('left_arm'), get('right_arm')]
  l.rotation.y = a
  r.rotation.y = a + Math.PI
  l.position.x = (c * 5) / 16
  l.position.z = (-s * 5) / 16
  r.position.x = (-c * 5) / 16
  r.position.z = (s * 5) / 16
}

// ---------------------------------------------------------------- 画

export const isOutsiderTexture = (t: string): boolean => /^entity\/(wandering_trader|snow_golem)/.test(t)

export function paintOutsider(def: ModelDef, put: Put, noise: (x: number, y: number) => number): void {
  const k = (x: number, y: number) => 0.93 + noise(x, y) * 0.14
  const [, who, name] = def.texture.split('/')
  for (const p of def.parts)
    for (const [n, c] of p.cubes.entries())
      eachPixel(def, c, (face, i, j, w, h, x, y) => {
        const front = face === 'front'
        if (name) {
          // 南瓜：一道道棱，前面刻着脸
          const eye = (j === 3 && (i === 2 || i === 7)) || (j === 4 && (i === 2 || i === 3 || i === 6 || i === 7))
          const mouth = (j === 6 && (i === 1 || i === 8)) || (j === 7 && i > 0 && i < 9) || (j === 8 && i > 2 && i < 7 && i % 2 === 1)
          if (front && (eye || mouth)) return put(x, y, [58, 30, 10])
          if (face === 'top' && Math.max(Math.abs(i - 4.5), Math.abs(j - 4.5)) < 1.5) return put(x, y, [104, 116, 52])
          return put(x, y, i % 3 === 0 ? [186, 98, 24] : [222, 130, 36], k(x, y))
        }
        if (who === 'snow_golem') {
          if (p.name.endsWith('arm')) return put(x, y, [112, 78, 46], k(x, y))
          if (p.name === 'head' && front && ((j === 3 && (i === 2 || i === 5)) || (j === 5 && i > 1 && i < 6))) return put(x, y, [46, 46, 52])
          if (p.name === 'upper_body' && front && (i === 4 || i === 5) && (j === 3 || j === 6)) return put(x, y, [60, 60, 66])
          return put(x, y, [242, 248, 252], 0.95 + noise(x, y) * 0.07)
        }
        paintTrader(p.name, n, front, face, i, j, w, h, (col) => put(x, y, col, k(x, y)), noise(x, y))
      })
}
const [ROBE, SASH, HOOD, SKIN]: RGB[] = [[58, 74, 142], [208, 170, 74], [40, 54, 108], [196, 146, 116]]
function paintTrader(part: string, n: number, front: boolean, face: string, i: number, j: number, w: number, h: number, set: (c: RGB) => void, r: number): void {
  if (part === 'rim') return
  if (part === 'cap') {
    // 兜帽：前面露出脸
    if (front && j > 1 && i > 0 && i < w - 1) return
    if (face === 'bottom') return
    return set(front && (j <= 1 || i === 0 || i === w - 1) ? SASH : HOOD)
  }
  if (part === 'jacket') {
    if (face === 'bottom') return
    if (front && (i === 3 || i === 4)) return set(j > 11 ? [150, 44, 48] : SASH)
    return set(j === h - 1 || j === h - 3 ? SASH : j === 9 ? [150, 44, 48] : ROBE)
  }
  if (part === 'nose') return set(j === h - 1 && front ? [164, 114, 88] : SKIN)
  if (part === 'head') {
    if (front && j === 4 && i > 0 && i < 7) return set([92, 64, 46])
    if (front && j === 5 && (i === 1 || i === 6)) return set([244, 244, 244])
    if (front && j === 5 && (i === 2 || i === 5)) return set([72, 104, 168])
    return set(SKIN)
  }
  if (part === 'arms') return set(n === 2 && i >= w / 2 - 2 && i < w / 2 + 2 ? SKIN : j === h - 1 ? SASH : ROBE)
  if (part.endsWith('leg')) return set(j > 9 ? [66, 50, 40] : [84, 74, 62])
  set(r > 0.7 ? HOOD : ROBE)
}
