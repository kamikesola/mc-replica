/**
 * v51：拴绳、羊驼、流浪商人、雪傀儡、发射器装鞍在游戏里的那一层：右键做什么、栅栏上的绳结、断了、存档、排队、吐口水、做买卖、
 * 什么时候来什么时候走、铺雪、化掉、联机、mod、声音。和原版比数的在 lead51.test.ts
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Person } from '../src/control/person'
import { createMob, loadMob } from '../src/entity/bestiary'
import { Critter } from '../src/entity/critter'
import type { Horse } from '../src/entity/horse'
import { byKnot, byMob, byPlayer, leashable, tagOf } from '../src/entity/leash'
import { Llama, TraderLlama } from '../src/entity/llama'
import type { Mob } from '../src/entity/mob'
import { isMonsterKind, type MobKind } from '../src/entity/types'
import type { Wolf } from '../src/entity/wolf'
import { potionEffects } from '../src/items/potions'
import type { TradeMenu } from '../src/items/tradeMenu'
import { ears } from '../src/sound/bus'
import { subtitleOf } from '../src/sound/subtitles'
import { variants } from '../src/sound/synth'
import { Caravans } from '../src/village/caravan'
import { SnowGolem } from '../src/village/snowman'
import { Trader } from '../src/village/trader'
import { hold, open, S, type World } from './realm'
import { alike, visit } from './visit'

/** 自己哪也不想去 */
const quiet = <T extends Mob>(m: T): T => {
  if (m instanceof Critter) m.goals.choose = m.targets.choose = () => {}
  else if (isMonsterKind(m.kind)) (m as unknown as { ai(): void }).ai = () => {}
  return m
}
const mob = <T extends Mob = Mob>(w: World, kind: MobKind, x: number, z: number): T => quiet(w.mob<T>(kind, x, z))
const drops = (w: World) => w.realm.drops.map((d) => d.stack.item.slice(10)).sort()
const heard = <T>(f: () => T): string[] => {
  const got: string[] = []
  const { hear } = ears
  ears.hear = (s) => void got.push(s.id)
  f()
  ears.hear = hear
  return got
}
const copy = <T extends Mob>(m: Mob): T => loadMob(JSON.parse(JSON.stringify(m.toJSON()))) as T
const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)
const go = (p: Person, x: number, z: number) => void (p.player.pos = { x, y: 0, z })

// ---------------------------------------------------------------- 拴绳

test('拿着拴绳右键牵起来，用掉一根；再右键松开，绳子掉地上；创造模式不用掉也不掉', () => {
  for (const mode of ['survival', 'creative'] as const) {
    const w = open({ mode })
    const cow = mob(w, 'cow', 2.5, 0.5)
    hold(w.me, 'lead', 2)
    assert.equal(w.me.animals.use(cow), true)
    assert.deepEqual([cow.tie, w.me.held?.count], [byPlayer(w.me.id), mode === 'survival' ? 1 : 2])
    w.run(5)
    assert.equal(w.me.animals.use(cow), true)
    assert.deepEqual([cow.tie, w.me.held?.count, drops(w)], [null, mode === 'survival' ? 1 : 2, mode === 'survival' ? ['lead'] : []])
  }
})

test('怪物、村民、流浪商人牵不了；疣猪兽能；别人牵着的抢不走；生气的狼牵不了', () => {
  for (const [k, ok] of [['cow', 1], ['llama', 1], ['snow_golem', 1], ['iron_golem', 1], ['hoglin', 1], ['zoglin', 1], ['zombie', 0], ['creeper', 0], ['villager', 0], ['wandering_trader', 0]] as [MobKind, number][]) assert.equal(leashable(createMob(k, 0, 0, 0)), !!ok, k)
  const w = open()
  const cow = mob(w, 'cow', 2.5, 0.5)
  const b = w.call('小红', 3.5, 0.5)
  hold(b, 'lead')
  b.animals.use(cow)
  hold(w.me, 'lead')
  w.me.animals.use(cow)
  assert.deepEqual([cow.tie, w.me.held?.count, b.held], ['p:小红', 1, null])
  const wolf = mob<Wolf>(w, 'wolf', 1.5, 1.5)
  wolf.anger = 100
  w.me.animals.use(wolf)
  assert.equal(wolf.tie, null)
})

test('牵着走：跟到 2 格就站住；拉得快就被拽着走；一下子走远了，断了掉一根；我死了也掉', () => {
  const w = open()
  const cow = mob(w, 'cow', 2.5, 0.5)
  hold(w.me, 'lead')
  w.me.animals.use(cow)
  go(w.me, -2.5, 0.5)
  w.run(100)
  const d = far(cow.pos, w.me.player.pos)
  assert.ok(d > 1 && d < 3, `跟上来了 ${d}`)
  go(w.me, cow.pos.x - 8, 0.5)
  const x = cow.pos.x
  w.run(4)
  assert.ok(cow.pos.x < x - 0.5, '拽着走')
  go(w.me, cow.pos.x - 14, 0.5)
  w.run(2)
  assert.deepEqual([cow.tie, drops(w)], [null, ['lead']])

  hold(w.me, 'lead')
  go(w.me, cow.pos.x - 2, 0.5)
  w.me.animals.use(cow)
  w.run(2)
  w.me.vitals.hurt('out_of_world', 1000)
  w.run(3)
  assert.equal(cow.tie, null)
})

test('拴到栅栏上：牵着的都拴上去；点绳结全解开；打掉绳结、拆了栅栏也解开；石墙不行', () => {
  const w = open()
  w.put(4, 0, 0, 'oak_fence')
  w.put(4, 0, 4, 'cobblestone_wall')
  const list = [1.5, 2.5, 3.5].map((z) => mob(w, 'cow', 2.5, z))
  const tie = () => {
    for (const m of list) {
      hold(w.me, 'lead')
      w.me.animals.use(m)
    }
  }
  const { leads } = w.realm
  const all = (v: string | null) => assert.deepEqual(list.map((m) => m.tie), [v, v, v])
  tie()
  assert.equal(leads.useFence(w.me, 4, 0, 4), false)
  assert.deepEqual(heard(() => assert.equal(leads.useFence(w.me, 4, 0, 0), true)), ['entity.leash_knot.place'])
  all(byKnot(4, 0, 0))
  assert.deepEqual(leads.keys, ['k:4,0,0'])
  // 我手上没牵着东西：点一下绳结就全解开
  assert.deepEqual(heard(() => leads.useKnot(w.me, 'k:4,0,0')), ['entity.leash_knot.break'])
  w.run(2)
  all(null)
  assert.deepEqual(drops(w), ['lead', 'lead', 'lead'])

  w.realm.drops.length = 0
  tie()
  leads.useFence(w.me, 4, 0, 0)
  w.put(4, 0, 0, 'air')
  w.run(103)
  all(null)
  assert.equal(leads.keys.length, 0)
  assert.equal(drops(w).filter((n) => n === 'lead').length, 3)
})

test('手上牵着的点绳结：拴到同一个上面，原来的不解开；创造模式点开，绳子不掉', () => {
  const w = open({ mode: 'creative' })
  w.put(4, 0, 0, 'oak_fence')
  const [a, b] = [mob(w, 'cow', 2.5, 1.5), mob(w, 'cow', 2.5, 2.5)]
  hold(w.me, 'lead')
  w.me.animals.use(a)
  w.realm.leads.useFence(w.me, 4, 0, 0)
  w.me.animals.use(b)
  w.realm.leads.useKnot(w.me, 'k:4,0,0')
  assert.deepEqual([a.tie, b.tie], ['k:4,0,0', 'k:4,0,0'])
  w.realm.leads.useKnot(w.me, 'k:4,0,0')
  w.run(3)
  assert.deepEqual([a.tie, b.tie, drops(w)], [null, null, []])
})

test('眼睛看着绳结：右键、左键点到的是它，不是栅栏', () => {
  const w = open()
  w.put(0, 1, 2, 'oak_fence')
  w.put(0, 0, 2, 'oak_fence')
  const cow = mob(w, 'cow', 2.5, 0.5)
  hold(w.me, 'lead')
  w.me.animals.use(cow)
  w.realm.leads.useFence(w.me, 0, 1, 2)
  // 往南看，稍微往下一点，看着 y 1.5 那里
  w.me.head.rotation.y = Math.PI
  w.me.head.rotation.x = -0.02
  w.run(1)
  assert.equal(w.realm.leads.pick(w.me.eyePosition, w.me.lookDirection, 3), 'k:0,1,2')
  w.me.rightClick()
  w.run(2)
  assert.deepEqual([w.realm.leads.keys, cow.tie, w.name(0, 1, 2)], [[], null, 'oak_fence'])
  w.me.animals.use(Object.assign(cow, {}))
  hold(w.me, 'lead')
  w.me.animals.use(cow)
  w.realm.leads.useFence(w.me, 0, 1, 2)
  w.me.leftClick()
  w.run(2)
  assert.deepEqual([w.realm.leads.keys, cow.tie, w.name(0, 1, 2)], [[], null, 'oak_fence'])
})

test('存档：拴着的读回来还拴着，绳结自己长回来；栅栏没了、人没回来，等 100 刻就断', () => {
  const w = open()
  w.put(4, 0, 0, 'oak_fence')
  const cow = mob(w, 'cow', 2.5, 0.5)
  hold(w.me, 'lead')
  w.me.animals.use(cow)
  w.realm.leads.useFence(w.me, 4, 0, 0)
  const back = quiet(copy(cow))
  assert.equal(back.tie, 'k:4,0,0')
  w.realm.entities.take(cow)
  w.realm.leads.clear()
  w.realm.entities.adopt(back)
  w.run(3)
  assert.deepEqual([back.tie, w.realm.leads.keys], ['k:4,0,0', ['k:4,0,0']])

  w.realm.entities.take(back)
  w.realm.leads.clear()
  w.put(4, 0, 0, 'air')
  go(w.me, -9.5, 0.5)
  const lost = quiet(copy(cow))
  w.realm.entities.adopt(lost)
  w.run(90)
  assert.equal(lost.tie, 'k:4,0,0')
  w.run(20)
  assert.deepEqual([lost.tie, drops(w).at(-1)], [null, 'lead'])
})

test('死了的、骑着听话的马：死了掉绳子；骑着不拽，走远了照样断', () => {
  const w = open()
  const cow = mob(w, 'cow', 2.5, 0.5)
  hold(w.me, 'lead')
  w.me.animals.use(cow)
  cow.vitals.hurt('generic', 100)
  w.run(3)
  assert.ok(drops(w).includes('lead'))

  const b = w.call('小红', 0.5, 2.5)
  const h = mob<Horse>(w, 'horse', 2.5, 0.5)
  h.tameTo('小红')
  h.saddle = { item: 'minecraft:saddle', count: 1 }
  hold(w.me, 'lead')
  w.me.animals.use(h)
  b.animals.use(h)
  assert.equal(b.vehicles.driving, h)
  go(w.me, -5.5, 0.5)
  const x = h.pos.x
  w.run(10)
  assert.ok(Math.abs(h.pos.x - x) < 0.01, '没被拽走')
  assert.equal(h.tie, byPlayer(w.me.id))
  go(w.me, -9.5, 0.5)
  w.run(2)
  assert.equal(h.tie, null)
})

test('牵着的猪被雷劈成僵尸猪灵：还牵着，还能松开', () => {
  const w = open()
  const pig = mob(w, 'pig', 2.5, 0.5)
  hold(w.me, 'lead')
  w.me.animals.use(pig)
  const z = quiet(w.realm.entities.convert(pig, 'zombified_piglin'))
  w.run(3)
  assert.equal(z.tie, byPlayer(w.me.id))
  assert.equal(w.me.animals.use(z), true)
  assert.equal(z.tie, null)
})

test('商人掉下去、没了：他牵着的羊驼断开', () => {
  const w = open()
  const t = mob<Trader>(w, 'wandering_trader', 5.5, 0.5)
  const l = mob<TraderLlama>(w, 'trader_llama', 7.5, 0.5)
  t.despawn = 9999
  l.tie = byMob(tagOf(t))
  w.run(5)
  assert.ok(l.tie)
  t.vitals.hurt('generic', 100)
  w.run(30)
  assert.equal(l.tie, null)
  assert.ok(drops(w).includes('lead'))
})

// ---------------------------------------------------------------- 羊驼

const llama = (w: World, x = 2.5, z = 0.5, tame = true): Llama => {
  const m = mob<Llama>(w, 'llama', x, z)
  if (tame) m.tameTo(w.me.id)
  return m
}

test('没驯服的骑上去乱跑，甩下来，脾气攒够了就服；驯服了骑上去也不听', () => {
  const w = open()
  const m = w.mob<Llama>('llama', 2.5, 0.5)
  let tries = 0
  while (!m.tamed && tries++ < 60) {
    w.me.vehicles.getOff()
    go(w.me, m.pos.x + 1, m.pos.z)
    w.me.animals.use(m)
    w.run(400, () => m.tamed || !m.riders.length)
  }
  assert.ok(m.tamed, `骑了 ${tries} 次`)
  assert.ok(m.temper <= 30)
  assert.equal(w.me.vehicles.driving, null)
  assert.equal(m.canSaddle, false)
})

test('背箱子：力气几点就是几列，每列 3 格；铺地毯；苔藓地毯、马铠不行；死了都掉出来', async () => {
  const w = open()
  for (const n of [1, 3, 5]) {
    const m = llama(w)
    m.strength = n
    hold(w.me, 'chest')
    w.me.animals.use(m)
    assert.deepEqual([m.chested, m.items.length, w.me.held], [true, 3 * n, null])
    hold(w.me, 'red_carpet')
    w.me.animals.use(m)
    assert.deepEqual([m.armor?.item, w.me.held], ['minecraft:red_carpet', null])
    m.items[0] = { item: 'minecraft:diamond', count: 7 }
    const back = copy<Llama>(m)
    assert.deepEqual([back.strength, back.items.length, back.items[0]?.count, back.armor?.item, back.tamed], [n, 3 * n, 7, 'minecraft:red_carpet', true])
    go(w.me, -20, 0.5)
    m.vitals.hurt('generic', 100)
    w.run(25)
    await null
    const got = drops(w)
    for (const it of ['chest', 'diamond', 'red_carpet']) assert.ok(got.includes(it), `${n}: ${got}`)
    w.realm.drops.length = 0
    w.realm.entities.take(m)
  }
  const m = llama(w)
  assert.deepEqual(['white_carpet', 'moss_carpet', 'pale_moss_carpet', 'iron_horse_armor'].map((i) => m.wears(`minecraft:${i}`)), [true, false, false, false])
})

test('打它，它吐你一口，1 点；吐过就算了', () => {
  const w = open()
  const m = w.mob<Llama>('llama', 4.5, 0.5)
  w.run(3)
  m.hurtBy('player_attack', 1, { byPlayer: true })
  const hp = w.me.vitals.health
  const list = heard(() => w.run(200, () => w.me.vitals.health < hp))
  assert.ok(list.includes('entity.llama.spit'))
  assert.equal(hp - w.me.vitals.health, 1)
  assert.ok(w.me.player.velocity.x < 0, '往外推')
  assert.equal(list.filter((s) => s === 'entity.llama.spit').length, 1)
  assert.equal(w.run(300, () => w.realm.entities.thrown.length > 0), 300, '吐过就算了')
})

test('牵着一只，边上的一只跟一只排成一队；松开了就散', () => {
  const w = open()
  go(w.me, 0.5, 60.5)
  const list = [0, 1, 2, 3].map((i) => w.mob<Llama>('llama', 3.5 + i * 2.5, 60.5))
  hold(w.me, 'lead')
  w.me.animals.use(list[0])
  const queue = () => list.filter((m) => m.lead).length
  assert.ok(w.run(400, () => queue() === 3) < 400, `排上 ${queue()} 只`)
  assert.ok(!(list[0].goals as unknown as { list: { goal: object; running: boolean }[] }).list.some((e) => e.goal.constructor.name === 'Caravan' && e.running), '牵着的那只自己不排')
  const heads = list.map((m) => m.lead)
  assert.equal(new Set(heads.filter(Boolean)).size, 3, '一只后面只跟一只')
  assert.ok(list.every((m) => !m.lead || m.lead.tail === m))
  for (let i = 0; i < 120; i++) {
    go(w.me, 0.5 - i * 0.05, 60.5 + i * 0.1)
    w.run(1)
  }
  w.run(60)
  assert.equal(queue(), 3)
  assert.ok(list.every((m) => far(m.pos, w.me.player.pos) < 14), list.map((m) => far(m.pos, w.me.player.pos).toFixed(1)).join())
  w.me.animals.use(list[0])
  w.run(10)
  assert.equal(queue(), 0)
})

test('狼：没驯服的羊驼见狼就吐，狼见了力气大的绕着走', () => {
  const w = open()
  const m = w.mob<Llama>('llama', 4.5, 0.5)
  const wolf = mob<Wolf>(w, 'wolf', 9.5, 0.5)
  const hp = wolf.vitals.health
  let n = 0
  assert.ok(w.run(3000, () => (++n % 200 === 0 && (wolf.body.pos = { x: m.pos.x + 5, y: 0, z: m.pos.z }), wolf.vitals.health < hp)) < 3000, '吐着了')
  assert.equal(hp - wolf.vitals.health, 1)

  const v = open()
  const big = mob<Llama>(v, 'llama', 4.5, 0.5)
  big.strength = 5
  const scared = v.mob<Wolf>('wolf', 7.5, 0.5)
  v.run(60)
  assert.ok(far(scared.pos, big.pos) > 8, `狼躲开 ${far(scared.pos, big.pos)}`)
})

test('喂干草块生小的：力气、颜色从爸妈来', () => {
  const w = open()
  const [a, b] = [w.mob<Llama>('llama', 2.5, 0.5), w.mob<Llama>('llama', 4.5, 0.5)]
  for (const m of [a, b]) {
    m.tameTo(w.me.id)
    m.coat = 2
    hold(w.me, 'hay_block')
    w.me.animals.use(m)
    assert.ok(m.love > 0)
  }
  w.run(400, () => w.realm.entities.mobs.length > 2)
  const kid = w.realm.entities.mobs[2] as Llama
  assert.ok(kid instanceof Llama && kid.isBaby)
  assert.equal(kid.coat, 2)
  assert.ok(kid.strength >= 1 && kid.strength <= 5)
})

// ---------------------------------------------------------------- 流浪商人

const trader = (w: World, x = 2.5, z = 0.5): Trader => mob<Trader>(w, 'wandering_trader', x, z)
const deal = (p: Person): TradeMenu[] => {
  const got: TradeMenu[] = []
  p.village.onOpen = (m) => void got.push(m)
  return got
}

test('做买卖：6 样，前 5 样便宜的、最后一样好的；不分级、卖完不补；一次只招待一个人', () => {
  const w = open()
  const t = trader(w)
  const menus = deal(w.me)
  assert.equal(w.me.animals.use(t), true)
  assert.equal(menus.length, 1)
  const offers = t.offers()
  assert.deepEqual([offers.length, t.level, t.customer], [6, null, w.me.id])
  assert.equal(new Set(offers.map((o) => o.sell.item + JSON.stringify(o.sell))).size, 6, '不重样')
  assert.ok(offers.every((o) => o.a.item === 'minecraft:emerald'))
  const b = w.call('小红', 3.5, 0.5)
  const his = deal(b)
  b.animals.use(t)
  assert.equal(his.length, 0)

  const o = offers[0]
  const n = o.max
  t.sold(o, w.me.mobWorld())
  o.uses = 0
  const orbs = w.realm.entities.orbs
  const xp = orbs.reduce((k, x) => k + x.value, 0)
  assert.ok(xp >= 3 && xp <= 6 && orbs[0].pos.y > 0.3, `${xp} 点经验`)
  for (let i = 0; i < n; i++) t.sold(o, w.me.mobWorld())
  assert.equal(o.uses, n)
  const back = copy<Trader>(t)
  assert.deepEqual([back.offers()[0].uses, back.offers().map((x) => x.sell.item)], [n, offers.map((x) => x.sell.item)])
  w.run(3000)
  assert.equal(o.uses, n, '不补货')
})

test('往人那边走；走远了自己回来；这些都存得下来', () => {
  const w = open()
  go(w.me, -30, -30)
  const t = w.mob<Trader>('wandering_trader', 20.5, 40.5)
  t.to = { x: 8, y: 0, z: 50 }
  assert.ok(w.run(1500, () => !t.to) < 1500)
  assert.ok(far(t.pos, { x: 8, z: 50 }) < 3, `${t.pos.x},${t.pos.z}`)
  t.near = { at: { x: 30, y: 0, z: 60 }, r: 8 }
  w.run(1500, () => far(t.pos, { x: 30, z: 60 }) < 8)
  assert.ok(far(t.pos, { x: 30, z: 60 }) < 9, `${t.pos.x},${t.pos.z}`)
  t.to = { x: 1, y: 2, z: 3 }
  t.despawn = 77
  const back = copy<Trader>(t)
  assert.deepEqual([back.to, back.near, back.despawn], [t.to, t.near, 77])
})

test('走开了、打了他：买卖不做了', () => {
  const w = open()
  const t = w.mob<Trader>('wandering_trader', 2.5, 0.5)
  deal(w.me)
  w.me.animals.use(t)
  w.run(5)
  assert.equal(t.customer, w.me.id)
  t.hurtBy('generic', 1, {})
  assert.equal(t.customer, null)
})

test('天黑喝隐身药水，天亮喝奶', () => {
  const w = open({ dayTime: 18000 })
  w.t.daylightCycle = false
  w.realm.doMobSpawning = false
  const t = w.mob<Trader>('wandering_trader', 2.5, 0.5)
  const night = heard(() => w.run(60))
  assert.ok(t.hidden && t.sipping === null)
  assert.ok(night.includes('entity.wandering_trader.drink_potion') && night.includes('entity.wandering_trader.disappeared'), night.join())
  assert.ok(potionEffects({ item: 'minecraft:potion', count: 1, potion: 'minecraft:invisibility' } as never).length > 0)
  w.t.dayTime = 6000
  const day = heard(() => w.run(60))
  assert.equal(t.hidden, false)
  assert.ok(day.includes('entity.wandering_trader.drink_milk') && day.includes('entity.wandering_trader.reappeared'), day.join())
})

test('见了僵尸就跑', () => {
  const w = open({ mode: 'creative', dayTime: 14000 })
  w.t.daylightCycle = false
  const t = w.mob<Trader>('wandering_trader', 2.5, 0.5)
  const z = mob(w, 'zombie', 6.5, 0.5)
  w.run(120)
  assert.ok(far(t.pos, z.pos) > 6, `${far(t.pos, z.pos)}`)
})

test('来一趟：在 48 格里站下，牵着两只羊驼，往人那边走；到时候和羊驼一起走，被我牵走的留下', () => {
  const w = open()
  w.t.topNonAirY = () => -1
  // 边上有钟：往钟那边去
  const asked: number[] = []
  Object.assign(w.t.poi, { near: (_at: unknown, r: number) => (asked.push(r), [{ x: 10, y: 0, z: 20 }]) })
  assert.equal(w.realm.arrivals.now(), true)
  assert.deepEqual([asked, (w.realm.entities.mobs[0] as Trader).to], [[48], { x: 10, y: 0, z: 20 }])
  const t = w.realm.entities.mobs.find((m) => m instanceof Trader) as Trader
  const pair = w.realm.entities.mobs.filter((m): m is TraderLlama => m instanceof TraderLlama)
  assert.equal(pair.length, 2)
  assert.deepEqual([t.despawn, pair.map((l) => l.tie)], [48000, [byMob(t.tag!), byMob(t.tag!)]])
  assert.ok(Math.abs(t.pos.x - 10.5) <= 48 && Math.abs(t.pos.z - 20.5) <= 48)
  const d = far(t.pos, { x: 10, z: 20 })
  w.run(1200, () => !t.to)
  if (d > 6) assert.ok(far(t.pos, { x: 10, z: 20 }) < d, '走过来了')
  assert.ok(pair.every((l) => l.tie), '还牵着')
  assert.ok(pair.every((l) => Math.abs(l.despawn - t.despawn) <= 2))

  // 读回来：商人、羊驼谁先回来都行，还牵着
  const saved = [pair[0], t, pair[1]].map((m) => copy(m))
  for (const m of [t, ...pair]) w.realm.entities.take(m)
  w.realm.entities.adopt(saved[0])
  w.run(30)
  for (const m of saved.slice(1)) w.realm.entities.adopt(m)
  w.run(30)
  const [l1, t2, l2] = saved as [TraderLlama, Trader, TraderLlama]
  assert.ok(l1.tie && l2.tie)
  assert.equal(t2.despawn > 0, true)

  // 我把一只从他手里抢过来：解开，再牵上
  l1.tie = byPlayer(w.me.id)
  l1.body.pos = { ...w.me.player.pos }
  t2.despawn = 5
  w.run(10)
  assert.deepEqual([t2.removed, l2.removed, l1.removed], [true, true, false])
})

test('什么时候来：20 分钟抽一次；规则关了、不在主世界不来；没地方站算没来；存得下来', () => {
  const w = open()
  const c = w.realm.worlds.caravans
  assert.deepEqual([c.wait, c.chance], [24000, 25])
  w.run(1200)
  assert.equal(c.wait, 22800)
  w.realm.doTraderSpawning = false
  w.run(1300)
  assert.equal(c.wait, 22800)
  const back = new Caravans()
  back.load(JSON.parse(JSON.stringify(c)))
  assert.deepEqual([back.wait, back.chance], [22800, 25])
  w.t.dimension = 'the_nether'
  assert.equal(w.realm.arrivals.now(), false)
  w.t.dimension = 'overworld'
  w.t.getBlock = () => S('stone')
  assert.equal(w.realm.arrivals.now(), false)
  assert.equal(w.realm.entities.mobs.length, 0)
})

// ---------------------------------------------------------------- 雪傀儡

test('两块雪上放南瓜：活了；南瓜灯也行；一块雪不行', () => {
  for (const [n, top, ok] of [[2, 'carved_pumpkin', 1], [2, 'jack_o_lantern', 1], [1, 'carved_pumpkin', 0], [2, 'pumpkin', 0]] as [number, string, number][]) {
    const w = open()
    for (let i = 0; i < n; i++) w.put(3, i, 0, 'snow_block')
    w.put(3, n, 0, top)
    assert.equal(w.me.village.build(3, n, 0), !!ok, `${n} ${top}`)
    if (!ok) continue
    const m = w.realm.entities.mobs[0]
    assert.ok(m instanceof SnowGolem && !m.bare)
    assert.ok(Math.abs(m.pos.y - 0.05) < 1e-9 && m.pos.x === 3.5 && m.pos.z === 0.5, '站在最底下那格')
    assert.deepEqual([0, 1, 2].map((y) => w.name(3, y, 0)), ['air', 'air', 'air'])
  }
})

test('走到哪铺到哪；mobGriefing 关了不铺；热的地方、水里化掉；剪一下掉南瓜，剪刀磨一点', () => {
  const w = open()
  const m = mob<SnowGolem>(w, 'snow_golem', 2.5, 0.5)
  w.run(2)
  assert.equal(w.name(2, 0, 0), 'snow')
  w.realm.mobGriefing = false
  m.body.pos = { x: 6.5, y: 0, z: 0.5 }
  w.run(3)
  assert.equal(w.name(6, 0, 0), 'air')
  assert.equal(m.vitals.health, 4)

  hold(w.me, 'shears')
  assert.equal(w.me.animals.use(m), true)
  assert.deepEqual([m.bare, drops(w), w.me.held?.damage, copy<SnowGolem>(m).bare], [true, ['carved_pumpkin'], 1, true])
  assert.equal(w.me.animals.use(m), false)

  w.t.climateAt = (() => ({ id: 'minecraft:desert' })) as never
  w.run(60)
  assert.ok(m.dead || m.removed, '化了')

  const v = open()
  for (let x = 0; x < 6; x++) for (let z = -2; z < 3; z++) for (const y of [0, 1]) v.put(x, y, z, 'water')
  const s = mob<SnowGolem>(v, 'snow_golem', 2.5, 0.5)
  v.run(60)
  assert.ok(s.dead || s.removed)
})

test('朝怪物扔雪球：推得开，不掉血；烈焰人掉 3；扔到我、动物没事', () => {
  const w = open({ mode: 'creative' })
  w.t.dayTime = 14000
  w.t.daylightCycle = false
  w.mob<SnowGolem>('snow_golem', 2.5, 0.5)
  const z = mob(w, 'zombie', 7.5, 0.5)
  const hp = z.vitals.health
  let balls = 0
  w.run(200, () => {
    balls = Math.max(balls, w.realm.entities.thrown.filter((t) => t.kind === 'snowball').length)
    return z.pos.x > 7.8
  })
  assert.ok(balls > 0)
  assert.ok(z.pos.x > 7.8, '推开了')
  assert.equal(z.vitals.health, hp)

  const v = open({ mode: 'creative' })
  v.mob<SnowGolem>('snow_golem', 2.5, 0.5)
  const b = mob(v, 'blaze', 7.5, 0.5)
  const full = b.vitals.health
  v.run(200, () => b.vitals.health < full)
  assert.equal(full - b.vitals.health, 3)
})

// ---------------------------------------------------------------- 发射器

test('发射器：给驯服的马装鞍、穿马铠，给猪装鞍，给羊驼装箱子、铺地毯，给狼穿甲，剪雪傀儡；装不上就掉出来', () => {
  const shot = (kind: MobKind, item: string, set: (m: Mob) => void = () => {}): { m: Mob; left: boolean; out: string[] } => {
    const w = open()
    w.put(0, 0, 5, 'dispenser[facing=east]')
    const be = w.t.blockEntities.getOrCreate(0, 0, 5, 'minecraft:dispenser')!
    be.items[0] = { item: `minecraft:${item}`, count: 1 }
    const m = mob(w, kind, 1.5, 5.5)
    set(m)
    ;(w.t.weather as { random: unknown }).random = { nextInt: () => 0, nextDouble: () => 0, nextFloat: () => 0, nextBoolean: () => false }
    w.realm.dispensing.dispense(0, 0, 5, w.t.getBlock(0, 0, 5))
    return { m, left: !!be.items[0], out: drops(w) }
  }
  const tame = (m: Mob) => {
    if ('tameTo' in m) (m as Llama).tameTo('我')
  }
  const h = shot('horse', 'saddle', tame)
  assert.deepEqual([(h.m as Horse).saddle?.item, h.left, h.out], ['minecraft:saddle', false, []])
  const wild = shot('horse', 'saddle')
  assert.deepEqual([(wild.m as Horse).saddle, wild.out], [null, ['saddle']])
  assert.equal((shot('horse', 'iron_horse_armor', tame).m as Horse).armor?.item, 'minecraft:iron_horse_armor')
  assert.equal((shot('pig', 'saddle').m as unknown as Horse).saddle?.item, 'minecraft:saddle')
  assert.deepEqual(shot('cow', 'saddle').out, ['saddle'])
  assert.deepEqual(shot('cow', 'saddle', (m) => void (m.body.pos.x = 9)).out, ['saddle'], '前面什么都没有')
  const wild2 = shot('llama', 'chest')
  assert.deepEqual([(wild2.m as Llama).chested, wild2.out], [false, ['chest']])
  assert.deepEqual([shot('wolf', 'wolf_armor').out, shot('wolf', 'saddle', tame).out], [['wolf_armor'], ['saddle']])
  const l = shot('llama', 'chest', (m) => (tame(m), void ((m as Llama).strength = 2))).m as Llama
  assert.deepEqual([l.chested, l.items.length], [true, 6])
  assert.equal((shot('llama', 'blue_carpet', tame).m as Llama).armor?.item, 'minecraft:blue_carpet')
  assert.equal((shot('llama', 'saddle', tame).m as Llama).saddle, null)
  assert.equal((shot('wolf', 'wolf_armor', tame).m as Wolf).armor?.item, 'minecraft:wolf_armor')
  const g = shot('snow_golem', 'shears')
  assert.deepEqual([(g.m as SnowGolem).bare, g.left, g.out], [true, true, ['carved_pumpkin']])
})

// ---------------------------------------------------------------- 联机

test('联机：客人看得见谁牵着谁、绳结、羊驼的颜色箱子地毯、商人在喝什么、雪傀儡戴没戴南瓜', async () => {
  const v = await visit()
  v.a.put(4, 0, 0, 'oak_fence')
  v.b.put(4, 0, 0, 'oak_fence')
  const l = llama(v.a)
  Object.assign(l, { coat: 3, strength: 4 })
  l.putChest()
  l.armor = { item: 'minecraft:lime_carpet', count: 1 }
  const t = trader(v.a, 5.5, 3.5)
  const tl = mob<TraderLlama>(v.a, 'trader_llama', 6.5, 3.5)
  t.despawn = 9999
  tl.tie = byMob(tagOf(t))
  t.sipping = { item: 'minecraft:milk_bucket', count: 1 }
  const g = mob<SnowGolem>(v.a, 'snow_golem', 1.5, 4.5)
  g.bare = true
  const p = v.his()
  p.teleport(0.5, 0, 0.5)
  hold(p, 'lead')
  p.animals.use(l)
  await v.go(4)
  const [hl, ht, htl, hg] = v.b.realm.entities.mobs as [Llama, Trader, TraderLlama, SnowGolem]
  assert.ok(hl instanceof Llama && ht instanceof Trader && htl instanceof TraderLlama && hg instanceof SnowGolem)
  assert.deepEqual([hl.coat, hl.strength, hl.chested, hl.armor?.item, hl.tie], [3, 4, true, 'minecraft:lime_carpet', byPlayer(p.id)])
  assert.equal(v.me.id, p.id)
  assert.deepEqual([htl.tie, ht.tag, ht.showing, hg.bare], [tl.tie, t.tag, 'minecraft:milk_bucket', true])
  assert.ok(v.b.realm.leads.holder(hl.tie!, false), '客人那边找得到绳子的另一头')
  assert.ok(v.b.realm.leads.holder(htl.tie!, false))
  alike(v)

  v.a.realm.leads.useFence(p, 4, 0, 0)
  await v.go(4)
  assert.deepEqual([v.b.realm.leads.keys, hl.tie], [['k:4,0,0'], 'k:4,0,0'])
  v.a.realm.leads.cut('k:4,0,0')
  await v.go(6)
  assert.deepEqual([v.b.realm.leads.keys, hl.tie], [[], null])
  alike(v)
})

test('联机：客人牵着羊驼走，羊驼跟着他；他走了，绳子掉在地上', async () => {
  const v = await visit()
  const l = llama(v.a)
  const p = v.his()
  p.teleport(1.5, 0, 0.5)
  hold(p, 'lead')
  p.animals.use(l)
  await v.go(3)
  p.teleport(-3.5, 0, 0.5)
  await v.go(80)
  assert.ok(far(l.pos, p.player.pos) < 3.5, `${far(l.pos, p.player.pos)}`)
  v.mirror.leave?.()
  v.line.guest.close()
  await v.go(5)
  assert.equal(l.tie, null)
  assert.ok(drops(v.a).includes('lead'))
})

test('联机：客人和流浪商人做买卖，打开羊驼的箱子', async () => {
  const v = await visit()
  const t = trader(v.a, 2.5, 0.5)
  const l = llama(v.a, 2.5, 2.5)
  l.strength = 3
  l.putChest()
  l.items[4] = { item: 'minecraft:apple', count: 5 }
  const p = v.his()
  p.teleport(0.5, 0, 0.5)
  await v.go(3)
  p.animals.use(t)
  await v.go(3)
  assert.equal(t.customer, p.id)
  assert.deepEqual([v.me.desk.page?.kind, v.me.desk.page?.trade?.offers.length], ['trade', 6])
  v.me.desk.press({ do: 'close' } as never)
  await v.go(3)
  assert.equal(t.customer, null)

  p.vehicles.ride(l)
  await v.go(3)
  p.desk.openOwn()
  await v.go(3)
  assert.deepEqual([v.me.desk.page?.kind, v.me.desk.page?.wears, v.me.desk.cells.length, v.me.desk.cells[2 + 4]?.count], ['horse', 'carpet', 2 + 9, 5])
})

// ---------------------------------------------------------------- mod、声音

test('mod：leash 事件、leashedTo、setLeash、strength、trades、callTrader', () => {
  const w = open()
  w.put(4, 0, 0, 'oak_fence')
  const cow = mob(w, 'cow', 2.5, 0.5)
  const got: string[] = []
  let stop = false
  w.on('leash', (e: { entity: string; action: string; cancel(): void }) => {
    got.push(`${e.entity} ${e.action}`)
    if (stop) e.cancel()
  })
  hold(w.me, 'lead', 3)
  stop = true
  assert.equal(w.me.animals.use(cow), true)
  assert.deepEqual([cow.tie, w.me.held?.count], [null, 3])
  stop = false
  w.me.animals.use(cow)
  const h = w.me.animals.handle(cow, () => true)
  assert.equal(h.leashedTo, w.me.id)
  w.realm.leads.useFence(w.me, 4, 0, 0)
  assert.deepEqual(h.leashedTo, [4, 0, 0])
  assert.deepEqual([h.setLeash(null), h.leashedTo, h.setLeash([9, 0, 9]), h.setLeash([4, 0, 0]), h.setLeash(true), h.leashedTo], [true, null, false, true, true, w.me.id])
  w.me.animals.use(cow)
  assert.deepEqual(got, ['minecraft:cow tie', 'minecraft:cow tie', 'minecraft:cow knot', 'minecraft:cow untie'])
  assert.equal(w.me.animals.handle(mob(w, 'zombie', 9, 9), () => true).setLeash(true), false)

  const t = trader(w, 1.5, 3.5)
  assert.equal(w.me.animals.handle(t, () => true).trades?.length, 6)
  let came = 0
  w.on('spawn', (e: { entity: string; cancel(): void }) => {
    if (e.entity !== 'minecraft:wandering_trader') return
    came++
    if (came === 1) e.cancel()
  })
  const { scriptBridge } = w.realm.bridge as unknown as { scriptBridge(): { callTrader(): boolean } }
  const call = () => scriptBridge.call(w.realm.bridge).callTrader()
  assert.deepEqual([call(), call()], [false, true])
  assert.equal(w.realm.entities.mobs.filter((m) => m instanceof TraderLlama).length, 2)
})

test('声音：每一样都有自己的声音和字幕', () => {
  const list = {
    llama: ['ambient', 'angry', 'chest', 'death', 'eat', 'hurt', 'spit', 'step', 'swag'],
    wandering_trader: ['ambient', 'death', 'disappeared', 'drink_milk', 'drink_potion', 'hurt', 'no', 'reappeared', 'trade', 'yes'],
    snow_golem: ['ambient', 'death', 'hurt', 'shoot', 'shear'],
    leash_knot: ['break', 'place']
  }
  for (const [k, ids] of Object.entries(list))
    for (const id of ids) {
      assert.ok(variants(`entity.${k}.${id}`) > 0, `${k}.${id}`)
    }
  assert.ok(subtitleOf('entity.llama.spit', { llama: '羊驼' }))
})
