import type { Person } from '../control/person'
import { arriveFresh, farewell, invite, packPerson, unpackPerson } from '../control/puppet'
import { Boat } from '../entity/boat'
import { Camel } from '../entity/camel'
import { isLured } from '../entity/mount'
import { itemOfBlock } from '../items/items'
import { HOTBAR } from '../terrain/blocks'
import type { Realm } from '../control/realm'
import { ears, type Heard } from '../sound/bus'
import type { Vec3 } from '../control/physics'
import { decode, encode } from './codec'
import type { Thing } from './looks'
import { type FromGuest, type FromHost, type Link, OWN_SOUND, sameness } from './messages'
import { Remote } from './remote'
import { overhear, Post } from './post'
import { Watch } from './watch'

/** 多久没有一点消息就当他走了（毫秒） */
const QUIET = 30000
/** 一个客人最多要这么多区块、一次最多说这么长的话 */
const [MOST_CHUNKS, LONGEST] = [4096, 256]
/** 多久没说话就说一声“还在”（毫秒） */
const PULSE = 3000
/** 一秒最多听他说几句：正常是 20 句出头 */
const CHATTY = 200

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
  /** 每个开着的世界派一个人盯着（v47） */
  private readonly posts = new Map<Realm, Post>()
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
    this.pulse = setInterval(() => this.check(), PULSE)
    // node 里别因为它不退出
    ;(this.pulse as { unref?(): void }).unref?.()
    const { worlds } = realm
    for (const r of worlds.realms) this.watchOver(r)
    this.hook(worlds.onOpen, (r) => this.watchOver(r))
    this.hook(worlds.onClose, (r) => this.unwatch(r))
    this.hook(worlds.onLeave, (p) => this.leaving(p))
    this.undo.push(overhear(ears, 'hear', (s) => this.posts.get(worlds.here)?.hear(s as Heard)))
  }
  private hook<V>(list: V[], f: V): void {
    list.push(f)
    this.undo.push(() => void list.splice(list.indexOf(f), 1))
  }
  private watchOver(r: Realm): void {
    const post = new Post(r, this.ids, () => this.guests.some((g) => g.person?.realm === r))
    this.posts.set(r, post)
    r.onBeat = () => this.beat(post)
  }
  private unwatch(r: Realm): void {
    this.posts.get(r)?.close()
    this.posts.delete(r)
    r.onBeat = null
  }

  get people(): string[] {
    return this.guests.flatMap((g) => g.person?.name ?? [])
  }

  /** 有人来敲门了 */
  admit(link: Link): void {
    const g: Guest = { link, person: null, hands: new Remote((id) => this.posts.get(g.person!.realm)?.watch.of(id) ?? null), chunks: new Set(), own: new Watch(this.ids), paused: false, greet: false, heard: Date.now(), told: 0, said: { at: 0, n: 0 }, world: null }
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
    for (const r of [...this.posts.keys()]) this.unwatch(r)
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
  /** p 要去别的维度了：是客人就告诉他等一下。只开得了一个世界的话，别的客人也得等 */
  private leaving(p: Person): void {
    const all = !p.realm.worlds.canOpen
    for (const g of this.guests)
      if (g.person && !g.paused && (g.person === p || (all && g.person.dimension === p.realm.terrain.dimension))) {
        this.tell(g, { t: 'paused', you: g.person === p })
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
        const edits = p.realm.terrain.edits.get(`${cx},${cz}`)
        this.tell(g, { t: 'chunk', cx, cz, edits: Int32Array.from(edits ? [...edits].flat() : []) })
      }
    } else if (m.t === 'drop') for (const [cx, cz] of pairs(m.chunks)) g.chunks.delete(`${cx},${cz}`)
    else if (m.t === 'say') this.say(p, String(m.text).slice(0, LONGEST))
    else if (m.t === 'act') g.hands.hear(m)
  }

  private hello(g: Guest, m: Extract<FromGuest, { t: 'hello' }>): void {
    const { worlds } = this.realm
    const { terrain, leader, crossing } = worlds.shown
    const { same } = m
    const name = String(m.name)
    if (g.person || !this.guests.includes(g)) return
    if (this.o.key && m.key !== this.o.key) return this.refuse(g, '密码不对')
    if (this.people.length >= (this.o.most ?? 8)) return this.refuse(g, '里面满了')
    const again = () => void setTimeout(() => this.hello(g, m), 200)
    // 世界正在换维度：等一会儿再说
    if (crossing.travelling || !terrain.info) return again()
    const mine = sameness(terrain.info.packs)
    if (same !== mine) return this.refuse(g, `两边的游戏不一样。\n主人：${mine}\n你：${same}`)
    if (terrain.world?.meta.source === 'vanilla') return this.refuse(g, '主人开的是导入的原版存档，还不能请人进来')
    if (this.guests.some((o) => o.person?.name === name)) return this.refuse(g, `${name} 已经在里面了，换个名字`)
    // 以前来过、主人用 /player 叫来过的：接着用那个人
    const p = worlds.everyone.find((o) => o.name === name)
    if (p && (p === leader || p === worlds.everyone[0])) return this.refuse(g, `${name} 是主人，换个名字`)
    if (p) return this.seat(g, p)
    // 上次在哪个维度走的，还从哪个维度进来；第一次来的站在主人旁边，没有主人就站在出生点
    const was = worlds.absent.get(name)
    const to = was?.dimension ?? (worlds.vacant ? worlds.spawnDimension : terrain.dimension)
    if (to === terrain.dimension || !worlds.canOpen) {
      if (!was && !worlds.vacant && !leader.spawned && leader.journey.busy) return again()
      return this.enter(g, name, worlds.shown)
    }
    void worlds.visit(to, (r) => this.guests.includes(g) && !g.person && this.enter(g, name, r)).catch((e) => this.refuse(g, (e as Error).message))
  }

  /** 新来的（或者以前来过、现在回来的）进到 realm 里 */
  private enter(g: Guest, name: string, realm: Realm): void {
    const { worlds, terrain } = realm
    const { leader } = worlds.shown
    const was = worlds.absent.get(name)
    let p: Person
    try {
      if (worlds.everyone.some((o) => o.name === name)) throw new Error(`${name} 已经在里面了，换个名字`)
      p = was && was.dimension === terrain.dimension ? unpackPerson(realm, was, true)! : worlds.vacant ? arriveFresh(realm, name, realm.home.mode) : invite(realm, name, this.beside(leader), leader.mode)
    } catch (e) {
      return this.refuse(g, (e as Error).message)
    }
    worlds.absent.delete(name)
    if (was && was.dimension !== terrain.dimension) p.inventory.load(was.inventory)
    // 第一次来、创造模式：主人快捷栏上有什么就给他什么；没有主人就给一开始的那九样
    if (!was && p.mode === 'creative') {
      const nine = worlds.vacant ? HOTBAR.map(itemOfBlock).map((item) => item && { item, count: 1 }) : leader.inventory.slots.slice(0, 9)
      nine.forEach((st, i) => (p.inventory.slots[i] = st ? { ...st } : null))
    }
    this.seat(g, p)
  }

  /** 这个人从现在起听 g 的 */
  private seat(g: Guest, p: Person): void {
    p.brain = g.hands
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

  /** 一个世界走完了一刻：说给在里面的客人 */
  private beat(post: Post): void {
    const { realm } = post
    const { writes, shouts, sounds, diff } = post.collect()
    for (const g of this.guests) {
      const p = g.person
      if (!p || p.realm !== realm || !diff) continue
      if (p.dimension !== realm.terrain.dimension) {
        if (!g.paused) this.tell(g, { t: 'paused', you: false })
        g.paused = true
        g.hands.skip()
        continue
      }
      // 正要走，或者那边还在打开
      if (p.journey.waiting) {
        g.hands.skip()
        continue
      }
      if (g.paused || g.greet || g.world !== realm.terrain.info) {
        g.paused = g.greet = false
        g.world = realm.terrain.info
        g.chunks.clear()
        g.own = new Watch(this.ids)
        const { seed, settings } = realm.terrain.info!
        this.tell(g, { t: 'welcome', seed, settings, everything: post.watch.everything(), own: g.own.look(mine(p, post.watch)) })
        continue
      }
      if (!p.spawned) g.hands.skip()
      const his: number[] = []
      for (let i = 0; i < writes.length; i += 4) if (g.chunks.has(`${writes[i] >> 4},${writes[i + 2] >> 4}`)) his.push(writes[i], writes[i + 1], writes[i + 2], writes[i + 3])
      this.tell(g, { t: 'beat', ack: g.hands.done, writes: Int32Array.from(his), diff, own: g.own.look(mine(p, post.watch)), shouts, sounds: sounds.filter((o) => o.by !== p || !OWN_SOUND.test(o.s.id)).map((o) => o.s) })
    }
  }
}

/** 只说给本人听的：他自己的事；他开着的船、马（v48） */
function mine(p: Person, watch: Watch): [Thing, object, object?][] {
  const v = p.vehicles.wheel
  const id = watch.idOf(v)
  return [['self', p], ...(v && id ? ([[v instanceof Boat ? 'oars' : isLured(v) ? 'lure' : v instanceof Camel ? 'hump' : 'reins', v, Object.create(v, { helmId: { value: id } })]] as [Thing, object, object][]) : [])]
}

function* pairs(list: readonly number[]): Iterable<[number, number]> {
  for (let i = 0; i + 1 < list.length; i += 2) if (Number.isInteger(list[i]) && Number.isInteger(list[i + 1])) yield [list[i], list[i + 1]]
}
