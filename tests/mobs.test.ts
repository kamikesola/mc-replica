/**
 * v11：动物。
 *
 * 区块生成时放的动物和原版逐只对照在 spawn.test.ts。这里是：
 *   身体：动物用的是玩家那一套（livingTick），拿 v10.4 原版猪的摔落数据再跑一遍，确认 AI 那一层没有改坏物理
 *   打：伤害公式、冷却、暴击、击退（数从原版 Player.attack 的字节码核对过）
 *   掉东西：原版战利品表（猪、牛、鸡、羊按颜色、着火掉熟肉、剪羊毛）
 *   寻路、存档、区块卸载再加载
 */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { collisionBoxes } from '../src/control/shapes'
import { attackDamage, attackStrength, weaponStats } from '../src/entity/combat'
import { EntityManager } from '../src/entity'
import { Mob, type MobWorld } from '../src/entity/mob'
import { findPath } from '../src/entity/path'
import { ENTITY_TYPES } from '../src/entity/types'
import { LootTables } from '../src/items/loot'
import { parseState } from '../src/terrain/blocks'
import { repoPath } from './loadDatapack'

const S = (s: string) => parseState(s.includes(':') ? s : `minecraft:${s}`)!
const AIR = S('air')
const GRASS = S('grass_block[snowy=false]')

/** 平地：y < 0 是草方块，再加上放的方块 */
function flat(extra: Record<string, number> = {}): MobWorld {
  const block = (x: number, y: number, z: number) => extra[`${x},${y},${z}`] ?? (y < 0 ? GRASS : AIR)
  return {
    block,
    shape: (x, y, z) => collisionBoxes(block(x, y, z)),
    minY: -64,
    player: null,
    setBlock: (x, y, z, s) => void (extra[`${x},${y},${z}`] = s),
    grass: { tall: S('short_grass'), dirt: S('dirt') },
    drop: () => {},
    random: () => 0.999, // 不触发任何随机行为
    adultNear: () => null
  }
}

// ---------------------------------------------------------------- 数据

test('原版数据：四种动物的大小、血量、速度（EntityType 的注册代码、服务端里召唤出来读的属性）', () => {
  const t = ENTITY_TYPES
  assert.deepEqual([t.pig.width, t.pig.height, t.pig.attributes!.max_health, t.pig.attributes!.movement_speed], [0.9, 0.9, 10, 0.25])
  assert.deepEqual([t.cow.width, t.cow.height, t.cow.eyeHeight, t.cow.attributes!.max_health], [0.9, 1.4, 1.3, 10])
  assert.deepEqual([t.sheep.height, t.sheep.attributes!.max_health], [1.3, 8])
  assert.deepEqual([t.chicken.width, t.chicken.height, t.chicken.attributes!.max_health], [0.4, 0.7, 4])
  assert.deepEqual(t.pig.food, ['minecraft:carrot', 'minecraft:potato', 'minecraft:beetroot'])
  assert.ok(t.chicken.food!.includes('minecraft:wheat_seeds'))
  // 没做的动物也要知道大小（区块生成时它们消耗随机数）
  assert.equal(t.horse.width, 1.3964844)
})

// ---------------------------------------------------------------- 身体

interface Row {
  health: number
  fallDistance: number
  y: number
  onGround: boolean
}
const DAMAGE = JSON.parse(readFileSync(repoPath('tests/fixtures/damage10.4.json'), 'utf8')) as { name: string; start: { x: number; y: number; z: number }; ticks: (Row | null)[] }[]

test('动物的身体：用 Mob 类重放 v10.4 原版猪从 10 格、23 格摔到草方块上，逐 tick 一样', () => {
  for (const name of ['从 10 格摔到草方块上', '从 23 格摔到草方块上']) {
    const c = DAMAGE.find((d) => d.name === name)!
    const m = new Mob('pig', c.start.x, c.start.y, c.start.z)
    m.vitals.maxHealth = 100
    m.vitals.health = c.ticks[0]!.health
    // fixture 是超平坦世界：草方块在 -61
    const world = { ...flat(), block: (_x: number, y: number) => (y <= -61 ? GRASS : AIR), shape: (_x: number, y: number) => collisionBoxes(y <= -61 ? GRASS : AIR) }
    for (let t = 1; t < c.ticks.length; t++) {
      m.tick(world)
      const want = c.ticks[t]!
      assert.equal(m.vitals.health, Math.fround(want.health), `${name} 第 ${t} tick 生命值`)
      assert.ok(Math.abs(m.pos.y - want.y) < 1e-9, `${name} 第 ${t} tick 高度`)
      assert.equal(m.body.onGround, want.onGround, `${name} 第 ${t} tick 在地上`)
    }
  }
})

test('鸡慢慢飘下来（往下掉时速度 ×0.6），摔不伤', () => {
  const chicken = new Mob('chicken', 0.5, 20, 0.5)
  const pig = new Mob('pig', 0.5, 20, 0.5)
  const w = flat()
  let t = 0
  while (!chicken.body.onGround && t < 400) {
    chicken.tick(w)
    if (!pig.body.onGround) pig.tick(w)
    t++
  }
  assert.ok(pig.body.onGround)
  assert.ok(t > 60, `鸡用了 ${t} tick 才落地`)
  assert.equal(chicken.vitals.health, 4)
  assert.ok(pig.vitals.health < 10)
})

// ---------------------------------------------------------------- 打

test('攻击：空手 1 点；钻石剑 7 点，冷却 12.5 tick；连点只有两成；跳劈 ×1.5；疾跑一击多一级击退', () => {
  const fist = weaponStats(undefined)
  assert.deepEqual([fist.damage, fist.speed], [1, 4])
  const sword = weaponStats('minecraft:diamond_sword')
  assert.equal(sword.damage, 7)
  assert.equal(sword.speed, 4 - 2.4000000953674316)
  const still = { falling: false, onGround: true, inWater: false, sprinting: false, blind: false }
  assert.ok(attackStrength(12, sword.speed) < 1, '剑的攻击速度其实是 1.5999999，12 tick 还差一点点（和原版一样）')
  assert.equal(attackDamage(7, attackStrength(13, sword.speed), still).damage, 7)
  // 刚打完马上再打：进度 0.5 / 12.5 = 0.04 → 7 × (0.2 + 0.04² × 0.8)
  const spam = attackDamage(7, attackStrength(0, sword.speed), still)
  assert.ok(Math.abs(spam.damage - 7 * (0.2 + 0.04 * 0.04 * 0.8)) < 1e-5)
  const crit = attackDamage(7, 1, { ...still, falling: true, onGround: false })
  assert.deepEqual([crit.damage, crit.crit], [10.5, true])
  const sprint = attackDamage(7, 1, { ...still, sprinting: true, falling: true, onGround: false })
  assert.deepEqual([sprint.crit, sprint.sprintKnockback], [false, true]) // 疾跑时不暴击
  assert.equal(weaponStats('minecraft:iron_axe').damage, 9)
})

test('被打：扣血、往远离玩家的方向击退（在地上竖直速度 = 原来的一半 + 0.4，最多 0.4），10 tick 内再打同样大的伤害不算', () => {
  const w = flat()
  const m = new Mob('pig', 0.5, 0, 0.5)
  m.tick(w)
  m.tick(w)
  assert.ok(m.body.onGround)
  assert.ok(m.hurtByPlayerAttack(1, { x: -2, z: 0.5 }, 0, 0))
  assert.equal(m.vitals.health, 9)
  assert.ok(m.body.velocity.x > 0.39 && Math.abs(m.body.velocity.z) < 1e-9, String(m.body.velocity.x))
  assert.ok(Math.abs(m.body.velocity.y - (-0.0784000015258789 / 2 + 0.4)) < 1e-9, '竖直速度 = 原来的一半 + 0.4') // 站着时竖直速度是 -0.0784
  m.tick(w)
  assert.equal(m.hurtByPlayerAttack(1, { x: -2, z: 0.5 }, 0, 0), false)
  for (let i = 0; i < 10; i++) m.tick(w)
  assert.ok(m.hurtByPlayerAttack(1, { x: -2, z: 0.5 }, 0, 0))
  assert.equal(m.vitals.health, 8)
})

test('挨打以后乱跑（100 tick 内），速度比平时快', () => {
  // 固定种子：以前用 Math.random，大约 1/6 的机会失败
  let seed = 7
  const w = { ...flat(), random: () => (seed = (seed * 48271) % 2147483647) / 2147483647 }
  const m = new Mob('cow', 0.5, 0, 0.5)
  for (let i = 0; i < 3; i++) m.tick(w)
  m.hurtByPlayerAttack(1, { x: 5, z: 0.5 }, 0, 0)
  const start = { ...m.pos }
  // 目标是随机挑的，可能跑一圈又回来，所以看跑得最远的时候
  let far = 0
  for (let i = 0; i < 60; i++) {
    m.tick(w)
    far = Math.max(far, Math.hypot(m.pos.x - start.x, m.pos.z - start.z))
  }
  assert.ok(far > 2, `牛跑开了（最远 ${far.toFixed(1)} 格）`)
})

test('拿着爱吃的东西：动物跟过来，离 2.5 格停下', () => {
  const m = new Mob('sheep', 9.5, 0, 0.5)
  const w: MobWorld = { ...flat(), random: () => 0.5, player: { x: 0.5, y: 0, z: 0.5, eyeY: 1.62, held: 'minecraft:wheat', alive: true } }
  for (let i = 0; i < 200; i++) m.tick(w)
  const d = Math.hypot(m.pos.x - 0.5, m.pos.z - 0.5)
  assert.ok(d < 3.6 && d > 1.5, `羊离玩家 ${d}`)
  // 拿着别的：不理
  const m2 = new Mob('sheep', 9.5, 0, 0.5)
  for (let i = 0; i < 200; i++) m2.tick({ ...w, player: { ...w.player!, held: 'minecraft:stone' } })
  assert.ok(Math.hypot(m2.pos.x - 0.5, m2.pos.z - 0.5) > 8.5)
})

// ---------------------------------------------------------------- 寻路

test('寻路：绕过墙、跳上一格、不走岩浆', () => {
  const extra: Record<string, number> = {}
  // 一堵墙 x = 3，z -3..3，两格高；墙后面一格高的台阶
  for (let z = -3; z <= 3; z++) for (let y = 0; y < 2; y++) extra[`3,${y},${z}`] = S('stone')
  extra['6,0,0'] = S('stone')
  const w = flat(extra)
  const path = findPath(w, { x: 0, y: 0, z: 0 }, { x: 6, y: 1, z: 0 }, 0.9)!
  assert.ok(path, '找到路了')
  const end = path[path.length - 1]
  assert.deepEqual([end.x, end.y, end.z], [6, 1, 0])
  assert.ok(path.every((n) => !(n.x === 3 && Math.abs(n.z) <= 3)), '没穿墙')
  // 岩浆挡在中间：绕过去
  const lava: Record<string, number> = {}
  for (let z = -2; z <= 2; z++) lava[`2,-1,${z}`] = S('lava')
  const p2 = findPath(flat(lava), { x: 0, y: 0, z: 0 }, { x: 4, y: 0, z: 0 }, 0.9)!
  assert.ok(p2.every((n) => !(n.x === 2 && Math.abs(n.z) <= 2)), '没踩岩浆')
})

// ---------------------------------------------------------------- 掉东西

const LOOT = repoPath('datapacks/vanilla/loot_table')
const skip = existsSync(`${LOOT}/entities/pig.json`) ? false : '没有 datapacks/vanilla/loot_table/entities，跳过（tools/vanilla/extract-assets.py 会拷）'
function tables(random: () => number) {
  const m = new Map<string, Record<string, unknown>>()
  const walk = (dir: string, prefix: string) => {
    for (const f of readdirSync(dir)) {
      const p = `${dir}/${f}`
      if (statSync(p).isDirectory()) walk(p, `${prefix}${f}/`)
      else m.set(`minecraft:${prefix}${f.replace('.json', '')}`, JSON.parse(readFileSync(p, 'utf8')))
    }
  }
  for (const d of ['entities', 'shearing']) if (existsSync(`${LOOT}/${d}`)) walk(`${LOOT}/${d}`, `${d}/`)
  return new LootTables(m, random)
}

test('战利品表：猪 1~3 块猪排（着火掉熟的），牛掉皮和牛肉，羊掉对应颜色的毛，剪过的羊不掉毛，剪羊毛 1~3 块', { skip }, () => {
  let seed = 7
  const t = tables(() => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000))
  const counts = new Set<number>()
  for (let i = 0; i < 200; i++) {
    const d = t.entityDrops('minecraft:entities/pig', { kind: 'pig', onFire: false })!
    assert.equal(d[0].item, 'minecraft:porkchop')
    counts.add(d[0].count)
  }
  assert.deepEqual([...counts].sort(), [1, 2, 3], '1、2、3 块都会出现（v10 的整数取法抽不到 3）')
  assert.equal(t.entityDrops('minecraft:entities/pig', { kind: 'pig', onFire: true })![0].item, 'minecraft:cooked_porkchop')
  const cow = t.entityDrops('minecraft:entities/cow', { kind: 'cow', onFire: false })!.map((s) => s.item)
  assert.ok(cow.includes('minecraft:beef'))
  const sheep = t.entityDrops('minecraft:entities/sheep', { kind: 'sheep', onFire: false, color: 'red', sheared: false })!.map((s) => s.item)
  assert.ok(sheep.includes('minecraft:red_wool') && sheep.includes('minecraft:mutton'))
  const shorn = t.entityDrops('minecraft:entities/sheep', { kind: 'sheep', onFire: false, color: 'red', sheared: true })!.map((s) => s.item)
  assert.ok(!shorn.some((i) => i.endsWith('_wool')))
  const n = new Set<number>()
  for (let i = 0; i < 100; i++) n.add(t.entityDrops('minecraft:shearing/sheep', { kind: 'sheep', onFire: false, color: 'black', sheared: false })![0].count)
  assert.deepEqual([...n].sort(), [1, 2, 3])
})

// ---------------------------------------------------------------- 羊吃草

test('羊吃草：脚下的草方块变泥土，剪过的毛长回来', () => {
  const extra: Record<string, number> = {}
  const w = { ...flat(extra), random: () => 0.0001 } // 一定会去吃
  const m = new Mob('sheep', 0.5, 0, 0.5)
  m.sheared = true
  for (let i = 0; i < 60; i++) m.tick(w)
  assert.equal(extra['0,-1,0'], S('dirt'))
  assert.equal(m.sheared, false)
})

// ---------------------------------------------------------------- 存档、区块

test('存档：toJSON → load 一样；区块卸载时动物存起来，回来时放回去', () => {
  const m = new Mob('sheep', 3.5, 0, 4.5, 123)
  m.color = 11
  m.sheared = true
  m.vitals.health = 5
  const back = Mob.load(JSON.parse(JSON.stringify(m.toJSON())))
  assert.deepEqual(back.toJSON(), m.toJSON())

  let ready = true
  const drops: unknown[] = []
  const em = new EntityManager({ ready: () => ready, world: () => flat(), addDrop: (e) => drops.push(e) })
  em.load(new Map())
  assert.ok(em.wantsSpawn(0, 0))
  em.onSpawns(0, 0, [
    { type: 'pig', x: 2.5, y: 0, z: 2.5, yaw: 10 },
    { type: 'rabbit', x: 5, y: 0, z: 5, yaw: 0 } // 还没做的：不放
  ])
  assert.equal(em.mobs.length, 1)
  assert.equal(em.wantsSpawn(0, 0), false)
  em.onSpawns(0, 0, [{ type: 'pig', x: 2.5, y: 0, z: 2.5, yaw: 10 }]) // 同一个区块不会放两次
  assert.equal(em.mobs.length, 1)
  ready = false
  em.tick()
  assert.equal(em.mobs.length, 0)
  assert.equal(em.save('0,0')!.length, 1)
  ready = true
  em.tick()
  assert.equal(em.mobs.length, 1)
  assert.deepEqual(em.dirtyKeys(), ['0,0'])
  // 读档：有记录的区块不再放
  const em2 = new EntityManager({ ready: () => true, world: () => flat(), addDrop: () => {} })
  em2.load(new Map([['0,0', em.save('0,0')!]]))
  assert.equal(em2.wantsSpawn(0, 0), false)
  em2.tick()
  assert.equal(em2.mobs.length, 1)
  assert.equal(em2.mobs[0].kind, 'pig')
})

test('死了：倒地 20 tick 后消失，掉东西', async () => {
  const drops: { stack: { item: string } }[] = []
  const em = new EntityManager({ ready: () => true, world: () => flat(), addDrop: (e) => drops.push(e as never) })
  em.load(new Map())
  const m = em.summon('chicken', 0.5, 0, 0.5)
  em.tick()
  m.vitals.hurt('player_attack', 10)
  em.tick()
  for (let i = 0; i < 25; i++) em.tick()
  assert.equal(em.mobs.length, 0)
  await new Promise((r) => setTimeout(r, 10))
  assert.ok(drops.some((d) => d.stack.item === 'minecraft:chicken'))
})
