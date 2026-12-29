/**
 * v25：铁轨和矿车。
 *
 * 和原版服务端对照（tests/fixtures/rails25.json，tools/vanilla/make-rail-fixture.py 导出）：
 *   铁轨：150 个随机铺的（带坡、拆几块、来信号）、三岔口换道、动力铁轨通电多远
 *   矿车：五种车，直道、弯道、环线、坡、动力铁轨、出轨、水里、互相撞、捎上牛，漏斗从箱子下面过，80 条随机的线路
 *   每一 tick 每一格、每辆车的位置、朝向、装了几个都一样
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { EMPTY } from '../src/control/physics'
import { collisionBoxes } from '../src/control/shapes'
import { raycast } from '../src/control/raycast'
import { EntityManager } from '../src/entity'
import { CART_SIZE, cartOnRail, dismountSpot, Minecart, type CartKind, type CartSave, type CartWorld } from '../src/entity/cart'
import { explodedBlocks } from '../src/entity/explosion'
import type { MobWorld } from '../src/entity/mob'
import { bodyBox, pushBody, type Mover } from '../src/entity/move'
import { dispense, type DispenseWorld } from '../src/items/dispenser'
import { WorldSave } from '../src/save/WorldSave'
import { MemoryStore } from '../src/save/store'
import { parseState, propOf } from '../src/terrain/blocks'
import { withMoving } from '../src/terrain/piston'
import { Dir, placement } from '../src/terrain/placement'
import { isConductor } from '../src/terrain/redstone'
import { LegacyRandomSource } from '../src/terrain/worldgen/random/LegacyRandomSource'
import { Bench, replay, type Scenes } from './circuitBench'
import { repoPath } from './loadDatapack'

const F = JSON.parse(readFileSync(repoPath('tests/fixtures/rails25.json'), 'utf8')) as Scenes

const COW = { width: Math.fround(0.9), height: Math.fround(1.4) }
function withCarts(b: Bench): void {
  const carts: Minecart[] = []
  const cows: Mover[] = []
  /** 刚下车的，过一会儿才上得去 */
  const out = new Set<object>()
  const all: (Minecart | Mover)[] = []
  const inside = (c: Minecart, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => !c.removed && c.box.minX < x1 && c.box.maxX > x0 && c.box.minY < y1 && c.box.maxY > y0 && c.box.minZ < z1 && c.box.maxZ > z0
  b.hoppers.carts = (...r) => carts.filter((c) => c.items.length && inside(c, ...r)).map((c) => c.view(() => {}))
  b.cartsOn = (x, y, z) => {
    const on = carts.filter((c) => inside(c, x + 0.2, y, z + 0.2, x + 0.8, y + 0.8, z + 0.8))
    return { count: on.length, fullness: on.find((c) => c.items.length)?.fullness ?? 0 }
  }
  const w: CartWorld = {
    minY: -64,
    shape: withMoving((x, y, z) => (b.get(x, y, z) ? collisionBoxes(b.get(x, y, z)) : EMPTY), (x, y, z) => b.rs.moving(x, y, z)),
    block: (x, y, z) => b.get(x, y, z),
    conductor: (x, y, z) => isConductor(b.get(x, y, z)),
    touched: (x, y, z, s) => b.rs.touched(x, y, z, s),
    bodies: () => cows.map((c) => ({ key: c, box: bodyBox(c.pos, COW), pos: c.pos, velocity: c.velocity, rides: true, tired: out.has(c), riding: carts.some((k) => k.rider === c) })),
    carts,
    hopper: b.hoppers,
    explode: () => {},
    eject: (c, who) => {
      out.add(who)
      Object.assign((who as Mover).pos, dismountSpot(w, c, COW.width, [COW.height]))
    }
  }
  b.makeBody = (kind, [x, y, z], [vx, vy, vz]) => {
    if (kind === 'cow') {
      const cow: Mover = { pos: { x, y, z }, velocity: { x: 0, y: 0, z: 0 }, onGround: false }
      cows.push(cow)
      all.push(cow)
      return pushBody(cow, cow, COW, w, Math.fround(0.6))
    }
    const c = new Minecart(kind as CartKind, x, y, z)
    c.velocity = { x: vx, y: vy, z: vz }
    carts.push(c)
    all.push(c)
    return Object.assign(pushBody(c, c, CART_SIZE, w), {
      tick: () => void (c.removed || c.tick(w)),
      row: () => (c.removed ? null : [c.yaw, ...(c.items.length ? [c.items.reduce((n, i) => n + (i?.count ?? 0), 0)] : [])])
    })
  }
  b.cartAct = (kind, [i, a, s]) => {
    const c = all[Number(i)] as Minecart
    if (kind === 'ride') (all[Number(a)] as Minecart).rider = c
    else if (kind === 'load') {
      const [item, n] = s.split('*')
      c.items[Number(a)] = { item: `minecraft:${item}`, count: Number(n ?? 1) }
    } else {
      c.fuel = Number(a)
      const [x, z] = s.split(',').map(Number)
      c.push = { x, z }
    }
  }
}

test('原版对照：铁轨和矿车，每一 tick 每一格、每辆车', () => {
  const { bad, ticks } = replay(F, withCarts, process.env.ONLY ? new RegExp(process.env.ONLY) : undefined)
  assert.deepEqual(bad.slice(0, 60), [], `${bad.length} 个场景不一样`)
  if (!process.env.ONLY) assert.ok(ticks > 9000, `${ticks}`)
})

// ---------------------------------------------------------------- 游戏里的那一层

const S = (n: string) => parseState(`minecraft:${n}`)!
/** 平地：y < 0 是石头；cells 里另外摆 */
function flat(cells: Record<string, string> = {}) {
  const at = new Map(Object.entries(cells).map(([k, v]) => [k, S(v)]))
  const get = (x: number, y: number, z: number) => at.get(`${x},${y},${z}`) ?? (y < 0 ? S('stone') : S('air'))
  return { get, shape: (x: number, y: number, z: number) => (get(x, y, z) ? collisionBoxes(get(x, y, z)) : EMPTY) }
}
const track = (n: number, kind = 'rail') => Object.fromEntries(Array.from({ length: n }, (_, x) => [`${x},0,0`, `${kind}[shape=east_west]`]))

function manager(w: ReturnType<typeof flat>, loaded = () => true) {
  const log = { broken: [] as [string, boolean][], booms: [] as number[] }
  const em = new EntityManager({
    ready: loaded,
    world: () => ({ shape: w.shape, block: w.get, minY: -64, player: null, random: Math.random, setBlock: () => {}, grass: { tall: 0, dirt: 0 }, drop: () => {}, adultNear: () => null }) as unknown as MobWorld,
    addDrop: () => {},
    cartWorld: () => ({
      shape: w.shape,
      block: w.get,
      minY: -64,
      conductor: () => false,
      touched: () => {},
      explode: (_c, power) => void log.booms.push(power),
      broken: (c, item) => void log.broken.push([c.kind, item]),
      player: () => null,
      ejectPlayer: () => {}
    })
  })
  em.load(new Map())
  return { em, log }
}

test('打矿车：伤害攒过 40 才碎，慢慢打一直打不碎；创造模式一下就没', () => {
  const { em, log } = manager(flat(track(4)))
  const add = (kind: CartKind) => (em.carts.push(new Minecart(kind, 1.5, 0.0625, 0.5)), em.carts[em.carts.length - 1])
  const c = add('minecart')
  for (let i = 0; i < 4; i++) em.hurtCart(c, 1)
  assert.equal(c.removed, false) // 正好 40 还没碎
  em.hurtCart(c, 1)
  assert.deepEqual([c.removed, em.carts.length, log.broken], [true, 0, [['minecart', true]]])
  const slow = add('chest_minecart')
  for (let i = 0; i < 30; i++) {
    em.hurtCart(slow, 1)
    for (let t = 0; t < 10; t++) em.tick() // 每 tick 退 1
  }
  assert.equal(slow.removed, false)
  em.hurtCart(slow, 1, { creative: true })
  assert.deepEqual(log.broken.pop(), ['chest_minecart', false])
})

test('TNT 矿车：停着能打碎；被炸、着火的箭射中就点着或者直接炸', () => {
  const { em, log } = manager(flat(track(4)))
  const add = () => (em.carts.push(new Minecart('tnt_minecart', 1.5, 0.0625, 0.5)), em.carts[em.carts.length - 1])
  const still = add()
  em.hurtCart(still, 5)
  assert.deepEqual([still.removed, log.broken.length, log.booms.length], [true, 1, 0])
  const lit = add()
  em.hurtCart(lit, 1, { ignites: true })
  assert.ok(lit.fuse >= 0 && lit.fuse <= 38, `${lit.fuse}`)
  for (let i = 0; i < 40; i++) em.tick()
  assert.equal(log.booms.length, 1)
  assert.ok(log.booms[0] >= 4 && log.booms[0] <= 4.1)
  const shot = add()
  em.hurtCart(shot, 1, { ignites: true, blast: 9 })
  assert.ok(shot.removed && log.booms.slice(1).length === 1 && log.booms[1] <= 4 + 1.5 * 3)
  // 点着的炸不坏铁轨和铁轨下面的方块
  const cells = track(9)
  const w = flat(cells)
  const rails = (x: number, y: number, z: number) => String(cells[`${x},${y},${z}` as never] ?? '').startsWith('rail')
  const at = { block: w.get, minY: -64, maxY: 320 }
  const hit = (spared?: (x: number, y: number, z: number) => boolean) => new Set(explodedBlocks({ ...at, spared }, 4.5, 0.0625, 0.5, 4, () => 0.5).map((p) => p.join()))
  const bare = hit()
  const kept = hit((x, y, z) => rails(x, y, z) || rails(x, y + 1, z))
  assert.ok(bare.has('4,0,0') && bare.has('4,-1,0'))
  assert.ok(!kept.has('4,0,0') && !kept.has('4,-1,0') && kept.has('4,-1,1'))
})

test('存档：矿车跟着区块存，装的东西、坐在上面的生物一起；区块卸载了再回来还在', async () => {
  let loaded = true
  const { em } = manager(flat(track(12)), () => loaded)
  const chest = new Minecart('chest_minecart', 3.5, 0.0625, 0.5)
  chest.items[4] = { item: 'minecraft:diamond', count: 3 }
  const car = new Minecart('minecart', 1.5, 0.0625, 0.5)
  car.velocity.x = 0.1
  const cow = em.summon('cow', 1.5, 0, 0.5)
  car.rider = cow
  em.carts.push(chest, car)
  em.tick()
  assert.equal(cow.riding, car)
  assert.ok(Math.abs(cow.pos.x - car.pos.x) < 1e-9 && Math.abs(cow.pos.y - car.pos.y - 0.1875) < 1e-6)
  loaded = false
  em.tick()
  assert.deepEqual([em.carts.length, em.mobs.length], [0, 0])
  loaded = true
  em.tick()
  assert.deepEqual([em.carts.length, em.mobs.length], [2, 1])

  const store = new MemoryStore()
  await WorldSave.ensure(store, { id: 'w', name: 'w', seed: '1', settings: '' })
  const { world } = (await WorldSave.open(store, 'w'))!
  const state = { player: null, dayTime: 0, daylightCycle: true }
  await world.save(new Map(), state, undefined, em)
  const back = (await WorldSave.open(store, 'w'))!
  const saved = back.carts.get('0,0') as CartSave[]
  assert.deepEqual(saved.map((s) => [s.kind, s.rider?.kind, s.items?.[4]?.count]), [['chest_minecart', undefined, 3], ['minecart', 'cow', undefined]])
  // 牛只存在车里，不会读出两头
  assert.equal([...(back.entities.get('0,0') ?? []), ...(back.strays.get('0,0') ?? [])].length, 0)
  const two = manager(flat(track(12))).em
  two.load(back.entities, back.strays, back.carts)
  two.tick()
  assert.deepEqual([two.carts.length, two.mobs.length, two.carts[1].rider === two.mobs[0], two.carts[0].items[4]?.item], [2, 1, true, 'minecraft:diamond'])
  // 车没了，下次存就盖掉
  two.carts.length = 0
  two.mobs.length = 0
  two.onSpawns(0, 0, [])
  await back.world.save(new Map(), state, undefined, two)
  assert.equal((await WorldSave.open(store, 'w'))!.carts.size, 0)
})

test('放铁轨、放矿车、准星：铁轨照着看的方向放；铁轨很矮，上面的矿车点得到', () => {
  const w = flat()
  const shape = (yaw: number) => {
    const r = placement({ get: w.get }, { block: S('rail'), clicked: [0, -1, 0], face: Dir.up, hit: [0.5, 0, 0.5], yaw, pitch: 0, sneaking: false })
    return r && propOf(r[0][3], 'shape')
  }
  assert.deepEqual([0, Math.PI / 2, Math.PI, -Math.PI / 2].map(shape), ['north_south', 'east_west', 'north_south', 'east_west'])
  assert.equal(cartOnRail('minecart', 2, 5, 3, S('rail[shape=east_west]')).pos.y, 5.0625)
  assert.equal(cartOnRail('minecart', 2, 5, 3, S('rail[shape=ascending_east]')).pos.y, 5.5625)
  const rail = (x: number, y: number, z: number) => (y < 0 ? true : y === 0 && z === 0 && x >= 0 ? 0.125 : false)
  // 从上面往下看：打在顶面；平着看过去：从上面越过去
  assert.deepEqual(raycast(2.5, 1.125, 0.5, 0, -1, 0, 5, rail), { x: 2, y: 0, z: 0, nx: 0, ny: 1, nz: 0, distance: 1 })
  assert.equal(raycast(-1.5, 0.5, 0.5, 1, 0, 0, 5, rail), null)
  assert.deepEqual([raycast(-1.5, 0.05, 0.5, 1, 0, 0, 5, rail)!.nx, raycast(-1.5, 0.05, 0.5, 1, 0, 0, 5, rail)!.x], [-1, 0])
})

test('发射器放矿车：前面是铁轨、前面下方是铁轨；都没有就吐出来', () => {
  const run = (cells: Record<string, string>, item = 'minecart') => {
    const w = flat({ ...cells, '0,0,0': 'dispenser[facing=east]' })
    const out: (string | number)[] = []
    const be = { kind: 'chest' as const, items: [{ item: `minecraft:${item}`, count: 2 }] }
    const dw = { get: w.get, random: new LegacyRandomSource(1n), item: () => void out.push('吐'), vehicle: (k: string, x: number, y: number, z: number) => void out.push(k, x, y, z) } as unknown as DispenseWorld
    dispense(dw, be, 0, 0, 0, w.get(0, 0, 0))
    assert.equal(be.items[0].count, 1)
    return out
  }
  assert.deepEqual(run({ '1,0,0': 'rail[shape=east_west]' }), ['minecart', 1.625, 0.1, 0.5])
  assert.deepEqual(run({ '1,0,0': 'rail[shape=ascending_east]' }, 'tnt_minecart'), ['tnt_minecart', 1.625, 0.6, 0.5])
  assert.deepEqual(run({ '1,-1,0': 'rail[shape=east_west]' }, 'chest_minecart').map((v) => (typeof v === 'number' ? +v.toFixed(9) : v)), ['chest_minecart', 1.625, -0.9, 0.5])
  assert.deepEqual(run({}), ['吐'])
  assert.deepEqual(run({ '1,0,0': 'stone', '1,-1,0': 'rail' }), ['吐'])
})
