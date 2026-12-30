/**
 * v30：僵尸猪灵、凋灵骷髅、岩浆怪、恶魂。
 *
 * 和原版逐个对照（tools/vanilla/make-nether-fixture.py 让原版服务端跑出来的 tests/fixtures/nether30.json）。
 * 随机数两边换成同一条“纸带”，见 monsters27.test.ts。
 */
import { pickBall } from '../src/control/projectiles'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { EMPTY, type Vec3 } from '../src/control/physics'
import { collisionBoxes } from '../src/control/shapes'
import { EntityManager, heldDrop } from '../src/entity'
import { createMob, loadMob } from '../src/entity/bestiary'
import { lineOfSight } from '../src/entity/clip'
import { Ghast } from '../src/entity/ghast'
import type { Mob, MobPlayer, MobWorld } from '../src/entity/mob'
import { type HostileWorld, mobTarget, type Monster, withinCall } from '../src/entity/monster'
import { freeRule, type NaturalWorld, SpawnField, spawnMonsters, walks } from '../src/entity/natural'
import { ZombifiedPiglin } from '../src/entity/piglin'
import { MagmaCube, makeSlime, Slime } from '../src/entity/slime'
import { positionOk, validSpawnOn } from '../src/entity/spawn'
import { spawnerTick } from '../src/entity/spawner'
import { ThrownItem, type ThrownWorld } from '../src/entity/thrown'
import { ENTITY_TYPES, HOLDING, type MonsterKind } from '../src/entity/types'
import type { SpawnerEntity } from '../src/items/containers'
import { BlockType, FLUID_KIND, FluidKind, parseState } from '../src/terrain/blocks'
import { portalSpawn } from '../src/terrain/portal'
import { repoPath } from './loadDatapack'

type Case = { in: string[]; out: string[] }
const F = JSON.parse(readFileSync(process.env.F30 ?? repoPath('tests/fixtures/nether30.json'), 'utf8')) as Record<'stats' | 'cube' | 'ghast' | 'float' | 'anger' | 'gang' | 'ball' | 'gate' | 'field' | 'strike' | 'slash' | 'held', Record<string, Case>> & { rule: string[][] }

const near = (a: number, b: number, eps: number, what: string) => assert.ok(a === b || Math.abs(a - b) <= eps, `${what}：${a}，原版 ${b}`)
const nums = (s: string) => s.split(',').map(Number)
const S = (s: string) => parseState(`minecraft:${s.replace('minecraft:', '').replaceAll('&', ',')}`)!
const rows = (s: string) => s.split(';').filter(Boolean)
const turn = (a: number, b: number) => Math.abs(((((a - b + 180) % 360) + 360) % 360) - 180)

/** 循环着用的随机数 */
function tape(s: string): () => number {
  const v = nums(s)
  let i = 0
  return () => v[i++ % v.length]
}

/** 原版的超平坦：y = -61 是草方块，下面两层泥土、一层基岩 */
function flat(blocks: string, random: () => number, player: MobPlayer | null = null, hostile: Partial<HostileWorld> = {}) {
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
  const thrown: ThrownItem[] = []
  const hits: number[] = []
  const world: MobWorld & { hostile: HostileWorld } = {
    block,
    shape,
    minY: -64,
    player,
    setBlock: (x, y, z, s) => void set.set(`${x},${y},${z}`, s),
    grass: { tall: 0, dirt: 0 },
    drop: () => {},
    random,
    adultNear: () => null,
    hostile: {
      difficulty: 'normal',
      skyDarken: 0,
      isDay: false,
      light: () => ({ sky: 0, block: 0 }),
      lineOfSight: (a: Vec3, b: Vec3) => lineOfSight(shape, a, b),
      attackPlayer: (_m, d) => (hits.push(d), true),
      ignitePlayer: () => {},
      shoot: () => {},
      explode: () => {},
      throwItem: (t) => void thrown.push(t),
      ...hostile
    }
  }
  return { world, set, thrown, hits, block, shape }
}
const stand = (s: string, more: Partial<MobPlayer> = {}): MobPlayer => {
  const [x, y, z] = nums(s)
  return { held: null, alive: true, targetable: true, width: 0.6, height: 1.8, x, y, z, eyeY: y + 1.62, ...more }
}
const spawnAt = <T extends Monster>(kind: MonsterKind, s: string): T => {
  const [x, y, z, yaw = 0] = nums(s)
  return createMob(kind, x, y, z, yaw) as T
}

/** 一直盯着：原版那边没跑找目标的 AI，所以不会跟丢 */
const chase = (m: Monster) => Object.assign(m, { hasTarget: true, unseen: 0 })

// ---------------------------------------------------------------- 和原版对照

test('四种怪的血、护甲、攻击、速度、多远发现人、经验、大小、手里的东西', () => {
  for (const [kind, c] of Object.entries(F.stats)) {
    const m = spawnAt<Monster>(kind as MonsterKind, '0,0,0')
    if (m instanceof Slime) m.setSize(2)
    const hits: number[] = []
    const { world } = flat('-', () => 0.5, stand('0,0,0'), { attackPlayer: (_m, d) => (hits.push(d), true) })
    const w = m as unknown as { doHurtTarget(a: MobWorld, b: HostileWorld): void; sting: number; followRange(): number }
    if (!(m instanceof Slime)) w.doHurtTarget(world, world.hostile)
    const attack = kind === 'ghast' ? -1 : m instanceof Slime ? w.sting : hits[0] - ({ zombified_piglin: 3, wither_skeleton: 4 } as Record<string, number>)[kind]
    const b = m.body.body
    const got = [m.vitals.maxHealth, m.vitals.armor, attack, m.movementSpeed, w.followRange(), m.xpReward(), b.width, b.height, b.eye]
    nums(c.out[0]).forEach((v, i) => {
      // 原版刷出来时跟踪距离会随机多一点点（随机加成），只比前四位
      near(got[i], v, i === 4 ? v * 0.2 : 1e-6, `${kind} 第 ${i} 项`)
    })
    assert.equal((HOLDING[m.kind] ?? '-').replace('minecraft:', ''), c.out[1], kind)
    assert.ok(m.vitals.fireImmune, kind)
  }
})

test('岩浆怪怎么跳：每一 tick 的位置、朝向、压扁多少，摔不摔得疼', () => {
  let steps = 0
  for (const [name, c] of Object.entries(F.cube)) {
    const [size, at, t, ticks, player, blocks] = c.in
    const { world } = flat(blocks, tape(t), player === '-' ? null : stand(player))
    const s = spawnAt<MagmaCube>('magma_cube', at)
    s.setSize(Number(size))
    s.heading = s.yaw
    const path = rows(c.out[1])
    for (let i = 0; i < Number(ticks); i++) {
      if (world.player) chase(s)
      s.tick(world)
      const [x, y, z, yaw, squish] = nums(path[i])
      // 踩到玩家头上以后，朝哪边只差一点点就会反过来，后面的不比了
      if (world.player && Math.hypot(world.player.x - x, world.player.z - z) < 1.2) break
      const eps = 5e-4 * (1 + i / 20) // 原版的 sin、cos 查表，走得越久差得越多
      near(s.pos.x, x, eps, `${name} 第 ${i} tick x`)
      near(s.pos.y, y, eps, `${name} 第 ${i} tick y`)
      near(s.pos.z, z, eps, `${name} 第 ${i} tick z`)
      assert.ok(turn(s.yaw, yaw) < 0.02 * (1 + i / 20), `${name} 第 ${i} tick 朝向 ${s.yaw}，原版 ${yaw}`)
      near(s.squish, squish, 1e-5, `${name} 第 ${i} tick 压扁`)
      steps++
    }
    if (!world.player) near(s.vitals.health, Number(c.out[0]), 1e-6, `${name} 的血`)
  }
  assert.ok(steps > 5000, `${steps}`)
})

test('恶魂：飘到哪、什么时候睁眼、火球从哪吐往哪飞', () => {
  let balls = 0
  for (const [name, c] of Object.entries(F.ghast)) {
    const [at, player, t, ticks, blocks] = c.in
    const { world, thrown } = flat(blocks, tape(t), player === '-' ? null : stand(player))
    const g = spawnAt<Ghast>('ghast', at)
    const path = rows(c.out[0])
    for (let i = 0; i < Number(ticks); i++) {
      if (world.player) chase(g)
      g.tick(world)
      const [me, ...shot] = path[i].split('!')
      const [x, y, z, yaw, open] = nums(me)
      // 飘出 100 格就跟丢了；原版那边没跑找目标的 AI
      if (world.player && Math.hypot(world.player.x - x, world.player.y - y, world.player.z - z) > 98) break
      near(g.pos.x, x, 1e-4, `${name} 第 ${i} tick x`)
      near(g.pos.y, y, 1e-4, `${name} 第 ${i} tick y`)
      near(g.pos.z, z, 1e-4, `${name} 第 ${i} tick z`)
      assert.ok(turn(g.yaw, yaw) < 0.02, `${name} 第 ${i} tick 朝向 ${g.yaw}，原版 ${yaw}`)
      assert.equal(g.charging, open === 1, `${name} 第 ${i} tick 睁眼`)
      assert.equal(thrown.length, shot.length, `${name} 第 ${i} tick 吐了几颗`)
      shot.forEach((s, k) => {
        const v = [...nums(s.split('/')[0]), ...nums(s.split('/')[1])]
        const b = thrown[k]
        ;[b.pos.x, b.pos.y, b.pos.z, b.velocity.x, b.velocity.y, b.velocity.z].forEach((n, j) => near(n, v[j], 1e-3, `${name} 第 ${i} tick 火球 ${j}`))
        balls++
      })
      thrown.length = 0
    }
  }
  assert.ok(balls > 10, `${balls}`)
})

test('恶魂挑下一个地方、路上放不放得下', () => {
  let stopped = 0
  for (const [name, c] of Object.entries(F.float)) {
    const [at, t, n, blocks] = c.in
    const { world } = flat(blocks, tape(t))
    const g = spawnAt<Ghast>('ghast', at)
    rows(c.out[0]).forEach((row, i) => {
      g.wander(world.random)
      g.steer(world)
      const [v, w] = row.split('/')
      const { x, y, z } = g.body.velocity
      nums(v).forEach((q, k) => near([x, y, z][k], q, 1e-5, `${name} 第 ${i} 次速度 ${k}`))
      if (w === '-') {
        assert.equal(g.wanted, null, `${name} 第 ${i} 次`)
        stopped++
      } else nums(w).forEach((q, k) => near([g.wanted!.x, g.wanted!.y, g.wanted!.z][k], q, 1e-4, `${name} 第 ${i} 次去哪 ${k}`))
    })
    assert.equal(rows(c.out[0]).length, Number(n))
  }
  assert.ok(stopped > 2, `${stopped}`)
})

test('僵尸猪灵记仇多久、多久喊一次、走多快', () => {
  let calm = 0
  for (const [name, c] of Object.entries(F.anger)) {
    const [player, t, hold, total, baby, blocks] = c.in
    const { world } = flat(blocks, tape(t), stand(player))
    const z = spawnAt<ZombifiedPiglin>('zombified_piglin', '8.5,-60,8.5')
    if (baby === '1') z.age = -1
    z.provoke(world.random)
    const path = rows(c.out[0])
    for (let i = 0; i < Number(total); i++) {
      if (i === Number(hold)) z.hasTarget = false
      z.resent(world, world.hostile)
      const [anger, alert, speed] = nums(path[i])
      assert.equal(z.anger, anger, `${name} 第 ${i} tick 记仇`)
      assert.equal((z as unknown as { alertIn: number }).alertIn, alert, `${name} 第 ${i} tick 喊人`)
      // 原版这个 tick 的速度是减仇恨之前定的，消气的那一 tick 还快着
      if (anger > 0 && i > 0) near(z.movementSpeed, speed, 1e-6, `${name} 第 ${i} tick 速度`)
      if (!anger) calm++
    }
  }
  assert.ok(calm > 100)
})

test('打了一只僵尸猪灵，附近哪些跟着上', () => {
  let joined = 0
  let ignored = 0
  for (const [name, c] of Object.entries(F.gang)) {
    const mobs = ['8.5,-60,8.5', ...c.in[0].split(';')].map((s) => spawnAt<ZombifiedPiglin>('zombified_piglin', s))
    const { world } = flat('-', () => 0.5, stand('10.5,-60,8.5'), { friends: (m, r) => friendsOf(mobs, m, r) })
    // 让它知道在哪个世界里（挨打在 tick 外面）
    ;(mobs[0] as unknown as { world: MobWorld }).world = world
    mobs[0].hurtBy('player_attack', 1, { byPlayer: true })
    assert.equal(mobs.map((m) => (m.hasTarget ? '1' : '0')).join(''), c.out[0], name)
    for (const m of mobs.slice(1)) m.hasTarget ? joined++ : ignored++
  }
  assert.ok(joined > 5 && ignored > 5, `${joined} ${ignored}`)
})

test('大火球怎么飞、打回去、撞墙、进水', () => {
  let hit = 0
  for (const [name, c] of Object.entries(F.ball)) {
    const [at, dir, back, look, ticks, blocks] = c.in
    const { shape, block } = flat(blocks, () => 0.5)
    const [x, y, z] = nums(at)
    const t = new ThrownItem('fireball', x, y, z, null)
    const d = nums(dir)
    const l = Math.hypot(d[0], d[1], d[2])
    t.velocity = { x: (d[0] / l) * 0.1, y: (d[1] / l) * 0.1, z: (d[2] / l) * 0.1 }
    let landed = false
    const w: ThrownWorld = { shape, inWater: (a, b, e) => FLUID_KIND[block(Math.floor(a), Math.floor(b), Math.floor(e))] === FluidKind.water, targets: () => [], onHit: () => (landed = true) }
    const path = rows(c.out[1])
    path.forEach((row, i) => {
      if (i === Number(back)) {
        const [yaw, pitch] = nums(look).map((a) => (a * Math.PI) / 180)
        t.deflect({ x: -Math.sin(yaw) * Math.cos(pitch), y: -Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) }, null)
      }
      t.tick(w)
      const v = nums(row)
      const p = [t.pos.x, t.pos.y, t.pos.z, t.velocity.x, t.velocity.y, t.velocity.z]
      // 打回去的方向原版查的是 sin 表，差一点点
      p.forEach((q, k) => near(q, v[k], i >= Number(back) && Number(back) >= 0 ? 3e-2 : 1e-4, `${name} 第 ${i} tick ${k}`))
    })
    assert.equal(landed, c.out[0] === 'true', name)
    if (landed) hit++
    else assert.equal(path.length, Number(ticks))
  }
  assert.ok(hit >= 3)
})

test('传送门里走出来的：多大概率、放在哪一格、什么地面不行', () => {
  let out = 0
  for (const [name, c] of Object.entries(F.gate)) {
    const [difficulty, t, at, blocks] = c.in
    const { block } = flat(blocks, () => 0.5)
    const r = tape(t)
    const [x, y, z] = nums(at)
    const got = portalSpawn({ get: block }, x, y, z, ['peaceful', 'easy', 'normal', 'hard'].indexOf(difficulty), (n) => Math.floor(r() * n), (s) => validSpawnOn(s, 'zombified_piglin'))
    if (!c.out[0]) assert.equal(got, null, name)
    else {
      const [a, b, e, wait] = nums(c.out[0])
      assert.deepEqual([got![0] + 0.5, got![1], got![2] + 0.5], [a, b, e], name)
      assert.equal(wait, 300)
      out++
    }
  }
  assert.ok(out >= 4 && out < Object.keys(F.gate).length - 3, `${out}`)
})

test('脚下、脚的位置是什么方块能刷：四种怪，自己刷和刷怪笼', () => {
  let yes = 0
  for (const [key, bits] of F.rule) {
    const [kind, difficulty, below, feet, t] = key.split(' ')
    const type = ENTITY_TYPES[kind]
    const get = (_x: number, y: number) => (y === -51 ? S(below) : y === -50 ? S(feet) : BlockType.air)
    const stands = positionOk({ state: get }, type, kind, 8, -50, 8)
    assert.equal(stands ? '1' : '0', bits[0], `${key} 站得下`)
    if (kind === 'wither_skeleton') continue // 看亮度，单独测
    const free = freeRule(type.rule.kind, S(below), tape(t))!
    // 恶魂自己刷的时候原版还查一次脚下能不能站，我们在 positionOk 里查过了
    const own = free && difficulty !== 'peaceful' && (kind !== 'ghast' || validSpawnOn(S(below), kind))
    assert.equal(own ? '1' : '0', bits[1], `${key} 自己刷`)
    assert.equal(free && difficulty !== 'peaceful' ? '1' : '0', bits[2], `${key} 刷怪笼`)
    yes += Number(bits[1])
  }
  assert.ok(yes > 20)
})

test('刷得密不密：点电荷', () => {
  for (const [name, c] of Object.entries(F.field)) {
    const f = new SpawnField()
    for (const p of c.in[0].split(';')) {
      const [x, y, z, q] = nums(p)
      f.add(x, y, z, q)
    }
    const [x, y, z, q] = nums(c.in[1])
    const want = Number(c.out[0])
    const got = f.at(x, y, z, q)
    if (Number.isFinite(want)) near(got, want, 1e-12, name)
    else assert.equal(got, want, name)
  }
})

test('猪被雷劈：变成僵尸猪灵，大小不变、不会自己消失；和平模式只是挨雷', () => {
  for (const [name, c] of Object.entries(F.strike)) {
    const [difficulty, baby] = c.in
    const [pig, z] = c.out[0].split(';')
    if (difficulty === 'peaceful') {
      assert.equal(z, undefined)
      const m = createMob('pig', 0, 0, 0)
      m.thunderHit()
      near(m.vitals.health, nums(pig.split(',')[1])[0], 1e-6, name)
      continue
    }
    const em = new EntityManager({ ready: () => true, world: () => flat('-', () => 0.5).world, addDrop: () => {} })
    const m = em.summon('pig', 8.5, -60, 8.5, 90)
    if (baby === '1') {
      m.age = -24000
      m.syncBody()
    }
    const o = em.convert(m, 'zombified_piglin')
    const [x, y, zz, yaw, health, small, kept, held] = z.split(',')
    assert.deepEqual([o.pos.x, o.pos.y, o.pos.z, o.yaw], [x, y, zz, yaw].map(Number), name)
    assert.equal(o.vitals.health, Number(health))
    assert.equal(String(o.isBaby), small)
    assert.equal(String(o.persistent), kept)
    assert.equal(held, 'golden_sword')
    assert.deepEqual(em.mobs, [o])
    assert.ok(loadMob(JSON.parse(JSON.stringify(o.toJSON()))).persistent)
  }
})

test('手里拿着剑打一下多疼，凋灵骷髅还让人凋零 10 秒', () => {
  for (const [kind, c] of Object.entries(F.slash)) {
    const hits: number[] = []
    const fx: string[] = []
    const { world } = flat('-', () => 0.5, stand('9.5,-60,8.5'), { attackPlayer: (_m, d) => (hits.push(d), true), afflict: (id, a, n) => void fx.push(`${id},${a},${n}`) })
    const m = spawnAt<Monster>(kind as MonsterKind, '8.5,-60,8.5')
    ;(m as unknown as { doHurtTarget(a: MobWorld, b: HostileWorld): void }).doHurtTarget(world, world.hostile)
    assert.deepEqual(hits, [Number(c.out[0])], kind)
    assert.equal(fx.join('&'), c.out[1] ?? '', kind)
  }
})

test('手里的东西掉不掉、剩多少耐久', () => {
  let n = 0
  for (const [name, c] of Object.entries(F.held)) {
    const [kind, looting, t] = c.in
    const st = heldDrop({ kind: kind as MonsterKind, killedByPlayer: true, hitWith: { weapon: { item: 'minecraft:diamond_sword', count: 1, ench: { 'minecraft:looting': Number(looting) } }, melee: true } }, tape(t))
    assert.equal(st ? `${st.item.replace('minecraft:', '')},${st.damage}` : '', c.out[0], name)
    if (st) n++
    assert.equal(heldDrop({ kind: kind as MonsterKind, killedByPlayer: false, hitWith: null }, () => 0), null)
  }
  assert.ok(n > 4)
})

// ---------------------------------------------------------------- 自己刷、刷怪笼、存档、mod

const NETHER = { ambient: 0.1, spawnLight: { block: 15, level: 7 }, light: () => ({ sky: 0, block: 0 }), lineOfSight: () => true, attackPlayer: () => true, ignitePlayer: () => {}, shoot: () => {}, explode: () => {}, difficulty: 'normal', skyDarken: 0, isDay: false } as HostileWorld
/** 一大片下界岩上刷 n tick；只有这一种怪 */
function swarm(type: string, more: Partial<NaturalWorld> = {}, n = 300, floor = 'netherrack') {
  const mobs: Mob[] = []
  const batches: number[] = []
  const w: NaturalWorld = {
    hostile: NETHER,
    difficulty: 'normal',
    minY: 0,
    state: (_x, y) => (y < 60 ? S(floor) : BlockType.air),
    surface: () => 60,
    monsters: () => [{ type: `minecraft:${type}`, weight: 1, minCount: 4, maxCount: 4 }],
    chunks: () => Array.from({ length: 289 }, (_, i) => [(i % 17) - 8, Math.floor(i / 17) - 8] as [number, number]),
    players: [{ x: 0, y: 60, z: 0 }],
    spawn: { x: 9999, z: 0 },
    mobs,
    random: Math.random,
    ...more
  }
  for (let i = 0; i < n; i++) batches.push(spawnMonsters(w).length)
  return { mobs, batches, w }
}

test('下界自己刷：猪灵成群、有小的，恶魂少、岩浆怪有大有小；亮的地方猪灵也不刷；疣块上不刷', () => {
  const pigs = swarm('zombified_piglin', {}, 800).mobs
  assert.ok(pigs.length >= 45 && pigs.length <= 120, `${pigs.length}`)
  assert.ok(pigs.every((m) => m instanceof ZombifiedPiglin && !m.angry))
  // 一只刷了又没过多久就满了，所以多刷几轮看小的占多少
  let small = 0
  let all = 0
  for (let i = 0; i < 12; i++) for (const m of swarm('zombified_piglin').mobs) (all++, m.isBaby && small++)
  assert.ok(small / all > 0.01 && small / all < 0.12, `${small} / ${all}`)
  const cubes = swarm('magma_cube').mobs as MagmaCube[]
  assert.deepEqual([...new Set(cubes.map((c) => c.size))].sort(), [1, 2, 4])
  assert.ok(cubes.every((c) => c instanceof MagmaCube && c.vitals.armor === c.size * 3))
  // 恶魂二十分之一的机会，每个区块一次最多一只
  const some = (k: string) => Array.from({ length: 10 }, () => swarm(k, {}, 40).mobs.length).reduce((a, b) => a + b)
  assert.ok(some('ghast') < some('zombified_piglin'))
  // 光：走路的怪不想待在亮处，不走路的不管
  const bright = { hostile: { ...NETHER, light: () => ({ sky: 0, block: 13 }) } }
  assert.equal(swarm('zombified_piglin', bright).mobs.length, 0)
  assert.equal(swarm('wither_skeleton', bright).mobs.length, 0)
  assert.ok(swarm('magma_cube', bright).mobs.length > 0)
  // 凋灵骷髅看亮度：8 就不行了，猪灵可以
  const dim = { hostile: { ...NETHER, light: () => ({ sky: 0, block: 8 }) } }
  assert.equal(swarm('wither_skeleton', dim).mobs.length, 0)
  assert.ok(swarm('zombified_piglin', dim).mobs.length > 0)
  assert.equal(swarm('zombified_piglin', {}, 300, 'nether_wart_block').mobs.length, 0)
  assert.equal(swarm('zombified_piglin', { difficulty: 'peaceful' }).mobs.length, 0)
  assert.deepEqual((['zombified_piglin', 'wither_skeleton', 'magma_cube', 'ghast', 'slime', 'zombie'] as const).map(walks), [true, true, false, false, false, true])
})

test('灵魂沙峡谷刷得稀：每只都要付“电费”；不会消失的不占名额', () => {
  const cost = { charge: 0.7, energy_budget: 0.15 }
  const free = swarm('magma_cube', {}, 800).mobs
  const { mobs } = swarm('magma_cube', { cost: () => cost }, 800)
  assert.ok(mobs.length > 2 && mobs.length < free.length * 0.85, `${mobs.length} / ${free.length}`)
  // 第一只之外，每一只放下的时候都没超预算
  const f = new SpawnField()
  for (const m of mobs) {
    const [x, y, z] = [Math.floor(m.pos.x), Math.floor(m.pos.y), Math.floor(m.pos.z)]
    assert.ok(f.at(x, y, z, 0.7) <= 0.15)
    f.add(x, y, z, 0.7)
  }
  // 名字对得上才收费
  assert.ok(swarm('magma_cube', { cost: (_x, _y, _z, t) => (t === 'ghast' ? cost : undefined) }, 800).mobs.length > mobs.length)
  const kept = Array.from({ length: 80 }, () => Object.assign(createMob('zombified_piglin', 500, 60, 500), { kept: true }))
  assert.ok(swarm('magma_cube', { mobs: kept }).batches.some((n) => n > 0))
})

test('刷怪笼刷这四种：不看走不走路、脚下是什么', () => {
  for (const kind of ['zombified_piglin', 'wither_skeleton', 'magma_cube', 'ghast'] as const) {
    const be = { kind: 'spawner', mob: `minecraft:${kind}`, delay: 0 } as unknown as SpawnerEntity
    const mobs: Mob[] = []
    const w = { hostile: NETHER, difficulty: 'normal' as const, state: () => BlockType.air, player: { x: 5, y: 60, z: 5, width: 0.6, height: 1.8 }, mobs, random: Math.random }
    for (let i = 0; i < 4000 && !mobs.length; i++) spawnerTick(w, 0, 60, 0, Object.assign(be, { delay: 0 }))
    assert.ok(mobs.length > 0 && mobs.every((m) => m.kind === kind), kind)
  }
})

test('岩浆怪分裂出来的还是岩浆怪；史莱姆不受影响', () => {
  const big = makeSlime(4, 0, 0, 0, 0, 'magma_cube')
  const kids = big.offspring(Math.random)
  assert.ok(kids.length >= 2 && kids.every((k) => k instanceof MagmaCube && k.size === 2 && k.vitals.health === 4 && k.vitals.armor === 6))
  assert.ok(!(makeSlime(2, 0, 0, 0, 0) instanceof MagmaCube))
  const back = loadMob(JSON.parse(JSON.stringify(big.toJSON()))) as MagmaCube
  assert.ok(back instanceof MagmaCube && back.size === 4 && back.body.jumpExtra > 0.39 && back.vitals.armor === 12)
  // 最小的史莱姆碰了不疼，最小的岩浆怪疼
  for (const [kind, hurts] of [['slime', false], ['magma_cube', true]] as const) {
    const { world, hits } = flat('-', () => 0.5, stand('0.5,-60,0.5'))
    makeSlime(1, 0.6, -60, 0.6, 0, kind).tick(world)
    assert.deepEqual(hits, hurts ? [3] : [])
  }
})

test('僵尸猪灵：没惹它不理人；惹了追到底；人死了就算了；存档记得还在生气', () => {
  const p = stand('4.5,-60,8.5')
  const { world, hits } = flat('-', Math.random, p)
  const z = spawnAt<ZombifiedPiglin>('zombified_piglin', '8.5,-60,8.5')
  for (let i = 0; i < 200; i++) z.tick(world)
  assert.ok(!z.hasTarget && !hits.length && !z.killedByPlayer)
  z.hurtBy('player_attack', 1, { byPlayer: true })
  for (let i = 0; i < 200; i++) z.tick(world)
  assert.ok(hits.length > 3 && hits.every((h) => h === 8))
  assert.ok(z.angry && z.killedByPlayer) // 生气的时候怎么死都算玩家的
  const back = loadMob(JSON.parse(JSON.stringify(z.toJSON()))) as ZombifiedPiglin
  assert.equal(back.anger, z.anger)
  for (let i = 0; i < 60 && !back.hasTarget; i++) back.tick(world)
  assert.ok(back.hasTarget)
  p.alive = false
  z.tick(world)
  assert.ok(!z.angry && !z.hasTarget)
  // 创造模式打它，它不还手，也不喊人
  const q = spawnAt<ZombifiedPiglin>('zombified_piglin', '8.5,-60,8.5')
  const w2 = flat('-', Math.random, stand('4.5,-60,8.5', { targetable: false })).world
  q.hurtBy('player_attack', 1, { byPlayer: true })
  for (let i = 0; i < 20; i++) q.tick(w2)
  assert.ok(!q.angry && !q.hasTarget)
})

test('恶魂只找高低差 4 格以内的；火球：打回去算玩家的、不撞自己人的火球、飞出去就没了', () => {
  const find = (dy: number) => {
    const { world } = flat('-', Math.random, stand(`30,${-30 + dy},8.5`))
    const g = spawnAt<Ghast>('ghast', '8.5,-30,8.5')
    for (let i = 0; i < 60 && !g.hasTarget; i++) {
      g.body.pos = { x: 8.5, y: -30, z: 8.5 }
      g.body.velocity = { x: 0, y: 0, z: 0 }
      g.tick(world)
    }
    return g.hasTarget
  }
  assert.deepEqual([0, 3.9, -3.9, 4.5, -4.5].map(find), [true, true, true, false, false])
  const g = spawnAt<Ghast>('ghast', '0,0,0')
  assert.equal(g.hurtBy('fireball', 6, { by: '恶魂' }), false)
  assert.ok(g.hurtBy('fireball', 6, { byPlayer: true }) && g.dead && g.killedByPlayer && g.vitals.fireImmune)
  const t = new ThrownItem('fireball', 0, 0, 0, null)
  const me = { pos: { x: 0, y: 0, z: 0 }, width: 0.6, height: 1.8 }
  t.deflect({ x: 0, y: 0, z: 5 }, me)
  assert.deepEqual([t.owner, t.velocity], [me, { x: 0, y: 0, z: 1 }])
  let asked: ThrownItem | undefined
  t.tick({ shape: () => EMPTY, inWater: () => false, targets: (q) => ((asked = q), []), onHit: () => {} })
  assert.equal(asked, t)
  let ready = true
  const em = new EntityManager({ ready: () => ready, world: () => flat('-', () => 0.5).world, addDrop: () => {}, thrownWorld: () => ({ shape: () => EMPTY, inWater: () => false, targets: () => [], onHit: () => {} }) })
  em.thrown.push(t)
  em.tick()
  assert.equal(em.thrown.length, 1)
  // 准星不用很准：放宽 1 格
  assert.ok(pickBall(em.thrown, { x: 1.2, y: 0.5, z: -5 }, { x: 0, y: 0, z: 1 }, 20))
  assert.equal(pickBall(em.thrown, { x: 1.8, y: 0.5, z: -5 }, { x: 0, y: 0, z: 1 }, 20), null)
  assert.equal(pickBall(em.thrown, { x: 0, y: 0.5, z: -5 }, { x: 0, y: 0, z: 1 }, 3), null)
  ready = false
  em.tick()
  assert.equal(em.thrown.length, 0)
})

test('细处：恶魂的头、岩浆里的阻力、一次一只；凋灵骷髅跑多快、不怕凋零；记多久；火球碰到怪', () => {
  // 想去的地方超过 60 格就换一个；头每 tick 最多转 10°
  const g = spawnAt<Ghast>('ghast', '0,0,0')
  const far = (g.wanted = { x: 61, y: 0, z: 0 })
  g.wander(() => 0.5)
  assert.notEqual(g.wanted, far)
  const w = flat('-', () => 0.5, stand('0,-30,-20')).world
  const g2 = spawnAt<Ghast>('ghast', '0,-30,0,0')
  Object.assign(chase(g2), { headYaw: 0 }).tick(w)
  assert.equal(Math.round(turn(g2.headYaw, 0)), 10)
  // 岩浆里 × 0.5
  const lava: string[] = []
  for (let x = -5; x < 6; x++) for (let y = -45; y < -34; y++) for (let z = -5; z < 6; z++) lava.push(`${x},${y},${z},lava`)
  const g3 = spawnAt<Ghast>('ghast', '0.5,-42,0.5')
  Object.assign(g3, { pushIn: 99 })
  const hot = flat(lava.join(';'), () => 0.5).world
  g3.tick(hot)
  g3.body.velocity = { x: 0.1, y: 0, z: 0 }
  g3.tick(hot)
  near(g3.body.velocity.x, 0.05, 1e-6, '岩浆里')
  // 二十分之一放宽到一半，一个区块一次还是只有一只
  const { batches } = swarm('ghast', { surface: (x, z) => (x >> 4 === 3 && z >> 4 === 3 ? 60 : null), random: () => (Math.random() < 0.5 ? Math.random() * 0.05 : Math.random()) }, 3000)
  assert.equal(Math.max(...batches), 1)

  const run = (kind: MonsterKind) => {
    const { world } = flat('-', () => 0.5, stand('15.5,-60,0.5'))
    const m = chase(spawnAt<Monster>(kind, '0.5,-60,0.5,-90'))
    for (let i = 0; i < 40; i++) m.tick(world)
    return m.pos.x - 0.5
  }
  const k = run('wither_skeleton') / run('zombie')
  assert.ok(k > 1.3, `${k}`)
  const ws = spawnAt<Monster>('wither_skeleton', '0.5,-60,0.5')
  ws.vitals.addEffect('wither', 0, 200)
  assert.equal(ws.vitals.effects.size, 0)

  // 被打了以后，300 tick 看不见才算了（自己看见的只记 60）
  const blind = flat('-', () => 0.5, stand('12.5,-60,0.5'), { lineOfSight: () => false }).world
  ws.hurtBy('player_attack', 1, { byPlayer: true })
  for (let i = 0; i < 200; i++) ws.tick(blind)
  assert.ok(ws.hasTarget)
  for (let i = 0; i < 160; i++) ws.tick(blind)
  assert.ok(!ws.hasTarget)

  // 已经有目标的同伴不用再喊；存档里还在生气的，看见你以后接着原来的时间算
  const [a, b] = ['8.5,-60,8.5', '10.5,-60,8.5'].map((q) => spawnAt<ZombifiedPiglin>('zombified_piglin', q))
  const w3 = flat('-', () => 0.5, stand('4.5,-60,8.5'), { friends: () => [b] }).world
  a.tick(w3)
  Object.assign(b, { hasTarget: true, unseen: 50 })
  a.hurtBy('player_attack', 1, { byPlayer: true })
  assert.equal((b as unknown as { unseen: number }).unseen, 50)
  a.anger = 300
  const back = loadMob(JSON.parse(JSON.stringify(a.toJSON()))) as ZombifiedPiglin
  const w4 = flat('-', Math.random, stand('4.5,-60,8.5')).world
  for (let i = 0; i < 200 && !back.hasTarget; i++) back.tick(w4)
  assert.ok(back.hasTarget && back.anger <= 300, `${back.anger}`)

  // 火球撞到怪，伤害另外算，不能先当成“被玩家打了一下”
  const pig = spawnAt<ZombifiedPiglin>('zombified_piglin', '0,0,0')
  const ball = new ThrownItem('fireball', 0, 0, 0, null)
  mobTarget(pig).hurtByThrown(ball)
  assert.ok(!pig.hasTarget && !pig.killedByPlayer && pig.vitals.health === 20)
  // 只有上半截在水里也算
  ball.velocity = { x: 0, y: 0, z: 0.0001 }
  ball.tick({ shape: () => EMPTY, inWater: (_x, y) => y >= 1, targets: () => [], onHit: () => {} })
  assert.equal((ball as unknown as { wet: boolean }).wet, false)
  ball.pos = { x: 0, y: 0.5, z: 0 }
  ball.tick({ shape: () => EMPTY, inWater: (_x, y) => y >= 1, targets: () => [], onHit: () => {} })
  assert.equal((ball as unknown as { wet: boolean }).wet, true)
  const em = new EntityManager({ ready: () => true, world: () => w, addDrop: () => {} })
  em.thrown.push(new ThrownItem('fireball', 0, 0, 0, null))
  assert.ok(pickBall(em.thrown, { x: 0, y: -0.8, z: -5 }, { x: 0, y: 0, z: 1 }, 20))
})

test('没有原版战利品表时掉什么', async () => {
  const want: Record<string, RegExp> = { zombified_piglin: /^(rotten_flesh|gold_nugget|gold_ingot|golden_sword)$/, wither_skeleton: /^(coal|bone|wither_skeleton_skull|stone_sword)$/, magma_cube: /^magma_cream$/, ghast: /^(ghast_tear|gunpowder)$/ }
  for (const [kind, re] of Object.entries(want)) {
    const drops: string[] = []
    const em = new EntityManager({ ready: () => true, world: () => flat('-', () => 0.5).world, addDrop: (e) => void drops.push(e.stack.item.replace('minecraft:', '')) })
    for (let i = 0; i < 300; i++) {
      const m = em.summon(kind as MonsterKind, 8.5, -60, 8.5)
      if (m instanceof Slime) m.setSize(2)
      m.hurtBy('player_attack', 100, { byPlayer: true })
    }
    em.tick()
    await new Promise((r) => setTimeout(r, 5))
    assert.ok(drops.length > 30 && drops.every((d) => re.test(d)), `${kind} ${[...new Set(drops)]}`)
    // 这几样都掉过
    if (kind === 'magma_cube') {
      const n = drops.length
      for (let i = 0; i < 100; i++) {
        const m = em.summon('magma_cube', 8.5, -60, 8.5) as Slime
        m.setSize(1)
        m.hurtBy('player_attack', 100, { byPlayer: true })
      }
      em.tick()
      await new Promise((r) => setTimeout(r, 5))
      assert.equal(drops.length, n) // 最小的不掉岩浆膏
    }
    for (const w of re.source.replace(/[\^$()]/g, '').split('|')) if (!/ingot|skull/.test(w)) assert.ok(drops.includes(w), `${kind} 没掉过 ${w}`)
  }
})

const friendsOf = (mobs: Mob[], m: Monster, r: number) => mobs.filter((o): o is Monster => o !== m && o.kind === m.kind && !o.dead && withinCall(m, o, r))
