import type { MoveInput } from '../control/movement'
import { NAME_BY_STATE } from '../terrain/blocks'
import { kindOf, once, oneOf, rest, seen, when, type Behavior, type Foe, type Sensor, type Tick } from './brain'
import { BrainMob } from './brainMob'
import { awayFrom, chase, followAdult, forgetIf, look, lookSometimes, melee, seconds, senseAdult, senseMobs, sensePlayer, startAttacking, stopAttacking, stroll, walk, walkTo, walkWhereLooking } from './brainParts'
import type { MobSave, MobWorld } from './mob'
import type { HostileWorld } from './monster'
import { nearestBlock } from './piglins'

/**
 * 疣猪兽和僵尸疣猪兽（v31，原版 Hoglin / Zoglin，1.21.4）。
 *
 * 疣猪兽：血 40，一头撞过来把人顶飞（伤害 3..8，往上抛）。看见玩家就打，不管穿什么。小的伤害 0.5，不顶人。
 *   怕诡异菌（种着的、盆里的）、传送门、重生锚：8 格内有就 10 秒不打人，躲着走。
 *   猪灵来打猎：自己人少于猪灵就跑，不然一起上。
 *   喂绯红菌能生小的（和猪牛羊一样）。离开下界 15 秒变成僵尸疣猪兽。
 * 僵尸疣猪兽：见谁打谁，只有苦力怕和同类不打。不怕火。
 *
 * 和原版对过（tests/fixtures/piglin31.json）。
 */

const f32 = Math.fround
const M = (s: string) => new Set(s.split(' ').map((x) => `minecraft:${x}`))
/** 原版方块标签 hoglin_repellents */
const SCARY = M('warped_fungus potted_warped_fungus nether_portal respawn_anchor')
export const HOGLIN_FOOD = 'minecraft:crimson_fungus'

/** 撞人的（原版 HoglinBase） */
export abstract class Rammer extends BrainMob {
  /** 撞的动作还剩几 tick（原版 attackAnimationRemainingTicks） */
  ram = 0

  /** 两成是小的 */
  override outfit(r: () => number): void {
    if (f32(r()) >= f32(0.2)) return
    this.age = this.loves ? -24000 : -1
    this.syncBody()
  }
  protected override beforeAi(world: MobWorld): void {
    super.beforeAi(world)
    if (this.ram > 0) this.ram--
  }
  /** 大的：一半 + 随机一半；小的就 0.5 */
  protected ramDamage(r: () => number): number {
    if (this.isBaby) return 0.5
    const d = f32(this.attackDamage())
    return Math.trunc(d) > 0 ? f32(d / 2) + Math.floor(r() * Math.trunc(d)) : d
  }
  override hit(world: MobWorld, f: Foe): boolean {
    this.swing()
    this.ram = 10
    this.noise.call(`${this.kind}.attack`) // v37
    if (!this.strike(world, world.hostile!, f, this.ramDamage(world.random))) return false
    if (!this.isBaby) this.toss(world, world.hostile!, f)
    return true
  }
  /** 顶飞（原版 throwTarget）：往外推，偏几度，再往上抛 */
  private toss(world: MobWorld, h: HostileWorld, f: Foe): void {
    const resist = f === 'player' ? (world.player?.knockbackResistance ?? 0) : (f.type.attributes?.knockback_resistance ?? 0)
    const k = (this.type.attributes!.attack_knockback ?? 0) - resist
    if (k <= 0) return
    const p = seen(world, f)!
    const r = world.random
    const turn = Math.floor(r() * 21) - 10
    const push = k * f32(f32(f32(r()) * 0.5) + f32(0.2))
    const [dx, dz] = [p.x - this.pos.x, p.z - this.pos.z]
    const l = Math.hypot(dx, dz)
    const [x, z] = l < 1e-5 ? [0, 0] : [(dx / l) * push, (dz / l) * push]
    // 原版 Vec3.yRot：转的是弧度，不是度
    const [c, s] = [f32(Math.cos(turn)), f32(Math.sin(turn))]
    const v = { x: x * c + z * s, y: k * f32(r()) * 0.5, z: z * c - x * s }
    if (f === 'player') h.push?.(v)
    else {
      f.body.velocity.x += v.x
      f.body.velocity.y += v.y
      f.body.velocity.z += v.z
    }
  }
}

// ---------------------------------------------------------------- 疣猪兽

export class Hoglin extends Rammer {
  /** 堡垒遗迹猪圈里养的（v32，原版 CannotBeHunted）：猪灵不打它 */
  cannotBeHunted = false
  /** 在外面待了多少 tick */
  away = 0
  immune = false

  constructor(...args: ConstructorParameters<typeof BrainMob>) {
    super(...args)
    this.brain
      .sense(senseMobs)
      .sense(sensePlayer)
      .sense(senseAdult)
      .sense(senseHoglin)
      .when('core', 0, [look(), walk()])
      .when('idle', 10, [
        pacify(),
        mate(),
        awayFrom('nearest_repellent', 1, 8, true),
        startAttacking<Hoglin>((t) => (t.brain.has('pacified') || t.brain.has('breed_target') ? undefined : t.brain.get('nearest_visible_targetable_player'))),
        when<BrainMob>((t) => !t.mob.isBaby, awayFrom('nearest_visible_adult_piglin', 0.4, 8, false)),
        lookSometimes(8, 30, 60),
        followAdult(5, 16, 0.6),
        wander()
      ])
      .when(
        'fight',
        10,
        [pacify(), mate(), chase(1), when<BrainMob>((t) => !t.mob.isBaby, melee(40)), when<BrainMob>((t) => t.mob.isBaby, melee(15)), stopAttacking<Hoglin>(), forgetIf<Hoglin>((t) => t.brain.has('breed_target'), 'attack_target')],
        'attack_target'
      )
      .when('avoid', 10, [awayFrom('avoid_target', 1.3, 15, false), wander(), lookSometimes(8, 30, 60), forgetIf<Hoglin>((t) => !t.mob.isBaby && !t.mob.outnumbered, 'avoid_target')], 'avoid_target')
  }

  override get movementSpeed(): number {
    return this.isBaby ? super.movementSpeed / 1.5 : super.movementSpeed
  }
  override xpReward(): number {
    return this.isBaby ? 3 : 5
  }
  /** 和平模式也在，只是不打人 */
  override get peaceable(): boolean {
    return true
  }
  override get loves(): boolean {
    return true
  }
  override likes(item: string | undefined): boolean {
    return item === HOGLIN_FOOD
  }
  /** 站着的地方：绯红菌岩最好，怕的东西旁边不去 */
  protected override walkValue(world: MobWorld, x: number, y: number, z: number): number {
    const p = this.brain.get('nearest_repellent')
    if (p && (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2 < 64) return -1
    return NAME_BY_STATE[world.block(x, y - 1, z)] === 'minecraft:crimson_nylium' ? 10 : 0
  }

  protected override ai(world: MobWorld, input: MoveInput): void {
    super.ai(world, input)
    this.away = world.piglinSafe === false && !this.immune ? this.away + 1 : 0
    if (this.away > 300) this.turnInto('zoglin')
  }
  get shaking(): boolean {
    return this.away > 0
  }
  override stay(): void {
    super.stay()
    this.away = 0
  }
  protected override decide(): void {
    if (this.brain.choose(['fight', 'avoid', 'idle'])) this.noise.call(this.mood) // v37
    this.aggressive = this.brain.has('attack_target')
  }
  /** v37（原版 HoglinAi.getSoundForActivity） */
  override get mood(): string {
    const { activity } = this.brain
    if (activity === 'avoid' || this.shaking) return 'hoglin.retreat'
    return `hoglin.${activity === 'fight' ? 'angry' : this.brain.has('nearest_repellent') ? 'retreat' : 'ambient'}`
  }

  /** 看得见的猪灵比疣猪兽多（算上自己）；小的不算这个 */
  get outnumbered(): boolean {
    return !this.isBaby && (this.brain.get('visible_adult_piglin_count') ?? 0) > (this.brain.get('visible_adult_hoglin_count') ?? 0) + 1
  }
  private get kin(): Hoglin[] {
    return (this.brain.get('nearest_visible_adult_hoglins') ?? []) as Hoglin[]
  }
  private runFrom(world: MobWorld, f: Foe): void {
    this.brain.forget('attack_target', 'walk_target')
    this.brain.set('avoid_target', f, seconds(world.random, 5, 20))
  }
  runFromNearest(world: MobWorld, f: Foe): void {
    const a = this.nearer(world, this.brain.get('avoid_target'), f)
    this.runFrom(world, this.nearer(world, this.brain.get('attack_target'), a))
  }
  private aimAt(f: Foe): void {
    this.brain.forget('cant_reach_walk_target_since', 'breed_target')
    this.brain.set('attack_target', f, 200)
  }
  /** 喊同伴：都来打（近的优先） */
  private callUp(world: MobWorld, f: Foe): void {
    for (const o of this.kin) if (!o.brain.has('pacified')) o.aimAt(o.nearer(world, o.brain.get('attack_target'), f))
  }

  override hit(world: MobWorld, f: Foe): boolean {
    // 原版先看要不要跑、喊同伴，再打（HoglinAi.onHitTarget）
    if (!this.isBaby) {
      if (kindOf(f) === 'piglin' && this.outnumbered) {
        this.runFrom(world, f)
        for (const o of this.kin) o.runFromNearest(world, f)
      } else this.callUp(world, f)
    }
    return super.hit(world, f)
  }
  protected override attackedBy(world: MobWorld, by: Foe): void {
    const b = this.brain
    b.forget('pacified', 'breed_target')
    if (this.isBaby) return this.runFromNearest(world, by)
    if ((b.activity === 'avoid' && kindOf(by) === 'piglin') || kindOf(by) === 'hoglin' || !this.canTarget(world, by, { combat: true, sight: true })) return
    const now = b.get('attack_target')
    if (now && this.dist2To(seen(world, by)!) > this.dist2To(seen(world, now)!) + 16) return
    this.aimAt(by)
    this.callUp(world, by)
  }

  override toJSON(): MobSave {
    const out = super.toJSON()
    if (this.away) out.away = this.away
    if (this.immune) out.immune = true
    if (this.cannotBeHunted) out.cannotBeHunted = true
    return out
  }
  protected override restore(s: MobSave): void {
    this.away = s.away ?? 0
    this.immune = s.immune ?? false
    this.cannotBeHunted = s.cannotBeHunted ?? false
  }
}

const senseHoglin: Sensor<Hoglin> = ({ mob, brain: b, world }) => {
  b.set('nearest_repellent', nearestBlock(world, mob.pos, (s) => SCARY.has(NAME_BY_STATE[s])))
  let piglin: BrainMob | undefined
  let n = 0
  const kin: BrainMob[] = []
  for (const f of b.get('visible_mobs')?.all() ?? []) {
    if (f === 'player' || f.isBaby) continue
    if (f.kind === 'piglin') {
      n++
      piglin ??= f as BrainMob
    } else if (f.kind === 'hoglin') kin.push(f as BrainMob)
  }
  b.set('nearest_visible_adult_piglin', piglin)
  b.set('nearest_visible_adult_hoglins', kin)
  b.set('visible_adult_piglin_count', n)
  b.set('visible_adult_hoglin_count', kin.length)
}

/** 旁边有怕的东西：10 秒不打人（BecomePassiveIfMemoryPresent） */
const pacify = (): Behavior<BrainMob> =>
  once((t) => {
    if (t.brain.has('pacified') || !t.brain.has('nearest_repellent')) return false
    t.brain.set('pacified', true, 200)
    t.brain.forget('attack_target')
    return true
  })
const wander = (): Behavior<BrainMob> =>
  oneOf([
    [stroll(0.4), 2],
    [walkWhereLooking(0.4, 3), 2],
    [rest(30, 60), 1]
  ])
/** 吃了绯红菌：找个对象凑过去，60..109 tick 以后生（AnimalMakeLove） */
function mate(): Behavior<Hoglin> {
  let when = 0
  return {
    running: false,
    start(t: Tick<Hoglin>) {
      const m = t.mob
      if (m.love <= 0 || t.brain.has('breed_target')) return false
      const o = t.world.love?.mate(m) as Hoglin | null | undefined
      if (!o) return false
      t.brain.set('breed_target', o)
      o.brain.set('breed_target', m)
      when = t.now + 60 + Math.floor(t.random() * 50)
      return (this.running = true)
    },
    tick(t: Tick<Hoglin>) {
      const o = t.brain.get('breed_target') as Hoglin | undefined
      if (!o || o.dead || o.removed || o.love <= 0 || t.mob.love <= 0 || t.now > when) return this.stop(t)
      t.brain.set('look_target', { foe: o })
      walkTo(t, { foe: o }, 0.6, 2)
      if (t.now >= when && t.mob.within(t.world, o, 3)) {
        t.world.love!.breed(t.mob, o)
        o.brain.forget('breed_target')
        this.stop(t)
      }
    },
    stop(t: Tick<Hoglin>) {
      this.running = false
      t.brain.forget('breed_target', 'walk_target', 'look_target')
    }
  }
}

// ---------------------------------------------------------------- 僵尸疣猪兽

export class Zoglin extends Rammer {
  constructor(...args: ConstructorParameters<typeof BrainMob>) {
    super(...args)
    this.brain
      .sense(senseMobs)
      .sense(sensePlayer)
      .when('core', 0, [look(), walk()])
      .when('idle', 10, [startAttacking<Zoglin>((t) => t.brain.get('visible_mobs')?.find((f) => t.mob.hates(t.world, f))), lookSometimes(8, 30, 60), wander()])
      .when('fight', 10, [chase(1), when<BrainMob>((t) => !t.mob.isBaby, melee(40)), when<BrainMob>((t) => t.mob.isBaby, melee(15)), stopAttacking<Zoglin>()], 'attack_target')
  }
  override get movementSpeed(): number {
    return this.isBaby ? super.movementSpeed / 1.5 : super.movementSpeed
  }
  override xpReward(): number {
    return 5
  }
  protected override decide(): void {
    if (this.brain.choose(['fight', 'idle']) && this.brain.activity === 'fight') this.noise.call('zoglin.angry')
    this.aggressive = this.brain.has('attack_target')
  }
  override get mood(): string {
    return `zoglin.${this.aggressive ? 'angry' : 'ambient'}`
  }
  hates(world: MobWorld, f: Foe): boolean {
    return !/^(zoglin|creeper)$/.test(kindOf(f)) && this.canTarget(world, f, { combat: true, sight: true })
  }
  protected override attackedBy(world: MobWorld, by: Foe): void {
    // 多远、看不看得见都还手
    const p = seen(world, by)
    if (!p?.alive || p.targetable === false) return
    const now = this.brain.get('attack_target')
    if (now && this.dist2To(p) > this.dist2To(seen(world, now)!) + 16) return
    this.brain.forget('cant_reach_walk_target_since')
    this.brain.set('attack_target', by, 200)
  }
}
