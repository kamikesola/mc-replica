import type { MobSave, MobWorld } from '../entity/mob'
import { Monster } from '../entity/monster'
import { BLOCK_OF, NAME_BY_BLOCK } from '../terrain/blocks'
import { NONE, PROFESSIONS, type VillagerType } from './professions'
import { dress, type VillagerSave } from './villager'

/**
 * 僵尸村民（v40，原版 ZombieVillager）：一切和僵尸一样，只是还记得自己当村民时的事（data）。
 * 给它虚弱，再喂一个金苹果，3 到 5 分钟变回来；旁边有床、铁栏杆会快一点。
 */
export class ZombieVillager extends Monster {
  data: VillagerSave = { type: 'plains', job: NONE, level: 1 }
  /** 还要多少 tick 治好；0 是没在治 */
  curing = 0
  /** 谁治的 */
  healer: string | null = null
  /** 还不知道自己是哪里人 */
  undressed = false

  get type_(): VillagerType {
    return this.data.type
  }
  get job(): string {
    return this.data.job
  }
  get level(): number {
    return this.data.level
  }
  /** 正在治的、做过买卖的不会自己消失 */
  override get persistent(): boolean {
    return super.persistent || this.curing > 0 || !!this.data.shop?.xp
  }
  override outfit(random: () => number): void {
    this.data.job = [...PROFESSIONS.keys()][Math.floor(random() * PROFESSIONS.size)]
  }

  /** 喂金苹果（得先有虚弱） */
  cure(who: string | null, random: () => number): boolean {
    if (this.dead || !this.vitals.effects.has('weakness')) return false
    this.healer = who
    this.curing = 3600 + Math.floor(random() * 2401)
    this.vitals.effects.delete('weakness')
    this.vitals.addEffect('strength', 0, this.curing)
    this.noise.at('zombie_villager.cure', 1 + random(), random() * 0.7 + 0.3)
    return true
  }
  protected override beforeAi(world: MobWorld): void {
    super.beforeAi(world)
    if (this.undressed) dress(this, world.village?.biome(this.pos))
    if (this.dead || this.curing <= 0) return
    this.curing -= this.speed(world)
    if (this.curing > 0) return
    this.curing = 0
    world.village?.turn(this, 'villager')
  }
  /** 一 tick 治多少（原版 getConversionProgress）：百分之一的机会看看周围，床、铁栏杆最多数 14 个，每个三成加 1 */
  private speed(world: MobWorld): number {
    let n = 1
    if (world.random() >= 0.01) return n
    let seen = 0
    const [x, y, z] = [Math.floor(this.pos.x), Math.floor(this.pos.y), Math.floor(this.pos.z)]
    for (let i = x - 4; i < x + 4 && seen < 14; i++)
      for (let j = y - 4; j < y + 4 && seen < 14; j++)
        for (let k = z - 4; k < z + 4 && seen < 14; k++)
          if (/^minecraft:(iron_bars|\w+_bed)$/.test(NAME_BY_BLOCK[BLOCK_OF[world.block(i, j, k)]])) {
            if (world.random() < 0.3) n++
            seen++
          }
    return n
  }

  override toJSON(): MobSave {
    return { ...super.toJSON(), villager: this.data, ...(this.curing > 0 && { curing: { left: this.curing, by: this.healer } }) }
  }
  protected override restore(s: MobSave): void {
    if (s.villager) this.data = s.villager
    this.curing = s.curing?.left ?? 0
    this.healer = s.curing?.by ?? null
  }
}
