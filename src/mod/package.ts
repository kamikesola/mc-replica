import { validateMod, type ModManifest, type ModPackage, type ModTextureDef } from './content'
import { decodePng } from './png'
import { inflate } from './zip'
import { readNbt } from '../save/nbt'
import { packNbt } from '../terrain/worldgen/structure/templateFile'

/**
 * 一堆文件（ZIP 解出来的，或者选的文件夹）→ 一个 mod（v15）。
 *
 * 认两种：
 *   mod      有 mod.json（v14 的格式）
 *   数据包    没有 mod.json、有 pack.mcmeta（原版的数据包）：当成只有 data/ 的 mod，id 用文件名
 *
 * 读哪些文件：
 *   data/**\/*.json                              原样读进 files（配方、战利品表、标签、世界生成……）
 *   data/<ns>/structure/**\/*.nbt（v32）          → 原版的结构模板，转成 JSON（同名的 .json 优先）
 *   assets/<ns>/textures/trims/entity/humanoid/<名字>.png（v33，还有 humanoid_leggings/）→ 盔甲纹饰的样子
 *   assets/<ns>/sounds.json、sounds/**.ogg（v37）→ 声音
 *   assets/<ns>/textures/{block,item}/<名字>.png → 纹理 "<ns>:<名字>"（mod.json 里同名的纹理优先）
 *   mod.json 的 script（v16）→ 脚本的源代码
 *
 * 压缩包里常常多套一层文件夹（rubies.zip 里是 rubies/mod.json），最外层只有一个文件夹时自动去掉。
 * 这个文件和 content.ts 一样不 import 游戏模块（菜单在游戏里用，启动时也可能用）。
 */
export interface PackageResult {
  pkg: ModPackage
  /** 不影响加载的问题（跳过的纹理之类），菜单里显示 */
  warnings: string[]
}

/** 文件名 → 能当 id 的样子：小写、只留字母数字下划线 */
export function slugId(name: string): string {
  const s = name
    .replace(/\.(zip|jar)$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return !s || s === 'minecraft' ? `pack_${s || 'unnamed'}` : /^[0-9]/.test(s) ? `pack_${s}` : s
}

/** 去掉压缩包外面多套的那一层文件夹 */
export function stripRoot(files: Map<string, Uint8Array>): Map<string, Uint8Array> {
  const norm = new Map([...files].map(([p, v]) => [p.replace(/\\/g, '/').replace(/^\.?\//, ''), v]))
  const top = (p: string) => p.split('/')[0]
  const isMarker = (p: string) => p === 'mod.json' || p === 'pack.mcmeta' || p.startsWith('data/') || p.startsWith('assets/')
  if ([...norm.keys()].some(isMarker)) return norm
  const roots = new Set([...norm.keys()].filter((p) => p.includes('/')).map(top))
  if (roots.size !== 1) return norm
  const root = [...roots][0] + '/'
  return new Map([...norm].filter(([p]) => p.startsWith(root)).map(([p, v]) => [p.slice(root.length), v]))
}

const text = (b: Uint8Array) => new TextDecoder().decode(b).replace(/^\uFEFF/, '')

function parseJson(path: string, b: Uint8Array): unknown {
  try {
    return JSON.parse(text(b))
  } catch (e) {
    throw new Error(`${path} 不是合法的 JSON：${(e as Error).message}`)
  }
}

/** pack.mcmeta 的 description 可以是字符串，也可以是文字组件 */
function describe(d: unknown): string {
  if (typeof d === 'string') return d
  if (Array.isArray(d)) return d.map(describe).join('')
  if (d && typeof d === 'object') {
    const o = d as { text?: string; extra?: unknown[] }
    return (o.text ?? '') + (o.extra ?? []).map(describe).join('')
  }
  return ''
}

/** RGBA → base64 */
function toBase64(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}

/**
 * PNG → 16×16 的 RGBA：宽 16、高是 16 的倍数（动画纹理一帧一帧竖着排）取第一帧；
 * 更大的正方形（32、64……）按最近的像素缩小。alpha 只分透明（< 128）和不透明
 */
export function to16(img: { width: number; height: number; data: Uint8Array }): Uint8Array {
  const { width: w, height: h } = img
  let step: number
  if (w === 16 && h % 16 === 0) step = 1
  else if (w === h && w % 16 === 0) step = w / 16
  else throw new Error(`纹理要是 16×16（或者 16 的倍数的正方形），这张是 ${w}×${h}`)
  const out = new Uint8Array(16 * 16 * 4)
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const src = (y * step * w + x * step) * 4
      const dst = (y * 16 + x) * 4
      const a = img.data[src + 3] >= 128
      out[dst] = a ? img.data[src] : 0
      out[dst + 1] = a ? img.data[src + 1] : 0
      out[dst + 2] = a ? img.data[src + 2] : 0
      out[dst + 3] = a ? 255 : 0
    }
  return out
}

/** 灰度的纹饰贴图 → 深浅图。原版的 8 种灰是 224、192……32、0；大一号的图按最近的像素缩小 */
export function toMask(img: { width: number; height: number; data: Uint8Array }): Uint8Array {
  const k = img.width / 64
  if (!Number.isInteger(k) || img.height !== img.width / 2) throw new Error(`纹饰贴图要是 64×32（或者它的整数倍），这张是 ${img.width}×${img.height}`)
  const out = new Uint8Array(64 * 32)
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 64; x++) {
      const i = (y * k * img.width + x * k) * 4
      const gray = (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3
      out[y * 64 + x] = img.data[i + 3] < 128 ? 0 : 1 + Math.min(7, Math.max(0, Math.round((224 - gray) / 32)))
    }
  return out
}

const TEXTURE = /^assets\/([a-z0-9_.-]+)\/textures\/(block|item)\/(.+)\.png$/

export async function packageFromFiles(input: Map<string, Uint8Array>, fileName: string): Promise<PackageResult> {
  const files = stripRoot(input)
  const warnings: string[] = []
  let manifest: ModManifest
  const modJson = files.get('mod.json')
  if (modJson) manifest = parseJson('mod.json', modJson) as ModManifest
  else {
    const mcmeta = files.get('pack.mcmeta')
    if (!mcmeta) throw new Error('这个包里没有 mod.json，也没有 pack.mcmeta（数据包），不知道是什么')
    const meta = parseJson('pack.mcmeta', mcmeta) as { pack?: { description?: unknown; pack_format?: number } }
    manifest = {
      id: slugId(fileName),
      name: fileName.replace(/\.(zip|jar)$/i, ''),
      version: meta.pack?.pack_format ? `数据包格式 ${meta.pack.pack_format}` : '数据包',
      description: describe(meta.pack?.description) || '原版数据包'
    }
  }

  const data: Record<string, unknown> = {}
  for (const [path, b] of files) if (path.startsWith('data/') && path.endsWith('.json')) data[path] = parseJson(path, b)
  // v32：原版的结构模板（结构方块存出来的 .nbt）。1.21 以前的文件夹叫 structures
  for (const [path, b] of files) {
    const m = /^(data\/[^/]+\/)structures?\/(.+)\.nbt$/.exec(path)
    if (!m) continue
    try {
      data[`${m[1]}structure/${m[2]}.json`] ??= packNbt(readNbt(b[0] === 0x1f && b[1] === 0x8b ? await inflate(b, 'gzip') : b))
    } catch (e) {
      warnings.push(`${path}：读不了（${e instanceof Error ? e.message : String(e)}）`)
    }
  }

  // v33：盔甲纹饰的贴图（原版资源包的格式），变成一张深浅图：0 没有，1（亮）到 8（暗）
  for (const [path, b] of files) {
    const m = /^assets\/([^/]+)\/textures\/trims\/entity\/(humanoid(?:_leggings)?)\/(.+)\.png$/.exec(path)
    if (!m) continue
    try {
      data[`assets/${m[1]}/trims/${m[2]}/${m[3]}`] = toBase64(toMask(await decodePng(b)))
    } catch (e) {
      warnings.push(`${path}：${(e as Error).message}，跳过`)
    }
  }

  // v37：声音（原版资源包的格式）：sounds.json 和 sounds/ 下的 .ogg
  for (const [path, b] of files) {
    if (/^assets\/[^/]+\/sounds\.json$/.test(path)) data[path] = parseJson(path, b)
    if (!/^assets\/[^/]+\/sounds\/.+\.ogg$/.test(path)) continue
    if (b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53) data[path] = `base64:${toBase64(b)}`
    else warnings.push(`${path}：不是 Ogg 文件，跳过`)
  }

  const textures: Record<string, ModTextureDef> = {}
  for (const [path, b] of [...files].sort(([a], [c]) => (a < c ? -1 : 1))) {
    const m = TEXTURE.exec(path)
    if (!m) continue
    const id = `${m[1]}:${m[3]}`
    if (manifest.textures?.[id]) {
      warnings.push(`${path}：mod.json 里有同名的纹理 ${id}，用 mod.json 的`)
      continue
    }
    if (textures[id]) {
      warnings.push(`${path}：block/ 和 item/ 里都有 ${id}，用 block/ 的`)
      continue
    }
    try {
      textures[id] = { rgba: toBase64(to16(await decodePng(b))) }
    } catch (e) {
      warnings.push(`${path}：${(e as Error).message}，跳过`)
    }
  }
  if (Object.keys(textures).length) manifest = { ...manifest, textures: { ...textures, ...(manifest.textures ?? {}) } }

  validateMod(manifest)
  if (!modJson && !Object.keys(data).length) throw new Error('数据包里没有 data/ 下的 JSON 文件')
  // v16：脚本（mod.json 的 script）
  if (manifest.script !== undefined) {
    const src = files.get(manifest.script)
    if (!src) throw new Error(`mod.json 里写了 script: ${manifest.script}，但包里没有这个文件`)
    return { pkg: { manifest, files: data, script: new TextDecoder().decode(src) }, warnings }
  }
  return { pkg: { manifest, files: data }, warnings }
}
