import type { Heard, Source } from './bus'

/**
 * 离得多远有多响（v37，照 1.21.4 客户端：SoundEngine.play、Channel.linearAttenuation；服务端的 jar 里没有，没有对照过）。
 *   响度 = 音量夹到 0..1 × 这一类的滑块 × 总滑块
 *   距离 = 直线变小，走到 16 格 × max(音量, 1) 就完全没有了
 * 所以音量 10 的恶魂不是响 10 倍，是 160 格外还听得见。
 */

export interface Volumes {
  master: number
  by: Record<Source, number>
}
interface Point {
  x: number
  y: number
  z: number
}

export const reachOf = (volume: number, attenuation = 16): number => Math.max(volume, 1) * attenuation
export const loudOf = (volume: number, v: Volumes, source: Source): number => Math.min(Math.max(volume, 0), 1) * v.by[source] * v.master
/** 走到这么远还剩多少 */
export const fade = (d: number, reach: number): number => Math.max(0, 1 - d / reach)
export const pitchOf = (p: number): number => Math.min(Math.max(p, 0.5), 2)

export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
/** 听得见吗：太远的根本不用去合成 */
export function audible(s: Pick<Heard, 'x' | 'y' | 'z' | 'volume' | 'everywhere' | 'source'>, ear: Point, v: Volumes): boolean {
  return loudOf(s.volume, v, s.source) > 0 && (!!s.everywhere || distance(s, ear) < reachOf(s.volume))
}
