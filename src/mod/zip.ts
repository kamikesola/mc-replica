/**
 * 读 ZIP（v15）：在游戏里加载 mod、数据包。浏览器和 Node 都自带 DecompressionStream('deflate-raw')，不用引库。
 *
 * ZIP 的结构：文件末尾有“中央目录结束记录”（EOCD），指向中央目录；中央目录里每个文件一条，
 * 写着名字、压缩方式、压缩后大小、本地头的位置；本地头后面紧跟着数据。
 * 只认“不压缩”（0）和 deflate（8），不认加密和 ZIP64（单个文件或整个包超过 4 GB 才会用到）。
 *
 * 只解压 filter 选中的文件：一个 mod 里可能有用不到的东西（说明图、源文件），不用全解开。
 */
export type ZipFilter = (name: string) => boolean

const EOCD = 0x06054b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50

export async function readZip(data: ArrayBuffer | Uint8Array, filter: ZipFilter = () => true): Promise<Map<string, Uint8Array>> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // EOCD 在最后 22 字节 + 最长 65535 字节的注释里，从后往前找
  let eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--)
    if (view.getUint32(i, true) === EOCD) {
      eocd = i
      break
    }
  if (eocd < 0) throw new Error('不是 ZIP 文件（找不到中央目录）')
  const count = view.getUint16(eocd + 10, true)
  const dirOffset = view.getUint32(eocd + 16, true)
  if (count === 0xffff || dirOffset === 0xffffffff) throw new Error('不支持 ZIP64（太大的压缩包）')

  const utf8 = new TextDecoder()
  const out = new Map<string, Uint8Array>()
  let p = dirOffset
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== CENTRAL) throw new Error('ZIP 的中央目录坏了')
    const flags = view.getUint16(p + 8, true)
    const method = view.getUint16(p + 10, true)
    const size = view.getUint32(p + 20, true)
    const nameLen = view.getUint16(p + 28, true)
    const extraLen = view.getUint16(p + 30, true)
    const commentLen = view.getUint16(p + 32, true)
    const local = view.getUint32(p + 42, true)
    const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, '/')
    p += 46 + nameLen + extraLen + commentLen
    if (name.endsWith('/') || !filter(name)) continue
    if (flags & 1) throw new Error(`${name} 是加密的，读不了`)
    if (view.getUint32(local, true) !== LOCAL) throw new Error(`${name} 的本地头坏了`)
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const raw = bytes.subarray(start, start + size)
    if (method === 0) out.set(name, raw.slice())
    else if (method === 8) out.set(name, await inflate(raw, 'deflate-raw'))
    else throw new Error(`${name} 用了不支持的压缩方式（${method}）`)
  }
  return out
}

/** 解压：deflate-raw（ZIP 里的）或 deflate（带 zlib 头，PNG 里的） */
export async function inflate(data: Uint8Array, format: 'deflate-raw' | 'deflate' | 'gzip'): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream(format))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
