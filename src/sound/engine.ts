import { SOURCES, type Heard, type Source } from './bus'
import type { Library, Pick } from './library'
import { audible, distance, fade, loudOf, pitchOf, reachOf, type Volumes } from './mix'
import type { Clip } from './synth'
import type { Done, Order } from './synth/worker'

/**
 * 放出来（v37，Web Audio）。
 *
 * 每个声音：一段样本 → 音量 → 左右和远近（PannerNode，直线变小，和原版一样）→ 这一类的滑块 → 总滑块。
 * 样本第一次用到的时候才去合成（Worker）或者解码（.ogg），之后留着；等样本等太久的就不放了，免得脚步声迟到。
 *
 * 浏览器要用户点过页面才准出声：在那之前的声音直接丢掉。
 */

const MOST = 64
/** 迟到多久就算了（秒）：短的声音晚了比没有还怪 */
const LATE = 0.25
const KEY = 'mc-replica.sound'

export interface Listener {
  x: number
  y: number
  z: number
  /** 往哪看 */
  look: [number, number, number]
  up: [number, number, number]
}
interface Playing {
  node: AudioBufferSourceNode
  at: Heard
  reach: number
}
interface Hum {
  node: AudioBufferSourceNode
  gain: GainNode
  pan: PannerNode | null
  id: string
  seen: boolean
}

export class SoundEngine {
  readonly volumes: Volumes = { master: 1, by: Object.fromEntries(SOURCES.map((s) => [s, 1])) as Record<Source, number> }
  subtitles = false
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private readonly buses = new Map<Source, GainNode>()
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>()
  private readonly ready = new Map<string, AudioBuffer | null>()
  private readonly loops = new Map<string, Hum>()
  private playing: Playing[] = []
  private worker: Worker | null = null
  private orders = 0
  private readonly waiting = new Map<number, (c: Clip | null) => void>()
  private ear: Listener = { x: 0, y: 0, z: 0, look: [0, 0, -1], up: [0, 1, 0] }
  /** 放了几个、丢了几个（F3、测试看） */
  readonly stats = { played: 0, dropped: 0, unknown: new Set<string>() }
  /** 真的放出来的（字幕用） */
  onPlay: ((s: Heard) => void) | null = null

  constructor(
    readonly library: Library,
    /** .ogg 的内容；没有返回 null */
    private readonly file: (name: string) => Promise<ArrayBuffer | null>
  ) {
    this.restore()
  }

  // ---------------------------------------------------------------- 开、关、音量

  /** 用户点过页面以后调；调多少次都行 */
  start(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return
    }
    if (typeof AudioContext === 'undefined') return
    const ctx = (this.ctx = new AudioContext())
    this.master = ctx.createGain()
    // 很多声音叠在一起（一片 TNT）不至于爆音
    const squash = ctx.createDynamicsCompressor()
    squash.threshold.value = -8
    squash.ratio.value = 8
    this.master.connect(squash).connect(ctx.destination)
    for (const s of SOURCES) {
      const g = ctx.createGain()
      g.connect(this.master)
      this.buses.set(s, g)
    }
    this.apply()
  }
  get running(): boolean {
    return this.ctx?.state === 'running'
  }

  setVolume(which: Source | 'master', v: number): void {
    const n = Math.min(Math.max(v, 0), 1)
    if (which === 'master') this.volumes.master = n
    else this.volumes.by[which] = n
    this.apply()
    this.save()
  }
  setSubtitles(on: boolean): void {
    this.subtitles = on
    this.save()
  }
  private apply(): void {
    if (this.master) this.master.gain.value = this.volumes.master
    for (const [s, g] of this.buses) g.gain.value = this.volumes.by[s]
  }
  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...this.volumes, subtitles: this.subtitles }))
    } catch {
      // 隐私模式：这次有效，下次重来
    }
  }
  private restore(): void {
    try {
      const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { master?: unknown; by?: Record<string, unknown>; subtitles?: unknown }
      const ok = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1
      if (ok(o.master)) this.volumes.master = o.master
      for (const s of SOURCES) {
        const v = o.by?.[s]
        if (ok(v)) this.volumes.by[s] = v
      }
      this.subtitles = o.subtitles === true
    } catch {
      // 没存过、存坏了：用默认的
    }
  }

  // ---------------------------------------------------------------- 样本

  private keyOf(p: Pick): string {
    return 'file' in p ? `file:${p.file}` : `${p.synth}#${p.variant}`
  }
  private load(p: Pick): Promise<AudioBuffer | null> {
    const key = this.keyOf(p)
    let b = this.buffers.get(key)
    if (!b) {
      b = this.fetch(p).catch((e) => {
        console.warn(`声音读不出来：${key}`, e)
        return null
      })
      this.buffers.set(key, b)
      void b.then((x) => this.ready.set(key, x))
    }
    return b
  }
  private async fetch(p: Pick): Promise<AudioBuffer | null> {
    if ('file' in p) {
      const bytes = await this.file(p.file)
      return bytes && this.ctx!.decodeAudioData(bytes)
    }
    const clip = await this.synth(p.synth, p.variant)
    if (!clip) return null
    const b = this.ctx!.createBuffer(1, clip.data.length, clip.rate)
    b.copyToChannel(clip.data, 0)
    return b
  }
  private synth(id: string, variant: number): Promise<Clip | null> {
    if (!this.worker) {
      this.worker = new Worker(new URL('./synth/worker.ts', import.meta.url), { type: 'module' })
      this.worker.addEventListener('message', (e: MessageEvent<Done>) => {
        this.waiting.get(e.data.n)?.(e.data.clip)
        this.waiting.delete(e.data.n)
      })
    }
    const n = ++this.orders
    this.worker.postMessage({ n, id, variant } satisfies Order)
    return new Promise((ok) => this.waiting.set(n, ok))
  }
  /** 先做好马上会用到的 */
  warm(ids: Iterable<string>, variants: (id: string) => number): void {
    if (!this.ctx) return
    for (const id of ids) {
      const p = this.library.pick(id)
      if (!p) continue
      if ('file' in p) void this.load(p)
      else for (let v = 0; v < variants(p.synth); v++) void this.load({ ...p, variant: v })
    }
  }

  // ---------------------------------------------------------------- 放

  play(s: Heard): void {
    const { ctx } = this
    if (!ctx || ctx.state !== 'running' || !audible(s, this.ear, this.volumes)) return
    const p = this.library.pick(s.id)
    if (!p) {
      this.stats.unknown.add(s.id)
      return
    }
    this.onPlay?.(s)
    const now = ctx.currentTime
    const have = this.ready.get(this.keyOf(p))
    if (have !== undefined) {
      if (have) this.begin(have, s, p)
      return
    }
    void this.load(p).then((b) => {
      if (b && (ctx.currentTime - now < LATE || b.duration > 2)) this.begin(b, s, p)
      else this.stats.dropped++
    })
  }

  private begin(b: AudioBuffer, s: Heard, p: Pick): void {
    const ctx = this.ctx!
    const reach = reachOf(s.volume * p.volume, p.reach)
    if (this.playing.length >= MOST && !this.makeRoom(s, reach)) return void this.stats.dropped++
    const node = ctx.createBufferSource()
    node.buffer = b
    node.playbackRate.value = pitchOf(s.pitch * p.pitch)
    const g = ctx.createGain()
    g.gain.value = Math.min(Math.max(s.volume * p.volume, 0), 1)
    node.connect(g)
    const bus = this.buses.get(s.source)!
    if (s.everywhere) g.connect(bus)
    else g.connect(this.panner(s, reach)).connect(bus)
    const me: Playing = { node, at: s, reach }
    this.playing.push(me)
    node.onended = () => void (this.playing = this.playing.filter((x) => x !== me))
    node.start()
    this.stats.played++
  }
  /** 满了：有比它更听不见的就停掉那个 */
  private makeRoom(s: Heard, reach: number): boolean {
    const how = (h: Heard, r: number) => loudOf(h.volume, this.volumes, h.source) * (h.everywhere ? 1 : fade(distance(h, this.ear), r))
    let worst: Playing | null = null
    let low = how(s, reach)
    for (const x of this.playing) {
      const k = how(x.at, x.reach)
      if (k < low) {
        low = k
        worst = x
      }
    }
    if (!worst) return false
    worst.node.stop()
    this.playing = this.playing.filter((x) => x !== worst)
    return true
  }
  private panner(at: { x: number; y: number; z: number }, reach: number): PannerNode {
    return new PannerNode(this.ctx!, { panningModel: 'equalpower', distanceModel: 'linear', refDistance: 0, maxDistance: reach, rolloffFactor: 1, positionX: at.x, positionY: at.y, positionZ: at.z })
  }

  // ---------------------------------------------------------------- 一直响着的：风声、矿车、水下

  /** 这一 tick 还在响：key 是哪一个（同一个 key 换音量音高，不重新开始）；没再说的会停 */
  hum(key: string, id: string, volume: number, pitch: number, source: Source, at?: { x: number; y: number; z: number }): void {
    const { ctx } = this
    if (!ctx || ctx.state !== 'running' || volume <= 0) return
    let h = this.loops.get(key)
    if (h && h.id !== id) {
      this.hush(key, h)
      h = undefined
    }
    if (!h) {
      const p = this.library.pick(id)
      if (!p) return
      const b = this.ready.get(this.keyOf(p))
      if (b === undefined) void this.load(p)
      if (!b) return
      const node = ctx.createBufferSource()
      node.buffer = b
      node.loop = true
      const gain = ctx.createGain()
      gain.gain.value = 0
      const pan = at ? this.panner(at, 16) : null
      node.connect(gain)
      if (pan) gain.connect(pan).connect(this.buses.get(source)!)
      else gain.connect(this.buses.get(source)!)
      node.start(0, Math.random() * b.duration)
      this.loops.set(key, (h = { node, gain, pan, id, seen: true }))
    }
    h.seen = true
    h.gain.gain.setTargetAtTime(Math.min(volume, 1), ctx.currentTime, 0.05)
    h.node.playbackRate.setTargetAtTime(pitchOf(pitch), ctx.currentTime, 0.05)
    if (h.pan && at) {
      h.pan.positionX.value = at.x
      h.pan.positionY.value = at.y
      h.pan.positionZ.value = at.z
    }
  }
  /** 每 tick 最后：没再说的停掉 */
  settle(): void {
    for (const [k, h] of this.loops) {
      if (!h.seen) this.hush(k, h)
      h.seen = false
    }
  }
  private hush(key: string, h: Hum): void {
    this.loops.delete(key)
    const t = this.ctx!.currentTime
    h.gain.gain.setTargetAtTime(0, t, 0.08)
    h.node.stop(t + 0.5)
  }

  // ---------------------------------------------------------------- 耳朵

  listen(l: Listener): void {
    this.ear = l
    const a = this.ctx?.listener
    if (!a) return
    if (!a.positionX) {
      // Firefox 只有老的写法
      a.setPosition(l.x, l.y, l.z)
      a.setOrientation(...l.look, ...l.up)
      return
    }
    a.positionX.value = l.x
    a.positionY.value = l.y
    a.positionZ.value = l.z
    a.forwardX.value = l.look[0]
    a.forwardY.value = l.look[1]
    a.forwardZ.value = l.look[2]
    a.upX.value = l.up[0]
    a.upY.value = l.up[1]
    a.upZ.value = l.up[2]
  }
}
