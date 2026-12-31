/**
 * v50：骆驼在游戏里的那一层：两个人坐、谁牵着走、坐下站起来、冲刺和歇着、疾跑、鞍、摔疼、存档、自己想干什么、联机、mod、声音。
 * 和原版比数的在 camel50.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { still, type Person } from '../src/control/person'
import type { Puppet } from '../src/control/puppet'
import { loadMob } from '../src/entity/bestiary'
import { Camel, SIT, STAND } from '../src/entity/camel'
import { findPath, overFences } from '../src/entity/path'
import { Ridden } from '../src/entity/ridden'
import { HorseMenu } from '../src/items/horseMenu'
import { Door } from '../src/net/door'
import { ears } from '../src/sound/bus'
import { subtitleOf } from '../src/sound/subtitles'
import { variants } from '../src/sound/synth'
import { far, flat, type Far } from './far'
import { hold, open, S, type World } from './realm'
import { FAST, visit } from './visit'

const camel = (w: World, x = 0.5, z = 0.5, saddle = true): Camel => {
  const m = w.mob<Camel>('camel', x, z)
  if (saddle) m.saddle = { item: 'minecraft:saddle', count: 1 }
  return m
}
/** 自己哪也不想去 */
const calm = (m: Camel): Camel => {
  m.goals.choose = () => {}
  return m
}
const listen = <T>(f: () => T): string[] => {
  const got: string[] = []
  const { hear } = ears
  ears.hear = (s) => void got.push(s.id)
  f()
  ears.hear = hear
  return got
}
const look = (p: Person, deg = 0): void => void (p.head.rotation.y = ((180 - deg) * Math.PI) / 180)
const press = (p: Person, k: Partial<ReturnType<typeof still>>): void => void (p.input = Object.assign(still(), k))

test('装鞍、骑上去、第二个人坐后面：前面的牵着走，前面的下来了后面的接着牵；第三个人坐不上', () => {
  const w = open()
  const m = calm(camel(w, 2.5, 0.5, false))
  assert.ok(m instanceof Ridden)
  hold(w.me, 'saddle')
  w.me.animals.use(m)
  assert.deepEqual([m.saddle?.item, w.me.held, w.me.vehicles.riding], ['minecraft:saddle', null, null])
  w.me.animals.use(m)
  assert.equal(w.me.vehicles.riding, m)
  const [b, c] = [w.call('小红', 4.5, 0.5), w.call('小明', 5.5, 0.5)]
  b.animals.use(m)
  c.animals.use(m)
  assert.deepEqual([b.vehicles.riding === m, b.vehicles.place, c.vehicles.riding, m.riders.length], [true, 1, null, 2])
  look(w.me, 0)
  look(b, 90)
  press(w.me, { forward: 1 })
  Object.assign((b.brain as Puppet).keys, { forward: 1 })
  const from = { ...m.pos }
  w.run(40)
  assert.ok(m.pos.z - from.z > 1.5 && Math.abs(m.pos.x - from.x) < 0.1, `往南 ${m.pos.z - from.z}`)
  assert.deepEqual([w.me.vehicles.driving === m, b.vehicles.driving, b.vehicles.jumper], [true, null, null])
  // 一前一后
  assert.ok(Math.abs(w.me.player.pos.z - m.pos.z - 0.5) < 0.05 && Math.abs(b.player.pos.z - m.pos.z + 0.7) < 0.05)
  assert.equal(w.me.player.pos.y, b.player.pos.y)

  w.me.vehicles.getOff()
  assert.deepEqual([m.riders.length, m.reins, b.vehicles.place], [1, null, 0])
  const x = m.pos.x
  w.run(40)
  assert.ok(m.pos.x - x < -1.5, '换小红牵着，往西')
  assert.ok(Math.abs(b.player.pos.x - m.pos.x + 0.5) < 0.05, '一个人就坐前面')
})

test('没装鞍：坐得上去，它不听；小的坐不上', () => {
  const w = open()
  const m = calm(camel(w, 2.5, 0.5, false))
  w.me.animals.use(m)
  assert.equal(w.me.vehicles.riding, m)
  press(w.me, { forward: 1, jump: true })
  const z = m.pos.z
  w.run(30)
  assert.ok(Math.abs(m.pos.z - z) < 0.01)
  assert.equal(w.me.vehicles.jumper, null)
  const kid = calm(camel(w, -3.5, 0.5, false))
  kid.age = -100
  kid.syncBody()
  w.me.vehicles.getOff()
  w.me.animals.use(kid)
  hold(w.me, 'saddle')
  w.me.animals.use(kid)
  assert.deepEqual([w.me.vehicles.riding, kid.saddle, w.me.held?.count], [null, null, 1])
})

test('坐着的骆驼：骑上去还坐着，按前进才站起来，站稳了才走；背上的人跟着起落', () => {
  const w = open()
  const m = calm(camel(w, 2.5, 0.5))
  m.sitDown()
  w.run(SIT + 5)
  assert.ok(m.rooted && !m.shifting && m.box.maxY < 1)
  w.me.animals.use(m)
  look(w.me, 0)
  w.run(30)
  const low = w.me.player.pos.y
  assert.ok(m.sits)
  const z = m.pos.z
  press(w.me, { forward: 1 })
  const heard = listen(() => w.run(1))
  assert.ok(heard.includes('entity.camel.stand'))
  assert.deepEqual([m.sits, m.shifting], [false, true])
  w.run(STAND - 2)
  assert.equal(m.pos.z, z, '还没站稳，不走')
  w.run(30)
  assert.ok(m.pos.z - z > 1)
  assert.ok(w.me.player.pos.y - low > 1.1, `升高了 ${w.me.player.pos.y - low}`)
})

test('按住空格攒力气，松开往前冲；冲完歇 55 刻，条是灰的，跳不了也跑不快；歇好了响一声', () => {
  const w = open()
  flat({ a: w, b: w } as unknown as Far, -1, -60, 60, -60, 60, 'stone')
  const m = calm(camel(w, 0.5, 0.5))
  w.me.animals.use(m)
  look(w.me, 0)
  press(w.me, { forward: 1 })
  w.run(20)
  assert.equal(w.me.vehicles.jumper, m)
  press(w.me, { forward: 1, jump: true })
  w.run(11)
  assert.ok(w.me.vehicles.charge > 0.9)
  press(w.me, { forward: 1 })
  const z = m.pos.z
  const heard = listen(() => w.run(2))
  assert.ok(heard.includes('entity.camel.dash'))
  assert.ok(m.cooling > 50 && !m.body.onGround)
  w.run(20)
  const leap = m.pos.z - z
  assert.ok(leap > 7, `冲了 ${leap}`)
  press(w.me, { forward: 1, jump: true, sprint: true })
  w.run(12)
  assert.equal(w.me.vehicles.charge, 0, '歇着的时候攒不了')
  press(w.me, { forward: 1, sprint: true })
  const rest = listen(() => w.run(m.cooling))
  assert.ok(rest.includes('entity.camel.dash_ready'))
  assert.equal(m.cooling, 0)
})

test('疾跑：快一截，前面的人算在跑；饿着、不往前就不跑；坐在后面的跑没用', () => {
  const w = open({ mode: 'survival' })
  flat({ a: w, b: w } as unknown as Far, -1, -80, 80, -80, 80, 'stone')
  const m = calm(camel(w, 0.5, 0.5))
  w.me.animals.use(m)
  look(w.me, 0)
  const pace = (k: Partial<ReturnType<typeof still>>): number => {
    press(w.me, k)
    w.run(30)
    const z = m.pos.z
    w.run(20)
    return (m.pos.z - z) / 20
  }
  const walk = pace({ forward: 1 })
  const run = pace({ forward: 1, sprint: true })
  assert.ok(run > walk * 1.9 && run < walk * 2.4, `${walk} → ${run}`)
  assert.equal(w.me.player.sprinting, true)
  assert.ok(Math.abs(pace({ forward: 1 }) - run) < 0.01, '跑起来以后松开疾跑键还在跑')
  pace({ forward: 0 })
  assert.equal(w.me.player.sprinting, false)
  w.me.vitals.food.foodLevel = 5
  assert.ok(Math.abs(pace({ forward: 1, sprint: true }) - walk) < 0.01, '饿着跑不动')
})

test('从高处摔下来：它疼多少，两个人各疼多少；它挨一下就不坐着了', () => {
  const w = open()
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = 0; y < 12; y++) w.put(x, y, z, 'stone')
  const m = calm(camel(w))
  m.body.pos = { x: 0.5, y: 12, z: 0.5 }
  w.me.animals.use(m)
  const b = w.call('小红', 0.5, 1.5, 'survival', 12)
  b.animals.use(m)
  look(w.me, 0)
  press(w.me, { forward: 1 })
  const [at, sore] = [m.vitals.health, [20, 20]]
  w.run(120, () => ((sore[0] = Math.min(sore[0], w.me.vitals.health)), (sore[1] = Math.min(sore[1], b.vitals.health)), m.pos.y < 1 && m.body.onGround))
  w.run(2)
  sore[0] = Math.min(sore[0], w.me.vitals.health)
  sore[1] = Math.min(sore[1], b.vitals.health)
  const lost = at - m.vitals.health
  assert.ok(lost > 0, `${lost}`)
  assert.deepEqual([20 - sore[0], 20 - sore[1]], [lost, lost])

  const s = calm(camel(w, 10.5, 10.5))
  s.sitDown()
  w.run(50)
  s.hurtBy('generic', 1, {})
  assert.deepEqual([s.sits, s.shifting], [false, false])
})

test('蹲着右键：只有一格放鞍，拿得下来；坐着泡进水里马上站起来', () => {
  const w = open()
  const m = calm(camel(w, 2.5, 0.5))
  let got: Ridden | null = null
  w.me.vehicles.onOpenHorse = (h) => (got = h)
  press(w.me, { sneak: true })
  w.run(1)
  w.me.animals.use(m)
  assert.equal(got, m)
  assert.equal(w.me.vehicles.riding, null)
  const menu = new HorseMenu(m, w.me.inventory.slots)
  assert.deepEqual([menu.wears, menu.size], [false, 2])
  assert.equal(menu.click(1, { item: 'minecraft:iron_horse_armor', count: 1 }, false)?.item, 'minecraft:iron_horse_armor')
  assert.equal(menu.click(0, null, false)?.item, 'minecraft:saddle')
  assert.equal(m.saddle, null)

  m.sitDown()
  w.run(45)
  for (let x = 0; x < 6; x++) for (let z = -3; z < 4; z++) w.put(x, 0, z, 'water')
  w.run(2)
  assert.deepEqual([m.sits, m.shifting], [false, false])
})

test('存档：鞍、坐着没有、坐了多久都还在；读档的时候两个人都坐回去', () => {
  const w = open()
  const m = calm(camel(w, 1.5, 0.5))
  m.sitDown()
  w.run(12)
  const back = loadMob(JSON.parse(JSON.stringify(m.toJSON()))) as Camel
  assert.deepEqual([back.saddle?.item, back.sits, back.poseAge, back.shifting, back.body.body.height], ['minecraft:saddle', true, m.poseAge, true, m.body.body.height])
  w.me.vehicles.rideBack = 20
  const b = w.call('小红', 1.5, 1.5)
  b.vehicles.rideBack = 20
  w.run(3)
  assert.deepEqual([w.me.vehicles.riding === m, b.vehicles.riding === m, m.riders.length], [true, true, 2])
})

// ---------------------------------------------------------------- 自己想干什么

test('没人管的时候：到处走，站够二十秒会坐下，坐够二十秒会站起来；坐着的时候不挪窝', () => {
  const w = open()
  w.me.teleport(40.5, 0, 40.5)
  const m = camel(w, 0.5, 0.5, false)
  const held: number[] = []
  let [sits, since, far] = [m.sits, 0, 0]
  let at = { ...m.pos }
  for (let i = 0; i < 12000; i++) {
    w.run(1)
    since++
    far = Math.max(far, Math.hypot(m.pos.x - 0.5, m.pos.z - 0.5))
    if (m.sits && !m.shifting && since > SIT + 1) assert.ok(Math.hypot(m.pos.x - at.x, m.pos.z - at.z) < 0.01, '坐着还动')
    if (m.sits !== sits) {
      held.push(since)
      ;[sits, since] = [m.sits, 0]
    }
    if (!m.sits || since <= 2) at = { ...m.pos }
  }
  assert.ok(held.length >= 6, `十分钟里换了 ${held.length} 次`)
  assert.ok(held.slice(1).every((n) => n >= 399), held.join())
  assert.ok(far > 3)
})

test('拿着仙人掌它跟着来，坐着的先站起来；喂它：小的长大，大的求爱，生得出小骆驼', () => {
  const w = open()
  const m = camel(w, 8.5, 0.5, false)
  m.sitDown()
  w.run(50)
  hold(w.me, 'cactus', 9)
  w.run(300, () => Math.hypot(m.pos.x - 0.5, m.pos.z - 0.5) < 3.6)
  assert.ok(Math.hypot(m.pos.x - 0.5, m.pos.z - 0.5) < 3.8 && !m.sits)
  const b = camel(w, 5.5, 3.5, false)
  w.me.animals.use(m)
  w.me.animals.use(b)
  assert.equal(w.me.held?.count, 7)
  w.me.inventory.slots[w.me.slot] = null
  w.run(600, () => w.realm.entities.mobs.length > 2)
  const kid = w.realm.entities.mobs[2] as Camel
  assert.ok(kid instanceof Camel && kid.isBaby)
  assert.ok(Math.abs(kid.body.body.height - 2.375 * 0.45) < 1e-6)
  hold(w.me, 'cactus', 2)
  const age = kid.age
  w.me.animals.use(kid)
  assert.equal(kid.age - age, 200)
})

test('打它：坐着的马上跳起来跑', () => {
  const w = open()
  const m = camel(w, 2.5, 0.5, false)
  m.sitDown()
  w.run(50)
  m.hurtBy('player_attack', 1, { from: { x: 0, z: 0 }, byPlayer: true })
  assert.equal(m.rooted, false)
  const from = { ...m.pos }
  let away = 0
  w.run(100, () => (away = Math.max(away, Math.hypot(m.pos.x - from.x, m.pos.z - from.z))) > 1.5)
  // 往哪跑是随便挑的，有时候挑得近
  assert.ok(away > 1.5, `跑出去 ${away}`)
})

test('栅栏拦不住它：找得到翻过去的路，走得过去', () => {
  const w = open()
  for (let z = -12; z <= 12; z++) w.put(4, 0, z, 'oak_fence')
  const at = { block: (x: number, y: number, z: number) => w.t.getBlock(x, y, z) }
  const [a, b] = [{ x: 0, y: 0, z: 0 }, { x: 8, y: 0, z: 0 }]
  assert.deepEqual(findPath(at, a, b, 2.375, 600, { feet: overFences })?.at(-1), b)
  assert.notDeepEqual(findPath(at, a, b, 2.375, 300)?.at(-1), b, '别的动物得绕')
  const m = calm(camel(w, 0.5, 0.5, false))
  w.run(1)
  m.walkTo({ x: 8.5, y: 0, z: 0.5 }, 2)
  let top = 0
  w.run(200, () => ((top = Math.max(top, m.pos.y)), m.pos.x > 7))
  assert.ok(m.pos.x > 7 && Math.abs(top - 1.5) < 0.01, `${m.pos.x} ${top}`)
})

test('头顶矮：小的长大、坐着的站起来，都站在原地，不会钻进天花板或者地里', () => {
  const w = open()
  const kid = calm(camel(w, 4.5, 0.5, false))
  kid.age = -3
  kid.syncBody()
  for (let x = 0; x < 9; x++) for (let z = -4; z < 5; z++) w.put(x, 2, z, 'stone')
  w.run(10)
  assert.equal(kid.isBaby, false)
  assert.ok(kid.pos.y > -0.01 && kid.pos.y < 0.01, `${kid.pos.y}`)
  assert.ok(Math.abs(kid.pos.z - 0.5) < 0.01, `${kid.pos.z}`)
  // 半空中坐着，头顶一格：站起来往下长
  const m = calm(camel(w, 4.5, 0.5, false))
  for (let x = 0; x < 9; x++) for (let z = -4; z < 5; z++) for (let y = 2; y < 6; y++) w.put(x, y, z, y === 5 ? 'stone' : 'air')
  m.sitDown()
  w.run(45)
  m.body.pos = { x: 4.5, y: 3.9, z: 0.5 }
  m.rise()
  assert.deepEqual([m.pos.x, m.pos.z], [4.5, 0.5])
  assert.ok(Math.abs(m.box.maxY - 5) < 1e-6, `${m.box.maxY}`)
})

test('没人牵着的时候掉进水里，也算冲完了；换一只骑，不会接着上一只的疾跑', () => {
  const w = open()
  const m = calm(camel(w, 0.5, 0.5))
  w.me.vehicles.ride(m)
  look(w.me, 0)
  press(w.me, { forward: 1, sprint: true })
  w.run(10)
  assert.equal(w.me.vehicles.rushing, true)
  w.me.vehicles.getOff()
  const other = calm(camel(w, 6.5, 0.5))
  w.me.vehicles.ride(other)
  press(w.me, { forward: 1 })
  w.run(3)
  assert.equal(w.me.vehicles.rushing, false)
  w.me.vehicles.getOff()
  for (let x = -4; x < 6; x++) for (let z = -4; z < 12; z++) for (let y = 0; y < 4; y++) w.put(x, y, z, 'water')
  m.body.pos = { x: 0.5, y: 2, z: 2.5 }
  w.run(1)
  Object.assign(m, { dashing: true, sinceDash: 10 })
  w.run(1)
  assert.ok(!m.body.onGround)
  assert.equal(m.dashing, false)
})

test('背上有人、受着伤的不求爱；装上鞍响一声', () => {
  const w = open()
  const [a, b] = [calm(camel(w, 2.5, 0.5, false)), calm(camel(w, 5.5, 0.5, false))]
  a.love = b.love = 600
  assert.equal(a.matches(b), true)
  b.vitals.health = 10
  assert.equal(a.matches(b), false)
  b.vitals.health = b.vitals.maxHealth
  w.me.vehicles.ride(b)
  assert.equal(a.matches(b), false)
  w.run(30)
  const heard = listen(() => {
    for (const st of [{ item: 'minecraft:saddle', count: 1 }, { item: 'minecraft:saddle', count: 1 }, null]) a.putSaddle(st)
  })
  assert.equal(heard.filter((id) => id === 'entity.camel.saddle').length, 1)
})

// ---------------------------------------------------------------- 联机

test('隔着三百毫秒骑骆驼两千刻：跑、冲、台阶、栅栏、水、灵魂沙、坐下站起来，主人算到的每一步和客人先走的一位不差', async () => {
  const v = await far({ mode: 'creative' })
  for (const w of [v.a, v.b])
    for (let x = -24; x <= 24; x++)
      for (let z = -24; z <= 24; z++) {
        const k = Math.abs(x * 7 + z * 13)
        w.put(x, -1, z, k % 17 === 0 ? 'soul_sand' : k % 23 === 0 ? 'water' : k % 29 === 0 ? 'blue_ice' : 'stone')
        if (Math.abs(x) === 24 || Math.abs(z) === 24) for (let y = 0; y < 4; y++) w.put(x, y, z, 'stone')
        else if (k % 41 === 0) w.put(x, 0, z, 'stone_slab')
        else if (k % 47 === 0) w.put(x, 0, z, 'oak_fence')
      }
  const m = calm(camel(v.a))
  v.p.teleport(0.5, 0, 0.5)
  await v.go(12)
  v.p.vehicles.ride(m)
  await v.go(14)
  assert.ok(v.me.vehicles.driving instanceof Camel, '客人知道自己在骑')
  v.mine.clear()
  const n = v.ahead.corrected
  const keys = still()
  v.me.input = keys
  const seen = { dash: 0, run: 0, sit: 0 }
  await v.go(2000, (i) => {
    if (v.roll(5) === 0) v.me.head.rotation.y += (v.roll(100) - 50) / 50
    if (v.roll(12) === 0) Object.assign(keys, { forward: v.roll(5) ? 1 : v.roll(3) - 1, left: v.roll(3) - 1, sprint: v.roll(2) === 0 })
    if (v.roll(14) === 0) keys.jump = !keys.jump
    if (m.dashing) seen.dash++
    if (v.p.player.sprinting) seen.run++
    if (m.sits) seen.sit++
    void i
  })
  assert.ok(v.agree() > 1900, `比了 ${v.agree()} 步`)
  assert.equal(v.ahead.corrected, n)
  assert.ok(seen.dash > 50 && seen.run > 200, JSON.stringify(seen))
  await v.same()

  // 主人那边它坐下了：客人过一会儿知道，按前进，两边同一步站起来
  Object.assign(keys, still())
  await v.go(30)
  m.body.pos = { x: 0.5, y: 0, z: 0.5 }
  await v.go(60)
  m.sitDown()
  await v.go(60)
  const his = v.me.vehicles.riding as Camel
  assert.deepEqual([his.sits, his.shifting, his.body.body.height], [true, false, m.body.body.height])
  v.mine.clear()
  v.did.clear()
  const c = v.ahead.corrected
  keys.forward = 1
  await v.go(80)
  assert.ok(v.agree() > 70)
  assert.equal(v.ahead.corrected, c)
  assert.equal(his.rooted, false)
  await v.same()
})

test('客人骑在前面，主人坐后面：客人看主人不落在后头；反过来坐，客人听主人的', async () => {
  const host = open({ mode: 'creative' })
  const door = new Door(host.realm, FAST)
  const v = await far({ host, door })
  flat(v, -1, -24, 24, -24, 24, 'stone')
  const m = calm(camel(v.a))
  v.p.teleport(0.5, 0, 0.5)
  await v.go(12)
  v.p.vehicles.ride(m)
  v.a.me.vehicles.ride(m)
  await v.go(14)
  const his = v.me.vehicles.riding as Camel
  const there = v.b.realm.everyone.find((p) => p !== v.me)!
  assert.deepEqual([his.riders.length, v.me.vehicles.place, there.vehicles.place], [2, 0, 1])
  v.me.input = Object.assign(still(), { forward: 1 })
  v.me.head.rotation.y = 0
  await v.go(30)
  const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)
  for (let i = 0; i < 20; i++) {
    await v.go(1)
    assert.ok(Math.abs(gap(v.me.player.pos, there.player.pos) - 1.2) < 0.02, `隔着 ${gap(v.me.player.pos, there.player.pos)}`)
  }
  assert.ok(m.pos.z < -3)

  // 客人下来再上去，就坐到后面了
  v.p.vehicles.getOff()
  await v.go(14)
  assert.equal(v.a.me.vehicles.place, 0)
  v.p.vehicles.ride(m)
  await v.go(14)
  assert.deepEqual([v.me.vehicles.place, v.me.vehicles.driving], [1, null])
  v.a.me.head.rotation.y = Math.PI
  v.a.me.input = Object.assign(still(), { forward: 1 })
  const z = v.me.player.pos.z
  await v.go(40)
  assert.ok(v.me.player.pos.z - z > 1.5)
  await v.same()
})

test('客人右键空着的骆驼当场就坐上；看得见它坐下、冲刺、鞍', async () => {
  const v = await visit()
  const m = calm(camel(v.a, 2.5, 0.5))
  await v.go(4)
  const his = v.b.realm.entities.mobs[0] as Camel
  assert.ok(his instanceof Camel && his.saddle)
  m.sitDown()
  m.dashing = true
  m.sinceDash = 3
  await v.go(1)
  assert.deepEqual([his.sits, his.poseAge, his.body.body.height, his.cooling > 40], [true, m.poseAge, m.body.body.height, true])
  await v.go(30)
  assert.equal(his.poseAge, m.poseAge)
  assert.equal(his.ready({ item: null, sneaking: false }), true)
  assert.equal(his.ready({ item: 'minecraft:cactus', sneaking: false }), false)
})

// ---------------------------------------------------------------- mod、声音

test('mod：sitting、sit、saddled；mount 事件；player.vehicle 坐在第几个', () => {
  const w = open()
  const m = calm(camel(w, 2.5, 0.5, false))
  const h = w.me.animals.handle(m, () => true)
  assert.deepEqual([h.type, h.tame, h.sitting, h.saddled, h.setSaddled(), h.saddled], ['minecraft:camel', true, false, false, true, true])
  assert.deepEqual([h.sit(), h.sitting, h.sit(false)], [true, true, false], '正往下坐，叫不动')
  w.run(SIT + 1)
  assert.deepEqual([h.sit(false), h.sitting], [true, false])
  const got: unknown[] = []
  w.on('mount', (e: { entity: string; tame: boolean }) => void got.push([e.entity, e.tame]))
  w.me.animals.use(m)
  assert.deepEqual(got, [['minecraft:camel', true]])
})

test('声音：每一样都有自己的声音和字幕；踩沙子不一样', () => {
  for (const id of ['ambient', 'hurt', 'death', 'eat', 'saddle', 'sit', 'stand', 'dash', 'dash_ready', 'step', 'step_sand']) {
    assert.ok(variants(`entity.camel.${id}`) > 0, id)
    assert.ok(subtitleOf(`entity.camel.${id}`, { camel: '骆驼' }), id)
  }
  const m = new Camel('camel', 0, 0, 0)
  assert.deepEqual(['sand', 'red_sand', 'stone'].map((n) => m.tread(S(n)).id.slice(13)), ['step_sand', 'step_sand', 'step'])
})
