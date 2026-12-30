/**
 * v18：经验和动物繁殖。
 *
 * 和原版服务端对照（tests/fixtures/xp18.json，tools/vanilla/make-xp-fixture.py 导出）：
 *   升级要多少点、加经验以后的等级 / 进度（float）/ 总数，经验球怎么拆、怎么飞（空中、地上、冰、粘液块、水里、撞墙、被玩家吸过去），
 *   挖矿给多少，羊毛混色 256 种搭配，喂幼崽长大多少，鸡蛋 / 雪球 / 附魔之瓶的轨迹
 * 规则按字节码写、这里只查行为的：求爱多久、冷却、幼崽长大、受伤没心情、熔炉的经验
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fluidAt } from '../src/control/movement'
import { collisionBoxes } from '../src/control/shapes'
import { EntityManager } from '../src/entity'
import { mixWool } from '../src/entity/breed'
import { DYE, feedSeconds, Mob, type MobWorld } from '../src/entity/mob'
import { Monster } from '../src/entity/monster'
import { awardXp, blockXp, blockXpRange, ExperienceOrb, orbIcon, orbValue, type OrbWorld } from '../src/entity/orb'
import { bottleXp, chicksFromEgg, ThrownItem, type ThrownKind, type ThrownWorld } from '../src/entity/thrown'
import { ContainerMenu, createBlockEntity, furnaceTick, takeFurnaceXp, type FurnaceEntity } from '../src/items/containers'
import { Experience, xpNeeded } from '../src/player/xp'
import { parseState } from '../src/terrain/blocks'
import { repoPath } from './loadDatapack'

interface Track {
  start: number[]
  path: number[][]
  kind?: ThrownKind
}
const F = JSON.parse(readFileSync(repoPath('tests/fixtures/xp18.json'), 'utf8')) as {
  split: [number, number][]
  block: Record<string, [number, number]>
  dye: Record<string, string>
  feed: [number, number][]
  give: [number, number, number, number, number][]
  orb: Track[]
  pull: Track[]
  throw: Track[]
}
const S = (s: string) => parseState(`minecraft:${s}`)!
const AIR = S('air')
const GRASS = S('grass_block[snowy=false]')
const f32 = Math.fround

/** 和 XpDump.java 里摆的一样的场景：超平坦（草方块在 y = -61），冰、粘液块、一池水、一块石头 */
const Y = -60
function scene(x: number, y: number, z: number): number {
  if (y < Y - 1) return S('dirt')
  if (z >= 0 && z < 4) {
    if (y === Y - 1 && x >= 40 && x < 52) return S('ice')
    if (y === Y - 1 && x >= 60 && x < 72) return S('slime_block')
    if (x >= 80 && x < 92 && y >= Y && y < Y + 3) return x > 80 && x < 91 && z > 0 && z < 3 ? S('water') : S('glass')
    if (x === 103 && y === Y && z === 1) return S('stone')
  }
  return y === Y - 1 ? GRASS : AIR
}
const orbWorld = (player: OrbWorld['player'] = null): OrbWorld => ({
  shape: (x, y, z) => collisionBoxes(scene(x, y, z)),
  block: scene,
  fluidAt: (x, y, z) => fluidAt({ block: scene }, x, y, z),
  player,
  orbs: [],
  random: () => 0.5
})
const near = (a: { x: number; y: number; z: number }, b: number[], what: string, eps = 1e-9) => {
  const d = Math.max(Math.abs(a.x - b[0]), Math.abs(a.y - b[1]), Math.abs(a.z - b[2]))
  assert.ok(d < eps, `${what}：差 ${d}，我们 ${a.x},${a.y},${a.z}，原版 ${b}`)
}

// ---------------------------------------------------------------- 等级

test('原版对照：加经验、扣经验以后的等级、进度、总数、升级要多少', () => {
  const xp = new Experience()
  for (const [n, level, progress, total, needed] of F.give) {
    xp.add(n)
    assert.deepEqual([xp.level, xp.progress, xp.total, xpNeeded(xp.level)], [level, f32(progress), total, needed], `加 ${n}`)
  }
})

test('等级：加等级不动进度，扣到负的全清零；死了掉 等级 × 7（最多 100）；存取', () => {
  const xp = new Experience()
  xp.add(10)
  xp.addLevels(5)
  assert.equal(xp.level, 6)
  assert.ok(Math.abs(xp.progress - 3 / 9) < 1e-6)
  assert.equal(xp.deathReward, 42)
  const b = new Experience()
  b.load(JSON.parse(JSON.stringify(xp)))
  assert.deepEqual({ ...b }, { ...xp })
  xp.addLevels(20)
  assert.equal(xp.deathReward, 100)
  xp.addLevels(-100)
  assert.deepEqual([xp.level, xp.progress, xp.total], [0, 0, 0])
  b.load(undefined) // 旧存档
  assert.equal(b.level, 0)
})

// ---------------------------------------------------------------- 经验球

test('原版对照：一份经验的第一个球多大（1..3000）；球的图标大小', () => {
  let k = 0
  for (let n = 1; n <= 3000; n++) {
    while (F.split[k + 1] && F.split[k + 1][0] <= n) k++
    assert.equal(orbValue(n), F.split[k][1], `${n} 点`)
  }
  assert.deepEqual([1, 2, 3, 7, 17, 2476, 2477].map(orbIcon), [0, 0, 1, 2, 3, 9, 10])
})

test('原版对照：经验球的运动（空中、地上小跳、冰、粘液块、水里浮、掉进水里、撞墙）', () => {
  for (const [i, t] of F.orb.entries()) {
    const [x, y, z, vx, vy, vz] = t.start
    const o = new ExperienceOrb(x, y, z, 3)
    o.velocity = { x: vx, y: vy, z: vz }
    const w = orbWorld()
    t.path.forEach((p, k) => {
      o.tick(w)
      near(o.pos, p, `第 ${i} 个球第 ${k + 1} tick`)
    })
  }
})

test('原版对照：被玩家吸过去', () => {
  for (const [i, t] of F.pull.entries()) {
    const [x, y, z, px, py, pz] = t.start
    const o = new ExperienceOrb(x, y, z, 3)
    o.velocity = { x: 0, y: 0, z: 0 }
    const w = orbWorld({ pos: { x: px, y: py, z: pz }, eyeHeight: f32(1.62) })
    t.path.forEach((p, k) => {
      o.tick(w)
      near(o.pos, p, `第 ${i} 个球第 ${k + 1} tick`)
    })
  }
})

test('掉经验：拆出来的加起来不变；同样大小的球会并到一起，一大堆最多剩 40 种编号', () => {
  const orbs: ExperienceOrb[] = []
  awardXp(orbs, 0.5, 5, 0.5, 2000)
  assert.equal(orbs.reduce((s, o) => s + o.value * o.count, 0), 2000)
  assert.deepEqual(orbs.map((o) => o.value).slice(0, 3), [1237, 617, 73])
  for (let i = 0; i < 500; i++) awardXp(orbs, 20.5, 5, 0.5, 1)
  const ones = orbs.filter((o) => o.value === 1 && o.pos.x > 15)
  assert.equal(ones.reduce((s, o) => s + o.count, 0), 500)
  // 放在一起：每 20 tick 合并一次，编号差 40 倍数的并成一个
  const w = { ...orbWorld(), orbs: ones }
  for (const o of ones) o.pos = { x: 20.5, y: Y, z: 5.5 }
  for (const o of ones) if (!o.removed) o.tick(w)
  const left = ones.filter((o) => !o.removed)
  assert.ok(left.length <= 40, `剩 ${left.length} 个`)
  assert.equal(left.reduce((s, o) => s + o.count, 0), 500)
})

test('原版对照：挖矿给多少经验（原版 DropExperienceBlock 的范围）；mod 方块的 experience', () => {
  for (const [name, range] of Object.entries(F.block)) {
    if (range[1] === 0) assert.equal(blockXpRange(name), undefined, name)
    else assert.deepEqual(blockXpRange(name), range, name)
  }
  assert.equal(blockXp('minecraft:stone'), 0)
  const seen = new Set(Array.from({ length: 400 }, () => blockXp('minecraft:deepslate_diamond_ore')))
  assert.deepEqual([...seen].sort(), [3, 4, 5, 6, 7])
  assert.equal(blockXp('minecraft:spawner', () => 0), 15)
  assert.equal(blockXp('minecraft:spawner', () => 0.999), 43)
})

// ---------------------------------------------------------------- 熔炉

test('熔炉：烧好的记下来，拿走产物时按 个数 × 配方经验 给，小数部分按概率', () => {
  const f = createBlockEntity('minecraft:furnace') as FurnaceEntity
  f.items[0] = { item: 'minecraft:raw_iron', count: 5 }
  f.items[1] = { item: 'minecraft:coal', count: 1 }
  f.cookingTotalTime = 200
  for (let i = 0; i < 1100; i++) furnaceTick(f)
  assert.deepEqual(f.items[2], { item: 'minecraft:iron_ingot', count: 5 })
  assert.deepEqual(f.used, { 'minecraft:raw_iron': 5 })
  // 铁 0.7 × 5 = 3.5
  assert.deepEqual(takeFurnaceXp(structuredClone(f), () => 0.4), [4])
  assert.deepEqual(takeFurnaceXp(structuredClone(f), () => 0.6), [3])
  // 只有从产物格拿才给，拿一半也给全部，第二次没有了
  let given = 0
  const inv = new Array(36).fill(null)
  const menu = new ContainerMenu('furnace', [f], inv, undefined, () => (given += takeFurnaceXp(f, () => 0).reduce((a, b) => a + b, 0)))
  menu.click(1, null, false)
  assert.equal(given, 0)
  const got = menu.click(2, null, true)
  assert.deepEqual(got, { item: 'minecraft:iron_ingot', count: 3 })
  assert.equal(given, 4)
  menu.quickMove(2)
  assert.equal(given, 4)
  assert.equal(inv.reduce((s, i) => s + (i?.count ?? 0), 0), 2)
  // Shift 点也给
  f.items[2] = { item: 'minecraft:iron_ingot', count: 1 }
  f.used = { 'minecraft:gold_ore': 2 }
  menu.quickMove(2)
  assert.equal(given, 6)
})

// ---------------------------------------------------------------- 投掷物

test('原版对照：鸡蛋、雪球、附魔之瓶的轨迹（空中、水里）', () => {
  for (const t of F.throw) {
    const [x, y, z, vx, vy, vz] = t.start
    const o = new ThrownItem(t.kind!, x, y, z, null)
    o.velocity = { x: vx, y: vy, z: vz }
    const w: ThrownWorld = { shape: orbWorld().shape, inWater: (a, b, c) => fluidAt({ block: scene }, a, b, c) === 'water', targets: () => [], onHit: () => {} }
    for (const [k, p] of t.path.entries()) {
      o.tick(w)
      if (o.removed) break // 原版的探针里砸到地面以后接着往下算（附魔之瓶），这里没了就停
      near(o.pos, p, `${t.kind} 第 ${k + 1} tick`)
    }
  }
})

test('投掷物：砸到生物、砸到地面；刚扔出来砸不到自己；小鸡和附魔之瓶的概率', () => {
  const me = { pos: { x: 0.5, y: Y, z: 5.5 }, width: 0.6, height: 1.8 }
  const hits: string[] = []
  const pig = { pos: { x: 6.5, y: Y, z: 5.5 }, width: 0.9, height: 0.9, hurtByThrown: () => void hits.push('pig') }
  const w: ThrownWorld = { shape: orbWorld().shape, inWater: () => false, targets: () => [me, pig], onHit: (t) => void hits.push(t.pos.x > 5 && t.pos.x < 7 ? '到' : '别处') }
  const t = new ThrownItem('snowball', 0.5, Y + 1.52, 5.5, me)
  t.shoot(1, -0.1, 0, 1.5, 0, () => 0.5)
  for (let i = 0; i < 40 && !t.removed; i++) t.tick(w)
  assert.deepEqual(hits, ['pig', '到'])
  let r = [0, 0.5]
  assert.equal(chicksFromEgg(() => r.shift()!), 1)
  assert.equal(chicksFromEgg(() => 0), 4)
  assert.equal(chicksFromEgg(() => 0.2), 0)
  assert.deepEqual([bottleXp(() => 0), bottleXp(() => 0.999)], [3, 11])
})

// ---------------------------------------------------------------- 繁殖

test('原版对照：小羊的颜色，256 种搭配', () => {
  for (const [pair, want] of Object.entries(F.dye)) {
    const [a, b] = pair.split(' ').map((c) => DYE.indexOf(c as (typeof DYE)[number]))
    const got = [...new Set([mixWool(a, b, () => 0.1), mixWool(a, b, () => 0.9)].map((c) => DYE[c]))].sort().join('|')
    assert.equal(got, want, pair)
  }
})

test('原版对照：喂幼崽一次长大多少秒', () => {
  for (const [ticks, s] of F.feed) assert.equal(feedSeconds(ticks), s, String(ticks))
})

function flat(random: () => number = () => 0.999): MobWorld {
  const block = (_x: number, y: number, _z: number) => (y < 0 ? GRASS : AIR)
  return { block, shape: (x, y, z) => collisionBoxes(block(x, y, z)), minY: -64, player: null, setBlock: () => {}, grass: { tall: S('short_grass'), dirt: S('dirt') }, drop: () => {}, random, adultNear: () => null }
}
function farm() {
  const hearts: string[] = []
  const w: MobWorld = { ...flat(), sparkle: (_m, k) => void hearts.push(k) }
  const em = new EntityManager({ ready: () => true, world: () => w, addDrop: () => {}, orbWorld: () => ({ ...orbWorld(), players: [], shape: w.shape, block: w.block, fluidAt: () => null }) })
  w.love = { mate: (m) => em.findMate(m), breed: (a, b) => void em.breed(a, b) }
  return { em, w, hearts }
}

test('繁殖：喂两头牛 → 走到一起 → 60 tick 以后生小牛；爸妈冷却 6000 tick，掉 1..7 点经验', () => {
  const { em, hearts } = farm()
  const a = em.summon('cow', 0.5, 0, 0.5)
  const b = em.summon('cow', 6.5, 0, 0.5)
  em.summon('pig', 1.5, 0, 0.5).feed() // 别的动物不算
  assert.ok(a.feed() && b.feed())
  assert.ok(!a.feed(), '已经在求爱了，不吃')
  let ticks = 0
  while (em.mobs.length < 4 && ticks < 300) em.tick(), ticks++
  assert.ok(ticks >= 60 && ticks < 150, `${ticks} tick`)
  const baby = em.mobs[3]
  assert.equal(baby.kind, 'cow')
  assert.ok(baby.age <= -23999 && baby.isBaby)
  assert.ok(a.age >= 5999 && b.age >= 5999 && a.love === 0 && b.love === 0)
  assert.ok(!a.feed(), '冷却的时候不吃')
  assert.equal(em.orbs.length, 1)
  assert.ok(em.orbs[0].value >= 1 && em.orbs[0].value <= 7)
  assert.ok(hearts.includes('heart'))
  for (let i = 0; i < 6000; i++) a.age > 0 && a.tick(flat())
  assert.equal(a.age, 0)
  assert.ok(a.feed(), '冷却完了又能喂')
})

test('繁殖：超过 8 格找不到；挨了打没心情；600 tick 过了就算了', () => {
  const { em } = farm()
  const a = em.summon('sheep', 0.5, 0, 0.5)
  const b = em.summon('sheep', 12.5, 0, 0.5)
  a.feed()
  b.feed()
  for (let i = 0; i < 100; i++) em.tick()
  assert.equal(em.mobs.length, 2)
  assert.equal(a.love, 500)
  a.hurtBy('player_attack', 1, { byPlayer: true })
  assert.equal(a.love, 0)
  for (let i = 0; i < 500; i++) em.tick()
  assert.equal(b.love, 0)
  assert.equal(em.mobs.length, 2)
})

test('幼崽：喂一次长大剩下时间的 10%；自己长大没有冷却；喂过又被催熟到 0 的有冷却（原版 forcedAge）', () => {
  const m = new Mob('cow', 0.5, 0, 0.5)
  m.age = -24000
  m.syncBody()
  assert.ok(m.feed())
  assert.equal(m.age, -21600)
  assert.equal(m.forcedAge, 2400)
  m.age = -2
  m.tick(flat())
  m.tick(flat())
  assert.equal(m.age, 0)
  assert.equal(m.body.body.width, 0.9)
  const s = new Mob('sheep', 0.5, 0, 0.5)
  s.age = -1000
  s.forcedAge = 2400
  s.ageUp(60, false) // 吃草
  assert.equal(s.age, 2400)
  // 存档
  const c = new Mob('cow', 0, 0, 0)
  c.feed()
  const back = Mob.load(JSON.parse(JSON.stringify(c.toJSON())))
  assert.equal(back.love, 600)
  back.age = 300
  assert.equal(Mob.load(JSON.parse(JSON.stringify(back.toJSON()))).age, 300)
})

test('喂食：各种动物爱吃的不一样；怪物不吃', () => {
  assert.ok(new Mob('pig', 0, 0, 0).likes('minecraft:carrot'))
  assert.ok(!new Mob('cow', 0, 0, 0).likes('minecraft:carrot'))
  assert.ok(new Mob('chicken', 0, 0, 0).likes('minecraft:wheat_seeds'))
  assert.ok(!new Mob('cow', 0, 0, 0).likes(undefined))
  assert.ok(!new Monster('zombie', 0, 0, 0).feed())
})

test('打死生物给经验：动物 1..3，怪物 5，小僵尸 12，幼崽没有；不是玩家打死的没有', () => {
  const kill = (m: Mob, byPlayer: boolean) => {
    const { em } = farm()
    em.mobs.push(m)
    m.hurtBy(byPlayer ? 'player_attack' : 'fall', 1000, { byPlayer })
    em.tick()
    return em.orbs.reduce((s, o) => s + o.value * o.count, 0)
  }
  const at = (k: 'pig') => new Mob(k, 0.5, 0, 0.5)
  for (let i = 0; i < 20; i++) assert.ok([1, 2, 3].includes(kill(at('pig'), true)))
  assert.equal(kill(at('pig'), false), 0)
  const piglet = at('pig')
  piglet.age = -100
  assert.equal(kill(piglet, true), 0)
  assert.equal(kill(new Monster('skeleton', 0.5, 0, 0.5), true), 5)
  const z = new Monster('zombie', 0.5, 0, 0.5)
  z.age = -1
  assert.equal(kill(z, true), 12)
})

test('存档：还没放过动物的区块里的生物也存（鸡蛋砸出来的小鸡、导入的原版存档），而且不影响以后放动物', async () => {
  const { MemoryStore } = await import('../src/save/store')
  const { WorldSave } = await import('../src/save/WorldSave')
  const store = new MemoryStore()
  await WorldSave.ensure(store, { id: 'w', name: 'w', seed: '1', settings: '' })
  const { em } = farm()
  em.onSpawns(0, 0, [])
  em.summonBaby('chicken', 5, 0, 5, 0) // 放过动物的区块
  const chick = em.summonBaby('chicken', 47.9, 0, 5, 0) // 没放过
  const state = { player: null, dayTime: 0, daylightCycle: true }
  const open = async () => (await WorldSave.open(store, 'w'))!
  await (await open()).world.save(new Map(), state, undefined, em)
  let o = await open()
  assert.deepEqual([[...o.entities.keys()], [...o.strays.keys()]], [['0,0'], ['2,0']])
  const { em: b } = farm()
  b.load(o.entities, o.strays)
  assert.ok(b.wantsSpawn(2, 0), '以后点亮了照样放动物')
  assert.ok(!b.wantsSpawn(0, 0))
  b.tick()
  assert.equal(b.mobs.length, 2)
  // 走到别的区块：旧的那份要盖掉，不能变成两只
  chick.body.velocity.x = 0.5
  em.tick()
  assert.ok(chick.pos.x > 48)
  await (await open()).world.save(new Map(), state, undefined, em)
  o = await open()
  assert.deepEqual([...o.strays.keys()], ['3,0'])
})
