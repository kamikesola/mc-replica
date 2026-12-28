import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { lineOfSight } from '../src/entity/clip'
import { visibility, type MobPlayer } from '../src/entity/mob'
import { Dragon, type DragonWorld, PARTS, type PartName } from '../src/entity/dragon/dragon'
import { closestNode, dragonNodes, findDragonPath } from '../src/entity/dragon/graph'
import { PHASES } from '../src/entity/dragon/phases'
import { NAME_BY_STATE, BlockType, parseState } from '../src/terrain/blocks'
import { podium } from '../src/terrain/endPortal'
import { LegacyRandomSource } from '../src/terrain/worldgen/random/LegacyRandomSource'
import { AABB, type Vec3 } from '../src/control/physics'
import { collisionBoxes } from '../src/control/shapes'
import { Crystal } from '../src/entity/dragon/crystal'
import { DragonFight, type FightWorld } from '../src/entity/dragon/fight'
import { gatewayAt, gatewayExit, gatewayOrder, type Cell } from '../src/terrain/gateway'
import { linkGateway } from '../src/terrain/worker/gateway'
import { chunkSource } from '../src/terrain/worker/surface'
import { Worldgen } from '../src/terrain/worldgen'
import { spikesFor } from '../src/terrain/worldgen/feature/end'
import { vanillaPack } from './loadDatapack'

/** 末影龙（v35）：和原版服务端对照（tools/vanilla/make-dragon-fixture.py） */

type Case = { in: string[]; out: string[] }
const F = JSON.parse(readFileSync(process.env.F35 ?? new URL('./fixtures/dragon35.json', import.meta.url), 'utf8')) as Record<string, Record<string, Case>>
const cases = (k: string) => Object.entries(F[k])
const nums = (s: string) => s.split(',').map(Number)
const list = (s: string) => s.split(';').filter(Boolean)

/** 原版那边的场地：平坦世界（最上面是 y = -61），正中间一座没开的门（底在 62），几根柱子只有顶上一格 */
function arena(tops: string) {
  const cells = new Map<string, number>()
  for (const [x, y, z, s] of podium(0, 62, 0, false)) cells.set(`${x},${y},${z}`, s)
  for (const t of tops === '-' ? [] : list(tops)) {
    const [x, z, y] = nums(t)
    cells.set(`${x},${y},${z}`, BlockType.stone)
  }
  const block = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (y < -60 ? BlockType.stone : BlockType.air)
  const top = (x: number, z: number) => {
    let y = 120
    while (block(x, y, z) === BlockType.air) y--
    return y + 1
  }
  return { cells, block, top }
}

function world(tops: string, crystals: number, o: Partial<DragonWorld> = {}): DragonWorld & { block(x: number, y: number, z: number): number } {
  const a = arena(tops)
  const shape = (x: number, y: number, z: number) => collisionBoxes(a.block(x, y, z))
  return {
    player: null,
    fighting: () => true,
    crystals: () => crystals,
    top: a.top,
    podium: () => ({ x: 0, y: a.top(0, 0), z: 0 }),
    sees: (p: Vec3, q: Vec3) => lineOfSight(shape as never, p, q),
    isAir: (x: number, y: number, z: number) => a.block(x, y, z) === BlockType.air,
    block: a.block,
    smash: (x: number, y: number, z: number) => a.cells.delete(`${x},${y},${z}`),
    visibility,
    griefing: true,
    shoot: () => {},
    breathe: () => () => {},
    touch: () => [],
    xp: () => {},
    crystalNear: () => null,
    ...o
  } as never
}
const man = (x: number, y: number, z: number): MobPlayer => ({ x, y, z, eyeY: y + Math.fround(1.62), held: null, alive: true, targetable: true, width: 0.6, height: Math.fround(1.8) })

test('24 个路口在哪、离哪个最近', () => {
  for (const [name, { in: [, tops], out }] of cases('nodes').map(([n, c]) => [n, { in: ['', ...c.in], out: c.out }] as const)) {
    const a = arena(tops)
    const nodes = dragonNodes(a.top)
    assert.deepEqual(nodes.map((n) => `${n.x},${n.y},${n.z}`), list(out[0]), name)
    for (const [i, inner] of [[1, true], [2, false]] as const)
      assert.deepEqual(Array.from({ length: 40 }, (_, k) => closestNode(nodes, ((k * 37) % 141) - 70, 60 + ((k * 13) % 60), ((k * 53) % 141) - 70, inner)), nums(out[i]).slice(0, 40), `${name} ${inner}`)
  }
})

test('从一个路口飞到另一个：经过哪些', () => {
  for (const [name, { in: [crystals, from, to, extra, tops], out }] of cases('path')) {
    const nodes = dragonNodes(arena(tops).top)
    const [x, y, z] = extra === '-' ? [] : nums(extra)
    const p = findDragonPath(nodes, +from, +to, crystals === '0', extra === '-' ? null : { x, y, z })
    assert.deepEqual(p ? p.nodes.map((n) => `${n.x},${n.y},${n.z}`) : ['-'], list(out[0]), name)
  }
})

test('飞：每 tick 在哪、朝哪、哪个阶段、头在哪；吐的火球、喷的龙息', () => {
  let ticks = 0
  for (const [name, { in: [seed, at, phase, crystals, total, tops, moves], out }] of cases('fly')) {
    const [x, y, z, yaw] = nums(at)
    const d = new Dragon(x, y, z, Math.fround(yaw))
    d.headYaw = 2.5
    d.random = new LegacyRandomSource(BigInt(seed))
    const made: string[] = []
    let now = 0
    const note = (kind: string, p: { x: number; y: number; z: number }, v = { x: 0, y: 0, z: 0 }) => made.push([now, kind, ...[p.x, p.y, p.z, v.x, v.y, v.z].map((n) => n.toFixed(6))].join())
    const w = world(tops, +crystals, {
      shoot: (p, v) => note('dragon_fireball', p, { x: v.x * 0.1, y: v.y * 0.1, z: v.z * 0.1 }),
      breathe: (p) => (note('area_effect_cloud', p), () => {})
    })
    d.setPhase(PHASES[+phase])
    const steps = new Map(list(out[0]).map((s) => [+s.split(':')[0], nums(s.split(':')[1])]))
    const walk = new Map(moves === '-' ? [] : list(moves).map((m) => [+m.split(':')[0], nums(m.split(':')[1])]))
    for (; now < +total; now++) {
      const p = walk.get(now)
      if (p) w.player = man(p[0], p[1], p[2])
      d.age++
      d.live(w)
      const v = steps.get(now)
      if (!v) continue
      const h = d.parts.head
      const mine = [d.pos.x, d.pos.y, d.pos.z, d.yaw, PHASES.indexOf(d.phase.name), d.flap, d.turn, h.x, h.y, h.z]
      const bad = mine.findIndex((n, i) => Math.abs(n - v[i]) > (i === 4 ? 0 : 1e-5))
      assert.equal(bad, -1, `${name} 第 ${now} tick 第 ${bad} 个数：${mine[bad]} ≠ ${v[bad]}（阶段 ${d.phase.name}）`)
    }
    assert.deepEqual(made, list(out[1]).map((m) => m.split(',').map((q, i) => (i < 2 ? q : (+q).toFixed(6))).join()), name)
    assert.equal(d.vitals.health, +out[2], name)
    ticks += +total
  }
  assert.ok(ticks > 10000)
})

test('挨打：打哪一块、什么打的、还剩多少血、换不换阶段', () => {
  const TYPE: Record<string, string> = { player: 'player_attack', arrow: 'arrow', zombie: 'mob_attack', explosion: 'explosion' }
  for (const [name, { in: [phase, seq], out }] of cases('hurt')) {
    const d = new Dragon(0, 90, 0)
    d.setPhase(PHASES[+phase])
    const mine = list(seq).map((s) => {
      const [part, type, amount, wait] = s.split('/')
      const ok = d.hurt(PARTS[+part] as PartName, TYPE[type], Math.fround(+amount), { byPlayer: type === 'player' || type === 'arrow' })
      for (let i = 0; i < +wait; i++) if (d.vitals.invulnerableTime > 0) d.vitals.invulnerableTime--
      return [ok, d.vitals.health, PHASES.indexOf(d.phase.name)]
    })
    list(out[0]).forEach((s, i) => {
      const [ok, health, ph] = s.split(',')
      assert.ok(mine[i][0] === (ok === 'true') && Math.abs(+mine[i][1] - +health) < 1e-4 && mine[i][2] === +ph, `${name} 第 ${i} 下 ${list(seq)[i]}：${mine[i]} ≠ ${s}`)
    })
  }
})

test('撞上方块：哪些碎了，有没有卡住', () => {
  for (const [name, { in: [, blocks], out }] of cases('walls')) {
    const d = new Dragon(100, 90, 100)
    const cells = list(blocks).map((b) => b.split(','))
    const w = world('-', 0)
    const at = new Map(cells.map(([x, y, z, n]) => [`${+x + 100},${+y + 80},${+z + 100}`, parseState(`minecraft:${n}`)!]))
    w.block = (x, y, z) => at.get(`${x},${y},${z}`) ?? 0
    w.smash = (x, y, z) => at.delete(`${x},${y},${z}`)
    assert.equal(String(d.crash(w, new AABB(100.2, 80.1, 100.3, 102.9, 82.6, 102.2))), out[0], name)
    // 火不算：原版那边一放下就灭了（下面没有东西）
    cells.forEach(([x, y, z, n], i) => /fire/.test(n) || assert.equal(at.has(`${+x + 100},${+y + 80},${+z + 100}`), out[1][i] === '1', `${name} ${n}`))
    // 不许生物改方块：什么都撞不碎，碰到就卡住
    w.griefing = false
    const left = at.size
    d.crash(w, new AABB(100.2, 80.1, 100.3, 102.9, 82.6, 102.2))
    assert.equal(at.size, left)
  }
})

test('翅膀扇到的往外飞，飞着的时候掉 5 点', () => {
  for (const [name, { in: [yaw, phase, at], out }] of cases('wing')) {
    const d = new Dragon(0, 90, 0, +yaw)
    d.setPhase(PHASES[+phase])
    Object.assign(d.parts.body, { x: 0.3, y: 90, z: -0.2 })
    const [x, y, z] = nums(at)
    let [push, health] = [{ x: 0, y: 0, z: 0 }, 100]
    d.sweep(world('-', 0), [{ pos: { x, y: 90 + y, z }, push: (v) => (push = v), hurt: (n) => (health -= n) }])
    nums(out[0]).slice(0, 3).forEach((v, i) => assert.ok(Math.abs([push.x, push.y, push.z][i] - v) < 1e-6, `${name}：${JSON.stringify(push)} ≠ ${out[0]}`))
    assert.equal(health, PHASES[+phase] === 'holding' ? 95 : 100)
  }
})

test('折跃门按什么顺序开', () => {
  for (const [name, { in: [seed], out }] of cases('order')) assert.deepEqual(gatewayOrder(BigInt(seed)), JSON.parse(out[0]), name)
  for (const [i, c] of Object.values(F.gate).entries()) assert.deepEqual(gatewayAt(i), c.in.map(Number))
})

test('二十座折跃门各通到哪，人出来站在哪', { skip: vanillaPack() ? false : '没有原版数据包' }, () => {
  for (const [name, { in: at, out }] of cases('gate')) {
    const wg = new Worldgen([vanillaPack()!])
    wg.setSeed(BigInt(out[0]))
    const s = wg.getSettings('minecraft:end')
    const src = chunkSource(wg, 'minecraft:end', s)
    const r = linkGateway(src, s, at.map(Number) as Cell)
    const cells = new Map<string, number>()
    for (let i = 0; i < r.cells.length; i += 4) cells.set(`${r.cells[i]},${r.cells[i + 1]},${r.cells[i + 2]}`, r.cells[i + 3])
    const block = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (y < 0 || y >= s.height ? 0 : src.withDecorations(x >> 4, z >> 4)[y * 256 + (z & 15) * 16 + (x & 15)])
    assert.equal(r.door.join(), out[1], name)
    assert.equal(gatewayExit({ block, empty: () => false, minY: 0, maxY: 255 }, r.door).join(), out[2], name)
  }
})

/** 一座末地：只有一片末地石和门 */
function endWorld(seed = 20261224n) {
  const cells = new Map<string, number>()
  const booms: string[] = []
  const w: FightWorld & { cells: typeof cells; booms: string[] } = {
    cells,
    booms,
    seed,
    spikes: spikesFor(seed),
    crystals: [],
    ready: () => true,
    watching: () => true,
    get: (x, y, z) => cells.get(`${x},${y},${z}`) ?? (y <= 60 ? BlockType.end_stone : BlockType.air),
    set: (x, y, z, s) => void cells.set(`${x},${y},${z}`, s),
    minY: 0,
    maxY: 255,
    explode: (x, y, z, r, blocks) => void booms.push(`${x},${y},${z},${r},${blocks}`),
    raise: (s) => void cells.set(`${s.x},${s.height},${s.z}`, BlockType.bedrock)
  }
  for (const s of w.spikes) w.raise(s)
  return w
}

test('一整场：第一次来放门、水晶和龙；打死了开门、开折跃门、放龙蛋；第二次没有龙蛋', () => {
  const w = endWorld()
  const f = new DragonFight()
  assert.equal(f.toJSON(), undefined)
  f.tick(w)
  assert.equal(w.crystals.length, 10)
  assert.ok(w.crystals.every((c) => c.bottom && !c.safe && !c.beam))
  const door = f.door!
  assert.equal(NAME_BY_STATE[w.get(1, door, 0)!], 'minecraft:air') // 门关着
  assert.deepEqual([f.dragon!.pos.y, f.dragon!.phase.name, f.killed, f.bar], [128, 'holding', false, 1])
  for (let i = 0; i < 100; i++) f.tick(w)
  assert.equal(f.alive, 10)
  // 打掉一个：马上重新数
  const c = w.crystals.pop()!
  c.removed = true
  f.crystalGone(w, c, null)
  assert.equal(f.alive, 9)
  // 存起来再读回来
  const back = new DragonFight(JSON.parse(JSON.stringify(f.toJSON())))
  assert.deepEqual([back.door, back.killed, back.dragon!.pos], [door, false, f.dragon!.pos])
  f.slain(w)
  assert.deepEqual([f.killed, f.before, f.dragon, f.bar, f.gates.length], [true, true, null, null, 1])
  assert.equal(NAME_BY_STATE[w.get(1, door, 0)!], 'minecraft:end_portal')
  assert.equal(NAME_BY_STATE[w.get(0, door + 4, 0)!], 'minecraft:dragon_egg')
  const at = gatewayAt(gatewayOrder(w.seed)[19])
  assert.deepEqual(f.gates[0], { at, exit: null })
  assert.equal(NAME_BY_STATE[w.get(...at)!], 'minecraft:end_gateway')
  assert.equal(w.get(at[0], at[1] + 2, at[2]), BlockType.bedrock)
  // 第二条
  w.cells.delete(`0,${door + 4},0`)
  f.killed = false
  f.slain(w)
  assert.equal(w.get(0, door + 4, 0), BlockType.air)
  assert.equal(f.gates.length, 2)
  // 二十座开完了就没有了
  for (let i = 0; i < 18; i++) assert.ok(f.openGate(w))
  assert.equal(f.openGate(w), null)
})

test('复活：每一步在第几 tick，光打到哪，柱子和水晶什么时候回来', () => {
  const [seed, steps] = F.respawn.all.out
  const w = endWorld(BigInt(seed))
  const f = new DragonFight({ killed: true, before: true, door: 70, gates: [] })
  const four = [[0, -3], [3, 0], [0, 3], [-3, 0]].map(([x, z]) => new Crystal(x + 0.5, 71, z + 0.5, { bottom: false }))
  w.crystals.push(...four.slice(0, 3))
  assert.equal(f.tryRespawn(w), false)
  w.crystals.push(four[3])
  assert.equal(f.tryRespawn(w), true)
  const ORDER = ['start', 'prepare', 'pillars', 'dragon']
  const mine: string[] = []
  for (let t = 0, last = ''; t < 700; t++) {
    const up = w.crystals.filter((c) => !four.includes(c))
    const b = four[0].beam
    const now = [f.step ? ORDER.indexOf(f.step) : '-', four.filter((c) => !c.removed).length, b ? `${b.x},${b.y},${b.z}` : '-', up.length, up.map((c) => (c.beam ? '+' : '-')).join(''), f.killed, !!f.dragon].join()
    if (now !== last) mine.push(`${t}:${now}`)
    last = now
    if (t && !f.step) break
    f.tick(w)
  }
  // 最后一格是门那里的方块：原版一开始就关上了
  assert.deepEqual(mine, list(steps).map((s) => s.replace(/,[a-z_]+$/, '')))
  assert.equal(NAME_BY_STATE[w.get(1, 70, 0)!], 'minecraft:air')
  assert.deepEqual(w.booms.slice(0, 10), w.spikes.map((s) => `${s.x + 0.5},${s.height},${s.z + 0.5},5,true`))
  assert.equal(w.booms.length, 14)
})

test('复活到一半打掉四个里的一个：停下，门又开了，柱子上的水晶打得坏了；存档重开接着来', () => {
  const w = endWorld()
  const f = new DragonFight({ killed: true, before: true, door: 70, gates: [] })
  const four = [[0, -3], [3, 0], [0, 3], [-3, 0]].map(([x, z]) => new Crystal(x + 0.5, 71, z + 0.5, { bottom: false }))
  w.crystals.push(...four)
  f.tryRespawn(w)
  for (let i = 0; i < 200; i++) f.tick(w)
  assert.ok(w.crystals.slice(4).length > 0 && w.crystals.slice(4).every((c) => c.safe))
  // 重开：从头再来一遍（原版也是）
  const again = new DragonFight(JSON.parse(JSON.stringify(f.toJSON())))
  again.tick(w)
  assert.equal(again.step, 'prepare')
  four[1].removed = true
  f.crystalGone(w, four[1], null)
  assert.deepEqual([f.step, f.killed], [null, true])
  assert.ok(w.crystals.slice(4).every((c) => !c.safe && !c.beam))
  assert.equal(NAME_BY_STATE[w.get(1, 70, 0)!], 'minecraft:end_portal')
})

test('冲过去：要去的地方在 150 格以外就不冲了，近一点的接着冲', () => {
  const go = (far: number) => {
    const d = new Dragon(0, 100, 0, 0)
    d.random = new LegacyRandomSource(1n)
    d.setPhase('charging')
    d.phase.target = { x: 0, y: 100, z: -far }
    const w = world('-', 0)
    for (let i = 0; i < 13; i++) d.live(w)
    return d.phase.name
  }
  assert.equal(go(200), 'holding')
  assert.equal(go(140), 'charging')
})
