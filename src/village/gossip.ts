/**
 * 村里的闲话（v40，原版 GossipContainer）：村民记着谁对它好、谁打过人，两个村民碰头就传一传，每天忘掉一点。
 * 名声 = 每种闲话的分量 × 它值几分，加起来。名声好东西便宜，坏了就贵，到 −100 铁傀儡会打你。
 *
 * 记的是“谁”（一个名字），不是“那个玩家”：以后联机，每个人的名声各算各的。
 */
interface Kind {
  /** 每一点值几分 */
  weight: number
  /** 最多记到多少 */
  max: number
  /** 每天忘掉多少、传给别人的时候少掉多少 */
  perDay: number
  perShare: number
}
export const GOSSIP = {
  major_negative: { weight: -5, max: 100, perDay: 10, perShare: 10 },
  minor_negative: { weight: -1, max: 200, perDay: 20, perShare: 20 },
  minor_positive: { weight: 1, max: 25, perDay: 1, perShare: 5 },
  major_positive: { weight: 5, max: 20, perDay: 0, perShare: 20 },
  trading: { weight: 1, max: 25, perDay: 2, perShare: 20 }
} satisfies Record<string, Kind>
export type GossipKind = keyof typeof GOSSIP
export type GossipSave = [string, GossipKind, number][]

/** 不到 2 就算忘了 */
const GONE = 2

export class Gossip {
  private readonly about = new Map<string, Map<GossipKind, number>>()

  /** 又听说了一件（原版 add）：累加，最多到顶 */
  add(who: string, kind: GossipKind, n: number): void {
    const m = this.of(who)
    const had = m.get(kind)
    m.set(kind, had === undefined ? n : had + n > GOSSIP[kind].max ? Math.max(GOSSIP[kind].max, had) : had + n)
    this.tidy(who, kind)
  }
  /** 不提这件事了 */
  drop(who: string, kind: GossipKind): void {
    this.about.get(who)?.delete(kind)
    if (!this.about.get(who)?.size) this.about.delete(who)
  }
  /** 名声；only：只算这几种 */
  reputation(who: string, only?: (k: GossipKind) => boolean): number {
    let n = 0
    for (const [k, v] of this.about.get(who) ?? []) if (!only || only(k)) n += v * GOSSIP[k].weight
    return n
  }
  /** 过了一天 */
  decay(): void {
    for (const [who, m] of [...this.about]) for (const [k, v] of [...m]) {
      m.set(k, v - GOSSIP[k].perDay)
      this.tidy(who, k)
    }
  }
  /** 从别人那听来 n 件（原版 transferFrom）：越要紧的越容易说起；传过来会打点折扣，自己知道得更多就不变 */
  hear(from: Gossip, nextInt: (n: number) => number, n: number): void {
    const all = from.save()
    if (!all.length) return
    const ends: number[] = []
    let sum = 0
    for (const [, k, v] of all) ends.push((sum += Math.abs(v * GOSSIP[k].weight)) - 1)
    const told = new Set<number>()
    for (let i = 0; i < n; i++) {
      const r = nextInt(sum)
      told.add(ends.findIndex((e) => r <= e))
    }
    for (const i of told) {
      const [who, k, v] = all[i]
      const left = v - GOSSIP[k].perShare
      if (left < GONE) continue
      const m = this.of(who)
      m.set(k, Math.max(m.get(k) ?? 0, left))
    }
  }

  save(): GossipSave {
    return [...this.about].flatMap(([who, m]) => [...m].map(([k, v]) => [who, k, v] as GossipSave[number]))
  }
  load(list: GossipSave | undefined): void {
    this.about.clear()
    for (const [who, k, v] of list ?? []) if (GOSSIP[k]) this.of(who).set(k, v)
  }

  private of(who: string): Map<GossipKind, number> {
    let m = this.about.get(who)
    if (!m) this.about.set(who, (m = new Map()))
    return m
  }
  private tidy(who: string, k: GossipKind): void {
    const m = this.about.get(who)
    const v = m?.get(k)
    if (v === undefined) return
    if (v > GOSSIP[k].max) m!.set(k, GOSSIP[k].max)
    if (v < GONE) this.drop(who, k)
  }
}
