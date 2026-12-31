import { isGearTexture, paintGear } from './gearArt'
import { isCamelTexture, paintCamel } from './camelModel'
import { isMountTexture, paintMount } from './mountModels'
import { isPetTexture, paintPet } from './petArt'
import { isOutsiderTexture, paintOutsider } from '../village/outsiders'
import { isLlamaTexture, paintLlama } from './llamaModel'
import { isFolkTexture, paintFolk } from '../village/art'
import { isWitherTexture, paintWither } from '../wither/art'
import { cubeFaces, type Cube, type ModelDef } from './models'

/**
 * 没有资源包时动物的贴图（v11）：按模型的盒子 UV 自己画一张（原版贴图是 Mojang 的，不放进仓库）。
 * 每个面填底色 + 一点杂色，脸上画眼睛、鼻子；有资源包时 render.ts 会用原版贴图盖掉它。
 */

export type RGB = [number, number, number]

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
  'entity/silverfish': { base: [120, 124, 132], parts: { segment0: [96, 98, 106], segment5: [146, 148, 154], segment6: [146, 148, 154], layer0: [158, 160, 166], layer1: [158, 160, 166], layer2: [158, 160, 166] } }, // v34
  'entity/spider/spider': { base: [56, 46, 40], parts: { body1: [48, 40, 34] } },
  'entity/spider_eyes': { base: [0, 0, 0] },
  'entity/minecart': { base: [112, 112, 118] },
  // v27：女巫（紫褐色的袍子、黑帽子）、末影人（黑的，眼睛在另一张上）；史莱姆自己画，见 paintSlime
  'entity/witch': { base: [168, 136, 112], parts: { brim: [34, 30, 40], brim2: [40, 34, 48], brim3: [36, 30, 44], brim4: [60, 44, 74], mole: [70, 90, 40], body: [70, 46, 84], arms: [82, 54, 98], leg: [58, 40, 46] } },
  'entity/enderman/enderman': { base: [20, 19, 22] },
  'entity/enderman/enderman_eyes': { base: [0, 0, 0] },
  // v29：烈焰人：橙黄的头，深一点的烟杆
  'entity/blaze': { base: [226, 140, 28] },
  // v30：僵尸猪灵：粉肉烂了一半、发绿，棕色的破衣服；凋灵骷髅：炭黑。岩浆怪、恶魂自己画
  'entity/piglin/zombified_piglin': { base: [222, 148, 136], parts: { body: [112, 78, 52], leg: [92, 64, 46] } },
  'entity/skeleton/wither_skeleton': { base: [52, 52, 54] },
  // v31：猪灵：粉黄的皮肤，棕色的皮衣，腰上一圈金带子；蛮兵：黑皮衣。疣猪兽：粉褐色，背上灰黄的鬃毛；僵尸疣猪兽：发绿、露骨头
  'entity/piglin/piglin': { base: [240, 178, 138], parts: { body: [126, 82, 48], leg: [92, 62, 44] } },
  'entity/piglin/piglin_brute': { base: [226, 160, 122], parts: { body: [58, 46, 44], leg: [48, 40, 40] } },
  'entity/hoglin/hoglin': { base: [192, 118, 92], parts: { mane: [214, 176, 112], right_horn: [232, 224, 196], left_horn: [232, 224, 196], leg: [150, 88, 72] } },
  'entity/hoglin/zoglin': { base: [214, 142, 134], parts: { mane: [206, 170, 150], right_horn: [222, 214, 190], left_horn: [222, 214, 190], leg: [128, 146, 92] } }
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
  // v35：末影龙、末影水晶
  if (/^entity\/(enderdragon|end_crystal)\//.test(def.texture)) {
    paintEnd(def, img)
    g.putImageData(img, 0, 0)
    return canvas as HTMLCanvasElement
  }
  // v39：马、狼、猫；v40：村民；v41：凋灵；v49：炽足兽、猪鞍
  if (isLlamaTexture(def.texture) || isOutsiderTexture(def.texture) || isCamelTexture(def.texture) || isMountTexture(def.texture) || isPetTexture(def.texture) || isFolkTexture(def.texture) || isWitherTexture(def.texture)) {
    ;(isLlamaTexture(def.texture) ? paintLlama : isOutsiderTexture(def.texture) ? paintOutsider : isCamelTexture(def.texture) ? paintCamel : isMountTexture(def.texture) ? paintMount : isPetTexture(def.texture) ? paintPet : isFolkTexture(def.texture) ? paintFolk : paintWither)(def, (x, y, c, k = 1, a = 255) => x < w && y < h && img.data.set([Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k), a], (y * w + x) * 4), noise)
    g.putImageData(img, 0, 0)
    return canvas as HTMLCanvasElement
  }
  // v38：船、三叉戟、盾牌
  if (isGearTexture(def.texture)) {
    paintGear(def, (x, y, c, k = 1, a = 255) => x < w && y < h && img.data.set([Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k), a], (y * w + x) * 4), faceRects, noise)
    g.putImageData(img, 0, 0)
    return canvas as HTMLCanvasElement
  }
  // v36：潜影贝、导弹、鞘翅
  if (/^entity\/(shulker\/|equipment\/wings\/)/.test(def.texture)) {
    paintCity(def, img)
    g.putImageData(img, 0, 0)
    return canvas as HTMLCanvasElement
  }
  // v33：玩家
  if (def.texture === 'entity/player/skin') {
    paintPlayer(img)
    g.putImageData(img, 0, 0)
    return canvas as HTMLCanvasElement
  }
  // v31：盔甲
  const armor = /^entity\/equipment\/humanoid(?:_leggings)?\/(\w+)$/.exec(def.texture)
  if (armor) {
    paintArmor(img, ARMOR_RGB[armor[1]] ?? [200, 200, 200], def.texture.includes('leggings'))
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
  // v30
  if (def.texture === 'entity/slime/magmacube' || def.texture.startsWith('entity/ghast/')) {
    if (def.texture.startsWith('entity/ghast/')) paintGhast(def, set, def.texture.endsWith('shooting'))
    else paintMagmaCube(def, set)
    g.putImageData(img, 0, 0)
    return canvas as HTMLCanvasElement
  }
  if (def.texture === 'entity/slime/slime') {
    paintSlime(img)
    g.putImageData(img, 0, 0)
    return canvas as HTMLCanvasElement
  }
  // v27：末影人的眼睛
  if (def.texture === 'entity/enderman/enderman_eyes') {
    endermanEyes(def.parts[0].cubes[0], set)
    g.putImageData(img, 0, 0)
    return canvas as HTMLCanvasElement
  }
  // 蜘蛛的眼睛：只画眼睛，别的地方透明
  if (def.texture === 'entity/spider_eyes') {
    spiderEyes(def.parts[0].cubes[0], set)
    g.putImageData(img, 0, 0)
    return canvas as HTMLCanvasElement
  }
  for (const p of def.parts) {
    if (/^(hat|jacket|(left|right)_(sleeve|pants))$/.test(p.name)) continue // 帽子那一层透明（原版僵尸的贴图上也是空的）
    const pc: RGB = style.parts?.[p.name] ?? (p.name.endsWith('leg') && style.parts?.leg ? style.parts.leg : style.base)
    for (const c of p.cubes) {
      const tiny = c[5] * c[6] * c[7] <= 3 // 角这种很小的块
      const color = tiny && style.parts?.horn ? style.parts.horn : pc
      for (const f of cubeFaces(c)) rect(f.uvs[1][0], f.uvs[0][1], f.uvs[0][0], f.uvs[2][1], color, def.texture === 'entity/cow/cow' && !tiny ? [235, 235, 230] : def.texture === 'entity/piglin/zombified_piglin' && c[5] * c[6] * c[7] > 20 ? (pc === style.base ? [116, 150, 88] : [70, 52, 38]) : def.texture === 'entity/hoglin/zoglin' && !tiny ? [126, 150, 92] : undefined)
    }
  }
  if (/^entity\/piglin\/piglin/.test(def.texture)) goldBelt(set, def.texture.endsWith('brute'))
  if (def.texture === 'entity/blaze') blazeGlow(def, set)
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

/**
 * 末影龙、末影水晶（v35），全是自己画的：
 *   龙    炭黑带一点紫，一片片的鳞（每片上沿亮、下沿暗）；背上的刺和爪子浅灰；翅膀的皮薄一些、颜色浅，有几道骨头
 *   眼睛  只画头两边和正面的紫色眼睛，别的地方透明
 *   水晶  外面两层是粉蓝的玻璃框，里面一块亮的芯，底座是深灰的石头
 *   光    竖着流的白紫条纹
 */
function paintEnd(def: ModelDef, img: ImageData): void {
  const w = img.width
  const set = (x: number, y: number, r: number, g: number, b: number, a = 255) => {
    if (x >= 0 && y >= 0 && x < w && y < img.height) img.data.set([r, g, b, a], (y * w + x) * 4)
  }
  const kind = def.texture.split('/')[2]
  if (kind === 'end_crystal_beam') {
    for (let y = 0; y < img.height; y++)
      for (let x = 0; x < w; x++) {
        const k = 0.55 + 0.45 * Math.sin((x / w) * Math.PI * 4 + Math.sin((y / img.height) * Math.PI * 8) * 1.5) * noise(x, y >> 3)
        set(x, y, 200 + 55 * k, 150 + 95 * k, 225 + 30 * k)
      }
    return
  }
  for (const p of def.parts)
    for (const c of p.cubes) {
      const flat = c[6] === 0
      const spike = c[5] === 2
      for (const [i, f] of cubeFaces(c).entries()) {
        const [u0, u1] = [f.uvs[1][0], f.uvs[0][0]].sort((a, b) => a - b)
        const [v0, v1] = [f.uvs[0][1], f.uvs[2][1]].sort((a, b) => a - b)
        for (let y = v0; y < v1; y++)
          for (let x = u0; x < u1; x++) {
            const [dx, dy] = [x - u0, y - v0]
            const n = noise(x, y)
            if (kind === 'dragon_eyes') {
              // 头的第二个方块是整个脑袋：左右两面、正面上各有眼睛
              if (p.name !== 'head' || c !== p.cubes[1]) continue
              const side = i === 2 || i === 4
              const eye = side ? dy >= 5 && dy <= 7 && (i === 2 ? dx >= 10 && dx <= 14 : dx >= 1 && dx <= 5) : i === 3 && dy >= 5 && dy <= 7 && ((dx >= 1 && dx <= 4) || (dx >= 11 && dx <= 14))
              if (eye) dy === 6 ? set(x, y, 240, 140, 255) : set(x, y, 176, 40, 214)
              continue
            }
            if (kind === 'end_crystal') {
              if (p.name === 'base') {
                const k = 0.7 + n * 0.5
                set(x, y, 74 * k, 72 * k, 80 * k)
              } else if (p.name === 'core') {
                const k = Math.max(Math.abs(dx - 3.5), Math.abs(dy - 3.5)) / 3.5
                set(x, y, 255 - 40 * k * n, 214 - 90 * k, 246)
              } else {
                const rim = dx === 0 || dy === 0 || dx === 7 || dy === 7
                if (rim || (dx === dy && dx < 4) || dx + dy === 9) set(x, y, 214 + 40 * n, 190 + 40 * n, 236)
              }
              continue
            }
            if (spike) {
              const k = 0.75 + n * 0.35 - (dy / Math.max(1, v1 - v0)) * 0.2
              set(x, y, 150 * k, 146 * k, 158 * k)
            } else if (flat) {
              // 翅膀的皮：骨头从根上往后散开
              const bone = [0, 0.55, 1.1, 1.7].some((s) => Math.abs(dx - dy * s * 0.5 - 6) < 0.8 + (56 - dy) * 0.008) || dy < 2
              const torn = dy > 50 + 5 * Math.sin(dx * 0.45) * noise(dx >> 3, 7)
              if (torn) continue
              const k = 0.8 + n * 0.3
              bone ? set(x, y, 40 * k, 38 * k, 46 * k) : set(x, y, 72 * k, 66 * k, 82 * k)
            } else {
              // 鳞：四格宽、三格高，一行错开半片
              const row = Math.floor(dy / 3)
              const sx = (dx + (row & 1) * 2) % 4
              const sy = dy % 3
              const k = (sy === 0 ? 1.35 : sy === 2 ? 0.62 : 0.95) * (sx === 0 ? 0.7 : 1) * (0.85 + n * 0.3)
              const claw = /foot$/.test(p.name) && i === 3 && dy >= (v1 - v0) / 2
              claw ? set(x, y, 168 * k, 164 * k, 176 * k) : set(x, y, 34 * k, 30 * k, 42 * k)
            }
          }
      }
    }
}

/** 烈焰人（v29）：一块块深浅不一的橙黄，烟杆上半截亮、下半截暗 */
function blazeGlow(def: ModelDef, set: (x: number, y: number, c: RGB, k?: number) => void): void {
  const shades: RGB[] = [[122, 62, 12], [196, 104, 16], [236, 160, 36], [255, 210, 84], [255, 240, 160]]
  for (const c of [def.parts[0].cubes[0], def.parts[1].cubes[0]])
    for (const f of cubeFaces(c)) {
      const [x0, x1] = [f.uvs[1][0], f.uvs[0][0]].sort((a, b) => a - b)
      const [y0, y1] = [f.uvs[0][1], f.uvs[2][1]].sort((a, b) => a - b)
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const rod = c[5] === 2
          const k = noise(x, y) * 2.6 + (rod ? 3.2 - ((y - y0) / Math.max(1, y1 - y0)) * 2.6 : noise(x >> 1, y >> 1) * 1.6)
          set(x, y, shades[Math.max(0, Math.min(4, Math.floor(k)))])
        }
    }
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
  if (texture === 'entity/skeleton/wither_skeleton') {
    px([[1, 3], [2, 3], [1, 4], [2, 4], [5, 3], [6, 3], [5, 4], [6, 4], [3, 5], [4, 5]], [14, 14, 14])
    px([[1, 6], [2, 6], [3, 6], [4, 6], [5, 6], [6, 6]], [28, 28, 28])
    return
  }
  if (texture === 'entity/piglin/zombified_piglin') {
    // 右半边脸露着骨头，眼窝是黑的；左边还有只眼睛
    px([[0, 1], [1, 1], [2, 1], [0, 2], [3, 2], [0, 3], [1, 3], [2, 3], [3, 3], [1, 4], [2, 4]], [214, 206, 182])
    px([[1, 2], [2, 2]], [24, 18, 18])
    px([[7, 2]], [240, 240, 240])
    px([[8, 2]], [30, 24, 24])
    return
  }
  if (texture.startsWith('entity/piglin/')) {
    // 两只眼睛离得很开，眼白在外、眼珠在里
    px([[0, 2], [9, 2]], [250, 250, 250])
    px([[1, 2], [8, 2]], [30, 22, 20])
    px([[0, 1], [1, 1], [8, 1], [9, 1]], [196, 132, 96])
    if (texture.endsWith('brute')) px([[8, 0], [8, 1], [8, 3], [8, 4], [7, 4]], [168, 84, 72])
    return
  }
  if (texture.startsWith('entity/hoglin/')) {
    // 头是横着放的，眼睛在两侧靠后；正面是鼻子
    px([[5, 2], [8, 2]], [70, 36, 32])
    const [sx, sy] = [u, v + d]
    for (const x of [sx + 13, u + d + w + 5]) {
      set(x, sy + 1, [250, 250, 250])
      set(x + 1, sy + 1, texture.endsWith('zoglin') ? [220, 60, 40] : [24, 18, 18])
    }
    return
  }
  if (texture === 'entity/spider/spider') {
    spiderEyes(c, set)
    return
  }
  if (texture === 'entity/enderman/enderman') {
    endermanEyes(c, set)
    return
  }
  if (texture === 'entity/blaze') {
    // 两只发白的眼睛，中间是黑的
    px([[1, 3], [2, 3], [5, 3], [6, 3]], [255, 250, 214])
    px([[1, 4], [6, 4]], [255, 250, 214])
    px([[2, 4], [5, 4]], [40, 20, 8])
    px([[2, 2], [5, 2], [3, 6], [4, 6]], [96, 46, 10])
    return
  }
  if (texture === 'entity/witch') {
    // 眉毛、眼睛（眼白 + 紫色的眼珠）；嘴被鼻子挡住了大半
    px([[1, 4], [2, 4], [5, 4], [6, 4]], [60, 44, 40])
    px([[1, 5], [6, 5]], [240, 240, 240])
    px([[2, 5], [5, 5]], [110, 40, 130])
    px([[2, 8], [3, 8], [4, 8], [5, 8]], [110, 70, 60])
    return
  }
  eye(0, Math.floor(h / 2) - 1)
  eye(w - 2, Math.floor(h / 2) - 1)
  if (texture === 'entity/cow/cow') for (let x = 2; x < w - 2; x++) for (let y = h - 3; y < h; y++) set(fx + x, fy + y, [200, 170, 150])
  if (texture === 'entity/sheep/sheep') for (let x = 2; x < w - 2; x++) set(fx + x, fy + h - 2, [150, 110, 100])
}

type Put = (x: number, y: number, c: RGB, k?: number) => void

const ARMOR_RGB: Record<string, RGB> = { leather: [148, 92, 58], chainmail: [150, 150, 154], iron: [214, 214, 218], gold: [250, 214, 72], diamond: [92, 222, 210], netherite: [78, 70, 76], turtle_scute: [88, 176, 78] }
/** 盔甲（v31）：头盔露出脸，胸甲、护腿、靴子各占身体贴图的一块；边上深一点。不该盖住的地方透明 */
function paintArmor(img: ImageData, c: RGB, leggings: boolean): void {
  const put = (x: number, y: number, k: number) => img.data.set([Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k), 255], (y * img.width + x) * 4)
  const box = (x0: number, y0: number, x1: number, y1: number, skip: (x: number, y: number) => boolean = () => false) => {
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        if (skip(x, y)) continue
        const edge = x === x0 || y === y0 || x === x1 - 1 || y === y1 - 1
        put(x, y, (edge ? 0.72 : 1) * (0.9 + noise(x, y) * 0.16))
      }
  }
  // 护腿那张：腰上一圈，整条腿
  if (leggings) {
    box(16, 27, 40, 32)
    box(4, 16, 8, 20)
    box(0, 20, 16, 29)
    return
  }
  box(8, 0, 16, 8)
  box(0, 8, 32, 13, (x, y) => x >= 9 && x < 15 && y >= 11)
  box(0, 13, 32, 16, (x) => x >= 8 && x < 16)
  box(20, 16, 28, 20)
  box(16, 20, 40, 32, (x, y) => x > 21 && x < 26 && y < 21)
  box(44, 16, 48, 20)
  box(40, 20, 56, 26)
  // 靴子只到小腿
  box(0, 26, 16, 32)
  box(8, 16, 12, 20)
}
/**
 * 玩家（v33）：自己设计的一个人：黑头发扎着一条橙色头带，芥末黄的连帽衫，深灰的裤子，棕色靴子。
 * 里面一层是身体，外面一层只画头发、帽子边和袖口，别的地方透明
 */
function paintPlayer(img: ImageData): void {
  const box = (x0: number, y0: number, x1: number, y1: number, c: RGB, rough = 0.12) => {
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const k = 1 - rough / 2 + noise(x, y) * rough
        img.data.set([Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k), 255], (y * img.width + x) * 4)
      }
  }
  const dot = (x: number, y: number, c: RGB) => box(x, y, x + 1, y + 1, c, 0)
  const [skin, hair, band, coat, coat2, grey, boot]: RGB[] = [[214, 160, 124], [44, 36, 46], [226, 112, 44], [206, 160, 52], [170, 126, 36], [70, 74, 88], [98, 64, 42]]
  // 头：上面和后面是头发，正面是脸
  box(0, 0, 32, 16, hair, 0.25)
  box(8, 9, 16, 16, skin)
  box(0, 12, 8, 16, skin)
  box(16, 12, 24, 16, skin)
  box(0, 10, 32, 11, band)
  for (const x of [9, 13]) {
    dot(x, 12, [250, 250, 250])
    dot(x + 1, 12, [60, 110, 72])
  }
  dot(11, 13, [190, 134, 100])
  dot(12, 13, [190, 134, 100])
  for (const x of [11, 12]) dot(x, 15, [150, 84, 72])
  // 下巴底下
  box(16, 0, 24, 8, skin)
  // 外面一层：刘海，后脑勺长一点
  for (let x = 40; x < 48; x++) box(x, 8, x + 1, 9 + ((x * 3) % 2), hair, 0.25)
  box(32, 8, 40, 11, hair, 0.25)
  box(48, 8, 56, 11, hair, 0.25)
  box(56, 8, 64, 15, hair, 0.25)
  box(40, 0, 48, 8, hair, 0.25)
  // 身子：连帽衫，中间一条拉链，两根帽绳，肚子上一个口袋
  box(16, 16, 40, 32, coat)
  box(20, 16, 28, 20, coat2)
  for (let y = 21; y < 32; y++) dot(23 + (y & 1), y, [120, 88, 28])
  for (const x of [22, 25]) box(x, 20, x + 1, 23, [240, 232, 210])
  box(21, 27, 27, 30, coat2)
  // 帽子搭在背后
  box(32, 32, 40, 38, [0, 0, 0])
  box(33, 36, 39, 40, coat2)
  for (let y = 32; y < 36; y++) for (let x = 32; x < 40; x++) img.data[(y * img.width + x) * 4 + 3] = 0
  for (const [x, y] of [[32, 36], [32, 37], [39, 36], [39, 37]]) img.data[(y * img.width + x) * 4 + 3] = 0
  // 手、脚：左右各一份
  for (const [ax, ay, sx, sy] of [[40, 16, 40, 32], [32, 48, 48, 48]]) {
    box(ax, ay, ax + 16, ay + 16, coat)
    box(ax, ay + 13, ax + 16, ay + 16, skin)
    box(ax + 8, ay, ax + 12, ay + 4, skin)
    box(sx, sy + 11, sx + 16, sy + 13, coat2) // 袖口鼓一圈
  }
  for (const [x, y] of [[0, 16], [16, 48]]) {
    box(x, y, x + 16, y + 16, grey)
    box(x, y + 12, x + 16, y + 16, boot)
    box(x + 8, y, x + 12, y + 4, [60, 38, 26])
  }
}
/** 猪灵腰上的金带子、手腕上的金环 */
function goldBelt(set: Put, brute: boolean): void {
  const gold: RGB = [246, 206, 70]
  for (let x = 16; x < 40; x++) for (const y of [28, 29]) set(x, y, gold, 0.85 + noise(x, y) * 0.25)
  if (!brute) for (let i = 0; i < 6; i++) set(20 + i, 21 + i, gold)
  else for (let x = 40; x < 56; x++) set(x, 28, gold)
}

/** 一个方块在贴图上的 6 个面：[左上角, 右下角] */
function faceRects(c: Cube): [number, number, number, number][] {
  return cubeFaces(c).map((f) => {
    const [x0, x1] = [f.uvs[1][0], f.uvs[0][0]].sort((a, b) => a - b)
    const [y0, y1] = [f.uvs[0][1], f.uvs[2][1]].sort((a, b) => a - b)
    return [x0, y0, x1, y1]
  })
}

/** 岩浆怪（v30）：黑红的硬壳，缝里透着橙光；里面的芯是亮黄的，两只眼睛 */
function paintMagmaCube(def: ModelDef, set: Put): void {
  for (const p of def.parts) {
    const c = p.cubes[0]
    const core = p.name === 'inside'
    for (const [x0, y0, x1, y1] of faceRects(c))
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const n = noise(x, y)
          if (core) set(x, y, n > 0.5 ? [255, 214, 96] : [246, 150, 32])
          else set(x, y, n > 0.8 ? [236, 112, 20] : n > 0.66 ? [150, 48, 12] : [58, 20, 14], 0.85 + noise(y, x) * 0.3)
        }
  }
  // 眼睛在第 2、3 片的正面（原版也是这两片单独占一块贴图）
  for (const i of [2, 3]) {
    const [u, v, , , , , , d] = def.parts[i].cubes[0]
    for (const x of [1, 2, 5, 6]) set(u + d + x, v + d, i === 2 ? [255, 200, 60] : [255, 120, 20])
  }
}

/** 恶魂（v30）：灰白的身子，闭着眼、嘴角往下，脸上两道泪痕；开火时睁开红眼睛、张大嘴 */
function paintGhast(def: ModelDef, set: Put, shooting: boolean): void {
  for (const p of def.parts)
    for (const [x0, y0, x1, y1] of faceRects(p.cubes[0]))
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, noise(x >> 1, y >> 1) > 0.78 ? [214, 214, 218] : [240, 240, 242], 0.95 + noise(x, y) * 0.06)
  const [fx, fy] = [16, 16]
  const box = (x: number, y: number, w: number, h: number, c: RGB) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(fx + x + i, fy + y + j, c)
  }
  const tear: RGB = [176, 178, 186]
  for (const x of [3, 11]) box(x, 8, 2, 4, tear)
  if (shooting) {
    for (const x of [2, 10]) {
      box(x, 5, 4, 3, [56, 20, 20])
      box(x + 1, 6, 2, 2, [220, 36, 24])
    }
    box(5, 10, 6, 5, [70, 24, 24])
    box(6, 11, 4, 3, [30, 8, 8])
  } else {
    for (const x of [2, 10]) box(x, 7, 4, 1, [64, 62, 66])
    box(6, 11, 4, 1, [70, 66, 70])
    set(fx + 5, fy + 12, [70, 66, 70])
    set(fx + 10, fy + 12, [70, 66, 70])
  }
}

/** 潜影贝（v36）：紫色的壳，边上一圈深色、面上一个回字；里面一个米黄色的头，两只眼睛。导弹：白的，往边上变紫。鞘翅：灰紫的膜，一根根骨架 */
const SHELL_RGB: Record<string, RGB> = {
  shulker: [152, 104, 152], white: [214, 218, 220], orange: [236, 116, 22], magenta: [176, 62, 166], light_blue: [62, 170, 214], yellow: [246, 192, 40], lime: [104, 176, 28], pink: [232, 128, 160],
  gray: [58, 62, 66], light_gray: [130, 130, 122], cyan: [22, 126, 138], purple: [110, 44, 156], blue: [48, 52, 146], brown: [108, 68, 38], green: [82, 104, 30], red: [146, 34, 32], black: [28, 28, 32]
}
function paintCity(def: ModelDef, img: ImageData): void {
  const w = img.width
  const put = (x: number, y: number, c: RGB, k = 1, a = 255) => img.data.set([Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k), a], (y * w + x) * 4)
  if (def.texture.endsWith('/elytra')) {
    for (const [x0, y0, x1, y1] of faceRects(def.parts[0].cubes[0]))
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const [i, j] = [x - x0, y - y0]
          // 下边缘是圆弧，露出去的不画
          if (y1 - y0 > 10 && x1 - x0 > 5 && j > 13 + Math.sqrt(Math.max(0, 36 - (i - 4.5) ** 2 * 1.3))) continue
          const rib = (i * 3 + j) % 9 === 0 || i === 0
          put(x, y, rib ? [104, 98, 124] : [146, 142, 168], 0.92 + noise(x, y) * 0.14)
        }
    return
  }
  if (def.texture.endsWith('/spark')) {
    for (const c of def.parts[0].cubes)
      for (const [x0, y0, x1, y1] of faceRects(c))
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) {
            const d = Math.max(Math.abs((x + 0.5 - x0) / (x1 - x0) - 0.5), Math.abs((y + 0.5 - y0) / (y1 - y0) - 0.5)) * 2
            put(x, y, d > 0.8 ? [206, 168, 214] : d > 0.45 ? [232, 216, 236] : [255, 252, 255], 0.95 + noise(x, y) * 0.08)
          }
    return
  }
  const base = SHELL_RGB[def.texture.replace(/^entity\/shulker\/(shulker_)?/, '')] ?? SHELL_RGB.shulker
  for (const p of def.parts)
    for (const [x0, y0, x1, y1] of faceRects(p.cubes[0]))
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const e = Math.min(x - x0, x1 - 1 - x, y - y0, y1 - 1 - y)
          if (p.name === 'head') put(x, y, [228, 216, 168], 0.92 + noise(x, y) * 0.12)
          else put(x, y, base, (e === 0 ? 0.62 : e === 3 && y1 - y0 > 10 ? 0.8 : e === 1 ? 1.14 : 1) * (0.94 + noise(x >> 1, y >> 1) * 0.12))
        }
  // 眼睛在头朝前那一面
  for (const [x, y] of [[7, 60], [10, 60]]) put(x, y, [40, 30, 44])
  for (const [x, y] of [[7, 61], [10, 61]]) put(x, y, [92, 66, 98])
}

/** 蜘蛛头正面的 8 只红眼睛（两只大的、六只小的） */
function spiderEyes(c: Cube, set: (x: number, y: number, c: RGB, k?: number) => void): void {
  const [u, v, , , , , , d] = c
  const fx = u + d
  const fy = v + d
  const red: RGB = [200, 20, 20]
  for (const [x, y] of [[1, 3], [2, 3], [5, 3], [6, 3], [1, 2], [6, 2], [2, 1], [5, 1], [3, 2], [4, 2]]) set(fx + x, fy + y, red)
}

/** 末影人的眼睛（v27）：两条紫色的，中间亮、两头暗 */
function endermanEyes(c: Cube, set: (x: number, y: number, c: RGB, k?: number) => void): void {
  const [u, v, , , , , , d] = c
  for (const x0 of [0, 5]) for (let i = 0; i < 3; i++) set(u + d + x0 + i, v + d + 4, i === 1 ? [238, 160, 255] : [204, 60, 245])
}

/** 史莱姆（v27）：外面一圈半透明的胶（贴图左上那块），里面深一点的身体、眼睛、嘴 */
function paintSlime(img: ImageData): void {
  const w = img.width
  const fill = (x0: number, y0: number, x1: number, y1: number, c: RGB, alpha: number) => {
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const k = 0.9 + noise(x, y) * 0.18
        img.data.set([Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k), alpha], (y * w + x) * 4)
      }
  }
  fill(0, 0, 32, 16, [122, 200, 104], 150)
  // 胶的边亮一点，看得出是个方块
  for (const [a, b] of [[8, 0], [16, 0], [0, 8], [8, 8], [16, 8], [24, 8]])
    for (let i = 0; i < 8; i++)
      for (const [x, y] of [[a + i, b], [a + i, b + 7], [a, b + i], [a + 7, b + i]]) img.data.set([150, 222, 130, 190], (y * w + x) * 4)
  fill(0, 16, 24, 28, [84, 156, 70], 255)
  fill(32, 0, 40, 8, [34, 62, 30], 255)
  fill(32, 8, 36, 10, [34, 62, 30], 255)
}
