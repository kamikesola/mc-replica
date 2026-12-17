/**
 * v10.4：生命值、饥饿、伤害。
 *
 * 第一部分对照原版服务端：tests/fixtures/damage10.4.json 是 tools/vanilla/make-damage-fixture.py 让原版 1.21.4 的猪
 * 摔、淹、烧、挤，逐 tick 记下来的。这里搭一样的方块，拿玩家的代码（player/living.ts）模拟一头猪（宽 0.9 高 0.9），
 * 逐 tick 比生命值、伤害吸收、氧气、着火计时、摔落距离、受伤动画、高度。
 *
 * 第二部分是只属于玩家的：饥饿、消耗度、吃东西。原版服务端里没有玩家可以对照，
 * 数都是 gen-vitals.py 从字节码里读出来的，这里按原版 FoodData 的规则一步步验算。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import Player from '../src/player'
import { livingTick, type LivingWorld } from '../src/player/living'
import { FOODS, FoodData, Vitals, shouldApply } from '../src/player/vitals'
import { collisionBoxes } from '../src/control/shapes'
import type { MoveInput } from '../src/control/movement'
import { parseState } from '../src/terrain/blocks'

interface Row {
  health: number
  absorption: number
  fallDistance: number
  air: number
  fire: number
  hurtTime: number
  y: number
  vy: number
  onGround: boolean
  effects: Record<string, [number, number]>
}
interface Case {
  name: string
  env: { kind: string; block?: string }
  blocks: [number, number, number, string][]
  start: { x: number; y: number; z: number }
  maxHealth: number
  ticks: (Row | null)[]
}
const CASES: Case[] = JSON.parse(readFileSync(new URL('./fixtures/damage10.4.json', import.meta.url), 'utf8'))

const state = (s: string) => {
  const id = parseState(s)
  assert.notEqual(id, undefined, s)
  return id!
}
/** 原版的超平坦世界：基岩 -64，泥土 -63 -62，草方块 -61，再加上场景里放的方块 */
function flatWorld(blocks: Case['blocks']): LivingWorld {
  const bedrock = state('minecraft:bedrock')
  const dirt = state('minecraft:dirt')
  const grass = state('minecraft:grass_block[snowy=false]')
  const air = state('minecraft:air')
  const placed = new Map(blocks.map(([x, y, z, s]) => [`${x},${y},${z}`, state(s)]))
  const block = (x: number, y: number, z: number) => placed.get(`${x},${y},${z}`) ?? (y === -64 ? bedrock : y === -63 || y === -62 ? dirt : y === -61 ? grass : air)
  return { block, shape: (x, y, z) => collisionBoxes(block(x, y, z)), minY: -64 }
}
const still: MoveInput = { forward: 0, left: 0, jump: false, sneak: false, sprint: false, yaw: 0 }

/** 按 fixture 的第 0 tick 摆一头“猪” */
function pig(c: Case): { p: Player; v: Vitals } {
  const p = new Player()
  p.fixedBody = { width: 0.9, height: 0.9, eye: 0.765 }
  p.pos = { ...c.start }
  p.prevPos = { ...c.start }
  const v = new Vitals()
  v.isPlayer = false
  v.fireImmuneTicks = 1
  v.maxHealth = c.maxHealth
  const r0 = c.ticks[0]!
  for (const [id, [a, d]] of Object.entries(r0.effects)) v.addEffect(id.replace('minecraft:', ''), a, d)
  v.health = r0.health
  v.fireTicks = r0.fire
  return { p, v }
}

for (const c of CASES) {
  // 带 AI 的猪在水里会随机往上游（FloatGoal 有 80% 的概率跳）：水里的场景不比位置和摔落距离，只比伤害；
  // 没封顶的水（掉进水里、着火掉进水里）连氧气也不比（猪什么时候浮上来是随机的）
  const wet = ['drown', 'lava', 'fire_water'].includes(c.env.kind)
  const waterLanding = c.env.block === 'minecraft:water'
  test(`原版对照：${c.name}（${c.ticks.length - 1} tick）`, () => {
    const world = flatWorld(c.blocks)
    const { p, v } = pig(c)
    let touchedWater = false
    for (let t = 1; t < c.ticks.length; t++) {
      livingTick(p, v, still, world, { firstTick: t === 1 })
      const want = c.ticks[t]
      if (!want) {
        assert.ok(v.dead, `第 ${t} tick：原版已经死了`)
        break
      }
      const at = `第 ${t} tick`
      assert.equal(v.health, Math.fround(want.health), `${at} 生命值`)
      assert.equal(v.absorption, Math.fround(want.absorption), `${at} 伤害吸收`)
      assert.equal(v.fireTicks, want.fire, `${at} 着火计时`)
      assert.equal(v.hurtTime, want.hurtTime, `${at} 受伤动画`)
      assert.deepEqual(Object.fromEntries([...v.effects].map(([k, e]) => [`minecraft:${k}`, [e.amplifier, e.duration]])), want.effects, `${at} 效果`)
      if (!waterLanding && c.env.kind !== 'fire_water') assert.equal(v.air, want.air, `${at} 氧气`)
      touchedWater ||= p.inWater
      if (wet || touchedWater) continue
      assert.ok(Math.abs(p.pos.y - want.y) < 1e-9, `${at} 高度 ${p.pos.y} ≠ ${want.y}`)
      assert.equal(v.fallDistance, Math.fround(want.fallDistance), `${at} 摔落距离`)
      assert.equal(p.onGround, want.onGround, `${at} 在地上`)
    }
  })
}

// ---------------------------------------------------------------- 玩家：饥饿

function player(): Vitals {
  const v = new Vitals()
  v.fireTicks = -20
  return v
}

test('饥饿：消耗度攒到 4 以上扣 1 点饱和度；饱和度没了扣饥饿值；和平模式不扣饥饿值', () => {
  const v = player()
  v.food.addExhaustion(4)
  v.food.tick(v)
  assert.equal(v.food.saturation, 5, '正好 4 不扣（原版是 > 4）')
  v.food.addExhaustion(0.5)
  v.food.tick(v)
  assert.equal(v.food.saturation, 4)
  assert.equal(v.food.exhaustion, Math.fround(0.5))
  v.food.saturation = 0
  v.food.addExhaustion(4)
  v.food.tick(v)
  assert.equal(v.food.foodLevel, 19)
  v.difficulty = 'peaceful'
  v.food.addExhaustion(4)
  v.food.tick(v)
  assert.equal(v.food.foodLevel, 19)
  v.food.addExhaustion(100)
  assert.equal(v.food.exhaustion, 40, '消耗度最多 40')
})

test('自然回血：满饥饿值有饱和度时每 10 tick 回 饱和度/6；≥ 18 时每 80 tick 回 1 点并扣 6 消耗度', () => {
  const v = player()
  v.health = 10
  v.food.saturation = 3
  for (let i = 0; i < 9; i++) v.food.tick(v)
  assert.equal(v.health, 10)
  v.food.tick(v)
  assert.equal(v.health, Math.fround(10 + Math.fround(3 / 6)), '第 10 tick 回 0.5')
  assert.equal(v.food.exhaustion, 3)
  // 饥饿值 18、没饱和度：80 tick 一次
  const w = player()
  w.health = 10
  w.food.foodLevel = 18
  w.food.saturation = 0
  for (let i = 0; i < 79; i++) w.food.tick(w)
  assert.equal(w.health, 10)
  w.food.tick(w)
  assert.equal(w.health, 11)
  assert.equal(w.food.exhaustion, 6)
  // 17：不回
  const u = player()
  u.health = 10
  u.food.foodLevel = 17
  u.food.saturation = 0
  for (let i = 0; i < 200; i++) u.food.tick(u)
  assert.equal(u.health, 10)
})

test('饿肚子：每 80 tick 掉 1 点；简单停在 10，普通停在 1，困难饿死', () => {
  for (const [difficulty, floor] of [['easy', 10], ['normal', 1], ['hard', 0]] as const) {
    const v = player()
    v.difficulty = difficulty
    v.food.foodLevel = 0
    v.food.saturation = 0
    let first = -1
    for (let i = 1; i <= 80 * 25; i++) {
      v.invulnerableTime = 0 // 只看饥饿本身
      const h = v.health
      v.food.tick(v)
      if (first < 0 && v.health < h) first = i
    }
    assert.equal(first, 80)
    assert.equal(v.health, floor, difficulty)
    assert.equal(v.dead, floor === 0)
    if (floor === 0) assert.equal(v.lastDamage, 'starve')
  }
})

test('受伤也加消耗度（岩浆 0.1，摔落 0）；创造模式不受伤、不加消耗度，但掉出世界照样死', () => {
  const v = player()
  v.hurt('lava', 4)
  assert.equal(v.food.exhaustion, Math.fround(0.1))
  v.invulnerableTime = 0
  v.hurt('fall', 3)
  assert.equal(v.food.exhaustion, Math.fround(0.1))
  const c = player()
  c.creative = true
  assert.equal(c.hurt('lava', 4), false)
  c.causeFallDamage(30, 1)
  assert.equal(c.health, 20)
  c.hurt('out_of_world', 40)
  assert.equal(c.dead, true)
})

test('吃东西：面包 +5 饥饿值 +6 饱和度，饱和度不超过饥饿值；吃饱了不能吃，金苹果总能吃', () => {
  const v = player()
  v.food.foodLevel = 10
  v.food.saturation = 0
  const bread = FOODS['minecraft:bread']
  assert.deepEqual([bread.nutrition, bread.saturation, bread.ticks], [5, 6, 32])
  assert.ok(v.canEat(bread))
  v.eat(bread)
  assert.equal(v.food.foodLevel, 15)
  assert.equal(v.food.saturation, 6)
  v.food.foodLevel = 3
  v.food.saturation = 0
  v.eat(FOODS['minecraft:cooked_beef'])
  assert.equal(v.food.foodLevel, 11)
  assert.equal(v.food.saturation, Math.fround(11), '牛排给 12.8 饱和度，但不能超过饥饿值 11')
  v.food.foodLevel = 20
  assert.equal(v.canEat(bread), false)
  assert.equal(v.canEat(FOODS['minecraft:golden_apple']), true)
  assert.equal(FOODS['minecraft:dried_kelp'].ticks, 16)
  assert.equal(FOODS['minecraft:mushroom_stew'].remainder, 'minecraft:bowl')
})

test('吃东西的效果：金苹果给生命恢复 II 和 4 点金心；腐肉 80% 给饥饿；蜂蜜瓶解毒', () => {
  const v = player()
  v.eat(FOODS['minecraft:golden_apple'])
  assert.deepEqual(v.effects.get('regeneration'), { amplifier: 1, duration: 100 })
  assert.equal(v.absorption, 4)
  const r = player()
  r.eat(FOODS['minecraft:rotten_flesh'], () => 0.81)
  assert.equal(r.effects.has('hunger'), false)
  r.eat(FOODS['minecraft:rotten_flesh'], () => 0.79)
  assert.deepEqual(r.effects.get('hunger'), { amplifier: 0, duration: 600 })
  r.addEffect('poison', 0, 100)
  r.eat(FOODS['minecraft:honey_bottle'])
  assert.equal(r.effects.has('poison'), false)
})

test('饥饿效果每 tick 加 0.005 × 等级的消耗度；饱和效果每 tick 加饥饿值和饱和度', () => {
  const v = player()
  v.addEffect('hunger', 2, 10)
  for (let i = 0; i < 10; i++) v.tickEffects()
  assert.ok(Math.abs(v.food.exhaustion - 0.15) < 1e-6)
  assert.equal(v.effects.size, 0)
  const s = player()
  s.food.foodLevel = 10
  s.food.saturation = 0
  s.addEffect('saturation', 0, 1)
  s.tickEffects()
  assert.equal(s.food.foodLevel, 11)
  assert.equal(s.food.saturation, 2)
  assert.ok(shouldApply('regeneration', 50, 0) && !shouldApply('regeneration', 49, 0) && shouldApply('regeneration', 25, 1))
})

test('FoodData 的初始值：饥饿值 20、饱和度 5', () => {
  const f = new FoodData()
  assert.deepEqual([f.foodLevel, f.saturation, f.exhaustion], [20, 5, 0])
})

// ---------------------------------------------------------------- 玩家：一整个 tick

function playerWorld(): LivingWorld {
  return flatWorld([])
}

test('玩家疾跑：地上每米 0.1 消耗度；走路 0；跳一下 0.05，疾跑跳 0.2', () => {
  const run = (o: Partial<MoveInput>, ticks: number) => {
    const p = new Player()
    p.pos = { x: 0.5, y: -60, z: 0.5 }
    p.onGround = true
    const v = player()
    let dist = 0
    for (let i = 0; i < ticks; i++) {
      livingTick(p, v, { ...still, ...o }, playerWorld())
      dist += Math.hypot(p.pos.x - p.prevPos.x, p.pos.z - p.prevPos.z)
    }
    return { v, dist }
  }
  const walk = run({ forward: 1 }, 100)
  assert.equal(walk.v.food.exhaustion, 0)
  const sprint = run({ forward: 1, sprint: true }, 100)
  // 每 tick 按厘米四舍五入、第一 tick 还没落地（不算），所以和 0.1 × 距离差一点点
  assert.ok(Math.abs(sprint.v.food.exhaustion / (0.1 * sprint.dist) - 1) < 0.02, `${sprint.v.food.exhaustion} vs ${sprint.dist}`)
  const jump = run({ jump: true }, 1)
  assert.equal(jump.v.food.exhaustion, Math.fround(0.05))
})

test('饥饿值 6 以下跑不起来', () => {
  const p = new Player()
  p.pos = { x: 0.5, y: -60, z: 0.5 }
  p.onGround = true
  const v = player()
  v.food.foodLevel = 6
  for (let i = 0; i < 20; i++) livingTick(p, v, { ...still, forward: 1, sprint: true, canSprint: v.food.foodLevel > 6 }, playerWorld())
  assert.equal(p.sprinting, false)
  v.food.foodLevel = 7
  livingTick(p, v, { ...still, forward: 1, sprint: true, canSprint: v.food.foodLevel > 6 }, playerWorld())
  assert.equal(p.sprinting, true)
})

test('潜行踩岩浆块不烫，不潜行每 10 tick 烫 1 点', () => {
  const magma = flatWorld([[0, -61, 0, 'minecraft:magma_block']])
  const p = new Player()
  p.pos = { x: 0.5, y: -60, z: 0.5 }
  p.onGround = true
  const v = player()
  for (let i = 0; i < 40; i++) livingTick(p, v, { ...still, sneak: true }, magma)
  assert.equal(v.health, 20)
  livingTick(p, v, still, magma)
  assert.equal(v.health, 19)
})

test('掉进水里不摔；落在干草块上 ×0.2；潜行落在黏液块上照摔', () => {
  const fall = (blocks: Case['blocks'], h: number, sneak = false) => {
    const p = new Player()
    p.pos = { x: 0.5, y: -60 + h, z: 0.5 }
    const v = player()
    v.naturalRegeneration = false // 不然摔完又慢慢回血了
    for (let i = 0; i < 80; i++) livingTick(p, v, { ...still, sneak }, flatWorld(blocks))
    return 20 - v.health
  }
  assert.equal(fall([], 10), 7)
  assert.equal(fall([[0, -61, 0, 'minecraft:hay_block']], 10), 2)
  assert.equal(fall([[0, -61, 0, 'minecraft:slime_block']], 10), 0)
  assert.equal(fall([[0, -61, 0, 'minecraft:slime_block']], 10, true), 7)
  assert.equal(fall([[0, -61, 0, 'minecraft:water']], 10), 0)
})

// ---------------------------------------------------------------- 存档

/** 最小的 NBT 写入（只为了造一个带玩家的 level.dat）：值用 [类型, 值] 标出 */
type Tag = ['byte' | 'short' | 'int' | 'float' | 'double' | 'string', number | string] | ['list', number, Tag[]] | ['compound', Record<string, Tag>]
const TYPE = { byte: 1, short: 2, int: 3, float: 5, double: 6, string: 8, list: 9, compound: 10 }
function nbt(t: Tag): number[] {
  const b = Buffer.alloc(8)
  const str = (s: string) => {
    const u = Buffer.from(s, 'utf8')
    return [u.length >> 8, u.length & 255, ...u]
  }
  switch (t[0]) {
    case 'byte':
      return [Number(t[1]) & 255]
    case 'short':
      b.writeInt16BE(Number(t[1]))
      return [...b.subarray(0, 2)]
    case 'int':
      b.writeInt32BE(Number(t[1]))
      return [...b.subarray(0, 4)]
    case 'float':
      b.writeFloatBE(Number(t[1]))
      return [...b.subarray(0, 4)]
    case 'double':
      b.writeDoubleBE(Number(t[1]))
      return [...b]
    case 'string':
      return str(String(t[1]))
    case 'list': {
      b.writeInt32BE(t[2].length)
      return [t[1], ...b.subarray(0, 4), ...t[2].flatMap(nbt)]
    }
    case 'compound':
      return [...Object.entries(t[1]).flatMap(([k, v]) => [TYPE[v[0]], ...str(k), ...nbt(v)]), 0]
  }
}

test('导入原版存档：level.dat 里玩家的生命值、饥饿、氧气、效果和难度', async () => {
  const { gzipSync } = await import('node:zlib')
  const { readLevelDat } = await import('../src/save/anvil')
  const { vanillaPlayer } = await import('../src/save/WorldSave')
  const d = (n: number): Tag => ['double', n]
  const player: Tag = ['compound', {
    Pos: ['list', 6, [d(1), d(70), d(2)]],
    Rotation: ['list', 5, [['float', 0], ['float', 0]]],
    Health: ['float', 13.5],
    AbsorptionAmount: ['float', 4],
    foodLevel: ['int', 7],
    foodSaturationLevel: ['float', 1.25],
    foodExhaustionLevel: ['float', 2.5],
    foodTickTimer: ['int', 30],
    Air: ['short', 120],
    Fire: ['short', -20],
    FallDistance: ['float', 0],
    active_effects: ['list', 10, [['compound', { id: ['string', 'minecraft:absorption'], amplifier: ['byte', 0], duration: ['int', 1500] }]]]
  }]
  const root: Tag = ['compound', { Data: ['compound', { Difficulty: ['byte', 3], DataVersion: ['int', 4189], Player: player }] }]
  const bytes = gzipSync(Buffer.from([10, 0, 0, ...nbt(root).slice(0)]))
  const info = await readLevelDat(new Uint8Array(bytes))
  assert.equal(info.difficulty, 3)
  const v = new Vitals()
  v.load(vanillaPlayer(info.player!).vitals!)
  assert.deepEqual([v.health, v.absorption, v.food.foodLevel, v.food.saturation, v.food.exhaustion, v.food.tickTimer, v.air, v.fireTicks], [13.5, 4, 7, 1.25, 2.5, 30, 120, -20])
  assert.deepEqual(v.effects.get('absorption'), { amplifier: 0, duration: 1500 })
})

test('存档往返：toJSON → load 一样', () => {
  const v = new Vitals()
  v.health = 7.5
  v.food.foodLevel = 3
  v.food.saturation = Math.fround(0.4)
  v.addEffect('regeneration', 1, 77)
  v.addEffect('absorption', 1, 900)
  v.air = 42
  const w = new Vitals()
  w.load(JSON.parse(JSON.stringify(v.toJSON())))
  assert.deepEqual(w.toJSON(), v.toJSON())
  assert.equal(w.absorption, 8)
})
