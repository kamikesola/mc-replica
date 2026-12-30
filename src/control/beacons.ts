import { beaconTick, gifts, isPayment, within, type BeaconEntity, type BeaconWorld, type Gift } from '../beacon/beacon'
import { BeaconMenu } from '../items/beaconMenu'
import { soundAt } from '../sound/bus'
import { BLOCK_OF, NAME_BY_BLOCK } from '../terrain/blocks'
import type { Inventory } from '../items/inventory'
import type Ground from '../terrain/ground'
import type { Me } from './me'

/**
 * 信标和世界打交道的那一头（v41）：每 tick 看光柱、每 4 秒给效果，右键打开界面。规则在 beacon/beacon.ts。
 */
export interface BeaconsHost {
  readonly terrain: Ground
  /** 活着的人：信标给每一个走得够近的加效果 */
  readonly living: Pick<Me, 'player' | 'vitals' | 'scripts'>[]
}

export class Beacons {
  /** 打开界面（ui） */
  onOpen: ((m: BeaconMenu, x: number, y: number, z: number) => void) | null = null

  constructor(private readonly w: BeaconsHost) {}

  tick = (x: number, y: number, z: number, be: BeaconEntity): void => {
    const { terrain } = this.w
    if (!terrain.getChunk(x, z)?.light) return
    const w: BeaconWorld = {
      block: (a, b, c) => terrain.getBlock(a, b, c) ?? 0,
      name: (a, b, c) => NAME_BY_BLOCK[BLOCK_OF[terrain.getBlock(a, b, c) ?? 0]],
      minY: terrain.info?.minY ?? -64,
      height: terrain.info?.height ?? 384,
      top: (a, c) => (terrain.topNonAirY(a, c) ?? y) + 1,
      time: terrain.gameTick
    }
    const was = be.levels
    const news = beaconTick(be, x, y, z, w, () => {
      this.give(x, y, z, be, w.height)
      soundAt('block.beacon.ambient', x, y, z)
    })
    if (news === 'on') soundAt('block.beacon.activate', x, y, z)
    if (news === 'off') soundAt('block.beacon.deactivate', x, y, z)
    if (be.levels !== was) terrain.blockEntityChanged(x, y, z)
  }

  /** 给附近的每一个人加上效果 */
  private give(x: number, y: number, z: number, be: BeaconEntity, height: number): void {
    const all: Gift[] = gifts(be.levels, be.primary, be.secondary)
    if (all.length) for (const p of this.w.living) if (within({ x, y, z }, be.levels, height, p.player.pos, p.player.body.width, p.player.body.height)) this.bless(p, all, x, y, z, be)
  }
  private bless({ vitals, scripts }: BeaconsHost['living'][number], list: Gift[], x: number, y: number, z: number, be: BeaconEntity): void {
    if (scripts?.listens('beacon')) {
      const e = scripts.emit('beacon', { x, y, z, levels: be.levels, effects: list.map((g) => ({ id: `minecraft:${g.effect}`, amplifier: g.amplifier, seconds: g.ticks / 20 })) })
      if (e.cancelled) return
      list = e.effects.map((g) => ({ effect: String(g.id).replace('minecraft:', ''), amplifier: Math.trunc(Number(g.amplifier) || 0), ticks: Math.round(Number(g.seconds) * 20) || 0 })).filter((g) => g.ticks > 0)
    }
    for (const g of list) vitals.addEffect(g.effect, g.amplifier, g.ticks)
  }

  /** 这一格的信标；不是返回 null */
  at(x: number, y: number, z: number): BeaconEntity | null {
    const { terrain } = this.w
    const s = terrain.getBlock(x, y, z)
    if (s === null || NAME_BY_BLOCK[BLOCK_OF[s]] !== 'minecraft:beacon') return null
    const be = terrain.blockEntities.getOrCreate(x, y, z, 'minecraft:beacon')
    return be?.kind === 'beacon' ? be : null
  }
  /** mod 直接换，不用付钱 */
  set(x: number, y: number, z: number, primary: string | null, secondary: string | null): boolean {
    const be = this.at(x, y, z)
    if (!be) return false
    Object.assign(be, { primary, secondary })
    this.w.terrain.blockEntityChanged(x, y, z)
    return true
  }

  /** 右键。不是信标返回 false */
  use(x: number, y: number, z: number, inventory: Inventory, looks = true): boolean {
    const { terrain } = this.w
    const be = this.onOpen && this.at(x, y, z)
    if (!be) return false
    if (!looks) return true // 没有人坐在键盘前，打开了也没人看
    const menu = new BeaconMenu(be, inventory.slots, (_a, _b, paid) => {
      if (!isPayment(paid.item)) return false
      soundAt('block.beacon.power_select', x, y, z)
      queueMicrotask(() => terrain.blockEntityChanged(x, y, z))
      return true
    })
    this.onOpen!(menu, x, y, z)
    return true
  }
}
