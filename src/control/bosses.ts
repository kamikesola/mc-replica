import { createMob } from '../entity/bestiary'
import type { Mob } from '../entity/mob'
import { popResource } from '../items/entities'
import { broke } from '../sound/blocks'
import { sound } from '../sound/bus'
import type { Difficulty } from '../player/vitals'
import { BLOCK_OF, BlockType, NAME_BY_BLOCK, parseState } from '../terrain/blocks'
import { survives } from '../terrain/plants'
import { inTag } from '../terrain/worldgen/feature/tags'
import { witherAt } from '../wither/summon'
import { Wither } from '../wither/wither'
import type { BossBar } from './bars'
import type { Me } from './me'
import type { Vec3 } from './physics'

/**
 * 大家伙和世界打交道的那一头（v41）：头和灵魂沙搭好了叫出凋灵、凋灵玫瑰、屏幕上面的血条。
 * 血条是一串：末影龙、每一只凋灵、mod 自己加的，从上往下排。
 */
export interface BossesHost {
  difficulty(): Difficulty
  griefing(): boolean
  /** 末影龙的血条 */
  dragon(): number | null
  puff(x: number, y: number, z: number): void
  swirl(x: number, y: number, z: number, color: number): void
}

/** 多近看得见凋灵的血条（原版跟着“这只生物发不发给这个玩家”走，凋灵是 10 个区块） */
const SEEN = 160

export class Bosses {
  /** mod 加的血条 */
  readonly extra = new Map<string, BossBar>()

  constructor(
    private readonly me: Pick<Me, 'terrain' | 'entities' | 'drops' | 'scripts'> & { readonly leader: Pick<Me, 'player'> },
    private readonly h: BossesHost
  ) {}

  /** (x, y, z) 刚放上了一个头：搭好了就叫出来 */
  summon(x: number, y: number, z: number): Wither | null {
    const { terrain, entities, scripts } = this.me
    if (this.h.difficulty() === 'peaceful' || y < (terrain.info?.minY ?? -64)) return null
    const look = (a: number, b: number, c: number) => NAME_BY_BLOCK[BLOCK_OF[terrain.getBlock(a, b, c) ?? 0]]
    const s = witherAt(look, x, y, z, (n) => inTag(n, 'minecraft:wither_summon_base_blocks'))
    if (!s || (scripts?.listens('witherSummon') && scripts.emit('witherSummon', { ...s.pos }).cancelled)) return null
    for (const [a, b, c] of s.cells) {
      const was = terrain.getBlock(a, b, c)
      if (!was) continue
      terrain.updateBlock(a, b, c, BlockType.air)
      broke(a, b, c, was)
    }
    const w = createMob('wither', s.pos.x, s.pos.y, s.pos.z, s.yaw) as Wither
    w.arrive()
    entities.adopt(w)
    return w
  }

  /** 死在凋灵手里的：原地开一朵凋灵玫瑰，种不下、关了 mobGriefing 就掉一朵 */
  grave = (at: Vec3): void => {
    const { terrain, drops } = this.me
    const [x, y, z] = [Math.floor(at.x), Math.floor(at.y), Math.floor(at.z)]
    const rose = parseState('minecraft:wither_rose')!
    if (this.h.griefing() && terrain.getBlock(x, y, z) === BlockType.air && survives(terrain.placeWorld, x, y, z, rose)) terrain.updateBlock(x, y, z, rose)
    else drops.push(popResource(x, y, z, { item: 'minecraft:wither_rose', count: 1 }))
  }
  /** 到处都听得见（原版 globalLevelEvent） */
  boom = (id: string): void => sound(id, this.me.leader.player.pos, 1, 1, 'hostile', true)

  /** 三个头都冒烟；护甲亮着、刚叫出来的时候还冒药水那样的颜色 */
  tick(): void {
    const r = (k: number) => (Math.random() - 0.5) * 2 * k
    for (const w of this.withers) {
      for (const i of [0, 1, 2]) {
        const h = w.headPos(i)
        if (Math.random() < 0.3) this.h.puff(h.x + r(0.3), h.y + r(0.3), h.z + r(0.3))
        if (w.shielded && w.invul <= 0 && Math.random() < 0.25) this.h.swirl(h.x + r(0.3), h.y + r(0.3), h.z + r(0.3), 0xb2b280)
        if (w.invul > 0) this.h.swirl(w.pos.x + r(1), w.pos.y + Math.random() * 3.3, w.pos.z + r(1), 0xb2b2e6)
      }
    }
  }

  // ---------------------------------------------------------------- 血条

  private get withers(): Wither[] {
    const p = this.me.leader.player.pos
    return this.me.entities.mobs.filter((m): m is Wither => m instanceof Wither && !m.removed && Math.hypot(m.pos.x - p.x, m.pos.z - p.z) <= SEEN)
  }
  /** v43：在别人家做客：主人那边说有哪几条就是哪几条（net/mirror.ts） */
  shown: BossBar[] | null = null
  get bars(): BossBar[] {
    if (this.shown) return this.shown
    const k = this.h.dragon()
    return [...(k === null ? [] : [{ id: 'dragon', text: '末影龙', progress: k, color: 'pink' as const }]), ...this.withers.map((w) => ({ id: idOf(w), text: '凋灵', progress: w.progress, color: 'purple' as const })), ...this.extra.values()]
  }
  /** 附近有凋灵：天色发暗（原版 darkenScreen） */
  get gloomy(): boolean {
    return this.withers.length > 0
  }
}
const ids = new WeakMap<Mob, string>()
let count = 0
const idOf = (m: Mob): string => ids.get(m) ?? (ids.set(m, `wither${count++}`), ids.get(m)!)
