import type { MoveInput } from '../control/movement'
import type { ItemStack } from '../items/items'
import { attributeValue } from '../items/enchant'
import { BLOCK_OF, NAME_BY_BLOCK } from '../terrain/blocks'
import { CritterGoal, dist2 } from './critter'
import { MOVE, type Dice } from './goals'
import type { Mob, MobSave, MobWorld } from './mob'
import { Ridden } from './ridden'

/**
 * 要驯服的（v51 从 horse.ts 里分出来）：马、驴、骡、羊驼。骆驼不用驯服，不在这里。
 *
 * 每一只跑多快、跳多高、多少血都不一样，生下来就定了；宝宝在爸妈中间，再随机偏一点。
 * 驯服：骑上去，过一会儿它抽签，抽得比脾气小就服了，不然把人甩下来，脾气加 5。喂东西也能加脾气。
 * 驴、骡、羊驼能背箱子。
 */

const f32 = Math.fround

export interface Stats {
  health: number
  speed: number
  jump: number
}
export const rollHealth = (d: Dice) => f32(15 + d.nextInt(8) + d.nextInt(9))
/** 最差、最好能有多少（宝宝不会超出去） */
const RANGE: Record<keyof Stats, [number, number]> = { health: [15, 30], speed: [f32(0.44999998807907104 * 0.25), f32((0.44999998807907104 + 0.3 * 3) * 0.25)], jump: [f32(0.4000000059604645), f32(0.4000000059604645 + 0.2 * 3)] }

/** 宝宝的一项（原版 createOffspringAttribute）：爸妈的平均，加上三个随机数的平均 × 爸妈差多少；出了界就弹回来 */
export function inherit(a: number, b: number, [lo, hi]: [number, number], d: Dice): number {
  const c = (v: number) => Math.min(Math.max(v, lo), hi)
  ;[a, b] = [c(a), c(b)]
  const spread = Math.abs(a - b) + 0.15 * (hi - lo) * 2
  const v = (a + b) / 2 + spread * ((d.nextDouble() + d.nextDouble() + d.nextDouble()) / 3 - 0.5)
  return v > hi ? hi - (v - hi) : v < lo ? lo + (lo - v) : v
}

/** 喂一口：回多少血、小的长大多少秒、加多少脾气、能不能让它求爱 */
export type Meal = [heal: number, grow: number, temper: number, love?: boolean]

export interface BroncoSave extends Stats {
  tame?: boolean
  owner?: string
  temper?: number
  /** 背着箱子：里面的格子 */
  chest?: (ItemStack | null)[]
  bred?: boolean
  eating?: boolean
}

export abstract class Bronco extends Ridden {
  tamed = false
  owner: string | null = null
  temper = 0
  /** 脾气抽签抽到多大 */
  readonly temperMax: number = 100
  stats: Stats
  chested = false
  protected bred = false
  /** 低头吃草 */
  eating = false
  private eatFor = 0
  /** 甩尾巴 */
  tailSwing = 0
  protected abstract readonly meals: Record<string, Meal>

  constructor(...a: ConstructorParameters<typeof Ridden>) {
    super(...a)
    const t = this.type.attributes!
    this.stats = { health: t.max_health, speed: t.movement_speed, jump: t.jump_strength }
  }

  // ---------------------------------------------------------------- 本事

  protected become(s: Stats): void {
    this.stats = s
    this.vitals.maxHealth = this.vitals.health = f32(s.health)
  }
  /** 改它跑多快、跳多高、多少血（给 mod 脚本） */
  retrain(s: Partial<Stats>): boolean {
    const ok = (v: number | undefined, hi: number) => v === undefined || (Number.isFinite(v) && v > 0 && v <= hi)
    if (!ok(s.speed, 2) || !ok(s.jump, 5) || !ok(s.health, 1024)) return false
    const { health } = this.vitals
    this.become({ ...this.stats, ...s })
    this.vitals.health = Math.min(health, this.vitals.maxHealth)
    return true
  }
  /** 宝宝的本事（原版 setOffspringAttributes） */
  protected raise(o: Bronco, baby: Bronco): void {
    const mix = (k: keyof Stats) => inherit(this.stats[k], o.stats[k], RANGE[k], this.dice)
    const health = mix('health')
    const jump = mix('jump')
    baby.become({ health, jump, speed: mix('speed') })
    baby.bred = true
  }
  /** 能不能生宝宝（原版 canParent）：驯服了、没人骑、没受伤 */
  protected get fit(): boolean {
    return !this.riders.length && !this.riding && this.tamed && !this.isBaby && this.vitals.health >= this.vitals.maxHealth && this.love > 0
  }
  override get movementSpeed(): number {
    return Math.max(0, attributeValue(this.vitals.effectMods, 'movement_speed', this.stats.speed))
  }

  // ---------------------------------------------------------------- 箱子、吃的

  abstract get canChest(): boolean
  /** 箱子有几格 */
  protected get room(): number {
    return 15
  }
  putChest(): void {
    this.chested = true
    this.items = Array<ItemStack | null>(this.room).fill(null)
    this.noise.at(`${this.kind === 'trader_llama' ? 'llama' : this.kind}.chest`, 1, 1 + (Math.random() - Math.random()) * 0.2)
  }
  override get belongings(): ItemStack[] {
    return [this.saddle, this.armor, ...(this.chested ? [{ item: 'minecraft:chest', count: 1 }] : []), ...this.items].filter((s) => s !== null)
  }

  /** 喂（原版 handleEating）；什么用都没有就不吃 */
  protected meal(item: string): boolean {
    const [heal, grow, temper, love] = this.meals[item]
    const v = this.vitals
    let ate = false
    if (love && this.tamed && this.age === 0 && this.love <= 0) {
      ate = true
      this.love = 600
      this.world.sparkle?.(this, 'heart', 7)
    }
    if (v.health < v.maxHealth) {
      v.heal(heal)
      ate = true
    }
    if (this.isBaby) {
      this.world.sparkle?.(this, 'happy', 1)
      this.ageUp(grow, false)
      ate = true
    }
    if (temper && (ate || !this.tamed) && this.temper < this.temperMax) {
      this.temper = Math.min(this.temperMax, this.temper + temper)
      ate = true
    }
    if (ate) {
      this.tailSwing = 1
      this.noise.at(`${this.kind === 'trader_llama' ? 'llama' : this.kind}.eat`, 1, 1 + (Math.random() - Math.random()) * 0.2)
    }
    return ate
  }

  // ---------------------------------------------------------------- 发脾气、认人

  /** 不高兴了 */
  abstract angry(): void
  /** 把背上的甩下去 */
  throwOff(): void {
    this.riders.length = 0
    this.angry()
    this.world.sparkle?.(this, 'smoke', 7)
  }
  /** 服了 */
  tameTo(who: string): void {
    this.tamed = true
    this.owner = who
    this.world?.sparkle?.(this, 'heart', 7)
  }

  // ---------------------------------------------------------------- 每 tick

  /** 这会儿自己不走 */
  protected get frozen(): boolean {
    return this.dead || this.eating
  }
  /** 小的跟着大的，羊驼排着队的时候不跟 */
  protected get clingy(): boolean {
    return this.bred && this.isBaby && !this.eating
  }
  protected override think(world: MobWorld, _input: MoveInput): void {
    const d = this.dice
    if (d.nextInt(200) === 0) this.tailSwing = 1
    if (d.nextInt(900) === 0 && !this.dead) this.vitals.heal(1)
    if (!this.eating && !this.riders.length && d.nextInt(300) === 0 && this.onGrass(world)) this.eating = true
    if (this.eating && ++this.eatFor > 50) {
      this.eatFor = 0
      this.eating = false
    }
    // 生出来的小马跟着大马
    if (this.clingy) {
      const mum = this.around(16).filter((m) => m instanceof Bronco && m.bred && !m.isBaby).sort((a, b) => dist2(a.pos, this.pos) - dist2(b.pos, this.pos))[0]
      if (mum && dist2(mum.pos, this.pos) > 4 && !this.moving) this.walkTo(mum.pos, 1)
    }
  }
  private onGrass(world: MobWorld): boolean {
    const { x, y, z } = this.pos
    return NAME_BY_BLOCK[BLOCK_OF[world.block(Math.floor(x), Math.floor(y) - 1, Math.floor(z))]] === 'minecraft:grass_block'
  }
  protected override afterTick(world: MobWorld): void {
    super.afterTick(world)
    if (this.tailSwing > 0 && ++this.tailSwing > 8) this.tailSwing = 0
  }
  /** 绳子绷紧了就别吃草了 */
  override pulled(d: number): void {
    if (d > 6 && this.eating) this.eating = false
  }

  // ---------------------------------------------------------------- 存档

  protected pack(): BroncoSave {
    const h: BroncoSave = { ...this.stats }
    if (this.tamed) h.tame = true
    if (this.owner !== null) h.owner = this.owner
    if (this.temper) h.temper = this.temper
    if (this.chested) h.chest = this.items
    if (this.bred) h.bred = true
    if (this.eating) h.eating = true
    return h
  }
  protected unpack(h: BroncoSave): void {
    this.become({ health: h.health, speed: h.speed, jump: h.jump })
    this.tamed = !!h.tame
    this.owner = h.owner ?? null
    this.temper = h.temper ?? 0
    if (h.chest) {
      this.chested = true
      this.items = h.chest
    }
    this.bred = !!h.bred
    this.eating = !!h.eating
  }
}
export const isBronco = (m: Mob): m is Bronco => m instanceof Bronco
export type { MobSave }

/** 没驯服的背上有人：乱跑，平均 50 tick 抽一次签（原版 RunAroundLikeCrazyGoal） */
export class Buck extends CritterGoal<Bronco> {
  readonly uses = MOVE
  constructor(
    m: Bronco,
    private readonly speed: number
  ) {
    super(m)
  }
  canUse(): boolean {
    if (this.m.tamed || !this.m.riders.length) return false
    const to = this.m.roam(5, 4, false)
    return !!to && this.m.walkTo(to, this.speed)
  }
  override canContinue(): boolean {
    return !this.m.tamed && this.m.moving && !!this.m.riders.length
  }
  override tick(): void {
    const { m } = this
    const d = m.dice
    if (m.tamed || d.nextInt(this.wait(50)) !== 0 || !m.riders.length) return
    if (d.nextInt(m.temperMax) < m.temper && m.world.mayTame?.(m) !== false) return m.tameTo(m.world.player?.id ?? 'player')
    m.temper = Math.min(m.temperMax, m.temper + 5)
    m.throwOff()
  }
}
