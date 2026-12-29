import { eachPixel, type Put } from '../entity/petArt'
import type { ModelDef } from '../entity/models'
import type { RGB } from '../entity/textures'
import { PROFESSIONS } from './professions'

/**
 * 村民、僵尸村民、铁傀儡的贴图（v40），没有资源包时用，全是自己画的。
 * 人一张（皮肤、眉毛、眼睛），衣服按哪里人一张（袍子的颜色、花边，沙漠和雪地的有帽子），职业一张（围裙、帽子），等级一张（腰带上的牌子）。
 */
const ROBE: Record<string, { cloth: RGB; trim: RGB; hat?: RGB }> = {
  plains: { cloth: [126, 88, 62], trim: [98, 66, 46] },
  desert: { cloth: [202, 156, 96], trim: [164, 72, 46], hat: [214, 176, 122] },
  jungle: { cloth: [158, 122, 60], trim: [66, 124, 58] },
  savanna: { cloth: [172, 74, 48], trim: [222, 168, 74] },
  snow: { cloth: [76, 116, 138], trim: [226, 232, 236], hat: [232, 236, 240] },
  swamp: { cloth: [86, 74, 104], trim: [92, 116, 66], hat: [84, 104, 62] },
  taiga: { cloth: [98, 78, 56], trim: [150, 118, 78], hat: [120, 92, 60] }
}
/** 围裙、帽子的颜色；how：帽子什么样 */
const JOB: Record<string, { apron: RGB; dark: RGB; hat?: RGB; how?: 'straw' | 'cap' | 'book' | 'band' | 'mask' | 'eye' }> = {
  armorer: { apron: [70, 66, 70], dark: [44, 42, 46], hat: [96, 98, 106], how: 'mask' },
  butcher: { apron: [226, 220, 212], dark: [176, 60, 56], hat: [176, 60, 56], how: 'band' },
  cartographer: { apron: [66, 84, 110], dark: [214, 178, 84], hat: [214, 178, 84], how: 'eye' },
  cleric: { apron: [122, 60, 134], dark: [220, 184, 76] },
  farmer: { apron: [116, 130, 76], dark: [88, 98, 58], hat: [222, 190, 104], how: 'straw' },
  fisherman: { apron: [94, 128, 134], dark: [58, 88, 98], hat: [146, 120, 80], how: 'cap' },
  fletcher: { apron: [92, 114, 60], dark: [64, 80, 42], hat: [80, 104, 54], how: 'cap' },
  leatherworker: { apron: [140, 82, 44], dark: [96, 54, 28] },
  librarian: { apron: [222, 214, 196], dark: [150, 60, 54], hat: [150, 60, 54], how: 'book' },
  mason: { apron: [62, 60, 62], dark: [150, 150, 152] },
  nitwit: { apron: [84, 140, 74], dark: [62, 108, 56] },
  shepherd: { apron: [232, 226, 212], dark: [186, 176, 158], hat: [222, 214, 196], how: 'cap' },
  toolsmith: { apron: [66, 62, 60], dark: [122, 86, 52] },
  weaponsmith: { apron: [58, 54, 58], dark: [36, 34, 38], hat: [30, 28, 32], how: 'eye' }
}
/** 没画过的职业（mod 的）：用它写的颜色，没写就按名字挑一个 */
function dress(name: string) {
  if (JOB[name]) return JOB[name]
  let c = [...PROFESSIONS.values()].find((p) => p.id.endsWith(`:${name}`))?.color
  if (c === undefined) {
    let h = 7
    for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
    c = ((70 + (h % 120)) << 16) | ((70 + ((h >> 8) % 120)) << 8) | (70 + ((h >> 16) % 120))
  }
  const apron: RGB = [(c >> 16) & 255, (c >> 8) & 255, c & 255]
  return (JOB[name] = { apron, dark: apron.map((v) => Math.round(v * 0.6)) as RGB })
}
const BADGE: Record<string, RGB> = { stone: [140, 140, 142], iron: [222, 222, 226], gold: [250, 214, 72], emerald: [48, 200, 96], diamond: [104, 232, 224] }

export const isFolkTexture = (t: string): boolean => /^entity\/(villager|zombie_villager|iron_golem)\//.test(t)

export function paintFolk(def: ModelDef, put: Put, noise: (x: number, y: number) => number): void {
  const [, who, name, last] = def.texture.split('/')
  const k = (x: number, y: number) => 0.93 + noise(x, y) * 0.14
  if (who === 'iron_golem') return paintGolem(def, name, put, noise)
  const dead = who === 'zombie_villager'
  const skin: RGB = dead ? [92, 136, 74] : [196, 146, 116]
  const shade: RGB = dead ? [70, 104, 56] : [164, 114, 88]
  for (const p of def.parts)
    for (const [n, c] of p.cubes.entries())
      eachPixel(def, c, (face, i, j, w, h, x, y) => {
        const front = face === 'front'
        if (!last) {
          // 人：帽子那层空着；袍子底下也画上，免得露馅
          if (/^(cap|rim|jacket)$/.test(p.name)) return
          if (p.name === 'nose' || (dead && p.name === 'head' && n === 1)) return put(x, y, j === h - 1 && front ? shade : skin, k(x, y))
          if (p.name === 'head' && front) {
            if (j === 4 && i > 0 && i < 7) return put(x, y, dead ? [44, 66, 36] : [78, 52, 38])
            if (j === 5 && (i === 1 || i === 6)) return put(x, y, dead ? [150, 30, 26] : [244, 244, 244])
            if (j === 5 && (i === 2 || i === 5)) return put(x, y, dead ? [96, 14, 12] : [56, 128, 62])
          }
          const hands = p.name === 'arms' ? n === 2 && i >= w / 2 - 2 && i < w / 2 + 2 : p.name.endsWith('_arm') && j > 8
          if (p.name === 'head' || hands) return put(x, y, dead && noise(x + 7, y * 2) > 0.86 ? shade : skin, k(x, y))
          if (p.name.endsWith('leg')) return put(x, y, j > 9 ? [58, 44, 36] : [92, 72, 56], k(x, y))
          return put(x, y, [120, 90, 70], k(x, y))
        }
        if (name === 'type') {
          const t = ROBE[last]
          if (!t) return
          if (p.name === 'cap') {
            if (!t.hat || (last === 'taiga' ? j > 3 && face !== 'top' : front && j > 3) || face === 'bottom') return
            return put(x, y, last === 'swamp' && face !== 'top' && j > 3 ? t.trim : front && j === 3 ? t.trim : t.hat, k(x, y))
          }
          if (p.name === 'rim') {
            const r = Math.max(Math.abs(i - 7.5), Math.abs(j - 7.5))
            if (last === 'swamp' && /front|back/.test(face) && r < 7 && r > 3) put(x, y, t.hat!, k(x, y))
            return
          }
          if (/^(jacket|body)$/.test(p.name)) {
            const rags = dead && j > h - 4 && noise(x * 3, y) > 0.5
            if (rags || (front && p.name === 'jacket' && j > 11 && (i === 3 || i === 4))) return
            const edge = j === h - 1 || j === 0 || (front && (i === 3 || i === 4)) || (last === 'savanna' && j % 6 === 2) || (last === 'jungle' && j === 8)
            return put(x, y, edge ? t.trim : t.cloth, k(x, y))
          }
          if (p.name === 'arms' ? n < 2 || i < w / 2 - 2 || i >= w / 2 + 2 : p.name.endsWith('_arm') && j <= 8) return put(x, y, (p.name === 'arms' && n === 2 && (i === w / 2 - 3 || i === w / 2 + 2)) || j === 8 ? t.trim : t.cloth, k(x, y))
          return
        }
        if (name === 'profession') {
          const t = dress(last)
          if (p.name === 'cap') {
            if (!t.hat || face === 'bottom') return
            if (t.how === 'band') return void (face !== 'top' && j === 2 && put(x, y, t.hat, k(x, y)))
            if (t.how === 'eye') return void (front && (last === 'weaponsmith' ? j >= 4 && j <= 6 && i >= 4 && i <= 6 : (j === 4 || j === 6 || i === 4 || i === 7) && j >= 4 && j <= 6 && i >= 4) && put(x, y, t.hat, k(x, y)))
            if (t.how === 'mask') return void (((face === 'top' || (j < 3 && !front)) || (front && j < 4)) && put(x, y, j === 3 ? t.dark : t.hat, k(x, y)))
            if (t.how === 'book') return void (face === 'top' && put(x, y, i === 0 || i === w - 1 || j === 0 || j === h - 1 ? t.dark : t.apron, k(x, y)))
            if (face === 'top' || j < 3) put(x, y, j === 2 && face !== 'top' ? t.dark : t.hat, t.how === 'straw' && (i + j) % 2 ? 0.9 : k(x, y))
            return
          }
          if (p.name === 'rim') {
            const r = Math.max(Math.abs(i - 7.5), Math.abs(j - 7.5))
            if (!/front|back/.test(face) || !t.hat) return
            if (t.how === 'straw' ? r < 7.6 : t.how === 'book' ? r < 6.6 : t.how === 'cap' && r < 6) put(x, y, t.how === 'book' ? (r > 5.5 ? t.dark : t.apron) : t.hat, (i + j) % 2 ? 0.92 : k(x, y))
            return
          }
          if (p.name === 'jacket') {
            // 围裙：前面一片，后面一根带子
            if (front && j >= 4 && j < h - 2 && i > 0 && i < 7) return put(x, y, j === 4 || i === 1 || i === 6 || j === h - 3 ? t.dark : t.apron, k(x, y))
            if (j === 9 && !/top|bottom/.test(face)) return put(x, y, t.dark, k(x, y))
            if (last === 'cleric' && /left|right|back/.test(face) && j < h - 1) return put(x, y, j === 0 ? t.dark : t.apron, k(x, y))
          }
          return
        }
        // 等级：腰带上一块牌子
        if (name === 'profession_level' && p.name === 'jacket' && front && j >= 9 && j <= 10 && i >= 3 && i <= 4) put(x, y, BADGE[last] ?? [255, 0, 255], j === 9 && i === 3 ? 1.1 : 0.94)
      })
}

function paintGolem(def: ModelDef, name: string, put: Put, noise: (x: number, y: number) => number): void {
  const crack = /crackiness_(\w+)/.exec(name)?.[1]
  const much = { low: 0.05, medium: 0.1, high: 0.17 }[crack ?? ''] ?? 0
  for (const p of def.parts)
    for (const [n, c] of p.cubes.entries())
      eachPixel(def, c, (face, i, j, w, h, x, y) => {
        if (crack) {
          // 裂缝：一条一条斜着走
          if (noise((x + (y >> 1)) >> 1, y >> 2) < much * 2.2 && (x + y * 2) % 3 === 0) put(x, y, [70, 66, 62])
          return
        }
        const g = 0.94 + noise(x >> 1, y >> 1) * 0.1
        if (p.name === 'head' && n === 0 && face === 'front') {
          if (j === 4 && i > 0 && i < 7) return put(x, y, [120, 112, 104], g)
          if (j === 5 && (i === 1 || i === 2 || i === 5 || i === 6)) return put(x, y, i === 1 || i === 6 ? [226, 220, 212] : [168, 40, 34])
        }
        if (p.name === 'head' && n === 1) return put(x, y, [206, 170, 146], g)
        const seam = i === 0 || j === 0 || i === w - 1 || j === h - 1
        // 藤蔓从肩膀上挂下来
        if (/body|arm/.test(p.name) && !/top|bottom/.test(face) && noise(x >> 1, (y >> 3) + 50) > 0.8 && j < h - 2) return put(x, y, (x + y) % 3 ? [86, 122, 52] : [112, 148, 66], g)
        put(x, y, seam ? [186, 178, 170] : [218, 210, 202], g)
      })
}
