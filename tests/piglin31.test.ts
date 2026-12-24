/**
 * v31：猪灵、猪灵蛮兵、疣猪兽、僵尸疣猪兽；大脑；和猪灵换东西；弩。
 *
 * 和原版逐个对照（tools/vanilla/make-piglin-fixture.py 让原版服务端跑出来的 tests/fixtures/piglin31.json）。
 * 随机数两边换成同一条“纸带”，见 monsters27.test.ts。大脑的场景每 tick 把大家放回原位，只比“在想什么”。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import CHESTS from '../src/items/chestLoot.json'
import { AABB, EMPTY, type Vec3 } from '../src/control/physics'
import { collisionBoxes } from '../src/control/shapes'
import { Arrow, type ArrowWorld } from '../src/entity/arrow'
import { createMob, loadMob } from '../src/entity/bestiary'
import { type Brain, type Foe, type Memory } from '../src/entity/brain'
import { BrainMob } from '../src/entity/brainMob'
import { ENTITY_TYPES, type MobKind } from '../src/entity/types'
import { EntityManager, gearDrops } from '../src/entity/index'
import { freeRule, shouldDespawn } from '../src/entity/natural'
import { positionOk } from '../src/entity/spawn'
import { Rammer, type Hoglin } from '../src/entity/hoglin'
import { lineOfSight } from '../src/entity/clip'
import type { Mob, MobPlayer, MobWorld } from '../src/entity/mob'
import { mobTarget, type HostileWorld, type Monster } from '../src/entity/monster'
import { angerNearby, dances, guarded, Piglin } from '../src/entity/piglins'
import { CROSSBOW, chargeTicks, pierceLevel, shotAngles } from '../src/items/crossbow'
import { ItemEntity } from '../src/items/entities'
import { LootTables } from '../src/items/loot'
import type { ItemStack } from '../src/items/items'
import { FastLegacyRandom } from '../src/terrain/worldgen/random/FastLegacyRandom'
import { BlockType, parseState } from '../src/terrain/blocks'
import { repoPath } from './loadDatapack'

type Case = { in: string[]; out: string[] }
type Kind = 'mind' | 'want' | 'ram' | 'dress' | 'barter' | 'dance' | 'turn'
const F = JSON.parse(readFileSync(process.env.F31 ?? repoPath('tests/fixtures/piglin31.json'), 'utf8')) as Record<Kind, Record<string, Case>> & { rule: string[][] }

const nums = (s: string) => s.split(',').map(Number)
const S = (s: string) => parseState(`minecraft:${s.replaceAll('&', ',')}`)!
const near = (a: number, b: number, eps: number, what: string) => assert.ok(a === b || Math.abs(a - b) <= eps, `${what}：${a}，原版 ${b}`)

/** "gold_ingot*3" */
const stack = (s: string): ItemStack | null => {
  if (s === '-') return null
  const [item, n = '1'] = s.split('*')
  return { item: `minecraft:${item}`, count: Number(n) }
}
const short = (st: ItemStack | null | undefined) => (st ? st.item.replace('minecraft:', '') + (st.count > 1 ? `*${st.count}` : '') : '-')

/** 循环着用的随机数 */
function tape(s: string): () => number {
  const v = nums(s)
  let i = 0
  return () => v[i++ % v.length]
}

/** 原版的超平坦：y = -61 是草方块 */
function flat(blocks: string, random: () => number) {
  const set = new Map<string, number>()
  for (const b of blocks === '-' ? [] : blocks.split(';')) {
    const [x, y, z, s] = b.split(',')
    set.set(`${x},${y},${z}`, S(s))
  }
  const block = (x: number, y: number, z: number): number => set.get(`${x},${y},${z}`) ?? (y >= -60 ? BlockType.air : y === -61 ? S('grass_block') : y > -64 ? S('dirt') : y === -64 ? S('bedrock') : BlockType.air)
  const shape = (x: number, y: number, z: number) => {
    const s = block(x, y, z)
    return s === BlockType.air ? EMPTY : collisionBoxes(s)
  }
  const mobs: Mob[] = []
  const items: ItemEntity[] = []
  const arrows: Arrow[] = []
  const tossed: { st: ItemStack; from: Vec3; v: Vec3 }[] = []
  const pushes: Vec3[] = []
  const hits: number[] = []
  const world: MobWorld & { hostile: HostileWorld } = {
    block,
    shape,
    minY: -64,
    player: null,
    setBlock: (x, y, z, s) => void set.set(`${x},${y},${z}`, s),
    grass: { tall: 0, dirt: 0 },
    drop: () => {},
    random,
    adultNear: () => null,
    piglinSafe: true,
    gameTime: 1000,
    nearMobs: (box) => mobs.filter((m) => !m.dead && box.intersects(AABB.body(m.pos, m.body.body.width, m.body.body.height))),
    items: (box) => items.filter((i) => !i.removed && box.intersects(i.box)),
    toss: (st, from, v) => void tossed.push({ st, from, v }),
    spill: (st, from) => void tossed.push({ st, from, v: { x: 0, y: 0, z: 0 } }),
    barter: () => [{ item: 'minecraft:obsidian', count: 1 }],
    hostile: {
      difficulty: 'normal',
      skyDarken: 0,
      isDay: false,
      light: () => ({ sky: 0, block: 0 }),
      lineOfSight: (a: Vec3, b: Vec3) => lineOfSight(shape, a, b),
      attackPlayer: (_m, d) => (hits.push(d), false),
      ignitePlayer: () => {},
      shoot: (a) => void arrows.push(a),
      explode: () => {},
      push: (v) => void pushes.push(v)
    }
  }
  return { world, mobs, items, arrows, tossed, pushes, hits }
}

/** 种类:x,y,z:b:右手:左手:胸甲 */
function actor(s: string): Mob {
  const [kind, at, baby, main = '-', off = '-', chest = '-', home] = s.split(':')
  const [x, y, z] = nums(at)
  const m = createMob(kind as MobKind, x, y, z, 0)
  if (baby === 'b') {
    m.age = -24000
    m.syncBody()
  }
  if (m.gear) {
    m.gear.main = stack(main)
    m.gear.off = stack(off)
    m.gear.armor[2] = stack(chest)
  }
  if (home && m instanceof BrainMob) m.brain.set('home', { x: nums(home)[0], y: nums(home)[1], z: nums(home)[2] })
  // 感觉从第一 tick 就开始
  if (m instanceof BrainMob) for (const q of (m.brain as unknown as { sensors: { left: number }[] }).sensors) q.left = 1
  return m
}

const WATCH: Memory[] = ['angry_at', 'attack_target', 'avoid_target', 'admiring_item', 'admiring_disabled', 'hunted_recently', 'celebrate_location', 'dancing', 'ate_recently', 'attack_cooling_down', 'pacified', 'time_trying_to_reach_admire_item', 'disable_walk_to_admire_item', 'interaction_target', 'breed_target', 'visible_adult_piglin_count', 'visible_adult_hoglin_count', 'nearest_repellent', 'nearest_visible_wanted_item', 'nearest_targetable_player_not_wearing_gold', 'nearest_visible_nemesis', 'nearest_visible_zombified', 'nearest_visible_huntable_hoglin', 'nearest_player_holding_wanted_item', 'nearest_visible_adult', 'nearest_visible_adult_piglin', 'nearest_visible_player', 'nearest_visible_targetable_player', 'hurt_by_entity', 'cant_reach_walk_target_since']
const POSES: Record<string, string> = { melee: 'attacking_with_melee_weapon', crossbow_hold: 'crossbow_hold', crossbow_charge: 'crossbow_charge', admire: 'admiring_item', dance: 'dancing', default: 'default' }

/** 现在在想什么，写成和原版那边一样的一行 */
function mind(m: BrainMob, cast: Mob[], tick: number): string[] {
  const b = m.brain as Brain<unknown>
  const say = (k: Memory): string => {
    const v = b.get(k) as unknown
    if (k === 'cant_reach_walk_target_since') return String(1000 + (v as number)) // 原版记的是世界时间，场景从 1000 开始
    if (v === 'player') return 'p'
    if (v === true) return ''
    if (typeof v === 'number') return String(v)
    if (v instanceof ItemEntity) return v.stack.item.replace('minecraft:', '')
    const i = cast.indexOf(v as Mob)
    if (i >= 0) return String(i)
    const p = v as Vec3
    return `${p.x},${p.y},${p.z}`
  }
  const out = WATCH.filter((k) => b.has(k)).map((k) => `${k}=${say(k)}${b.ttl(k) < Infinity ? `@${tick + b.ttl(k)}` : ''}`)
  const w = b.get('walk_target')
  if (w) out.push(`walk=${Number.isInteger(w.speed) ? `${w.speed}.0` : Math.round(w.speed * 1e6) / 1e6}/${w.close}`)
  if (b.has('look_target')) out.push('look=')
  return [b.activity, ...out, `held=${short(m.gear?.main)}/${short(m.gear?.off)}${m instanceof Piglin ? `/${POSES[m.pose]}` : ''}`]
}

/** 从手里扔出来的；从脚下掉出来的（死了掉的、换下来的）不算 */
const thrown = (o: { p: Vec3 }) => o.p.y > -59.9

/** 一个场景：返回每 tick 的想法和扔出去、射出去的东西 */
function play(c: Case) {
  const [both, ticks, who, blocks, players, events = ''] = c.in
  const [t, own = t] = both.split('/')
  const stage = flat(blocks, tape(t))
  const { world, mobs, items, arrows, tossed } = stage
  const cast = players.split(';').map(actor)
  mobs.push(...cast)
  // 原版每只生物、每个大脑各有自己的随机数，都从这条纸带的头上开始
  for (const m of cast)
    if (m instanceof BrainMob) {
      m.own = tape(own)
      m.brain.shuffle = tape(t)
    }
  const home = cast.map((m) => ({ ...m.pos }))
  const [at, ...with_] = who.split(':')
  let held: ItemStack | null = null
  const me: MobPlayer | null = at === '-' ? null : { x: nums(at)[0], y: nums(at)[1], z: nums(at)[2], eyeY: nums(at)[1] + 1.62, held: null, alive: true, targetable: true, width: 0.6, height: 1.8, gold: with_.includes('gold') }
  const hold = (st: ItemStack | null) => {
    held = st && st.count > 0 ? st : null
    if (me) me.held = held?.item ?? null
  }
  hold(stack(with_.find((s) => s !== 'gold') ?? '-'))
  world.player = me
  const script = new Map<number, string[]>()
  for (const e of events ? events.split(';') : []) {
    const [when, what] = e.split('>')
    script.set(Number(when), [...(script.get(Number(when)) ?? []), what])
  }
  const lines: { mind: string[]; shots: { p: Vec3; v: Vec3 }[]; tosses: { p: Vec3; v: Vec3 }[] }[] = []
  const lead = cast[0] as BrainMob
  for (let i = 0; i < Number(ticks); i++) {
    world.gameTime!++
    for (const e of script.get(i) ?? []) {
      const [what, a, b] = e.split(':')
      if (what === 'hit') {
        const to = b ? cast[Number(b)] : lead
        if (a === 'p') to.hurtBy('player_attack', 1, { byPlayer: true, from: me! })
        else to.hurtBy('mob_attack', 1, { byMob: cast[Number(a)], by: 'x', from: cast[Number(a)].pos })
      } else if (what === 'gold') me!.gold = a === '1'
      else if (what === 'hold') hold(stack(a))
      else if (what === 'item') {
        const [x, y, z] = nums(b)
        items.push(new ItemEntity(stack(a)!, { x, y, z }, { x: 0, y: 0, z: 0 }, 0))
      } else if (what === 'give') {
        hold(stack(a))
        if (lead instanceof Piglin && lead.offer(world, held!)) hold({ ...held!, count: held!.count - 1 })
      } else if (what === 'die') cast[Number(a)].vitals.health = 0
      else if (what === 'mine') angerNearby(world, mobs, false)
      else if (what === 'chest') angerNearby(world, mobs, true)
      else if (what === 'move') {
        const [x, y, z] = nums(a)
        Object.assign(me!, { x, y, z, eyeY: y + 1.62 })
      }
    }
    for (const [k, m] of cast.entries()) {
      if (m.removed) continue
      m.tick(world)
      m.body.pos = { ...home[k] }
      m.body.velocity = { x: 0, y: -0.0784, z: 0 }
    }
    if (lead.removed) break // 死了，拿走了
    lines.push({ mind: mind(lead, cast, i), shots: arrows.splice(0).map((a) => ({ p: a.pos, v: a.velocity })), tosses: tossed.splice(0).map((o) => ({ p: o.from, v: o.v })).filter(thrown) })
  }
  return { ...stage, cast, lines }
}

/** 原版那一行：想法、射出去的箭、扔出去的东西 */
function parseLine(s: string) {
  const parts = s.split(' ')
  const vec = (q: string) => {
    const [a, b] = q.split('/').map(nums)
    return { p: { x: a[0], y: a[1], z: a[2] }, v: { x: b[0], y: b[1], z: b[2] } }
  }
  const pick = (k: string) => parts.filter((x) => x.startsWith(k)).map((x) => vec(x.slice(k.length)))
  return { mind: parts.filter((x) => !/^(arrow|toss)=/.test(x)), shots: pick('arrow='), tosses: pick('toss=').filter(thrown) }
}

/** 大家都钉在原地，100 tick 以后两边就先后以为自己卡住了，重新找路的时候差几 tick：从那以后走着、看着哪儿不比 */
const LATE = /^(walk|look|cant_reach_walk_target_since)=/

test('大脑：每一 tick 在想什么、拿着什么、射出去的箭、扔出去的东西', () => {
  let bad = 0
  for (const [name, c] of Object.entries(F.mind)) {
    const { lines } = play(c)
    let want = parseLine('')
    const rows = c.out[0].split(';')
    for (let i = 0; i < lines.length; i++) {
      if (rows[i]) want = parseLine(rows[i])
      const got = lines[i]
      const skip = (l: string[]) => l.filter((x) => !(i >= 100 && LATE.test(x))).sort().join(' ')
      const [a, b] = [skip(got.mind), skip(want.mind)]
      if (a !== b) {
        const [x, y] = [new Set(got.mind), new Set(want.mind)]
        if (process.env.LOUD) console.log(`${name} 第 ${i} tick\n  多了 ${[...x].filter((v) => !y.has(v)).join(' ')}\n  少了 ${[...y].filter((v) => !x.has(v)).join(' ')}`)
        bad++
        break
      }
      if (got.shots.length !== want.shots.length || got.tosses.length !== want.tosses.length) {
        if (process.env.LOUD) console.log(`${name} 第 ${i} tick 射了 ${got.shots.length} 支（${want.shots.length}），扔了 ${got.tosses.length} 样（${want.tosses.length}）`)
        bad++
        break
      }
      // 箭往哪偏用的是箭自己的随机数，换不掉：普通难度每个方向最多偏 0.0172275 × 10 × 1.6
      for (const [g, w, eps] of [...got.shots.map((g, k) => [g, want.shots[k], 0.276] as const), ...(c.in[2] === '-' ? [] : got.tosses.map((g, k) => [g, want.tosses[k], 1e-4] as const))])
        for (const k of ['x', 'y', 'z'] as const) {
          near(g.p[k], w.p[k], 1e-4, `${name} 第 ${i} tick 从哪 ${k}`)
          near(g.v[k], w.v[k], eps, `${name} 第 ${i} tick 多快 ${k}`)
        }
      // 射、扔只发生在那一 tick
      want = { ...want, shots: [], tosses: [] }
    }
  }
  assert.equal(bad, 0, `${bad} 个场景不一样`)
})
export type { Foe }

test('想不想捡：手里、身上、背包里有什么，记着什么', () => {
  let yes = 0
  for (const [name, c] of Object.entries(F.want)) {
    const [baby, main, off, chest, bag, notes, list] = c.in
    const m = actor(`piglin:8.5,-60,8.5:${baby === '1' ? 'b' : 'a'}:${main}:${off}:${chest}`) as Piglin
    if (bag !== '-') m.bag = bag.split(',').map((s) => stack(s)!)
    if (notes.includes('a')) m.brain.set('attack_target', 'player')
    if (notes.includes('d')) m.brain.set('admiring_disabled', true)
    if (notes.includes('e')) m.brain.set('ate_recently', true)
    for (const [i, st] of list.split(',').entries()) {
      assert.equal(m.wants(stack(st)!) ? '1' : '0', c.out[0][i], `${name} ${st}（右手 ${main} 左手 ${off} 胸甲 ${chest}）`)
      yes += Number(c.out[0][i])
    }
  }
  assert.ok(yes > 100, String(yes))
})

test('疣猪兽撞一下：多疼、顶多远', () => {
  for (const [name, c] of Object.entries(F.ram)) {
    const [kind, baby, t, at] = c.in
    const { world } = flat('-', tape(t))
    const m = actor(`${kind}:8.5,-60,8.5:${baby === '1' ? 'b' : 'a'}`) as Rammer
    const [x, z] = nums(at)
    const cow = createMob('cow', x, -60, z, 0)
    const full = cow.vitals.health
    m.hit(world, cow)
    near(full - cow.vitals.health, Number(c.out[0]), 1e-6, `${name} 多疼`)
    const v = nums(c.out[1]) // 原版的正弦是查表的，差一点点
    for (const [i, k] of (['x', 'y', 'z'] as const).entries()) near(cow.body.velocity[k], v[i], 1e-4, `${name} 飞多快 ${k}`)
  }
})

test('刚刷出来的：大的小的、拿什么、穿什么、多久不打猎', () => {
  let armor = 0
  for (const [name, c] of Object.entries(F.dress)) {
    const [kind, level, own] = c.in
    const m = createMob(kind as MobKind, 8.5, -60, 8.5, 0)
    // 拿剑还是拿弩（大猪灵的第二次），原版用的是它自己的随机数，别的都是世界的
    const [a, b] = [tape(level), tape(own)]
    let n = 0
    m.outfit(() => (++n === 2 && kind === 'piglin' && !m.isBaby ? b() : a()))
    const hunt = m instanceof Piglin ? String(m.brain.ttl('hunted_recently')) : ''
    const g = m.gear
    assert.equal([m.isBaby, short(g?.main), ...[3, 2, 1, 0].map((i) => short(g?.armor[i])), hunt].join(','), c.out[0], `${name} ${kind}`)
    armor += Number(!!g?.armor.some(Boolean))
  }
  assert.ok(armor > 3)
})

test('以物易物：同一个种子换来一样的东西', () => {
  const tables = new LootTables(new Map(Object.entries(CHESTS)) as never)
  const kinds = new Set<string>()
  for (const [seed, c] of Object.entries(F.barter)) {
    const got = tables.gift('minecraft:gameplay/piglin_bartering', new FastLegacyRandom(BigInt(seed)))!
    const say = got.map((s) => {
      const id = s.item.replace('minecraft:', '')
      kinds.add(id)
      return `${id}${s.potion ? `:${s.potion.replace('minecraft:', '')}` : ''}*${s.count}`
    })
    // 原版那边名字后面带了个数的，个数写了两遍
    const want = c.out[0].split(';').filter(Boolean).map((s) => s.replace(/~.*/, '').replace(/\*\d+(?=\*)/, ''))
    assert.deepEqual(say, want, seed)
    for (const s of got) if (/boots|book/.test(s.item)) assert.ok(s.ench?.['minecraft:soul_speed'], seed)
  }
  assert.ok(kinds.size >= 14, String(kinds.size))
})

test('打赢了跳不跳舞，只看世界时间', () => {
  let n = 0
  for (const [from, c] of Object.entries(F.dance)) {
    const got: number[] = []
    for (let t = Number(from); t < Number(c.in[0]); t += 997) if (dances(t)) got.push(t)
    assert.deepEqual(got, nums(c.out[0].replace(/,$/, '')))
    n += got.length
  }
  assert.ok(n > 100)
  // 相邻的时间抽出来的差不多：要跳就一连好多 tick 都跳
  assert.ok(!dances(1000))
})

test('在主世界待 15 秒就变：变成什么、拿着什么、掉下什么', () => {
  for (const [name, c] of Object.entries(F.turn)) {
    const [who, bag] = c.in
    const m = actor(who)
    if (bag === 'admire') m instanceof Piglin && m.brain.set('admiring_item', true, 1000)
    else if (bag !== '-') (m as Piglin).bag = bag.split(',').map((s) => stack(s)!)
    const { world, tossed } = flat('-', () => 0.5)
    world.piglinSafe = false
    const drops: ItemStack[] = []
    const em = new EntityManager({ ready: () => true, world: () => world, addDrop: (e) => void drops.push(e.stack) })
    em.mobs.push(m)
    let n = 0
    while (em.mobs.includes(m) && n < 400) {
      em.tick()
      n++
    }
    const [ticks, to, fx, ...rest] = c.out[0].split('|')
    assert.equal(n, Number(ticks), name)
    const [kind, baby, main, off, chest] = to.split(',')
    const [o] = em.mobs
    assert.deepEqual([o.kind, String(o.isBaby), short(o.gear?.main), short(o.gear?.off), short(o.gear?.armor[2])], [kind, baby, main, off, chest], name)
    const [id, amp, left] = fx.split(',')
    assert.deepEqual([o.vitals.effects.get(id)?.amplifier, o.vitals.effects.get(id)?.duration], [Number(amp), Number(left)], name)
    // 换来的东西是随机的，只比是不是扔了一样
    const items = [...drops, ...tossed.map((q) => q.st)]
    assert.equal(items.length, rest.length, name)
    if (bag !== '-') assert.deepEqual(items.map((s) => `${short(s)}*${s.count}`).sort(), rest.sort(), name)
  }
})

test('mod 不让变：重新数 15 秒，不是每 tick 问一次；回到下界就不抖了', () => {
  for (const who of ['piglin:8.5,-60,8.5:a:golden_sword', 'hoglin:8.5,-60,8.5:a']) {
    const m = actor(who) as Piglin
    const { world } = flat('-', () => 0.5)
    world.piglinSafe = false
    const asked: string[] = []
    const em = new EntityManager({ ready: () => true, world: () => world, addDrop: () => {}, mayConvert: (o, to) => (asked.push(`${o.kind}>${to}`), false) })
    em.mobs.push(m)
    for (let i = 0; i < 400; i++) em.tick()
    assert.deepEqual(asked, [who.startsWith('piglin') ? 'piglin>zombified_piglin' : 'hoglin>zoglin'])
    assert.deepEqual(em.mobs, [m])
    assert.ok(m.shaking)
    world.piglinSafe = true
    em.tick()
    assert.ok(!m.shaking)
  }
})

test('哪儿能刷', () => {
  for (const [key, bits] of F.rule) {
    const [kind, , below, feet, t] = key.split(' ')
    const type = ENTITY_TYPES[kind]
    const get = (_x: number, y: number) => (y === -51 ? S(below) : y === -50 ? S(feet) : BlockType.air)
    assert.equal(positionOk({ state: get }, type, kind, 8, -50, 8) ? '1' : '0', bits[0], `${key} 站得下`)
    if (kind === 'piglin_brute' || kind === 'zoglin') continue // 不会自己刷
    assert.equal(freeRule(type.rule.kind, S(below), tape(t)) ? '1' : '0', bits[1], `${key} 自己刷`)
  }
})

// ---------------------------------------------------------------- 下面是自己的（原版那边没有直接对应的函数）

test('存档：拿着什么、穿着什么、背包、记着的事、在外面待了多久', () => {
  const p = actor('piglin:8.5,-60,8.5:a:crossbow:gold_ingot:golden_chestplate') as Piglin
  p.bag = [{ item: 'minecraft:gold_nugget', count: 7 }]
  p.away = 123
  p.cannotHunt = true
  p.brain.set('angry_at', 'player', 456)
  p.brain.set('hunted_recently', true, 1500)
  p.brain.set('visible_adult_piglin_count', 3) // 感觉不用存
  const q = loadMob(JSON.parse(JSON.stringify(p.toJSON()))) as Piglin
  assert.deepEqual(q.gear, p.gear)
  assert.deepEqual([q.bag, q.away, q.cannotHunt], [p.bag, 123, true])
  assert.deepEqual([q.brain.get('angry_at'), q.brain.ttl('angry_at'), q.brain.ttl('hunted_recently')], ['player', 456, 1500])
  assert.ok(!q.brain.has('visible_adult_piglin_count'))
  // 恨的是别的生物：读回来就忘了（那只生物不一定还在）
  p.brain.set('angry_at', createMob('hoglin', 0, 0, 0, 0), 456)
  assert.ok(!(loadMob(p.toJSON()) as Piglin).brain.has('angry_at'))
  const h = actor('hoglin:8.5,-60,8.5:b') as Hoglin
  h.away = 50
  h.immune = true
  const g = loadMob(JSON.parse(JSON.stringify(h.toJSON()))) as Hoglin
  assert.deepEqual([g.away, g.immune, g.isBaby], [50, true, true])
})

test('死了掉什么：捡来的一定掉，自己带的看运气，背包里的全掉', () => {
  const m = actor('piglin:8.5,-60,8.5:a:crossbow:-:golden_chestplate') as Piglin
  m.bag = [{ item: 'minecraft:gold_nugget', count: 7 }]
  assert.deepEqual(gearDrops(m, () => 0.5).map((s) => s.item), ['minecraft:gold_nugget'])
  m.gear.sure.main = true
  assert.deepEqual(gearDrops(m, () => 0.5).map((s) => s.item), ['minecraft:crossbow', 'minecraft:gold_nugget'])
  // 被玩家打死，运气好：自己带的也掉，坏了一些
  m.gear.sure.main = false
  m.hurtBy('player_attack', 1000, { byPlayer: true })
  const all = gearDrops(m, () => 0.05)
  assert.deepEqual(all.map((s) => s.item), ['minecraft:crossbow', 'minecraft:golden_chestplate', 'minecraft:gold_nugget'])
  assert.ok(all[0].damage! > 0 && all[1].damage! > 0)
})

/** 一群生物一起过 n tick（不钉住，走得动） */
function live(list: Mob[], n: number, player: MobPlayer | null = null, each?: (t: number) => void) {
  const stage = flat('-', Math.random)
  stage.world.player = player
  stage.mobs.push(...list)
  for (let i = 0; i < n; i++) {
    stage.world.gameTime!++
    for (const m of list) if (!m.removed) m.tick(stage.world)
    each?.(i)
  }
  return stage
}
const person = (x: number, z: number, more: Partial<MobPlayer> = {}): MobPlayer => ({ x, y: -60, z, eyeY: -58.38, held: null, alive: true, targetable: true, width: 0.6, height: 1.8, gold: false, ...more })

test('走得动的时候：拿剑的追上来打，拿弩的站远了射，穿金盔甲就没事，和平模式也没事', () => {
  const sword = live([actor('piglin:0.5,-60,0.5:a:golden_sword')], 160, person(9.5, 0.5))
  assert.ok(sword.hits.length >= 2 && sword.hits.every((d) => d === 8), String(sword.hits))
  const bow = live([actor('piglin:0.5,-60,0.5:a:crossbow')], 200, person(9.5, 0.5))
  assert.equal(bow.hits.length, 0)
  assert.ok(bow.arrows.length >= 2 && bow.arrows.length <= 5, String(bow.arrows.length))
  for (const more of [{ gold: true }, { targetable: false }]) {
    const w = live([actor('piglin:0.5,-60,0.5:a:golden_sword'), actor('piglin:2.5,-60,0.5:a:crossbow')], 160, person(5.5, 0.5, more))
    assert.deepEqual([w.hits.length, w.arrows.length], [0, 0], JSON.stringify(more))
  }
  // 蛮兵不管金盔甲：7 + 6
  const brute = live([actor('piglin_brute:0.5,-60,0.5:a:golden_axe')], 160, person(5.5, 0.5, { gold: true }))
  assert.ok(brute.hits.length >= 2 && brute.hits.every((d) => d === 13), String(brute.hits))
  // 疣猪兽把人顶飞
  const hog = live([actor('hoglin:0.5,-60,0.5:a')], 160, person(5.5, 0.5, { gold: true }))
  assert.ok(hog.hits.length >= 2 && hog.hits.every((d) => d >= 3 && d <= 8), String(hog.hits))
})

test('捡地上的金锭：走过去、一个一个捡、看 6 秒、扔回来一样东西', () => {
  const m = actor('piglin:0.5,-60,0.5:a:golden_sword') as Piglin
  const stage = flat('-', Math.random)
  stage.world.player = person(3.5, 5.5, { gold: true })
  stage.mobs.push(m)
  const coin = new ItemEntity({ item: 'minecraft:gold_ingot', count: 2 }, { x: 5.5, y: -60, z: 0.5 }, { x: 0, y: 0, z: 0 }, 0)
  stage.items.push(coin)
  const got: number[] = []
  let took = 0
  for (let i = 0; i < 500; i++) {
    stage.world.gameTime!++
    m.tick(stage.world)
    if (!took && coin.stack.count === 1) took = i
    while (got.length < stage.tossed.length) got.push(i)
  }
  assert.ok(took > 0 && coin.removed)
  assert.equal(stage.tossed.length, 2)
  assert.ok(got[0] - took >= 119 && got[0] - took <= 121, `${got[0] - took}`)
  assert.equal(m.gear.off, null)
  // 换的时候打断它：金锭收不回来，也不给东西
  assert.ok(m.offer(stage.world, { item: 'minecraft:gold_ingot', count: 1 }))
  assert.ok(!m.offer(stage.world, { item: 'minecraft:gold_ingot', count: 1 }), '正看着，不收第二个')
  m.hurtBy('player_attack', 1, { byPlayer: true, from: stage.world.player! })
  assert.equal(m.gear.off, null)
  for (let i = 0; i < 200; i++) m.tick(stage.world)
  assert.equal(stage.tossed.length, 2)
  // 挨了打 20 秒不做买卖
  assert.ok(!m.offer(stage.world, { item: 'minecraft:gold_ingot', count: 1 }))
  assert.ok(!(actor('piglin:0.5,-60,0.5:b') as Piglin).offer(stage.world, { item: 'minecraft:gold_ingot', count: 1 }), '小的不换')
})

test('一下打死：同伴照样来报仇，手里正看着的金锭掉出来', () => {
  const [a, b] = [actor('piglin:0.5,-60,0.5:a:golden_sword'), actor('piglin:4.5,-60,0.5:a:golden_sword')] as Piglin[]
  const { world } = live([a, b], 3, person(3.5, 5.5, { gold: true }))
  assert.ok(a.offer(world, { item: 'minecraft:gold_ingot', count: 1 }))
  assert.ok(!b.brain.has('angry_at'))
  a.hurtBy('player_attack', 1000, { byPlayer: true, from: world.player! })
  assert.ok(a.dead)
  assert.equal(b.brain.get('angry_at'), 'player')
  assert.ok(gearDrops(a, () => 0.5).some((s) => s.item === 'minecraft:gold_ingot'))
})

test('怪物挨了别的生物的打会还手；凋灵骷髅见了猪灵就打；僵尸疣猪兽见谁打谁', () => {
  const z = createMob('zombie', 0.5, -60, 0.5, 0) as Monster
  const s = createMob('skeleton', 4.5, -60, 0.5, 0) as Monster
  z.hurtBy('arrow', 1, { from: s.pos, byMob: s })
  assert.equal(z.foe, s)
  let hurt = false
  live([z, s], 1200, null, () => (hurt ||= s.vitals.health < 20))
  assert.ok(hurt, '僵尸打到骷髅了')
  z.foe = s
  z.hasTarget = true
  // 打死了就不惦记了
  s.vitals.health = 0
  s.hurtBy('mob_attack', 100, {})
  live([z, s], 3)
  assert.equal(z.foe, null)
  // 玩家一打，目标换成玩家
  const z2 = createMob('zombie', 0.5, -60, 0.5, 0) as Monster
  z2.hurtBy('arrow', 1, { from: s.pos, byMob: createMob('skeleton', 4.5, -60, 0.5, 0) })
  z2.vitals.invulnerableTime = 0
  z2.hurtBy('player_attack', 1, { byPlayer: true, from: person(2, 2) })
  assert.equal(z2.foe, null)
  const w = createMob('wither_skeleton', 0.5, -60, 0.5, 0) as Monster
  const p = actor('piglin_brute:6.5,-60,0.5:a:golden_axe') // 血多，不会一上来就没了
  let [gave, got] = [false, false]
  live([w, p], 400, null, () => ([gave, got] = [gave || p.vitals.health < 50, got || w.vitals.health < 20]))
  assert.ok(gave && got, `凋灵骷髅打到了 ${gave}，挨了打 ${got}`)
  // 小猪灵不还手，也照样打
  const w2 = createMob('wither_skeleton', 0.5, -60, 0.5, 0) as Monster
  const kid = actor('piglin:6.5,-60,0.5:b')
  let saw = false
  live([w2, kid], 200, null, () => {
    saw ||= w2.foe === kid
    kid.body.pos = { x: 6.5, y: -60, z: 0.5 } // 它跑得快，别让它跑远了
  })
  assert.ok(saw)
  const pig = createMob('pig', 5.5, -60, 0.5, 0)
  live([actor('zoglin:0.5,-60,0.5:a'), pig], 200)
  assert.ok(pig.vitals.health < 10)
  const creeper = createMob('creeper', 5.5, -60, 0.5, 0)
  live([actor('zoglin:0.5,-60,0.5:a'), creeper], 120)
  assert.equal(creeper.vitals.health, 20)
})

test('蛮兵守着家：追完人走回来，存档也记得；跟着结构放下的、刷怪蛋放的都有家', () => {
  const m = createMob('piglin_brute', 0.5, -60, 0.5, 0) as BrainMob
  m.outfit(Math.random)
  assert.deepEqual(m.brain.get('home'), { x: 0, y: -60, z: 0 })
  const back = loadMob(JSON.parse(JSON.stringify(m.toJSON()))) as BrainMob
  assert.deepEqual(back.brain.get('home'), { x: 0, y: -60, z: 0 })
  back.body.pos = { x: 30.5, y: -60, z: 0.5 }
  let near = Infinity
  live([back], 3000, null, () => (near = Math.min(near, Math.hypot(back.pos.x - 0.5, back.pos.z - 0.5))))
  assert.ok(near < 4, `最近走到 ${near}`)
  // 超过 100 格就不认得路了
  const far = loadMob(m.toJSON()) as BrainMob
  far.brain.set('home', { x: 200, y: -60, z: 0 })
  live([far], 600)
  assert.ok(Math.hypot(far.pos.x - 200, far.pos.z) > 120)
})

test('打赢疣猪兽：该跳的时候大家一起跳', () => {
  // 找一个会跳的时间：接下来的好几 tick 都会
  let t = 1000
  while (!dances(t + 1)) t++
  const p = actor('piglin:0.5,-60,0.5:a:golden_sword') as Piglin
  const h = actor('hoglin:2.5,-60,0.5:a')
  const { world, mobs } = flat('-', () => 0.5)
  mobs.push(p, h)
  p.brain.set('attack_target', h)
  p.brain.choose(['fight'])
  h.hurtBy('mob_attack', 1000, {})
  world.gameTime = t + 1
  p.tick(world)
  assert.ok(p.dancing)
  assert.equal(p.pose, 'dance')
  assert.ok(p.brain.has('celebrate_location') && !p.brain.has('attack_target'))
  for (let i = 0; i < 301; i++) p.tick(world)
  assert.ok(!p.dancing)
  // 打死别的只庆祝，不跳
  const cow = createMob('cow', 2.5, -60, 0.5, 0)
  p.brain.set('attack_target', cow)
  p.brain.choose(['fight'])
  cow.hurtBy('mob_attack', 1000, {})
  world.gameTime = t + 1
  p.tick(world)
  assert.ok(p.brain.has('celebrate_location') && !p.dancing)
})

test('疣猪兽吃绯红菌，两只生一只小的', () => {
  const [a, b] = [actor('hoglin:0.5,-60,0.5:a'), actor('hoglin:2.5,-60,0.5:a')] as Hoglin[]
  assert.ok(a.likes('minecraft:crimson_fungus') && !a.likes('minecraft:warped_fungus'))
  const { world } = flat('-', Math.random)
  const em = new EntityManager({ ready: () => true, world: () => world, addDrop: () => {} })
  world.love = { mate: (m) => em.findMate(m), breed: (x, y) => void em.breed(x, y) }
  world.nearMobs = (box) => em.mobs.filter((m) => box.intersects(AABB.body(m.pos, m.body.body.width, m.body.body.height)))
  em.mobs.push(a, b)
  for (const m of [a, b]) m.love = 600
  for (let i = 0; i < 300 && em.mobs.length < 3; i++) em.tick()
  assert.equal(em.mobs.length, 3)
  const kid = em.mobs[2]
  assert.ok(kid.kind === 'hoglin' && kid.isBaby)
  assert.ok(a.age > 0 && b.age > 0, '刚生完要歇着')
})

test('和平模式：猪灵、疣猪兽还在，蛮兵、僵尸疣猪兽没了；远了照样消失', () => {
  const p = person(0, 0)
  const got = ['piglin', 'hoglin', 'piglin_brute', 'zoglin', 'zombie'].map((k) => shouldDespawn(createMob(k as MobKind, 3, -60, 3, 0) as Monster, p, 'peaceful', () => 0.5))
  assert.deepEqual(got, [false, false, true, true, true])
  assert.ok(shouldDespawn(actor('piglin:200,-60,0:a') as Monster, p, 'peaceful', () => 0.5))
  const kept = actor('piglin:200,-60,0:a') as Monster
  kept.kept = true
  assert.ok(!shouldDespawn(kept, p, 'normal', () => 0.5))
})

test('怕金子被动：哪些方块', () => {
  const yes = ['gold_block', 'chest', 'trapped_chest', 'ender_chest', 'barrel', 'red_shulker_box', 'shulker_box', 'nether_gold_ore', 'deepslate_gold_ore', 'gold_ore', 'gilded_blackstone', 'raw_gold_block']
  for (const b of yes) assert.ok(guarded(`minecraft:${b}`), b)
  for (const b of ['iron_block', 'nether_quartz_ore', 'light_weighted_pressure_plate', 'hopper']) assert.ok(!guarded(`minecraft:${b}`), b)
})

test('弩：拉多久、偏多少、穿透几只', () => {
  const bow = (ench: Record<string, number>): ItemStack => ({ item: CROSSBOW, count: 1, ench: Object.fromEntries(Object.entries(ench).map(([k, v]) => [`minecraft:${k}`, v])) })
  assert.deepEqual([0, 1, 2, 3].map((n) => chargeTicks(bow(n ? { quick_charge: n } : {}))), [25, 20, 15, 10])
  assert.deepEqual(shotAngles(bow({})), [0])
  assert.deepEqual(shotAngles(bow({ multishot: 1 })), [0, -10, 10])
  assert.equal(pierceLevel(bow({ piercing: 3 })), 3)
  // 穿透 1：三只排成一排，打中前两只
  const cows = [3, 5, 7].map((x) => createMob('cow', x, -60, 0.5, 0))
  const a = new Arrow(0.5, -59.5, 0.5, null, 2)
  a.shoot(1, 0, 0, 3.15, 0, () => 0.5)
  a.pierce = 1
  const hit: Mob[] = []
  const world = { block: () => BlockType.air, shape: () => EMPTY, inWater: () => false, targets: () => cows.map((m) => mobTarget(m)), random: () => 0.5 } as unknown as ArrowWorld
  const full = cows[0].vitals.health
  for (let i = 0; i < 10 && !a.removed; i++) a.tick(world)
  for (const m of cows) if (m.vitals.health < full) hit.push(m)
  assert.deepEqual(hit, cows.slice(0, 2))
  assert.ok(a.removed)
})
