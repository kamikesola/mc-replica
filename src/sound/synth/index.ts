import { hash, level, RATE, rng, Tape } from './dsp'
import { materialOf, MATERIALS, TOUCH } from './materials'
import { THINGS, stomp } from './things'
import { LIKE, MOODS, VOICES } from './voices'

/**
 * 按名字合成声音（v37）。原版的声音文件不能放进仓库，所以这里全是算出来的。
 *
 * make('block.stone.break', 2) → 第 3 种变体的样本。同一个名字、同一个变体每次都一样；
 * 名字认不出来返回 null（不出声，不会报错）。装了带声音的资源包就用不到这里（../library.ts）。
 */

export { RATE } from './dsp'

interface Recipe {
  seconds: number
  variants: number
  make(t: Tape): void
  /** 多响（loudness） */
  loud: number
  loop?: boolean
}

const LOOP = /(elytra\.flying|minecart\.(riding|inside)|\.loop)/
const known = new Map<string, Recipe | null>()

function find(id: string): Recipe | null {
  const name = id.replace(/^minecraft:/, '')
  const loop = LOOP.test(name)
  // 名字写死的先看
  const thing = THINGS.find(([re]) => re.test(name))
  if (thing) return { seconds: thing[1], make: thing[2], variants: thing[3] ?? 1, loud: loop ? 0.12 : 0.2, loop }
  const [kind, what, ...rest] = name.split('.')
  const verb = rest.join('.')
  if (kind === 'block') {
    const touch = TOUCH[verb]
    if (!touch) return null
    const mat = MATERIALS[materialOf(what)]
    const ringing = /^(anvil|crystal)$/.test(materialOf(what))
    return { seconds: ringing ? 1.2 : verb === 'break' ? 0.55 : 0.4, variants: verb === 'step' ? 6 : 4, make: (t) => mat(t, ...touch), loud: 0.2 }
  }
  if (kind !== 'entity') return null
  if (verb === 'step') {
    if (what === 'iron_golem') return { seconds: 0.7, variants: 4, make: stomp, loud: 0.2 }
    const mat = /spider|silverfish/.test(what) ? 'web' : /skeleton/.test(what) ? 'bone' : /cow|hoglin|zoglin/.test(what) ? 'crumbly' : 'gravel'
    return { seconds: 0.3, variants: 4, make: (t) => MATERIALS[mat](t, 0.5, 0), loud: 0.18 }
  }
  const voice = VOICES[what] ?? VOICES[LIKE.find(([re]) => re.test(what))?.[1] ?? '']
  const mood = MOODS[verb] ?? (/^hurt/.test(verb) ? MOODS.hurt : undefined)
  if (!voice || !mood) return null
  const [long, up, fall] = mood
  return { seconds: /dragon/.test(what) ? 4 : /ghast/.test(what) ? 2.4 : 0.35 + 1.5 * long, variants: verb === 'ambient' ? 4 : 3, make: (t) => voice(t, { long, up, fall }), loud: 0.2 }
}

function recipe(id: string): Recipe | null {
  let r = known.get(id)
  if (r === undefined) known.set(id, (r = find(id)))
  return r
}

/** 有几种变体；0：合不出来 */
export const variants = (id: string): number => recipe(id)?.variants ?? 0

export interface Clip {
  data: Float32Array<ArrayBuffer>
  rate: number
  loop: boolean
}

export function make(id: string, variant = 0): Clip | null {
  const r = recipe(id)
  if (!r) return null
  const t = new Tape(r.seconds, rng(hash(`${id}#${variant}`)))
  r.make(t)
  const out = r.loop ? t.loop(0.3) : t
  return { data: trim(level(out.d, r.loud, r.loop), r.loop) as Float32Array<ArrayBuffer>, rate: RATE, loop: !!r.loop }
}

/** 尾巴上听不见的剪掉 */
function trim(d: Float32Array, loop?: boolean): Float32Array {
  if (loop) return d
  let n = d.length
  while (n > 64 && Math.abs(d[n - 1]) < 0.0008) n--
  return d.slice(0, n)
}
