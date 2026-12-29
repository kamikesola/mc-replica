/**
 * 合成声音用的几样基本东西（v37）。都是往一段样本上加，不碰 Web Audio，所以 Node 里也能跑、能测。
 *
 * 四种就够拼出大部分声音：
 *   hiss    一段噪声，滤掉高的低的，再慢慢变小 —— 摩擦、气流、爆炸、水
 *   grains  很多很短的噪声点散在一段时间里 —— 沙砾、草、碎玻璃、火星
 *   ring    几个正弦一起响、各自衰减 —— 敲一下石头、木头、铁、铃
 *   throat  声带的脉冲过几个共振峰 —— 生物的叫声（元音就是共振峰在哪）
 */

export const RATE = 32000
const TAU = Math.PI * 2

/** 小随机数（mulberry32）：同一个名字、同一个变体每次合出来都一样 */
export type Rng = () => number
export function rng(seed: number): Rng {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export const hash = (s: string): number => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h
}

/** 二阶滤波器（RBJ 的公式） */
export class Biquad {
  private b0 = 1
  private b1 = 0
  private b2 = 0
  private a1 = 0
  private a2 = 0
  private x1 = 0
  private x2 = 0
  private y1 = 0
  private y2 = 0

  constructor(private readonly type: 'low' | 'high' | 'band', f: number, q = 0.707) {
    this.set(f, q)
  }
  set(f: number, q = 0.707): void {
    const w = (TAU * Math.min(Math.max(f, 10), RATE * 0.47)) / RATE
    const c = Math.cos(w)
    const al = Math.sin(w) / (2 * q)
    const a0 = 1 + al
    const [b0, b1, b2] = this.type === 'low' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : this.type === 'high' ? [(1 + c) / 2, -(1 + c), (1 + c) / 2] : [al, 0, -al]
    this.b0 = b0 / a0
    this.b1 = b1 / a0
    this.b2 = b2 / a0
    this.a1 = (-2 * c) / a0
    this.a2 = (1 - al) / a0
  }
  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2
    this.x2 = this.x1
    this.x1 = x
    this.y2 = this.y1
    this.y1 = y
    return y
  }
}

/** 随时间变的数：一个数，或者几个点 [时间 0..1, 值]，中间连直线 */
export type Curve = number | [number, number][]
export function at(c: Curve, t: number): number {
  if (typeof c === 'number') return c
  if (t <= c[0][0]) return c[0][1]
  for (let i = 1; i < c.length; i++)
    if (t <= c[i][0]) {
      const [t0, a] = c[i - 1]
      const [t1, b] = c[i]
      return a + ((b - a) * (t - t0)) / (t1 - t0 || 1)
    }
  return c[c.length - 1][1]
}

export interface Hiss {
  t?: number
  dur: number
  /** 留下 lo 到 hi 之间的 */
  lo?: Curve
  hi?: Curve
  gain?: number
  /** 多久到最响（秒） */
  attack?: number
  /** 大的收得快：1 是直线，3 是一下子就小了 */
  fall?: number
  /** 自己画的大小 */
  shape?: Curve
}
export interface Grains {
  t?: number
  dur: number
  n: number
  /** 每一粒多长（秒） */
  each?: number
  lo: number
  hi: number
  gain?: number
  fall?: number
  /** 滤得多窄：大了就有音高 */
  q?: number
}
export interface Ring {
  t?: number
  /** 基音；partials 是它的几倍 */
  f: number
  partials: number[]
  /** 多久剩千分之一（秒）；高的那几个收得更快 */
  decay: number
  gain?: number
  /** 高的收得快多少 */
  damp?: number
  /** 音高往哪弯：[时间 0..1, 倍数] */
  bend?: Curve
}
export interface Throat {
  t?: number
  dur: number
  /** 音高（Hz） */
  f0: Curve
  /** 共振峰：每个是 [频率, 多宽, 多响] */
  mouth: [Curve, number, number][]
  gain?: number
  shape?: Curve
  /** 0..1：气声有多少 */
  breath?: number
  /** 0..1：嗓子有多哑（每两下声带有一下弱的，再加一点抖） */
  rough?: number
  /** 颤音 [每秒几下, 音高抖多少, 大小抖多少] */
  shake?: [number, number, number]
}

export class Tape {
  readonly d: Float32Array
  constructor(
    seconds: number,
    readonly r: Rng
  ) {
    this.d = new Float32Array(Math.ceil(seconds * RATE))
  }

  /** a 到 b 之间随便一个 */
  any(a: number, b: number): number {
    return a + this.r() * (b - a)
  }
  /** 一个数上下偏 k（0.1 就是 ±10%） */
  near(v: number, k = 0.08): number {
    return v * (1 + (this.r() * 2 - 1) * k)
  }

  hiss(o: Hiss): this {
    const { d, r } = this
    const s = Math.floor((o.t ?? 0) * RATE)
    const n = Math.floor(o.dur * RATE)
    const hp = o.lo === undefined ? null : new Biquad('high', at(o.lo, 0))
    const lp = o.hi === undefined ? null : new Biquad('low', at(o.hi, 0))
    const lp2 = o.hi === undefined ? null : new Biquad('low', at(o.hi, 0))
    const g = o.gain ?? 1
    const a = o.attack ?? 0.002
    for (let i = 0; i < n && s + i < d.length; i++) {
      const t = i / n
      if (i % 32 === 0) {
        if (hp && typeof o.lo !== 'number') hp.set(at(o.lo!, t))
        if (lp && typeof o.hi !== 'number') {
          lp.set(at(o.hi!, t))
          lp2!.set(at(o.hi!, t))
        }
      }
      let x = r() * 2 - 1
      if (hp) x = hp.run(x)
      if (lp) x = lp2!.run(lp.run(x))
      const e = o.shape !== undefined ? at(o.shape, t) : Math.min(1, i / RATE / a) * (1 - t) ** (o.fall ?? 2)
      d[s + i] += x * e * g
    }
    return this
  }

  grains(o: Grains): this {
    const { d, r } = this
    const len = Math.max(8, Math.floor((o.each ?? 0.004) * RATE))
    for (let k = 0; k < o.n; k++) {
      const u = r()
      const s = Math.floor(((o.t ?? 0) + u * o.dur) * RATE)
      const f = o.lo * (o.hi / o.lo) ** r()
      const b = new Biquad('band', f, o.q ?? 1.2)
      const g = (o.gain ?? 1) * (0.3 + 0.7 * r()) * (1 - u) ** (o.fall ?? 1)
      const m = Math.floor(len * (0.6 + r()))
      for (let i = 0; i < m && s + i < d.length; i++) d[s + i] += b.run(r() * 2 - 1) * g * (1 - i / m) ** 2 * Math.min(1, i / 6)
    }
    return this
  }

  ring(o: Ring): this {
    const { d, r } = this
    const s = Math.floor((o.t ?? 0) * RATE)
    const damp = o.damp ?? 0.6
    for (const p of o.partials) {
      const f = o.f * p
      if (f > RATE * 0.45) continue
      const dec = o.decay / p ** damp
      const n = Math.min(Math.floor(dec * RATE), d.length - s)
      const g = ((o.gain ?? 1) * (0.7 + 0.3 * r())) / p ** 0.5
      const k = Math.exp(-6.9 / (dec * RATE))
      let ph = r() * 0.6
      let e = 1
      for (let i = 0; i < n; i++) {
        ph += (TAU * f * (o.bend === undefined ? 1 : at(o.bend, i / n))) / RATE
        d[s + i] += Math.sin(ph) * e * g * Math.min(1, i / 20)
        e *= k
      }
    }
    return this
  }

  throat(o: Throat): this {
    const { d, r } = this
    const s = Math.floor((o.t ?? 0) * RATE)
    const n = Math.floor(o.dur * RATE)
    const breath = o.breath ?? 0.1
    const rough = o.rough ?? 0.1
    const bands = o.mouth.map(([f, w]) => new Biquad('band', at(f, 0), at(f, 0) / w))
    const soft = new Biquad('low', 6000)
    let ph = 0
    let count = 0
    let jit = 1
    let amp = 1
    const [rate, dp, da] = o.shake ?? [0, 0, 0]
    const off = r() * TAU
    for (let i = 0; i < n && s + i < d.length; i++) {
      const t = i / n
      if (i % 32 === 0) o.mouth.forEach(([f, w], k) => typeof f !== 'number' && bands[k].set(at(f, t), at(f, t) / w))
      const sh = rate ? Math.sin((TAU * rate * i) / RATE + off) : 0
      const f0 = at(o.f0, t) * jit * (1 + dp * sh)
      ph += f0 / RATE
      if (ph >= 1) {
        ph -= 1
        count++
        jit = 1 + (r() - 0.5) * 0.24 * rough
        amp = 1 - rough * (count % 2 ? 0.55 : 0) - rough * r() * 0.35
      }
      // 声带：开得慢、合得快，合上的那一下最有劲
      const glottis = ph < 0.6 ? Math.sin((ph / 0.6) * Math.PI * 0.5) ** 2 : ph < 0.72 ? Math.cos(((ph - 0.6) / 0.12) * Math.PI * 0.5) : 0
      const x = (glottis * 2 - 0.7) * amp * (1 - breath) + (r() * 2 - 1) * breath * (0.4 + 0.6 * glottis)
      let y = 0
      for (let k = 0; k < bands.length; k++) y += bands[k].run(x) * o.mouth[k][2]
      const e = o.shape !== undefined ? at(o.shape, t) : Math.min(1, t / 0.08) * Math.min(1, (1 - t) / 0.3)
      d[s + i] += soft.run(y) * e * (1 + da * sh) * (o.gain ?? 1)
    }
    return this
  }

  /** 空旷的回声：几条长短不一的回路 */
  echo(wet = 0.3, size = 1, back = 0.6): this {
    const { d } = this
    const out = new Float32Array(d.length)
    for (const ms of [29.7, 37.1, 41.1, 43.7]) {
      const n = Math.floor((ms / 1000) * size * RATE)
      const buf = new Float32Array(n)
      let low = 0
      for (let i = 0, p = 0; i < d.length; i++, p = (p + 1) % n) {
        const y = buf[p]
        low += (y - low) * 0.35
        buf[p] = d[i] + low * back
        out[i] += y * 0.25
      }
    }
    for (let i = 0; i < d.length; i++) d[i] += out[i] * wet
    return this
  }

  /** 接成一圈：结尾的一段叠到开头上，循环的时候听不出接缝 */
  loop(seconds = 0.25): Tape {
    const n = Math.floor(seconds * RATE)
    const len = this.d.length - n
    const t = new Tape(len / RATE, this.r)
    t.d.set(this.d.subarray(0, len))
    for (let i = 0; i < n; i++) {
      const k = i / n
      t.d[i] = this.d[i] * Math.sqrt(k) + this.d[len + i] * Math.sqrt(1 - k)
    }
    return t
  }
}

/**
 * 听起来有多响：人耳对低音、极低音不敏感，先滤掉再量；取最响的 50 毫秒。
 * 各种声音按这个调到差不多响，音量再由游戏规则决定
 */
export function loudness(d: Float32Array, low = 180): number {
  const hp = new Biquad('high', low)
  const w = Math.floor(RATE * 0.05)
  const q = new Float32Array(w)
  let sum = 0
  let max = 0
  for (let i = 0; i < d.length; i++) {
    const y = hp.run(d[i]) ** 2
    sum += y - q[i % w]
    q[i % w] = y
    if (sum > max) max = sum
  }
  return Math.sqrt(max / w)
}

/** 调到这么响，尖的地方压一压；头尾各渐变 2 毫秒，免得“啪”一声 */
export function level(d: Float32Array, want: number, loop = false): Float32Array {
  const l = loudness(d)
  if (!(l > 0)) return d
  // 全是低音的（洞里的怪声、水下）：耳朵不觉得响，喇叭可是满的，封个顶
  const k = Math.min(want / l, 0.3 / loudness(d, 20))
  const e = Math.floor(RATE * 0.002)
  for (let i = 0; i < d.length; i++) {
    const x = d[i] * k
    const a = Math.abs(x)
    let y = a <= 0.6 ? x : Math.sign(x) * (0.6 + 0.38 * Math.tanh((a - 0.6) / 0.38))
    if (!loop) y *= Math.min(1, i / e, (d.length - 1 - i) / e)
    d[i] = y
  }
  return d
}
