import { ShulkerBullet } from '../entity/shulker'
import { Trident } from '../entity/trident'
import type { Person } from '../control/person'
import type { Realm } from '../control/realm'
import type { Heard } from '../sound/bus'
import type { Thing } from './looks'
import type { Shout } from './messages'
import { type Diff, Watch } from './watch'

/**
 * 盯着一个世界（v47 从 Door 里分出来，每个开着的世界一个）：写了哪些格子、东西怎么变的、什么热闹、响了什么。
 * 每 tick 收一次，发给在这个世界里的客人
 */
export class Post {
  readonly watch: Watch
  private writes: number[] = []
  private shouts: Shout[] = []
  /** 响了什么、谁弄出来的 */
  private sounds: { s: Heard; by: Person | null }[] = []
  private readonly undo: (() => void)[] = []

  constructor(
    readonly realm: Realm,
    ids: { next: number },
    /** 有没有人要听：没有就不记 */
    private readonly wanted: () => boolean
  ) {
    this.watch = new Watch(ids)
    const { terrain, fx } = realm
    terrain.onWrite = (x, y, z, s) => wanted() && this.writes.push(x, y, z, s)
    this.undo.push(() => (terrain.onWrite = null))
    // 热闹：原来谁在看照旧，顺便记一份
    for (const k of ['onSparkle', 'onSweep', 'onSwirl', 'onPuff', 'onExplode'] as const) this.overhear(fx, k)
    this.overhear(realm.dragons, 'onBreath')
    this.overhear(realm.flight, 'onTrail')
  }

  private overhear<O extends object>(o: O, k: keyof O & string): void {
    this.undo.push(
      overhear(o, k, (...a) => {
        if (this.wanted() && !this.realm.aside) this.shouts.push([k, ...a])
      })
    )
  }
  hear(s: Heard): void {
    if (this.wanted() && !this.realm.aside && !s.everywhere) this.sounds.push({ s, by: this.realm.acting })
  }

  /** 这一刻都有什么，收走 */
  collect(): { writes: number[]; shouts: Shout[]; sounds: { s: Heard; by: Person | null }[]; diff: Diff | null } {
    const { writes, shouts, sounds } = this
    this.writes = []
    this.shouts = []
    this.sounds = []
    return { writes, shouts, sounds, diff: this.wanted() ? this.watch.look(this.visible()) : null }
  }

  close(): void {
    for (const f of this.undo.reverse()) f()
  }

  /** 世界里看得见的每一样 */
  private *visible(): Iterable<readonly [Thing, object, object?]> {
    const { realm } = this
    const { entities: e, terrain: t } = realm
    yield ['world', realm]
    for (const p of realm.people) {
      yield ['person', p]
      if (p.angler.hook) yield ['hook', p.angler.hook]
    }
    for (const c of e.fleet.carts) yield ['cart', c]
    for (const b of e.fleet.boats) yield ['boat', b]
    for (const m of e.mobs) yield [`mob:${m.kind}`, m]
    for (const d of realm.drops) yield ['drop', d]
    for (const o of e.orbs) yield ['orb', o]
    for (const o of e.arrows) yield [o instanceof Trident ? 'trident' : 'arrow', o]
    for (const o of e.thrown) yield [o instanceof ShulkerBullet ? 'bullet' : 'thrown', o]
    for (const o of e.eyes) yield ['eye', o]
    for (const o of e.tnts) yield ['tnt', o]
    for (const o of e.falling) yield ['falling', o]
    for (const o of e.clouds) yield ['cloud', o]
    for (const r of realm.flight.rockets) yield ['rocket', r]
    for (const f of realm.frames.list) yield ['frame', f]
    for (const c of realm.dragons.crystals) yield ['crystal', c]
    for (const d of realm.dragons.list) yield ['dragon', d]
    for (const { x, y, z, m } of t.movings) yield ['moving', m, { x, y, z, of: m }]
    for (const { x, y, z, be } of t.cages) yield ['cage', be, { x, y, z, of: { kind: be.kind, mob: (be as { mob?: unknown }).mob } }]
    for (const { x, y, z, be } of t.beacons) yield ['beacon', be, { x, y, z, of: { kind: be.kind, levels: (be as { levels?: unknown }).levels } }]
  }
}

/** 在 o.k 上偷听：原来的照样调。返回怎么拆掉 */
export function overhear<O extends object>(o: O, k: keyof O & string, f: (...a: unknown[]) => void): () => void {
  const old = o[k] as ((...a: unknown[]) => unknown) | null
  ;(o as Record<string, unknown>)[k] = (...a: unknown[]) => {
    f(...a)
    return old?.(...a)
  }
  return () => ((o as Record<string, unknown>)[k] = old)
}
