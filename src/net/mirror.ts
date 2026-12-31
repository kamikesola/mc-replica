import type { Person } from '../control/person'
import { Person as PersonClass } from '../control/person'
import { lookAround } from '../control/nearby'
import type { Realm } from '../control/realm'
import { Arrow } from '../entity/arrow'
import { createMob } from '../entity/bestiary'
import { Camel } from '../entity/camel'
import { Boat } from '../entity/boat'
import { Minecart } from '../entity/cart'
import { Crystal } from '../entity/dragon/crystal'
import { Dragon } from '../entity/dragon/dragon'
import { EnderEye } from '../entity/enderEye'
import { FallingBlock } from '../entity/fallingBlock'
import { FishingHook } from '../entity/fishing'
import { ItemFrame } from '../entity/itemFrame'
import type { Mob } from '../entity/mob'
import { ExperienceOrb } from '../entity/orb'
import { Rocket } from '../entity/rocket'
import { ShulkerBullet } from '../entity/shulker'
import { Slime } from '../entity/slime'
import { EffectCloud } from '../entity/splash'
import { ThrownItem } from '../entity/thrown'
import { PrimedTnt } from '../entity/tnt'
import { Trident } from '../entity/trident'
import type { MobKind } from '../entity/types'
import { ItemEntity } from '../items/entities'
import { ears } from '../sound/bus'
import type { Vec3 } from '../control/physics'
import type { WorldInfo } from '../terrain/worker/protocol'
import { Ahead } from './ahead'
import { decode, encode } from './codec'
import type { Thing } from './looks'
import { type Beat, Cushion, type FromGuest, type FromHost, type Link, sameness, type Welcome } from './messages'
import { Shadow } from './watch'

/** 攒着的多过这么多就快走几刻追上去 */
const BEHIND = 3

/** 除了生物和人，每一类东西是哪个类。不走构造函数：它的字段全是主人说的 */
const CLASSES: Partial<Record<Thing, { prototype: object }>> = {
  drop: ItemEntity, orb: ExperienceOrb, tnt: PrimedTnt, falling: FallingBlock, arrow: Arrow, trident: Trident, thrown: ThrownItem, bullet: ShulkerBullet,
  cloud: EffectCloud, eye: EnderEye, cart: Minecart, boat: Boat, rocket: Rocket, crystal: Crystal, hook: FishingHook
}

/** 多久没有一点声音就当断了（毫秒）；主人没话说的时候每 3 秒也会说一声还在 */
const QUIET = 20000

/** 自己的这几样听自己的，不等主人说：手上是第几格马上就换，等一圈回来就慢了；v46：正在用什么、挖到哪、自己的样子 */
export const MINE = /^(slot|held|sneaking|name|hands\.using|work\.mining|attackTicker|figure\..+)$/

/**
 * 在别人家做客（v43，客人这边）：realm 里的东西不自己动，主人说什么样就什么样；键盘鼠标说给主人听。
 *
 * 画面、声音、界面照旧看 realm，不知道自己是在做客：主人说来了一只牛，realm.entities.mobs 里就多一只牛。
 * 地不用主人发：同一个种子两边生成的一样，只问改过哪些格子（Ground.guestOf、receive）。
 */
export class Mirror {
  private shadow: Shadow | null = null
  private own: Shadow | null = null
  /** 收到了还没走的 */
  private queue: Beat[] = []
  /** 自己先走一步（v46） */
  readonly ahead: Ahead
  /** 这一刻没等到主人的话：别的东西先停着 */
  late = false
  private readonly cushion = new Cushion()
  private readonly asking = new Map<string, () => void>()
  private asked: number[] = []
  private dropped: number[] = []
  /** 换了一次世界，前面还没回答的都不算了 */
  private opening = false
  /** 一共收到多少字节（F3 用） */
  received = 0
  paused = false
  private heard = 0
  private spoke = 0

  /** 主人让进了：按这个种子、这个维度开世界 */
  onOpen: ((seed: string, settings: string) => Promise<WorldInfo>) | null = null
  /** you：是自己在换维度 */
  onPaused: ((paused: boolean, you: boolean) => void) | null = null
  /** 不让进、断了 */
  onEnd: ((why: string) => void) | null = null

  constructor(
    private readonly realm: Realm,
    private readonly link: Link,
    readonly name: string
  ) {
    link.onMessage = (bytes) => {
      this.received += bytes.length
      this.heard = Date.now()
      this.hear(decode(bytes) as FromHost)
    }
    link.onClose = () => this.end('和主人断开了')
    realm.visit = this
    realm.dragons.shown = { list: [], crystals: [], bar: null }
    const me = realm.leader
    Object.defineProperties(me, { id: { value: name }, name: { value: name } })
    me.spawned = false
    this.ahead = new Ahead(me, (o) => this.shadow?.idOf(o) ?? 0)
    me.trySpawn = () => {
      // 还没站出来的时候每一帧都会来问，不用每一帧都说
      if (this.queue.length || Date.now() - this.spoke >= 50) this.tick()
      return me.spawned
    }
    realm.terrain.onUnload = (cx, cz) => void this.dropped.push(cx, cz)
    realm.terrain.guestOf = (cx, cz) =>
      new Promise((done) => {
        this.asking.set(`${cx},${cz}`, done)
        this.asked.push(cx, cz)
      })
  }

  private say(m: FromGuest): void {
    this.link.send(encode(m))
  }
  /** 敲门。packs：地形那边有哪些数据包，两边得一样 */
  knock(packs: WorldInfo['packs'], key?: string): void {
    this.heard = Date.now()
    this.say({ t: 'hello', same: sameness(packs), name: this.name, ...(key ? { key } : {}) })
  }
  chat(text: string): void {
    this.say({ t: 'say', text })
  }
  leave(): void {
    this.link.onClose = null
    this.say({ t: 'bye' })
    this.link.close()
  }
  private ended = false
  private end(why: string): void {
    if (this.ended) return
    this.ended = true
    this.realm.visit = { tick: () => false, late: true }
    this.onEnd?.(why)
  }

  // ---------------------------------------------------------------- 听主人说

  private hear(m: FromHost): void {
    if (m.t === 'beat') this.queue.push(m)
    else if (m.t === 'welcome') void this.welcome(m)
    else if (m.t === 'chunk') {
      const key = `${m.cx},${m.cz}`
      const edits = new Map<number, number>()
      for (let i = 0; i < m.edits.length; i += 2) edits.set(m.edits[i], m.edits[i + 1])
      // 问的时候在排队的那几刻里写的格子，回答里已经有了；再写一遍也是一样的
      this.realm.terrain.edits.set(key, edits)
      this.asking.get(key)?.()
      this.asking.delete(key)
    } else if (m.t === 'say') this.realm.leader.onMessage?.(m.text, m.where)
    else if (m.t === 'died') this.realm.leader.onDeath?.(m.message)
    else if (m.t === 'paused') this.onPaused?.((this.paused = true), m.you)
    else if (m.t === 'no') this.end(m.why)
  }

  private async welcome(w: Welcome): Promise<void> {
    const { realm } = this
    this.opening = true
    this.queue = []
    this.asking.clear()
    this.asked = []
    this.dropped = []
    if (this.paused) this.onPaused?.((this.paused = false), false)
    // 上次来的时候看见的都不要了
    this.shadow = this.own = null
    const e = realm.entities
    e.mobs = []
    e.arrows = []
    e.orbs = []
    e.thrown = []
    e.eyes = []
    e.tnts = []
    e.falling = []
    e.clouds = []
    e.fleet.carts = []
    e.fleet.boats = []
    realm.drops = []
    realm.flight.rockets.length = 0
    realm.frames.list.length = 0
    realm.dragons.shown = { list: [], crystals: [], bar: null }
    realm.everyone.splice(0, realm.everyone.length, realm.leader)
    realm.leader.spawned = false
    this.ahead.reset()
    await this.onOpen?.(w.seed, w.settings)
    const h = { make: this.make, filled: this.filled, gone: this.gone, mine: (o: object, name: string) => o === realm.leader && MINE.test(name) }
    this.shadow = new Shadow(h)
    this.own = new Shadow({ ...h, make: (thing, value) => (thing === 'self' ? realm.leader : (this.shadow!.of(value('helmId') as number) ?? {})) })
    this.shadow.apply({ born: w.everything.born, changed: [], gone: [] }, true)
    this.shadow.resume(w.everything.steps)
    this.own.apply(w.own, true)
    this.ahead.drive.seats()
    this.opening = false
  }

  // ---------------------------------------------------------------- 照着做一个

  private readonly make = (thing: Thing, value: (name: string) => unknown): object => {
    const { realm } = this
    const e = realm.entities
    if (thing.startsWith('mob:')) {
      const m = createMob(thing.slice(4) as MobKind, value('body.pos.x') as number, value('body.pos.y') as number, value('body.pos.z') as number)
      e.mobs.push(m)
      return m
    }
    if (thing === 'world') return realm
    if (thing === 'person') {
      if (value('name') === this.name) return realm.leader
      const p = new PersonClass(realm, value('name') as string, value('name') as string)
      realm.everyone.push(p)
      return p
    }
    if (thing === 'dragon') {
      const d = new Dragon(value('pos.x') as number, value('pos.y') as number, value('pos.z') as number)
      realm.dragons.shown!.list.push(d)
      return d
    }
    if (thing === 'frame') {
      // 占着的盒子是照位置算好的，准星要看（v46）
      const f = new ItemFrame(value('x') as number, value('y') as number, value('z') as number, value('face') as never, value('glow') as boolean)
      realm.frames.list.push(f)
      return f
    }
    const kind = CLASSES[thing]
    // 会动的方块：就是 { x, y, z, of }
    if (!kind) return { of: { items: [] } }
    // v48：船可能是自己来开，得是一条完整的
    const o = thing === 'boat' ? new Boat(value('kind') as string, value('pos.x') as number, value('pos.y') as number, value('pos.z') as number) : (Object.create(kind.prototype) as object)
    const list = this.listOf(thing)
    list?.push(o)
    return o
  }

  /** 这一类东西放在 realm 的哪个列表里 */
  private listOf(thing: Thing): object[] | null {
    const { realm } = this
    const e = realm.entities
    switch (thing) {
      case 'drop': return realm.drops
      case 'orb': return e.orbs
      case 'tnt': return e.tnts
      case 'falling': return e.falling
      case 'arrow':
      case 'trident': return e.arrows
      case 'thrown':
      case 'bullet': return e.thrown
      case 'cloud': return e.clouds
      case 'eye': return e.eyes
      case 'cart': return e.fleet.carts
      case 'boat': return e.fleet.boats
      case 'rocket': return realm.flight.rockets
      case 'frame': return realm.frames.list
      case 'crystal': return realm.dragons.shown!.crystals
      case 'dragon': return realm.dragons.shown!.list
      case 'person': return realm.everyone
    }
    return thing.startsWith('mob:') ? e.mobs : null
  }

  private readonly filled = (thing: Thing, o: object, changed: ReadonlySet<string> | null): void => {
    const was = (name: string) => !changed || changed.has(name)
    if (thing.startsWith('mob:')) {
      const m = o as Mob
      if (m instanceof Slime && was('size')) m.setSize(m.size, false)
      else if (was('age') || (m instanceof Camel && was('sits'))) m.syncBody()
    } else if (thing === 'person') {
      const p = o as Person
      p.dimension = this.realm.terrain.dimension
      if (changed?.has('bed.sleeping')) p.onSleep?.(!!p.bed.sleeping) // 躺下、起来：界面上的“离开床”
    }
    else if (thing === 'moving' || thing === 'cage' || thing === 'beacon') this.blocks(thing, o as Cell, false)
  }
  private readonly gone = (thing: Thing, o: object): void => {
    if (o === this.realm.leader) return
    if (thing === 'moving' || thing === 'cage' || thing === 'beacon') return this.blocks(thing, o as Cell, true)
    const list = this.listOf(thing)
    const i = list ? list.indexOf(o) : -1
    if (i >= 0) list!.splice(i, 1)
  }
  /** 活塞推着的方块、刷怪笼、信标：地形那边有自己的列表 */
  private blocks(thing: 'moving' | 'cage' | 'beacon', c: Cell, gone: boolean): void {
    const t = this.realm.terrain
    if (thing === 'moving') {
      replace(t.movings, c, gone ? null : { x: c.x, y: c.y, z: c.z, m: c.of as never })
      t.movingCount = t.movings.length
      if (gone) t.blockEntities.remove(c.x, c.y, c.z)
      else t.blockEntities.put(c.x, c.y, c.z, c.of as never)
    } else replace((thing === 'cage' ? t.cages : t.beacons) as { x: number; y: number; z: number; be: object }[], c, gone ? null : { x: c.x, y: c.y, z: c.z, be: c.of })
  }

  // ---------------------------------------------------------------- 每一刻

  /** 走一刻：主人说了什么先装上，自己再往前走一步。还没进门返回 false */
  tick(): boolean {
    this.spoke = Date.now()
    if (!this.ended && this.heard && Date.now() - this.heard > QUIET) this.end('很久没有主人的声音了，大概是断线了')
    if (this.ended || !this.shadow || this.opening) return false
    this.late = !this.listen(BEHIND)
    if (this.cushion.spare(this.queue.length)) this.listen(this.queue.length)
    this.say(this.ahead.step())
    if (this.dropped.length) this.say({ t: 'drop', chunks: this.dropped.splice(0) })
    if (this.asked.length) this.say({ t: 'want', chunks: this.asked.splice(0) })
    return true
  }
  /** 把主人说的装上：先装一刻的，攒着的多过 most 就接着装。一刻都没有返回 false */
  listen(most: number): boolean {
    if (!this.shadow || this.opening || !this.queue.length) return false
    this.ahead.before()
    let ack: number
    do ack = this.play(this.queue.shift()!)
    while (this.queue.length > most)
    this.ahead.after(ack)
    return true
  }
  shift(t: number): Vec3 {
    return this.ahead.shift(t)
  }
  /** 按一下到主人算完回来要多久（毫秒，F3 用） */
  get ping(): number {
    return this.ahead.pending.length * 50
  }

  private play(b: Beat): number {
    const { realm } = this
    const { terrain, fx, leader: me } = realm
    for (let i = 0; i < b.writes.length; i += 4) this.ahead.write(b.writes[i], b.writes[i + 1], b.writes[i + 2], b.writes[i + 3])
    this.shadow!.apply(b.diff)
    this.own!.apply(b.own)
    this.ahead.drive.seats()
    for (const [name, ...args] of b.shouts) {
      const o = (name === 'onBreath' ? realm.dragons : name === 'onTrail' ? realm.flight : fx) as unknown as Record<string, ((...a: unknown[]) => void) | null>
      if (/^on(Sparkle|Sweep|Swirl|Puff|Explode|Breath|Trail)$/.test(name)) o[name]?.(...args)
    }
    for (const s of b.sounds) ears.hear?.(s)
    // 只和自己有关的小热闹自己做
    lookAround(me.player.pos, (x, y, z) => terrain.getBlock(x, y, z), fx.onMote)
    fx.tick()
    realm.onTick?.()
    return b.ack
  }
}

interface Cell {
  x: number
  y: number
  z: number
  of: object
}
function replace<V extends { x: number; y: number; z: number }>(list: V[], c: Cell, v: V | null): void {
  const i = list.findIndex((o) => o.x === c.x && o.y === c.y && o.z === c.z)
  if (i >= 0) v ? (list[i] = v) : list.splice(i, 1)
  else if (v) list.push(v)
}
