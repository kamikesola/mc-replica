import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { collisionBoxes } from '../src/control/shapes'
import { Arrow, type ArrowTarget, type ArrowWorld } from '../src/entity/arrow'
import { createMob } from '../src/entity/bestiary'
import { Boat, BOAT_KINDS, type BoatStatus, type BoatWorld } from '../src/entity/boat'
import { nudge } from '../src/entity/crowd'
import { leaveSpot } from '../src/entity/fleet'
import { mobTarget } from '../src/entity/monster'
import { riptideStrength, Trident } from '../src/entity/trident'
import { sitting } from '../src/entity/vehicle'
import { enchantDamage } from '../src/items/enchant'
import { isItem, type ItemStack } from '../src/items/items'
import { faces, piercesShield, RAISE, shieldWear } from '../src/control/guard'
import { riptidePush } from '../src/control/spear'
import { DAMAGE } from '../src/player/vitals'
import { BlockType, parseState } from '../src/terrain/blocks'

const F = JSON.parse(readFileSync(process.env.F38 ?? new URL('./fixtures/boat38.json', import.meta.url), 'utf8'))
type Region = [number, number, number, number, number, number, string]
type Cells = Map<string, number>

const DIRT = parseState('minecraft:dirt')!
/** 原版那边是超平坦：y −61 以下是实心的 */
function scene(regions: Region[]): Cells {
  const m: Cells = new Map()
  for (const [x0, x1, y0, y1, z0, z1, s] of regions) for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) m.set(`${x},${y},${z}`, parseState(`minecraft:${s}`)!)
  return m
}
function world(cells: Cells): BoatWorld & { crushed: string[] } {
  const block = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (y <= -61 ? DIRT : BlockType.air)
  const crushed: string[] = []
  return {
    block,
    shape: (x, y, z) => collisionBoxes(block(x, y, z)),
    minY: -64,
    bodies: () => [],
    boats: [],
    crushed,
    eject: (b) => void (b.riders.length = 0),
    crush: (x, y, z) => {
      crushed.push(`${x},${y},${z}`)
      cells.delete(`${x},${y},${z}`)
    }
  }
}
const STATUS: BoatStatus[] = ['in_water', 'under_water', 'under_flowing_water', 'on_land', 'in_air']
const near = (a: number, b: number, eps: number, what: string) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a}，原版 ${b}`)

test('船：漂、划、掉下来、沉下去、上岸、冰上、河里，每 tick 在哪、朝哪、多快、桨转到哪都和原版一样', () => {
  let ticks = 0
  for (const [name, { in: [regions, at, v, driver, keys], out }] of Object.entries<{ in: [Region[], number[], number[], number, string]; out: string }>(F.boat)) {
    const w = world(scene(regions))
    const b = new Boat('oak_boat', at[0], at[1], at[2])
    b.yaw = Math.fround(at[3])
    b.velocity = { x: v[0], y: v[1], z: v[2] }
    const me = {}
    if (driver) b.riders.push(me)
    const rows = out.split(';').slice(0, -1).map((r) => r.split(','))
    keys.split(';').forEach((k, i) => {
      b.oars = driver && b.riders.length ? { left: k.includes('l'), right: k.includes('r'), forward: k.includes('f'), back: k.includes('b') } : null
      b.tick(w)
      const q = rows[i].map(Number)
      const at = `${name} 第 ${i} tick`
      near(b.pos.x, q[0], 2e-5, at + ' x')
      near(b.pos.y, q[1], 2e-5, at + ' y')
      near(b.pos.z, q[2], 2e-5, at + ' z')
      near(b.yaw, q[3], 1e-3, at + ' 朝向')
      near(b.spin, q[4], 1e-4, at + ' 转速')
      near(b.velocity.x, q[5], 2e-6, at + ' vx')
      near(b.velocity.y, q[6], 2e-6, at + ' vy')
      near(b.velocity.z, q[7], 2e-6, at + ' vz')
      assert.equal(b.status, STATUS[q[8]], at + ' 在哪')
      assert.equal(b.onGround, q[9] === 1, at + ' 着地')
      near(b.paddles[0], q[10], 1e-3, at + ' 左桨')
      near(b.paddles[1], q[11], 1e-3, at + ' 右桨')
      ticks++
    })
  }
  assert.ok(ticks > 3000, `只比了 ${ticks} tick`)
})

const list = <T>(o: Record<string, T>) => Object.entries(o)

test('坐船：一个人、两个人、动物、木筏、带箱子的船，各坐在哪；每种生物坐下去沉多少', () => {
  for (const [kind, out] of F.attach as [string, string][]) near(sitting(kind), Number(out.split(',')[0]), 1e-6, kind)
  assert.equal(sitting('spider'), 0.3125)
  for (const [q, out] of F.seat as [string, string][]) {
    const [kind, yaw, who] = q.split(' ')
    const b = new Boat(kind, 100.5, 200, 100.5)
    b.yaw = Math.fround(Number(yaw))
    const all = who.split(',').map((k) => ({ k }))
    b.riders.push(...all)
    const rows = out.split(';')
    all.forEach((e, i) => {
      const p = b.seat(sitting(e.k), e, /^(pig|cow|chicken)$/.test(e.k))
      rows[i].split(',').map(Number).forEach((v, j) => near([p.x, p.y, p.z][j], v, 2e-6, `${q} 第 ${i} 个`))
    })
  }
})

test('下船：脸朝着的那边，站得住、放得下才去；下面是水、两边都不行就站在船上', () => {
  for (const [name, { in: [regions, at, who, face], out }] of list<{ in: [Region[], number[], string, number]; out: string }>(F.leave)) {
    const b = new Boat('oak_boat', at[0], at[1], at[2])
    b.yaw = Math.fround(at[3])
    const body = who === 'player' ? { width: 0.6, heights: [1.8, 1.5, 0.6] } : { width: createMob(who as 'pig', 0, 0, 0).body.body.width, heights: [createMob(who as 'pig', 0, 0, 0).body.body.height] }
    const got = leaveSpot(world(scene(regions)), b, body.width, body.heights, Math.fround(face))
    const q = out.split(',').map(Number)
    ;[got.at.x, got.at.y, got.at.z, got.height].forEach((v, i) => near(v, q[i], 2e-5, `${name} ${'xyz高'[i]}`))
  }
})

test('盾牌：举了多久、从哪边来、哪种伤害挡得住，掉多少耐久、被不被斧头打掉', () => {
  let stopped = 0
  for (const [q, out] of F.block as [string, string][]) {
    const [type, yaw, ticks, at, amount, by, nbt] = q.split(' ')
    const [stops, hurt, health, left, resting] = out.split(',')
    const [x, , z] = at.split(',').map(Number)
    const known = by !== '-'
    const ok = Number(ticks) >= RAISE && known && !piercesShield(type) && faces({ x: 100.5, z: 100.5 }, Number(yaw), { x, z })
    assert.equal(ok, stops === 'true', q)
    assert.equal(hurt === 'true', !ok, q)
    const was = Number(/damage:(\d+)/.exec(nbt)?.[1] ?? 0)
    const now = was + (ok ? shieldWear(Number(amount)) : 0)
    assert.equal(now >= 336 ? 'gone' : String(now), left, `${q} 耐久`)
    assert.equal(ok && by.endsWith('_axe'), resting === 'true', `${q} 歇不歇`)
    if (ok) assert.equal(Number(health), 20)
    else assert.ok(Number(health) < 20)
    stopped += Number(ok)
  }
  assert.ok(stopped > 12)
  for (const t of ['falling_anvil', 'falling_stalactite']) assert.ok(piercesShield(t))
  assert.ok(Object.keys(DAMAGE).length > 40)
})

/** 原版 nbt → 我们的物品 */
function stack(nbt: string): ItemStack {
  const ench = Object.fromEntries([...nbt.matchAll(/(loyalty|riptide|channeling|impaling):(\d+)/g)].map((m) => [`minecraft:${m[1]}`, Number(m[2])]))
  return { item: 'minecraft:trident', count: 1, ...(Object.keys(ench).length && { ench }) }
}
const arrowWorld = (cells: Cells, targets: ArrowTarget[] = []): ArrowWorld => ({ block: world(cells).block, shape: world(cells).shape, targets: () => targets })

test('三叉戟：飞、进水、插在地里、忠诚几级飞回来多快，每 tick 的位置和速度', () => {
  let n = 0
  for (const [name, { in: [regions, at, v, nbt, owner], out }] of list<{ in: [Region[], number[], number[], string, number[], number]; out: string }>(F.trident)) {
    const eye = { x: owner[0], y: owner[1] + Math.fround(1.62), z: owner[2] }
    const t = new Trident(stack(nbt), at[0], at[1], at[2], null, { eye: () => eye, here: () => true })
    t.velocity = { x: v[0], y: v[1], z: v[2] }
    t.pickup = 'allowed'
    const w = arrowWorld(scene(regions))
    for (const [i, row] of out.split(';').slice(0, -1).entries()) {
      const q = row.split(',')
      t.tick(w)
      ;[t.pos.x, t.pos.y, t.pos.z, t.velocity.x, t.velocity.y, t.velocity.z].forEach((k, j) => near(k, Number(q[j]), 1e-4, `${name} 第 ${i} tick 第 ${j} 个`))
      assert.equal(t.dealt, q[8] === 'true', `${name} 第 ${i} tick 打中过没有`)
      n++
    }
  }
  assert.ok(n > 900)
})

test('三叉戟打中生物：8 点，弹回来一点掉下去，忠诚的接着往回飞；穿刺只对水里的有用', () => {
  for (const [q, out] of F.impale as [string, string][]) {
    const [level, victim] = q.split(' ')
    assert.equal(enchantDamage(stack(`impaling:${level}`), 8, { damage: 'trident', direct: false, victim, directAttacker: 'trident' }), Number(out), q)
  }
  for (const [name, out] of F.strike as [string, string][]) {
    const kind = { s0: 'cow', s1: 'zombie', s2: 'cow' }[name]
    if (!kind) continue // 海龟只有 0.4 高，原版那边从头上飞过去了
    const m = createMob(kind as 'cow', 0.5, -50, 0.5 + (name === 's2' ? 5 : 4))
    const t = new Trident(name === 's2' ? stack('loyalty:1') : stack(''), 0.5, -49.2, 1.5, null, { eye: () => ({ x: 0.5, y: -50 + 1.62, z: 0.5 }), here: () => true })
    t.velocity = { x: 0, y: 0, z: 2.5 }
    const w = arrowWorld(scene([[0, 0, -51, -51, 0, 0, 'stone'], [0, 0, -51, -51, 3, 3, 'stone']]), [mobTarget(m)])
    for (const [i, row] of out.split(';').slice(0, -1).entries()) {
      const q = row.split(',')
      t.tick(w)
      // 打中以后它们自己会被推开、我们这边的牛不动，所以只比三叉戟和血
      ;[t.pos.x, t.pos.y, t.pos.z, t.velocity.x, t.velocity.y, t.velocity.z].forEach((k, j) => near(k, Number(q[j]), 1e-4, `${name} 第 ${i} tick 第 ${j} 个`))
      assert.equal(t.dealt, q[6] === 'true', `${name} 第 ${i} tick`)
      near(m.vitals.health, Number(q[7]), 1e-3, `${name} 血`)
    }
  }
})

test('激流：往看的方向推，1.5 + 每级 0.75', () => {
  let n = 0
  for (const [q, out] of F.spin as [string, string][]) {
    const [level, yaw, pitch, ground, v, ticks, wet] = q.split(' ')
    const [ok, x, y, z, up, spins] = out.split(',')
    const st = stack(level === '0' ? '' : `riptide:${level}`)
    const push = riptideStrength(st)
    const goes = Number(ticks) >= 10 && (push <= 0 || wet === '1')
    assert.equal(goes, ok === 'true', q)
    assert.equal(goes && push > 0, spins === 'true', q)
    if (spins !== 'true') continue
    const d = riptidePush(Number(yaw), Number(pitch), push)
    const [vx, vy, vz] = v.split(',').map(Number)
    near(vx + d.x, Number(x), 2e-6, q)
    near(vy + d.y, Number(y), 2e-6, q)
    near(vz + d.z, Number(z), 2e-6, q)
    near(Number(up), ground === '1' ? 201.2 : 200, 1e-6, q)
    n++
  }
  assert.ok(n > 8)
})

test('二十种船都是原版有的物品', () => {
  assert.equal(BOAT_KINDS.length, 20)
  for (const k of BOAT_KINDS) assert.ok(isItem(`minecraft:${k}`), k)
  assert.ok(new Trident(stack(''), 0, 0, 0, null) instanceof Arrow)
})

test('叠在一起互相推开多少', () => {
  assert.ok(F.nudge.length >= 15)
  for (const [q, out] of F.nudge as [string, string][]) {
    const [x, z] = q.split(' ').map(Number)
    const a = { pos: { x: 100.5, y: 0, z: 100.5 }, velocity: { x: 0, y: 0, z: 0 } }
    const b = { pos: { x: 100.5 + x, y: 0, z: 100.5 + z }, velocity: { x: 0, y: 0, z: 0 } }
    nudge(a, b)
    const v = out.split(',').map(Number)
    ;[a.velocity.x, a.velocity.y, a.velocity.z, b.velocity.x, b.velocity.y, b.velocity.z].forEach((k, i) => near(k, v[i], 1e-6, q))
  }
})
