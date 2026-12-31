import assert from 'node:assert/strict'
import { Door } from '../src/net/door'
import { looksOf, type Thing } from '../src/net/looks'
import type { Link } from '../src/net/messages'
import { MINE, Mirror } from '../src/net/mirror'
import type { Shadow } from '../src/net/watch'
import { open, type World } from './realm'

/** 主人的世界、客人的世界，中间一根线（v43；v45 从 net43.test.ts 里拿出来，几个测试一起用） */

/** 测试里一秒走几百刻，不嫌他话多 */
export const FAST = { chatty: Infinity }

/** 一根线的两头：说的话先攒着，pass 的时候送到对面（真的变成字节再变回来） */
export function wire(): { host: Link; guest: Link; pass(): void; bytes: number } {
  const make = () => ({ out: [] as Uint8Array[], onMessage: null, onClose: null, closed: false }) as unknown as Link & { out: Uint8Array[]; closed: boolean }
  const [host, guest] = [make(), make()]
  const w = {
    host,
    guest,
    bytes: 0,
    pass() {
      for (const [a, b] of [[guest, host], [host, guest]])
        for (const m of a.out.splice(0)) {
          w.bytes += m.length
          b.onMessage?.(m)
        }
    }
  }
  for (const [a, b] of [[host, guest], [guest, host]]) {
    a.send = (m) => void a.out.push(m)
    a.close = () => {
      a.closed = true
      w.pass()
      b.onClose?.()
    }
  }
  return w
}

/** 主人的世界、客人的世界，中间一根线 */
export async function visit(o: { mode?: 'survival' | 'creative'; name?: string; host?: World; door?: Door } = {}) {
  const a = o.host ?? open({ mode: o.mode })
  const door = o.door ?? new Door(a.realm, FAST)
  const b = open()
  b.realm.scripts = null
  const line = wire()
  const mirror = new Mirror(b.realm, line.guest, o.name ?? '小红')
  let ended = ''
  mirror.onOpen = async () => b.t.info as never
  mirror.onEnd = (why) => (ended = why)
  door.admit(line.host)
  mirror.knock([])
  line.pass()
  /** 两边各走 n 刻 */
  const go = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      a.realm.tick()
      line.pass()
      await null
      await null
      b.realm.tick()
      line.pass()
    }
  }
  await go(4)
  const his = () => a.realm.everyone.find((p) => p.name === mirror.name)!
  return { a, b, door, mirror, line, go, his, me: b.me, ended: () => ended }
}

/** 盯着主人那个世界的 */
export const post = (v: { door: Door; a: World }) => (v.door as unknown as { posts: Map<object, object> }).posts.get(v.a.realm)

/** 主人那边看得见的每一样，在客人这边都有一样的一个，每个字段都一样 */
export function alike(v: Awaited<ReturnType<typeof visit>>): number {
  v.mirror.listen(0) // 客人那边攒着的都走完
  v.mirror.ahead.before() // 自己先走的那几步不算，看主人说的装得对不对
  const known = (post(v) as unknown as { watch: { known: Map<object, { id: number; thing: Thing; last: unknown[] }> } }).watch.known
  const shadow = (v.mirror as unknown as { shadow: Shadow }).shadow
  const ids = new Map([...known.values()].map((k) => [shadow.of(k.id), k.id]))
  for (const k of known.values()) {
    const o = shadow.of(k.id)
    assert.ok(o, `客人那边没有 ${k.thing}`)
    looksOf(k.thing).forEach((f, i) => {
      if (o === v.me && MINE.test(f.name)) return
      const got = f.ref ? (ids.get(f.get(o) as object) ?? 0) : f.get(o)
      assert.deepEqual(got ?? null, k.last[i] ?? null, `${k.thing} 的 ${f.name}`)
    })
  }
  // 客人那边也没有多出来的
  const lists = (r: World['realm']) => {
    const e = r.entities
    return [r.everyone, r.drops, e.mobs, e.arrows, e.orbs, e.thrown, e.eyes, e.tnts, e.falling, e.clouds, e.fleet.carts, e.fleet.boats, r.flight.rockets, r.frames.list].map((l) => l.length)
  }
  // 主人这一刻说完以后又掉下来的（战利品表要等一等才读好）不算
  const count = (...things: string[]) => [...known.values()].filter((k) => things.includes(k.thing.split(':')[0])).length
  assert.deepEqual(lists(v.b.realm), [count('person'), count('drop'), count('mob'), count('arrow', 'trident'), count('orb'), count('thrown', 'bullet'), count('eye'), count('tnt'), count('falling'), count('cloud'), count('cart'), count('boat'), count('rocket'), count('frame')])
  v.mirror.ahead.after(0)
  return known.size
}
