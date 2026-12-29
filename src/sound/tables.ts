import { BLOCK_OF, NAME_BY_BLOCK } from '../terrain/blocks'
import type { Voice } from './body'
import { mods } from '../mod/content'
import DATA from './vanilla.json'

/**
 * 哪种方块、哪种生物用哪些声音（v37）。数据是从原版服务端读出来的名字和数（tools/vanilla/make-sound-fixture.py）。
 */

/** 原版 SoundType */
export interface BlockSound {
  volume: number
  pitch: number
  break: string
  step: string
  place: string
  hit: string
  fall: string
}

const TYPES = new Map<string, BlockSound>(
  Object.entries(DATA.types as unknown as Record<string, [number, number, string, string, string, string, string]>).map(([n, [volume, pitch, b, step, place, hit, fall]]) => [n, { volume, pitch, break: b, step, place, hit, fall }])
)
const DEFAULT = TYPES.get(DATA.default)!
const words = <T>(t: Record<string, string>, of: (k: string) => T): Map<string, T> => new Map(Object.entries(t).flatMap(([k, names]) => names.split(' ').map((n): [string, T] => [`minecraft:${n}`, of(k)])))
const OF = words(DATA.blocks, (k) => TYPES.get(k)!)

/** mod 的方块写了 "sound" 的（mod.json）：原版 SoundType 的名字，比如 wood、metal */
export function setBlockSound(block: string, type: string): boolean {
  const t = TYPES.get(type)
  if (t) OF.set(block, t)
  return !!t
}
for (const m of mods())
  for (const b of m.manifest.blocks ?? []) {
    const type = b.sound ?? (b.shape === 'cross' ? 'grass' : b.falling ? 'sand' : 'stone')
    if (!setBlockSound(b.id, type)) console.warn(`[${m.manifest.id}] ${b.id} 的 sound 写的是 ${type}，没有这种声音`)
  }
export const soundTypes = (): string[] => [...TYPES.keys()]

const cache: BlockSound[] = []
/** 这个方块状态踩上去、挖掉……是什么声音 */
export function soundOf(s: number): BlockSound {
  const b = BLOCK_OF[s]
  return (cache[b] ??= OF.get(NAME_BY_BLOCK[b]) ?? DEFAULT)
}

type Pair = [on: string, off: string]
interface BlockSet {
  door: Pair
  trapdoor: Pair
  plate: Pair
  button: Pair
  gate?: Pair
}
const SETS = words(DATA.setOf, (k) => (DATA.sets as unknown as Record<string, BlockSet>)[k])
/** 门、活板门、按钮、压力板、栅栏门：开 / 关是什么声音（原版 BlockSetType、WoodType） */
export const setOf = (block: string): BlockSet | undefined => SETS.get(block)

export interface MobSound {
  ambient: string
  /** 隔多久才可能再叫（tick） */
  every: number
  volume: number
  hurt: string
  death: string
  swim: string
  splash: string
  fall: [small: string, big: string]
  source: 'hostile' | 'neutral'
  step?: string
}
/** 走路声固定的（原版各自的 playStepSound）；别的踩什么响什么 */
const STEPS = /^(pig|cow|sheep|chicken|zombie|skeleton|wither_skeleton|spider|silverfish|piglin|piglin_brute|hoglin|zoglin|wolf|zombie_villager|iron_golem)$/
export function mobSound(kind: string): MobSound {
  const m = (DATA.mobs as unknown as Record<string, MobSound>)[kind]
  const step = kind === 'zombified_piglin' ? 'entity.zombie.step' : STEPS.test(kind) ? `entity.${kind}.step` : undefined
  return { ...m, step }
}
/** 给 BodyNoise 用的（冲进水里那一声，怪物也是普通的） */
export function mobVoice(kind: string): Voice {
  const m = mobSound(kind)
  return { swim: m.swim, splash: m.splash, plunge: 'entity.generic.splash', fall: m.fall, step: m.step, stepAt: kind === 'iron_golem' ? 1 : undefined, source: m.source }
}
