/**
 * 测试用：写 ZIP 和 PNG（v15，测 src/mod/zip.ts、png.ts）。用 Node 的 zlib 压缩，CRC32 自己算（老版本 Node 没有 zlib.crc32）。
 */
import { deflateRawSync, deflateSync } from 'node:zlib'

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** 写一个 ZIP：每项不压缩（store）或 deflate；名字按 UTF-8 */
export function makeZip(entries: { name: string; data: Uint8Array | string; store?: boolean }[]): Uint8Array {
  const enc = new TextEncoder()
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const e of entries) {
    const name = Buffer.from(enc.encode(e.name))
    const raw = typeof e.data === 'string' ? enc.encode(e.data) : e.data
    const data = e.store ? Buffer.from(raw) : deflateRawSync(raw)
    const method = e.store ? 0 : 8
    const crc = crc32(raw)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x800, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, data)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x800, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(raw.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)
    offset += 30 + name.length + data.length
  }
  const dir = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(offset, 16)
  return new Uint8Array(Buffer.concat([...locals, dir, end]))
}

function chunk(type: string, body: Uint8Array): Buffer {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length, 0)
  head.write(type, 4, 'latin1')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(new Uint8Array(Buffer.concat([head.subarray(4), Buffer.from(body)]))), 0)
  return Buffer.concat([head, Buffer.from(body), crc])
}

/**
 * 写一个 PNG。samples：每行的原始样本字节（不含滤波字节），按颜色类型、位深排好；
 * filters：每行用哪种滤波（0..4，循环用），测解码时的反滤波
 */
export function makePng(opts: { width: number; height: number; color: number; depth: number; rows: Uint8Array[]; palette?: number[]; trns?: number[]; filters?: number[] }): Uint8Array {
  const { width, height, color, depth, rows } = opts
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color]!
  const bpp = Math.max(1, (channels * depth) >> 3)
  const out: number[] = []
  rows.forEach((row, y) => {
    const f = (opts.filters ?? [0])[y % (opts.filters ?? [0]).length]
    const prev = y > 0 ? rows[y - 1] : new Uint8Array(row.length)
    out.push(f)
    for (let x = 0; x < row.length; x++) {
      const a = x >= bpp ? row[x - bpp] : 0
      const b = prev[x]
      const c = x >= bpp ? prev[x - bpp] : 0
      let p = 0
      if (f === 1) p = a
      else if (f === 2) p = b
      else if (f === 3) p = (a + b) >> 1
      else if (f === 4) {
        const pa = Math.abs(b - c)
        const pb = Math.abs(a - c)
        const pc = Math.abs(a + b - 2 * c)
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      out.push((row[x] - p) & 255)
    }
  })
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = depth
  ihdr[9] = color
  const parts = [Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr)]
  if (opts.palette) parts.push(chunk('PLTE', Uint8Array.from(opts.palette)))
  if (opts.trns) parts.push(chunk('tRNS', Uint8Array.from(opts.trns)))
  parts.push(chunk('IDAT', deflateSync(Uint8Array.from(out))), chunk('IEND', new Uint8Array(0)))
  return new Uint8Array(Buffer.concat(parts))
}

/** RGBA 像素 → 颜色类型 6、位深 8 的 PNG */
export function rgbaPng(width: number, height: number, rgba: Uint8Array, filters?: number[]): Uint8Array {
  const rows = Array.from({ length: height }, (_, y) => rgba.subarray(y * width * 4, (y + 1) * width * 4))
  return makePng({ width, height, color: 6, depth: 8, rows, filters })
}
