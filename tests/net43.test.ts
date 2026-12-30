import assert from 'node:assert/strict'
import { test } from 'node:test'
import { still } from '../src/control/person'
import { Boat } from '../src/entity/boat'
import { Minecart } from '../src/entity/cart'
import { Dragon } from '../src/entity/dragon/dragon'
import { FallingBlock } from '../src/entity/fallingBlock'
import { decode, encode } from '../src/net/codec'
import { Door } from '../src/net/door'
import { looksOf, type Thing } from '../src/net/looks'
import type { FromGuest, FromHost, Link } from '../src/net/messages'
import { Mirror } from '../src/net/mirror'
import { Shadow, Watch } from '../src/net/watch'
import { ears } from '../src/sound/bus'
import { hold, open, S, type World } from './realm'

/** 测试里一秒走几百刻，不嫌他话多 */
const FAST = { chatty: Infinity }

/** 一根线的两头：说的话先攒着，pass 的时候送到对面（真的变成字节再变回来） */
function wire(): { host: Link; guest: Link; pass(): void; bytes: number } {
  const make = () => ({ out: [] as Uint8Array[], onMessage: null, onClose: null, closed: false }) as unknown as Link & { out: Uint8Array[]; closed: boolean }
  const [host, guest] = [make(), make()]
  const w = {
    host,
    guest,
    bytes: 0,
    pass() {
      for (const [a, b] of [[guest, host], [host, guest]])
        for (const m of a.out.splice(0)) {
          w.bytes += m.length
          b.onMessage?.(m)
        }
    }
  }
  for (const [a, b] of [[host, guest], [guest, host]]) {
    a.send = (m) => void a.out.push(m)
    a.close = () => {
      a.closed = true
      w.pass()
      b.onClose?.()
    }
  }
  return w
}

/** 主人的世界、客人的世界，中间一根线 */
async function visit(o: { mode?: 'survival' | 'creative'; name?: string; host?: World; door?: Door } = {}) {
  const a = o.host ?? open({ mode: o.mode })
  const door = o.door ?? new Door(a.realm, FAST)
  const b = open()
  b.realm.scripts = null
  const line = wire()
  const mirror = new Mirror(b.realm, line.guest, o.name ?? '小红')
  let ended = ''
  mirror.onOpen = async () => b.t.info as never
  mirror.onEnd = (why) => (ended = why)
  door.admit(line.host)
  mirror.knock([])
  line.pass()
  /** 两边各走 n 刻 */
  const go = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      a.realm.tick()
      line.pass()
      await null
      await null
      b.realm.tick()
      line.pass()
    }
  }
  await go(4)
  const his = () => a.realm.everyone.find((p) => p.name === mirror.name)!
  return { a, b, door, mirror, line, go, his, me: b.me, ended: () => ended }
}

/** 主人那边看得见的每一样，在客人这边都有一样的一个，每个字段都一样 */
function alike(v: Awaited<ReturnType<typeof visit>>): number {
  while (v.b.realm.tick()); // 客人那边攒着的都走完
  const known = (v.door as unknown as { watch: { known: Map<object, { id: number; thing: Thing; last: unknown[] }> } }).watch.known
  const shadow = (v.mirror as unknown as { shadow: Shadow }).shadow
  const ids = new Map([...known.values()].map((k) => [shadow.of(k.id), k.id]))
  for (const k of known.values()) {
    const o = shadow.of(k.id)
    assert.ok(o, `客人那边没有 ${k.thing}`)
    looksOf(k.thing).forEach((f, i) => {
      if (o === v.me && ['slot', 'held', 'sneaking', 'name'].includes(f.name)) return
      const got = f.ref ? (ids.get(f.get(o) as object) ?? 0) : f.get(o)
      assert.deepEqual(got ?? null, k.last[i] ?? null, `${k.thing} 的 ${f.name}`)
    })
  }
  // 客人那边也没有多出来的
  const lists = (r: World['realm']) => {
    const e = r.entities
    return [r.everyone, r.drops, e.mobs, e.arrows, e.orbs, e.thrown, e.eyes, e.tnts, e.falling, e.clouds, e.fleet.carts, e.fleet.boats, r.flight.rockets, r.frames.list].map((l) => l.length)
  }
  // 主人这一刻说完以后又掉下来的（战利品表要等一等才读好）不算
  const count = (...things: string[]) => [...known.values()].filter((k) => things.includes(k.thing.split(':')[0])).length
  assert.deepEqual(lists(v.b.realm), [count('person'), count('drop'), count('mob'), count('arrow', 'trident'), count('orb'), count('thrown', 'bullet'), count('eye'), count('tnt'), count('falling'), count('cloud'), count('cart'), count('boat'), count('rocket'), count('frame')])
  return known.size
}

test('字节：什么都能发，一个数都不差；-0 还是 -0；坏了的说得出来', () => {
  const v = {
    n: [0, 1, -1, 127, 128, -8.457182096750818, Math.fround(0.1), 1e300, -0, 2 ** 40, -(2 ** 40)],
    s: ['小红', '小红', '', 'minecraft:stone'],
    b: [true, false, null, undefined],
    a: [new Uint8Array([1, 2]), new Uint16Array([65535]), Int32Array.from([-5, 5]), new Float32Array([0.5])],
    big: 123456789012345678901234567890n,
    o: { x: { y: [{}] } }
  }
  const back = decode(encode(v)) as typeof v
  assert.deepEqual(back, v)
  assert.ok(Object.is(back.n[8], -0))
  // 重复的字只写一次
  assert.ok(encode(['minecraft:diamond_sword', 'minecraft:diamond_sword']).length < 34)
  assert.throws(() => encode({ f: () => 1 }), /发不出去/)
  const bytes = encode(v)
  for (let n = 0; n < bytes.length; n++) assert.throws(() => decode(bytes.slice(0, n)))
  // 说自己有四十亿项的列表：不能真的去要那么多内存
  assert.throws(() => decode(new Uint8Array([9, 255, 255, 255, 255, 15])), /不完整/)
  assert.throws(() => decode(new Uint8Array([...bytes, 0])), /多的/)
  let deep: unknown = 1
  for (let i = 0; i < 100; i++) deep = [deep]
  assert.throws(() => decode(encode(deep)), /太深/)
  assert.equal(Object.getPrototypeOf(decode(encode(JSON.parse('{"__proto__":{"bad":1}}')))), Object.prototype)
})

test('进门：两边都有两个人，客人知道自己是谁；主人那边叫小红，和 /player 叫来的一样', async () => {
  const v = await visit()
  assert.deepEqual(v.a.realm.everyone.map((p) => p.name), ['玩家', '小红'])
  assert.deepEqual(v.b.realm.everyone.map((p) => p.name).sort(), ['小红', '玩家'])
  assert.equal(v.me.name, '小红')
  assert.equal(v.me.id, '小红')
  assert.ok(v.me.spawned)
  assert.deepEqual(v.door.people, ['小红'])
  alike(v)
})

test('客人按键，主人那边的人动，客人看见自己动', async () => {
  const v = await visit()
  const keys = still()
  v.me.input = keys
  keys.forward = 1
  keys.sprint = true
  v.me.head.rotation.set(0, Math.PI / 2, 0) // 朝西
  const x = v.me.player.pos.x
  await v.go(20)
  assert.ok(v.me.player.pos.x < x - 2, `走了 ${x - v.me.player.pos.x}`)
  assert.equal(v.me.player.pos.x, v.his().player.pos.x)
  assert.ok(v.his().player.sprinting && v.me.player.sprinting)
  keys.forward = 0
  await v.go(30)
  assert.equal(v.me.player.pos.x, v.me.player.prevPos.x)
  alike(v)
})

test('打起来：一百多刻以后两边每一样东西还是一个数都不差', async () => {
  const v = await visit()
  const { a } = v
  for (const [kind, x, z] of [['zombie', 5, 5], ['skeleton', -6, 3], ['creeper', 7, -6], ['cow', 3, -3], ['sheep', -3, -4], ['wolf', 4, 2], ['chicken', -2, 5], ['slime', 8, 8], ['piglin', -7, -7], ['villager', 2, 8], ['iron_golem', -8, 6], ['cat', 1, -6], ['horse', 6, 0], ['enderman', -9, 0], ['witch', 9, -2]] as const) a.mob(kind, x, z)
  hold(v.his(), 'iron_sword')
  v.me.input = { ...still(), forward: 1 }
  let most = 0
  for (let i = 0; i < 160; i++) {
    if (i % 12 === 0) v.me.leftClick()
    v.me.head.rotation.y += 0.05
    await v.go()
    most = Math.max(most, alike(v))
  }
  assert.ok(most >= 18, `一共 ${most} 样`)
  // 有箭飞过、有东西死过、掉过东西，才算试过了来和去
  assert.ok(a.realm.entities.mobs.some((m) => m.vitals.health < m.vitals.maxHealth))
})

test('别的东西也一样：箭、掉落物、经验、TNT、沙子、船、矿车、展示框、鱼钩', async () => {
  const v = await visit({ mode: 'creative' })
  const { a } = v
  const e = a.realm.entities
  a.say('/give stone 3')
  a.me.dropHeld()
  e.dropXp(3, 1, 3, 20)
  e.primeTnt(5, 1, 5)
  e.fleet.carts.push(new Minecart('chest_minecart', 2.5, 0, 2.5))
  e.fleet.boats.push(new Boat('oak_boat', -3, 0, 3))
  e.falling.push(new FallingBlock(4, 9, 4, S('sand')))
  a.realm.frames.add(1, 1, 1, 2, { item: 'minecraft:clock', count: 1 })
  hold(a.me, 'fishing_rod')
  a.me.aim.update(1)
  a.me.rightTap()
  const seen = new Set<string>()
  for (let i = 0; i < 100; i++) {
    await v.go()
    alike(v)
    for (const k of (v.door as unknown as { watch: { known: Map<object, { thing: string }> } }).watch.known.values()) seen.add(k.thing)
  }
  for (const k of ['drop', 'orb', 'tnt', 'hook', 'cart', 'boat', 'falling', 'frame']) assert.ok(seen.has(k), `没有试到 ${k}`)
  assert.equal(v.b.realm.entities.tnts.length, 0, '炸完了两边都没了')
})

test('写了哪一格：要过的区块才说，两边一样；客人自己不推想', async () => {
  const v = await visit()
  ;(v.mirror as unknown as { asked: number[] }).asked.push(0, 0)
  await v.go()
  v.a.put(3, 5, 3, 'stone')
  v.a.put(40, 5, 3, 'stone')
  const sent: number[] = []
  const take = v.line.guest.onMessage!
  v.line.guest.onMessage = (b) => {
    const m = decode(b) as FromHost
    if (m.t === 'beat') sent.push(m.writes.length)
    take(b)
  }
  await v.go(3)
  assert.deepEqual(sent, [4, 0, 0], '一格只说一次')
  assert.equal(v.b.name(3, 5, 3), 'stone')
  assert.equal(v.b.name(40, 5, 3), 'air')
})

test('要区块：主人把那里改过的格子都给他', async () => {
  const v = await visit()
  v.a.t.edits.set('2,-1', new Map([[5, S('dirt')], [6, S('sand')]]))
  const ready = (v.b.t as unknown as { guestOf(cx: number, cz: number): Promise<void> }).guestOf(2, -1)
  await v.go(2)
  await ready
  assert.deepEqual([...v.b.t.edits.get('2,-1')!], [[5, S('dirt')], [6, S('sand')]])
})

test('自己的事只告诉自己：血、饿不饿、背包、经验；别人只看得见手里拿的', async () => {
  const host = open()
  const door = new Door(host.realm, FAST)
  const [v, w] = [await visit({ host, door, name: '小红' }), await visit({ host, door, name: '小明' })]
  const p = v.his()
  p.vitals.health = 7
  p.vitals.food.foodLevel = 3
  p.inventory.slots[20] = { item: 'minecraft:diamond', count: 5 }
  hold(p, 'apple', 4)
  p.xp.level = 9
  for (let i = 0; i < 4; i++) {
    await v.go()
    w.line.pass()
    w.b.realm.tick()
  }
  assert.equal(v.me.vitals.health, 7)
  assert.equal(v.me.vitals.food.foodLevel, 3)
  assert.equal(v.me.xp.level, 9)
  assert.deepEqual(v.me.inventory.slots[20], { item: 'minecraft:diamond', count: 5 })
  const other = w.b.realm.everyone.find((o) => o.name === '小红')!
  assert.deepEqual(other.held, { item: 'minecraft:apple', count: 4 })
  assert.equal(other.inventory.slots[20], null)
  assert.equal(other.vitals.health, 20)
  assert.equal(other.xp.level, 0)
})

test('药水效果：自己知道还剩多久，每刻自己减，不用主人一直说；别人只知道有没有', async () => {
  const v = await visit()
  v.his().vitals.effects.set('speed', { amplifier: 1, duration: 200 } as never)
  await v.go(2)
  const left = v.me.vitals.effects.get('speed')!.duration
  await v.go(10)
  assert.equal(v.me.vitals.effects.get('speed')!.duration, v.his().vitals.effects.get('speed')!.duration)
  assert.ok(left - v.me.vitals.effects.get('speed')!.duration >= 9)
})

test('死了告诉他；点重生再回来', async () => {
  const v = await visit()
  let died = ''
  v.me.onDeath = (m) => (died = m)
  v.his().vitals.hurt('generic_kill', 1000)
  await v.go(3)
  assert.match(died, /小红/)
  assert.ok(v.me.vitals.dead)
  v.me.respawn()
  await v.go(4)
  assert.ok(!v.me.vitals.dead)
  assert.equal(v.me.vitals.health, 20)
})

test('说话两边都听见；客人不能用命令', async () => {
  const v = await visit()
  const heard: string[] = []
  v.me.onMessage = (t) => void heard.push(t)
  v.mirror.chat('你好')
  v.mirror.chat('/gamemode creative')
  await v.go(2)
  assert.ok(v.a.chat.includes('<小红> 你好'))
  assert.ok(heard.includes('<小红> 你好'))
  assert.ok(heard.some((t) => t.includes('不能用命令')))
  assert.equal(v.his().mode, 'survival')
  v.door.hostSays('来啦', v.a.say('来啦'))
  v.door.hostSays('/time set 0', v.a.say('/time set 0'))
  await v.go()
  assert.equal(heard.filter((t) => t.includes('来啦')).length, 1)
  assert.ok(!heard.some((t) => /时间|tick/.test(t)), '命令的回答只给主人看')
})

test('声音：主人那边响的，客人也听得见；只有主人自己听得见的不说', async () => {
  const heard: string[] = []
  ears.hear = (s) => void heard.push(s.id)
  const v = await visit()
  const got: string[] = []
  const take = v.line.guest.onMessage!
  v.line.guest.onMessage = (b) => {
    const m = decode(b) as FromHost
    if (m.t === 'beat') got.push(...m.sounds.map((s) => s.id))
    take(b)
  }
  v.a.mob('cow', 2, 2).vitals.hurt('player_attack', 1)
  await v.go(2)
  assert.ok(got.some((id) => id.includes('cow')), got.join())
  got.length = 0
  v.a.realm.aside = true
  ears.hear!({ id: 'x', x: 0, y: 0, z: 0, volume: 1, pitch: 1, source: 'blocks' })
  v.a.realm.aside = false
  await v.go(1)
  assert.ok(!got.includes('x'))
  v.door.close()
  ears.hear = null
})

test('不让进：两边的游戏不一样、名字有人用着、名字不合规矩；都说得出为什么', async () => {
  const v = await visit()
  const again = await visit({ host: v.a, door: v.door, name: '小红' })
  assert.match(again.ended(), /已经在里面/)
  assert.match((await visit({ host: v.a, door: v.door, name: '玩家' })).ended(), /是主人/)
  assert.match((await visit({ host: v.a, door: v.door, name: 'a b' })).ended(), /名字只能用/)
  const line = wire()
  const said: FromHost[] = []
  line.guest.onMessage = (b) => void said.push(decode(b) as FromHost)
  v.door.admit(line.host)
  line.guest.send(encode({ t: 'hello', same: 'v0', name: '小明' } satisfies FromGuest))
  line.pass()
  assert.equal(said[0].t, 'no')
  assert.deepEqual(v.door.people, ['小红'])
})

test('乱说话的请出去，主人这边没事', async () => {
  for (const bad of [new Uint8Array([99]), new Uint8Array(0), encode({ t: 'want', chunks: [1, 2] }), encode(null)]) {
    const a = open()
    const door = new Door(a.realm)
    const line = wire()
    let why = ''
    line.guest.onMessage = (b) => (why = (decode(b) as { why: string }).why)
    door.admit(line.host)
    line.guest.send(bad)
    line.pass()
    assert.ok(why, '说了为什么')
    a.run(2)
    assert.equal(a.realm.everyone.length, 1)
  }
  // 进了门以后按键乱写：不听就是了
  const v = await visit()
  v.line.guest.send(encode({ t: 'act', move: [1e9, NaN], keys: -1, yaw: Infinity, pitch: 1e9, slot: 99, taps: [77, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }))
  v.line.pass()
  v.a.realm.tick()
  const p = v.his()
  assert.equal(p.input.forward, 1)
  assert.equal(p.slot, 0)
  assert.ok(Math.abs(p.head.rotation.x) <= Math.PI / 2 && Number.isFinite(p.head.rotation.y))
})

test('走了，东西替他留着；再来还在；存档里记着，不变成主人家的人', async () => {
  const v = await visit()
  v.his().inventory.slots[4] = { item: 'minecraft:diamond', count: 3 }
  v.his().teleport(6.5, 0, 6.5)
  await v.go()
  v.mirror.leave()
  assert.equal(v.a.realm.everyone.length, 1)
  assert.equal(v.a.realm.absent.get('小红')!.inventory[4]!.count, 3)
  const w = await visit({ host: v.a, door: v.door })
  assert.equal(w.me.inventory.slots[4]!.count, 3)
  assert.ok(Math.abs(w.me.player.pos.x - 6.5) < 0.01)
  assert.equal(v.a.realm.absent.size, 0)
  const { saveAbsent, savePeople } = await import('../src/control/puppet')
  assert.deepEqual(savePeople(v.a.realm), [])
  assert.deepEqual(saveAbsent(v.a.realm).map((s) => s.name), ['小红'])
})

test('主人去了别的维度：客人停着；回来了从头说一遍，接着走', async () => {
  const v = await visit()
  const cow = v.a.mob('cow', 3, 3)
  v.a.realm.entities.primeTnt(30, 1, 30)
  v.a.realm.entities.dropXp(20, 1, 20, 3)
  await v.go(3)
  v.a.realm.entities.tnts = []
  v.a.realm.entities.orbs = []
  const paused: boolean[] = []
  v.mirror.onPaused = (p) => void paused.push(p)
  v.a.t.dimension = 'nether'
  v.a.me.dimension = 'nether'
  v.a.realm.entities.mobs = []
  const x = v.me.player.pos.x
  await v.go(5)
  assert.deepEqual(paused, [true])
  assert.equal(v.me.player.pos.x, x)
  v.a.t.dimension = 'overworld'
  v.a.me.dimension = 'overworld'
  v.a.realm.entities.mobs = [cow]
  v.a.realm.entities.primeTnt(30, 1, 30)
  v.a.realm.entities.fleet.carts.push(new Minecart('minecart', 9.5, 0, 9.5))
  await v.go(6)
  assert.deepEqual(paused, [true, false])
  assert.equal(v.b.realm.entities.mobs.length, 1)
  alike(v)
})

test('没等到下一刻就停着；攒多了快走几步追上', async () => {
  const v = await visit()
  v.a.mob('cow', 3, 3)
  await v.go(2)
  assert.equal(v.b.realm.tick(), false)
  for (let i = 0; i < 10; i++) v.a.realm.tick()
  v.line.pass()
  assert.equal(v.b.realm.tick(), true)
  assert.equal((v.mirror as unknown as { queue: unknown[] }).queue.length, 3)
  while (v.b.realm.tick());
  alike(v)
})

test('站着不动的东西一个字节都不发；猜错了才发', () => {
  const w = new Watch()
  const cart = { pos: { x: 1, y: 2, z: 3 }, prevPos: { x: 1, y: 2, z: 3 }, value: 5, age: 0 }
  assert.equal(w.look([['orb', cart]]).born.length, 1)
  assert.deepEqual(w.look([['orb', cart]]).changed, [])
  cart.age = 1
  assert.equal(w.look([['orb', cart]]).changed.length, 1)
  cart.age = 2
  assert.deepEqual(w.look([['orb', cart]]).changed, [], '接着走猜得到')
  cart.pos.x = 1.5
  cart.age = 3
  assert.equal(w.look([['orb', cart]]).changed[0].length, 3)
  cart.prevPos.x = 1.5
  cart.age = 4
  assert.deepEqual(w.look([['orb', cart]]).changed, [], '上一刻的位置就是上次发过去的')
  assert.deepEqual(w.look([]).gone, [1])
})

test('有人半路进来：已经走了很久的数，接着猜也不差', async () => {
  const host = open()
  const door = new Door(host.realm, FAST)
  const v = await visit({ host, door })
  host.mob('cow', 3, 3)
  host.mob('chicken', -3, 3)
  await v.go(40)
  const w = await visit({ host, door, name: '小明' })
  await w.go(20)
  v.line.pass()
  alike(w)
  alike(v)
})

test('手上换一格、扔、换手、飞、起床、照着拿：都到了主人那边', async () => {
  const v = await visit({ mode: 'creative' })
  const p = v.his()
  p.inventory.slots.fill(null)
  p.inventory.slots[3] = { item: 'minecraft:stone', count: 5 }
  v.me.slot = 3
  await v.go(2)
  assert.equal(p.slot, 3)
  assert.equal(p.held?.item, 'minecraft:stone')
  v.me.dropHeld()
  await v.go(2)
  assert.equal(v.a.realm.drops.length, 1) // 创造模式扔一个，手上不少
  v.me.hands.swap()
  await v.go(2)
  assert.equal(p.inventory.offhand?.count, 5)
  v.me.hands.swap()
  v.me.dropHeld(true)
  await v.go(2)
  assert.equal(p.held, null)
  v.me.toggleFly()
  await v.go(2)
  assert.ok(p.player.flying && v.me.player.flying)
  v.me.toggleFly()
  await v.go(20)
  // 睡着的时候只听“起床”
  v.a.t.dayTime = 14000
  v.a.put(5, 0, 5, 'red_bed[facing=north,part=head]')
  v.a.put(5, 0, 6, 'red_bed[facing=north,part=foot]')
  const slept: boolean[] = []
  v.me.onSleep = (s) => void slept.push(s)
  p.bed.sleeping = { head: [5, 0, 5], facing: 'north' }
  await v.go(2)
  assert.ok(v.me.bed.sleeping)
  v.me.toggleFly()
  await v.go(2)
  assert.ok(!p.player.flying)
  v.me.bed.wakeUp()
  await v.go(2)
  assert.equal(p.bed.sleeping, null)
  assert.equal(v.me.bed.sleeping, null)
  assert.deepEqual(slept, [true, false])
  // 中键：照着对着的方块拿
  v.a.put(Math.floor(p.player.pos.x), -1, Math.floor(p.player.pos.z), 'gold_block')
  v.me.head.rotation.x = -Math.PI / 2
  await v.go(2)
  v.me.pickBlock()
  await v.go(2)
  assert.equal(v.me.held?.item, 'minecraft:gold_block')
})

test('进来站在主人旁边两格，不和他叠着，也不在墙里；四面都是墙就站在一起', async () => {
  const v = await visit()
  const [p, q] = [v.a.me.player.pos, v.his().player.pos]
  assert.ok(Math.abs(Math.hypot(p.x - q.x, p.z - q.z) - 2) < 0.01)
  const host = open()
  for (let y = 0; y < 4; y++) host.put(2, y, 0, 'stone')
  const door = new Door(host.realm, FAST)
  const w = await visit({ host, door })
  assert.equal(Math.floor(w.his().player.pos.z), 2)
  const shut = open()
  for (const [x, z] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) for (let y = 0; y < 5; y++) shut.put(x, y, z, 'stone')
  const u = await visit({ host: shut })
  assert.ok(Math.hypot(u.his().player.pos.x - shut.me.player.pos.x, u.his().player.pos.z - shut.me.player.pos.z) < 0.5)
})

test('主人开着导入的原版存档：不让进，说得出为什么', async () => {
  const host = open()
  ;(host.t as { world: unknown }).world = { meta: { source: 'vanilla' } }
  assert.match((await visit({ host })).ended(), /原版存档/)
})

test('身子多大跟着变：小的长大了、史莱姆变小了；药水喝了一直有的还是一直有', async () => {
  const v = await visit()
  const cow = v.a.mob('cow', 3, 3)
  const slime = v.a.mob('slime', -3, 3) as unknown as { setSize(n: number): void; body: { body: { width: number } } }
  cow.age = -5
  cow.syncBody()
  slime.setSize(4)
  await v.go(2)
  const his = () => [cow.body.body.height, slime.body.body.width]
  const mine = () => v.b.realm.entities.mobs.map((m) => (m.kind === 'cow' ? m.body.body.height : m.body.body.width))
  assert.deepEqual(mine(), his())
  await v.go(8)
  slime.setSize(1)
  await v.go(2)
  assert.ok(!cow.isBaby)
  assert.deepEqual(mine(), his())
  v.his().vitals.effects.set('night_vision', { amplifier: 0, duration: -1 } as never)
  await v.go(5)
  assert.equal(v.me.vitals.effects.get('night_vision')!.duration, -1)
})

test('龙的身子跟着头走过的路弯：客人那边记的路一样', () => {
  const his = new Dragon(0, 80, 0)
  const watch = new Watch()
  const list: Dragon[] = []
  const shadow = new Shadow({ make: () => list[list.push(new Dragon(0, 80, 0)) - 1], gone: (_, o) => void list.splice(list.indexOf(o as Dragon), 1) })
  const road = (d: Dragon) => Array.from({ length: 20 }, (_, i) => (d as unknown as { history: { at(n: number): { y: number; yaw: number } } }).history.at(i))
  for (let i = 0; i < 40; i++) {
    his.pos.y += Math.sin(i / 5)
    his.yaw += 3
    // 中间有几刻停着不动：也要记
    ;(his as unknown as { history: { record(y: number, yaw: number): void } }).history.record(i > 20 && i < 25 ? 80 : his.pos.y, i > 20 && i < 25 ? 10 : his.yaw)
    shadow.apply(decode(encode(watch.look([['dragon', his]]))) as never)
  }
  assert.deepEqual(road(list[0]), road(his))
  shadow.apply(watch.look([]))
  assert.equal(list.length, 0)
})

test('别人的副手也看得见；一直不说话的当他走了；再来一次大家也知道', async () => {
  const host = open()
  const door = new Door(host.realm, FAST)
  const [v, w] = [await visit({ host, door, name: '小红' }), await visit({ host, door, name: '小明' })]
  v.his().inventory.slots[36] = { item: 'minecraft:shield', count: 1 }
  await v.go(2)
  w.line.pass()
  while (w.b.realm.tick());
  assert.equal(w.b.realm.everyone.find((o) => o.name === '小红')!.inventory.offhand?.item, 'minecraft:shield')
  const now = Date.now
  try {
    Date.now = () => now() + 31000
    w.b.realm.tick() // 小明说了一句，小红没有
    w.line.pass()
    ;(door as unknown as { check(): void }).check() // 每 3 秒看一次
  } finally {
    Date.now = now
  }
  assert.deepEqual(door.people, ['小明'])
  host.chat.length = 0
  await visit({ host, door, name: '小红' })
  assert.ok(host.chat.includes('小红加入了游戏'))
})

test('要的区块太多、手上选第 10 格：不答应；进了门再敲一次门没事', async () => {
  const v = await visit()
  v.line.guest.send(encode({ t: 'act', move: [0, 0], keys: 0, yaw: 0, pitch: 0, slot: 9, taps: [] }))
  v.line.pass()
  v.a.realm.tick()
  assert.equal(v.his().slot, 0)
  v.mirror.knock([])
  await v.go(2)
  assert.deepEqual(v.a.realm.everyone.map((p) => p.name), ['玩家', '小红'])
  assert.equal(v.ended(), '')
  v.line.guest.send(encode({ t: 'want', chunks: Array.from({ length: 10000 }, (_, i) => i) }))
  v.line.pass()
  assert.match(v.ended(), /太多/)
})

test('说得太快的请出去；密码不对、人满了不让进（v44）', async () => {
  const host = open()
  const v = await visit({ host, door: new Door(host.realm) })
  for (let i = 0; i < 300; i++) v.line.guest.send(encode({ t: 'drop', chunks: [] } satisfies FromGuest))
  v.line.pass()
  assert.match(v.ended(), /太快/)
  assert.deepEqual(v.a.realm.everyone.map((p) => p.name), ['玩家'])
  const shut = open()
  const u = await visit({ host: shut, door: new Door(shut.realm, { key: '芝麻' }) })
  assert.match(u.ended(), /密码不对/)
  const small = open()
  const door = new Door(small.realm, { ...FAST, most: 1 })
  const one = await visit({ host: small, door })
  assert.equal(one.ended(), '')
  assert.match((await visit({ host: small, door, name: '小明' })).ended(), /满了/)
})

test('世界停着没话说的时候，过几秒说一声还在；真的没声音了客人自己知道断了（v44）', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] })
  const v = await visit()
  v.a.t.dimension = 'nether'
  v.a.me.dimension = 'nether'
  await v.go(2)
  for (let i = 0; i < 20; i++) {
    t.mock.timers.tick(3500)
    v.line.pass()
    v.b.realm.tick()
    v.line.pass()
  }
  assert.equal(v.ended(), '')
  assert.deepEqual(v.door.people, ['小红'])
  // 线断了但是没人告诉他
  t.mock.timers.tick(15000)
  v.b.realm.tick()
  assert.equal(v.ended(), '')
  t.mock.timers.tick(10000)
  v.b.realm.tick()
  assert.match(v.ended(), /断线/)
})

test('横着走、点左键打牛、说再见（v44 补的）', async () => {
  const v = await visit()
  v.me.input = { ...still(), left: 1 } // 朝北，左边是西
  const x = v.me.player.pos.x
  await v.go(15)
  assert.ok(v.me.player.pos.x < x - 0.5)
  v.me.input = still()
  await v.go(10)
  const p = v.his().player.pos
  const cow = v.a.mob('cow', p.x, p.z - 1.8)
  v.me.head.rotation.x = -0.4
  await v.go(2)
  v.me.leftClick()
  await v.go(2)
  assert.ok(cow.vitals.health < cow.vitals.maxHealth)
  v.line.guest.onClose = null
  v.line.guest.send(encode({ t: 'bye' } satisfies FromGuest))
  v.line.pass()
  assert.deepEqual(v.door.people, [])
})
