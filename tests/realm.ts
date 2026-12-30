import { Person } from '../src/control/person'
import type { Vec3 } from '../src/control/physics'
import { invite } from '../src/control/puppet'
import { Realm } from '../src/control/realm'
import type { Mob } from '../src/entity/mob'
import type { MobKind } from '../src/entity/types'
import { BlockEntities } from '../src/terrain/blockEntities'
import { ScriptHost, type EventName } from '../src/mod/script'
import type Ground from '../src/terrain/ground'
import { BLOCK_OF, NAME_BY_BLOCK, parseState } from '../src/terrain/blocks'
import { Poi } from '../src/village/poi'
import { steady } from './steady'

/**
 * 真的世界（control/realm.ts）加上真的人（person.ts），在 node 里跑：没有浏览器、没有画面、没有键盘。
 * 只有地形是假的：y = 0 以下全是石头，往上是空的，放什么有什么；水不流、庄稼不长、光不会变。
 */
export const S = (n: string): number => {
  const s = parseState(`minecraft:${n}`)
  if (s === null || s === undefined) throw new Error(n)
  return s
}

export function open(o: { mode?: 'survival' | 'creative'; dayTime?: number } = {}) {
  steady()
  const at = new Map<string, number>()
  const get = (x: number, y: number, z: number) => at.get(`${x},${y},${z}`) ?? (y < 0 ? S('stone') : 0)
  const put = (x: number, y: number, z: number, s: number) => {
    at.set(`${x},${y},${z}`, s)
    t.onWrite?.(x, y, z, s)
  }
  const chunk = { light: true, cx: 0, cz: 0, sections: [] }
  const none = () => {}
  const t = {
    info: { packs: [], minY: -64, height: 384, seaLevel: -10, settings: 'minecraft:overworld', seed: '42' },
    dimension: 'overworld' as string,
    gameTick: 0,
    dayTime: o.dayTime ?? 6000,
    daylightCycle: true,
    movingCount: 0,
    movingAt: () => null,
    chunks: { get: () => chunk, has: () => true, values: () => [chunk][Symbol.iterator]() },
    getChunk: () => chunk,
    getBlock: get,
    updateBlock: put,
    setBlock: put,
    blockEntities: new BlockEntities(() => -64),
    blockEntityChanged: none,
    lightAt: () => ({ sky: 15, block: 0 }),
    topNonAirY: () => -1,
    topSolidY: () => -1,
    floorBelow: () => -1,
    climateAt: () => null,
    opened: new Map<object, readonly (readonly number[])[]>(),
    isOpened(x: number, y: number, z: number): boolean {
      return [...this.opened.values()].flat().some((p) => p.join() === [x, y, z].join())
    },
    setOpened(who: object, at: readonly (readonly number[])[]) {
      this.opened.delete(who)
      if (at.length) this.opened.set(who, at)
    },
    ownPortals: () => [],
    portalWorld: { get, minY: -64, maxY: 319 },
    placeWorld: { get, set: put },
    hopperWorld: {},
    poi: new Poi(),
    fire: { enabled: true },
    fluids: { hot: false },
    growth: { toDirt: none, boneMeal: () => false },
    redstone: { touched: none, used: none, placed: none, hitTarget: none, listening: new Set<number>() },
    pool: { call: () => new Promise(none) },
    locate: () => Promise.resolve(null),
    hooks: {} as Record<string, unknown>,
    world: null as unknown,
    keep: 0,
    anchors: () => [] as Vec3[],
    eye: () => ({ x: 0, z: 0 }),
    // v43：两边连起来的时候
    onWrite: null as ((x: number, y: number, z: number, s: number) => void) | null,
    receive: put,
    edits: new Map<string, Map<number, number>>(),
    movings: [],
    cages: [],
    beacons: [],
    weather: { rainingAt: () => false, levels: () => ({ rain: 0, thunder: 0 }), isThundering: false, random: { nextInt: () => 0 }, state: { kind: 'clear', raining: false, thundering: false, rainLevel: 0, prevRainLevel: 0, thunderLevel: 0, prevThunderLevel: 0 }, bolts: [], flash: 0, onWakeUp: none, strike: none, cycle: true, snowLayers: 1, onChange: none },
    tick() {
      this.gameTick++
      if (this.daylightCycle) this.dayTime++
    }
  }
  const realm = new Realm(t as unknown as Ground)
  realm.doMobSpawning = false
  const me = realm.join(new Person(realm))
  me.setMode(o.mode ?? 'survival')
  me.teleport(0.5, 0, 0.5)
  me.spawned = true
  const host = new ScriptHost(realm.bridge.scriptBridge())
  realm.scripts = host

  /** 走 n 个 tick；until 成立就停，返回走了几个 */
  const run = (n: number, until?: () => boolean): number => {
    for (let i = 0; i < n; i++) {
      if (until?.()) return i
      realm.tick()
    }
    return n
  }
  const chat: string[] = []
  me.onMessage = (text) => void chat.push(text)
  return {
    t, realm, me, host, chat, run,
    put: (x: number, y: number, z: number, n: string) => put(x, y, z, S(n)),
    name: (x: number, y: number, z: number) => NAME_BY_BLOCK[BLOCK_OF[get(x, y, z)]].slice(10),
    /** 叫一个人来，等他站好 */
    call(name: string, x: number, z: number, mode: 'survival' | 'creative' = 'survival', y = 0): Person {
      const p = invite(realm, name, { x, y, z }, mode)
      run(2)
      return p
    },
    mob: <T extends Mob>(kind: MobKind, x: number, z: number) => realm.entities.summon(kind, x, 0, z, 0) as T,
    on: (name: EventName, fn: (e: never) => void) => void (host as unknown as { handlers: Map<string, unknown[]> }).handlers.get(name)!.push({ mod: 't', fn }),
    say: (text: string) => host.input(text)
  }
}
export type World = ReturnType<typeof open>
export const hold = (p: Person, item: string, count = 1): void => void (p.inventory.slots[p.slot] = { item: `minecraft:${item}`, count })
