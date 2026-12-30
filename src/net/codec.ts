/**
 * 消息 ↔ 字节（v43）。消息都是普通的数据：数、字、真假、列表、对象、几种数组。
 *
 * 为什么不用 JSON：一秒 20 次、每次几百个数。JSON 里 -8.457182096750818 要 18 个字，这里 9 个字节；
 * 整数大多 1 到 2 个字节；重复的字（字段名、物品名）只写一次，后面写它是第几个。
 * 数要一位不差：放得进 32 位浮点的才用 32 位，别的用 64 位。
 */
const enum T {
  null,
  undefined,
  false,
  true,
  int,
  f32,
  f64,
  /** 第一次出现的字；之前出现过的字 */
  text,
  again,
  list,
  object,
  u8,
  u16,
  i32,
  f32s,
  bigint
}

const utf8 = new TextEncoder()
const unutf8 = new TextDecoder()

class Writer {
  private bytes = new Uint8Array(1024)
  private view = new DataView(this.bytes.buffer)
  private at = 0
  private readonly texts = new Map<string, number>()

  private room(n: number): void {
    if (this.at + n <= this.bytes.length) return
    const more = new Uint8Array(Math.max(this.bytes.length * 2, this.at + n))
    more.set(this.bytes)
    this.bytes = more
    this.view = new DataView(more.buffer)
  }
  private byte(v: number): void {
    this.room(1)
    this.bytes[this.at++] = v
  }
  /** 不小于 0 的整数：每个字节 7 位，最高位是“后面还有” */
  private size(v: number): void {
    while (v >= 128) {
      this.byte((v % 128) | 128)
      v = Math.floor(v / 128)
    }
    this.byte(v)
  }
  private raw(a: Uint8Array | Uint16Array | Int32Array | Float32Array, tag: T): void {
    this.byte(tag)
    this.size(a.length)
    this.room(a.byteLength)
    this.bytes.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), this.at)
    this.at += a.byteLength
  }
  private text(s: string): void {
    const n = this.texts.get(s)
    if (n !== undefined) {
      this.byte(T.again)
      return this.size(n)
    }
    this.texts.set(s, this.texts.size)
    const b = utf8.encode(s)
    this.byte(T.text)
    this.size(b.length)
    this.room(b.length)
    this.bytes.set(b, this.at)
    this.at += b.length
  }

  value(v: unknown): void {
    switch (typeof v) {
      case 'undefined':
        return this.byte(T.undefined)
      case 'boolean':
        return this.byte(v ? T.true : T.false)
      case 'string':
        return this.text(v)
      case 'bigint':
        this.byte(T.bigint)
        return this.text(String(v))
      case 'number':
        // -0 不是 0：朝向、速度的正负号有用
        if (Number.isSafeInteger(v) && !Object.is(v, -0)) {
          this.byte(T.int)
          return this.size(v >= 0 ? v * 2 : -v * 2 - 1)
        }
        if (Object.is(Math.fround(v), v) || v !== v) {
          this.byte(T.f32)
          this.room(4)
          this.view.setFloat32(this.at, v)
          this.at += 4
          return
        }
        this.byte(T.f64)
        this.room(8)
        this.view.setFloat64(this.at, v)
        this.at += 8
        return
      case 'object':
        if (v === null) return this.byte(T.null)
        if (Array.isArray(v)) {
          this.byte(T.list)
          this.size(v.length)
          for (const x of v) this.value(x)
          return
        }
        if (v instanceof Uint8Array) return this.raw(v, T.u8)
        if (v instanceof Uint16Array) return this.raw(v, T.u16)
        if (v instanceof Int32Array) return this.raw(v, T.i32)
        if (v instanceof Float32Array) return this.raw(v, T.f32s)
        if (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null) {
          const keys = Object.keys(v)
          this.byte(T.object)
          this.size(keys.length)
          for (const k of keys) {
            this.text(k)
            this.value((v as Record<string, unknown>)[k])
          }
          return
        }
    }
    throw new Error(`这个发不出去：${typeof v === 'object' ? v?.constructor?.name : typeof v}`)
  }
  done(): Uint8Array {
    return this.bytes.slice(0, this.at)
  }
}

/** 收到的东西不一定是好人发的：写着的长度不能信，嵌套不能太深 */
const DEEP = 32

class Reader {
  private at = 0
  private readonly view: DataView
  private readonly texts: string[] = []
  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }
  private take(n: number): number {
    const at = this.at
    if (n < 0 || at + n > this.bytes.length) throw new Error('消息不完整')
    this.at += n
    return at
  }
  private size(): number {
    let v = 0
    for (let m = 1; ; m *= 128) {
      const b = this.bytes[this.take(1)]
      v += (b & 127) * m
      if (b < 128) return v
      if (m > 2 ** 49) throw new Error('消息坏了：数太长')
    }
  }
  /** 列表有几项：每一项至少一个字节，比剩下的字节还多就是假的 */
  private count(): number {
    const n = this.size()
    if (n > this.bytes.length - this.at) throw new Error('消息不完整')
    return n
  }
  private raw(width: number): ArrayBuffer {
    const n = this.size() * width
    const at = this.take(n)
    return this.bytes.slice(at, at + n).buffer as ArrayBuffer
  }
  private text(): string {
    const tag = this.bytes[this.take(1)]
    return this.textOf(tag)
  }
  private textOf(tag: number): string {
    if (tag === T.again) {
      const s = this.texts[this.size()]
      if (s === undefined) throw new Error('消息坏了：没有这个字')
      return s
    }
    if (tag !== T.text) throw new Error('消息坏了：这里该是字')
    const n = this.size()
    const at = this.take(n)
    const s = unutf8.decode(this.bytes.subarray(at, at + n))
    this.texts.push(s)
    return s
  }

  value(depth = 0): unknown {
    if (depth > DEEP) throw new Error('消息坏了：套得太深')
    const tag = this.bytes[this.take(1)]
    switch (tag) {
      case T.null:
        return null
      case T.undefined:
        return undefined
      case T.false:
        return false
      case T.true:
        return true
      case T.int: {
        const z = this.size()
        return z % 2 ? -(z + 1) / 2 : z / 2
      }
      case T.f32:
        return this.view.getFloat32(this.take(4))
      case T.f64:
        return this.view.getFloat64(this.take(8))
      case T.text:
      case T.again:
        return this.textOf(tag)
      case T.bigint:
        return BigInt(this.text())
      case T.list: {
        const n = this.count()
        const out: unknown[] = []
        for (let i = 0; i < n; i++) out.push(this.value(depth + 1))
        return out
      }
      case T.object: {
        const n = this.count()
        const out: Record<string, unknown> = {}
        for (let i = 0; i < n; i++) {
          const k = this.text()
          // 别让对面改到原型上去
          Object.defineProperty(out, k, { value: this.value(depth + 1), enumerable: true, writable: true, configurable: true })
        }
        return out
      }
      case T.u8:
        return new Uint8Array(this.raw(1))
      case T.u16:
        return new Uint16Array(this.raw(2))
      case T.i32:
        return new Int32Array(this.raw(4))
      case T.f32s:
        return new Float32Array(this.raw(4))
    }
    throw new Error(`消息坏了：不认识 ${tag}`)
  }
  get finished(): boolean {
    return this.at === this.bytes.length
  }
}

export function encode(v: unknown): Uint8Array {
  const w = new Writer()
  w.value(v)
  return w.done()
}
export function decode(bytes: Uint8Array): unknown {
  const r = new Reader(bytes)
  const v = r.value()
  if (!r.finished) throw new Error('消息坏了：后面还有多的')
  return v
}
