import { createMob } from '../entity/bestiary'
import { byMob, tagOf } from '../entity/leash'
import { TraderLlama } from '../entity/llama'
import { validEmpty, validSpawnOn } from '../entity/spawn'
import { ENTITY_TYPES } from '../entity/types'
import type { CaravanWorld } from '../village/caravan'
import { PEDLAR, Trader } from '../village/trader'
import { AABB, noCollision, type Vec3 } from './physics'
import type { Realm } from './realm'

/** 流浪商人要来的那个世界（v51）：规则在 village/caravan.ts，这里替它看地、放生物 */
export class Arrivals {
  constructor(private readonly realm: Realm) {}

  tick(): void {
    const { realm } = this
    if (realm.terrain.dimension !== 'overworld' || !realm.leader.spawned) return
    realm.worlds.caravans.update(this.world())
  }
  /** 马上来一队（mod、测试）；没地方站返回 false */
  now(): boolean {
    return this.realm.terrain.dimension === 'overworld' && this.realm.worlds.caravans.come(this.world(), true)
  }

  private world(): CaravanWorld {
    const { realm } = this
    const t = realm.terrain
    const type = ENTITY_TYPES['wandering_trader']
    return {
      mobs: realm.doMobSpawning,
      traders: realm.doTraderSpawning,
      nextInt: (n) => Math.floor(Math.random() * n),
      someone: () => {
        const list = realm.living
        return list.length ? list[Math.floor(Math.random() * list.length)].player.pos : null
      },
      bell: (at) => t.poi.near(at, 48, (p) => p.kind === 'meeting')[0] ?? null,
      top: (x, z) => {
        if (!t.getChunk(x, z)?.light) return null
        const y = t.topNonAirY(x, z)
        return y === null || y === undefined ? null : y + 1
      },
      stands: (x, y, z) => {
        const at = (k: number) => t.getBlock(x, y + k, z)
        const [down, here, up] = [at(-1), at(0), at(1)]
        return down !== null && here !== null && up !== null && validSpawnOn(down, 'wandering_trader') && validEmpty(here, type) && validEmpty(up, type)
      },
      roomy: (x, y, z) => noCollision(new AABB(x - 1, y, z - 1, x + 2, y + 3, z + 2), realm.world.shape),
      arrive: (at, llamas, to) => this.arrive(at, llamas, to)
    }
  }

  private arrive(at: Vec3, llamas: Vec3[], to: Vec3): boolean {
    const { realm } = this
    const s = realm.scripts
    const [x, y, z] = [at.x + 0.5, at.y, at.z + 0.5]
    if (s?.listens('spawn') && s.emit('spawn', { entity: PEDLAR, x, y, z, spawner: null }).cancelled) return false
    const m = createMob('wandering_trader', x, y, z, Math.random() * 360) as Trader
    m.despawn = 48000
    m.to = { x: to.x, y: to.y, z: to.z }
    m.near = { at: { x: to.x + 0.5, y: to.y + 0.5, z: to.z + 0.5 }, r: 16 }
    realm.entities.adopt(m)
    for (const p of llamas) {
      const l = createMob('trader_llama', p.x + 0.5, p.y, p.z + 0.5, Math.random() * 360) as TraderLlama
      l.outfit()
      l.tie = byMob(tagOf(m))
      realm.entities.adopt(l)
    }
    return true
  }
}
