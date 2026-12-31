import type { MoveInput } from '../control/movement'
import { Critter, CritterGoal, LookAround, Nearest, Watch } from '../entity/critter'
import { MOVE } from '../entity/goals'
import { Spit } from '../entity/llama'
import type { MobPlayer, MobSave, MobWorld } from '../entity/mob'
import { mobTarget } from '../entity/monster'
import { ThrownItem } from '../entity/thrown'
import { isMonsterKind } from '../entity/types'
import { inRain } from '../player/living'

/**
 * 雪傀儡（v51，原版 SnowGolem）：两块雪上面放一个南瓜就活了。血只有 4。
 *
 * 朝 10 格以内的怪物扔雪球，不疼，只把它们推开（烈焰人除外，一个 3 点）。走到哪，脚下铺一层雪。
 * 怕水怕雨，在热的地方（沙漠、恶地、热带草原、下界）一直掉血。剪刀剪一下，南瓜掉下来，露出脸。
 */
const HOT = /^minecraft:(badlands|basalt_deltas|crimson_forest|desert|eroded_badlands|nether_wastes|savanna|savanna_plateau|soul_sand_valley|warped_forest|windswept_savanna|wooded_badlands)$/

export class SnowGolem extends Critter {
  /** 没戴南瓜 */
  bare = false

  constructor(...a: ConstructorParameters<typeof Critter>) {
    super(...a)
    this.goals
      .add(1, new Spit(this, 1.25, 20, 10, (p) => this.toss(p)))
      .add(2, new Amble(this))
      .add(3, new Watch(this, 6))
      .add(4, new LookAround(this))
    this.targets.add(1, new Nearest(this, (r) => this.nearest(r, (m) => isMonsterKind(m.kind))))
  }
  override get persistent(): boolean {
    return true
  }
  override get loves(): boolean {
    return false
  }
  override get mood(): string {
    return 'snow_golem.ambient'
  }
  override xpReward(): number {
    return 0
  }

  private toss(p: MobPlayer): void {
    const { x, y, z } = this.pos
    const eye = y + this.body.body.eye - Math.fround(0.1)
    const [dx, dz] = [p.x - x, p.z - z]
    const dy = p.eyeY - 1.100000023841858 - eye
    const s = new ThrownItem('snowball', x, eye, z, mobTarget(this))
    s.shoot(dx, dy + Math.sqrt(dx * dx + dz * dz) * 0.20000000298023224, dz, 1.6, 12, this.world.random)
    this.world.hostile?.throwItem?.(s)
    this.noise.at('snow_golem.shoot', 1, 0.4 / (Math.random() * 0.4 + 0.8))
  }
  /** 剪一下：南瓜掉下来（原版 shear） */
  shear(world: MobWorld): boolean {
    if (this.dead || this.bare) return false
    this.bare = true
    this.noise.at('snow_golem.shear', 1)
    world.drop('minecraft:carved_pumpkin', this.pos.x, this.pos.y + this.body.body.eye, this.pos.z)
    return true
  }

  protected override think(_world: MobWorld, _input: MoveInput): void {}
  protected override afterTick(world: MobWorld): void {
    super.afterTick(world)
    if (this.dead) return
    const b = this.body
    if (b.inWater || inRain(b, world)) this.vitals.hurt('drown', 1)
    const biome = world.village?.biome(this.pos)
    if (biome && HOT.test(biome)) this.vitals.hurt('on_fire', 1)
    if (world.griefing === false) return
    // 四个脚印各铺一层雪
    for (let i = 0; i < 4; i++) world.settle?.(Math.floor(b.pos.x + ((i % 2) * 2 - 1) * 0.25), Math.floor(b.pos.y), Math.floor(b.pos.z + (((i >> 1) % 2) * 2 - 1) * 0.25))
  }

  override toJSON(): MobSave {
    return this.bare ? { ...super.toJSON(), bare: true } : super.toJSON()
  }
  protected override restore(s: MobSave): void {
    this.bare = !!s.bare
  }
}

/** 难得走两步（原版 WaterAvoidingRandomStrollGoal，躲水的那一半几乎不用） */
class Amble extends CritterGoal<SnowGolem> {
  readonly uses = MOVE
  canUse(): boolean {
    if (!this.chance(this.wait(120))) return false
    const to = this.m.roam(10, 7, true)
    return !!to && this.m.walkTo(to, 1)
  }
  override canContinue(): boolean {
    return this.m.moving
  }
  override stop(): void {
    this.m.halt()
  }
}

type Look = (x: number, y: number, z: number) => string
/** 南瓜放在这，底下是不是两块雪：是的话给出这几格和它站的地方 */
export function snowmanAt(name: Look, x: number, y: number, z: number): { cells: [number, number, number][]; at: [number, number, number] } | null {
  if (name(x, y - 1, z) !== 'minecraft:snow_block' || name(x, y - 2, z) !== 'minecraft:snow_block') return null
  return { cells: [[x, y, z], [x, y - 1, z], [x, y - 2, z]], at: [x + 0.5, y - 1.95, z + 0.5] }
}
