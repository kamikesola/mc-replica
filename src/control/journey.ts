import type { Dimension } from '../sky/formulas'
import type { PlayerSave } from '../save/store'
import type { Cell } from '../terrain/gateway'
import type { Vec3 } from './physics'
import type { Arrival, PortalArrival } from './travel'

/**
 * 一个人在去别的维度的路上（v47 从 Crossing 里分出来，每个人一份）。
 * 走到哪一步了：要走（leaving）→ 等那边开好（waiting）→ 找地方站出来（arrival）→ 到了，全都清掉
 */
export class Journey {
  /** 这一 tick 跑完就走 */
  leaving: { to: Dimension; how: Arrival } | null = null
  /** 这一 tick 跑完就从折跃门出去 */
  warping: { exit: Cell; exact: boolean; pearl: boolean } | null = null
  /** 那边的世界还在打开 */
  waiting = false
  /** 到了那边怎么出现；null 是没在路上 */
  arrival: Arrival | null = null
  destination: Dimension = 'overworld'
  /** 走之前在哪：路上存档的话存的是这个，读出来还在门口 */
  from: { dimension: Dimension; at: PlayerSave } | null = null
  /** 不是走传送门去的（命令、mod）：在这附近找地方站 */
  landNear: { x: number; z: number } | null = null
  gate: PortalArrival | null = null
  landed: { pos: Vec3; turn: number } | null = null
  momentum: Vec3 = { x: 0, y: 0, z: 0 }

  /** 正在路上，不能再去别处 */
  get busy(): boolean {
    return !!(this.leaving || this.arrival || this.waiting)
  }
  done(): void {
    this.arrival = this.gate = this.landed = this.from = null
    this.waiting = false
  }
}
