import assert from 'node:assert/strict'
import type { Person } from '../src/control/person'
import { Boat } from '../src/entity/boat'
import { Horse } from '../src/entity/horse'
import type { Door } from '../src/net/door'
import type { Remote } from '../src/net/remote'
import { ears } from '../src/sound/bus'
import type { World } from './realm'
import { alike, visit } from './visit'

/** 隔得远的客人（v46；v48 从 ahead46.test.ts 里拿出来，骑马坐船的也用） */

/** 开着的船、骑着的马（v48）：会动的每一样 */
export const under = (x: Person): unknown => {
  const { driving: v, charge, pressed, held, rushing } = x.vehicles
  if (!v) return null
  const pick = (o: object, keys: string) => keys.split(' ').map((k) => (o as Record<string, unknown>)[k])
  if (v instanceof Boat) return pick(v, 'pos velocity onGround yaw spin status sunk lastYd level friction rowing paddles')
  const b = v.body
  return [charge, pressed, held, rushing, pick(v as Horse, 'yaw headYaw pitch stats standing standFor spring springing leaping eating eat rear walkPos walkSpeed boosting boostTime boostTotal cold sits poseAge dashing sinceDash'), pick(b, 'pos velocity onGround waterHeight lavaHeight jumpHeld noJumpDelay stuck speedFactor jumpBoost levitation slowFalling airSpeed mobSpeed pose')]
}

/** 会耽搁的线：每句话过 there / back 刻才到；jitter：再随便晚几刻（先说的还是先到） */
export async function far(o: { host?: World; door?: Door; mode?: 'survival' | 'creative'; there?: number; back?: number; jitter?: number } = {}) {
  const v = await visit({ host: o.host, door: o.door, mode: o.mode })
  const { a, b, line } = v
  let now = 0
  let s = 77 + Number(process.env.MC_SEED ?? 0)
  const roll = (n: number) => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0
    return n > 0 ? (s >>> 8) % n : 0
  }
  const road = (from: { send(b: Uint8Array): void }, to: { onMessage: ((b: Uint8Array) => void) | null }, lag: number) => {
    const way: { at: number; b: Uint8Array }[] = []
    let last = 0
    from.send = (m) => void way.push({ at: (last = Math.max(last, now + lag + roll((o.jitter ?? 0) + 1))), b: m })
    return () => {
      while (way.length && way[0].at <= now) to.onMessage?.(way.shift()!.b)
    }
  }
  // 周围的地都要过了：以后变了哪一格主人都会说
  for (let x = -3; x < 3; x++) for (let z = -3; z < 3; z++) (v.mirror as unknown as { asked: number[] }).asked.push(x, z)
  await v.go(2)
  const up = road(line.guest, line.host, o.there ?? 3)
  const down = road(line.host, line.guest, o.back ?? 3)
  /** 主人那边每做完一步，他站在哪 */
  const did = new Map<number, string>()
  const mine = new Map<number, string>()
  const { ahead } = v.mirror
  const p = v.his()
  a.me.teleport(-30.5, 0, -30.5) // 主人站远一点，别挡着准星
  const at = (x: typeof p) => JSON.stringify([x.player.pos, x.player.velocity, x.player.onGround, x.player.sprinting, x.player.pose, x.eye, x.player.walkDist, under(x)])
  const hands = p.brain as Remote
  /** 两边各走一刻 */
  const go = async (n = 1, each?: (i: number) => void) => {
    for (let i = 0; i < n; i++) {
      now++
      up()
      a.realm.tick()
      did.set(hands.done, at(p))
      down()
      await null
      await null
      each?.(i)
      // 两个世界在一个进程里共用一对耳朵：客人那边响的别又传回主人那里
      const { hear } = ears
      ears.hear = null
      b.realm.tick()
      ears.hear = hear
      if (ahead.pending.length) mine.set(ahead.pending[ahead.pending.length - 1].n, at(v.me))
    }
  }
  /** 两边都算过的每一步是不是一个数都不差 */
  const agree = (): number => {
    let n = 0
    for (const [k, w] of did) if (mine.has(k)) assert.equal(mine.get(k), w, `第 ${k} 步`), n++
    return n
  }
  /** 路上的都到了，看两边每一样东西是不是一样 */
  const same = async () => {
    for (let i = 0; i < 30; i++) {
      now++
      down()
    }
    await null
    alike(v)
  }
  return { ...v, p, go, agree, same, mine, did, ahead, roll }
}
export type Far = Awaited<ReturnType<typeof far>>
export const flat = (v: Far, y: number, x0: number, x1: number, z0: number, z1: number, n: string) => {
  for (const w of [v.a, v.b]) for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) w.put(x, y, z, n)
}
