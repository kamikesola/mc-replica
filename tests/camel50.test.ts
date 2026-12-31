/**
 * v50：骆驼和原版比（tests/fixtures/camel50.json，tools/vanilla/make-camel-fixture.py 从原版服务端里跑出来的）。
 * 没人骑的时候想去哪不在这里比。游戏里那一层在 camelPlay50.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { collisionBoxes } from '../src/control/shapes'
import { loadMob } from '../src/entity/bestiary'
import type { Camel } from '../src/entity/camel'
import { leaveSpot } from '../src/entity/fleet'
import type { MobWorld } from '../src/entity/mob'
import { sitting } from '../src/entity/vehicle'
import { BlockType, parseState } from '../src/terrain/blocks'

const F = JSON.parse(readFileSync(process.env.F50 ?? new URL('./fixtures/camel50.json', import.meta.url), 'utf8'))
type Region = [number, number, number, number, number, number, string]
const DIRT = parseState('minecraft:dirt')!
const near = (a: number, b: number, eps: number, what: string) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a}，原版 ${b}`)

/** 原版那边是超平坦：y −61 以下是实心的 */
function world(regions: Region[] = []): MobWorld {
  const cells = new Map<string, number>()
  for (const [x0, x1, y0, y1, z0, z1, s] of regions) for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) cells.set(`${x},${y},${z}`, parseState(`minecraft:${s}`)!)
  const block = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (y <= -61 ? DIRT : BlockType.air)
  return { block, shape: (x, y, z) => collisionBoxes(block(x, y, z)), minY: -64, player: null, setBlock: () => {}, grass: { tall: 0, dirt: 0 }, drop: () => {}, random: () => 0.999, adultNear: () => null }
}
function camel(nbt: string): Camel {
  const num = (k: string) => Number(new RegExp(`[{,]${k}:(-?[\\d.]+)`).exec(nbt)?.[1] ?? 0)
  const m = loadMob({
    kind: 'camel', x: 100.5, y: 200, z: 100.5, yaw: 0, health: num('Health') || 32, age: num('Age'), love: num('InLove'),
    camel: { sits: false, pose: 53, ...(/saddle/.test(nbt) ? { saddle: { item: 'minecraft:saddle', count: 1 } } : {}) }
  }) as Camel
  m.goals.choose = () => {}
  return m
}

test('骑着骆驼走、冲、坐下、站起来：每 tick 在哪、多快、什么姿势、还要歇多久、前后两个人坐在哪都和原版一样', () => {
  let ticks = 0
  const seen = { dash: 0, sit: 0, stand: 0, fast: 0 }
  for (const [name, out] of F.hump as [string, string][]) {
    const [regions, at, nbt, n, keys] = F.scenes[name] as [Region[], number[], string, number, string]
    const w = world(regions)
    const h = camel(nbt)
    h.body.pos = { x: at[0], y: at[1], z: at[2] }
    h.body.prevPos = { ...h.body.pos }
    h.yaw = h.headYaw = Math.fround(at[3])
    const [a, b] = [{}, {}]
    if (n > 0) h.riders.push(a)
    if (n > 1) h.riders.push(b)
    h.vitals.causeFallDamage = () => {}
    const rows = out.split(';').slice(0, -1).map((r) => r.split(',').map(Number))
    keys.split(';').forEach((k, i) => {
      const q = rows[i]
      const [left, forward, yaw, pitch, jump, sprint, act] = k.split(',').map(Number)
      if (act === 1) h.sitDown()
      if (act === 2) h.standUp()
      if (act === 3) h.rise()
      h.reins = n && h.saddle ? { left: Math.fround(left), forward: Math.fround(forward), yaw: Math.fround(yaw), pitch: Math.fround(pitch), sprint: !!sprint } : null
      if (jump >= 0 && h.saddle && !h.rooted && !h.cooling) {
        h.jump(jump)
        h.jumped()
        seen.dash++
      }
      h.tick(w)
      const on = `${name} 第 ${i} tick`
      near(h.pos.x, q[0], 3e-5, on + ' x')
      near(h.pos.y, q[1], 3e-5, on + ' y')
      near(h.pos.z, q[2], 3e-5, on + ' z')
      near(h.velocity.x, q[3], 3e-6, on + ' vx')
      near(h.velocity.y, q[4], 3e-6, on + ' vy')
      near(h.velocity.z, q[5], 3e-6, on + ' vz')
      assert.deepEqual([h.body.onGround, h.sits, h.shifting, h.dashing].map(Number), [q[6], q[7], q[8], q[10]], on + ' 着地、坐着、换姿势、在冲')
      assert.equal(h.poseAge, q[9], on + ' 换姿势多久')
      assert.equal(h.cooling, q[11], on + ' 歇多久')
      near(h.yaw, q[12], 1e-3, on + ' 朝向')
      near(h.body.body.height, q[13], 1e-6, on + ' 多高')
      ;[a, b].slice(0, n).forEach((r, j) => {
        const p = h.seat(sitting('player'), r)
        ;[p.x, p.y, p.z].forEach((v, d) => near(v, q[14 + j * 3 + d], 3e-5, `${on} 第 ${j + 1} 个人 ${'xyz'[d]}`))
      })
      if (h.sits) seen.sit++
      else if (h.shifting) seen.stand++
      if (sprint && !h.cooling) seen.fast++
      ticks++
    })
  }
  assert.ok(ticks > 3000 && Object.values(seen).every((v) => v > 20), JSON.stringify({ ticks, ...seen }))
})

test('下骆驼站哪：坑坑洼洼的 30 种，站着的、坐着的', () => {
  assert.equal(F.off.length, 30)
  for (const [name, out] of F.off as [string, string][]) {
    const [regions, at, sit] = F.scenes[name] as [Region[], number[], number]
    const h = camel('{}')
    h.body.pos = { x: at[0], y: at[1], z: at[2] }
    h.yaw = Math.fround(at[3])
    if (sit) h.sitDown()
    const got = leaveSpot(world(regions), h, 0.6, [1.8, 1.5], 0).at
    out.split(',').map(Number).forEach((v, i) => near([got.x, got.y, got.z][i], v, 2e-5, `${name} ${'xyz'[i]}`))
  }
})

test('右键 160 种：装鞍、骑上去、喂仙人掌，变成什么样，手上剩什么', () => {
  const did = { ride: 0, saddle: 0, fed: 0, open: 0 }
  for (const [q, out, left] of F.tap as string[][]) {
    const [nbt, held, sneak, sit] = q.split(' ')
    const m = camel(nbt)
    m.world = world()
    if (sit === '1') m.sitDown()
    const it = /id:(\w+),count:(\d+)/.exec(held)
    const item = it && `minecraft:${it[1]}`
    const was = !!m.saddle
    const got = m.use(world(), { item, sneaking: sneak === '1', by: 'me' })
    const [, saddled, riding, health, sits] = out.split(',')
    assert.equal(!!got?.ride, riding === 'true', `${q} 骑上去`)
    assert.equal(!!m.saddle, saddled === 'true', `${q} 鞍`)
    near(m.vitals.health, Number(health), 1e-6, `${q} 血`)
    assert.equal(m.sits, sits === '1', `${q} 坐着`)
    assert.equal(m.love, Number(/InLove=(\d+)/.exec(out)?.[1] ?? 0), `${q} 心情`)
    assert.equal(m.age, Number(/[,]Age=(-?\d+)/.exec(out)![1]), `${q} 多大`)
    const n = Number(it?.[2] ?? 0) - (got?.take ?? 0)
    assert.equal(n > 0 ? `${item}*${n}` : '-', left, `${q} 手上`)
    if (got?.ride) did.ride++
    else if (got?.open) did.open++
    else if (!was && m.saddle) did.saddle++
    else if (got) did.fed++
  }
  assert.ok(Object.values(did).every((n) => n > 4), JSON.stringify(did))
})

test('多大、多少血、跑多快；挨一下马上站起来', () => {
  for (const [q, out] of F.measure as [string, string][]) {
    const [nbt, sit] = q.split(' ')
    const m = camel(nbt)
    if (sit === '1') m.sitDown()
    const b = m.body.body
    const [w, h, eye, health, speed, step, jump] = out.split(',').map(Number)
    for (const [a, v] of [[b.width, w], [b.height, h], [b.eye, eye], [m.vitals.maxHealth, health], [m.movementSpeed, speed], [m.body.stepHeight, step], [m.type.attributes!.jump_strength!, jump]]) near(a, v, 1e-6, q)
  }
  for (const [q, out] of F.bump as [string, string][]) {
    const m = camel('{}')
    m.sitDown()
    m.hurtBy('generic', Number(q), {})
    const [sits, shifting, health] = out.split(',').map(Number)
    assert.deepEqual([Number(m.sits), Number(m.shifting), m.vitals.health], [sits, shifting, health], `挨 ${q}`)
  }
})
