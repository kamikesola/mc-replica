import assert from 'node:assert/strict'
import test from 'node:test'
import { Dragons, type DragonsHost, type DragonsSave } from '../src/control/dragons'
import { AABB, type Vec3 } from '../src/control/physics'
import { collisionBoxes } from '../src/control/shapes'
import { EntityManager } from '../src/entity'
import { Arrow } from '../src/entity/arrow'
import { Crystal } from '../src/entity/dragon/crystal'
import type { DragonPart } from '../src/entity/dragon/dragon'
import { EffectCloud, type Drenched } from '../src/entity/splash'
import { ThrownItem } from '../src/entity/thrown'
import { Vitals } from '../src/player/vitals'
import { ScriptHost } from '../src/mod/script'
import { dragonFight } from '../src/save/anvil'
import { BlockType, NAME_BY_STATE, parseState } from '../src/terrain/blocks'
import { spikesFor } from '../src/terrain/worldgen/feature/end'
import Chunk from '../src/terrain/chunk/Chunk'
import { GATEWAY, gatewayAt, gatewayCells, gatewayExit, gatewayOrder, gatewayTarget } from '../src/terrain/gateway'

/**
 * 末影龙接到游戏里的那一层（v35，control/dragons.ts）。龙怎么飞、战斗怎么走在 dragon35.test.ts 里和原版对；
 * 这里用一块假的末地（真的 Chunk，地面 y = 60 的末地石）看：打水晶、放水晶、爆炸、龙息、折跃门、存档。
 */
const S = (n: string) => parseState(`minecraft:${n}`)!

function end(save?: DragonsSave) {
  const chunks = new Map<string, Chunk>()
  const fill = (cx: number, cz: number) => {
    const c = new Chunk(cx, cz, 0, 256)
    for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) for (let y = 55; y <= 60; y++) c.set(x, y, z, S('end_stone'))
    c.light = new Uint8Array(1)
    chunks.set(`${cx},${cz}`, c)
  }
  for (let cx = -7; cx <= 7; cx++) for (let cz = -7; cz <= 7; cz++) fill(cx, cz)
  const getChunk = (x: number, z: number) => chunks.get(`${Math.floor(x / 16)},${Math.floor(z / 16)}`)
  const getBlock = (x: number, y: number, z: number) => (y < 0 || y > 255 ? 0 : (getChunk(x, z)?.get(x & 15, y, z & 15) ?? null))
  const calls: { at: number[]; done: (r: { door: [number, number, number]; cells: Int32Array }) => void }[] = []
  const terrain = {
    dimension: 'end',
    keep: 0,
    info: { seed: '42', minY: 0, height: 256, settings: 'minecraft:end' },
    getChunk,
    getBlock,
    updateBlock: (x: number, y: number, z: number, s: number) => void getChunk(x, z)?.set(x & 15, y, z & 15, s),
    blockEntities: { remove() {} },
    placeWorld: { get: getBlock },
    pool: { call: (_: string, { at }: { at: number[] }) => new Promise((done) => calls.push({ at, done: done as never })) }
  }
  const shape = (x: number, y: number, z: number) => collisionBoxes(getBlock(x, y, z) ?? 0)
  const booms: [number, number, number, number, { blocks: boolean; source?: object; byPlayer?: boolean }][] = []
  const hurts: [string, number][] = []
  const me = { pos: { x: 10, y: 61, z: 10 } as Vec3, velocity: { x: 0, y: 0, z: 0 }, width: 0.6, height: 1.8, mortal: true }
  const entities = new EntityManager({ ready: () => true, world: () => null as never, addDrop() {} })
  const host = new ScriptHost({ rules: {} } as never)
  const on = (name: string, fn: (e: never) => void) => (host as unknown as { handlers: Map<string, unknown[]> }).handlers.get(name)!.push({ mod: 't', fn })
  const who = {
    get mode() {
      return me.mortal ? ('survival' as const) : ('creative' as const)
    },
    vitals: { dead: false },
    get player() {
      return { pos: me.pos, velocity: me.velocity, body: me }
    },
    get box() {
      return AABB.body(me.pos, me.width, me.height)
    },
    mobWorld: () => ({ player: null }),
    hurtByMob: (_by: { name: string }, type: string, n: number) => !!hurts.push([type, n])
  }
  const h = {
    terrain,
    entities,
    shape,
    scripts: () => host,
    people: () => [who],
    near: () => who,
    griefing: () => true,
    explode: (x: number, y: number, z: number, r: number, o: never) => {
      booms.push([x, y, z, r, o])
      d.blast({ x, y, z }, r, 'explosion', o)
    },
    boom() {},
    occupied: (b: AABB) => b.intersects(who.box)
  }
  const d = new Dragons(h as unknown as DragonsHost)
  d.load(save)
  const ticks = (n: number) => {
    for (let i = 0; i < n; i++) d.tick()
  }
  return { d, terrain, chunks, fill, getBlock, calls, booms, hurts, me, entities, on, ticks }
}

test('第一次来：主岛中间一直留着，门没开，十根柱子上有水晶，血条满的', () => {
  const w = end()
  const tops = spikesFor(42n)
  // 有一根的顶没了：那根上就没有
  for (const s of tops.slice(1)) w.terrain.updateBlock(s.x, s.height, s.z, BlockType.bedrock)
  w.ticks(3)
  assert.equal(w.terrain.keep, 5)
  assert.equal(w.d.list[0].firstKill, true)
  assert.equal(w.d.bar, 1)
  assert.equal(w.d.list.length, 1)
  assert.equal(w.getBlock(1, w.d.fight!.door!, 0), BlockType.air)
  assert.deepEqual(w.d.crystals.map((c) => [c.pos.x, c.pos.y, c.pos.z, c.bottom]), tops.slice(1).map((s) => [s.x + 0.5, s.height + 1, s.z + 0.5, true]))
  // 走远了就不留了，龙也停下
  w.me.pos = { x: 400, y: 61, z: 0 }
  w.ticks(25)
  assert.equal(w.terrain.keep, 0)
  assert.equal(w.d.bar, null)
  const at = { ...w.d.list[0].pos }
  w.ticks(5)
  assert.deepEqual({ ...w.d.list[0].pos }, at)
})

test('主岛的区块没齐：龙不动', () => {
  const w = end()
  w.ticks(2)
  const at = { ...w.d.list[0].pos }
  w.chunks.delete('5,5')
  w.ticks(3)
  assert.deepEqual({ ...w.d.list[0].pos }, at)
  w.fill(5, 5)
  w.ticks(3)
  assert.notDeepEqual({ ...w.d.list[0].pos }, at)
})

test('打死了：mod 能不要龙蛋、不要折跃门，回去的门照开', () => {
  const w = end()
  w.on('dragonDeath', (e: { first: boolean; egg: boolean }) => {
    assert.equal(e.first, true)
    e.egg = false
  })
  w.ticks(2)
  w.d.list[0].removed = true
  w.ticks(1)
  const f = w.d.fight!
  assert.equal(f.killed, true)
  assert.equal(NAME_BY_STATE[w.getBlock(1, f.door!, 0)!], 'minecraft:end_portal')
  assert.equal(w.getBlock(0, f.door! + 4, 0), BlockType.air)
  const [x, y, z] = gatewayAt(gatewayOrder(42n).at(-1)!)
  assert.equal(w.getBlock(x, y, z), GATEWAY)
  assert.equal(w.d.bar, null)
  // 拦下来：两样都没有
  const v = end()
  v.on('dragonDeath', (e: { cancel(): void }) => e.cancel())
  v.ticks(2)
  v.d.list[0].removed = true
  v.ticks(1)
  assert.equal(v.getBlock(0, v.d.fight!.door! + 4, 0), BlockType.air)
  assert.equal(v.d.fight!.gates.length, 0)
})

test('门打开、关上：中间的柱子一直在，插在上面的火把不会掉', () => {
  const w = end()
  w.ticks(2)
  const holes: number[][] = []
  const set = w.terrain.updateBlock
  w.terrain.updateBlock = (x, y, z, s) => {
    if (x === 0 && z === 0 && s === BlockType.air) holes.push([x, y, z])
    set(x, y, z, s)
  }
  w.d.list[0].removed = true
  w.ticks(1)
  assert.equal(NAME_BY_STATE[w.getBlock(1, w.d.fight!.door!, 0)!], 'minecraft:end_portal')
  assert.deepEqual(holes, [])
})

test('龙知道战斗里还剩几个水晶；水晶摆好了，龙还活着就不复活', () => {
  const w = end()
  const spikes = spikesFor(42n)
  for (const s of spikes) w.terrain.updateBlock(s.x, s.height, s.z, BlockType.bedrock)
  // 有一根上面已经有一个了：不再放第二个
  w.d.crystals.push(new Crystal(spikes[3].x + 0.5, spikes[3].height + 1, spikes[3].z + 0.5))
  w.ticks(130)
  const seen: unknown[] = []
  w.d.list[0].phase.tick = (d) => void seen.push(d.crystals(), d.fighting())
  w.ticks(1)
  assert.deepEqual(seen, [10, true])
  const y = w.d.fight!.door!
  for (const [x, z] of [[0, -3], [3, 0], [0, 3], [-3, 0]]) assert.equal(w.d.put(x, y, z), true)
  assert.equal(w.d.fight!.step, null)
  assert.equal(w.getBlock(1, y, 0), BlockType.air)
})

test('复活到头：第一个炸掉另外三个，每个只问一次 mod；这次的龙不是第一次', () => {
  const w = end({ fight: { killed: true, before: true, door: 60, gates: [] } })
  w.ticks(2)
  const f = w.d.fight!
  for (const [x, z] of [[0, -3], [3, 0], [0, 3], [-3, 0]]) {
    w.terrain.updateBlock(x, 60, z, BlockType.bedrock)
    assert.equal(w.d.put(x, 60, z), true)
  }
  assert.equal(f.step, 'start')
  const asked: boolean[] = []
  w.on('crystal', (e: { blast: boolean }) => asked.push(e.blast))
  for (let i = 0; i < 900 && f.step; i++) w.ticks(1)
  assert.equal(w.d.list.length, 1)
  assert.equal(w.d.list[0].firstKill, false)
  assert.deepEqual(asked, [true, true, true])
  assert.equal(w.booms.filter((b) => b[3] === 6).length, 4)
})

test('水晶：碰一下就炸；雪球也算；被别的爆炸炸到只是没了；mod 拦得住；新长出来的打不坏', () => {
  const w = end()
  const [a, b, c, safe, edge, past] = [0, 3, 30, 60, -11, -13].map((x) => new Crystal(x + 0.5, 70, 0.5))
  safe.safe = true
  w.d.crystals.push(a, b, c, safe, edge, past)
  assert.equal(w.d.hitCrystal(safe, { byPlayer: true }), false)
  let block = true
  const seen: { blast: boolean; byPlayer: boolean }[] = []
  w.on('crystal', (e: { cancel(): void; blast: boolean; byPlayer: boolean }) => (block ? e.cancel() : seen.push({ blast: e.blast, byPlayer: e.byPlayer })))
  assert.equal(w.d.hitCrystal(a, { byPlayer: true }), false)
  assert.equal(a.removed, false)
  block = false
  const own = new ThrownItem('dragon_fireball', 0, 0, 0, null)
  w.d.targets(own).find((t) => t.pos === a.pos)!.hurtByThrown!(own)
  assert.equal(a.removed, false) // 龙的火球砸不坏
  const ball = new ThrownItem('snowball', 0, 0, 0, {} as never)
  w.d.targets(ball).find((t) => t.pos === a.pos)!.hurtByThrown!(ball)
  assert.equal(a.removed, true)
  // 3 格外的那个被带走了，没有再炸一次；30 格外的没事
  assert.deepEqual([b.removed, c.removed], [true, false])
  assert.deepEqual([edge.removed, past.removed], [true, false]) // 威力 6：12 格以内
  assert.equal(w.booms.length, 1)
  assert.deepEqual(w.booms[0].slice(0, 4), [0.5, 70, 0.5, 6])
  assert.deepEqual([w.booms[0][4].blocks, w.booms[0][4].source === a, w.booms[0][4].byPlayer], [true, true, true])
  assert.deepEqual(seen, [{ blast: false, byPlayer: true }, { blast: true, byPlayer: true }, { blast: true, byPlayer: true }])
  w.ticks(1)
  assert.deepEqual(w.d.crystals.map((k) => k.pos.x), [30.5, 60.5, -12.5])
  // 末地里水晶脚下一直烧着火
  assert.match(NAME_BY_STATE[w.getBlock(30, 70, 0)!], /fire$/)
})

test('射龙：同一块每次给同一个靶子（穿透的箭不会一 tick 里把它打两遍）；准星挑最近的一块', () => {
  const w = end()
  w.ticks(2)
  const dragon = w.d.list[0]
  const [one, two] = [w.d.targets(), w.d.targets()]
  assert.equal(one.length, 8)
  one.forEach((t, i) => assert.equal(t, two[i]))
  const head = one.find((t) => t.part?.name === 'head')!
  const a = new Arrow(0, 0, 0, null)
  a.fromPlayer = false
  head.hurtByArrow(10, a) // 不是玩家射的：箭照样没了，龙不疼
  assert.equal(dragon.vitals.health, 200)
  a.fromPlayer = true
  assert.equal(head.hurtByArrow(10, a), true)
  assert.equal(dragon.vitals.health, 190)
  const h = dragon.parts.head
  const got = w.d.pick({ x: h.x, y: h.y + 20, z: h.z }, { x: 0, y: -1, z: 0 }, 30)!
  assert.equal((got.what as DragonPart).dragon, dragon)
  assert.equal(w.d.pick({ x: h.x, y: h.y + 20, z: h.z }, { x: 0, y: -1, z: 0 }, 5), null)
  // 自己吐的火球不打自己
  assert.equal(w.d.targets(new ThrownItem('dragon_fireball', 0, 0, 0, null)).length, 0)
})

test('放水晶：只能放在黑曜石、基岩上，上面要空着、没有东西挡着', () => {
  const w = end()
  w.terrain.updateBlock(5, 60, 5, S('obsidian'))
  assert.equal(w.d.put(6, 60, 5), false)
  assert.equal(w.d.put(5, 60, 5), true)
  assert.equal(w.d.put(5, 60, 5), false) // 已经有一个了
  assert.equal(w.d.crystals[0].bottom, false)
  w.terrain.updateBlock(20, 60, 5, BlockType.bedrock)
  w.terrain.updateBlock(20, 61, 5, S('stone'))
  assert.equal(w.d.put(20, 60, 5), false)
  w.terrain.updateBlock(20, 61, 5, BlockType.air)
  w.me.pos = { x: 20.5, y: 61, z: 5.5 }
  assert.equal(w.d.put(20, 60, 5), false)
  w.me.pos = { x: 25, y: 61, z: 5.5 }
  assert.equal(w.d.put(20, 60, 5), true)
})

test('龙息：火球砸在 4 格以内的活物脚下，不然就在砸到的地方；玻璃瓶一次装走半格；普通的药水云装不了', () => {
  const w = end()
  const at = (x: number, y: number): Drenched => ({ key: {}, pos: { x, y, z: 0 }, width: 0.6, height: 1.8, vitals: new Vitals(), hurt() {} })
  w.d.fireball({ x: 0, y: 61, z: 0 }, [at(3, 61)])
  w.d.fireball({ x: 0, y: 61, z: 0 }, [at(4.5, 61), at(0, 64.5)])
  const [near, far] = w.entities.clouds
  assert.deepEqual([near.pos.x, far.pos.x], [3, 0])
  assert.deepEqual(near.effects, [['instant_damage', 1, 1]])
  // 半径 3 慢慢长到 7，沾到人也不缩
  const victim = at(3, 61)
  for (let i = 0; i < 500; i++) near.tick([victim])
  assert.ok(near.radius > 6 && near.radius < 6.3, `${near.radius}`)
  w.me.pos = { x: 0, y: 61, z: 0 }
  const before = near.radius + far.radius
  assert.equal(w.d.bottle(AABB.body(w.me.pos, 0.6, 1.8)), true)
  assert.ok(Math.abs(before - near.radius - far.radius - 0.5) < 1e-6)
  w.entities.clouds = [new EffectCloud({ x: 0, y: 61, z: 0 }, [], 0)]
  assert.equal(w.d.bottle(AABB.body(w.me.pos, 0.6, 1.8)), false)
})

test('龙的火球：没有重力，越飞越快', () => {
  const b = new ThrownItem('dragon_fireball', 0, 100, 0, null)
  b.velocity = { x: 0.1, y: 0, z: 0 }
  for (let i = 0; i < 60; i++) b.tick({ shape: () => [], inWater: () => false, targets: () => [], onHit() {} })
  assert.equal(b.pos.y, 100)
  assert.ok(b.velocity.x > 1.5, `${b.velocity.x}`)
})

test('mod 拦得住换阶段，拦不住死', () => {
  const w = end()
  w.on('dragonPhase', (e: { cancel(): void }) => e.cancel())
  w.ticks(2)
  const dragon = w.d.list[0]
  dragon.setPhase('approach')
  assert.equal(dragon.phase.name, 'holding')
  dragon.hurt('head', 'player_attack', 500, { byPlayer: true })
  assert.deepEqual([dragon.phase.name, dragon.vitals.health], ['dying', 1])
})

test('翅膀和头：创造模式的玩家碰不到；药水只认玩家扔的', () => {
  const w = end()
  w.ticks(2)
  const dragon = w.d.list[0]
  const [e] = w.d.drenched(false)
  e.hurt(6, e.pos)
  assert.equal(dragon.vitals.health, 200)
  w.d.drenched(true)[0].hurt(6, e.pos)
  assert.equal(dragon.vitals.health, 197.5) // 算打在身体上：6 / 4 + 1
  // 冲过来：头碰到人
  const hit = (mortal: boolean) => {
    w.me.mortal = mortal
    dragon.setPhase('holding')
    for (let i = 0; i < 40 && !w.hurts.length; i++) {
      w.me.pos = { ...dragon.parts.head.pos }
      w.ticks(1)
    }
    return w.hurts.length
  }
  assert.equal(hit(false), 0)
  assert.ok(hit(true) > 0)
  assert.equal(w.hurts[0][0], 'mob_attack')
})

test('折跃门的样子；找地方最多往回退 256 格；脚下是空的就在门上面 3 格出来', () => {
  const rows = [...gatewayCells(0, 0, 0)].map(([x, y, z, s]) => [x, y, z, s === GATEWAY ? '#' : s === BlockType.bedrock ? 'B' : '.'] as const)
  const layer = (y: number) => [-1, 0, 1].map((z) => [-1, 0, 1].map((x) => rows.find((r) => r[0] === x && r[1] === y && r[2] === z)![3]).join('')).join(' ')
  assert.deepEqual([-2, -1, 0, 1, 2].map(layer), ['... .B. ...', '.B. BBB .B.', '... .#. ...', '.B. BBB .B.', '... .B. ...'])
  // 到处都是岛：一直退到 768 格
  const solid = { empty: () => false, block: (_x: number, y: number) => (y <= 60 ? S('end_stone') : BlockType.air), minY: 0, maxY: 255 }
  assert.deepEqual(gatewayTarget(solid, [96, 75, 0]).ground().map((v, i) => (i === 1 ? v : Math.floor(v / 16))), [47, 60, -1])
  // 到处都是空的：往外走 256 格，在那里现造一个
  const none = { empty: () => true, block: () => BlockType.air, minY: 0, maxY: 255 }
  assert.deepEqual(gatewayTarget(none, [96, 75, 0]).island, [1280, 75, 0])
  assert.deepEqual(gatewayExit(none, [5, 75, 5]), [5, 78, 5])
})

test('折跃门：第一次先问那边在哪，区块没好就等；没等到就存盘的，下次重新找；地形自带的门回出生平台', async () => {
  const w = end()
  w.ticks(2)
  w.d.list[0].removed = true
  w.ticks(1)
  const g = w.d.fight!.gates[0]
  const went: [number[], boolean][] = []
  const go = (to: number[], exact: boolean) => void went.push([to, exact])
  w.d.enter(...g.at, go)
  w.d.enter(...g.at, go) // 还在找，不会找两次
  assert.equal(w.calls.length, 1)
  const door: [number, number, number] = [1000, 70, 8]
  // 有一格在远一点的区块里
  const cells = Int32Array.from([...[...gatewayCells(...door)].flat(), 1030, 60, 8, S('end_stone')])
  w.calls[0].done({ door, cells })
  await new Promise((r) => setTimeout(r))
  assert.deepEqual(went, [[door, false]])
  // 那边还没加载：出不来，存盘的时候当没走过
  assert.equal(w.d.exit(door, false), null)
  assert.deepEqual(w.d.toJSON().fight!.gates, [{ at: g.at, exit: null }])
  for (let cx = 61; cx <= 63; cx++) for (let cz = -1; cz <= 1; cz++) w.fill(cx, cz)
  assert.equal(w.d.exit(door, false), null) // 门还没放全
  assert.equal(w.getBlock(...door), BlockType.air)
  w.fill(64, 0)
  const out = w.d.exit(door, false)!
  assert.equal(w.getBlock(...door), GATEWAY)
  assert.equal(out.y, 61)
  assert.ok(Math.abs(out.x - 1000.5) <= 5 && Math.abs(out.z - 8.5) <= 5)
  assert.deepEqual(w.d.toJSON().fight!.gates, [{ at: g.at, exit: door }, { at: door, exit: g.at }])
  // 再走就不用问了；从那边走回来也认得
  w.d.enter(...g.at, go)
  w.d.enter(...door, go)
  w.d.enter(500, 70, 500, go)
  assert.equal(w.calls.length, 1)
  assert.deepEqual(went.slice(1), [[door, false], [g.at, false], [[100, 50, 0], true]])
  assert.deepEqual(w.d.exit([100, 50, 0], true), { x: 100.5, y: 50, z: 0.5 })
  // mod 拦下来
  w.on('gateway', (e: { cancel(): void }) => e.cancel())
  w.d.enter(...g.at, go)
  assert.equal(went.length, 4)
  // 珍珠一 tick 飞好几格也撞得上
  for (const x of [-1.5, -0.9, -0.2]) assert.deepEqual(w.d.gateBetween({ x: door[0] + x, y: 70.5, z: 8.5 }, { x: door[0] + x + 4, y: 70.5, z: 8.5 }), door)
  assert.equal(w.d.gateBetween({ x: door[0] - 1.5, y: 74.5, z: 8.5 }, { x: door[0] + 2.5, y: 74.5, z: 8.5 }), null)
})

test('存档：打到一半的龙、水晶按维度存；/summon 的龙不归战斗管；v34 的存档门关上、重新来一条', () => {
  const w = end()
  w.ticks(30)
  w.d.list[0].vitals.health = 88
  w.d.crystals.push(new Crystal(1.5, 61, 1.5, { bottom: false }))
  w.terrain.dimension = 'overworld'
  w.d.summon(5, 90, 5)
  w.d.crystals.push(new Crystal(9.5, 64, 9.5, { bottom: false }))
  w.ticks(1)
  assert.equal(w.terrain.keep, 0)
  assert.equal(w.d.bar, null)
  const saved = JSON.parse(JSON.stringify(w.d.toJSON())) as DragonsSave
  const r = end(saved)
  r.terrain.dimension = 'overworld'
  r.ticks(1)
  assert.deepEqual([r.d.list.length, r.d.crystals.map((c) => c.pos.x)], [1, [9.5]])
  r.terrain.dimension = 'end'
  r.ticks(2)
  assert.deepEqual([r.d.list[0].vitals.health, r.d.crystals.map((c) => [c.pos.x, c.bottom])], [88, [[1.5, false]]])
  // 还没去过末地就存：什么都没有，不会变成“打过了”
  assert.equal(end().d.toJSON().fight, undefined)
  // v34：门开着，没有记录
  const old = end()
  for (let y = 60; y < 64; y++) old.terrain.updateBlock(0, y, 0, BlockType.bedrock)
  old.terrain.updateBlock(1, 60, 0, S('end_portal'))
  old.ticks(3)
  assert.equal(old.d.fight!.door, 60)
  assert.equal(old.getBlock(1, 60, 0), BlockType.air)
  assert.equal(old.d.list.length, 1)
})

test('召唤出来的龙死了：不开门，也没有龙蛋', () => {
  const w = end({ fight: { killed: true, before: true, door: 60, gates: [] } })
  w.ticks(2)
  assert.equal(w.d.list.length, 0)
  w.d.summon(5, 90, 5)
  w.d.list[0].removed = true
  w.ticks(1)
  assert.deepEqual([w.d.list.length, w.d.fight!.gates.length], [0, 0])
  // 给它回血的水晶被打掉，它也疼
  w.terrain.dimension = 'overworld'
  w.d.summon(5, 90, 5)
  const near = new Crystal(5.5, 90, 5.5)
  w.d.crystals.push(near)
  const loose = w.d.list[0]
  for (let i = 0; i < 400 && loose.healer !== near; i++) w.ticks(1)
  assert.equal(loose.healer, near)
  loose.pos = { x: 5, y: 120, z: 5 } // 远一点，只看疼的那 10 点
  for (const p of loose.partList) p.y = 120
  w.d.hitCrystal(near, { byPlayer: true })
  assert.equal(loose.vitals.health, 190)
})

test('原版存档的 DragonFight：打死过的带过来，已经开了的门认得出；没打死过就从头来', () => {
  assert.equal(dragonFight(undefined), undefined)
  assert.equal(dragonFight({ DragonKilled: 0, PreviouslyKilled: 0, Gateways: Int32Array.from([1, 2]) } as never), undefined)
  const left = Array.from({ length: 18 }, (_, i) => i)
  const f = dragonFight({ DragonKilled: 1, PreviouslyKilled: 1, Gateways: Int32Array.from(left) } as never)!
  assert.deepEqual([f.killed, f.before, f.door, f.left], [true, true, null, left])
  assert.deepEqual(f.gates, [18, 19].map((n) => ({ at: gatewayAt(n), exit: null })))
  // 复活过、还没打死：以前打死过，这次只给 500
  assert.equal(dragonFight({ DragonKilled: 0, PreviouslyKilled: 1 } as never)!.killed, false)
  // 读进来还没去末地就存，不会丢
  const w = end({ fight: f })
  assert.equal(w.d.toJSON().fight!.killed, true)
})
