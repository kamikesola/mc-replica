import { type Field, looksOf, type Thing } from './looks'

/**
 * 盯着一堆东西，看这一刻和上一刻差在哪（v43，主人这边）；照着差别把另一堆东西改成一样（客人那边，Shadow）。
 *
 * 两边都记着每样东西上一次的样子，用同一个办法猜这一刻：没动、接着走、上一刻的位置……
 * 猜对了什么都不发，猜错了才发。所以站着的牛一个字节都不要，走着的牛只发位置和脚。
 * 收到的一边先把所有的都猜一遍，再改掉猜错的：最后和这边一个数都不差。
 */

/** 新来的一样东西：编号、是什么、每个字段 */
export type Born = [id: number, thing: Thing, values: unknown[]]
/** 变了的：编号，然后是 第几个字段、值、第几个字段、值…… */
export type Changed = [id: number, ...changes: unknown[]]
export interface Diff {
  born: Born[]
  changed: Changed[]
  gone: number[]
}

interface Known {
  readonly id: number
  readonly thing: Thing
  readonly fields: Field[]
  last: unknown[]
  /** 上一刻多了多少（猜“接着走”用） */
  step: number[]
}

const same = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]))
  const [ka, kb] = [Object.keys(a), Object.keys(b)]
  return !Array.isArray(b) && ka.length === kb.length && ka.every((k) => k in b && same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}
const copy = <V>(v: V): V => (typeof v === 'object' && v !== null ? structuredClone(v) : v)

/** 每个字段猜一个数；猜完把“走了多少”的账也算好的是 settle */
function guess(k: Known): unknown[] {
  return k.fields.map((f, i) => {
    if (typeof f.guess === 'number') return k.last[f.guess]
    const v = k.last[i]
    return f.guess === 'steady' && typeof v === 'number' ? v + k.step[i] : v
  })
}
function settle(k: Known, now: unknown[]): void {
  k.fields.forEach((f, i) => {
    if (f.guess === 'steady') k.step[i] = typeof now[i] === 'number' && typeof k.last[i] === 'number' ? (now[i] as number) - (k.last[i] as number) : 0
  })
  k.last = now
}

export class Watch {
  private readonly known = new Map<object, Known>()
  private readonly ids: { next: number }

  /** ids：几个 Watch 共用一本编号（每个客人自己的那一份和大家的那一份） */
  constructor(ids: { next: number } = { next: 1 }) {
    this.ids = ids
  }

  /** 这样东西的编号；没盯着的是 0 */
  idOf(o: unknown): number {
    return this.known.get(o as object)?.id ?? 0
  }

  /** 这个编号是哪样东西；没盯着是 null（v46） */
  of(id: number): object | null {
    for (const [o, k] of this.known) if (k.id === id) return o
    return null
  }

  private read(k: Known, o: object): unknown[] {
    return k.fields.map((f) => (f.ref ? this.idOf(f.get(o)) : f.get(o)))
  }

  /**
   * 看一遍。list：现在有的每一样；key 是它自己（每次都是同一个对象），from 是从哪读（多数就是它自己）
   */
  look(list: Iterable<readonly [thing: Thing, key: object, from?: object]>): Diff {
    const out: Diff = { born: [], changed: [], gone: [] }
    const here = new Map<object, object>()
    const fresh: Known[] = []
    for (const [thing, key, from] of list) {
      here.set(key, from ?? key)
      if (this.known.has(key)) continue
      const k: Known = { id: this.ids.next++, thing, fields: looksOf(thing), last: [], step: [] }
      this.known.set(key, k)
      fresh.push(k)
    }
    for (const [key, k] of this.known) {
      const from = here.get(key)
      if (from) continue
      this.known.delete(key)
      out.gone.push(k.id)
    }
    // 编号都有了再读：指着别的东西的字段才认得它
    for (const [key, from] of here) {
      const k = this.known.get(key)!
      const now = this.read(k, from)
      if (!k.last.length) {
        k.last = now.map(copy)
        k.step = now.map(() => 0)
        out.born.push([k.id, k.thing, k.last])
        continue
      }
      const guessed = guess(k)
      const changed: Changed = [k.id]
      for (let i = 0; i < now.length; i++) {
        if (same(now[i], guessed[i])) now[i] = guessed[i]
        else changed.push(i, (now[i] = copy(now[i])))
      }
      settle(k, now)
      if (changed.length > 1) out.changed.push(changed)
    }
    return out
  }

  /** 给刚来的人：现在有的每一样，和“走了多少”的账 */
  everything(): { born: Born[]; steps: [number, number[]][] } {
    const all = [...this.known.values()]
    return { born: all.map((k) => [k.id, k.thing, k.last]), steps: all.filter((k) => k.step.some((s) => s !== 0)).map((k) => [k.id, k.step]) }
  }
}

/** 没变也要每刻装一遍的：龙走过的路一刻记一个；药水还剩多久是用现在的时刻算的 */
const EVERY = new Set(['history', 'vitals.fullEffects'])

export class Shadow {
  private readonly known = new Map<number, Known & { of: object }>()

  constructor(
    private readonly h: {
      /** 来了一样新的：造一个空的，字段等会儿填 */
      make(thing: Thing, value: (name: string) => unknown): object
      /** 字段填好了、改过了 */
      filled?(thing: Thing, o: object, changed: ReadonlySet<string> | null): void
      gone(thing: Thing, o: object): void
      /** 这个字段自己说了算，主人说的不听 */
      mine?(o: object, name: string): boolean
    }
  ) {}

  of(id: number): object | null {
    return this.known.get(id)?.of ?? null
  }

  /** 这样东西的编号；不认识是 0（v46） */
  idOf(o: object): number {
    for (const k of this.known.values()) if (k.of === o) return k.id
    return 0
  }

  /** 接上主人那边的账（刚来的时候） */
  resume(steps: readonly [number, number[]][]): void {
    for (const [id, step] of steps) {
      const k = this.known.get(id)
      if (k) k.step = step
    }
  }

  apply(d: Diff, first = false): void {
    for (const id of d.gone) {
      const k = this.known.get(id)
      if (!k) continue
      this.known.delete(id)
      this.h.gone(k.thing, k.of)
    }
    const born: (Known & { of: object })[] = []
    for (const [id, thing, values] of d.born) {
      const fields = looksOf(thing)
      const of = this.h.make(thing, (name) => values[fields.findIndex((f) => f.name === name)])
      const k = { id, thing, fields, last: values, step: values.map(() => 0), of }
      this.known.set(id, k)
      born.push(k)
    }
    if (!first) {
      const changed = new Map(d.changed.map((c) => [c[0], c]))
      const fresh = new Set(born)
      for (const k of this.known.values()) {
        if (fresh.has(k)) continue
        const now = guess(k)
        const c = changed.get(k.id)
        if (c) for (let i = 1; i < c.length; i += 2) now[c[i] as number] = c[i + 1]
        const touched = new Set<string>()
        k.fields.forEach((f, i) => {
          if (Object.is(now[i], k.last[i]) && !EVERY.has(f.name)) return
          this.write(k, f, now[i])
          touched.add(f.name)
        })
        settle(k, now)
        if (touched.size) this.h.filled?.(k.thing, k.of, touched)
      }
    }
    // 新来的最后填：它指着的、指着它的都在了
    for (const k of born) {
      k.fields.forEach((f, i) => this.write(k, f, k.last[i]))
      this.h.filled?.(k.thing, k.of, null)
    }
  }
  private write(k: { of: object }, f: Field, v: unknown): void {
    if (!this.h.mine?.(k.of, f.name)) f.set(k.of, f.ref ? this.of(v as number) : copy(v))
  }
}
