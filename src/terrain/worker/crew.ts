import type { Crew } from '../ground'
import type { Method, Params, RequestMessage, ResponseMessage, Result } from './protocol'

/** 一个干活的：能把请求发给它 */
export interface Hand {
  post(msg: RequestMessage): void
}
interface Slot {
  hand: Hand
  /** 正在处理的请求数 */
  busy: number
}

/**
 * 一组干活的（v43 从 pool.ts 里分出来）：call() 把请求交给当前最空闲的那个，返回 Promise。
 *
 *   const data = await crew.call('chunk', { cx: 0, cz: 0 })
 *
 * 每个都有一份完整的 Worldgen（各自读数据包、各自建噪声），互不共享内存。
 * 干活的是谁由子类定：浏览器里是 Web Worker（pool.ts），node 里是线程（server/threads.ts）
 */
export class HandCrew implements Crew {
  private readonly slots: Slot[] = []
  private nextId = 1
  private readonly pending = new Map<number, { slot: Slot; resolve: (v: unknown) => void; reject: (e: Error) => void }>()

  protected add(hand: Hand): void {
    this.slots.push({ hand, busy: 0 })
  }

  get size(): number {
    return this.slots.length
  }

  /** 正在算的请求总数（Ground 用它控制同时生成多少个区块） */
  get busy(): number {
    return this.slots.reduce((n, s) => n + s.busy, 0)
  }

  /**
   * 发给最空闲的；给了 affinity 就固定发给某一个（v5：同一个装饰区域的区块交给同一个 Worker，
   * 它缓存的区块原型和装饰结果才能复用，不用每个 Worker 各算一遍）
   */
  call<M extends Method>(method: M, params: Params<M>, affinity?: number, room?: number): Promise<Result<M>> {
    const n = this.slots.length
    return this.send(affinity === undefined ? this.slots.reduce((a, b) => (b.busy < a.busy ? b : a)) : this.slots[((affinity % n) + n) % n], method, params, room)
  }

  /** 发给每一个（init 要让所有的都换种子），返回第一个的结果 */
  async broadcast<M extends Method>(method: M, params: Params<M>, room?: number): Promise<Result<M>> {
    return (await Promise.all(this.slots.map((s) => this.send(s, method, params, room))))[0]
  }

  private rooms = 0
  /** 再给一个维度用（v47）：干活的还是这几个，只是另开一间，互相不影响 */
  room(): Crew {
    const n = ++this.rooms
    const all = this
    return {
      get size() {
        return all.size
      },
      get busy() {
        return all.busy
      },
      room: () => all.room(),
      call: (method, params, affinity) => all.call(method, params, affinity, n),
      broadcast: (method, params) => all.broadcast(method, method === 'init' ? { ...params, beside: true } : params, n)
    }
  }

  private send<M extends Method>(slot: Slot, method: M, params: Params<M>, room?: number): Promise<Result<M>> {
    const id = this.nextId++
    slot.busy++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { slot, resolve: resolve as (v: unknown) => void, reject })
      slot.hand.post(room ? { id, method, params, room } : { id, method, params })
    })
  }

  protected done(msg: ResponseMessage): void {
    const p = this.pending.get(msg.id)
    if (!p) return
    this.pending.delete(msg.id)
    p.slot.busy--
    if (msg.ok) p.resolve(msg.result)
    else p.reject(new Error(msg.error))
  }

  /** 全都干不下去了（线程死了）：等着的都算失败 */
  protected fail(e: Error): void {
    for (const p of this.pending.values()) {
      p.slot.busy--
      p.reject(e)
    }
    this.pending.clear()
  }
}
