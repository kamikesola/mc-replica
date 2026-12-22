import { inflate } from './zip'

/**
 * 读 PNG（v15）：mod 的纹理。自己解而不用 canvas，是为了在 Node 测试里也能跑、结果和浏览器一模一样。
 *
 * PNG 是一串块（chunk）：IHDR（宽高、颜色类型、位深）、PLTE（调色板）、tRNS（透明）、IDAT（压缩的像素）、IEND。
 * 像素数据用 zlib 压缩，每一行前面有一个字节的“滤波方式”（0 不滤、1 减左边、2 减上边、3 减平均、4 Paeth），解压后要按行还原。
 *
 * 支持：灰度、RGB、调色板、灰度 + 透明、RGBA；位深 1/2/4/8（灰度、调色板）、8/16（其他，16 位取高字节）。不支持隔行扫描。
 */
export interface Image {
  width: number
  height: number
  /** RGBA，每像素 4 字节 */
  data: Uint8Array
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

export async function decodePng(bytes: Uint8Array): Promise<Image> {
  if (!SIGNATURE.every((b, i) => bytes[i] === b)) throw new Error('不是 PNG 文件')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let width = 0
  let height = 0
  let depth = 0
  let color = 0
  let palette: Uint8Array | null = null
  let trns: Uint8Array | null = null
  const idat: Uint8Array[] = []
  for (let p = 8; p + 8 <= bytes.length; ) {
    const len = view.getUint32(p)
    const type = String.fromCharCode(...bytes.subarray(p + 4, p + 8))
    const body = bytes.subarray(p + 8, p + 8 + len)
    if (type === 'IHDR') {
      width = view.getUint32(p + 8)
      height = view.getUint32(p + 12)
      depth = body[8]
      color = body[9]
      if (body[12] !== 0) throw new Error('不支持隔行扫描的 PNG（另存时关掉“交错”）')
    } else if (type === 'PLTE') palette = body
    else if (type === 'tRNS') trns = body
    else if (type === 'IDAT') idat.push(body)
    else if (type === 'IEND') break
    p += 12 + len
  }
  if (!width || !height) throw new Error('PNG 没有 IHDR')

  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color]
  if (!channels) throw new Error(`不认识的 PNG 颜色类型 ${color}`)
  const ok = color === 0 || color === 3 ? [1, 2, 4, 8, 16].includes(depth) && !(color === 3 && depth === 16) : depth === 8 || depth === 16
  if (!ok) throw new Error(`不支持的 PNG 位深 ${depth}（颜色类型 ${color}）`)

  const joined = new Uint8Array(idat.reduce((n, c) => n + c.length, 0))
  let o = 0
  for (const c of idat) {
    joined.set(c, o)
    o += c.length
  }
  const raw = await inflate(joined, 'deflate')

  // 按行还原滤波。bpp：一个像素占几个字节（不足 1 字节按 1 算）
  const bitsPerPixel = channels * depth
  const stride = Math.ceil((width * bitsPerPixel) / 8)
  const bpp = Math.max(1, bitsPerPixel >> 3)
  const pix = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const cur = pix.subarray(y * stride, (y + 1) * stride)
    const prev = y > 0 ? pix.subarray((y - 1) * stride, y * stride) : new Uint8Array(stride)
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0
      const b = prev[x]
      const c = x >= bpp ? prev[x - bpp] : 0
      let v = src[x]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const pa = Math.abs(b - c)
        const pb = Math.abs(a - c)
        const pc = Math.abs(a + b - 2 * c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      } else if (filter !== 0) throw new Error(`PNG 的滤波方式 ${filter} 不对`)
      cur[x] = v
    }
  }

  // 每个样本：位深 < 8 时从字节里拆出来，16 位取高字节；灰度的 1/2/4 位放大到 0..255
  const sample = (row: number, i: number): number => {
    const r = row * stride
    if (depth === 8) return pix[r + i]
    if (depth === 16) return pix[r + i * 2]
    const perByte = 8 / depth
    const byte = pix[r + Math.floor(i / perByte)]
    return (byte >> (8 - depth * ((i % perByte) + 1))) & ((1 << depth) - 1)
  }
  const scale = color === 0 && depth < 8 ? 255 / ((1 << depth) - 1) : 1
  const out = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const o4 = (y * width + x) * 4
      const s = (k: number) => sample(y, x * channels + k)
      let r: number, g: number, b: number
      let a = 255
      if (color === 3) {
        const i = s(0)
        if (!palette || i * 3 + 2 >= palette.length) throw new Error('PNG 的调色板不对')
        ;[r, g, b] = [palette[i * 3], palette[i * 3 + 1], palette[i * 3 + 2]]
        if (trns && i < trns.length) a = trns[i]
      } else if (color === 0 || color === 4) {
        r = g = b = Math.round(s(0) * scale)
        if (color === 4) a = s(1)
        else if (trns && depth <= 8 && s(0) === trns[1]) a = 0
      } else {
        ;[r, g, b] = [s(0), s(1), s(2)]
        if (color === 6) a = s(3)
        else if (trns && depth === 8 && r === trns[1] && g === trns[3] && b === trns[5]) a = 0
      }
      out[o4] = r
      out[o4 + 1] = g
      out[o4 + 2] = b
      out[o4 + 3] = a
    }
  return { width, height, data: out }
}
