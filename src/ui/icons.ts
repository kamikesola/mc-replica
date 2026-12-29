import { tint } from '../items/dye'
import { itemArt } from './itemArt'
import { BLOCKS, NAME_BY_BLOCK, propOf, withState, type BlockType } from '../terrain/blocks'
import { boxesOf } from '../terrain/mesh/boxes'
import { blockOfItem, type ItemStack } from '../items/items'
import { isPotionItem, potionColor } from '../items/potions'
import { resourceName } from '../terrain/models/bakery'
import type { LoadedPack } from '../terrain/models/pack'
import { paintAll, TEX, TEXTURE_LAYER, TINT_BY_LAYER, type TextureName } from '../terrain/textures/painters'
import { modItems, splitId } from '../mod/content'
import { trimPalette } from '../items/trims'
import { ICON_TRIM, trimShades } from '../entity/trimArt'

/** 物品栏里的默认颜色（原版物品图标用的也是固定颜色）：草、树叶、水 */
const ICON_TINT = [0, 0x91bd59, 0x48b518, 0x3f76e4]

/**
 * 物品栏图标：用方块自己的纹理画一个斜 45° 的小立方体（和原版物品栏里的方块图标一样）。
 *
 * 做法：把顶面、侧面纹理各画到一个 16×16 的小画布上，再用 setTransform 把它们
 * “压扁 + 斜切”贴到立方体的三个可见面上，左右两面调暗一点。结果转成图片地址给 <img> 用。
 */
let pixels: Uint8Array | null = null

function layerCanvas(layer: number, brightness: number, holes = false): HTMLCanvasElement {
  pixels ??= paintAll()
  const c = document.createElement('canvas')
  c.width = c.height = TEX
  const img = new ImageData(TEX, TEX)
  const off = layer * TEX * TEX * 4
  const tint = ICON_TINT[TINT_BY_LAYER[layer] & 3]
  const k = [(tint >> 16) & 255, (tint >> 8) & 255, tint & 255].map((v) => v / 255)
  for (let i = 0; i < TEX * TEX * 4; i += 4) {
    // alpha < 255 的像素要染色（见 textures/painters.ts）
    const t = tint !== 0 && (holes || pixels[off + i + 3] < 255)
    img.data[i] = pixels[off + i] * brightness * (t ? k[0] : 1)
    img.data[i + 1] = pixels[off + i + 1] * brightness * (t ? k[1] : 1)
    img.data[i + 2] = pixels[off + i + 2] * brightness * (t ? k[2] : 1)
    img.data[i + 3] = holes && pixels[off + i + 3] === 0 ? 0 : 255
  }
  c.getContext('2d')!.putImageData(img, 0, 0)
  return c
}

const cache = new Map<BlockType, string>()

/** 小盒子拼的方块（v23：火把、拉杆、比较器、压力板……）：每个盒子画看得见的三个面，远的先画 */
function boxesIcon(type: BlockType): string {
  // 拉杆、按钮画放在地上的样子；中继器、比较器转过来，看得见火把
  let s: number = type
  if (propOf(s, 'face') !== undefined) s = withState(s, { face: 'floor' })
  if (propOf(s, 'extended') !== undefined) s = withState(s, { facing: 'up' }) // v24：活塞脸朝上
  const size = 64
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  g.imageSmoothingEnabled = false
  const k = 2
  const mid = size / 2
  const depth = (b: number[]) => b[0] + b[3] + b[1] + b[4] + b[2] + b[5]
  const layers = new Map<string, HTMLCanvasElement>()
  const canvas = (layer: number, light: number) => {
    const key = `${layer},${light}`
    if (!layers.has(key)) layers.set(key, layerCanvas(layer, light))
    return layers.get(key)!
  }
  for (const { box, faces, layer } of [...boxesOf(s)].sort((a, b) => depth(a.box) - depth(b.box))) {
    const [x0, y0, z0, x1, y1, z1] = box
    const draw = (light: number, u: number, v: number, w: number, h: number) => w > 0 && h > 0 && g.drawImage(canvas(layer, light), u, v, w, h, u, v, w, h)
    if (faces.includes(3)) {
      g.setTransform(k, k / 2, -k, k / 2, mid, (16 - y1) * k)
      draw(1, x0, z0, x1 - x0, z1 - z0)
    }
    if (faces.includes(5)) {
      g.setTransform(k, k / 2, 0, k, mid - z1 * k, (z1 * k) / 2)
      draw(0.8, x0, 16 - y1, x1 - x0, y1 - y0)
    }
    if (faces.includes(1)) {
      g.setTransform(k, -k / 2, 0, k, mid + (x1 - 16) * k, ((x1 + 16) * k) / 2)
      draw(0.6, 16 - z1, 16 - y1, z1 - z0, y1 - y0)
    }
  }
  return c.toDataURL()
}

export function blockIcon(type: BlockType): string {
  const hit = cache.get(type)
  if (hit) return hit
  if (BLOCKS[type].shape === 'boxes') {
    const url = boxesIcon(type)
    cache.set(type, url)
    return url
  }
  const { top, side } = BLOCKS[type].textures
  // v24：花草、梯子、藤蔓：和原版一样是一张平的小图（以前画成了贴着花的黑方块）
  if (/^(cross|ladder|multiface|rail)$/.test(BLOCKS[type].shape)) {
    const url = layerCanvas(TEXTURE_LAYER[side], 1, true).toDataURL()
    cache.set(type, url)
    return url
  }
  // v22：熔炉、发射器、投掷器：左边那面画正面
  const front = /^minecraft:(furnace|dispenser|dropper)$/.exec(NAME_BY_BLOCK[type] ?? '')?.[1]
  const size = 64
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  g.imageSmoothingEnabled = false // 保持像素风

  const s = size / 2 // 立方体半宽
  const k = s / TEX // 纹理像素 → 画布像素
  const h = s / 2 // 顶面菱形的半高
  // 顶面：菱形。纹理的 x 轴映射到右下方向，y 轴映射到左下方向
  g.setTransform(k, k / 2, -k, k / 2, s, 0)
  g.drawImage(layerCanvas(TEXTURE_LAYER[top], 1), 0, 0)
  // 左面
  g.setTransform(k, k / 2, 0, k, 0, h)
  g.drawImage(layerCanvas(TEXTURE_LAYER[front ? (`${front}_front` as TextureName) : side], 0.8), 0, 0)
  // 右面
  g.setTransform(k, -k / 2, 0, k, s, s)
  g.drawImage(layerCanvas(TEXTURE_LAYER[side], 0.6), 0, 0)

  const url = c.toDataURL()
  cache.set(type, url)
  return url
}

// ---------------------------------------------------------------- 物品图标（v10）

/**
 * 物品的图标。有资源包时照原版：
 *   items/<名字>.json 里的模型是 block/... → 方块图标（斜 45° 的立方体，顶面、两个侧面用模型里第一个盒子的纹理）
 *   是 item/... → 平面图标：模型（沿 parent 找）的 layer0 纹理，按 tints 染色（草色、树叶色、固定颜色）
 * 没有资源包：能放下去的物品用 v1 的程序纹理方块图标，其他的画一个带首字母的方块。
 * 图标要读图片，所以是异步的。
 */
const itemCache = new Map<string, Promise<string>>()

/** 一样的图标用一样的 key：药水、药箭按颜色分（v26） */
export const iconKey = (st: ItemStack): string => (st.dye !== undefined ? `${st.item}%${st.dye}` : st.charged ? 'minecraft:crossbow_arrow' : isPotionItem(st.item) ? `${st.item}#${potionColor(st)}` : st.trim && trimPalette(st) ? `${st.item}~${st.trim.pattern}~${st.trim.material}` : st.item)

/** 一组东西的图标（v26）：药水按里面的颜色画 */
export function stackIcon(st: ItemStack, pack: LoadedPack | null): Promise<string> {
  if (st.charged) return itemIcon('minecraft:crossbow_arrow', pack) // v31：上好弦的弩
  if (st.dye !== undefined) return dyedIcon(st, pack) // v40
  if (st.trim && trimPalette(st)) return trimmedIcon(st, pack) // v33
  if (!isPotionItem(st.item)) return itemIcon(st.item, pack)
  const key = iconKey(st)
  let r = itemCache.get(key)
  if (!r) itemCache.set(key, (r = makeItemIcon(st.item, pack, potionColor(st)).catch(() => letterIcon(st.item))))
  return r
}

/** 染过的皮甲（v40） */
function dyedIcon(st: ItemStack, pack: LoadedPack | null): Promise<string> {
  const key = iconKey(st)
  let r = itemCache.get(key)
  if (r) return r
  r = itemIcon(st.item, pack).then(
    (url) =>
      new Promise<string>((done) => {
        const img = new Image()
        img.onerror = () => done(url)
        img.onload = () => {
          const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height })
          const g = c.getContext('2d')!
          g.drawImage(img, 0, 0)
          const d = g.getImageData(0, 0, c.width, c.height)
          tint(d.data, st.dye!)
          g.putImageData(d, 0, 0)
          done(c.toDataURL())
        }
        img.src = url
      })
  )
  itemCache.set(key, r)
  return r
}

/** 镶了纹饰的盔甲（v33）：在原来的图标上点几下材料的颜色。和原版一样，图标看得出材料，看不出样式 */
function trimmedIcon(st: ItemStack, pack: LoadedPack | null): Promise<string> {
  const p = trimPalette(st)!
  const key = `${st.item}~${p.color}~${p.dark}`
  let r = itemCache.get(key)
  if (r) return r
  const dots = ICON_TRIM[/_(\w+)$/.exec(st.item)?.[1] ?? ''] ?? []
  r = itemIcon(st.item, pack).then(
    (url) =>
      new Promise<string>((done) => {
        const img = new Image()
        img.onerror = () => done(url)
        img.onload = () => {
          const c = Object.assign(document.createElement('canvas'), { width: TEX, height: TEX })
          const g = c.getContext('2d')!
          g.imageSmoothingEnabled = false
          g.drawImage(img, 0, 0, TEX, TEX)
          const d = g.getImageData(0, 0, TEX, TEX)
          const shades = trimShades(p.color, p.dark)
          for (const [x, y, k] of dots) if (d.data[(y * TEX + x) * 4 + 3] > 127) d.data.set(shades[k - 1], (y * TEX + x) * 4)
          g.putImageData(d, 0, 0)
          done(c.toDataURL())
        }
        img.src = url
      })
  )
  itemCache.set(key, r)
  return r
}

export function itemIcon(item: string, pack: LoadedPack | null): Promise<string> {
  let r = itemCache.get(item)
  if (!r) itemCache.set(item, (r = makeItemIcon(item, pack, potionColor({ item, count: 1 })).catch(() => letterIcon(item))))
  return r
}

async function makeItemIcon(item: string, pack: LoadedPack | null, potion: number): Promise<string> {
  const [ns, short] = splitId(item)
  // v14：mod 的物品（不是方块的）：用 mod.json 里的像素画画一个平面图标
  const modItem = ns === 'minecraft' ? undefined : modItems().find((i) => i.id === item)
  if (modItem?.texture && TEXTURE_LAYER[modItem.texture as TextureName]) return layerIcon(TEXTURE_LAYER[modItem.texture as TextureName])
  if (pack && ns === 'minecraft') {
    const def = (await pack.json(`items/${short}`)) as Record<string, unknown> | undefined
    // v31：弩的模型按有没有上弦挑，直接点名
    const ref = /^crossbow(_arrow)?$/.test(short) ? { model: `item/${short}` } : def && findModel(def)
    if (ref) {
      const tints = [0, 1].map((i) => tintColor(((ref as { tints?: unknown }).tints as Record<string, unknown>[] | undefined)?.[i], potion))
      const tint = tints[0]
      const model = resourceName(ref.model)
      const resolved = await resolve(pack, model)
      if (model.startsWith('block/') && resolved.elements) {
        const faces = (resolved.elements[0]?.faces ?? {}) as Record<string, { texture: string; tintindex?: number }>
        const tex = async (f: string) => {
          const face = faces[f] ?? Object.values(faces)[0]
          if (!face) return null
          const img = await pack.image(textureOf(resolved.textures, face.texture))
          return img && { img, tint: face.tintindex !== undefined && face.tintindex >= 0 ? tint : 0 }
        }
        const [top, left, right] = await Promise.all([tex('up'), tex('south'), tex('east')])
        if (top || left || right) return cubeIcon(top, left, right)
      }
      const layer0 = resolved.textures.layer0
      if (layer0) {
        const img = await pack.image(textureOf(resolved.textures, layer0))
        // v26：两层的（药水：染了色的水 + 瓶子；药箭：箭头 + 箭杆）叠在一起
        const layer1 = resolved.textures.layer1
        const over = layer1 ? await pack.image(textureOf(resolved.textures, layer1)) : null
        if (img) return flatIcon([[img, tint], ...(over ? [[over, tints[1]] as [ImageBitmap, number]] : [])])
      }
    }
  }
  // v19：工具、盔甲、书这些自己画（放得下去的物品，比如红石，也先看这里）
  const art = ns === 'minecraft' ? itemArt(short, isPotionItem(item) ? potion : undefined) : null
  if (art) return art
  const b = blockOfItem(item)
  if (b !== undefined && BLOCKS[b]?.textures) return blockIcon(b)
  return letterIcon(item)
}

/** items/*.json 里第一个 "minecraft:model" 类型的模型（有的物品按条件选模型，取第一个） */
function findModel(o: unknown): { model: string; tints?: unknown[] } | null {
  if (!o || typeof o !== 'object') return null
  const r = o as Record<string, unknown>
  if (String(r.type ?? '').endsWith('model') && typeof r.model === 'string') return r as { model: string }
  for (const v of Object.values(r)) {
    const f = Array.isArray(v) ? v.map(findModel).find(Boolean) : findModel(v)
    if (f) return f
  }
  return null
}

/** 物品图标某一层的染色 */
function tintColor(t: Record<string, unknown> | undefined, potion: number): number {
  if (!t) return 0
  const type = String(t.type).replace('minecraft:', '')
  if (type === 'grass') return 0x91bd59
  if (type === 'foliage') return 0x48b518
  if (type === 'potion') return potion
  if (type === 'constant') return Number(t.value) & 0xffffff
  return 0
}

/** 沿 parent 合并纹理，elements 取最近的（同 bakery.ts） */
async function resolve(pack: LoadedPack, name: string): Promise<{ textures: Record<string, string>; elements?: { faces: Record<string, unknown> }[] }> {
  const chain: Record<string, unknown>[] = []
  let cur: string | undefined = name
  while (cur && chain.length < 16) {
    const m = (await pack.json(`models/${cur}`)) as Record<string, unknown> | undefined
    if (!m) break
    chain.push(m)
    cur = typeof m.parent === 'string' ? resourceName(m.parent) : undefined
  }
  const textures: Record<string, string> = {}
  for (let i = chain.length - 1; i >= 0; i--) Object.assign(textures, chain[i].textures)
  const elements = chain.find((m) => m.elements)?.elements as { faces: Record<string, unknown> }[] | undefined
  return { textures, elements }
}

function textureOf(textures: Record<string, string>, ref: string): string {
  let r = ref
  for (let i = 0; i < 8 && r.startsWith('#'); i++) r = textures[r.slice(1)] ?? r
  return resourceName(r)
}

/** 一张图片的第一帧（正方形），可选染色、调暗 */
function frame(img: ImageBitmap, tint: number, brightness = 1): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = TEX
  const g = c.getContext('2d')!
  g.imageSmoothingEnabled = false
  g.drawImage(img, 0, 0, img.width, img.width, 0, 0, TEX, TEX)
  if (tint || brightness !== 1) {
    const d = g.getImageData(0, 0, TEX, TEX)
    const k = tint ? [(tint >> 16) & 255, (tint >> 8) & 255, tint & 255].map((v) => v / 255) : [1, 1, 1]
    for (let i = 0; i < d.data.length; i += 4) for (let j = 0; j < 3; j++) d.data[i + j] *= k[j] * brightness
    g.putImageData(d, 0, 0)
  }
  return c
}

function cubeIcon(top: { img: ImageBitmap; tint: number } | null, left: typeof top, right: typeof top): string {
  const size = 64
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  g.imageSmoothingEnabled = false
  const s = size / 2
  const k = s / TEX
  const h = s / 2
  if (top) {
    g.setTransform(k, k / 2, -k, k / 2, s, 0)
    g.drawImage(frame(top.img, top.tint), 0, 0)
  }
  if (left) {
    g.setTransform(k, k / 2, 0, k, 0, h)
    g.drawImage(frame(left.img, left.tint, 0.8), 0, 0)
  }
  if (right) {
    g.setTransform(k, -k / 2, 0, k, s, s)
    g.drawImage(frame(right.img, right.tint, 0.6), 0, 0)
  }
  return c.toDataURL()
}

function flatIcon(layers: [ImageBitmap, number][]): string {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  g.imageSmoothingEnabled = false
  for (const [img, tint] of layers) g.drawImage(frame(img, tint), 0, 0, 64, 64)
  return c.toDataURL()
}

/** 传送门的贴图（v28，走进去时盖住屏幕的那一层）：有资源包用资源包的 */
export async function portalImage(pack: LoadedPack | null): Promise<string> {
  const img = await pack?.image('block/nether_portal')
  return img ? flatIcon([[img, 0]]) : layerIcon(TEXTURE_LAYER.nether_portal)
}

/** 一层程序纹理（包括 mod 的像素画）画成平面图标，保留透明像素 */
function layerIcon(layer: number): string {
  pixels ??= paintAll()
  const c = document.createElement('canvas')
  c.width = c.height = TEX
  const img = new ImageData(TEX, TEX)
  img.data.set(pixels.subarray(layer * TEX * TEX * 4, (layer + 1) * TEX * TEX * 4))
  c.getContext('2d')!.putImageData(img, 0, 0)
  const out = document.createElement('canvas')
  out.width = out.height = 64
  const g = out.getContext('2d')!
  g.imageSmoothingEnabled = false
  g.drawImage(c, 0, 0, 64, 64)
  return out.toDataURL()
}

/** 没有图片时：带首字母的方块 */
function letterIcon(item: string): string {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  let h = 0
  for (const ch of item) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  g.fillStyle = `hsl(${h % 360} 40% 45%)`
  g.fillRect(8, 8, 48, 48)
  g.fillStyle = '#fff'
  g.font = 'bold 28px sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(splitId(item)[1].slice(0, 1).toUpperCase(), 32, 34)
  return c.toDataURL()
}
