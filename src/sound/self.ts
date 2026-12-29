import type { ItemStack } from '../items/items'
import type Player from '../player'
import { sound, wobble } from './bus'
import { snapped, wore } from './things'

/**
 * 玩家自己的（v37）：疼、死、穿上脱下、升级。
 * 穿了什么、几级了都是每 tick 看一眼有没有变，所以不管是右键穿的、点格子穿的、发射器给穿的，都会响
 */

/** 哪种伤害是哪种叫法（原版 damage_type 的 effects） */
const HURT: Record<string, string> = { drown: '_drown', sweet_berry_bush: '_sweet_berry_bush', freeze: '_freeze' }
const BURN = /^(campfire|lava|fireball|unattributed_fireball|in_fire|hot_floor|on_fire)$/

export class SelfNoise {
  private worn: (string | null)[] | null = null
  private level: number | null = null
  private levelAt = -100
  private ticks = 0

  constructor(private readonly p: Player) {}

  cry(type: string, died: boolean): void {
    const id = died ? 'entity.player.death' : type === 'thorns' ? 'enchant.thorns.hit' : `entity.player.hurt${BURN.test(type) ? '_on_fire' : (HURT[type] ?? '')}`
    sound(id, this.p.pos, 1, wobble(0.2), 'players')
  }

  tick(armor: readonly (ItemStack | null)[], level: number): void {
    this.ticks++
    const now = armor.map((st) => st?.item ?? null)
    const { worn } = this
    if (worn) now.forEach((item, i) => item && item !== worn[i] && wore(item, this.p.pos))
    this.worn = now
    // 每 5 级响一声，5 秒里最多一次，等级越高越响（原版 giveExperienceLevels）
    if (this.level !== null && Math.floor(level / 5) > Math.floor(this.level / 5) && this.ticks - this.levelAt > 100) {
      this.levelAt = this.ticks
      sound('entity.player.levelup', this.p.pos, Math.min(1, level / 30) * 0.75, 1, 'players')
    }
    this.level = level
  }

  /** 盔甲用坏了：和刚才比少了哪件 */
  lost(before: readonly (ItemStack | null)[], after: readonly (ItemStack | null)[]): void {
    if (before.some((st, i) => st && !after[i])) snapped(this.p.pos)
  }

  /** 重新进来、换了维度：现在穿着的不算刚穿上 */
  forget(): void {
    this.worn = null
    this.level = null
  }
}
