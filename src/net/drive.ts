import type { Person } from '../control/person'
import type { Steered } from '../control/helm'
import type { MoveInput } from '../control/movement'
import type { Vec3 } from '../control/physics'
import { Boat, type BoatWorld } from '../entity/boat'
import { Camel } from '../entity/camel'
import { Horse } from '../entity/horse'
import { isLured, isMount, type Steed } from '../entity/mount'
import { Critter } from '../entity/critter'
import type { Dice } from '../entity/goals'
import { Mob, type MobWorld } from '../entity/mob'
import { sitting, type Vehicle } from '../entity/vehicle'
import type { LivingWorld } from '../player/living'
import { ears } from '../sound/bus'
import { places } from './looks'
import { OWN_SOUND } from './messages'
import { Shell } from './shell'

/**
 * 自己开着的船、骑着的马先走一步（v48，客人这边）；和两条腿一样，见 ahead.ts。
 *
 * 船怎么漂、马怎么跑，用的就是主人那边的 Boat.tick、Horse.tick，一行都没有另写。要做的是这几件：
 *   看见什么   方块用重走那一步时的样子；别的生物、船只看位置，推不动它们；碎了、掉东西是主人的事
 *   掷骰子     马一路上要掷好几次（甩尾巴、叫一声），全是和走路无关的：这边一次都掷不中，等主人说
 *   记住       主人说的样子（keep），重走之前放回去（restore）
 */
export class Drive {
  private readonly shell = new Shell()
  private readonly field: MobWorld
  /** 这次对账以后动过的：主人说的时候是什么样 */
  private kept = new Map<object, Snap>()

  constructor(
    private readonly me: Person,
    private readonly world: LivingWorld,
    /** 船压碎了睡莲 */
    private readonly crush: (x: number, y: number, z: number) => void
  ) {
    // 骑着的马只看脚下的地：别的都不用
    const none: Omit<MobWorld, keyof LivingWorld> = { player: null, setBlock: () => {}, drop: () => {}, random: () => 1 - 1e-9, adultNear: () => null, grass: { tall: 0, dirt: 0 } }
    this.field = Object.assign(Object.create(world) as LivingWorld, none)
  }

  // ---------------------------------------------------------------- 走一步

  /** 脚下的身子走完以后：按着什么、它动一下、人跟着坐过去。和主人那边 Person.move → 世界 → sit 的顺序一样 */
  step(keys: MoveInput, aloud: boolean): void {
    const { vehicles } = this.me
    vehicles.steer(keys)
    const v = vehicles.driving
    if (!v) return
    const { hear } = ears
    ears.hear = aloud && hear ? (s) => OWN_SOUND.test(s.id) && hear(s) : null
    if (v instanceof Boat) this.me.entities.fleet.stroke(v, this.view)
    else this.gallop(v, aloud)
    ears.hear = hear
    vehicles.sit()
  }

  private readonly view = (w: BoatWorld): BoatWorld => ({
    ...w,
    shape: this.world.shape,
    block: this.world.block,
    // 推过去的只是影子：它们真的在哪，主人说了算
    bodies: (r) => w.bodies(r).map((b) => ({ ...b, velocity: { ...b.velocity } })),
    crush: this.crush,
    broken: () => {},
    board: () => false,
    eject: (b) => b.riders.includes(this.me.player) && this.me.vehicles.leave()
  })

  private gallop(h: Steed, aloud: boolean): void {
    const dice = h instanceof Critter ? { dice: h.dice } : {}
    const real = { vitals: h.vitals, noise: h.body.noise }
    const v = this.shell
    const { effects, fireTicks, fireImmuneTicks, fireImmune, onFlinch, safeFall, fallScale, fell, maxAir } = real.vitals
    v.fallDistance = real.vitals.fallDistance
    Object.assign(v, { effects, fireTicks, fireImmuneTicks, fireImmune, onFlinch, safeFall, fallScale, fell, maxAir, air: maxAir, isPlayer: false })
    Object.assign(h, { vitals: v }, h instanceof Critter && { dice: NEVER })
    if (!aloud) h.body.noise = null
    h.tick(this.field)
    h.body.noise = real.noise
    real.vitals.fallDistance = v.fallDistance
    Object.assign(h, { vitals: real.vitals }, dice)
  }

  // ---------------------------------------------------------------- 自己先坐上去

  /** 右键它能不能自己先坐上去：空着的船、驯服了又装了鞍的马。坐后面、没驯服的等主人说 */
  boards(o: object | null): o is Steered {
    const { me } = this
    if (o instanceof Boat) return !o.removed && !me.sneaking && o.room && !o.riders.length
    return isMount(o) && o.ready({ item: me.held?.item ?? null, off: me.inventory.offhand?.item ?? null, sneaking: me.sneaking })
  }
  /** 坐上去。它现在有多快主人没说过，照它上一刻挪了多少算；差一点点，下一次对账就好了 */
  board(v: Steered): void {
    if (v.removed || v.riders.length) return
    this.keep(v)
    const { pos, prevPos } = v instanceof Boat ? v : v.body
    const speed = { x: pos.x - prevPos.x, y: pos.y - prevPos.y, z: pos.z - prevPos.z }
    if (v instanceof Boat) Object.assign(v, { velocity: speed, spin: 0, sunk: 0, lastYd: speed.y, onGround: speed.y === 0 })
    else {
      v.body.velocity = { ...speed, y: speed.y || RESTING }
      v.body.onGround = speed.y === 0
      if (v instanceof Horse) Object.assign(v, { standing: false, standFor: 0, spring: 0, springing: false, leaping: false, eating: false })
      else if (isLured(v)) v.boosting = false
      else if (v instanceof Camel) Object.assign(v, { spring: 0 })
    }
    this.me.vehicles.ride(v, true)
  }

  // ---------------------------------------------------------------- 记住、放回去

  /** 主人刚说完：开着的那一样现在是什么样（v49：手上没拿杆子的也记着，说不定下一步就拿了） */
  mark(): void {
    this.kept.clear()
    const v = this.me.vehicles.wheel
    if (v) this.keep(v)
  }
  private keep(o: object): void {
    if (!this.kept.has(o)) this.kept.set(o, snap(o))
  }
  /** 回到主人上一次说的样子 */
  restore(): void {
    for (const [o, s] of this.kept) put(o, s)
  }
  forget(): void {
    this.kept.clear()
    this.last.clear()
  }

  /** 主人说的装好了：每一样上面坐着谁，照着排一遍。人在前面（先上来的先坐），生物在后面 */
  seats(): void {
    const { realm } = this.me
    const { fleet, mobs } = realm.entities
    const on = new Map<Vehicle, object[]>()
    const add = (v: Vehicle | null, who: object) => v && void (on.get(v) ?? on.set(v, []).get(v)!).push(who)
    const people = realm.everyone.filter((p) => p.vehicles.riding)
    for (const p of people.sort((a, b) => (places.get(a) ?? 0) - (places.get(b) ?? 0))) add(p.vehicles.riding, p.player)
    for (const m of mobs) add(m.riding, m)
    for (const c of fleet.carts) c.rider = on.get(c)?.[0] ?? null
    for (const v of [...fleet.boats, ...mobs.filter(isMount)] as Steered[]) v.riders.splice(0, v.riders.length, ...(on.get(v) ?? []))
    // 坐在后面的，船转了头也跟着转
    const { vehicles } = this.me
    const v = vehicles.riding
    if (v instanceof Boat && !vehicles.driving) vehicles.swing(v.yaw - v.prevYaw)
  }

  /** 和我坐一条船（v50：一头骆驼）的：我的船比主人说的先走了一段，他们也得跟过来，不然就落在水里了 */
  carry(): void {
    const v = this.me.vehicles.driving
    const last = this.last
    this.last = new Map()
    if (!(v instanceof Boat || v instanceof Camel)) return
    for (const p of this.me.realm.everyone) if (p !== this.me && p.vehicles.riding === v) this.tow(v, p.player, p.player, sitting('player'), last)
    for (const m of this.me.entities.fleet.mobsOn(v)) this.tow(v, m, m.body, sitting(m.kind, m.scale), last, m.loves)
  }
  private last = new Map<object, Vec3>()
  private tow(v: Boat | Camel, who: Mob | Person['player'], body: { pos: Vec3; prevPos: Vec3 }, sink: number, last: Map<object, Vec3>, animal = false): void {
    if (!this.kept.has(body)) this.kept.set(body, { pos: { ...body.pos }, prevPos: { ...body.prevPos } })
    const at = v instanceof Boat ? v.seat(sink, who, animal) : v.seat(sink, who)
    body.prevPos = last.get(who) ?? { ...at }
    body.pos = at
    this.last.set(who, { ...at })
  }
}

/** 站着不动的马，速度里也有这么一点往下的（每一刻的重力，被地面挡住了又来） */
const RESTING = -0.0784000015258789
/** 一次都掷不中 */
const NEVER: Dice = { nextInt: (n: number) => n - 1, nextDouble: () => 1 - 1e-9, nextFloat: () => 1 - 1e-7, nextBoolean: () => false }

type Snap = Record<string, unknown>
/** 谁坐在上面另外算；箱子里的东西、声音走多远不归这里管；血、效果是主人的事，只有摔了多远要记（v49） */
const SKIP = new Set(['riders', 'riding', 'items', 'noise', 'stride', 'steps', 'vitals'])
const plain = (v: object): boolean => Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype
/** 自己先走会改掉的：一个个数、位置、速度；马的身子（和人的一样是 Player）也在里面 */
function snap(o: object): Snap {
  const out: Snap = {}
  for (const [k, v] of Object.entries(o)) {
    if (k === 'vitals') out[k] = { fallDistance: (v as Shell).fallDistance }
    if (SKIP.has(k) || typeof v === 'function') continue
    if (v === null || typeof v !== 'object') out[k] = v
    else if (plain(v)) out[k] = Array.isArray(v) ? [...v] : { ...v }
    else if (k === 'body') out[k] = snap(v)
  }
  return out
}
function put(o: object, s: Snap): void {
  const to = o as Record<string, unknown>
  for (const [k, v] of Object.entries(s)) {
    if (k === 'body' || k === 'vitals') put(to[k] as object, v as Snap)
    else to[k] = v !== null && typeof v === 'object' ? (Array.isArray(v) ? [...v] : { ...v }) : v
  }
}
