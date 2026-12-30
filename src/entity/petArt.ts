import type { ModelDef } from './models'
import type { RGB } from './textures'

/**
 * 马、狼、猫的贴图（v39），没有资源包时用，全是自己画的：身上一个底色加一点杂毛，鬃毛尾巴蹄子换个颜色，
 * 脸上画眼睛鼻子；花纹、项圈、马铠是透明底的另一张，套在外面。
 */
const COAT: Record<string, { fur: RGB; hair: RGB; nose: RGB; hoof?: RGB }> = {
  horse_white: { fur: [226, 224, 218], hair: [198, 194, 186], nose: [176, 160, 154] },
  horse_creamy: { fur: [206, 164, 104], hair: [236, 222, 190], nose: [150, 112, 76] },
  horse_chestnut: { fur: [150, 82, 42], hair: [120, 62, 30], nose: [104, 60, 38] },
  horse_brown: { fur: [112, 72, 44], hair: [52, 34, 24], nose: [72, 48, 34] },
  horse_black: { fur: [44, 42, 46], hair: [24, 22, 26], nose: [66, 62, 66] },
  horse_gray: { fur: [128, 128, 132], hair: [84, 84, 90], nose: [86, 82, 84] },
  horse_darkbrown: { fur: [74, 48, 34], hair: [34, 24, 20], nose: [54, 40, 34] },
  donkey: { fur: [138, 122, 106], hair: [72, 62, 56], nose: [204, 194, 180] },
  mule: { fur: [92, 58, 38], hair: [44, 30, 24], nose: [176, 150, 126] }
}
/** 狼：背、肚子和脸、脸上的深色 */
const WOLF: Record<string, [back: RGB, belly: RGB, mask: RGB]> = {
  pale: [[206, 200, 196], [226, 222, 216], [168, 158, 150]],
  spotted: [[150, 112, 70], [212, 186, 146], [66, 50, 40]],
  snowy: [[224, 214, 206], [240, 236, 230], [176, 142, 116]],
  black: [[50, 46, 52], [78, 72, 78], [34, 30, 36]],
  ashen: [[128, 134, 146], [190, 192, 198], [92, 96, 108]],
  rusty: [[176, 96, 44], [232, 206, 176], [120, 62, 30]],
  woods: [[118, 92, 66], [178, 152, 120], [80, 62, 46]],
  chestnut: [[132, 104, 92], [206, 186, 174], [96, 74, 66]],
  striped: [[190, 158, 110], [220, 198, 160], [92, 76, 60]]
}
const CAT: Record<string, { fur: RGB; mark: RGB; belly: RGB; eye: RGB; how: 'stripes' | 'plain' | 'points' | 'patches' | 'tuxedo' | 'spots' }> = {
  tabby: { fur: [146, 112, 76], mark: [96, 68, 44], belly: [226, 214, 196], eye: [150, 180, 70], how: 'stripes' },
  black: { fur: [40, 38, 44], mark: [40, 38, 44], belly: [232, 230, 228], eye: [96, 176, 90], how: 'tuxedo' },
  red: { fur: [222, 138, 62], mark: [184, 98, 38], belly: [240, 220, 192], eye: [120, 170, 80], how: 'stripes' },
  siamese: { fur: [232, 220, 200], mark: [92, 70, 60], belly: [240, 232, 218], eye: [84, 160, 220], how: 'points' },
  british_shorthair: { fur: [148, 152, 162], mark: [130, 134, 146], belly: [168, 172, 180], eye: [222, 160, 52], how: 'plain' },
  calico: { fur: [238, 234, 228], mark: [214, 136, 62], belly: [244, 242, 238], eye: [160, 170, 80], how: 'patches' },
  persian: { fur: [236, 206, 162], mark: [212, 168, 116], belly: [246, 230, 204], eye: [90, 158, 214], how: 'points' },
  ragdoll: { fur: [238, 232, 226], mark: [142, 124, 116], belly: [246, 244, 240], eye: [96, 160, 222], how: 'points' },
  white: { fur: [242, 242, 240], mark: [230, 230, 228], belly: [248, 248, 246], eye: [92, 162, 220], how: 'plain' },
  jellie: { fur: [116, 118, 124], mark: [84, 86, 94], belly: [240, 240, 240], eye: [130, 172, 90], how: 'tuxedo' },
  all_black: { fur: [26, 24, 30], mark: [20, 18, 24], belly: [30, 28, 34], eye: [224, 168, 48], how: 'plain' },
  ocelot: { fur: [226, 184, 92], mark: [104, 70, 34], belly: [244, 224, 176], eye: [82, 140, 60], how: 'spots' }
}
const METAL: Record<string, [RGB, RGB]> = { leather: [[134, 82, 48], [98, 58, 32]], iron: [[206, 208, 212], [150, 152, 158]], gold: [[250, 214, 72], [206, 156, 40]], diamond: [[96, 224, 214], [48, 160, 158]] }

export type Put = (x: number, y: number, c: RGB, k?: number, a?: number) => void
type C = ModelDef['parts'][number]['cubes'][number]

/** 一块方块的六个面：哪个面、在面上第几列第几行、面多大、在贴图上哪里 */
export function eachPixel(def: ModelDef, c: C, f: (face: 'top' | 'bottom' | 'left' | 'front' | 'right' | 'back', i: number, j: number, w: number, h: number, x: number, y: number) => void): void {
  const [tw, th] = def.size
  const [u, v, , , , w0, h0, d0] = c
  const [w, h, d] = [Math.ceil(w0), Math.ceil(h0), Math.ceil(d0)]
  const faces = [['top', u + d, v, w, d], ['bottom', u + d + w, v, w, d], ['left', u, v + d, d, h], ['front', u + d, v + d, w, h], ['right', u + d + w, v + d, d, h], ['back', u + d + w + d, v + d, w, h]] as const
  for (const [face, x0, y0, fw, fh] of faces) for (let j = 0; j < fh; j++) for (let i = 0; i < fw; i++) if (x0 + i < tw && y0 + j < th) f(face, i, j, fw, fh, x0 + i, y0 + j)
}

/** 马铠、鞍、狼铠也归这里；人穿的盔甲（humanoid）和鞘翅（wings）不归（v42 才分开，v39 到 v41 的公开版上它们是透明的） */
export const isPetTexture = (t: string): boolean => /^entity\/(horse|wolf|cat|equipment\/(?!humanoid|wings))/.test(t)

export function paintPet(def: ModelDef, put: Put, noise: (x: number, y: number) => number): void {
  const [, dir, name, last] = def.texture.split('/')
  const each = (c: C, f: Parameters<typeof eachPixel>[2]) => eachPixel(def, c, f)
  const g = (x: number, y: number) => 0.94 + noise(x, y) * 0.12

  if (dir === 'equipment') {
    const armor = name === 'horse_body'
    const [light, dark] = METAL[last] ?? [[176, 142, 130], [128, 96, 88]]
    for (const p of def.parts) {
      // 马铠只有脖子、头和身子；狼铠只有背
      if (armor ? !/^(body|neck|skull|muzzle)$/.test(p.name) : !/^(body|upper_body|real_head)$/.test(p.name)) continue
      for (const c of p.cubes) {
        if (p.name === 'real_head' && c[5] !== 6) continue
        each(c, (face, i, j, w, h, x, y) => {
          if (face === 'bottom') return
          const edge = Math.min(i, w - 1 - i, j, h - 1 - j) === 0
          if (armor) {
            if (p.name === 'body' && /left|right/.test(face) && j > 5) return
            if (p.name === 'muzzle' && face !== 'top') return
            put(x, y, edge ? dark : light, g(x, y))
          } else {
            if (p.name === 'real_head' && (face === 'front' || j > 2)) return
            put(x, y, (i + j) % 3 === 0 || edge ? dark : light, g(x, y))
          }
        })
      }
    }
    return
  }
  if (/_collar$/.test(name)) {
    // 白的，颜色在材质上乘
    const c = dir === 'wolf' ? def.parts.find((p) => p.name === 'upper_body')!.cubes[0] : def.parts.find((p) => p.name === 'body')!.cubes[0]
    each(c, (face, _i, j, _w, _h, x, y) => {
      if (face !== 'top' && face !== 'bottom' && j < (dir === 'wolf' ? 2 : 1)) put(x, y, [235, 235, 235], g(x, y))
    })
    return
  }
  if (/crackiness/.test(name)) {
    const n = { low: 0.06, medium: 0.12, high: 0.2 }[name.replace('wolf_armor_crackiness_', '')] ?? 0.1
    for (const p of def.parts) if (/body$/.test(p.name)) for (const c of p.cubes) each(c, (_f, _i, _j, _w, _h, x, y) => noise(x * 3, y * 5) < n && put(x, y, [40, 26, 24]))
    return
  }

  if (dir === 'horse') {
    const marks = /^horse_markings_(\w+)$/.exec(name)?.[1]
    const k = COAT[name]
    for (const p of def.parts)
      for (const c of p.cubes)
        each(c, (face, i, j, w, h, x, y) => {
          if (marks) {
            const leg = p.name.endsWith('leg')
            const c: RGB = marks === 'blackdots' ? [36, 32, 34] : [240, 238, 234]
            if (p.name === 'mane' || p.name === 'tail' || p.name === 'ears') return
            if (marks === 'white') {
              if ((leg && j > 5) || (p.name === 'muzzle' && face !== 'left' && face !== 'right') || (p.name === 'skull' && face === 'top' && i > 1 && i < 4)) put(x, y, c)
            } else if (marks === 'whitefield') {
              if ((leg && j > 3) || (p.name === 'body' && noise(x >> 2, y >> 2) > 0.52) || (p.name === 'skull' && face === 'top')) put(x, y, c)
            } else if (!leg && noise(x >> 1, (y >> 1) + 9) > 0.8) put(x, y, c)
            return
          }
          if (!k) return
          const n = g(x, y)
          if (/^(mane|tail)$/.test(p.name)) put(x, y, k.hair, n)
          else if (p.name === 'saddle') {
            if (face === 'bottom') return
            const side = face === 'left' || face === 'right'
            if (side && j > 4 && (i < 3 || i > 5)) return
            put(x, y, side && j === 8 ? [168, 170, 176] : j < 2 || face === 'top' ? [150, 82, 44] : [116, 60, 32], n)
          } else if (p.name === 'bridle') {
            if (c[5] === 1) put(x, y, [176, 178, 184])
            else if (j === h - 1 || (c[5] === 6 && i === 2)) put(x, y, [102, 58, 34], n)
          } else if (p.name === 'reins') {
            if (j === 1) put(x, y, [92, 52, 32], n)
          } else if (p.name.endsWith('chest')) put(x, y, Math.min(i, j, w - 1 - i, h - 1 - j) === 0 ? [92, 62, 28] : [164, 118, 56], n)
          else if (p.name.endsWith('leg')) put(x, y, j >= h - 2 || face === 'bottom' ? [48, 40, 36] : j > 6 && name !== 'horse_white' ? k.hair : k.fur, n)
          else if (p.name === 'muzzle') {
            const nostril = face === 'top' && j === 0 && (i === 0 || i === w - 1)
            put(x, y, nostril ? [40, 30, 28] : face === 'top' ? k.fur : j > 2 ? k.nose : k.fur, n)
          } else if (p.name === 'skull' && (face === 'left' || face === 'right')) {
            // 眼睛在头两边，靠前
            const e = face === 'left' ? w - 1 - i : i
            put(x, y, j === 1 && e >= 1 && e <= 2 ? (e === 1 ? [236, 236, 236] : [20, 16, 18]) : k.fur, n)
          } else put(x, y, p.name === 'body' && face === 'bottom' && /donkey|mule/.test(name) ? k.nose : k.fur, n)
        })
    return
  }

  if (dir === 'wolf') {
    const m = /^wolf(?:_(pale|spotted|snowy|black|ashen|rusty|woods|chestnut|striped))?(_tame|_angry)?$/.exec(name)
    const variant = m?.[1] ?? 'pale'
    const mood = m?.[2]
    const [back, belly, mask] = WOLF[variant]
    for (const p of def.parts)
      p.cubes.forEach((c, n) =>
        each(c, (face, i, j, _w, _h, x, y) => {
          const k = g(x, y)
          if (p.name === 'real_head' && n === 0) {
            if (face !== 'front') return put(x, y, face === 'top' || j < 2 ? back : belly, k)
            const eye = j === 2 && (i === 1 || i === 4)
            const white = j === 2 && (i === 0 || i === 5)
            if (white && mood === '_angry') return put(x, y, [200, 30, 26])
            if (white && mood === '_tame') return put(x, y, [246, 246, 246])
            if (eye) return put(x, y, mood === '_angry' ? [120, 8, 8] : [28, 22, 22])
            return put(x, y, i === 2 || i === 3 ? belly : j < 2 ? back : mask, k)
          }
          if (p.name === 'real_head' && n === 3) {
            const tip = face === 'front' && j === 0 && i === 1
            return put(x, y, tip || (face === 'top' && j === 3 && i === 1) ? [24, 20, 20] : face === 'front' && j === 2 ? mask : face === 'top' ? back : belly, k)
          }
          if (p.name === 'real_head') return put(x, y, face === 'front' ? mask : back, k)
          if (p.name.endsWith('leg')) return put(x, y, j > 5 ? belly : back, k)
          if (p.name === 'real_tail') return put(x, y, variant === 'striped' && j % 3 === 0 ? mask : j > 5 ? mask : back, k)
          // 身子是竖着画的（转过来以后 back 面朝上）
          const under = face === 'front'
          let col = under ? belly : back
          if (variant === 'spotted' && !under && noise(x >> 1, y >> 1) > 0.72) col = mask
          if (variant === 'striped' && !under && j % 4 === 1) col = mask
          if (variant === 'pale' && p.name === 'upper_body' && !under) col = mask
          put(x, y, col, k)
        })
      )
    return
  }

  const t = CAT[name]
  if (!t) return
  for (const p of def.parts)
    p.cubes.forEach((c, n) =>
      each(c, (face, i, j, w, h, x, y) => {
        const k = g(x, y)
        const far = /tail|leg/.test(p.name)
        if (p.name === 'head' && n === 0 && face === 'front') {
          if (j === 1 && (i === 0 || i === 4)) return put(x, y, t.eye)
          if (j === 1 && (i === 1 || i === 3)) return put(x, y, [18, 16, 20])
          return put(x, y, t.how === 'points' ? t.mark : i === 2 && (t.how === 'tuxedo' || t.how === 'patches') ? t.belly : t.how === 'stripes' && j === 0 && i % 2 === 0 ? t.mark : t.fur, k)
        }
        if (p.name === 'head' && n === 1) return put(x, y, face === 'front' && j === 0 && i === 1 ? [214, 130, 130] : t.how === 'points' ? t.mark : t.belly, k)
        if (p.name === 'head' && n > 1) return put(x, y, t.how === 'points' ? t.mark : t.fur, 0.9 * k)
        const under = p.name === 'body' && face === 'front'
        let col = under ? t.belly : t.fur
        if (t.how === 'points' && far) col = t.mark
        if (t.how === 'tuxedo' && p.name.endsWith('leg') && j > h - 4) col = t.belly
        if (t.how === 'stripes' && !under && (j % 3 === 0 || (far && j % 2 === 0)) && w > 0) col = t.mark
        if (t.how === 'patches' && !under) col = noise((x >> 2) + 3, y >> 2) > 0.66 ? t.mark : noise((x >> 2) + 31, y >> 2) > 0.74 ? [44, 40, 44] : t.fur
        if (t.how === 'spots' && !under && noise(x, (y >> 1) * 2) > 0.68) col = t.mark
        put(x, y, col, k)
      })
    )
}
