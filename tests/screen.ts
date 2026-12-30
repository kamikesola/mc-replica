/**
 * 假的画布（v43）：在 node 里也能把画面那边的代码跑起来，看它从世界里读了哪些东西。什么都不画。
 */
const nothing = (): void => {}
const paper = (canvas: { width: number; height: number }) =>
  new Proxy({} as Record<string, unknown>, {
    get(o, k: string) {
      if (k in o) return o[k]
      if (k === 'canvas') return canvas
      if (k === 'createImageData' || k === 'getImageData') return (a: number, b: number, w = a, h = b) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
      if (k === 'measureText') return () => ({ width: 8 })
      return nothing
    },
    set: (o, k: string, v) => ((o[k] = v), true)
  })
export function fakeScreen(): void {
  const canvas = () => {
    const c = { width: 16, height: 16, style: {}, getContext: () => paper(c), toDataURL: () => 'data:,', addEventListener: nothing } as { width: number; height: number; getContext(): unknown }
    return c
  }
  class ImageData {
    readonly data: Uint8ClampedArray
    constructor(
      readonly width: number,
      readonly height: number
    ) {
      this.data = new Uint8ClampedArray(width * height * 4)
    }
  }
  /** 图片永远在读 */
  class Image {
    decode = () => new Promise(nothing)
  }
  Object.assign(globalThis, { ImageData, Image, document: { createElement: canvas, createElementNS: canvas } })
}

/**
 * 包一层，记下从 o 里读了哪些字段（只记它自己身上的，方法和算出来的会接着往里看）。
 * 读到的对象接着包，路径用点连起来；数组、Map 当成一整个
 */
export function spy<T extends object>(o: T, seen: Set<string>, path = ''): T {
  return new Proxy(o, {
    get(t, k, self) {
      const own = Object.prototype.hasOwnProperty.call(t, k)
      const v = Reflect.get(t, k, own ? t : self) as unknown
      if (typeof k !== 'string' || !own) return v
      const at = path + k
      if (typeof v === 'function') return v
      if (v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Map) && !(v instanceof Set)) return spy(v, seen, at + '.')
      seen.add(at)
      return v
    }
  })
}
