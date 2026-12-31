import type { Vec3 } from '../control/physics'

/**
 * 流浪商人什么时候来（v51，原版 WanderingTraderSpawner）：每 20 分钟抽一次签，第一次 25% 的可能，没抽中下次多 25%，最多 75%；
 * 抽中了还要再过十分之一那一关。来在一个人（边上有钟就是钟）的 48 格以内，牵着两只羊驼，待 40 分钟。只在主世界来。
 */
export interface CaravanSave {
  wait: number
  chance: number
}
export interface CaravanWorld {
  /** 挑一个人，他在哪；没有人是 null */
  someone(): Vec3 | null
  /** 48 格以内最近的钟 */
  bell(at: Vec3): Vec3 | null
  /** 那一列最上面能站的地方；没加载是 null */
  top(x: number, z: number): number | null
  /** 这里能不能刷（站得住、放得下） */
  stands(x: number, y: number, z: number): boolean
  /** 那一格连头顶一圈（3×3×2）都是空的 */
  roomy(x: number, y: number, z: number): boolean
  /** 放一只；牵着两只羊驼 */
  arrive(at: Vec3, llamas: Vec3[], to: Vec3): boolean
  nextInt(n: number): number
  /** 游戏规则 doMobSpawning、doTraderSpawning */
  readonly mobs: boolean
  readonly traders: boolean
}
const DAY = 24000

export class Caravans {
  private tick = 1200
  wait = DAY
  chance = 25

  load(s?: CaravanSave): void {
    this.tick = 1200
    this.wait = s?.wait ?? DAY
    this.chance = s?.chance ?? 25
  }
  toJSON(): CaravanSave {
    return { wait: this.wait, chance: this.chance }
  }

  /** 每 tick；来了返回 true */
  update(w: CaravanWorld): boolean {
    if (!w.traders || --this.tick > 0) return false
    this.tick = 1200
    this.wait -= 1200
    if (this.wait > 0) return false
    this.wait = DAY
    if (!w.mobs) return false
    const now = this.chance
    this.chance = Math.min(Math.max(now + 25, 25), 75)
    if (w.nextInt(100) > now || !this.come(w)) return false
    this.chance = 25
    return true
  }
  /** 来一趟；没人的时候也算来过了（原版就是这样） */
  come(w: CaravanWorld, sure = false): boolean {
    const p = w.someone()
    if (!p) return true
    if (!sure && w.nextInt(10) !== 0) return false
    const at = { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) }
    const to = w.bell(at) ?? at
    const spot = this.spot(w, to, 48)
    if (!spot || !w.roomy(spot.x, spot.y, spot.z)) return false
    const llamas = [0, 1].map(() => this.spot(w, spot, 4)).filter((s) => s !== null)
    return w.arrive(spot, llamas, to)
  }
  /** 在 r 格以内试 10 次 */
  private spot(w: CaravanWorld, at: Vec3, r: number): Vec3 | null {
    for (let i = 0; i < 10; i++) {
      const x = at.x + w.nextInt(r * 2) - r
      const z = at.z + w.nextInt(r * 2) - r
      const y = w.top(x, z)
      if (y !== null && w.stands(x, y, z)) return { x, y, z }
    }
    return null
  }
}
