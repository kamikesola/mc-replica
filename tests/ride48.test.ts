import assert from 'node:assert/strict'
import { test } from 'node:test'
import { still } from '../src/control/person'
import type { Boat } from '../src/entity/boat'
import type { Vehicle } from '../src/entity/vehicle'
import { Horse } from '../src/entity/horse'
import { Door } from '../src/net/door'
import { OWN_SOUND } from '../src/net/messages'
import { ears } from '../src/sound/bus'
import { far, flat, type Far } from './far'
import { open } from './realm'
import { FAST, visit } from './visit'

/** 一条河：岸上、浅水、流水、冰、台阶都有 */
const river = (v: Far) => {
  for (const w of [v.a, v.b])
    for (let x = -24; x <= 24; x++)
      for (let z = -24; z <= 24; z++) {
        const k = Math.abs(x * 7 + z * 13)
        const n = Math.abs(x) > 18 || Math.abs(z) > 18 ? 'stone' : k % 31 === 0 ? 'blue_ice' : k % 37 === 0 ? 'water[level=3]' : 'water'
        w.put(x, -1, z, n)
        if (Math.abs(x) === 24 || Math.abs(z) === 24) for (let y = 0; y < 3; y++) w.put(x, y, z, 'stone')
        else if (k % 53 === 0) w.put(x, 0, z, 'stone_slab')
      }
}
const boat = async (v: Far, x = 0.5, z = 0.5, kind = 'oak_boat'): Promise<Boat> => {
  const { boats } = v.a.realm.entities
  const n = boats.length
  assert.ok(v.p.vehicles.spawn(kind, x, 0.2, z))
  await v.go(20)
  return v.a.realm.entities.boats[n]
}
const horse = (v: Far, x = 0.5, z = 0.5, o: { saddle?: boolean; tame?: boolean } = {}): Horse => {
  const h = v.a.realm.entities.summon('horse', x, 0, z) as Horse
  h.tamed = o.tame ?? true
  if (o.saddle ?? true) h.saddle = { item: 'minecraft:saddle', count: 1 }
  return h
}

test('隔着三百毫秒划船两千刻：水、冰、流水、台阶、岸，主人算到的每一步和客人先划的一位不差', async () => {
  const v = await far({ mode: 'creative' })
  river(v)
  const b = await boat(v)
  v.p.vehicles.ride(b)
  await v.go(12)
  assert.ok(v.me.vehicles.driving, '客人知道自己在划船')
  const n = v.ahead.corrected
  v.mine.clear()
  const keys = still()
  v.me.input = keys
  const seen = new Set<string>()
  await v.go(2000, () => {
    if (v.roll(15) === 0) Object.assign(keys, { forward: v.roll(4) ? 1 : v.roll(3) - 1, left: v.roll(3) - 1 })
    if (v.roll(5) === 0) v.me.head.rotation.y += (v.roll(100) - 50) / 60
    seen.add(`${b.status}`)
  })
  assert.ok(v.agree() > 1900, `比了 ${v.agree()} 步`)
  assert.equal(v.ahead.corrected, n)
  assert.ok(seen.size > 1, [...seen].join())
  await v.same()
})

test('隔着三百毫秒骑马两千刻：跑、后退、攒着力气跳、上台阶、下水，一位不差', async () => {
  const v = await far({ mode: 'creative' })
  flat(v, -1, -30, 30, -30, 30, 'stone')
  for (const w of [v.a, v.b])
    for (let x = -30; x <= 30; x++)
      for (let z = -30; z <= 30; z++) {
        const k = Math.abs(x * 7 + z * 13)
        if (Math.abs(x) === 30 || Math.abs(z) === 30) for (let y = 0; y < 6; y++) w.put(x, y, z, 'stone')
        else if (Math.abs(x) + Math.abs(z) > 4) {
          const over = [null, null, 'stone_slab', 'stone', 'cobweb', 'soul_sand', null, 'oak_fence', 'honey_block'][k % 61]
          if (over) w.put(x, 0, z, over)
          if (k % 29 === 0) w.put(x, -1, z, 'ice')
          else if (k % 31 === 0) w.put(x, -1, z, 'slime_block')
        }
      }
  const h = horse(v)
  await v.go(20)
  v.p.vehicles.ride(h)
  await v.go(12)
  assert.ok(v.me.vehicles.driving, '客人知道自己骑着马')
  const n = v.ahead.corrected
  v.mine.clear()
  const keys = still()
  v.me.input = keys
  let high = 0
  await v.go(2000, () => {
    if (v.roll(15) === 0) Object.assign(keys, { forward: v.roll(4) ? 1 : v.roll(3) - 1, left: v.roll(3) - 1 })
    if (v.roll(12) === 0) keys.jump = !keys.jump
    if (v.roll(5) === 0) v.me.head.rotation.y += (v.roll(100) - 50) / 60
    high = Math.max(high, h.pos.y)
  })
  assert.ok(v.agree() > 1900, `比了 ${v.agree()} 步`)
  assert.equal(v.ahead.corrected, n)
  assert.ok(high > 1.2, `跳了 ${high}`)
  await v.same()
})

/** 一片什么都没有的水 */
const lake = (v: Far) => flat(v, -1, -24, 24, -24, 24, 'water')
/** 眼睛对准它 */
const face = (v: Far, o: Vehicle) => {
  const e = v.me.eyePosition
  const { box } = o
  const [x, y, z] = [(box.minX + box.maxX) / 2 - e.x, (box.minY + box.maxY) / 2 - e.y, (box.minZ + box.maxZ) / 2 - e.z]
  v.me.head.rotation.set(Math.atan2(y, Math.hypot(x, z)), Math.atan2(-x, -z), 0)
  v.me.aim.update(1)
}

for (const what of ['船', '马'] as const)
  test(`网一快一慢也不差：主人那边一刻补两步，${what}也跟着动两下；没寄到就停着等（${what}）`, async () => {
    const v = await far({ mode: 'creative', jitter: 5 })
    if (what === '船') lake(v)
    const ride = what === '船' ? await boat(v) : horse(v)
    await v.go(4)
    v.p.vehicles.ride(ride)
    await v.go(16)
    v.mine.clear()
    const n = v.ahead.corrected
    const keys = Object.assign(still(), { forward: 1 })
    v.me.input = keys
    const steps: number[] = []
    let was = { ...ride.pos }
    await v.go(600, (i) => {
      if (i % 40 === 0) keys.left = v.roll(3) - 1
      if (i % 30 === 0) keys.jump = !keys.jump
      if (what === '马') v.me.head.rotation.y += 0.04
      steps.push(Math.hypot(ride.pos.x - was.x, ride.pos.z - was.z))
      was = { ...ride.pos }
    })
    assert.ok(v.agree() > 400, `比了 ${v.agree()} 步`)
    assert.equal(v.ahead.corrected, n)
    assert.ok(steps.some((s) => s === 0), '有停着等的时候')
    await v.same()
  })

test('右键船当场就坐上去了，按 W 当场就走；按 Shift 当场就下来，站的地方和主人算的一样', async () => {
  const v = await far({ mode: 'creative' })
  lake(v)
  flat(v, -1, -3, 3, 2, 6, 'stone')
  v.p.teleport(0.5, 0, 3.5)
  await v.go(10)
  const b = await boat(v, 0.5, 0.9)
  await v.go(10)
  const his = v.b.realm.entities.boats[0]
  const { corrected } = v.ahead
  const said: string[] = []
  v.me.onMessage = (t) => void said.push(t)
  face(v, his)
  assert.equal(v.me.vehicles.target, his)
  v.me.rightTap()
  assert.equal(v.me.vehicles.driving, his, '还没告诉主人，已经坐上去了')
  assert.equal(v.p.vehicles.riding, null)
  v.me.input = Object.assign(still(), { forward: 1 })
  const z = his.pos.z
  await v.go(3)
  assert.notEqual(his.pos.z, z)
  assert.ok(Math.abs(his.pos.x - 0.5) < 0.01)
  let off = 0
  await v.go(12, () => (off = Math.max(off, ...Object.values(v.ahead.shift(1)).map(Math.abs))))
  assert.equal(v.p.vehicles.driving, b)
  assert.deepEqual(said, ['按左 Shift 键下船'], '只说一遍')
  assert.ok(v.ahead.corrected - corrected < 12 && off < 0.01, `改了 ${v.ahead.corrected - corrected} 次，最多差 ${off}`)
  await v.go(10)
  v.mine.clear()
  const n = v.ahead.corrected
  await v.go(20)
  v.me.input = Object.assign(still(), { sneak: true })
  await v.go(1)
  assert.equal(v.me.vehicles.riding, null, '当场就下来了')
  assert.equal(v.me.player.riding, false)
  assert.equal(v.p.vehicles.driving, b)
  await v.go(1)
  v.me.input = still()
  await v.go(20)
  assert.equal(v.p.vehicles.riding, null)
  assert.ok(v.agree() > 30)
  assert.equal(v.ahead.corrected, n)
  assert.deepEqual(his.riders, [])
  await v.same()
})

test('右键马也一样；没驯服的、没装鞍的、拿着它爱吃的，等主人说', async () => {
  const v = await far({ mode: 'creative' })
  const h = horse(v, 0.5, 2.5)
  h.goals.clear()
  v.p.teleport(0.5, 0, 0.5)
  await v.go(12)
  const his = v.b.realm.entities.mobs.find((m): m is Horse => m instanceof Horse)!
  const click = () => {
    face(v, his)
    assert.equal(v.me.aim.mobTarget, his)
    v.me.rightTap()
    return v.me.vehicles.riding === his
  }
  const off = async () => {
    v.p.vehicles.leave()
    v.p.teleport(his.pos.x, his.pos.y, his.pos.z - 2)
    await v.go(12)
    assert.equal(v.me.vehicles.riding, null)
  }
  assert.ok(click())
  await v.go(12)
  assert.equal(v.p.vehicles.driving, h)
  await off()
  // 拿着小麦：喂它，不骑
  v.p.inventory.slots[0] = { item: 'minecraft:wheat', count: 3 }
  v.me.slot = 0
  h.vitals.health = 5
  await v.go(12)
  assert.ok(!click())
  await v.go(12)
  assert.equal(v.p.vehicles.riding, null)
  assert.ok(h.vitals.health > 5)
  v.p.inventory.slots[0] = null
  // 没装鞍：主人让坐上去了才坐，也不听话
  h.saddle = null
  await v.go(12)
  assert.ok(!click())
  await v.go(12)
  assert.equal(v.p.vehicles.riding, h)
  assert.equal(v.me.vehicles.riding, his)
  assert.equal(v.me.vehicles.driving, null)
  await v.same()
})

test('马正抬着前腿、正在吃草，右键上去马上就能跑，和主人差不了多少', async () => {
  const v = await far({ mode: 'creative' })
  const h = horse(v, 0.5, 2.5)
  h.goals.clear()
  v.p.teleport(0.5, 0, 0.5)
  await v.go(12)
  const his = v.b.realm.entities.mobs.find((m): m is Horse => m instanceof Horse)!
  for (const mood of ['standing', 'eating'] as const) {
    Object.assign(h, { [mood]: true, ...(mood === 'standing' ? { standFor: 1 } : {}) })
    await v.go(8)
    face(v, his)
    v.me.rightTap()
    assert.equal(v.me.vehicles.driving, his)
    v.me.input = Object.assign(still(), { forward: 1 })
    let off = 0
    const from = { ...his.pos }
    await v.go(4)
    assert.ok(Math.hypot(his.pos.x - from.x, his.pos.z - from.z) > 0.2, '当场就跑起来了')
    assert.ok(Math.abs(his.pos.x - from.x) < 0.01)
    await v.go(12, () => (off = Math.max(off, ...Object.values(v.ahead.shift(1)).map(Math.abs))))
    assert.ok(off < 0.05, `差了 ${off}`)
    v.me.input = still()
    await v.go(12)
    v.p.vehicles.leave()
    v.p.teleport(h.pos.x, 0, h.pos.z - 2)
    await v.go(14)
  }
})

test('主人那边不让（mod 拦下了）：先坐上去的自己又站回来', async () => {
  const v = await far({ mode: 'creative' })
  const b = await boat(v, 0.5, 2.5)
  v.p.teleport(0.5, 0, 0.5)
  await v.go(12)
  v.p.vehicles.interact = () => true
  const his = v.b.realm.entities.boats[0]
  face(v, his)
  v.me.rightTap()
  assert.equal(v.me.vehicles.riding, his)
  await v.go(12)
  assert.equal(v.me.vehicles.riding, null)
  assert.ok(!v.me.player.riding)
  assert.deepEqual(v.me.player.pos, v.p.player.pos)
  assert.deepEqual([b.riders.length, his.riders.length], [0, 0])
  await v.same()
})

test('船被打碎了、沉了：自己掉下来，接着走', async () => {
  const v = await far()
  lake(v)
  const b = await boat(v)
  v.p.vehicles.ride(b)
  await v.go(12)
  v.me.input = Object.assign(still(), { forward: 1 })
  await v.go(10)
  v.a.realm.entities.hurtCart(b, 100)
  await v.go(12)
  assert.equal(v.me.vehicles.riding, null)
  assert.equal(v.b.realm.entities.boats.length, 0)
  v.mine.clear()
  await v.go(20)
  assert.ok(v.agree() > 10)
  // 沉在水下 60 刻：两边同一步把人赶下来
  const c = await boat(v, 8.5, 8.5)
  v.p.vehicles.ride(c)
  await v.go(12)
  for (let y = 0; y < 6; y++) flat(v, y, 4, 13, 4, 13, 'water')
  v.me.input = still()
  await v.go(20)
  v.mine.clear()
  const n = v.ahead.corrected
  for (let i = 0; i < 80 && v.me.vehicles.riding; i++) await v.go(1)
  assert.equal(v.me.vehicles.riding, null)
  assert.ok(v.p.vehicles.riding, '自己先下来的，主人过一会儿才算到')
  await v.go(12)
  assert.ok(v.agree() > 5)
  assert.equal(v.ahead.corrected, n)
  await v.same()
})

test('划过睡莲：当场就碎了，主人掉东西', async () => {
  const v = await far({ mode: 'creative' })
  lake(v)
  const b = await boat(v)
  v.p.vehicles.ride(b)
  await v.go(12)
  flat(v, 0, -6, 6, 4, 20, 'lily_pad')
  await v.go(10)
  v.mine.clear()
  const n = v.ahead.corrected
  v.me.head.rotation.set(0, 0, 0)
  v.me.input = Object.assign(still(), { forward: 1 })
  await v.go(60)
  assert.ok(v.b.realm.entities.boats[0].pos.z > 8 && b.pos.z > 8, `${b.pos.z}`)
  assert.equal(v.ahead.corrected, n)
  assert.ok(v.agree() > 50)
  await v.go(12)
  await v.same()
})

test('两个人坐一条船：前面的先走，后面的听主人的；船上的牛不落在后面；谁先上来谁划', async () => {
  const host = open({ mode: 'creative' })
  const door = new Door(host.realm, FAST)
  const v = await far({ host, door })
  lake(v)
  const w = await visit({ host, door, name: '小明' })
  const b = await boat(v)
  v.p.vehicles.ride(b)
  w.his().vehicles.ride(b)
  await v.go(6)
  for (let i = 0; i < 3; i++) await w.go(1)
  await v.go(12)
  assert.ok(v.me.vehicles.driving)
  assert.equal(w.me.vehicles.driving, null)
  assert.equal(w.me.vehicles.place, 1)
  assert.equal(v.b.realm.entities.boats[0].riders.length, 2)
  v.mine.clear()
  const n = v.ahead.corrected
  v.me.input = Object.assign(still(), { forward: 1, left: 1 })
  await v.go(60)
  assert.ok(v.agree() > 50)
  assert.equal(v.ahead.corrected, n)
  // 小明在小红的画面里坐在小红的船上，不在主人那边的老地方
  const his = v.b.realm.entities.boats[0]
  const ming = v.b.realm.everyone.find((p) => p.name === '小明')!
  assert.ok(Math.hypot(ming.player.pos.x - his.pos.x, ming.player.pos.z - his.pos.z) < 0.7)
  // 船转弯，坐在后面的头也跟着转
  const turned = w.me.yaw
  const yaw = b.yaw
  let was = w.me.yaw
  let jerk = 0
  for (let i = 0; i < 20; i++) {
    await v.go(1)
    w.line.pass()
    w.b.realm.tick()
    w.me.vehicles.frame(0.05)
    w.line.pass()
    if (i) jerk = Math.max(jerk, Math.abs(((((w.me.yaw - was) * 180) / Math.PI + 540) % 360) - 180))
    was = w.me.yaw
  }
  const [ship, head] = [b.yaw - yaw, ((turned - w.me.yaw) * 180) / Math.PI]
  assert.ok(Math.abs(ship) > 20 && Math.abs(((((ship - head) % 360) + 540) % 360) - 180) < 25, `船转了 ${ship}，头转了 ${head}`)
  assert.ok(jerk < 15, `一刻里转了 ${jerk}`)
  // 前面的下去，后面的接着划
  v.p.vehicles.leave()
  await v.go(12)
  assert.equal(v.me.vehicles.riding, null)
  assert.equal(w.his().vehicles.driving, b)
  await v.same()
})

test('船上的动物：先走的时候也坐在船里', async () => {
  const v = await far({ mode: 'creative' })
  lake(v)
  const b = await boat(v)
  const cow = v.a.realm.entities.summon('cow', b.pos.x, 0, b.pos.z)
  b.riders.push(cow)
  await v.go(3)
  v.p.vehicles.ride(b)
  await v.go(12)
  v.me.input = Object.assign(still(), { forward: 1 })
  await v.go(40)
  const [his, cattle] = [v.b.realm.entities.boats[0], v.b.realm.entities.mobs[0]]
  assert.ok(Math.hypot(cattle.pos.x - his.pos.x, cattle.pos.z - his.pos.z) < 0.9)
  assert.ok(Math.hypot(b.pos.x - his.pos.x, b.pos.z - his.pos.z) > 1, '自己的船走在主人说的前面')
  assert.ok(Math.hypot(cattle.body.prevPos.x - his.prevPos.x, cattle.body.prevPos.z - his.prevPos.z) < 0.9)
  assert.ok(Math.hypot(cattle.pos.x - cattle.body.prevPos.x, cattle.pos.z - cattle.body.prevPos.z) > 0.2, '牛也在往前挪，画面不是一格一格跳')
  await v.same()
})

test('马的跳跃条、马的血、船转头：客人也有', async () => {
  const v = await far({ mode: 'creative' })
  const h = horse(v)
  await v.go(4)
  v.p.vehicles.ride(h)
  await v.go(12)
  assert.ok(v.me.vehicles.jumper)
  v.me.input = Object.assign(still(), { jump: true })
  await v.go(6)
  assert.ok(v.me.vehicles.charge > 0.3, `${v.me.vehicles.charge}`)
  v.p.vehicles.leave()
  lake(v)
  const b = await boat(v, 5.5, 5.5)
  v.p.vehicles.ride(b)
  await v.go(12)
  const his = v.b.realm.entities.boats[0]
  v.me.head.rotation.set(0, Math.PI, 0)
  v.me.input = Object.assign(still(), { left: 1 })
  const [yaw, turn] = [his.yaw, v.me.yaw]
  await v.go(20, () => v.me.vehicles.frame(0.05))
  const [ship, head] = [his.yaw - yaw, ((turn - v.me.yaw) * 180) / Math.PI]
  assert.ok(Math.abs(ship) > 20)
  assert.ok(Math.abs(((((ship - head) % 360) + 540) % 360) - 180) < 25, `船转了 ${ship}，头转了 ${head}`)
})

test('桨声、蹄声自己当场听见一次，主人不再说；旁边的人听得见，也看得见桨在动', async () => {
  const host = open({ mode: 'creative' })
  const door = new Door(host.realm, FAST)
  const v = await far({ host, door, there: 2, back: 2 })
  const w = await visit({ host, door, name: '小明' })
  const told = { red: [] as string[], ming: [] as string[] }
  const spy = (m: typeof v.mirror, out: string[]) => {
    const { play } = m as unknown as { play(b: { sounds: { id: string }[] }): number }
    ;(m as unknown as { play: typeof play }).play = function (b) {
      out.push(...b.sounds.map((s) => s.id))
      return play.call(this, b)
    }
  }
  spy(v.mirror, told.red)
  spy(w.mirror, told.ming)
  const own: string[] = []
  // far 的线自己会送：借它走，客人那边响的从这里听
  const listen = v.b.realm.tick.bind(v.b.realm)
  v.b.realm.tick = () => {
    ears.hear = (s) => void own.push(s.id)
    const r = listen()
    ears.hear = null
    return r
  }
  const all = async (n: number) => {
    for (let i = 0; i < n; i++) {
      await v.go(1)
      w.line.pass()
      const { hear } = ears
      ears.hear = null
      w.b.realm.tick()
      ears.hear = hear
      w.line.pass()
    }
  }
  const h = horse(v)
  await all(10)
  v.p.vehicles.ride(h)
  await all(10)
  v.me.input = Object.assign(still(), { forward: 1 })
  for (const l of [own, told.red, told.ming]) l.length = 0
  await all(80)
  const hoof = (l: string[]) => l.filter((s) => /gallop|step/.test(s)).length
  assert.ok(hoof(own) > 5, own.join())
  assert.equal(hoof(told.red), 0)
  assert.ok(Math.abs(hoof(told.ming) - hoof(own)) <= 2, `${hoof(told.ming)} ${hoof(own)}`)
  assert.ok(own.filter((s) => /^entity\.(horse|boat)/.test(s)).every((s) => OWN_SOUND.test(s) || told.red.includes(s)), own.join())
  v.p.vehicles.leave()
  lake(v)
  v.me.input = still()
  const b = await boat(v, -5.5, -15.5)
  v.p.vehicles.ride(b)
  await all(10)
  for (const l of [own, told.red, told.ming]) l.length = 0
  v.me.input = Object.assign(still(), { forward: 1 })
  const turns = new Set<number>()
  for (let i = 0; i < 60; i++) {
    await all(1)
    turns.add(w.b.realm.entities.boats[0].paddles[0])
  }
  v.me.input = still()
  await all(10)
  const oar = (l: string[]) => l.filter((s) => s.startsWith('entity.boat.paddle')).length
  assert.ok(oar(own) > 3)
  assert.equal(oar(told.red), 0)
  assert.equal(oar(told.ming), oar(own))
  assert.ok(turns.size > 20, '旁边的人看得见桨在动')
})

test('改快自己的钟，船和马也跑不快', async () => {
  const v = await far({ mode: 'creative', there: 0, back: 0 })
  lake(v)
  const b = await boat(v, 0.5, -20.5)
  v.p.vehicles.ride(b)
  await v.go(6)
  v.me.head.rotation.set(0, 0, 0)
  v.me.input = Object.assign(still(), { forward: 1 })
  await v.go(20)
  const from = b.pos.z
  await v.go(20)
  const fair = b.pos.z - from
  const at = b.pos.z
  await v.go(20, () => {
    v.b.realm.tick()
    v.b.realm.tick()
  })
  assert.ok(fair > 1 && b.pos.z - at < fair * 1.8, `${b.pos.z - at} 比 ${fair}`)
})

test('马中了药水、挨了打、摔下悬崖：先跑的还是对得上，疼不疼听主人的', async () => {
  const v = await far()
  flat(v, -1, -20, 20, -20, 20, 'stone')
  for (let y = 0; y < 12; y++) flat(v, y, -3, 3, -3, 3, 'stone')
  const h = v.a.realm.entities.summon('horse', 0.5, 12, 0.5) as Horse
  h.tamed = true
  h.saddle = { item: 'minecraft:saddle', count: 1 }
  h.vitals.addEffect('speed', 1, 4000)
  h.vitals.addEffect('jump_boost', 1, 4000)
  v.p.teleport(0.5, 12, 0.5)
  await v.go(12)
  v.p.vehicles.ride(h)
  await v.go(12)
  v.mine.clear()
  const n = v.ahead.corrected
  const health = [h.vitals.health, v.p.vitals.health]
  let sore = 20
  v.me.input = Object.assign(still(), { forward: 1 })
  await v.go(60, () => (sore = Math.min(sore, v.p.vitals.health)))
  assert.ok(h.pos.y < 1)
  assert.ok(h.vitals.health < health[0] && sore < health[1], '主人那边都摔疼了')
  assert.ok(v.agree() > 50)
  assert.equal(v.ahead.corrected, n)
  await v.go(12)
  assert.equal(v.me.vitals.health, v.p.vitals.health)
  h.hurtBy('player_attack', 2, { from: { x: h.pos.x + 1, z: h.pos.z } })
  await v.go(30)
  v.mine.clear()
  await v.go(30)
  assert.ok(v.agree() > 20)
  await v.same()
})

test('主人从头说一遍（换了维度回来）的时候正骑着马：接着骑，接着先走', async () => {
  const v = await far({ mode: 'creative' })
  const h = horse(v)
  await v.go(4)
  v.p.vehicles.ride(h)
  await v.go(12)
  v.me.input = Object.assign(still(), { forward: 1 })
  await v.go(20)
  const old = v.me.vehicles.riding
  for (const g of (v.door as unknown as { guests: Iterable<{ greet: boolean }> }).guests) g.greet = true
  await v.go(20)
  const now = v.me.vehicles.driving
  assert.ok(now && now !== old, '换成了新的那一匹')
  assert.ok(now.riders.includes(v.me.player))
  v.mine.clear()
  const n = v.ahead.corrected
  await v.go(40)
  assert.ok(v.agree() > 30)
  assert.equal(v.ahead.corrected, n)
  await v.same()
})

test('骑着马按 Shift 当场下来；主人把人传走了、马死了：跟着下来', async () => {
  const v = await far()
  const h = horse(v)
  await v.go(4)
  v.p.vehicles.ride(h)
  await v.go(12)
  v.me.input = Object.assign(still(), { forward: 1 })
  await v.go(20)
  v.mine.clear()
  const n = v.ahead.corrected
  v.me.input = Object.assign(still(), { sneak: true, left: 1 })
  await v.go(1)
  assert.equal(v.me.vehicles.riding, null)
  assert.equal(v.p.vehicles.riding, h)
  // 下来的那一步站在哪，两边一样；再往后马会把人挤开一点，那是主人的事
  const [off] = [...v.mine.keys()].slice(-1)
  await v.go(20)
  assert.equal(v.p.vehicles.riding, null)
  const at = (s: string) => (JSON.parse(s) as [{ x: number; z: number }])[0]
  const [a, b] = [at(v.mine.get(off)!), at(v.did.get(off)!)]
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.2, `${JSON.stringify(a)} ${JSON.stringify(b)}`)
  assert.ok(v.ahead.corrected - n < 12)
  v.me.input = Object.assign(still(), { forward: 1 })
  await v.go(10)
  v.p.vehicles.ride(h)
  await v.go(12)
  assert.ok(v.me.vehicles.driving)
  v.p.teleport(12.5, 0, 12.5)
  await v.go(12)
  assert.equal(v.me.vehicles.riding, null)
  assert.ok(Math.hypot(v.me.player.pos.x - 12.5, v.me.player.pos.z - 12.5) < 4)
  v.p.vehicles.ride(h)
  await v.go(12)
  h.vitals.hurt('generic_kill', 1000)
  await v.go(40)
  assert.equal(v.me.vehicles.riding, null)
  assert.equal(v.b.realm.entities.mobs.length, 0)
  v.mine.clear()
  await v.go(20)
  assert.ok(v.agree() > 10)
  await v.same()
})

test('网断了一会儿又通了：船先停着，后来补上，不会一直差着', async () => {
  const v = await far({ mode: 'creative' })
  flat(v, -1, -24, 24, -24, 24, 'water')
  const b = await boat(v, 0.5, -15.5)
  v.p.vehicles.ride(b)
  await v.go(12)
  v.me.input = Object.assign(still(), { forward: 1 })
  await v.go(10)
  const { send } = v.line.guest
  const late: Uint8Array[] = []
  v.line.guest.send = (m) => void late.push(m)
  await v.go(25)
  v.line.guest.send = send
  for (const m of late) send(m)
  await v.go(60)
  const n = v.ahead.corrected
  v.mine.clear()
  await v.go(40)
  assert.ok(v.agree() > 15)
  assert.equal(v.ahead.corrected, n)
  await v.same()
})

test('mod：player.vehicle 看坐着什么、改速度、请人下来；dismount 事件能拦，先下来的客人又坐回去', async () => {
  const v = await far({ mode: 'creative' })
  const script = `
    mc.on('chat', (e) => {
      const r = e.player.vehicle
      if (e.text === 'look') mc.message(r ? [r.type, r.seat, r.driving, r.riders.length, r.rider].join() : '没坐着')
      if (e.text === 'push') r.setVelocity(0, 0.5, 0)
      if (e.text === 'off') mc.message(String(e.player.dismount()))
    })
    mc.on('dismount', (e) => { if (e.vehicle.type === 'minecraft:horse') e.cancel() })
  `
  const { scripts } = v.a.realm
  assert.deepEqual(scripts!.load([{ manifest: { id: 't48', name: 't', version: '1', script: 'main.js' }, files: {}, script } as never]), ['t48'])
  const seen: string[] = []
  v.a.me.onMessage = (t) => void seen.push(t)
  const ask = async (text: string) => {
    v.mirror.chat(text)
    seen.length = 0
    await v.go(8)
    return seen.filter((t) => !t.startsWith('<')).join('；')
  }
  assert.equal(await ask('look'), '没坐着')
  const h = horse(v)
  await v.go(4)
  v.p.vehicles.ride(h)
  await v.go(12)
  assert.equal(await ask('look'), 'minecraft:horse,0,true,1,minecraft:player')
  h.saddle = null
  assert.equal(await ask('look'), 'minecraft:horse,0,false,1,minecraft:player')
  h.saddle = { item: 'minecraft:saddle', count: 1 }
  await v.go(12)
  let high = 0
  v.mirror.chat('push')
  await v.go(14, () => (high = Math.max(high, h.pos.y)))
  assert.ok(high > 1, `${high}`)
  await v.go(20)
  // 马上下不来
  v.me.input = Object.assign(still(), { sneak: true })
  await v.go(8)
  v.me.input = still()
  await v.go(12)
  assert.equal(v.p.vehicles.riding, h)
  assert.ok(v.me.vehicles.driving, '又坐回去了')
  await v.same()
  await v.go(1)
  assert.equal(await ask('off'), 'true')
  await v.go(8)
  assert.equal(v.p.vehicles.riding, null)
  assert.equal(v.me.vehicles.riding, null)
})
