import type { Person } from '../control/person'
import { type Press, Desk, type Shown } from '../control/desk'
import { Hands } from '../control/hands'
import type { MoveInput } from '../control/movement'
import type { Vec3 } from '../control/physics'
import { collisionBoxes } from '../control/shapes'
import type { ItemStack } from '../items/items'
import { armorSlotOf } from '../items/armor'
import { livingTick, type LivingWorld } from '../player/living'
import { FoodData, Vitals } from '../player/vitals'
import { broke, placed } from '../sound/blocks'
import { breaksNow, type Cells, clicked, dug } from './foresee'
import { type Act, KEYS, type Tap, TAPS } from './messages'

/**
 * 先走一步（v46，客人这边）：按下 W 当场就走，不等消息走一个来回。
 *
 * 走路的规则、脚下的地，两边是一样的，所以这边自己算出来的就是主人过一会儿要说的。
 * 每一步编上号寄过去；主人每刻说“你的第几步已经算进去了，你现在是这个样子”。那时候：
 *   1. 自己先回到主人上一次说的样子（truth），把这一次的改动装上去：before → after
 *   2. 他已经算过的几步扔掉，还没算到的（pending）从这里重新走一遍
 * 平时重走出来和刚才一模一样；被人打了一下、主人那边不让，就从这里改过来，画面上慢慢挪过去（shift）。
 *
 * 背包、手上的东西也一样重做一遍（deeds）。方块不重做：先改成猜的，主人算到那一步还没说它变了，就改回来（guesses）。
 */
export class Ahead {
  /** 寄出去了、主人还没算到的 */
  readonly pending: Step[] = []
  /** 正在攒的这一步是第几号 */
  private n = 1
  private taps: Act['taps'] = []
  private presses: Act['presses'] = []
  private deeds: (() => void)[] = []
  private truth: Truth | null = null
  private readonly guesses = new Map<string, Guess>()
  /** 正在重走第几步；平时是最新的 */
  private at = Infinity
  /** 只管走路的那个身子：不疼、不饿、不着火，那些主人说了算 */
  private readonly shell = new Shell()
  private readonly world: LivingWorld
  private lastHeld: string | undefined
  private readonly now: Pair = [zero(), zero()]
  /** 对账的时候差了多少次（F3、测试） */
  corrected = 0

  constructor(
    private readonly me: Person,
    /** 这样东西主人那边编的号 */
    private readonly idOf: (o: object) => number
  ) {
    const real = me.realm.world
    // 踩坏耕地是主人的事；重走的时候，地得是走那一步时的样子
    const shape = Object.assign((x: number, y: number, z: number) => {
      const s = this.then(x, y, z)
      return s === null ? real.shape(x, y, z) : collisionBoxes(s)
    }, { reach: real.shape.reach, solids: real.shape.solids })
    this.world = Object.create(real, { onLand: { value: undefined }, shape: { value: shape }, block: { value: (x: number, y: number, z: number) => this.then(x, y, z) ?? real.block(x, y, z) } }) as LivingWorld
    const fly = me.toggleFly
    const { inventory } = me
    me.leftClick = () => this.left()
    me.rightTap = () => this.right()
    me.pickBlock = () => this.tap('pick')
    me.respawn = () => this.tap('respawn')
    me.bed.wakeUp = () => this.tap('wake')
    me.toggleFly = () => (this.tap('fly'), this.do(fly))
    me.dropHeld = (all = false) => {
      this.tap(all ? 'dropAll' : 'drop')
      const { slot } = me
      if (me.mode === 'survival' || all) this.do(() => void inventory.take(slot, all ? 64 : 1))
    }
    me.throwStack = () => {}
    me.hands = this.hands()
    me.hands.swap = () => {
      this.tap('swap')
      const { slot } = me
      me.hands.using = null
      this.do(() => inventory.swapHands(slot))
    }
    me.work.moveEgg = () => {}
    me.work.breakBlock = () => {
      const t = me.aim.target
      const cells = t && dug(me, t.x, t.y, t.z)
      if (!cells) return
      broke(t.x, t.y, t.z, me.terrain.getBlock(t.x, t.y, t.z)!)
      this.guess(cells)
    }
    me.desk.shown = blank()
    me.desk.press = (press, id = me.desk.page?.id ?? 0) => this.press(press, id)
  }

  /** 手：拉弓、吃东西的时候走得慢，所以也得自己先算；射出去、咽下去是主人的事 */
  private hands(): Hands {
    const { me } = this
    const no = () => {}
    const real = me.hands as unknown as { h: ConstructorParameters<typeof Hands>[1] }
    const archery = { arrowSlot: () => me.archery.arrowSlot(), releaseBow: no, loadCrossbow: no, shootCrossbow: no, charging: no }
    const spear = { ready: (st: ItemStack) => me.spear.ready(st), release: no }
    return new Hands(me, { ...real.h, archery: archery as never, spear: spear as never, instant: () => false, eaten: (_st, food, slot) => this.do(() => {
      // 不算上的话，会以为自己还饿着、接着在吃，走得就慢了
      me.vitals.food.eat(food.nutrition, food.saturation)
      if (me.mode === 'survival') me.inventory.take(slot, 1)
    }) })
  }

  /** 换了世界：从头来 */
  reset(): void {
    this.pending.length = this.taps.length = this.presses.length = this.deeds.length = 0
    this.truth = null
    this.guesses.clear()
    this.me.cursor = null
    this.me.desk.shown = blank()
    for (const v of this.now) Object.assign(v, zero())
  }

  // ---------------------------------------------------------------- 点

  private tap(t: Tap): void {
    const at = t === 'left' || t === 'right' || t === 'pick' ? this.me.aim.claim(this.idOf) : null
    this.taps.push([TAPS.indexOf(t), at])
  }
  /** 现在就做，对账的时候再做一遍 */
  private do(f: () => void): void {
    f()
    ;(this.doing?.after ?? this.deeds).push(f)
  }
  /** 正在走的这一步：走完以后（动手的时候）做的事算在它头上 */
  private doing: Step | null = null
  private press(press: Press, id: number): void {
    const { me } = this
    this.presses.push({ id, press })
    this.do(() => Desk.rehearse(me, me.desk.shown!, press, id))
  }

  private left(): void {
    const { me } = this
    this.tap('left')
    if (me.vitals.dead || me.bed.sleeping || me.using) return
    me.figure.swing()
    const { aim } = me
    if (aim.mobTarget || aim.personTarget || me.vehicles.target || aim.ballTarget || aim.dragonTarget) me.attackTicker = 0
    else if (aim.target && breaksNow(me)) me.work.breakBlock()
  }
  private right(): void {
    const { me } = this
    this.tap('right')
    if (me.vitals.dead || me.bed.sleeping || me.using) return
    me.hands.both(() => {
      const r = me.aim.target && clicked(me)
      if (r === 'wait') return true
      if (r) {
        me.figure.swing()
        if (r.placed) placed(...(r.cells[0] as [number, number, number, number]))
        this.guess(r.cells)
        const { slot } = me
        if (r.placed && me.mode === 'survival') this.do(() => void me.inventory.take(slot, 1))
        return true
      }
      if (me.held && armorSlotOf(me.held.item) >= 0) {
        const { slot } = me
        this.do(() => void me.inventory.equipFromHand(slot))
        return true
      }
      return me.hands.start()
    })
  }

  // ---------------------------------------------------------------- 猜的方块

  private guess(cells: Cells): void {
    const t = this.me.terrain
    for (const [x, y, z, s] of cells) {
      const key = `${x},${y},${z}`
      const truth = t.getBlock(x, y, z)
      if (truth === null) continue
      if (!this.guesses.has(key)) this.guesses.set(key, { x, y, z, truth, tries: [] })
      this.guesses.get(key)!.tries.push([this.n, s])
      t.receive(x, y, z, s)
    }
  }
  /** 主人说这一格变成了 s：正猜着的先记下，算到那一步再说 */
  write(x: number, y: number, z: number, s: number): void {
    const g = this.guesses.get(`${x},${y},${z}`)
    if (g) g.truth = s
    else this.me.terrain.receive(x, y, z, s)
  }
  /** 走第 at 步的时候这一格是什么；和现在一样是 null */
  private then(x: number, y: number, z: number): number | null {
    if (this.at === Infinity || !this.guesses.size) return null
    for (const g of this.guesses.values()) {
      if (g.x !== x || g.y !== y || g.z !== z) continue
      let s = g.truth
      for (const [n, to] of g.tries) if (n <= this.at) s = to
      return s
    }
    return null
  }
  private settle(ack: number): void {
    const t = this.me.terrain
    for (const [key, g] of this.guesses) {
      while (g.tries.length && g.tries[0][0] <= ack) g.tries.shift()
      if (g.tries.length) continue
      this.guesses.delete(key)
      if (t.getBlock(g.x, g.y, g.z) !== g.truth) t.receive(g.x, g.y, g.z, g.truth)
    }
  }

  // ---------------------------------------------------------------- 走

  /** 自己能走：站在世界里、活着、醒着、没坐着什么（坐着的听那样东西的），脚下的地这边也造好了 */
  private get free(): boolean {
    const { me } = this
    const { pos, riding } = me.player
    return me.spawned && !me.vitals.dead && !me.bed.sleeping && !riding && !!me.terrain.getChunk(Math.floor(pos.x), Math.floor(pos.z))?.light
  }

  /** 走一步，返回要寄给主人的 */
  step(): Act {
    const { me } = this
    const p = me.player
    const { rotation } = me.head
    // 主人那边也是这么摆的头：转来转去的小数一位都不差
    rotation.set(Math.max(-Math.PI / 2, Math.min(Math.PI / 2, rotation.x)), rotation.y, 0)
    me.aim.update(1)
    const i = me.input
    const act: Act = {
      t: 'act',
      n: this.n,
      move: [i.forward, i.left],
      keys: KEYS.reduce((n, k, b) => n | (i[k] ? 1 << b : 0), 0),
      yaw: rotation.y,
      pitch: rotation.x,
      slot: me.slot,
      taps: this.taps.splice(0),
      presses: this.presses.splice(0),
      ping: this.pending.length * 50
    }
    const s: Step = { n: this.n, input: me.readInput(), deeds: this.deeds.splice(0), after: [] }
    this.pending.push(s)
    for (const k of ['x', 'y', 'z'] as const) {
      this.now[0][k] = this.now[1][k]
      this.now[1][k] = Math.abs(this.now[1][k]) < 1e-4 ? 0 : this.now[1][k] * FADE
    }
    if (this.free) {
      this.walk(s)
      this.doing = s
      this.act()
      this.doing = null
    } else p.prevPos = { ...p.pos }
    this.n++
    return act
  }
  private walk(s: Step): void {
    const { me, shell: v } = this
    const p = me.player
    v.creative = me.vitals.creative
    v.effects = me.vitals.effects
    v.fireTicks = me.vitals.fireTicks
    v.food.foodLevel = me.vitals.food.foodLevel
    if (me.realm.flight.waits(p)) p.prevPos = { ...p.pos }
    else {
      livingTick(p, v, s.input, this.world)
      p.glideTicks = p.gliding ? p.glideTicks + 1 : 0
    }
    me.settle()
  }
  /** 动手：挖、按着右键、攻击的冷却、自己的样子。这几样只往前走，不重做 */
  private act(): void {
    const { me } = this
    const p = me.player
    me.attackTicker++
    if (me.held?.item !== this.lastHeld) {
      this.lastHeld = me.held?.item
      me.attackTicker = 0
    }
    if (me.mode === 'survival') me.work.tickMining()
    if (me.useDelay > 0) me.useDelay--
    me.hands.tick()
    me.updateArmor()
    me.figure.tick(p.prevPos, p.pos, 180 - (me.head.rotation.y * 180) / Math.PI, (-me.head.rotation.x * 180) / Math.PI, p.flying, p.riding)
    me.figure.flap(p.gliding, p.pose === 'crouching', p.velocity)
  }

  // ---------------------------------------------------------------- 对账

  private seen: Vec3 | null = null
  /** 要装主人这一刻说的了：先回到他上一次说的样子 */
  before(): void {
    this.seen = this.free ? { ...this.me.player.pos } : null
    if (this.truth) recall(this.me, this.truth)
  }
  /** 装好了；ack：我的第几步已经算在里面了 */
  after(ack: number): void {
    const { me, pending } = this
    const p = me.player
    this.truth = remember(me)
    while (pending.length && pending[0].n <= ack) pending.shift()
    this.settle(ack)
    const { noise } = p
    const { fallDistance } = this.shell
    p.noise = null
    for (const s of pending) {
      this.at = s.n
      for (const f of s.deeds) f()
      if (this.free) this.walk(s)
      for (const f of s.after) f()
    }
    this.at = Infinity
    for (const f of this.deeds) f()
    p.noise = noise
    this.shell.fallDistance = fallDistance
    if (!this.seen || !this.free) return void this.now.forEach((v) => Object.assign(v, zero()))
    const off = { x: this.seen.x - p.pos.x, y: this.seen.y - p.pos.y, z: this.seen.z - p.pos.z }
    const far = Math.hypot(off.x, off.y, off.z)
    if (far === 0) return
    this.corrected++
    for (const v of this.now)
      for (const k of ['x', 'y', 'z'] as const) v[k] = far > JUMP ? 0 : v[k] + off[k]
  }

  /** 画面上还差多少没挪过去：t 是两刻之间走到哪了 */
  shift(t: number): Vec3 {
    const [a, b] = this.now
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }
  }
}

/** 差得比这个还远就是传送，不慢慢挪了；每刻还剩几成 */
const [JUMP, FADE] = [4, 0.6]

/** 猜的一格：主人说的是 truth；第几步把它改成了什么 */
interface Guess {
  x: number
  y: number
  z: number
  truth: number
  tries: [n: number, state: number][]
}
interface Step {
  n: number
  input: MoveInput
  /** 这一步里对背包做的事：走之前、走完以后 */
  deeds: (() => void)[]
  after: (() => void)[]
}
type Pair = [Vec3, Vec3]
const zero = (): Vec3 => ({ x: 0, y: 0, z: 0 })
const blank = (): Shown => ({ page: null, cells: [], dials: [] })

class Shell extends Vitals {
  override food = Object.assign(new FoodData(), { tick: () => {} })
  override hurt(): boolean {
    return false
  }
  override heal(): void {}
  override ignite(): void {}
  override tickEffects(): void {}
  override causeExhaustion(): void {}
  override addEffect(): boolean {
    return false
  }
}

/** 会被自己先改掉的：身子、眼高、背包、面前的界面、饿不饿 */
interface Truth {
  body: Record<string, unknown>
  eye: [number, number]
  slots: (ItemStack | null)[]
  armor: (ItemStack | null)[]
  cursor: ItemStack | null
  shown: Shown
  food: [level: number, saturation: number]
}
const twin = <V>(v: V): V => (Array.isArray(v) ? ([...v] as V) : v && typeof v === 'object' ? { ...v } : v)
const stacks = (l: readonly (ItemStack | null)[]) => l.map(twin)
/** 声音不是身子的一部分；stride 只在一步里用 */
const NOT_BODY = new Set(['noise', 'stride'])

function remember(me: Person): Truth {
  const p = me.player as unknown as Record<string, unknown>
  const { page, cells, dials } = me.desk.shown!
  return {
    body: Object.fromEntries(Object.keys(p).flatMap((k) => (NOT_BODY.has(k) ? [] : [[k, twin(p[k])]]))),
    eye: [me.eye, me.prevEye],
    slots: stacks(me.inventory.slots),
    armor: stacks(me.inventory.armor),
    cursor: twin(me.cursor),
    shown: { page, cells: stacks(cells), dials },
    food: [me.vitals.food.foodLevel, me.vitals.food.saturation]
  }
}
function recall(me: Person, t: Truth): void {
  const p = me.player as unknown as Record<string, unknown>
  for (const k in t.body) p[k] = twin(t.body[k])
  ;[me.eye, me.prevEye] = t.eye
  Object.assign(me.inventory.slots, stacks(t.slots))
  Object.assign(me.inventory.armor, stacks(t.armor))
  me.cursor = twin(t.cursor)
  ;[me.vitals.food.foodLevel, me.vitals.food.saturation] = t.food
  me.desk.shown = { page: t.shown.page, cells: stacks(t.shown.cells), dials: t.shown.dials }
}
