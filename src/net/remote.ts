import { stroke } from '../control/helm'
import { still } from '../control/person'
import type { Person } from '../control/person'
import type { Brain } from '../control/puppet'
import { type Act, Cushion, KEYS, readPress, TAPS, type Tap } from './messages'

/** 攒着这么多步以内就一刻走一步：网一快一慢的时候拿它垫着 */
const SLACK = 3
/** 攒得再多也只追到这里，更早的不走了（断了一会儿又通了） */
const MOST = 20
/** 一刻给多少步：比 1 多一点点，他那边的钟快一点也跟得上；攒着没用的最多这么多 */
const [PACE, SAVED] = [1.05, 10]
/** 多少刻没等到他的下一步，就当他松开了手（不然他能停在半空中） */
const PATIENCE = 10
/** 一步里最多点几下鼠标、在界面上点几下 */
const [MOST_TAPS, MOST_PRESSES] = [8, 32]

/**
 * 客人的手（v43；v46 从 door.ts 里拿出来，改成一步一步地走）。
 *
 * 他那边每一刻先自己走一步，编上号寄过来；这里照着一步一步做，做到第几号了（done）每刻告诉他。
 * 两边算的是同一步，走出来就一样，所以不能多走，也不能少走：
 *   还没寄到   站着等，不替他瞎猜（resting）
 *   一下来了好几步   先垫着，太多了就一刻走两步
 * 一刻只给一步多一点的份额，所以改快自己的钟也跑不快
 */
export class Remote implements Brain {
  readonly remote = true
  private readonly queue: Act[] = []
  private latest = 0
  /** 做到他的第几号了 */
  done = 0
  /** 他说的，一个来回多少毫秒；只拿来看 */
  ping = 0
  private saved = 0
  private readonly cushion = new Cushion()
  private waited = 0

  /** things：他说的编号是哪样东西 */
  constructor(private readonly thing: (id: number) => object | null) {}

  hear(a: Act): void {
    if (!Number.isSafeInteger(a.n) || !Array.isArray(a.move) || !Array.isArray(a.taps) || !Array.isArray(a.presses)) throw new Error('听不懂')
    if (a.n <= this.latest) return
    this.latest = a.n
    if (Number.isFinite(a.ping)) this.ping = Math.max(0, Math.min(60_000, Math.round(a.ping)))
    // 先收拾干净再排队：真做的时候在世界的 tick 里，不能出错
    this.queue.push({
      ...a,
      taps: a.taps.slice(0, MOST_TAPS).flatMap((t) => (Array.isArray(t) && TAPS[t[0]] ? [[t[0], t[1] && typeof t[1] === 'object' ? t[1] : null] as Act['taps'][number]] : [])),
      presses: a.presses.slice(0, MOST_PRESSES).flatMap((q) => {
        const press = readPress(q?.press)
        return press && Number.isInteger(q.id) ? [{ id: q.id, press }] : []
      })
    })
    while (this.queue.length > MOST) this.done = this.queue.shift()!.n
  }
  /** 他不在世界里（死了在等重生、主人去了别的维度）：寄来的都不算 */
  skip(): void {
    this.queue.length = 0
    this.done = this.latest
  }

  think(p: Person): void {
    this.saved = Math.min(this.saved + PACE, SAVED)
    let a = this.queue.shift()
    let spare = this.cushion.spare(this.queue.length)
    while (a && (spare || this.queue.length > SLACK) && this.saved >= 2) {
      spare = false
      this.play(p, a)
      this.saved--
      p.move()
      stroke(p)
      p.act()
      p.settle()
      a = this.queue.shift()
    }
    if (a) {
      this.saved--
      this.waited = 0
      p.resting = false
      return this.play(p, a)
    }
    p.resting = ++this.waited <= PATIENCE
    if (p.resting) return
    this.saved = 0
    Object.assign(p.input, still())
  }

  /** 手上、眼睛、键盘、鼠标、界面，按这个顺序；走路在 Person.move */
  private play(p: Person, a: Act): void {
    this.done = a.n
    const one = (v: unknown) => Math.sign(Number(v)) || 0
    if (Number.isInteger(a.slot) && a.slot >= 0 && a.slot < 9) p.slot = a.slot
    p.input.forward = one(a.move[0])
    p.input.left = one(a.move[1])
    KEYS.forEach((k, i) => (p.input[k] = !!((a.keys >> i) & 1)))
    if (p.vitals.dead) Object.assign(p.input, still())
    if (Number.isFinite(a.yaw) && Number.isFinite(a.pitch)) p.head.rotation.set(Math.max(-Math.PI / 2, Math.min(Math.PI / 2, a.pitch)), a.yaw, 0)
    for (const [i, at] of a.taps) {
      p.aim.update(1)
      if (at) p.aim.believe(at, this.thing)
      this.tap(p, TAPS[i])
    }
    for (const { id, press } of a.presses) p.desk.press(press, id)
    p.aim.update(1)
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
