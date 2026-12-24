import { AABB } from '../control/physics'
import type { SpawnerEntity } from '../items/containers'
import { inTag } from '../terrain/worldgen/feature/tags'
import { NAME_BY_STATE } from '../terrain/blocks'
import type { Difficulty } from '../player/vitals'
import { createMob } from './bestiary'
import type { Mob } from './mob'
import { darkEnoughToSpawn, monsterWalkValue, rawBrightness, type HostileWorld } from './monster'
import { freeRule, walks } from './natural'
import { anyLiquid, noCollision } from './spawn'
import { ENTITY_TYPES, isMobKind, isMonsterKind, type MobKind } from './types'

/**
 * 刷怪笼（v29，原版 BaseSpawner，1.21.4）。
 *
 * 16 格以内有活着的玩家才干活。数到 0 就在周围试 4 次：水平 ±4 格（两个随机数的差，越靠近笼子越多）、上下 −1..1 格，
 *   放得下 → 这种怪的规矩过得去（僵尸、骷髅、蜘蛛要够暗；烈焰人不看刷怪的亮度）→ 那一格不能太亮（亮度值 ≤ 0.5）→
 *   没有水和岩浆、没有别的生物挡着 → 放一只
 * 刷出来一只以上，再等 200..799 tick；一只都没刷出来，下一 tick 接着试。
 * 笼子周围 4 格里已经有 6 只同类，这次就算了，重新等。
 *
 * 所以在烈焰人的刷怪笼旁边插火把有用：不是因为“有光就不刷”，是那一格亮度到 12 就不算“适合怪物待的地方”了。
 *
 * 和原版对过（tests/fixtures/fortress29.json 的 cage）。
 */

export const SPAWNER_RANGE = 16
const TRIES = 4
const SPREAD = 4
const MAX_NEARBY = 6
const MIN_DELAY = 200
const MAX_DELAY = 800

export interface SpawnerWorld {
  hostile: HostileWorld
  difficulty: Difficulty
  state(x: number, y: number, z: number): number
  /** 活着的玩家（旁观的不算） */
  player: { x: number; y: number; z: number; width: number; height: number } | null
  /** 所有生物：新刷的直接加进去 */
  mobs: Mob[]
  random(): number
  /** 放进世界之前（mod 可以拦下来） */
  allow?(m: Mob): boolean
  /** 刚生成的收尾：史莱姆多大、是不是小僵尸 */
  finish?(m: Mob): void
}

const int = (r: () => number, n: number) => Math.floor(r() * n)

export function spawnerActive(player: { x: number; y: number; z: number } | null, x: number, y: number, z: number): boolean {
  return !!player && (player.x - x - 0.5) ** 2 + (player.y - y - 0.5) ** 2 + (player.z - z - 0.5) ** 2 < SPAWNER_RANGE ** 2
}

/** 一个 tick；返回刷出来的 */
export function spawnerTick(w: SpawnerWorld, x: number, y: number, z: number, be: SpawnerEntity): Mob[] {
  if (!spawnerActive(w.player, x, y, z)) return []
  const r = w.random
  const wait = () => void (be.delay = MIN_DELAY + int(r, MAX_DELAY - MIN_DELAY))
  if (be.delay === -1) wait()
  if (be.delay > 0) {
    be.delay--
    return []
  }
  const kind = be.mob.replace('minecraft:', '')
  const out: Mob[] = []
  if (!isMobKind(kind)) {
    wait() // 我们没做的（或者空的笼子）：只转不刷
    return out
  }
  for (let i = 0; i < TRIES; i++) {
    const px = x + (r() - r()) * SPREAD + 0.5
    const py = y + int(r, 3) - 1
    const pz = z + (r() - r()) * SPREAD + 0.5
    const t = ENTITY_TYPES[kind]
    if (!noCollision(w, AABB.body({ x: px, y: py, z: pz }, t.width, t.height))) continue
    if (!rulesOk(w, kind, Math.floor(px), py, Math.floor(pz))) continue
    const area = new AABB(x - SPREAD, y - SPREAD, z - SPREAD, x + 1 + SPREAD, y + 1 + SPREAD, z + 1 + SPREAD)
    if (w.mobs.filter((m) => m.kind === kind && !m.removed && area.intersects(AABB.body(m.pos, m.body.body.width, m.body.body.height))).length >= MAX_NEARBY) {
      wait()
      return out
    }
    const m = createMob(kind, px, py, pz, Math.fround(r() * 360))
    m.headYaw = m.prevHeadYaw = m.yaw
    // 原版 PathfinderMob.checkSpawnRules：那一格“适不适合待” ≥ 0
    if (isMonsterKind(kind) && walks(kind) && monsterWalkValue(w.hostile, Math.floor(px), py, Math.floor(pz)) < 0) continue
    if (!roomFor(w, m)) continue
    m.outfit(r) // v31
    w.finish?.(m)
    if (w.allow?.(m) === false) continue
    w.mobs.push(m)
    out.push(m)
  }
  if (out.length) wait()
  return out
}

/** 原版 SpawnPlacements.checkSpawnRules（来自刷怪笼：不看脚下踩的是什么） */
function rulesOk(w: SpawnerWorld, kind: MobKind, x: number, y: number, z: number): boolean {
  const rule = ENTITY_TYPES[kind].rule
  if (isMonsterKind(kind) && w.difficulty === 'peaceful') return false
  const free = freeRule(rule.kind, w.state(x, y - 1, z), w.random)
  if (free !== null) return free
  if (rule.kind === 'monster') return darkEnoughToSpawn(w.hostile, x, y, z, (n) => int(w.random, n))
  if (rule.kind === 'tag') return inTag(NAME_BY_STATE[w.state(x, y - 1, z)], `minecraft:${rule.tag}`) && rawBrightness(w.hostile, x, y, z) > 8
  return true
}

/** 原版 checkSpawnObstruction：碰撞箱里没有液体、没有别的生物和玩家 */
function roomFor(w: SpawnerWorld, m: Mob): boolean {
  const box = AABB.body(m.pos, m.body.body.width, m.body.body.height)
  if (anyLiquid(w, box)) return false
  const p = w.player
  if (p && AABB.body(p, p.width, p.height).intersects(box)) return false
  return !w.mobs.some((o) => !o.dead && !o.removed && AABB.body(o.pos, o.body.body.width, o.body.body.height).intersects(box))
}
