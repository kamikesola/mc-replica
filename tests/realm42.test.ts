import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Person } from '../src/control/person'
import { recallPeople } from '../src/control/puppet'
import { Arrow } from '../src/entity/arrow'
import type { Monster } from '../src/entity/monster'
import { isPetTexture } from '../src/entity/petArt'
import { ThrownItem } from '../src/entity/thrown'
import type { Wolf } from '../src/entity/wolf'
import { ItemEntity } from '../src/items/entities'
import { hold, open, type World } from './realm'

/** v42：以前写在主控类里、只能打开浏览器试的规则。世界能在 node 里跑了，才测得到 */

/** 是不是同一个。不用 assert.equal：不一样的时候它会把整个世界打印出来，内存都不够 */
const same = (a: unknown, b: unknown, why = ''): void => assert.ok(a === b, `${nameOf(a)} 不是 ${nameOf(b)}  ${why}`)
const nameOf = (o: unknown): string => (o as { name?: string } | null)?.name ?? (o as { kind?: string } | null)?.kind ?? String(o)
const face = (p: Person, x: number, y: number, z: number) => {
  const e = p.eyePosition
  p.head.rotation.set(Math.atan2(y - e.y, Math.hypot(x - e.x, z - e.z)), Math.atan2(e.x - x, e.z - z), 0)
  p.aim.update(1)
}
const bed = (w: World, x: number, z: number) => {
  w.put(x, 0, z, 'red_bed[facing=north,part=head]')
  w.put(x, 0, z + 1, 'red_bed[facing=north,part=foot]')
}
const lay = (w: World, item: string, x: number, z: number, count = 1) => {
  const d = new ItemEntity({ item: `minecraft:${item}`, count }, { x, y: 0.1, z }, { x: 0, y: 0, z: 0 }, 0)
  w.realm.drops.push(d)
  return d
}

test('每只生物看着谁：手里拿着它爱吃的先看，10 格以外就不管了；怪物没追着人就看最近的', () => {
  const w = open()
  const r = w.call('小红', 9.5, 0.5)
  const d = w.mob<Wolf>('wolf', 2.5, 0.5) // 离我 2 格，离小红 7 格
  w.run(1)
  same(w.realm.regard.of(d), w.me)
  hold(r, 'beef')
  w.run(1)
  same(w.realm.regard.of(d), r)
  r.teleport(14.5, 0, 0.5)
  w.run(1)
  same(w.realm.regard.of(d), w.me)
  // 怪物：小红走开、我走近，它没在追谁，就换成我
  const w2 = open()
  w2.me.teleport(60.5, 0, 0.5)
  w2.call('小红', 40.5, 0.5)
  const z = w2.mob<Monster>('zombie', 2.5, 0.5)
  z.vitals.fireImmune = true
  w2.run(1)
  assert.deepEqual([w2.realm.regard.of(z).name, z.hasTarget], ['小红', false])
  w2.me.teleport(39.5, 0, 0.5)
  w2.run(1)
  same(w2.realm.regard.of(z), w2.me)
})

test('小红射中了僵尸，它就追小红，哪怕我站得更近', () => {
  const w = open()
  w.me.setMode('creative')
  const r = w.call('小红', 0.5, 10.5)
  w.me.setMode('survival')
  w.me.teleport(0.5, 0, -8.5)
  const z = w.mob<Monster>('zombie', 0.5, 0.5)
  z.vitals.fireImmune = true
  w.run(1)
  same(w.realm.regard.of(z), w.me)
  const a = new Arrow(0.5, 1.2, 9.5, r.playerArrowTarget(), 2, r.name)
  a.fromPlayer = true
  a.shoot(0, 0.02, -1, 3, 0, Math.random)
  w.realm.entities.arrows.push(a)
  assert.ok(w.run(10, () => z.vitals.health < 20) < 10)
  same(w.realm.regard.blames(z), r)
  w.run(3)
  same(w.realm.regard.of(z), r)
})

test('走掉一个人，别的人还在；创造模式按着左键一块接一块地挖', () => {
  const w = open()
  w.call('小红', 5.5, 0.5)
  const m = w.call('小明', 10.5, 0.5, 'creative')
  assert.ok(w.realm.part(w.realm.everyone[1]))
  assert.deepEqual(w.realm.everyone.map((p) => p.name), ['玩家', '小明'])
  for (const z of [-1, -2, -3]) w.put(10, 1, z, 'obsidian')
  w.say('/player 小明 look 10.5 1.62 -5')
  w.say('/player 小明 attack hold')
  w.run(5)
  assert.equal([-1, -2, -3].filter((z) => w.name(10, 1, z) === 'air').length, 1, '5 tick 一块')
  w.run(10)
  assert.equal(w.name(10, 1, -3), 'air')
  same(m.realm, w.realm)
})

test('远了才跑，7 格以内用走的', () => {
  const w = open()
  const r = w.call('小红', 0.5, 6.5)
  w.say('/player 小红 follow')
  w.run(3)
  assert.equal(r.player.sprinting, false)
  r.teleport(0.5, 0, 14.5)
  w.run(3)
  assert.equal(r.player.sprinting, true)
})

test('人挤矿车：叫来的人也推得动', () => {
  const w = open()
  const r = w.call('小红', 5.5, 0.5)
  w.me.vehicles.spawn('minecart', 5.9, 0, 0.5)
  const [c] = w.realm.entities.carts
  w.run(5)
  assert.ok(c.pos.x > 5.95, `${c.pos.x}`)
  r.vehicles.ride(c)
  w.run(1)
  c.removed = true
  w.run(2)
  same(r.vehicles.riding, null)
})

test('岩浆烧掉地上的东西，下界合金不怕；火烧得慢一些', () => {
  const w = open()
  w.me.teleport(30, 0, 0)
  for (const x of [2, 4]) w.put(x, 0, 0, 'lava')
  w.put(6, 0, 0, 'fire')
  const [a, b, c] = [lay(w, 'dirt', 2.5, 0.5), lay(w, 'netherite_ingot', 4.5, 0.5), lay(w, 'dirt', 6.5, 0.5)]
  w.run(2)
  assert.deepEqual([a.removed, b.removed, c.removed], [true, false, false])
  w.run(4)
  assert.equal(c.removed, true)
})

test('雷：猪变僵尸猪灵；mod 拦下来、和平难度就只是疼一下；人也会被劈着', () => {
  const bolt = (w: World, x: number, z: number) => (w.t.hooks as { onBolt(b: { x: number; y: number; z: number }): void }).onBolt({ x, y: 0, z })
  const w = open()
  w.mob('pig', 5.5, 5.5)
  bolt(w, 5.5, 5.5)
  assert.deepEqual(w.realm.entities.mobs.map((m) => m.kind), ['zombified_piglin'])
  const r = w.call('小红', -5.5, -5.5)
  bolt(w, -5.5, -5.5)
  assert.deepEqual([r.vitals.health, w.me.vitals.health], [15, 20])
  const w2 = open()
  w2.on('convert', (e: { from: string; cancel(): void }) => e.cancel())
  const pig = w2.mob('pig', 5.5, 5.5)
  bolt(w2, 5.5, 5.5)
  assert.deepEqual([w2.realm.entities.mobs[0].kind, pig.vitals.health < 10], ['pig', true])
  const w3 = open()
  w3.realm.difficulty = 'peaceful'
  w3.mob('pig', 5.5, 5.5)
  bolt(w3, 5.5, 5.5)
  assert.equal(w3.realm.entities.mobs[0].kind, 'pig')
})

test('床：有人躺着就不让睡；起来站在旁边、脸朝着床，床又空了；挨打会醒', () => {
  const w = open({ dayTime: 14000 })
  const r = w.call('小红', 6.5, 2.5)
  bed(w, 5, 2)
  w.me.teleport(4.5, 0, 2.5)
  w.me.player.sprinting = true
  w.me.bed.useBed(5, 0, 3) // 点床尾也行
  assert.deepEqual([!!w.me.bed.sleeping, w.me.player.sprinting, w.me.player.pose], [true, false, 'sleeping'])
  assert.match(String(w.realm.world.block(5, 0, 2)), /\d/)
  const said: string[] = []
  r.onMessage = (t) => said.push(t)
  r.bed.useBed(5, 0, 2)
  same(r.bed.sleeping, null)
  assert.deepEqual(said, ['这张床已被占用'])
  w.me.vitals.hurt('generic', 1)
  same(w.me.bed.sleeping, null)
  const p = w.me.player.pos
  assert.ok(Math.abs(p.x - 5.5) >= 1 || Math.abs(p.z - 2.5) >= 1, `站在 ${p.x} ${p.z}`)
  // 脸朝床
  const [dx, dz] = [5.5 - p.x, 2.5 - p.z]
  const look = w.me.lookDirection
  assert.ok((look.x * dx + look.z * dz) / Math.hypot(dx, dz) > 0.7)
  r.bed.useBed(5, 0, 2)
  assert.ok(r.bed.sleeping, '床又空了')
  // 已经睡着的、死了的再点没有用
  const was = r.bed.sleeping
  bed(w, 8, 2)
  r.bed.useBed(8, 0, 2)
  same(r.bed.sleeping, was)
})

test('末影珍珠：谁扔的谁过去，摔 5 点；mod 能拦', () => {
  const w = open()
  const r = w.call('小红', 5.5, 0.5)
  const land = (p: Person) => {
    const t = new ThrownItem('ender_pearl', 5.5, 4.5, 9.5, p.playerArrowTarget())
    t.velocity = { x: 0, y: -1, z: 0 }
    w.realm.entities.thrown.push(t)
    w.run(12)
  }
  land(r)
  assert.ok(Math.abs(r.player.pos.z - 9.5) < 0.5 && Math.abs(w.me.player.pos.z - 0.5) < 0.1)
  assert.equal(r.vitals.health, 15)
  w.on('teleport', (e: { cancel(): void }) => e.cancel())
  r.teleport(5.5, 0, 0.5)
  land(r)
  assert.ok(Math.abs(r.player.pos.z - 0.5) < 0.1)
})

test('扔东西：创造模式扔一个手上不少，扔一整组就没了', () => {
  const w = open({ mode: 'creative' })
  hold(w.me, 'dirt', 10)
  w.me.dropHeld()
  assert.equal(w.me.held?.count, 10)
  w.me.dropHeld(true)
  assert.equal(w.me.held, null)
  assert.deepEqual(w.realm.drops.map((d) => d.stack.count), [1, 10])
})

test('捡经验：2 tick 一份；经验修补先修东西，剩下的才是自己的', () => {
  const w = open()
  const { entities } = w.realm
  for (let i = 0; i < 3; i++) entities.dropXp(0.5, 0.2, 0.5, 1)
  const first = w.run(40, () => w.me.xp.total === 1)
  assert.ok(first < 40)
  w.run(1)
  assert.equal(w.me.xp.total, 1, '下一 tick 还不能吃')
  w.run(1)
  assert.equal(w.me.xp.total, 2)
  const w2 = open()
  w2.me.inventory.slots[0] = { item: 'minecraft:diamond_sword', count: 1, damage: 4, ench: { 'minecraft:mending': 1 } }
  w2.realm.entities.dropXp(0.5, 0.2, 0.5, 3)
  w2.run(60, () => w2.me.xp.total > 0)
  assert.equal(w2.me.held?.damage, undefined, '3 点经验修 6 点，只要 4 点')
  assert.equal(w2.me.xp.total, 1)
})

test('去别的维度之前：手上的事都停下，鱼钩收回来；没去成就留在原地', () => {
  const w = open()
  w.t.world = {}
  hold(w.me, 'fishing_rod')
  face(w.me, 0.5, 1, -8)
  w.me.input = { ...w.me.input, use: true }
  w.me.rightTap()
  assert.ok(w.me.angler.hook)
  let to = ''
  w.realm.crossing.onTravel = (d) => void (to = d)
  w.me.head.rotation.y = 0
  assert.ok(w.realm.crossing.changeDimension('nether', { kind: 'at', x: 0, y: 0, z: 0, yaw: 90 }))
  w.realm.crossing.depart()
  assert.deepEqual([to, w.me.angler.hook, w.me.spawned, w.me.aim.target, w.realm.crossing.heading], ['nether', null, false, null, 'nether'])
  w.realm.crossing.stay()
  assert.deepEqual([w.me.spawned, w.realm.crossing.heading, w.chat.at(-1)], [true, null, '这边的世界没存上，先不过去'])
  // 去成了：脸朝着说好的方向
  assert.ok(w.realm.crossing.changeDimension('nether', { kind: 'at', x: 0, y: 0, z: 0, yaw: 90 }))
  w.realm.crossing.depart()
  w.t.dimension = 'nether'
  w.realm.crossing.arrive([])
  assert.ok(w.me.trySpawn())
  assert.ok(Math.abs(w.me.head.rotation.y - Math.PI / 2) < 1e-9)
})

test('怪物喊同伴：只喊同一种的，不算自己', () => {
  const w = open()
  const [a, b] = [w.mob<Monster>('blaze', 3, 3), w.mob<Monster>('blaze', 6, 3)]
  w.mob('zombie', 4, 3)
  assert.deepEqual(w.realm.hostileWorld(w.me).friends!(a, 16).map((m) => m.pos.x), [b.pos.x])
})

test('剑：站着不动、歇好了是横扫，旁边的也挨 1 点；没歇好就只打一个；疾跑一下退得远、不横扫', () => {
  const setup = () => {
    const w = open()
    hold(w.me, 'iron_sword')
    const [a, b] = [w.mob<Monster>('zombie', 0.5, 2.6), w.mob<Monster>('zombie', 1.4, 2.6)]
    for (const m of [a, b]) m.vitals.fireImmune = true
    w.me.attackTicker = 100
    w.me.player.onGround = true
    face(w.me, 0.3, 1.2, 2.6)
    same(w.me.aim.mobTarget, a)
    return { w, a, b }
  }
  const s = setup()
  const swept: number[] = []
  s.w.realm.fx.onSweep = (x) => void swept.push(x)
  s.w.me.leftClick()
  assert.deepEqual([swept.length, s.b.vitals.health < 20, s.a.vitals.health < s.b.vitals.health], [1, true, true])
  assert.ok(20 - s.b.vitals.health <= 1, '护甲以后不到 1 点')
  const t = setup()
  t.w.me.attackTicker = 3
  t.w.me.leftClick()
  assert.deepEqual([t.a.vitals.health < 20, t.b.vitals.health], [true, 20])
  const still = s.a.body.velocity.z
  const u = setup()
  u.w.me.player.sprinting = true
  u.w.me.leftClick()
  assert.equal(u.b.vitals.health, 20)
  assert.ok(u.a.body.velocity.z > still + 0.2, `${u.a.body.velocity.z} ${still}`)
  assert.equal(u.w.me.player.sprinting, false)
  assert.ok(u.w.me.vitals.food.exhaustion >= 0.1)
})

test('mod 改这一下的伤害；盔甲打碎了就没了；荆棘扎的是动手的人', () => {
  const w = open()
  const r = w.call('小红', 0.5, 2.5)
  w.on('attack', (e: { damage: number }) => (e.damage = 2))
  w.run(20)
  face(w.me, 0.5, 1.2, 2.5)
  w.me.leftClick()
  assert.equal(r.vitals.health, 18)
  r.inventory.armor[2] = { item: 'minecraft:leather_chestplate', count: 1, damage: 80 }
  r.vitals.hurt('generic', 1)
  w.run(20)
  r.teleport(0.5, 0, 2.5)
  face(w.me, 0.5, 1.2, 2.5)
  w.me.leftClick()
  assert.equal(r.inventory.armor[2], null)
  // 荆棘 III 有 45% 的机会：多打几下总会扎到
  const w2 = open()
  const s = w2.call('小红', 0.5, 2.5)
  const before = w2.me.vitals.health
  let n = 0
  while (w2.me.vitals.health === before && ++n < 60) {
    s.inventory.armor[2] = { item: 'minecraft:diamond_chestplate', count: 1, ench: { 'minecraft:thorns': 3 } }
    s.vitals.setHealth(20)
    s.vitals.invulnerableTime = 0
    w2.run(1)
    s.teleport(0.5, 0, 2.5)
    face(w2.me, 0.5, 1.2, 2.5)
    w2.me.leftClick()
  }
  assert.ok(n < 60)
  assert.equal(w2.me.vitals.lastDamage, 'thorns')
  assert.ok(!s.vitals.dead)
})

test('准星：两个人站成一排，点到的是前面那个；中间隔着一只牛，点到的是牛', () => {
  const w = open()
  const far = w.call('小明', 0.5, 3.3)
  const near = w.call('小红', 0.5, 2.3)
  const at = () => face(w.me, 0.5, 0.2, 5)
  at()
  same(w.me.aim.personTarget, near)
  near.teleport(5, 0, 5)
  at()
  same(w.me.aim.personTarget, far)
  const cow = w.mob('cow', 0.5, 2)
  at()
  same(w.me.aim.personTarget, null)
  same(w.me.aim.mobTarget, cow)
  w.realm.entities.mobs = []
  far.vitals.dead = true
  at()
  same(w.me.aim.personTarget, null)
})

test('/player 的方向：前后左右', () => {
  const w = open()
  const r = w.call('小红', 5.5, 0.5)
  const go = (way: string) => {
    r.teleport(5.5, 0, 0.5)
    r.head.rotation.set(0, 0, 0)
    w.say(`/player 小红 move ${way}`)
    w.run(10)
    w.say('/player 小红 stop')
    return [Math.sign(Math.round(r.player.pos.x - 5.5)), Math.sign(Math.round(r.player.pos.z - 0.5))]
  }
  assert.deepEqual([go('forward'), go('back'), go('left'), go('right')].map((v) => v.map((n) => n + 0)), [[0, -1], [0, 1], [-1, 0], [1, 0]])
  w.say('/player 小红 look')
  const { x, y, z } = r.lookDirection
  const e = r.eyePosition
  const m = w.me.player.pos
  const d = Math.hypot(m.x - e.x, m.y + 1.6 - e.y, m.z - e.z)
  assert.ok(x * (m.x - e.x) + y * (m.y + 1.6 - e.y) + z * (m.z - e.z) > d * 0.999, '看着我的眼睛')
})

test('读档：上次在下界的人不会站到主世界来', () => {
  const w = open()
  const at = { x: 3.5, y: 0, z: 0.5, yaw: 0, pitch: 0, flying: false }
  recallPeople(w.realm, [{ name: '小红', dimension: 'nether', mode: 'survival', inventory: [], at }, { name: '小明', dimension: 'overworld', mode: 'creative', inventory: [], at }])
  w.run(3)
  assert.deepEqual(w.realm.people.map((p) => p.name), ['玩家', '小明'])
  assert.deepEqual(w.realm.everyone.map((p) => [p.dimension, p.mode]), [['overworld', 'survival'], ['nether', 'survival'], ['overworld', 'creative']])
})

test('疾跑着打人：多退一段，自己停下来', () => {
  const hit = (sprint: boolean) => {
    const w = open()
    const r = w.call('小红', 0.5, 2.5)
    w.run(20)
    w.me.player.sprinting = sprint
    face(w.me, 0.5, 1.2, 2.5)
    w.me.leftClick()
    return [r.player.velocity.z, w.me.player.sprinting] as const
  }
  const [a, b] = [hit(false), hit(true)]
  assert.ok(b[0] > a[0] + 0.2, `${a} ${b}`)
  assert.equal(b[1], false)
})

test('够得着多远：生存 3 格，创造 5 格', () => {
  const w = open()
  w.call('小红', 0.5, 4.3) // 身子前面离眼睛 3.5
  const at = () => (face(w.me, 0.5, 1.5, 6), w.me.aim.personTarget?.name)
  assert.equal(at(), undefined)
  w.me.setMode('creative')
  assert.equal(at(), '小红')
})

test('换了手上的东西，攻击要重新蓄；扔雪球少一个，砸着人不疼', () => {
  const w = open()
  const r = w.call('小红', 0.5, 6.5)
  w.run(30)
  assert.ok(w.me.attackTicker > 20)
  hold(w.me, 'snowball', 3)
  w.run(1)
  assert.equal(w.me.attackTicker, 0)
  face(w.me, 0.5, 1.4, 6.5)
  w.me.rightTap()
  assert.deepEqual([w.me.held?.count, w.realm.entities.thrown.length], [2, 1])
  same(w.realm.personOf(w.realm.entities.thrown[0].owner), w.me)
  w.run(20)
  assert.deepEqual([w.realm.entities.thrown.length, r.vitals.health], [0, 20])
  assert.match(w.say('/player 小红 give')[0], /给什么/)
  w.say('/player 小红 slot 3')
  assert.equal(r.slot, 2)
})

test('吃：蘑菇煲剩个碗，药水加效果、剩个瓶', () => {
  const w = open()
  const { vitals, inventory } = w.me
  vitals.food.foodLevel = 5
  const eat = (st: { item: string; count: number; potion?: string }) => {
    inventory.slots[0] = st
    w.me.head.rotation.set(1, 0, 0)
    w.me.aim.update(1)
    w.me.input = { ...w.me.input, use: true }
    w.me.rightTap()
    w.run(40, () => inventory.slots[0]?.item !== st.item)
    w.me.input = { ...w.me.input, use: false }
    w.run(5)
    return inventory.slots[0]
  }
  assert.deepEqual(eat({ item: 'minecraft:mushroom_stew', count: 1 }), { item: 'minecraft:bowl', count: 1 })
  assert.equal(vitals.food.foodLevel, 11)
  assert.deepEqual(eat({ item: 'minecraft:potion', count: 1, potion: 'minecraft:swiftness' }), { item: 'minecraft:glass_bottle', count: 1 })
  assert.ok(vitals.effects.has('speed'))
})

test('下界里睡觉：床的两半都没了，炸一下', () => {
  const w = open()
  bed(w, 5, 2)
  w.me.teleport(3.5, 0, 2.5)
  w.t.info.settings = 'minecraft:nether'
  const booms: number[] = []
  w.realm.fx.onExplode = (_x, _y, _z, r) => void booms.push(r)
  w.me.bed.useBed(5, 0, 3)
  assert.deepEqual([w.name(5, 0, 2).replace('fire', 'air'), w.name(5, 0, 3).replace('fire', 'air'), booms], ['air', 'air', [5]])
  same(w.me.bed.sleeping, null)
  assert.ok(w.me.vitals.health < 20)
})

test('没有存档的人：在出生点附近找地方站；没有陆地就在海面上飞着', () => {
  const w = open()
  w.realm.spawnCenter = { x: 100, z: -40 }
  w.me.resume = null
  assert.ok(w.me.trySpawn())
  assert.deepEqual(w.me.player.pos, { x: 100.5, y: 0, z: -39.5 })
  w.t.info.seaLevel = 63
  assert.ok(w.me.trySpawn())
  assert.deepEqual([w.me.player.pos, w.me.player.flying], [{ x: 100.5, y: 73, z: -39.5 }, true])
})

test('打矿车：剑一下就碎，掉一辆矿车', () => {
  const w = open()
  hold(w.me, 'iron_sword')
  w.run(20)
  w.me.vehicles.spawn('minecart', 0.5, 0, 2.3)
  face(w.me, 0.5, 0.3, 2.3)
  w.me.leftClick()
  w.run(1)
  assert.equal(w.realm.entities.carts.length, 0)
  assert.deepEqual(w.realm.drops.map((d) => d.stack.item).concat(w.me.inventory.slots.filter(Boolean).map((s) => s!.item)), ['minecraft:minecart', 'minecraft:iron_sword'])
})

test('人穿的盔甲、鞘翅不归画马铠的管（v39 到 v41 的公开版上它们是透明的）', () => {
  for (const t of ['humanoid/iron', 'humanoid_leggings/gold', 'wings/elytra']) assert.equal(isPetTexture(`entity/equipment/${t}`), false, t)
  for (const t of ['equipment/horse_body/iron', 'equipment/horse_saddle/saddle', 'equipment/wolf_body/armadillo_scute', 'horse/horse_white', 'wolf/wolf', 'cat/tabby']) assert.equal(isPetTexture(`entity/${t}`), true, t)
})
