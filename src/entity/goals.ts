/**
 * 生物的目标系统（v39，原版 GoalSelector）。
 *
 * 一只生物有一串目标，数字小的先。每个目标要占用身体的几样东西（走、看、跳、盯着谁打），同一样东西同时只有一个目标能用，
 * 更重要的来了就把不重要的挤掉。每 2 tick 挑一次。
 *
 * 猪牛羊鸡和 v11.1 的怪物是写死的一串 if，猪灵是大脑（brain.ts）；马、狼、猫从这里开始用目标，以后的动物也用它。
 */

export const MOVE = 1
export const LOOK = 2
export const JUMP = 4
export const TARGET = 8

export abstract class Goal {
  /** 占用哪几样 */
  abstract readonly uses: number
  /** 每 tick 都要跑（别的 2 tick 跑一次） */
  readonly everyTick: boolean = false
  /** 能不能被更重要的挤掉 */
  readonly yields: boolean = true

  abstract canUse(): boolean
  canContinue(): boolean {
    return this.canUse()
  }
  start(): void {}
  stop(): void {}
  tick(): void {}
  /** 2 tick 跑一次的，等多久要减半（原版 adjustedTickDelay） */
  protected wait(ticks: number): number {
    return this.everyTick ? ticks : Math.ceil(ticks / 2)
  }
}

interface Entry {
  priority: number
  goal: Goal
  running: boolean
}
const FLAGS = [MOVE, LOOK, JUMP, TARGET]

export class Goals {
  private readonly list: Entry[] = []
  /** 现在谁占着 */
  private readonly held = new Map<number, Entry>()
  /** 暂时不许用的（坐在船里的不能走） */
  blocked = 0

  add(priority: number, goal: Goal): this {
    this.list.push({ priority, goal, running: false })
    return this
  }
  remove(goal: Goal): void {
    const i = this.list.findIndex((e) => e.goal === goal)
    if (i < 0) return
    this.end(this.list[i])
    this.list.splice(i, 1)
  }
  running(goal: Goal): boolean {
    return this.list.some((e) => e.goal === goal && e.running)
  }
  /** 都停下来 */
  clear(): void {
    for (const e of this.list) this.end(e)
  }

  /** 挑一遍，再全部跑一次 */
  choose(): void {
    for (const e of this.list) if (e.running && (e.goal.uses & this.blocked || !e.goal.canContinue())) this.end(e)
    for (const e of this.list) {
      if (e.running || e.goal.uses & this.blocked) continue
      const flags = FLAGS.filter((f) => e.goal.uses & f)
      const rivals = flags.map((f) => this.held.get(f)).filter((o) => o !== undefined)
      if (rivals.some((o) => !o.goal.yields || e.priority >= o.priority) || !e.goal.canUse()) continue
      for (const o of rivals) this.end(o)
      for (const f of flags) this.held.set(f, e)
      e.running = true
      e.goal.start()
    }
    this.run(true)
  }
  run(all: boolean): void {
    for (const e of [...this.list]) if (e.running && (all || e.goal.everyTick)) e.goal.tick()
  }
  private end(e: Entry): void {
    if (!e.running) return
    e.running = false
    for (const [f, o] of this.held) if (o === e) this.held.delete(f)
    e.goal.stop()
  }
}

/** 掷骰子（原版 RandomSource）：平常就是 Math.random，和原版对照的时候换成按种子的那一种 */
export interface Dice {
  nextInt(n: number): number
  nextFloat(): number
  nextDouble(): number
  nextBoolean(): boolean
}
export const DICE: Dice = {
  nextInt: (n) => Math.floor(Math.random() * n),
  nextFloat: () => Math.fround(Math.random()),
  nextDouble: () => Math.random(),
  nextBoolean: () => Math.random() < 0.5
}
