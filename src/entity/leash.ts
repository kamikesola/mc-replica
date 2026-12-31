import type { Vec3 } from '../control/physics'
import type { Mob, MobWorld } from './mob'
import { isMonsterKind } from './types'

/**
 * 拴绳（v51，原版 Leashable）：一只生物牵在谁手里、拴在哪根栅栏上。
 *
 * 生物自己只记一个名字，牵着它的东西在哪，每一刻去问世界（MobWorld.holder）：
 *   p:名字     人牵着
 *   k:x,y,z    拴在栅栏上的绳结
 *   m:记号     跟着另一只生物（流浪商人牵着他的羊驼）
 * 存档、发给客人的也只是这个名字，不用指来指去。
 *
 * 离得不到 6 格：自己跟上来，离 2 格站住。6 格到 10 格：绳子绷紧，往那边拽。超过 10 格：断了，掉一根拴绳。
 */

export const LEAD = 'minecraft:lead'
/** 绷紧、断 */
export const [TIGHT, SNAP] = [6, 10]

export interface Holder {
  pos: Vec3
  /** 和别的羊驼排队的时候要知道是不是绳结 */
  knot?: boolean
}
export const byPlayer = (id: string): string => `p:${id}`
export const byMob = (tag: string): string => `m:${tag}`
export const byKnot = (x: number, y: number, z: number): string => `k:${x},${y},${z}`
export const knotOf = (tie: string | null): [number, number, number] | null => (tie?.startsWith('k:') ? (tie.slice(2).split(',').map(Number) as [number, number, number]) : null)
/** 绳结系在栅栏的哪一点 */
export const knotPos = ([x, y, z]: readonly number[]): Vec3 => ({ x: x + 0.5, y: y + 0.375, z: z + 0.5 })

/** 记号：别的东西要指着它的时候才起一个 */
export const tagOf = (m: Mob): string => (m.tag ??= Math.floor(Math.random() * 2 ** 40).toString(36))

/** 这种能不能拴（原版 canBeLeashed）：怪物不行，疣猪兽例外；村民、流浪商人不行 */
export const leashable = (m: Mob): boolean => !m.dead && (/^(hoglin|zoglin)$/.test(m.kind) || (!isMonsterKind(m.kind) && !/^(villager|wandering_trader)$/.test(m.kind)))

export function untie(m: Mob, w: MobWorld | null, drop: boolean): void {
  if (!m.tie) return
  m.tie = null
  m.tieFor = 0
  if (drop) w?.drop(LEAD, m.pos.x, m.pos.y, m.pos.z)
}

/** 读档以后等牵着它的人、商人回来，最多等这么久 */
const WAIT = 100

/** 每 tick（原版 tickLeash） */
export function tug(m: Mob, w: MobWorld): void {
  if (!m.tie || !w.holder) return
  const h = w.holder(m.tie, m.tieFor <= 0)
  if (!h) {
    // 刚从存档里回来（tieFor 往下数）：再等等
    if (m.tieFor > 0 || --m.tieFor < -WAIT) untie(m, w, true)
    return
  }
  m.tieFor = 1
  if (m.dead) return untie(m, w, true)
  const [dx, dy, dz] = [h.pos.x - m.pos.x, h.pos.y - m.pos.y, h.pos.z - m.pos.z]
  const d = Math.fround(Math.sqrt(dx * dx + dy * dy + dz * dz))
  m.pulled(d)
  if (d > SNAP) return untie(m, w, true)
  // 有人骑着、听他的：往哪走是骑的人说了算（原版在客户端走），绳子只管断不断
  if ((m as { reins?: unknown }).reins) return
  if (d > TIGHT) {
    const v = m.body.velocity
    const k = (n: number) => Math.sign(n) * (n / d) * (n / d) * 0.4
    v.x += k(dx)
    v.y += k(dy)
    v.z += k(dz)
    if (v.y > -0.5 && m.vitals.fallDistance > 1) m.vitals.fallDistance = 1
    return
  }
  m.heel(w, h.pos, d)
}
