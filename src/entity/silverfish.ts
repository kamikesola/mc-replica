import type { MoveInput } from '../control/movement'
import type { Vec3 } from '../control/physics'
import { BLOCK_BY_NAME, BLOCK_OF, NAME_BY_BLOCK, parseState, propOf } from '../terrain/blocks'
import type { Mob, MobPlayer, MobWorld } from './mob'
import { Monster, type HostileWorld } from './monster'

/**
 * 蠹虫（v34，原版 Silverfish，1.21.4）。8 点血，咬一口 1 点。
 *
 * 住在被虫蛀的石头里：看着和普通的一样，敲碎了就钻出来一只。
 *   叫同伴  挨了打，过 20 tick 把附近（水平 10 格、上下 5 格）的虫蛀石头弄碎，从近的开始，每碎一块有一半的机会停下
 *   钻回去  没事做的时候，随便挑一面，那边是石头就钻进去，石头变成虫蛀的
 */

const PLAIN = ['stone', 'cobblestone', 'stone_bricks', 'mossy_stone_bricks', 'cracked_stone_bricks', 'chiseled_stone_bricks', 'deepslate'].map((n) => BLOCK_BY_NAME[`minecraft:${n}`])
const HOLED = PLAIN.map((b) => BLOCK_BY_NAME[NAME_BY_BLOCK[b].replace('minecraft:', 'minecraft:infested_')])

/** 里面有虫的石头 */
export const infested = (s: number | null): boolean => s !== null && HOLED.includes(BLOCK_OF[s])
const swap = (s: number, from: number[], to: number[]): number | null => {
  const i = from.indexOf(BLOCK_OF[s])
  if (i < 0) return null
  const axis = propOf(s, 'axis')
  return axis === undefined ? to[i] : parseState(`${NAME_BY_BLOCK[to[i]]}[axis=${axis}]`)!
}
/** 石头 → 里面有虫的（没有对应的返回 null） */
export const infest = (s: number): number | null => swap(s, PLAIN, HOLED)
/** 反过来（爆炸规则、精准采集用） */
export const cured = (s: number): number | null => swap(s, HOLED, PLAIN)

type Get = (x: number, y: number, z: number) => number | null
type Pos = [number, number, number]

/** 0、1、-1、2、-2 …… r、-r */
function* outward(r: number): Generator<number> {
  yield 0
  for (let i = 1; i <= r; i++) {
    yield i
    yield -i
  }
}

/** 叫醒哪几块（原版 SilverfishWakeUpFriendsGoal）；stop：每碎一块问一次停不停 */
export function* wake(get: Get, at: Pos, stop: () => boolean): Generator<Pos> {
  for (const dy of outward(5))
    for (const dx of outward(10))
      for (const dz of outward(10)) {
        const p: Pos = [at[0] + dx, at[1] + dy, at[2] + dz]
        if (!infested(get(...p))) continue
        yield p
        if (stop()) return
      }
}

/** 下、上、北、南、西、东 */
const SIX: Pos[] = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]]

/** 想不想钻、往哪钻（原版 SilverfishMergeWithStoneGoal.canUse）：每次五分之一的机会，随便挑一面；nextInt 是 Java Random 的 */
export function hideout(get: Get, pos: Vec3, nextInt: (n: number) => number): { at: Pos; state: number } | null {
  if (nextInt(5) !== 0) return null
  const d = SIX[nextInt(6)]
  const at: Pos = [Math.floor(pos.x) + d[0], Math.floor(pos.y + 0.5) + d[1], Math.floor(pos.z) + d[2]]
  const s = get(...at)
  const state = s === null ? null : infest(s)
  return state === null ? null : { at, state }
}

export class Silverfish extends Monster {
  /** 还有几 tick 叫同伴；0 是没在叫 */
  private calling = 0

  protected override ai(world: MobWorld, input: MoveInput): void {
    super.ai(world, input)
    const h = world.hostile
    if (!h || this.dead) return
    if (this.calling > 0 && --this.calling === 0) {
      const p = this.pos
      const at: Pos = [Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)]
      for (const c of wake((x, y, z) => world.block(x, y, z), at, () => world.random() < 0.5)) h.breakAt?.(...c)
    }
    if (this.hasTarget || this.path || this.ticks % 2 !== 0) return
    const hole = hideout((x, y, z) => world.block(x, y, z), this.pos, (n) => Math.floor(world.random() * n))
    if (!hole || world.griefing === false) return
    world.setBlock(...hole.at, hole.state)
    this.removed = true
  }

  /** 原版 Silverfish.hurtServer：打它的是活的东西，或者是魔法 */
  protected override onHurt(byPlayer: boolean, byMob: boolean, who?: Mob): void {
    super.onHurt(byPlayer, byMob, who)
    if (byPlayer) this.shout = true
    if ((byPlayer || byMob || who) && this.calling === 0) this.calling = 20
  }
  private shout = false

  /** 挨了玩家的打：看得见的同伴一起上（原版 HurtByTargetGoal.setAlertOthers） */
  protected override updateTarget(world: MobWorld, h: HostileWorld, p: MobPlayer | null): void {
    if (this.shout) {
      this.shout = false
      if (p?.targetable !== false) for (const m of h.friends?.(this, this.followRange()) ?? []) m.join()
    }
    super.updateTarget(world, h, p)
  }
}
