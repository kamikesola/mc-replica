/**
 * 一个“跟着走”的替身（v47）：用起来就是 now() 那个东西，now() 换了，它也跟着换。
 *
 * 画面、界面里有几十处在一开始就拿住了 terrain。现在每个维度有自己的一片地，人去了下界，屏幕上的就是另一片；
 * 给它们一个替身，谁都不用知道换过。只在画面和界面里用，规则的代码拿的都是真的那个
 */
export function follow<T extends object>(now: () => T): T {
  /** 方法要绑在真的那个上面；同一个方法只绑一次 */
  const bound = new WeakMap<object, Map<PropertyKey, unknown>>()
  return new Proxy({} as T, {
    get(_, k) {
      const o = now()
      const v = Reflect.get(o, k, o) as unknown
      if (typeof v !== 'function') return v
      let mine = bound.get(o)
      if (!mine) bound.set(o, (mine = new Map()))
      const old = mine.get(k) as { of: unknown; f: unknown } | undefined
      if (old?.of === v) return old.f
      const f = v.bind(o) as unknown
      mine.set(k, { of: v, f })
      return f
    },
    set: (_, k, v) => Reflect.set(now(), k, v),
    has: (_, k) => k in now()
  })
}
