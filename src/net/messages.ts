import { mods } from '../mod/content'
import { NAME_BY_STATE } from '../terrain/blocks'
import type { Heard } from '../sound/bus'
import { PLACES, type Place, type Press } from '../control/desk'
import type { Diff } from './watch'

/**
 * 两台电脑之间说的话（v43）。走什么线不管：Link 只要能按顺序把一段字节送到对面就行。
 *
 * 客人这边只说“我按着什么、看着哪”，不说“我到了哪、打掉几滴血”：算都是主人那边算的，所以客人改自己的游戏也占不到便宜。
 */
export interface Link {
  send(bytes: Uint8Array): void
  onMessage: ((bytes: Uint8Array) => void) | null
  /** 断了（对面走了、线断了） */
  onClose: (() => void) | null
  close(): void
}

/** 点一下就完的事 */
export const TAPS = ['left', 'right', 'fly', 'swap', 'drop', 'dropAll', 'pick', 'wake', 'respawn'] as const
export type Tap = (typeof TAPS)[number]

export type FromGuest =
  /** 进门：两边的游戏得是一样的（SAME），名字没人用着 */
  | { t: 'hello'; same: string; name: string; /** 服务器设了密码的话（v44） */ key?: string }
  /** 这几个区块改过哪些格子；以后变了也告诉我 */
  | { t: 'want'; chunks: number[] }
  /** 这几个区块不用再告诉我了 */
  | { t: 'drop'; chunks: number[] }
  /** 一刻一次：按着什么（KEYS 的顺序，一个键一位）、看着哪、手上是第几格、点了什么 */
  | { t: 'act'; move: [forward: number, left: number]; keys: number; yaw: number; pitch: number; slot: number; taps: number[] }
  /** 在翻开的界面上做了一件事（v45）；id：是哪一次翻开的 */
  | { t: 'press'; id: number; press: Press }
  | { t: 'say'; text: string }
  | { t: 'bye' }

export const KEYS = ['jump', 'sneak', 'sprint', 'dig', 'use'] as const

/** 只管看和听的热闹：叫什么、参数 */
export type Shout = [name: string, ...args: unknown[]]

/** 一开门、换了维度回来的时候：从头说一遍 */
export interface Welcome {
  t: 'welcome'
  seed: string
  settings: string
  everything: { born: Diff['born']; steps: [number, number[]][] }
  own: Diff
}
/** 一刻：写了哪些格子（x y z 状态 一组四个）、哪些东西变了、你自己的事、热闹、声音 */
export interface Beat {
  t: 'beat'
  writes: Int32Array
  diff: Diff
  own: Diff
  shouts: Shout[]
  sounds: Heard[]
}
export type FromHost =
  | Welcome
  | Beat
  | { t: 'chunk'; cx: number; cz: number; edits: Int32Array }
  | { t: 'say'; text: string; where: 'actionbar' | 'chat' }
  | { t: 'died'; message: string }
  /** 主人去了别的维度，这边先停着；you：是你自己在换维度（v44，没有主人的世界里带头的那个） */
  | { t: 'paused'; you: boolean }
  /** 没什么说的，还在（v44） */
  | { t: 'alive' }
  /** 不让进、请出去：为什么 */
  | { t: 'no'; why: string }

/** 改了消息的样子就加 1 */
const VERSION = 3

/**
 * 两边一样不一样：方块的编号、mod、地形用的数据包，差一样，同一个种子生成的地就对不上。
 * packs：地形那边说的有哪些数据包（WorldInfo.packs）
 */
export function sameness(packs: readonly { name: string; count: number }[]): string {
  let h = 0
  for (const n of NAME_BY_STATE) for (let i = 0; i < n.length; i++) h = (Math.imul(h, 31) + n.charCodeAt(i)) | 0
  return [`v${VERSION}`, `${NAME_BY_STATE.length} 种方块状态 ${(h >>> 0).toString(36)}`, `mod ${mods().map((m) => `${m.manifest.id} ${m.manifest.version ?? ''}`.trim()).join('、') || '没有'}`, `数据包 ${packs.map((p) => `${p.name}(${p.count})`).join('、')}`].join('；')
}

/** 客人说点了什么：每一样都看看是不是那种东西，不认识的当没说（v45） */
export function readPress(v: unknown): Press | null {
  if (!v || typeof v !== 'object') return null
  const p = v as Record<string, unknown>
  const i = Number.isInteger(p.i) ? (p.i as number) : -1
  switch (p.do) {
    case 'open':
    case 'close':
    case 'confirm':
      return { do: p.do }
    case 'click':
      return PLACES.includes(p.at as Place) ? { do: 'click', at: p.at as Place, i, right: p.right === true, shift: p.shift === true } : null
    case 'swap':
    case 'choose':
    case 'offer':
      return { do: p.do, i }
    case 'rename':
      return typeof p.name === 'string' ? { do: 'rename', name: p.name } : null
    case 'effect':
      return typeof p.effect === 'string' ? { do: 'effect', effect: p.effect, second: p.second === true } : null
  }
  return null
}
