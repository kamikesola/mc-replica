import { ShulkerBullet } from '../entity/shulker'
import { Trident } from '../entity/trident'
import type { Person } from '../control/person'
import { still } from '../control/person'
import { arriveFresh, type Brain, farewell, invite, packPerson, unpackPerson } from '../control/puppet'
import type { Press } from '../control/desk'
import { itemOfBlock } from '../items/items'
import { HOTBAR } from '../terrain/blocks'
import type { Realm } from '../control/realm'
import { ears, type Heard } from '../sound/bus'
import type { Vec3 } from '../control/physics'
import type { Thing } from './looks'
import { decode, encode } from './codec'
import { type FromGuest, type FromHost, KEYS, type Link, readPress, sameness, type Shout, type Tap, TAPS } from './messages'
import { Watch } from './watch'

/** 多久没有一点消息就当他走了（毫秒） */
const QUIET = 30000
/** 一个客人最多要这么多区块、一次最多说这么长的话 */
const [MOST_CHUNKS, LONGEST] = [4096, 256]
/** 多久没说话就说一声“还在”（毫秒） */
const PULSE = 3000
/** 一秒最多听他说几句：正常是 20 句出头 */
const CHATTY = 200
/** 一刻最多在界面上点几下 */
const MOST_PRESSES = 32

/** 客人的手：他那边每刻说一次按着什么，这里照着做 */
class Remote implements Brain {
  readonly remote = true
  readonly keys = still()
  yaw = 0
  pitch = 0
  slot = 0
  taps: Tap[] = []
  /** 在界面上点的（v45） */
  presses: { press: Press; id: number }[] = []

  think(p: Person): void {
    p.head.rotation.set(this.pitch, this.yaw, 0)
    p.slot = this.slot
    Object.assign(p.input, p.vitals.dead ? still() : this.keys)
    p.aim.update(1)
    for (const t of this.taps.splice(0)) this.tap(p, t)
    for (const { press, id } of this.presses.splice(0)) p.desk.press(press, id)
  }
  private tap(p: Person, t: Tap): void {
    if (t === 'respawn') return p.vitals.dead ? p.respawn() : undefined
    if (p.vitals.dead) return
    if (t === 'wake') return p.bed.wakeUp()
    if (t === 'left') return p.leftClick()
    if (t === 'right') return p.rightTap()
    if (p.bed.sleeping) return
    if (t === 'fly') return p.toggleFly()
    if (t === 'swap') return void p.hands.swap()
    if (t === 'pick') return p.aim.target ? p.pickBlock() : undefined
    p.dropHeld(t === 'dropAll')
  }
}

interface Guest {
  link: Link
  /** 进了门才有 */
  person: Person | null
  hands: Remote
  /** 要听哪些区块的消息 */
  chunks: Set<string>
  own: Watch
  /** 主人在别的维度，他那边停着 */
  paused: boolean
  /** 该从头说一遍了 */
  greet: boolean
  heard: number
  told: number
  /** 这一秒说了几句了 */
  said: { at: number; n: number }
  /** 上次从头说的时候开着的是哪个世界：换了就得再从头说 */
  world: unknown
}

/**
 * 开门请人进来（v43，主人这边）：把世界里看得见的都告诉每一个客人，把客人的按键交给他在这边的那个人。
 *
 * 客人在这边就是 realm 里的一个 Person，和 /player 叫来的人一样，只是拿主意的在线的另一头。
 * 每个 tick 做完了（realm.onBeat）说一次。
 */
export class Door {
  private readonly guests: Guest[] = []
  private readonly ids = { next: 1 }
  private readonly watch = new Watch(this.ids)
  private writes: number[] = []
  private shouts: Shout[] = []
  private sounds: Heard[] = []
  private readonly undo: (() => void)[] = []
  /** 有人来、有人走（界面上写有几个人） */
  onChange: (() => void) | null = null
  /** 一共发出去多少字节（F3 用） */
  sent = 0
  private readonly pulse: ReturnType<typeof setInterval>

  constructor(
    private readonly realm: Realm,
    /** key：要对上才让进；most：最多几个客人；chatty：一秒最多听他说几句 */
    private readonly o: { key?: string; most?: number; chatty?: number } = {}
  ) {
    const { terrain, fx } = realm
    this.pulse = setInterval(() => this.check(), PULSE)
    // node 里别因为它不退出
    ;(this.pulse as { unref?(): void }).unref?.()
    realm.onBeat = () => this.beat()
    terrain.onWrite = (x, y, z, s) => this.guests.length && this.writes.push(x, y, z, s)
    // 热闹、声音：原来谁在看在听照旧，顺便记一份
    for (const k of ['onSparkle', 'onSweep', 'onSwirl', 'onPuff', 'onExplode'] as const) this.overhear(fx, k, k)
    this.overhear(realm.dragons, 'onBreath', 'onBreath')
    this.overhear(realm.flight, 'onTrail', 'onTrail')
    this.overhear(ears, 'hear', (s: Heard) => !s.everywhere && void this.sounds.push(s))
  }

  private overhear<O extends object>(o: O, k: keyof O & string, name: string | ((...a: never[]) => void)): void {
    const old = o[k] as ((...a: unknown[]) => unknown) | null
    ;(o as Record<string, unknown>)[k] = (...a: unknown[]) => {
      if (this.guests.length && !this.realm.aside) typeof name === 'string' ? this.shouts.push([name, ...a]) : (name as (...a: unknown[]) => void)(...a)
      return old?.(...a)
    }
    this.undo.push(() => ((o as Record<string, unknown>)[k] = old))
  }

  get people(): string[] {
    return this.guests.flatMap((g) => g.person?.name ?? [])
  }

  /** 有人来敲门了 */
  admit(link: Link): void {
    const g: Guest = { link, person: null, hands: new Remote(), chunks: new Set(), own: new Watch(this.ids), paused: false, greet: false, heard: Date.now(), told: 0, said: { at: 0, n: 0 }, world: null }
    this.guests.push(g)
    link.onMessage = (bytes) => {
      g.heard = Date.now()
      if (g.heard - g.said.at > 1000) g.said = { at: g.heard, n: 0 }
      if (++g.said.n > (this.o.chatty ?? CHATTY)) return this.guests.includes(g) ? this.refuse(g, '说得太快了') : undefined
      try {
        this.take(g, decode(bytes) as FromGuest)
      } catch (e) {
        this.refuse(g, (e as Error).message)
      }
    }
    link.onClose = () => this.leave(g)
  }

  /** 关门：每个人都请出去 */
  close(why = '主人关门了'): void {
    clearInterval(this.pulse)
    for (const g of [...this.guests]) this.refuse(g, why)
    this.realm.onBeat = null
    this.realm.terrain.onWrite = null
    for (const f of this.undo.reverse()) f()
  }

  private tell(g: Guest, m: FromHost): void {
    const bytes = encode(m)
    this.sent += bytes.length
    g.told = Date.now()
    g.link.send(bytes)
  }
  /** 每隔一会儿：一直没声音的当他走了；一直没跟他说话的（世界停着）说一声还在 */
  private check(): void {
    const now = Date.now()
    for (const g of [...this.guests]) {
      if (now - g.heard > QUIET) this.leave(g), g.link.close()
      else if (g.person && now - g.told > PULSE) this.tell(g, { t: 'alive' })
    }
  }
  /** v44：要换维度了：带头的那个知道是自己在走，别人知道要等 */
  moving(): void {
    for (const g of this.guests)
      if (g.person && !g.paused && g.person.dimension === this.realm.terrain.dimension) {
        this.tell(g, { t: 'paused', you: g.person === this.realm.leader })
        g.paused = true
      }
  }
  private refuse(g: Guest, why: string): void {
    this.tell(g, { t: 'no', why })
    this.leave(g)
    g.link.close()
  }
  private leave(g: Guest): void {
    const i = this.guests.indexOf(g)
    if (i < 0) return
    this.guests.splice(i, 1)
    if (g.person) {
      // 东西替他留着，下次来还在；开着的箱子先合上
      g.person.desk.detach()
      this.realm.absent.set(g.person.name, packPerson(g.person))
      farewell(g.person)
    }
    this.onChange?.()
  }

  // ---------------------------------------------------------------- 听客人说

  private take(g: Guest, m: FromGuest): void {
    if (m.t === 'hello') return this.hello(g, m)
    if (m.t === 'bye') return this.leave(g)
    const p = g.person
    if (!p) throw new Error('还没进门')
    if (m.t === 'want') {
      for (const [cx, cz] of pairs(m.chunks)) {
        if (g.chunks.size >= MOST_CHUNKS) throw new Error('要的区块太多了')
        g.chunks.add(`${cx},${cz}`)
        const edits = this.realm.terrain.edits.get(`${cx},${cz}`)
        this.tell(g, { t: 'chunk', cx, cz, edits: Int32Array.from(edits ? [...edits].flat() : []) })
      }
    } else if (m.t === 'drop') for (const [cx, cz] of pairs(m.chunks)) g.chunks.delete(`${cx},${cz}`)
    else if (m.t === 'press') {
      const press = readPress(m.press)
      if (press && Number.isInteger(m.id) && g.hands.presses.length < MOST_PRESSES) g.hands.presses.push({ press, id: m.id })
    } else if (m.t === 'say') this.say(p, String(m.text).slice(0, LONGEST))
    else if (m.t === 'act') {
      const { hands } = g
      const one = (v: unknown) => Math.sign(Number(v)) || 0
      hands.keys.forward = one(m.move[0])
      hands.keys.left = one(m.move[1])
      KEYS.forEach((k, i) => (hands.keys[k] = !!((m.keys >> i) & 1)))
      if (Number.isFinite(m.yaw)) hands.yaw = m.yaw
      if (Number.isFinite(m.pitch)) hands.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, m.pitch))
      if (Number.isInteger(m.slot) && m.slot >= 0 && m.slot < 9) hands.slot = m.slot
      // 一刻点不了几十下
      for (const t of m.taps.slice(0, 8)) if (TAPS[t] && hands.taps.length < 16) hands.taps.push(TAPS[t])
    }
  }

  private hello(g: Guest, m: Extract<FromGuest, { t: 'hello' }>): void {
    const { realm } = this
    const { terrain, leader } = realm
    const { same } = m
    const name = String(m.name)
    if (g.person || !this.guests.includes(g)) return
    if (this.o.key && m.key !== this.o.key) return this.refuse(g, '密码不对')
    if (this.people.length >= (this.o.most ?? 8)) return this.refuse(g, '里面满了')
    // 世界正在换维度：等一会儿再说
    if (realm.crossing.travelling || !terrain.info) return void setTimeout(() => this.hello(g, m), 200)
    const mine = sameness(terrain.info?.packs ?? [])
    if (same !== mine) return this.refuse(g, `两边的游戏不一样。\n主人：${mine}\n你：${same}`)
    if (terrain.world?.meta.source === 'vanilla') return this.refuse(g, '主人开的是导入的原版存档，还不能请人进来')
    if (this.guests.some((o) => o.person?.name === name)) return this.refuse(g, `${name} 已经在里面了，换个名字`)
    // 以前来过、主人用 /player 叫来过的：接着用那个人
    let p = realm.everyone.find((o) => o.name === name)
    if (p && (p === leader || p === realm.home)) return this.refuse(g, `${name} 是主人，换个名字`)
    if (!p) {
      const was = realm.absent.get(name)
      realm.absent.delete(name)
      try {
        p = was && was.dimension === terrain.dimension ? unpackPerson(realm, was, true)! : realm.vacant ? arriveFresh(realm, name, realm.home.mode) : invite(realm, name, this.beside(leader), leader.mode)
      } catch (e) {
        return this.refuse(g, (e as Error).message)
      }
      if (was && was.dimension !== terrain.dimension) p.inventory.load(was.inventory)
      // 第一次来、创造模式：主人快捷栏上有什么就给他什么；没有主人就给一开始的那九样
      if (!was && p.mode === 'creative') {
        const nine = realm.vacant ? HOTBAR.map(itemOfBlock).map((item) => item && { item, count: 1 }) : leader.inventory.slots.slice(0, 9)
        nine.forEach((st, i) => (p!.inventory.slots[i] = st ? { ...st } : null))
      }
    }
    if (realm.empty) realm.leader = p
    p.brain = g.hands
    g.hands.yaw = p.head.rotation.y
    g.hands.pitch = p.head.rotation.x
    g.hands.slot = p.slot
    p.onMessage = (text, where) => this.tell(g, { t: 'say', text, where })
    p.desk.attach()
    p.onDeath = (message) => this.tell(g, { t: 'died', message })
    g.person = p
    g.greet = true
    this.onChange?.()
  }

  /** 主人旁边两格，脚下是实的、站得下的地方；四面都不行就和他站在一起 */
  private beside(p: Person): Vec3 {
    const { x, y, z } = p.player.pos
    const free = (bx: number, by: number, bz: number) => !p.realm.world.shape(bx, by, bz).length
    for (const [dx, dz] of [[2, 0], [0, 2], [-2, 0], [0, -2]])
      for (const dy of [0, 1, -1]) {
        const [bx, by, bz] = [Math.floor(x + dx), Math.floor(y) + dy, Math.floor(z + dz)]
        if (free(bx, by, bz) && free(bx, by + 1, bz) && !free(bx, by - 1, bz)) return { x: bx + 0.5, y: by, z: bz + 0.5 }
      }
    return { x, y, z }
  }

  private say(p: Person, text: string): void {
    const t = text.trim()
    if (!t) return
    // 和原版没有权限的玩家一样
    if (t.startsWith('/')) return p.onMessage?.('做客的时候不能用命令，请主人帮忙', 'chat')
    if (p.scripts?.emit('chat', { text: t }).cancelled) return
    this.realm.say(`<${p.name}> ${t}`, 'chat')
  }

  /** 主人在聊天栏里说了话：客人也听得见；命令的回答只给主人看 */
  hostSays(text: string, lines: string[]): string[] {
    if (!text.trim().startsWith('/')) for (const l of lines) for (const g of this.guests) g.person?.onMessage?.(l, 'chat')
    return lines
  }

  // ---------------------------------------------------------------- 说给客人听

  /** 世界里看得见的每一样 */
  private *visible(): Iterable<readonly [Thing, object, object?]> {
    const { realm } = this
    const { entities: e, terrain: t } = realm
    yield ['world', realm]
    for (const p of realm.people) {
      yield ['person', p]
      if (p.angler.hook) yield ['hook', p.angler.hook]
    }
    for (const c of e.fleet.carts) yield ['cart', c]
    for (const b of e.fleet.boats) yield ['boat', b]
    for (const m of e.mobs) yield [`mob:${m.kind}`, m]
    for (const d of realm.drops) yield ['drop', d]
    for (const o of e.orbs) yield ['orb', o]
    for (const o of e.arrows) yield [o instanceof Trident ? 'trident' : 'arrow', o]
    for (const o of e.thrown) yield [o instanceof ShulkerBullet ? 'bullet' : 'thrown', o]
    for (const o of e.eyes) yield ['eye', o]
    for (const o of e.tnts) yield ['tnt', o]
    for (const o of e.falling) yield ['falling', o]
    for (const o of e.clouds) yield ['cloud', o]
    for (const r of realm.flight.rockets) yield ['rocket', r]
    for (const f of realm.frames.list) yield ['frame', f]
    for (const c of realm.dragons.crystals) yield ['crystal', c]
    for (const d of realm.dragons.list) yield ['dragon', d]
    for (const { x, y, z, m } of t.movings) yield ['moving', m, { x, y, z, of: m }]
    for (const { x, y, z, be } of t.cages) yield ['cage', be, { x, y, z, of: { kind: be.kind, mob: (be as { mob?: unknown }).mob } }]
    for (const { x, y, z, be } of t.beacons) yield ['beacon', be, { x, y, z, of: { kind: be.kind, levels: (be as { levels?: unknown }).levels } }]
  }

  private beat(): void {
    const { realm } = this
    const inside = this.guests.filter((g) => g.person)
    const [writes, shouts, sounds] = [this.writes, this.shouts, this.sounds]
    this.writes = []
    this.shouts = []
    this.sounds = []
    if (!inside.length) return
    const diff = this.watch.look(this.visible())
    for (const g of inside) {
      const p = g.person!
      if (p.dimension !== realm.terrain.dimension) {
        if (!g.paused) this.tell(g, { t: 'paused', you: false })
        g.paused = true
        continue
      }
      if (g.paused || g.greet || g.world !== realm.terrain.info) {
        g.paused = g.greet = false
        g.world = realm.terrain.info
        g.chunks.clear()
        g.own = new Watch(this.ids)
        const { seed, settings } = realm.terrain.info!
        this.tell(g, { t: 'welcome', seed, settings, everything: this.watch.everything(), own: g.own.look([['self', p]]) })
        continue
      }
      const his: number[] = []
      for (let i = 0; i < writes.length; i += 4) if (g.chunks.has(`${writes[i] >> 4},${writes[i + 2] >> 4}`)) his.push(writes[i], writes[i + 1], writes[i + 2], writes[i + 3])
      this.tell(g, { t: 'beat', writes: Int32Array.from(his), diff, own: g.own.look([['self', p]]), shouts, sounds })
    }
  }
}

function* pairs(list: readonly number[]): Iterable<[number, number]> {
  for (let i = 0; i + 1 < list.length; i += 2) if (Number.isInteger(list[i]) && Number.isInteger(list[i + 1])) yield [list[i], list[i + 1]]
}
