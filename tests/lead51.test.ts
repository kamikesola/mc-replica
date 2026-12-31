/**
 * v51：拴绳、羊驼、雪傀儡、流浪商人多久来一次，和原版比（tests/fixtures/lead51.json，tools/vanilla/make-lead-fixture.py 从原版服务端里跑出来的）。
 * 往牵着它的人那边走、排着队走是寻路，不在这里比。游戏里那一层在 leadPlay51.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { collisionBoxes } from '../src/control/shapes'
import { createMob, loadMob } from '../src/entity/bestiary'
import type { Goal } from '../src/entity/goals'
import { Llama } from '../src/entity/llama'
import type { MobPlayer, MobWorld } from '../src/entity/mob'
import type { ThrownItem, ThrownWorld } from '../src/entity/thrown'
import { sitting } from '../src/entity/vehicle'
import { BlockType, parseState } from '../src/terrain/blocks'
import { survives } from '../src/terrain/plants'
import { LegacyRandomSource } from '../src/terrain/worldgen/random/LegacyRandomSource'
import { Caravans, type CaravanWorld } from '../src/village/caravan'
import type { SnowGolem } from '../src/village/snowman'

const F = JSON.parse(readFileSync(process.env.F51 ?? new URL('./fixtures/lead51.json', import.meta.url), 'utf8'))
type Region = [number, number, number, number, number, number, string]
const DIRT = parseState('minecraft:dirt')!
const near = (a: number, b: number, eps: number, what: string) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a}，原版 ${b}`)

function world(regions: Region[] = []): MobWorld {
  const cells = new Map<string, number>()
  for (const [x0, x1, y0, y1, z0, z1, s] of regions) for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) cells.set(`${x},${y},${z}`, parseState(`minecraft:${s}`)!)
  const block = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (y <= -61 ? DIRT : BlockType.air)
  return { block, shape: (x, y, z) => collisionBoxes(block(x, y, z)), minY: -64, player: null, setBlock: () => {}, grass: { tall: 0, dirt: 0 }, drop: () => {}, random: () => 0.999, adultNear: () => null }
}
function llama(nbt = '{}'): Llama {
  const num = (k: string) => Number(new RegExp(`[{,]${k}:(-?[\\d.]+)`).exec(nbt)?.[1] ?? 0)
  const base = (k: string, d: number) => Number(new RegExp(`id:${k},base:([\\d.]+)`).exec(nbt)?.[1] ?? d)
  const strength = Math.max(1, num('Strength'))
  const carpet = /body_armor_item:\{id:(\w+)/.exec(nbt)?.[1]
  const m = loadMob({
    kind: 'llama', x: 100.5, y: 200, z: 100.5, yaw: 0, health: num('Health') || base('max_health', 53), age: num('Age'), love: num('InLove'),
    llama: { health: base('max_health', 53), speed: base('movement_speed', 0.175), jump: base('jump_strength', 0.5), coat: num('Variant'), strength, tame: !!num('Tame'), temper: num('Temper'), ...(num('ChestedHorse') ? { chest: Array(3 * strength).fill(null) } : {}), ...(carpet ? { carpet: { item: `minecraft:${carpet}`, count: 1 } } : {}) }
  }) as Llama
  m.goals.choose = m.goals.run = m.targets.choose = m.targets.run = () => {}
  return m
}
const seeded = (seed: string) => {
  const r = new LegacyRandomSource(BigInt(seed))
  return { nextInt: (n: number) => r.nextInt(n), nextFloat: () => r.nextFloat(), nextDouble: () => r.nextDouble(), nextBoolean: () => r.nextBoolean() }
}

test('绳子拽着羊驼：每 tick 在哪、多快、断没断，都和原版一样', () => {
  let [ticks, taut, snapped] = [0, 0, 0]
  for (const [name, out] of F.pull as [string, string][]) {
    const [regions, at, keys] = F.scenes[name] as [Region[], number[], string]
    const m = llama()
    m.heel = () => {}
    m.body.pos = { x: at[0], y: at[1], z: at[2] }
    m.body.prevPos = { ...m.body.pos }
    m.yaw = m.headYaw = Math.fround(at[3])
    m.tie = 'p:me'
    let who = { x: 0, y: 0, z: 0 }
    const w = Object.assign(world(regions), { holder: () => ({ pos: who }) })
    const rows = out.split(';').slice(0, -1).map((r) => r.split(',').map(Number))
    keys.split(';').forEach((k, i) => {
      const [x, y, z] = k.split(',').map(Number)
      who = { x, y, z }
      const d = Math.hypot(x - m.pos.x, y - m.pos.y, z - m.pos.z)
      if (m.tie && d > 6 && d <= 10) taut++
      const was = m.tie
      m.tick(w)
      if (was && !m.tie) snapped++
      const q = rows[i]
      const on = `${name} 第 ${i} tick`
      ;[m.pos.x, m.pos.y, m.pos.z].forEach((v, n) => near(v, q[n], 3e-5, `${on} ${'xyz'[n]}`))
      ;[m.body.velocity.x, m.body.velocity.y, m.body.velocity.z].forEach((v, n) => near(v, q[3 + n], 3e-6, `${on} v${'xyz'[n]}`))
      assert.deepEqual([Number(m.body.onGround), Number(!!m.tie)], [q[6], q[7]], on + ' 着地、牵着')
      near(m.vitals.fallDistance, q[8], 1e-5, on + ' 摔了多远')
      ticks++
    })
  }
  assert.ok(ticks > 1500 && taut > 200 && snapped >= 4, JSON.stringify({ ticks, taut, snapped }))
})

test('右键羊驼 160 种：喂、装箱子、铺地毯、骑上去、打开，变成什么样，手上剩什么', () => {
  const did = { ride: 0, open: 0, fed: 0, carpet: 0, chest: 0, mad: 0 }
  for (const [q, , after, ok, left, rode] of F.tap as string[][]) {
    const [nbt, held, sneak] = q.split(' ')
    const m = llama(nbt)
    m.world = world()
    const it = /id:(\w+),count:(\d+)/.exec(held)
    const item = it && `minecraft:${it[1]}`
    const [chest, carpet] = [m.chested, m.armor]
    const got = m.use(world(), { item, sneaking: sneak === '1', by: 'me' })
    const num = (k: string) => Number(new RegExp(`(?:^|,)${k}=(-?[\\d.]+)`).exec(after)?.[1] ?? 0)
    assert.equal(!!got, ok === 'true', `${q} 做了没有`)
    assert.equal(!!got?.ride, rode === 'true', `${q} 骑上去`)
    near(m.vitals.health, num('Health'), 1e-6, `${q} 血`)
    assert.deepEqual([Number(m.tamed), m.temper, Number(m.chested), m.love, m.age], [num('Tame'), num('Temper'), num('ChestedHorse'), num('InLove'), num('Age')], `${q} 驯服、脾气、箱子、心情、多大`)
    assert.equal(m.armor ? m.armor.item : undefined, /Armor=(\w+)/.exec(after)?.[1].replace(/^/, 'minecraft:'), `${q} 地毯`)
    const n = Number(it?.[2] ?? 0) - (got?.take ?? 0)
    assert.equal(n > 0 ? `${item}*${n}` : '-', left, `${q} 手上`)
    if (got?.ride) did.ride++
    else if (got?.open) did.open++
    else if (!chest && m.chested) did.chest++
    else if (!carpet && m.armor) did.carpet++
    else if (got?.take) did.fed++
    else if (got) did.mad++
  }
  assert.ok(Object.values(did).every((n) => n > 2), JSON.stringify(did))
})

test('生下来：40 对爸妈的宝宝力气多大、什么颜色、本事；刚刷出来的 40 只力气多大、多少血', () => {
  for (const [q, stats, after] of F.foal as string[][]) {
    const [a, b, seed] = q.split(' ')
    const [p, o, kid] = [llama(a), llama(b), llama()]
    p.dice = seeded(seed)
    p.foal(o, kid)
    const num = (k: string) => Number(new RegExp(`(?:^|,)${k}=(-?[\\d.]+)`).exec(after)![1])
    assert.deepEqual([kid.strength, kid.coat], [num('Strength'), num('Coat')], q)
    const [health, speed, jump] = stats.split(',').map(Number)
    near(kid.vitals.maxHealth, health, 1e-5, `${q} 血`)
    near(kid.stats.speed, speed, 1e-7, `${q} 速度`)
    near(kid.stats.jump, jump, 1e-7, `${q} 跳`)
  }
  for (const [seed, out] of F.born as string[][]) {
    const m = llama()
    m.dice = seeded(seed)
    m.outfit()
    const [strength, health] = out.split(',').map(Number)
    assert.deepEqual([m.strength, m.vitals.maxHealth], [strength, health], `种子 ${seed}`)
  }
})

test('摔多疼、骑着的人坐在哪', () => {
  for (const [q, health] of F.fall as [string, string][]) {
    const [nbt, far, soft] = q.split(' ')
    const m = llama(nbt)
    m.vitals.causeFallDamage(Number(far), Number(soft))
    near(m.vitals.health, Number(health), 1e-6, q)
  }
  for (const [q, out] of F.seat as [string, string][]) {
    const [nbt, yaw] = q.split(' ')
    const m = llama(nbt)
    m.yaw = Number(yaw)
    const p = m.seat(sitting('player'))
    out.split(',').map(Number).forEach((v, i) => near([p.x - 100.5, p.y - 200, p.z - 100.5][i], v, 2e-5, `${q} ${'xyz'[i]}`))
  }
})

test('羊驼吐口水、雪傀儡扔雪球各 40 次：从哪出去、朝哪、多快，飞起来每 tick 在哪', () => {
  for (const [kind, noise] of [['spit', 10], ['toss', 12]] as const)
    for (const [q, out] of F[kind] as [string, string][]) {
      const [at, to] = q.split(' ').map((s) => s.split(',').map(Number))
      const m = kind === 'spit' ? llama() : (createMob('snow_golem', 0, 0, 0) as SnowGolem)
      m.body.pos = { x: at[0], y: at[1], z: at[2] }
      m.yaw = Math.fround(at[3])
      let s: ThrownItem | null = null
      m.world = Object.assign(world(), { random: () => 0.5, hostile: { throwItem: (t: ThrownItem) => void (s = t) } as unknown as MobWorld['hostile'] })
      const p = { x: to[0], y: to[1], z: to[2], eyeY: to[1] + Math.fround(1.62), height: Math.fround(1.8), alive: true, held: null } as MobPlayer
      if (m instanceof Llama) m.spit(p)
      else (m as unknown as { toss(p: MobPlayer): void }).toss(p)
      const t = s! as ThrownItem
      const rows = out.split(';').map((r) => r.split(',').map(Number))
      const [first, ...rest] = rows
      ;[t.pos.x, t.pos.y, t.pos.z].forEach((v, i) => near(v, first[i], 1e-5, `${q} 从哪出去 ${'xyz'[i]}`))
      // 原版还要偏一点点，随机的：每个方向最多这么多
      const speed = kind === 'spit' ? 1.5 : 1.6
      ;[t.velocity.x, t.velocity.y, t.velocity.z].forEach((v, i) => near(v, first[3 + i], 0.0172275 * noise * speed + 1e-6, `${q} 多快 ${'xyz'[i]}`))
      t.velocity = { x: first[3], y: first[4], z: first[5] }
      const w: ThrownWorld = { shape: () => [], inWater: () => false, block: () => 0, targets: () => [], onHit: () => {} }
      rest.forEach((r, i) => {
        t.tick(w)
        ;[t.pos.x, t.pos.y, t.pos.z].forEach((v, n) => near(v, r[n], 3e-5, `${kind} ${q} 第 ${i} tick ${'xyz'[n]}`))
      })
    }
})

test('排队 61 组：谁跟到谁后面，排着的还接不接着排', () => {
  const seen = { join: 0, keep: 0, quit: 0, alone: 0 }
  for (const [q, out] of F.queue as [string, string][]) {
    const l = q.split(';').map((k) => {
      const [x, z, tied] = k.split(',').map(Number)
      const m = llama()
      m.body.pos = { x, y: 200, z }
      if (tied) m.tie = 'p:me'
      return m
    })
    q.split(';').forEach((k, i) => Number(k.split(',')[3]) >= 0 && l[i].join(l[Number(k.split(',')[3])]))
    const w = Object.assign(world(), { nearMobs: (box: { intersects(o: object): boolean }) => l.filter((m) => box.intersects(m.box)) })
    out.split(',').slice(0, -1).forEach((want, i) => {
      const m = l[i]
      m.world = w as unknown as MobWorld
      const goal = (m.goals as unknown as { list: { priority: number; goal: Goal }[] }).list.find((e) => e.goal.constructor.name === 'Caravan')!.goal
      let got: string
      if (m.lead) {
        const { lead } = m
        got = goal.canContinue() ? 'keep' : 'quit'
        assert.equal(m.lead, lead)
      } else {
        got = goal.canUse() ? String(l.indexOf(m.lead!)) : '-1'
        m.quit()
      }
      assert.equal(got, want, `${q.slice(0, 60)}… 第 ${i} 只`)
      seen[want === 'keep' || want === 'quit' ? want : want === '-1' ? 'alone' : 'join']++
    })
  }
  assert.ok(Object.values(seen).every((n) => n > 10), JSON.stringify(seen))
})

test('雪傀儡走过的地方铺不铺雪：40 种地', () => {
  const SNOW = parseState('minecraft:snow')!
  let n = 0
  for (const [name, out, health] of F.trail as string[][]) {
    const [regions, at] = F.scenes[name] as [Region[], number[]]
    const m = createMob('snow_golem', at[0], at[1], at[2]) as SnowGolem
    m.goals.choose = m.targets.choose = () => {}
    const w = world(regions)
    const got = new Set<string>()
    w.settle = (x, y, z) => void (w.block(x, y, z) === 0 && survives({ get: w.block } as never, x, y, z, SNOW) && got.add(`${x} ${y} ${z}`))
    m.tick(w)
    assert.deepEqual([...got].sort(), out.split(';').filter(Boolean).sort(), name)
    assert.equal(m.vitals.health, Number(health))
    n += got.size
  }
  assert.ok(n > 15)
})

test('流浪商人：一百万 tick 里第几 tick 抽中，6 个种子都和原版一样', () => {
  for (const [q, out, chance] of F.visits as string[][]) {
    const [seed, n] = q.split(' ')
    const r = seeded(seed)
    // 没有人的时候也算来过：和原版一样，这里量的只是签
    const w = { mobs: true, traders: true, nextInt: r.nextInt, someone: () => null } as unknown as CaravanWorld
    const c = new Caravans()
    const came: number[] = []
    for (let i = 1; i <= Number(n); i++) if (c.update(w)) came.push(i)
    assert.deepEqual(came, out.split(',').filter(Boolean).map(Number), q)
    assert.equal(c.chance, Number(chance))
  }
})
