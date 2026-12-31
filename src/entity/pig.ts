import type { MoveInput } from '../control/movement'
import type { Vec3 } from '../control/physics'
import type { ItemStack } from '../items/items'
import type { Hand, Used } from './critter'
import { Mob, type MobSave, type MobWorld } from './mob'
import { heedsLure, type Lured, type Reins, saddleUp, seatOn, thud, trot, untrot } from './mount'

/** 猪（v49 起能骑，原版 Pig）：没人管的时候还是普通的动物，规矩在 mob.ts */
export class Pig extends Mob implements Lured {
  readonly lure = 'minecraft:carrot_on_a_stick'
  readonly riders: object[] = []
  readonly items: (ItemStack | null)[] = []
  reins: Reins | null = null
  saddle: ItemStack | null = null
  boosting = false
  boostTime = 0
  boostTotal = 0
  readonly seats = 1
  readonly thuds: Lured['thuds'] = new Map()

  constructor(...a: ConstructorParameters<typeof Mob>) {
    super(...a)
    this.vitals.fell = (far, n, soft) => thud(this, n, far, soft)
  }

  heeds(held: string | null, off: string | null): boolean {
    return heedsLure(this, held, off)
  }
  get driven(): boolean {
    return !!this.riders.length && !!this.saddle && !!this.reins && !this.dead
  }
  get pace0(): number {
    return this.movementSpeed * 0.225
  }
  ready({ item, sneaking, off = null }: Parameters<Lured['ready']>[0]): boolean {
    return this.heeds(item, off) && !this.riders.length && !sneaking
  }
  use(world: MobWorld, hand: Hand): Used | null {
    return saddleUp(this, hand) ?? (hand.item && this.likes(hand.item) && this.feed(world) ? { take: 1 } : null)
  }

  protected override ai(world: MobWorld, input: MoveInput): void {
    if (!this.driven) return super.ai(world, input)
    this.path = null
    trot(this, input)
  }
  protected override afterTick(world: MobWorld): void {
    super.afterTick(world)
    if (!this.driven) untrot(this)
  }

  get velocity(): Vec3 {
    return this.body.velocity
  }
  drop(who: object): void {
    const i = this.riders.indexOf(who)
    if (i >= 0) this.riders.splice(i, 1)
    if (!this.riders.length) this.reins = null
  }
  seat(attach: number): Vec3 {
    return seatOn(this.pos, 0.86875 * this.scale, attach)
  }

  override get belongings(): ItemStack[] {
    return this.saddle ? [this.saddle] : []
  }
  override toJSON(): MobSave {
    return { ...super.toJSON(), ...(this.saddle ? { saddled: true } : {}) }
  }
  protected override restore(s: MobSave): void {
    if (s.saddled) this.saddle = { item: 'minecraft:saddle', count: 1 }
  }
}
