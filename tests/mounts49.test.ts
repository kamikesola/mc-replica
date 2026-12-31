/**
 * v49：骑猪、骑炽足兽和原版比（tests/fixtures/mounts49.json，tools/vanilla/make-mount-fixture.py 从原版服务端里跑出来的）。
 * 走哪条路、目标怎么抢不在这里比。游戏里那一层在 mountsPlay49.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { collisionBoxes } from '../src/control/shapes'
import { loadMob } from '../src/entity/bestiary'
import type { Mob, MobSave, MobWorld } from '../src/entity/mob'
import { flick, isLured, type Lured } from '../src/entity/mount'
import { leaveSpot } from '../src/entity/fleet'
import { Strider } from '../src/entity/strider'
import { sitting } from '../src/entity/vehicle'
import type { MobKind } from '../src/entity/types'
import { BlockType, parseState } from '../src/terrain/blocks'

const F = JSON.parse(readFileSync(process.env.F49 ?? new URL('./fixtures/mounts49.json', import.meta.url), 'utf8'))
type Region = [number, number, number, number, number, number, string]
type Ridden = Mob & Lured
const DIRT = parseState('minecraft:dirt')!
const near = (a: number, b: number, eps: number, what: string) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a}，原版 ${b}`)

/** 原版那边是超平坦：y −61 以下是实心的 */
function world(regions: Region[] = []): MobWorld {
  const cells = new Map<string, number>()
  for (const [x0, x1, y0, y1, z0, z1, s] of regions) for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) cells.set(`${x},${y},${z}`, parseState(`minecraft:${s}`)!)
  const block = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (y <= -61 ? DIRT : BlockType.air)
  return {
    block,
    shape: (x, y, z) => collisionBoxes(block(x, y, z)),
    minY: -64,
    player: null,
    setBlock: () => {},
    grass: { tall: 0, dirt: 0 },
    drop: () => {},
    random: () => 0.999,
    adultNear: () => null
  }
}
function mount(kind: string, nbt: string): Ridden {
  const num = (k: string) => Number(new RegExp(`[{,]${k}:(-?[\\d.]+)`).exec(nbt)?.[1] ?? 0)
  const s: MobSave = { kind: kind as MobKind, x: 100.5, y: 200, z: 100.5, yaw: 0, health: kind === 'pig' ? 10 : 20, ...(num('Saddle') ? { saddled: true } : {}), ...(num('Age') ? { age: num('Age') } : {}), ...(num('InLove') ? { love: num('InLove') } : {}) }
  const m = loadMob(s)
  assert.ok(isLured(m))
  return m
}

test('骑着猪、炽足兽走：平地、台阶、冰、蜂蜜、水、悬崖、岩浆海，每 tick 在哪、多快、冷不冷、人坐在哪都和原版一样', () => {
  let ticks = 0
  const seen = new Set<string>()
  for (const [name, out] of F.trot as [string, string][]) {
    const [regions, kind, at, nbt, stick, keys] = F.scenes[name] as [Region[], string, number[], string, number, string]
    const w = world(regions)
    const h = mount(kind, nbt)
    h.body.pos = { x: at[0], y: at[1], z: at[2] }
    h.body.prevPos = { ...h.body.pos }
    h.yaw = h.headYaw = Math.fround(at[3])
    // 自己不走
    if (h instanceof Strider) (h.goals as unknown as { choose(): void }).choose = () => {}
    h.riders.push({})
    // 有人骑着的时候原版等客户端报了位置才算摔伤，导出数据那边没有客户端：摔伤不在这里比
    h.vitals.causeFallDamage = () => {}
    const rows = out.split(';').slice(0, -1).map((r) => r.split(','))
    keys.split(';').forEach((k, i) => {
      const q = rows[i].map(Number)
      const drives = h.heeds(stick ? h.lure : null, null)
      h.reins = drives ? { left: 0, forward: 0, yaw: Math.fround(Number(k.split(',')[0])), pitch: 0 } : null
      if (q[11] >= 0) Object.assign(h, { boosting: true, boostTime: 0, boostTotal: q[11] })
      if (!drives && !(h instanceof Strider)) (h as unknown as { ai(): void }).ai = () => {}
      h.tick(w)
      const on = `${name} 第 ${i} tick`
      near(h.pos.x, q[0], 3e-5, on + ' x')
      near(h.pos.y, q[1], 3e-5, on + ' y')
      near(h.pos.z, q[2], 3e-5, on + ' z')
      near(h.velocity.x, q[3], 3e-6, on + ' vx')
      near(h.velocity.y, q[4], 3e-6, on + ' vy')
      near(h.velocity.z, q[5], 3e-6, on + ' vz')
      assert.equal(h.body.onGround, q[6] === 1, on + ' 着地')
      if (h instanceof Strider) assert.equal(h.cold, q[7] === 1, on + ' 冷')
      const p = h.seat(sitting('player'))
      near(p.y, q[9], 3e-5, on + ' 人坐多高')
      if (h.boosting) seen.add('快跑')
      if (h.body.inLava) seen.add('岩浆')
      ticks++
    })
  }
  assert.deepEqual([...seen].sort(), ['岩浆', '快跑'].sort())
  assert.ok(ticks > 3000, `只比了 ${ticks} tick`)
})

test('下猪、下炽足兽站哪：坑坑洼洼、岩浆边上的 40 种', () => {
  assert.equal(F.drop.length, 40)
  for (const [name, out] of F.drop as [string, string][]) {
    const [regions, kind, at, look] = F.scenes[name] as [Region[], string, number[], number]
    const h = mount(kind, '{}')
    h.body.pos = { x: at[0], y: at[1], z: at[2] }
    h.yaw = Math.fround(at[3])
    const got = leaveSpot(world(regions), h, 0.6, [1.8, 1.5], Math.fround(look)).at
    out.split(',').map(Number).forEach((v, i) => near([got.x, got.y, got.z][i], v, 2e-5, `${name} ${kind} ${'xyz'[i]}`))
  }
})

test('右键 210 种：装鞍、骑上去、喂它，变成什么样，手上剩什么', () => {
  const did = { ride: 0, saddle: 0, fed: 0 }
  for (const [q, out, left] of F.touch as string[][]) {
    const [kind, nbt, held, sneak] = q.split(' ')
    const m = mount(kind, nbt)
    const it = /id:(\w+),count:(\d+)/.exec(held)
    const item = it && `minecraft:${it[1]}`
    const was = !!m.saddle
    const got = m.use(world(), { item, sneaking: sneak === '1', by: 'me' })
    const [took, saddled, riding] = out.split(',')
    assert.equal(!!got?.ride, riding === 'true', `${q} 骑上去`)
    assert.equal(!!m.saddle, saddled === 'true', `${q} 鞍`)
    if (/InLove=(\d+)/.test(out)) assert.equal(m.love, Number(/InLove=(\d+)/.exec(out)![1]), `${q} 心情`)
    assert.equal(m.age, Number(/[,]Age=(-?\d+)/.exec(out)![1]), `${q} 多大`)
    assert.equal(!!got, took === 'true', q)
    const n = Number(it?.[2] ?? 0) - (got?.take ?? 0)
    assert.equal(n > 0 ? `${item}*${n}` : '-', left, `${q} 手上`)
    if (got?.ride) did.ride++
    else if (!was && m.saddle) did.saddle++
    else if (got) did.fed++
  }
  assert.ok(did.ride > 20 && did.saddle > 4 && did.fed > 10, JSON.stringify(did))
})

test('甩杆子：掉多少耐久，用坏了剩一根钓鱼竿；拿错了没用', () => {
  for (const [q, out] of F.flick as [string, string][]) {
    const [kind, stick, used] = q.split(' ')
    const m = mount(kind, '{Saddle:1b}')
    const st = { item: `minecraft:${stick}`, count: 1, damage: Number(used) }
    const got = flick(m, st, () => 0)
    const [ok, now] = out.split(',')
    assert.equal(!!got, ok === 'true', q)
    const left = got ?? st
    assert.equal(`${left.item}!${left.damage ?? 0}`, now, q)
    assert.equal(m.boosting, !!got)
    assert.equal(flick(m, st, () => 0), null, '正在跑的时候再甩没用')
  }
})

test('多大、坐在背上多高', () => {
  for (const [q, out] of F.size as [string, string][]) {
    const m = mount(...(q.split(' ') as [string, string]))
    const b = m.body.body
    const [w, h, eye, health, speed, step] = out.split(',').map(Number)
    for (const [a, v] of [[b.width, w], [b.height, h], [b.eye, eye], [m.vitals.maxHealth, health], [m.movementSpeed, speed], [m.body.stepHeight, step]]) near(a, v, 1e-6, q)
  }
  for (const [q, out] of F.sit as [string, string][]) {
    const p = mount(...(q.split(' ') as [string, string])).seat(sitting('player'))
    out.split(',').slice(0, 3).map(Number).forEach((v, i) => near([p.x, p.y, p.z][i], v, 2e-5, q))
  }
})

test('没人管的掉下来，背上还有一只：石头、岩浆、干草、黏液块、蜂蜜，从七种高度，各掉多少血', () => {
  assert.equal(F.plunge.length, 77)
  for (const [q, out] of F.plunge as [string, string][]) {
    const [kind, floor, high] = q.split(' ')
    const [m, top] = [mount(kind, '{}'), mount('strider', '{}')]
    for (const x of [m, top]) x.vitals.baseHealth = x.vitals.health = 100
    m.body.pos = { x: 0.5, y: 150 + Number(high), z: 0.5 }
    m.riders.push(top)
    ;(m as unknown as { ai(): void }).ai = () => {}
    const w = world([[0, 0, 150, 150, 0, 0, floor]])
    for (let n = 1; n < 200 && m.vitals.health === 100 && !(m.body.onGround && n > 5); n++) m.tick(w)
    const [a, b, y] = out.split(',').map(Number)
    assert.deepEqual([100 - m.vitals.health, 100 - top.vitals.health], [a, b], q)
    near(m.pos.y, y, 3e-5, q)
  }
})
