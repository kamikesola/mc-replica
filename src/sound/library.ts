/**
 * 一个名字用哪段声音（v37）。先后：mod 带的 → 资源包里的 → 合成的（synth/）。
 *
 * 前两种都是原版资源包的格式：sounds.json 写着每个名字有哪几段、各自的音量音高、多容易抽到，
 * 声音本身是 sounds/ 下的 .ogg。这个文件只管“挑哪一段”，不碰 Web Audio，解码、播放在 engine.ts。
 */

/** sounds.json 里的一段 */
export interface Take {
  /** .ogg 在哪：资源的名字（minecraft:dig/stone1）；event 是 true 的话是另一个声音的名字 */
  name: string
  event?: boolean
  volume: number
  pitch: number
  weight: number
  /** 传多远（× 音量），原版默认 16 */
  reach: number
}
type SoundJson = string | { name: string; volume?: number; pitch?: number; weight?: number; type?: string; attenuation_distance?: number }
export type SoundsJson = Record<string, { sounds?: SoundJson[]; replace?: boolean; subtitle?: string }>

/** 要放的一段：file 是 .ogg 的名字；synth 是合成的第几种 */
export type Pick = { volume: number; pitch: number; reach: number } & ({ file: string } | { synth: string; variant: number })

const withNs = (s: string, ns = 'minecraft') => (s.includes(':') ? s : `${ns}:${s}`)
const positive = (v: unknown, or: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : or)

export class Library {
  private readonly takes = new Map<string, Take[]>()

  constructor(
    private readonly variants: (id: string) => number,
    private readonly random: () => number = Math.random
  ) {}

  /**
   * 加一份 sounds.json，后加的盖住先加的：默认（和原版一样）接在已有的后面，写了 replace 就换掉。
   * 合成的只在一段都没有的时候用。返回看不懂的地方
   */
  add(ns: string, json: SoundsJson): string[] {
    const bad: string[] = []
    for (const [id, def] of Object.entries(json ?? {})) {
      if (!Array.isArray(def?.sounds)) {
        bad.push(`${id}：没有 sounds`)
        continue
      }
      const key = withNs(id, ns)
      const list: Take[] = def.sounds.flatMap((s): Take[] => {
        const o = typeof s === 'string' ? { name: s } : s
        if (typeof o?.name !== 'string') {
          bad.push(`${id}：有一段没写 name`)
          return []
        }
        return [{ name: withNs(o.name), event: o.type === 'event', volume: positive(o.volume, 1), pitch: positive(o.pitch, 1), weight: Math.max(1, Math.floor(positive(o.weight, 1))), reach: positive(o.attenuation_distance, 16) }]
      })
      this.takes.set(key, def.replace ? list : [...(this.takes.get(key) ?? []), ...list])
    }
    return bad
  }

  /** 有几个名字用的是真的声音文件 */
  get size(): number {
    return this.takes.size
  }
  has(id: string): boolean {
    return this.takes.has(withNs(id)) || this.variants(id) > 0
  }

  /** 按 weight 抽一段；没有这个名字返回 null */
  pick(id: string, depth = 0): Pick | null {
    const list = this.takes.get(withNs(id))
    if (list?.length) {
      let k = this.random() * list.reduce((n, t) => n + t.weight, 0)
      const t = list.find((t) => (k -= t.weight) < 0) ?? list[list.length - 1]
      if (!t.event) return { file: t.name, volume: t.volume, pitch: t.pitch, reach: t.reach }
      // 指到另一个声音：自己指自己也不会转圈
      const to = depth < 8 ? (t.name === withNs(id) ? this.synth(id) : this.pick(t.name.replace(/^minecraft:/, ''), depth + 1)) : null
      return to && { ...to, volume: to.volume * t.volume, pitch: to.pitch * t.pitch }
    }
    return this.synth(id)
  }
  private synth(id: string): Pick | null {
    const n = this.variants(id)
    return n ? { synth: id, variant: Math.floor(this.random() * n), volume: 1, pitch: 1, reach: 16 } : null
  }
}
