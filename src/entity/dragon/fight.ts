import { event } from '../../sound/blocks'
import { revival } from '../../sound/dragon'
import { AABB, type Vec3 } from '../../control/physics'
import { BlockType, parseState } from '../../terrain/blocks'
import { podium, podiumSpot } from '../../terrain/endPortal'
import { gatewayAt, gatewayCells, gatewayOrder, type Cell } from '../../terrain/gateway'
import type { MobPlayer } from '../mob'
import { Crystal } from './crystal'
import { Dragon, type DragonSave } from './dragon'

/**
 * 龙的一整场战斗（v35，原版 EndDragonFight、DragonRespawnAnimation，1.21.4）。只管末地那一个维度。
 *
 *   第一次来     放一座没开的门，(0, 128, 0) 出一条龙，十根柱子上各一个水晶
 *   打死了       门打开，开一座折跃门；第一次还有龙蛋和 12000 点经验，以后每次 500
 *   复活         门的四边各放一个水晶：
 *                  0       四道光打向 (0, 128, 0)
 *                  1  101  准备
 *                  2  每 40 tick 一根柱子：光移到柱子顶上，炸一下，柱子重新长出来，带一个打不坏的水晶
 *                  3  100  光回到 (0, 128, 0)，然后四个水晶炸掉，龙出来，柱子上的水晶这时候才打得坏
 *                中间打掉四个里的任何一个就停了
 *
 * 人离主岛 192 格以外、或者中间的区块没加载好，都停着不动。
 *
 * 复活每一步在第几 tick 和原版对过（tests/fixtures/dragon35.json 的 respawn）。
 */

const EGG = parseState('minecraft:dragon_egg')!
export const DRAGON_AT: Vec3 = { x: 0, y: 128, z: 0 }

export interface Spike {
  x: number
  z: number
  radius: number
  height: number
  guarded: boolean
}

export type RespawnStep = 'start' | 'prepare' | 'pillars' | 'dragon'

export interface GateSave {
  at: Cell
  /** 通到哪；null 是还没走过，不知道 */
  exit: Cell | null
  /** 正好站在 exit，不找地方 */
  exact?: boolean
}

export interface FightSave {
  /** 现在这条打死了；以前打死过 */
  killed: boolean
  before: boolean
  /** 门底下那一层的 y */
  door: number | null
  /** 还没开的折跃门 */
  left?: number[]
  gates: GateSave[]
  dragon?: DragonSave
  respawning?: boolean
}

export interface FightWorld {
  seed: bigint
  spikes: readonly Spike[]
  crystals: Crystal[]
  /** 中间的区块都加载好了 */
  ready(): boolean
  /** 玩家在主岛附近（离 (0, 128, 0) 192 格以内） */
  watching(): boolean
  get(x: number, y: number, z: number): number | null
  set(x: number, y: number, z: number, s: number): void
  minY: number
  maxY: number
  /** 炸；blocks：炸不炸方块 */
  explode(x: number, y: number, z: number, power: number, blocks: boolean, source?: Crystal): void
  /** 重新长一根柱子 */
  raise(s: Spike): void
  /** 新的一条龙出来了（mod 能改、能拦） */
  spawned?(d: Dragon): void
  /** 打死了：first 是第一次；返回 egg、gateway 要不要 */
  slain?(first: boolean): { egg: boolean; gateway: boolean }
  /** 要复活了；返回 false 就不复活 */
  mayRespawn?(): boolean
}

/** 柱子上的水晶在这个范围里都算（原版 EndSpike.getTopBoundingBox） */
const topBox = (s: Spike) => new AABB(s.x - s.radius, -64, s.z - s.radius, s.x + s.radius, 320, s.z + s.radius)

export class DragonFight {
  killed = false
  before = false
  door: number | null = null
  left: number[] | null = null
  gates: GateSave[] = []
  dragon: Dragon | null = null
  /** 第一次来，什么都还没放 */
  private fresh = true
  /** 柱子上还剩几个水晶（每 100 tick 数一次，和原版一样；打掉一个马上数） */
  alive = 0
  step: RespawnStep | null = null
  private time = 0
  private four: Crystal[] | null = null
  private missing = 0
  private counting = 0
  private looking = 21
  near = false

  constructor(save?: FightSave) {
    if (!save) return
    this.fresh = false
    this.killed = save.killed
    this.before = save.before
    this.door = save.door
    this.left = save.left ?? null
    this.gates = save.gates ?? []
    if (save.dragon && !save.killed) this.dragon = Dragon.load(save.dragon)
    if (save.respawning) this.step = 'start'
    // 从原版存档带来的：门在哪、水晶都还没看过
    if (save.door === null) this.fresh = true
  }

  toJSON(): FightSave | undefined {
    if (this.fresh && !this.killed) return undefined
    return {
      killed: this.killed,
      before: this.before,
      door: this.door,
      ...(this.left ? { left: this.left } : {}),
      gates: this.gates,
      ...(this.dragon && !this.dragon.removed ? { dragon: this.dragon.toJSON() } : {}),
      ...(this.step ? { respawning: true } : {})
    }
  }

  /** 血条：没有龙的时候不显示；远了也不显示 */
  get bar(): number | null {
    return !this.near || !this.dragon ? null : this.dragon.vitals.health / this.dragon.vitals.maxHealth
  }

  tick(w: FightWorld): void {
    if (++this.looking >= 20) {
      this.near = w.watching()
      this.looking = 0
    }
    if (!this.near) return
    const ready = w.ready()
    if (this.fresh && ready) this.first(w)
    if (this.step) {
      if (!this.four && ready) {
        this.step = null
        this.tryRespawn(w)
      }
      if (this.step) this.advance(w, this.time++)
    }
    if (this.killed) return
    if ((!this.dragon || ++this.missing >= 1200) && ready) {
      if (!this.dragon) this.spawn(w)
      this.missing = 0
    }
    if (this.dragon) this.missing = 0
    if (++this.counting >= 100 && ready) this.count(w)
  }

  // ---------------------------------------------------------------- 第一次、龙出来

  private first(w: FightWorld): void {
    this.fresh = false
    this.raiseDoor(w, this.killed)
    if (this.killed) return
    for (const s of w.spikes)
      if (w.get(s.x, s.height, s.z) === BlockType.bedrock && !w.crystals.some((c) => c.box.intersects(topBox(s)))) w.crystals.push(new Crystal(s.x + 0.5, s.height + 1, s.z + 0.5))
  }

  private spawn(w: FightWorld): Dragon {
    const d = new Dragon(DRAGON_AT.x, DRAGON_AT.y, DRAGON_AT.z, Math.fround(Math.random() * 360))
    d.setPhase('holding')
    this.dragon = d
    w.spawned?.(d)
    return d
  }

  /** 放好回去的门；第一次放的时候记下在哪一层，以后都在那里 */
  private raiseDoor(w: FightWorld, open: boolean): void {
    if (this.door === null) {
      const at = podiumSpot(w.get, w.minY, w.maxY)
      if (!at) return
      this.door = at.y
      if (at.open && open) return // 从原版存档带来的，已经是好的
    }
    // podium 是先清空再摆柱子和火把，同一格会出现两次；只按最后一次放，不然柱子空一下，火把就掉地上了
    const cells = new Map(podium(0, this.door, 0, open).map((c) => [c.slice(0, 3).join(), c]))
    for (const [x, y, z, s] of cells.values()) if (w.get(x, y, z) !== s) w.set(x, y, z, s)
  }

  private count(w: FightWorld): void {
    this.counting = 0
    this.alive = w.spikes.reduce((n, s) => n + this.on(w, s).length, 0)
  }
  private on(w: FightWorld, s: Spike): Crystal[] {
    return w.crystals.filter((c) => !c.removed && c.box.intersects(topBox(s)))
  }

  // ---------------------------------------------------------------- 打死了

  /** 龙消失的那一刻 */
  slain(w: FightWorld): void {
    this.dragon = null
    const first = !this.before
    const gives = w.slain?.(first) ?? { egg: true, gateway: true }
    this.raiseDoor(w, true)
    if (gives.gateway) this.openGate(w)
    if (first && gives.egg) {
      let y = w.maxY
      while (y > w.minY && (w.get(0, y, 0) ?? BlockType.air) === BlockType.air) y--
      w.set(0, y + 1, 0, EGG)
    }
    this.killed = this.before = true
  }

  /** 再开一座折跃门；都开完了返回 null */
  openGate(w: FightWorld): Cell | null {
    this.left ??= gatewayOrder(w.seed)
    const n = this.left.pop()
    if (n === undefined) return null
    const at = gatewayAt(n)
    for (const [x, y, z, s] of gatewayCells(...at)) w.set(x, y, z, s)
    this.gates.push({ at, exit: null })
    event('gateway', ...at) // v37
    return at
  }

  gateAt(x: number, y: number, z: number): GateSave | null {
    return this.gates.find((g) => g.at[0] === x && g.at[1] === y && g.at[2] === z) ?? null
  }

  // ---------------------------------------------------------------- 水晶、复活

  /** 一个水晶没了：正在复活的话停下；不然龙疼一下、可能来找你 */
  crystalGone(w: FightWorld, c: Crystal, player: MobPlayer | null): void {
    if (this.step && this.four?.includes(c)) {
      this.step = null
      this.four = null
      this.time = 0
      this.release(w)
      this.raiseDoor(w, true)
      return
    }
    this.count(w)
    this.dragon?.crystalGone(c, player)
  }

  /** 柱子上的水晶变得打得坏，光也收了 */
  private release(w: FightWorld): void {
    for (const s of w.spikes) for (const c of this.on(w, s)) [c.safe, c.beam] = [false, null]
  }

  /** 门的四边是不是都有水晶了；是就开始复活（放水晶的时候问一次） */
  tryRespawn(w: FightWorld): boolean {
    if (!this.killed || this.step) return false
    if (this.door === null) this.raiseDoor(w, true)
    if (this.door === null) return false
    const y = this.door + 1
    const four: Crystal[] = []
    for (const [dx, dz] of [[0, -2], [2, 0], [0, 2], [-2, 0]]) {
      const cell = new AABB(dx, y, dz, dx + 1, y + 1, dz + 1)
      const here = w.crystals.filter((c) => !c.removed && c.box.intersects(cell))
      if (!here.length) return false
      four.push(...here)
    }
    if (w.mayRespawn?.() === false) return false
    this.raiseDoor(w, false)
    this.step = 'start'
    this.time = 0
    this.four = four
    return true
  }

  private go(step: RespawnStep): void {
    this.step = step
    this.time = 0
  }

  private advance(w: FightWorld, t: number): void {
    revival(this.step!, t) // v37
    const four = this.four ?? []
    const aim = (to: Vec3 | null) => four.forEach((c) => (c.beam = to && { ...to }))
    if (this.step === 'start') {
      aim(DRAGON_AT)
      this.go('prepare')
    } else if (this.step === 'prepare') {
      if (t >= 100) this.go('pillars')
    } else if (this.step === 'pillars') {
      const s = w.spikes[Math.floor(t / 40)]
      if (!s) return this.go('dragon')
      if (t % 40 === 0) aim({ x: s.x, y: s.height + 1, z: s.z })
      if (t % 40 !== 39) return
      for (let x = -10; x <= 10; x++) for (let y = -10; y <= 10; y++) for (let z = -10; z <= 10; z++) w.set(s.x + x, s.height + y, s.z + z, BlockType.air)
      w.explode(s.x + 0.5, s.height, s.z + 0.5, 5, true)
      w.raise(s)
      w.crystals.push(new Crystal(s.x + 0.5, s.height + 1, s.z + 0.5, { safe: true, beam: { ...DRAGON_AT } }))
    } else if (t === 0) aim(DRAGON_AT)
    else if (t >= 100) {
      this.step = null
      this.four = null
      this.time = 0
      this.killed = false
      this.spawn(w)
      this.release(w)
      // 第一个就把另外三个炸没了，不过四个都照样炸；龙刚出来就知道有水晶没了
      for (const c of four) {
        c.beam = null
        w.explode(c.pos.x, c.pos.y, c.pos.z, 6, false, c)
        c.removed = true
      }
    }
  }
}
