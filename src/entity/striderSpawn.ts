import { AABB } from '../control/physics'
import { createMob } from './bestiary'
import { emptyGear, type Mob } from './mob'
import { SADDLE } from './mount'
import type { NaturalWorld } from './natural'
import { noCollision, positionOk, type SpawnLevel, striderRule } from './spawn'
import { Strider } from './strider'
import { ENTITY_TYPES, isAnimalKind } from './types'

/**
 * 炽足兽怎么来（v49）。区块生成的时候放的在 spawn.ts；这里是后来自己刷的，和刚来的时候背着谁。
 */

/** 下界五个群系的动物表都只有它，一次一两只 */
const LITTER = [1, 2] as const
/** 动物的上限：10 × 区块数 ÷ 289；每 400 tick 才试一次（原版 MobCategory.CREATURE 是 persistent 的） */
const [CAP, EVERY] = [10, 400]

/**
 * 背着谁（原版 Strider.finalizeSpawn）：三十分之一背着拿诡异菌钓竿的僵尸猪灵，自己装着鞍；剩下的十分之一背着一只小的；
 * 再剩下的，同一群里后来的一半是小的。返回骑在上面的
 */
export function dressStrider(s: Strider, random: () => number, first: boolean): Mob | null {
  const { x, y, z } = s.pos
  const roll = (n: number) => Math.floor(random() * n) === 0
  if (roll(30)) {
    const rider = createMob('zombified_piglin', x, y, z, s.yaw)
    if (random() < 0.05) rider.age = -1
    rider.syncBody()
    rider.gear = { ...emptyGear(), main: { item: s.lure, count: 1 } }
    s.saddle = { item: SADDLE, count: 1 }
    return rider
  }
  if (roll(10)) {
    const rider = createMob('strider', x, y, z, s.yaw)
    rider.age = -24000
    rider.syncBody()
    return rider
  }
  if (!first && random() < 0.5) {
    s.age = -24000
    s.syncBody()
  }
  return null
}

/** 这一刻刷几只：在每个区块里随机挑一点，在岩浆里、往上一路都是岩浆再是空的才行（沉在下面的自己会浮上来），所以大多数时候一只都没有 */
export function spawnStriders(w: NaturalWorld, time: number, add: (s: Strider, rider: Mob | null) => void): void {
  if (time % EVERY !== 0 || !w.players.length) return
  const ni = (n: number) => Math.floor(w.random() * n)
  const chunks = w.chunks().filter(([cx, cz]) => w.players.some((p) => (cx * 16 + 8 - p.x) ** 2 + (cz * 16 + 8 - p.z) ** 2 < 16384))
  const cap = Math.floor((CAP * chunks.length) / 289)
  let count = w.mobs.filter((m) => !m.dead && isAnimalKind(m.kind)).length
  const level = { state: w.state } as SpawnLevel
  const t = ENTITY_TYPES.strider
  for (const [cx, cz] of chunks) {
    if (count >= cap) return
    const [x0, z0] = [cx * 16 + ni(16), cz * 16 + ni(16)]
    const top = w.surface(x0, z0)
    if (top === null) continue
    const y = ni(top + 1 - w.minY + 1) + w.minY
    for (let k = 0; k < 3; k++) {
      let [x, z] = [x0, z0]
      const n = LITTER[0] + ni(1 + LITTER[1] - LITTER[0])
      let first = true
      for (let i = 0; i < n; i++) {
        x += ni(6) - ni(6)
        z += ni(6) - ni(6)
        const d2 = Math.min(...w.players.map((p) => (x + 0.5 - p.x) ** 2 + (y - p.y) ** 2 + (z + 0.5 - p.z) ** 2))
        if (d2 <= 576 || d2 > 16384 || (x + 0.5 - w.spawn.x) ** 2 + (z + 0.5 - w.spawn.z) ** 2 < 576) continue
        if (!positionOk(level, t, 'strider', x, y, z) || !striderRule(level, x, y, z)) continue
        if (!noCollision(level, AABB.body({ x: x + 0.5, y, z: z + 0.5 }, t.width, t.height))) continue
        // 灵魂沙峡谷里刷得少：每只算一个电荷，离得近了就不刷
        const c = w.cost?.(x, y, z, 'strider')
        if (c && w.mobs.reduce((sum, m) => sum + (m.kind === 'strider' && !m.dead ? c.charge / Math.max(1e-6, Math.hypot(m.pos.x - x, m.pos.y - y, m.pos.z - z)) : 0), 0) * c.charge > c.energy_budget) continue
        const s = createMob('strider', x + 0.5, y, z + 0.5, Math.fround(w.random() * 360)) as Strider
        s.headYaw = s.prevHeadYaw = s.yaw
        const box = s.box
        if (w.mobs.some((m) => !m.dead && m.box.intersects(box)) || w.allow?.(s) === false) continue
        add(s, dressStrider(s, w.random, first))
        first = false
        count++
      }
    }
  }
}
