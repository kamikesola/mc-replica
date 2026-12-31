import type { Vec3 } from '../control/physics'
import type { ItemStack } from '../items/items'
import { Critter } from './critter'
import { type Mount, type Reins, thud, type Thud } from './mount'

/**
 * 装上鞍就听人的（v50 从 horse.ts 里分出来，原版 AbstractHorse）：马、驴、骡、骆驼。
 * 蹲着右键打开它背的东西；骑着按住跳跃键攒力气；从高处摔下来，背上的人和它疼得一样多。
 */
export abstract class Ridden extends Critter implements Mount {
  saddle: ItemStack | null = null
  armor: ItemStack | null = null
  items: (ItemStack | null)[] = []
  readonly riders: object[] = []
  readonly seats: number = 1
  readonly thuds = new Map<object, Thud>()
  reins: Reins | null = null
  /** 松开跳跃键攒下来的力气，这一 tick 用掉 */
  protected spring = 0

  constructor(...a: ConstructorParameters<typeof Critter>) {
    super(...a)
    this.vitals.fallScale = 0.5
    this.vitals.fell = (far, n, soft) => {
      if (far > 1 && this.landing) this.noise.at(this.landing, 0.4)
      thud(this, n, far, soft, true)
    }
  }

  /** 认了人的（骆驼不用驯服） */
  abstract readonly tamed: boolean
  get canSaddle(): boolean {
    return !this.dead && !this.isBaby && this.tamed
  }
  protected readonly landing: string | null = 'horse.land'
  protected readonly saddleNoise: string = 'horse.saddle'
  putSaddle(st: ItemStack | null): void {
    if (st && !this.saddle && this.ticks > 20) this.noise.at(this.saddleNoise, 0.5)
    this.saddle = st
  }
  putArmor(_st: ItemStack | null): void {}
  /** 这样东西能不能穿在身上：马铠、羊驼背上的地毯 */
  wears(_item: string): boolean {
    return false
  }
  override get belongings(): ItemStack[] {
    return this.saddle ? [this.saddle] : []
  }

  /** 装了鞍就听，不管手上拿着什么 */
  heeds(): boolean {
    return !!this.saddle && !this.dead
  }
  /** 有人骑着、装了鞍：听他的 */
  get driven(): boolean {
    return !!this.riders.length && !!this.saddle && !!this.reins && !this.dead
  }
  override get idle(): boolean {
    return this.driven
  }
  abstract ready(hand: Parameters<Mount['ready']>[0]): boolean

  /** 这会儿跳不跳得动；还要歇几 tick 才能再跳（骆驼冲刺完） */
  get springy(): boolean {
    return !!this.saddle && this.driven
  }
  get cooling(): number {
    return 0
  }
  /** 松开跳跃键：n 是攒了多少（0..100） */
  jump(n: number): void {
    if (this.saddle) this.spring = n >= 90 ? 1 : Math.fround(0.4 + (0.4 * Math.max(0, n)) / 90)
  }
  /** 起跳的声音（原版 handleStartJump） */
  jumped(): void {
    this.noise.at(`${this.kind}.jump`, 0.4)
  }

  get velocity(): Vec3 {
    return this.body.velocity
  }
  drop(who: object): void {
    const i = this.riders.indexOf(who)
    if (i >= 0) this.riders.splice(i, 1)
    if (!i || !this.riders.length) this.reins = null
  }
  abstract seat(attach: number, who?: object): Vec3
}

