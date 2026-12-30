import { AABB, type Vec3 } from '../control/physics'
import type { CartBody } from './cart'
import type { Mob } from './mob'

/** 挤得动的东西；fixed：自己不动（坐着人的船、爬在墙上的、坐在车里的） */
export interface Nudged {
  pos: Vec3
  velocity: Vec3
  fixed?: boolean
}
const f32 = Math.fround

/** 两个东西叠在一起，互相推开一点（原版 Entity.push(Entity)）：离得越近推得越轻，最多每 tick 0.05 */
export function nudge(a: Nudged, b: Nudged): void {
  let x = b.pos.x - a.pos.x
  let z = b.pos.z - a.pos.z
  let d = Math.max(Math.abs(x), Math.abs(z))
  if (d < f32(0.01)) return
  d = Math.sqrt(d)
  const k = Math.min(1 / d, 1)
  x = (x / d) * k * f32(0.05)
  z = (z / d) * k * f32(0.05)
  if (!a.fixed) {
    a.velocity.x -= x
    a.velocity.z -= z
  }
  if (!b.fixed) {
    b.velocity.x += x
    b.velocity.z += z
  }
}

/**
 * 生物、玩家挤在一起（v38，原版 LivingEntity.pushEntities）：身子叠着的互相推开。以前没有这一步，举着盾的时候怪物会走进人里面。
 * 每只都推一遍碰到的，所以两只生物一 tick 互相推两次；玩家那边只算生物推过来的一次（原版玩家的速度是客户端管的）
 */
export function crowd(mobs: readonly Mob[], people: readonly CartBody[]): void {
  const live = mobs.filter((m) => !m.dead && !m.removed && m.kind !== 'shulker')
  if (!live.length) return
  const all = live.map((m) => ({ pos: m.pos, velocity: m.body.velocity, fixed: m.body.climbing, box: AABB.body(m.pos, m.body.body.width, m.body.body.height), seat: m.riding }))
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const [a, b] = [all[i], all[j]]
      if (!a.box.intersects(b.box) || (a.seat && a.seat === b.seat)) continue
      nudge(b, a)
      nudge(a, b)
    }
  const walking = people.filter((p) => !p.riding)
  for (const player of walking)
    for (const a of all) {
      if (!a.box.intersects(player.box)) continue
      // 生物动两下，人动一下
      nudge(player, a)
      nudge({ pos: player.pos, velocity: player.velocity, fixed: true }, a)
    }
  // v42：人和人也互相挤（原版每个客户端自己推自己，来回一样多）
  for (let i = 0; i < walking.length; i++)
    for (let j = i + 1; j < walking.length; j++) {
      const [a, b] = [walking[i], walking[j]]
      if (!a.box.intersects(b.box)) continue
      nudge(b, a)
      nudge(a, b)
    }
}
