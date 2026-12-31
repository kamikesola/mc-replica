import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { recallPeople, savePeople } from '../src/control/puppet'
import { hunting } from '../src/control/regard'
import type { Person } from '../src/control/person'
import { Arrow } from '../src/entity/arrow'
import type { Horse } from '../src/entity/horse'
import type { Monster } from '../src/entity/monster'
import { spawnMonsters, type NaturalWorld } from '../src/entity/natural'
import type { Wolf } from '../src/entity/wolf'
import { ItemEntity } from '../src/items/entities'
import type { ScriptPlayer } from '../src/mod/script'
import { hold, open } from './realm'

/** v42：一个世界里好几个人。世界（Realm）和人（Person）都是真的，见 tests/realm.ts */

/** 是不是同一个。不用 assert.equal：不一样的时候它会把整个世界打印出来，内存都不够 */
const same = (a: unknown, b: unknown, why = ''): void => assert.ok(a === b, `${nameOf(a)} 不是 ${nameOf(b)}  ${why}`)
const nameOf = (o: unknown): string => (o as { name?: string } | null)?.name ?? (o as { kind?: string } | null)?.kind ?? String(o)
const far = (a: Person, b: Person) => Math.hypot(a.player.pos.x - b.player.pos.x, a.player.pos.z - b.player.pos.z)
const drop = (item: string, x: number, z: number, count = 1) => new ItemEntity({ item: `minecraft:${item}`, count }, { x, y: 0.1, z }, { x: 0, y: 0, z: 0 }, 0)
/** 把头转过去看着（x, y, z） */
const face = (p: Person, x: number, y: number, z: number) => {
  const e = p.eyePosition
  p.head.rotation.set(Math.atan2(y - e.y, Math.hypot(x - e.x, z - e.z)), Math.atan2(e.x - x, e.z - z), 0)
  p.aim.update(1)
}

test('世界和人不碰浏览器：control/ 里除了 index.ts 没有一个文件用到 document、window、相机', () => {
  const dir = new URL('../src/control/', import.meta.url)
  for (const f of readdirSync(dir)) {
    if (f === 'index.ts') continue
    const code = readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')
    assert.doesNotMatch(code, /\b(document|window|localStorage|PerspectiveCamera|PointerLockControls|addEventListener)\b/, f)
    assert.doesNotMatch(code, /from '\.\/index'|from '\.'/, `${f} 不该回头去找 Control`)
  }
})

test('来、走、名字：重名、怪名字、冒充键盘前的人都不行；坐在键盘前的走不了', () => {
  const w = open()
  const r = w.call('小红', 3, 0.5)
  assert.deepEqual([r.id, r.name, r.spawned, r.leads, w.me.leads, w.me.id], ['小红', '小红', true, false, true, 'player'])
  assert.deepEqual(w.realm.people.map((p) => p.name), ['玩家', '小红'])
  for (const bad of ['小红', 'player', '', 'a b', 'x'.repeat(17), '<b>']) assert.throws(() => w.call(bad, 0, 0), Error, bad)
  assert.equal(w.realm.everyone.length, 2)
  assert.deepEqual(w.chat, ['小红加入了游戏'])
  assert.equal(w.realm.part(w.me), false)
  assert.deepEqual(w.say('/player 小红 leave'), ['小红走了'])
  assert.equal(w.chat.at(-1), '小红离开了游戏')
  assert.equal(w.realm.people.length, 1)
  w.call('小红', 3, 0.5) // 走了还能再来
})

test('只有一个人的时候，生物看到的就是原来那一份世界，一个对象都不多造', () => {
  const w = open()
  const cow = w.mob('cow', 5, 5)
  const world = w.realm.look()
  w.realm.regard.begin(world)
  same(w.realm.regard.view(cow, world), world)
  same(w.realm.people, w.realm.everyone)
})

test('按键：走、蹲、跳、跑和坐在键盘前的一样快；各走各的', () => {
  const w = open()
  const r = w.call('小红', 4.5, 0.5)
  w.run(20)
  for (const p of [w.me, r]) p.head.rotation.y = 0 // 朝北
  w.me.input = { ...w.me.input, forward: 1 }
  w.say('/player 小红 move forward')
  const [a, b] = [w.me.player.pos.z, r.player.pos.z]
  w.run(20)
  assert.ok(a - w.me.player.pos.z > 3.5)
  assert.ok(Math.abs(a - w.me.player.pos.z - (b - r.player.pos.z)) < 1e-9, '走得一样远')
  w.say('/player 小红 sneak')
  w.run(3)
  assert.deepEqual([r.player.pose, w.me.player.pose], ['crouching', 'standing'])
  w.say('/player 小红 stop')
  w.run(10)
  const y = r.player.pos.y
  w.say('/player 小红 jump')
  w.run(3)
  assert.ok(r.player.pos.y > y + 0.7)
  w.run(20)
  assert.equal(r.player.pos.y, y, '只跳一下')
})

test('跟着走：远了跑、近了停，一格高的坎跳得过去', () => {
  const w = open()
  const r = w.call('小红', 0.5, 12.5)
  for (let x = -6; x <= 6; x++) w.put(x, 0, 6, 'stone')
  w.say('/player 小红 follow')
  assert.ok(w.run(200, () => far(r, w.me) < 2.6) < 200, `还差 ${far(r, w.me)}`)
  w.run(20)
  assert.ok(Math.hypot(r.player.velocity.x, r.player.velocity.z) < 0.01 && far(r, w.me) > 1)
  assert.throws(() => w.realm.bridge.handle(r).puppet!()!.trail('小明'), /没有 小明/)
})

test('各有各的血：摔的是谁疼的是谁；和平、难度是一起的', () => {
  const w = open()
  const r = w.call('小红', 4.5, 0.5, 'survival', 8)
  w.run(60, () => r.vitals.health < 20)
  assert.equal(r.vitals.health, 15)
  assert.equal(w.me.vitals.health, 20)
  w.realm.difficulty = 'hard'
  assert.equal(r.vitals.difficulty, 'hard')
  assert.equal(w.call('小明', 8, 0.5).vitals.difficulty, 'hard', '后来的也跟着')
})

test('僵尸打近的那个；追上了就不换，除非别人打它', () => {
  const w = open()
  w.me.teleport(0.5, 0, 12.5)
  const r = w.call('小红', 0.5, 0.5)
  const z = w.mob<Monster>('zombie', 3.5, 0.5)
  z.vitals.fireImmune = true
  assert.ok(w.run(100, () => r.vitals.health < 20) < 100)
  same(w.realm.regard.of(z), r)
  assert.equal(w.me.vitals.health, 20)
  assert.equal(r.vitals.lastAttacker, z.name)
  assert.ok(hunting(z))
  // 我走到它跟前：它接着追小红
  r.vitals.setHealth(20)
  r.teleport(z.pos.x + 6, 0, z.pos.z)
  w.me.teleport(z.pos.x, 0, z.pos.z + 2)
  w.run(5)
  same(w.realm.regard.of(z), r)
  // 我打它一下：改追我
  w.me.teleport(z.pos.x, 0, z.pos.z + 2)
  face(w.me, z.pos.x, 1, z.pos.z)
  same(w.me.aim.mobTarget, z)
  w.me.leftClick()
  same(w.realm.regard.of(z), w.me)
  same(w.realm.regard.blames(z), w.me)
  const before = w.me.vitals.health
  assert.ok(w.run(100, () => w.me.vitals.health < before) < 100)
})

test('创造模式的、死了的不打，找下一个', () => {
  const w = open()
  const r = w.call('小红', 6.5, 0.5)
  w.me.setMode('creative')
  const z = w.mob<Monster>('zombie', 2.5, 0.5) // 离我近
  z.vitals.fireImmune = true
  w.run(10)
  same(w.realm.regard.of(z), r)
  r.vitals.setHealth(0)
  r.vitals.dead = true
  w.me.setMode('survival')
  w.run(2)
  same(w.realm.regard.of(z), w.me)
})

test('小狗只认自己的主人，主人挨打它去帮忙', () => {
  const w = open()
  w.me.teleport(0.5, 0, 0.5)
  const r = w.call('小红', 14.5, 0.5)
  const d = w.mob<Wolf>('wolf', 2.5, 0.5) // 离我近
  hold(r, 'bone')
  d.tameTo('小红')
  d.order(false)
  assert.ok(w.run(1200, () => Math.hypot(d.pos.x - r.player.pos.x, d.pos.z - r.player.pos.z) < 4) < 1200, `狗在 ${d.pos.x}`)
  same(w.realm.regard.of(d), r)
  const z = w.mob<Monster>('zombie', 16, 0.5)
  z.vitals.fireImmune = true
  assert.ok(w.run(200, () => d.foe === z) < 200)
  // 我打的牛不关小红的狗的事
  const w2 = open()
  const r2 = w2.call('小红', 6.5, 0.5)
  const cow = w2.mob('cow', 2, 0.5)
  w2.me.provoke(cow)
  cow.hurtByPlayerAttack(1, w2.me.player.pos, 0, 0)
  same(w2.me.animals.struck?.who, cow)
  same(r2.animals.struck, null)
})

test('骨头给谁拿着，狼认的就是谁；马只听骑着的人的', () => {
  const w = open()
  const r = w.call('小红', 6.5, 0.5)
  const d = w.mob<Wolf>('wolf', 5, 0.5)
  hold(r, 'bone', 64)
  for (let i = 0; i < 60 && !d.tame; i++) r.animals.use(d)
  assert.equal(d.owner, '小红')
  const h = w.mob<Horse>('horse', 9, 0.5)
  h.tameTo('player')
  r.vehicles.mount(h)
  w.run(2)
  same(r.vehicles.riding, h)
  same(w.realm.regard.of(h), r)
  w.realm.part(r)
  assert.equal(h.riders.length, 0, '走了就下马')
})

test('箭：射到别的人会疼，死亡信息写是谁射的；射不到自己', () => {
  const w = open()
  const r = w.call('小红', 0.5, 8.5)
  const shoot = (from: Person, dz: number) => {
    const a = new Arrow(from.player.pos.x, 1.2, from.player.pos.z, from.playerArrowTarget(), 2, from.name)
    a.shoot(0, 0.02, dz, 3, 0, Math.random)
    w.realm.entities.arrows.push(a)
  }
  w.realm.difficulty = 'hard'
  shoot(r, -1)
  w.run(8)
  const hurt = 20 - w.me.vitals.health
  assert.ok(hurt >= 6 && hurt <= 7, `${hurt}：困难难度下被人射中也不加伤害`)
  assert.equal(w.me.vitals.lastAttacker, '小红')
  assert.equal(r.vitals.health, 20)
  const said: string[] = []
  w.me.onDeath = (m) => said.push(m)
  w.run(20)
  w.me.vitals.setHealth(1)
  shoot(r, -1)
  w.run(8)
  assert.deepEqual(said, ['玩家被小红射杀'])
})

test('人打人：伤害照手上的东西算，疾跑多退一步，盾牌挡得住前面来的，死了说是谁杀的', () => {
  const w = open()
  const r = w.call('小红', 0.5, 2.5)
  hold(w.me, 'diamond_sword')
  w.run(30)
  face(w.me, 0.5, 1.2, 2.5)
  same(w.me.aim.personTarget, r)
  w.me.leftClick()
  assert.equal(r.vitals.health, 13)
  assert.equal(r.vitals.lastAttacker, '玩家')
  const v = r.player.velocity
  assert.ok(v.z > 0.3 && v.y > 0.3)
  assert.equal(w.me.held?.damage, 1, '剑掉一点耐久')
  // 盾牌
  const w2 = open()
  const s = w2.call('小红', 0.5, 2.5)
  hold(s, 'shield')
  hold(w2.me, 'diamond_sword')
  w2.say('/player 小红 look')
  w2.say('/player 小红 use hold')
  w2.run(30)
  assert.equal(s.using?.kind, 'block')
  face(w2.me, 0.5, 1.2, 2.5)
  w2.me.leftClick()
  assert.equal(s.vitals.health, 20)
  assert.ok((s.held?.damage ?? 0) > 0)
  // 打死
  s.vitals.setHealth(1)
  w2.say('/player 小红 stop')
  w2.run(30)
  face(w2.me, s.player.pos.x, 1.2, s.player.pos.z)
  w2.me.leftClick()
  w2.run(1)
  assert.equal(w2.chat.at(-1), '小红被玩家杀死了')
})

test('创造模式的人打不疼；mod 能拦下来，看到的是 minecraft:player', () => {
  const w = open()
  const r = w.call('小红', 0.5, 2.5, 'creative')
  hold(w.me, 'diamond_sword')
  w.run(30)
  face(w.me, 0.5, 1.2, 2.5)
  w.me.leftClick()
  assert.equal(r.vitals.health, 20)
  r.setMode('survival')
  const seen: string[] = []
  w.on('attack', (e: { target: { type: string }; player: ScriptPlayer; cancel(): void }) => {
    seen.push(e.target.type, e.player.name)
    e.cancel()
  })
  w.run(30)
  face(w.me, 0.5, 1.2, 2.5)
  w.me.leftClick()
  assert.equal(r.vitals.health, 20)
  assert.deepEqual(seen, ['minecraft:player', '玩家'])
})

test('地上的东西谁碰到归谁；死人不捡', () => {
  const w = open()
  const r = w.call('小红', 6.5, 0.5)
  const has = (p: Person, item: string) => p.inventory.slots.some((s) => s?.item === `minecraft:${item}`)
  w.realm.drops.push(drop('diamond', 6.5, 0.5), drop('emerald', 0.5, 0.5))
  w.run(2)
  assert.deepEqual([has(r, 'diamond'), has(w.me, 'diamond'), has(w.me, 'emerald'), has(r, 'emerald')], [true, false, true, false])
  assert.equal(w.realm.drops.length, 0)
  w.realm.part(r)
  w.me.vitals.setHealth(0)
  w.me.vitals.dead = true
  w.run(1)
  const n = w.realm.drops.length
  assert.ok(n >= 1, '死了东西撒一地')
  w.run(80)
  assert.ok(w.realm.drops.length > 0 && w.me.inventory.slots.every((s) => !s), '躺着的时候不会又捡回来')
})

test('经验球飞向最近的人', () => {
  const w = open()
  const r = w.call('小红', 8.5, 0.5)
  w.realm.entities.dropXp(6, 0.5, 0.5, 7)
  w.run(100, () => r.xp.total >= 7)
  assert.deepEqual([r.xp.total, w.me.xp.total], [7, 0])
})

test('睡觉：一个人睡不着，全都睡熟了才天亮；在别的维度的不算', () => {
  const w = open({ dayTime: 14000 })
  const r = w.call('小红', 5.5, 2.5)
  for (const x of [2, 7]) {
    w.put(x, 0, 2, 'red_bed[facing=north,part=head]')
    w.put(x, 0, 3, 'red_bed[facing=north,part=foot]')
  }
  w.me.teleport(1.5, 0, 2.5)
  w.me.bed.useBed(2, 0, 2)
  assert.ok(w.me.bed.sleeping)
  assert.equal(w.chat.at(-1), '1/2 个人睡下了')
  w.run(150)
  assert.ok(w.t.dayTime < 15000 && w.me.bed.sleeping, '小红没睡，天不会亮')
  r.bed.useBed(7, 0, 2)
  assert.ok(r.bed.sleeping)
  assert.ok(w.run(110, () => !w.me.bed.sleeping) < 110)
  assert.equal(w.t.dayTime, 24000 + (w.t.dayTime - 24000))
  assert.ok(w.t.dayTime >= 24000 && !r.bed.sleeping)
  // 游戏规则：一半的人睡了就行
  const w3 = open({ dayTime: 14000 })
  w3.call('小红', 5.5, 2.5)
  w3.say('/gamerule playersSleepingPercentage 50')
  assert.equal(w3.realm.sleepersNeeded, 1)
  w3.call('小明', 6.5, 2.5)
  assert.equal(w3.realm.sleepersNeeded, 2, '三个人的一半往上取整')
  w3.say('/gamerule playersSleepingPercentage 0')
  assert.equal(w3.realm.sleepersNeeded, 1, '总得有一个人睡')
  // 小红在下界：不用等她
  const w2 = open({ dayTime: 14000 })
  const s = w2.call('小红', 5.5, 2.5)
  s.pause()
  s.dimension = 'nether'
  w2.put(2, 0, 2, 'red_bed[facing=north,part=head]')
  w2.put(2, 0, 3, 'red_bed[facing=north,part=foot]')
  w2.me.teleport(1.5, 0, 2.5)
  w2.me.bed.useBed(2, 0, 2)
  assert.ok(w2.run(110, () => w2.t.dayTime >= 24000) < 110)
})

test('挖和放：小红挖得和我一样久，东西掉在地上；事件里的 player 是她', () => {
  const dig = (who: 'me' | 'red') => {
    const w = open()
    const r = w.call('小红', 6.5, 0.5)
    const p = who === 'me' ? w.me : r
    const x = Math.floor(p.player.pos.x)
    w.put(x, 0, -2, 'dirt')
    w.run(20)
    const by: string[] = []
    w.on('breakBlock', (e: { player: ScriptPlayer }) => by.push(e.player.name))
    face(p, x + 0.5, 0.5, -1)
    if (who === 'me') w.me.input = { ...w.me.input, dig: true }
    else w.say('/player 小红 attack hold')
    const n = w.run(100, () => (p.aim.update(1), w.name(x, 0, -2) === 'air'))
    return [n, by.join()] as const
  }
  const [mine, hers] = [dig('me'), dig('red')]
  assert.ok(mine[0] > 5 && mine[0] < 40, `${mine}`)
  assert.equal(hers[0], mine[0])
  assert.deepEqual([mine[1], hers[1]], ['玩家', '小红'])
  // 放
  const w = open()
  const r = w.call('小红', 6.5, 0.5)
  hold(r, 'cobblestone', 2)
  w.say('/player 小红 look 6.5 0 -1.5')
  w.say('/player 小红 use')
  w.run(2)
  assert.equal(w.name(6, 0, -2), 'cobblestone')
  assert.equal(r.held?.count, 1)
})

test('没有人看界面：右键工作台、箱子算用过了，不会把手上的方块放上去', () => {
  const w = open()
  const r = w.call('小红', 6.5, 0.5)
  hold(r, 'cobblestone', 2)
  for (const b of ['crafting_table', 'chest', 'anvil']) {
    w.put(6, 0, -2, b)
    w.say('/player 小红 look 6.5 0.5 -1.1')
    w.say('/player 小红 use')
    w.run(6)
    assert.equal(r.held?.count, 2, b)
  }
})

test('爆炸、闪电、压力板、刷怪笼认每一个人', () => {
  const w = open()
  const r = w.call('小红', 5.5, 0.5)
  w.me.teleport(2.5, 0, 0.5)
  w.realm.blast.explode(null, 4, 0.5, 0.5, 1.5)
  assert.ok(w.me.vitals.health < 20 && r.vitals.health < 20)
  assert.ok(w.me.player.velocity.x < 0 && r.player.velocity.x > 0, '往两边推')
  const hooks = w.t.hooks as { living(x: number, y: number, z: number): unknown[]; pressing(...a: number[]): { living: number }; cage(x: number, y: number, z: number, be: object): void }
  r.teleport(40.5, 0, 0.5)
  assert.equal(hooks.pressing(40, 0, 0, 41, 1, 1).living, 1)
  assert.deepEqual(hooks.living(40, 0, 0), [[40, 0, 0]])
  const be = { kind: 'spawner', mob: 'minecraft:zombie', delay: 5 }
  hooks.cage(44, 0, 0, be)
  assert.equal(be.delay, 4, '离小红近就会动')
})

test('自己刷怪：离哪个人够近都算，离每个人都要 24 格以外', () => {
  const at: [number, number][] = []
  const w = {
    players: [{ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }],
    difficulty: 'normal', minY: 0, random: Math.random, mobs: [], hostile: { skyDarken: 11, light: () => ({ sky: 0, block: 0 }) }, seed: 1n, moonPhase: 0, spawn: { x: 5000, z: 5000 },
    state: (_x: number, y: number) => (y < 1 ? 1 : 0), surface: () => 1,
    monsters: () => [{ type: 'minecraft:zombie', weight: 1, minCount: 1, maxCount: 1 }],
    chunks: () => Array.from({ length: 40 }, (_, i): [number, number] => [i % 2 ? (i >> 1) - 10 : (i >> 1) + 52, 0]),
    slimy: () => false, cost: () => undefined, allow: () => true
  } as unknown as NaturalWorld
  for (let i = 0; i < 3000; i++) for (const m of spawnMonsters(Object.assign(w, { mobs: [] }))) at.push([m.pos.x, m.pos.z])
  assert.ok(at.some(([x]) => x < 500) && at.some(([x]) => x > 500), `两边都有：${at.length}`)
  for (const [x, z] of at) assert.ok(Math.min(Math.hypot(x, z), Math.hypot(x - 1000, z)) > 23)
})

test('两个人一条船：先上来的划，后来的坐后面，互不打扰', () => {
  const w = open()
  const r = w.call('小红', 3.5, 0.5)
  w.realm.leader.vehicles.spawn('oak_boat', 2, 0, 0.5)
  const [b] = w.realm.entities.boats
  r.vehicles.ride(b)
  w.me.vehicles.ride(b)
  assert.ok(b.riders[0] === r.player && b.riders[1] === w.me.player)
  w.say('/player 小红 move forward')
  w.run(3)
  assert.deepEqual([b.oars?.forward, r.vehicles.rowing, w.me.vehicles.rowing], [true, true, false])
  r.vehicles.leave()
  w.run(2)
  same(b.riders[0], w.me.player)
  w.me.input = { ...w.me.input, forward: 1 }
  w.run(2)
  assert.ok(w.me.vehicles.rowing)
})

test('死了：东西掉一地，聊天栏里说一声，躺一会儿自己回来', () => {
  const w = open()
  const r = w.call('小红', 6.5, 0.5)
  hold(r, 'diamond', 3)
  const deaths: string[] = []
  w.on('death', (e: { name: string; message: string; player: ScriptPlayer }) => deaths.push(`${e.name}|${e.message}|${e.player.name}`))
  r.vitals.hurt('fall', 100)
  w.run(1)
  assert.equal(w.chat.at(-1), '小红摔死了')
  assert.deepEqual(deaths, ['小红|小红摔死了|小红'])
  assert.ok(w.realm.drops.some((d) => d.stack.item === 'minecraft:diamond' && d.stack.count === 3))
  assert.ok(w.run(100, () => !r.vitals.dead && r.spawned) < 100)
  assert.equal(r.vitals.health, 20)
  assert.equal(w.me.vitals.health, 20)
})

test('换到她身上：键盘、界面跟过去，原来的自己留在原地听命令；存档里的玩家还是原来那个', () => {
  const w = open()
  const r = w.call('小红', 6.5, 0.5)
  const moved: string[] = []
  w.realm.worlds.onSeat = (a, b) => void moved.push(`${a.name}→${b.name}`)
  assert.deepEqual(w.say('/player 小红 take'), ['现在你是小红，/player 玩家 take 换回去'])
  assert.deepEqual(moved, ['玩家→小红'])
  assert.deepEqual([w.realm.leader.name, r.brain, w.realm.home.name], ['小红', null, '玩家'])
  assert.equal(w.host.input('你好')[0], '<小红> 你好')
  assert.match(w.say('/player 玩家 follow')[0], /跟着小红走/)
  assert.ok(w.run(200, () => far(r, w.me) < 2.6) < 200)
  assert.equal(w.realm.crossing.changeDimension('nether'), false, '得回到自己身上才能换维度')
  assert.deepEqual(savePeople(w.realm).map((p) => p.name), ['小红'])
  assert.match(w.say('/player 玩家 leave')[0], /走不了/)
  r.vitals.dead = true
  assert.match(w.say('/player 玩家 take')[0], /现在换不到/)
  r.vitals.dead = false
  assert.match(w.say('/player 玩家 take')[0], /现在你是玩家/)
  same(w.realm.leader, w.me)
})

test('存档：在哪、背包、血、经验、朝向都回来；名字不对的跳过', () => {
  const w = open()
  const r = w.call('小红', 6.5, 0.5)
  hold(r, 'diamond_sword')
  r.inventory.armor[2] = { item: 'minecraft:iron_chestplate', count: 1 }
  r.vitals.setHealth(7)
  r.xp.add(30)
  r.head.rotation.set(0.2, 1, 0)
  r.bed.respawnPoint = { x: 1, y: 2, z: 3, angle: 90 }
  const saved = JSON.parse(JSON.stringify(savePeople(w.realm)))
  const w2 = open()
  recallPeople(w2.realm, [...saved, { ...saved[0] }, { ...saved[0], name: 'player' }, { ...saved[0], name: '<x>' }])
  w2.run(2)
  const [, s] = w2.realm.everyone
  assert.equal(w2.realm.everyone.length, 2)
  assert.deepEqual([s.name, s.spawned, s.vitals.health, s.xp.total, s.held?.item, s.inventory.armor[2]?.item, s.bed.respawnPoint], ['小红', true, 7, 30, 'minecraft:diamond_sword', 'minecraft:iron_chestplate', { x: 1, y: 2, z: 3, angle: 90 }])
  assert.ok(Math.abs(s.player.pos.x - 6.5) < 1e-9 && Math.abs(s.head.rotation.y - 1) < 1e-9)
  // 还没站好就存一次，位置不能丢
  const w3 = open()
  recallPeople(w3.realm, saved)
  assert.equal(savePeople(w3.realm)[0].at.x, saved[0].at.x)
})

test('我去下界：小红留在主世界不动，回来她还在原地', () => {
  const w = open()
  const r = w.call('小红', 6.5, 0.5)
  w.t.world = {}
  const go = (to: 'nether' | 'overworld') => {
    const from = w.t.dimension as 'overworld'
    assert.ok(w.realm.crossing.changeDimension(to, { kind: 'at', x: 0.5, y: 0, z: 0.5 }))
    w.realm.crossing.depart()
    w.realm.crossing.swapWorld(from, to)
    w.t.dimension = to
    w.realm.crossing.arrive([])
    assert.ok((w.me.spawned = w.me.trySpawn()))
  }
  go('nether')
  assert.deepEqual([w.realm.people.map((p) => p.name), r.dimension, r.spawned], [['玩家'], 'overworld', false])
  const z = w.mob<Monster>('zombie', 6.5, 1.5)
  w.run(40)
  assert.ok(w.realm.regard.of(z) !== r)
  assert.equal(r.vitals.health, 20)
  assert.equal(savePeople(w.realm)[0].dimension, 'overworld')
  w.realm.entities.mobs = []
  go('overworld')
  w.run(3)
  assert.equal(r.spawned, true)
  assert.ok(Math.abs(r.player.pos.x - 6.5) < 0.01)
})

test('mod：mc.players、addPlayer、替他按键；坐在键盘前的不让按', () => {
  const w = open()
  const out: unknown[] = []
  ;(globalThis as { out42?: unknown[] }).out42 = out
  const ok = w.host.load([
    {
      manifest: { id: 't42', name: 't', version: '1', script: 'main.js' },
      files: {},
      script: `
      mc.on('join', (e) => out42.push('join ' + e.name + ' ' + (e.player === mc.player)))
      const b = mc.addPlayer('Bob', { x: 3.5, y: 0, z: 0.5, mode: 'survival' })
      b.give('minecraft:stone', 3)
      out42.push(b.name, b.bot, mc.player.bot, mc.players.length, mc.players[1] === b, mc.players[0] === mc.player, b.heldItem.count)
      b.lookAt(3.5, 1.6, -10)
      b.press({ forward: 1, sprint: true })
      try { mc.player.press({ forward: 1 }) } catch (e) { out42.push(e.message) }
      try { mc.addPlayer('Bob') } catch (e) { out42.push(e.message) }
      mc.command('bye', () => String(b.leave()))
    `
    } as never
  ])
  assert.deepEqual(ok, ['t42'])
  assert.deepEqual(out, ['join Bob false', 'Bob', true, false, 2, true, true, 3, '只能替 mc.addPlayer、/player 叫来的人按键', 'Bob 已经在了'])
  w.run(40)
  const bob = w.realm.everyone[1]
  assert.ok(bob.player.pos.z < -5 && bob.player.sprinting, `${bob.player.pos.z}`)
  assert.deepEqual(w.say('/bye'), ['true'])
  assert.equal(w.realm.everyone.length, 1)
})

test('/player 的用法：写错了说怎么写', () => {
  const w = open()
  assert.match(w.say('/player')[0], /用法/)
  assert.match(w.say('/player 小红 follow')[0], /没有 小红 这个人/)
  w.say('/player 小红 join 5 0 5')
  w.run(2)
  assert.match(w.say('/player 小红 fly')[0], /用法/)
  assert.match(w.say('/player 小红 move up')[0], /方向有/)
  assert.match(w.say('/player 小红 slot 10')[0], /1 到 9/)
  assert.match(w.say('/player 玩家 jump')[0], /自己按键盘/)
  assert.match(w.say('/player list')[0], /玩家：.*（你）\n小红：5\.0 0\.0 5\.0，20 点血，生存/)
  assert.deepEqual(w.say('/player 小红 give diamond_sword 1'), ['小红拿到了 1 个 minecraft:diamond_sword'])
  assert.equal(w.realm.everyone[1].held?.item, 'minecraft:diamond_sword')
  assert.deepEqual(w.say('/player 小红 mode creative'), ['小红换成了创造模式'])
  w.say('/player 小红 tp 1 2 3')
  assert.deepEqual(w.realm.everyone[1].player.pos, { x: 1, y: 2, z: 3 })
})

test('保镖 mod（mods/buddy）：叫得来、跟着走、替我打僵尸、再叫一次就走', () => {
  const w = open()
  const mod = (f: string) => readFileSync(new URL(`../mods/buddy/${f}`, import.meta.url), 'utf8')
  assert.deepEqual(w.host.load([{ manifest: JSON.parse(mod('mod.json')), files: {}, script: mod('main.js') } as never]), ['buddy'])
  w.me.setMode('creative') // 僵尸不打我
  assert.match(w.say('/buddy')[0], /叫来了保镖/)
  w.run(2)
  const b = w.realm.everyone[1]
  b.teleport(0.5, 0, 9.5)
  assert.ok(w.run(200, () => far(b, w.me) < 3) < 200)
  const z = w.mob<Monster>('zombie', 4.5, 0.5)
  z.vitals.fireImmune = true
  assert.ok(w.run(400, () => z.dead) < 400, `僵尸还剩 ${z.vitals.health}，保镖 ${b.vitals.health}`)
  same(w.realm.regard.blames(z), b)
  assert.match(w.say('/buddy')[0], /走了/)
  assert.equal(w.realm.everyone.length, 1)
})
