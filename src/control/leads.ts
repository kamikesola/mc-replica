import { rayBox } from '../entity/clip'
import { byKnot, byPlayer, type Holder, knotOf, knotPos, LEAD, leashable, untie } from '../entity/leash'
import type { Mob } from '../entity/mob'
import { Wolf } from '../entity/wolf'
import { soundAt } from '../sound/bus'
import { BLOCK_OF, NAME_BY_BLOCK } from '../terrain/blocks'
import { inTag } from '../terrain/worldgen/feature/tags'
import type { Person } from './person'
import { AABB, type Vec3 } from './physics'
import type { Realm } from './realm'

/**
 * 拴绳接到游戏里（v51）：牵、松、拴在栅栏上、绳结。绳子怎么拽在 entity/leash.ts。
 *
 * 绳结不存档：拴在上面的生物记着是哪一格，读回来的时候再系上（原版也是这样）。
 */
export class Leads {
  /** 每个绳结：在哪一格 */
  readonly knots = new Map<string, [number, number, number]>()
  private ticks = 0
  /** 发给客人的 */
  get keys(): string[] {
    return [...this.knots.keys()]
  }
  set keys(l: string[]) {
    this.knots.clear()
    for (const k of l) this.knots.set(k, knotOf(k)!)
  }

  constructor(private readonly realm: Realm) {}

  /** 绳子的另一头在哪（MobWorld.holder） */
  readonly holder = (tie: string, fresh: boolean): Holder | null => {
    const at = knotOf(tie)
    if (at) {
      if (!this.knots.has(tie)) {
        if (!fresh || !this.fence(...at)) return null
        this.knots.set(tie, at)
      }
      return { pos: knotPos(at), knot: true }
    }
    const id = tie.slice(2)
    if (tie[0] === 'p') {
      const p = this.realm.living.find((p) => p.id === id)
      return p ? { pos: p.player.pos } : null
    }
    const m = this.realm.entities.mobs.find((m) => m.tag === id)
    return m && !m.dead && !m.removed ? { pos: m.pos } : null
  }

  private fence(x: number, y: number, z: number): boolean {
    const s = this.realm.terrain.getBlock(x, y, z)
    return s !== null && inTag(NAME_BY_BLOCK[BLOCK_OF[s]], 'fences')
  }
  private ask(p: Person | null, m: Mob, action: 'tie' | 'untie' | 'knot'): boolean {
    const s = (p ?? this.realm).scripts
    return !s?.listens('leash') || !s.emit('leash', { entity: `minecraft:${m.kind}`, action, x: m.pos.x, y: m.pos.y, z: m.pos.z }).cancelled
  }

  // ---------------------------------------------------------------- 人

  /** 右键一只：我牵着的松开；拿着拴绳、没人牵着的牵起来。做了什么返回 true */
  use(p: Person, m: Mob): boolean {
    if (m.dead) return false
    const mine = byPlayer(p.id)
    if (m.tie === mine) {
      if (this.ask(p, m, 'untie')) untie(m, p.mobWorld(), p.mode === 'survival')
      return true
    }
    if (p.held?.item !== LEAD || m.tie || !leashable(m) || (m instanceof Wolf && m.anger > 0)) return false
    if (!this.ask(p, m, 'tie')) return true
    this.tie(m, mine)
    if (p.mode === 'survival') p.inventory.take(p.slot, 1)
    return true
  }
  /** 给 mod：牵到这个人手里、拴到这根栅栏上、解开 */
  rope(p: Person, m: Mob, to: true | [number, number, number] | null): boolean {
    if (to === null) {
      untie(m, null, false)
      return true
    }
    if (!leashable(m)) return false
    if (to === true) this.tie(m, byPlayer(p.id))
    else {
      const [x, y, z] = to.map((v) => Math.floor(Number(v)))
      if (!this.fence(x, y, z)) return false
      this.knots.set(byKnot(x, y, z), [x, y, z])
      this.tie(m, byKnot(x, y, z))
    }
    return true
  }
  tie(m: Mob, to: string): void {
    m.tie = to
    m.tieFor = 1
    if (m.riding) this.realm.entities.fleet.unseat(m)
  }

  /** 右键栅栏：我牵着的（7 格以内）都拴上去 */
  useFence(p: Person, x: number, y: number, z: number): boolean {
    if (!this.fence(x, y, z)) return false
    return this.gather(p, x, y, z)
  }
  private gather(p: Person, x: number, y: number, z: number): boolean {
    const mine = byPlayer(p.id)
    const box = new AABB(x - 7, y - 7, z - 7, x + 7, y + 7, z + 7)
    let any = false
    for (const m of this.realm.entities.mobs) {
      if (m.tie !== mine || m.dead || !box.intersects(m.box) || !this.ask(p, m, 'knot')) continue
      const key = byKnot(x, y, z)
      if (!any) {
        this.knots.set(key, [x, y, z])
        soundAt('entity.leash_knot.place', x, y, z)
      }
      this.tie(m, key)
      any = true
    }
    return any
  }

  // ---------------------------------------------------------------- 绳结

  /** 眼睛看过去，有没有点在绳结上（它包在栅栏柱子外面一点，所以比栅栏先点到） */
  pick(eye: Vec3, dir: Vec3, reach: number): string | null {
    let best: string | null = null
    for (const [key, at] of this.knots) {
      const p = knotPos(at)
      const d = rayBox(eye, dir, new AABB(p.x - 0.1875, p.y, p.z - 0.1875, p.x + 0.1875, p.y + 0.5, p.z + 0.1875))
      if (d !== null && d <= reach) [best, reach] = [key, d]
    }
    return best
  }
  /** 右键绳结（原版 LeashFenceKnotEntity.interact）：我手上牵着的拴上来；没有牵着的就解开 */
  useKnot(p: Person, key: string): void {
    const at = this.knots.get(key)
    if (!at || this.gather(p, ...at)) return
    // 创造模式解开不掉绳子
    if (p.mode === 'creative') for (const m of this.realm.entities.mobs) if (m.tie === key) untie(m, null, false)
    this.cut(key)
  }
  /** 绳结没了：拴着的下一 tick 发现另一头没了，各掉一根绳子 */
  cut(key: string): void {
    const at = this.knots.get(key)
    if (!at || !this.knots.delete(key)) return
    soundAt('entity.leash_knot.break', ...at)
  }

  /** 每 100 tick 看看栅栏还在不在 */
  tick(): void {
    if (++this.ticks % 100) return
    for (const [key, at] of [...this.knots]) if (this.realm.terrain.getBlock(...at) !== null && !this.fence(...at)) this.cut(key)
  }
  clear(): void {
    this.knots.clear()
  }
}
