/**
 * v39：马、狼、猫和原版比（tests/fixtures/pets39.json，tools/vanilla/make-pet-fixture.py 从原版服务端里跑出来的）。
 * 走哪条路、目标怎么抢不在这里比：寻路是我们自己的。游戏里那一层在 petsPlay39.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { collisionBoxes } from '../src/control/shapes'
import { createMob, loadMob } from '../src/entity/bestiary'
import { Cat } from '../src/entity/cat'
import { Critter, type Hand } from '../src/entity/critter'
import { leaveSpot } from '../src/entity/fleet'
import { Buck } from '../src/entity/bronco'
import { Horse } from '../src/entity/horse'
import type { Mob, MobPlayer, MobSave, MobWorld } from '../src/entity/mob'
import { sitting } from '../src/entity/vehicle'
import { Tamable } from '../src/entity/tamable'
import type { MobKind } from '../src/entity/types'
import { Wolf, wolfOf } from '../src/entity/wolf'
import { soundOf } from '../src/sound/tables'
import { BlockType, parseState } from '../src/terrain/blocks'
import { LegacyRandomSource } from '../src/terrain/worldgen/random/LegacyRandomSource'

const F = JSON.parse(readFileSync(process.env.F39 ?? new URL('./fixtures/pets39.json', import.meta.url), 'utf8'))
type Region = [number, number, number, number, number, number, string]
const DIRT = parseState('minecraft:dirt')!
const near = (a: number, b: number, eps: number, what: string) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a}，原版 ${b}`)
const list = <T>(o: Record<string, T>) => Object.entries(o)
const seeded = (s: string) => new LegacyRandomSource(BigInt(s))

/** 原版那边是超平坦：y −61 以下是实心的 */
function world(regions: Region[] = [], player: Partial<MobPlayer> | null = null): MobWorld {
  const cells = new Map<string, number>()
  for (const [x0, x1, y0, y1, z0, z1, s] of regions) for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) cells.set(`${x},${y},${z}`, parseState(`minecraft:${s}`)!)
  const block = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (y <= -61 ? DIRT : BlockType.air)
  return {
    block,
    shape: (x, y, z) => collisionBoxes(block(x, y, z)),
    minY: -64,
    player: player && { x: 0, y: 0, z: 0, eyeY: 0, held: null, alive: true, id: 'me', ...player },
    setBlock: () => {},
    grass: { tall: 0, dirt: 0 },
    drop: () => {},
    random: Math.random,
    adultNear: () => null
  }
}

/** 原版的 NBT → 我们的生物 */
function pet(kind: string, nbt: string): Mob {
  const num = (k: string) => {
    const m = new RegExp(`[{,]${k}:(-?[\\d.]+)`).exec(nbt)
    return m && Number(m[1])
  }
  const attr = (k: string) => Number(new RegExp(`id:${k},base:([\\d.]+)`).exec(nbt)?.[1] ?? NaN)
  const armor = /body_armor_item:\{id:(\w+),count:1(?:,components:\{damage:(\d+)\})?/.exec(nbt)
  const worn = armor ? { item: `minecraft:${armor[1]}`, count: 1, ...(Number(armor[2]) ? { damage: Number(armor[2]) } : {}) } : undefined
  const own = /Owner:\[I;0,1,0,(\d)\]/.exec(nbt)
  const owner = own ? (own[1] === '2' ? 'me' : 'someone') : undefined
  const m = createMob(kind as MobKind, 100.5, 200, 100.5)
  const s: MobSave = { ...m.toJSON() }
  if (num('Age')) s.age = num('Age')!
  if (num('InLove')) s.love = num('InLove')!
  if (m instanceof Horse) {
    const v = num('Variant') ?? 0
    s.horse = { ...s.horse!, health: attr('max_health') || m.stats.health, speed: attr('movement_speed') || m.stats.speed, jump: attr('jump_strength') || m.stats.jump, tame: num('Tame') === 1, temper: num('Temper') ?? 0, coat: v & 255, marks: v >> 8 }
    if (/SaddleItem/.test(nbt)) s.horse.saddle = { item: 'minecraft:saddle', count: 1 }
    if (worn) s.horse.armor = worn
    // 普通的马没有箱子，写了也白写
    if (/ChestedHorse:1b/.test(nbt) && kind !== 'horse') s.horse.chest = Array(15).fill(null)
    s.health = s.horse.health
  }
  if (m instanceof Tamable) s.pet = { variant: /variant:(\w+)/.exec(nbt)?.[1] ?? m.variant, owner, sit: num('Sitting') === 1, collar: num('CollarColor') ?? m.collar }
  if (m instanceof Wolf) {
    s.wolf = { armor: worn, anger: num('AngerTime') ?? 0 }
    if (attr('max_health')) s.health = attr('max_health')
  }
  if (num('Health') !== null) s.health = num('Health')!
  const out = loadMob(s)
  for (const [, id, amp] of nbt.matchAll(/id:(\w+),amplifier:(\d+)/g)) out.vitals.addEffect(id, Number(amp), 900)
  return out
}
/** 和 PetDump.state 写成一样的一行 */
function state(m: Critter): string {
  const o: [string, string | number][] = [['Health', `${m.vitals.health.toFixed(1)}f`]]
  const b = (v: boolean) => (v ? '1b' : '0b')
  if (m instanceof Horse) {
    o.push(['Tame', b(m.tamed)], ['Temper', m.temper])
    if (m.kind !== 'horse') o.push(['ChestedHorse', b(m.chested)])
  }
  if (m instanceof Tamable) o.push(['Sitting', b(m.ordered)], ['CollarColor', `${m.collar}b`])
  o.push(['InLove', m.love], ['Age', m.age], ['ForcedAge', m.forcedAge])
  if (m instanceof Horse && m.kind === 'horse') o.push(['Variant', m.coat | (m.marks << 8)])
  if (m instanceof Tamable) {
    o.push(['variant', `"minecraft:${m.variant}"`])
    if (m.owner) o.push(['Owner', 1])
  }
  if (m instanceof Horse && m.saddle) o.push(['Saddle', 1])
  const a = m instanceof Horse || m instanceof Wolf ? m.armor : null
  if (a) o.push(['Armor', `${a.item.slice(10)}|1|${a.damage ?? 0}|0|||`])
  return o.map(([k, v]) => `${k}=${v},`).join('')
}

test('骑马：平地、台阶、栅栏、冰、灵魂沙、蜂蜜、水里、悬崖，每 tick 在哪、多快、抬没抬腿都和原版一样', () => {
  // 血不在这里比：有人骑着的时候原版等客户端报了位置才算摔伤，导出数据那边没有客户端。摔多高掉多少血在下面单独比
  let ticks = 0
  for (const [name, { in: [regions, kind, at, nbt, keys], out }] of list<{ in: [Region[], string, number[], string, string]; out: string }>(F.ride)) {
    const w = world(regions)
    const h = pet(kind, nbt) as Horse
    h.body.pos = { x: at[0], y: at[1], z: at[2] }
    h.body.prevPos = { ...h.body.pos }
    h.yaw = h.headYaw = Math.fround(at[3])
    h.goals.add = () => h.goals
    ;(h.goals as unknown as { choose(): void; run(): void }).choose = () => {}
    h.dice = { nextInt: () => 1, nextDouble: () => 0.5, nextFloat: () => 0.5, nextBoolean: () => false }
    h.riders.push({})
    const rows = out.split(';').slice(0, -1).map((r) => r.split(',').map(Number))
    keys.split(';').forEach((k, i) => {
      const [left, forward, yaw, jump] = k.split(',').map(Number)
      h.reins = { left, forward, yaw: Math.fround(yaw), pitch: 0 }
      if (jump >= 0) h.jump(jump)
      h.tick(w)
      const q = rows[i]
      const on = `${name} 第 ${i} tick`
      near(h.pos.x, q[0], 3e-5, on + ' x')
      near(h.pos.y, q[1], 3e-5, on + ' y')
      near(h.pos.z, q[2], 3e-5, on + ' z')
      near(h.velocity.x, q[3], 3e-6, on + ' vx')
      near(h.velocity.y, q[4], 3e-6, on + ' vy')
      near(h.velocity.z, q[5], 3e-6, on + ' vz')
      assert.equal(h.body.onGround, q[6] === 1, on + ' 着地')
      assert.equal(h.standing, q[8] === 1, on + ' 抬着腿')
      ticks++
    })
  }
  assert.ok(ticks > 1200, `只比了 ${ticks} tick`)
})

test('下马：站右边，右边不行站左边，都不行就从背上下来', () => {
  for (const [name, { in: [regions, kind, at], out }] of list<{ in: [Region[], string, number[]]; out: string }>(F.off)) {
    const h = pet(kind, '-') as Horse
    h.body.pos = { x: at[0], y: at[1], z: at[2] }
    h.yaw = Math.fround(at[3])
    const got = leaveSpot(world(regions), h, 0.6, [1.8, 1.5, 0.6], 0)
    out.split(',').map(Number).forEach((v, i) => near([got.at.x, got.at.y, got.at.z][i], v, 2e-5, `${name} ${'xyz'[i]}`))
  }
})

test('坐在马、驴、骡背上：多高，身子多大', () => {
  let n = 0
  for (const [q, out] of F.sit as [string, string][]) {
    const [kind, , yaw] = q.split(' ')
    if (kind === 'skeleton_horse') continue // 还没有
    const h = pet(kind, '-') as Horse
    h.yaw = Number(yaw)
    const p = h.seat(sitting('player'))
    const b = h.body.body
    out.split(',').map(Number).forEach((v, i) => near([p.x, p.y, p.z, b.width, b.height, b.eye][i], v, 2e-5, `${q} 第 ${i} 个`))
    n++
  }
  assert.equal(n, 9)
})

test('右键：拿着四十来种东西点马驴狼猫，变成什么样、吃没吃掉、骑没骑上去', () => {
  let rode = 0
  let tamed = 0
  for (const [q, before, after, , left, riding] of F.use as string[][]) {
    const [kind, nbt, held, sneak, seed] = q.split(' ')
    const m = pet(kind, nbt) as Critter
    assert.equal(state(m), before, `${q} 之前`)
    m.dice = seeded(seed)
    const it = /id:(\w+),count:(\d+)/.exec(held)
    const hand: Hand = { item: it && `minecraft:${it[1]}`, sneaking: sneak === '1', by: 'me', last: it?.[2] === '1' }
    const got = m.use(world([], {}), hand)
    assert.equal(state(m), after, q)
    assert.equal(!!got?.ride, riding === 'true', `${q} 骑上去`)
    let mine = '-'
    if (it) {
      const n = Number(it[2]) - (got?.take ?? 0)
      mine = n > 0 ? `${hand.item}*${n}!${got?.wear ?? 0}` : got?.left ? `${got.left}*1!0` : '-'
    }
    assert.equal(mine, left, `${q} 手上剩的`)
    rode += Number(!!got?.ride)
    tamed += Number(!/Owner/.test(before) && /Owner/.test(after))
  }
  assert.ok(rode > 10 && tamed > 3, `${rode} ${tamed}`)
})

const statsOf = (h: Critter, want: string, what: string) => {
  const [health, speed, jump] = want.split(',').map(Number)
  if (!(h instanceof Horse)) return
  near(h.stats.health, health, 1e-9, `${what} 血`)
  near(h.stats.speed, speed, 1e-12, `${what} 速度`)
  near(h.stats.jump, jump, 1e-12, `${what} 跳`)
}

test('生下来跑多快、跳多高、多少血、什么毛色：刷出来的、爸妈生的（马加驴是骡子）', () => {
  for (const [q, stats, st] of F.roll as string[][]) {
    const [kind, seed] = q.split(' ')
    const h = createMob(kind as MobKind, 100.5, 200, 100.5) as Horse
    h.dice = seeded(seed)
    h.outfit()
    statsOf(h, stats, q)
    if (kind === 'horse') assert.equal(h.coat | (h.marks << 8), Number(/Variant=(\d+)/.exec(st)![1]), q)
  }
  let mules = 0
  for (const [q, kind, stats, st] of F.foal as string[][]) {
    const [ka, na, kb, nb, seed] = q.split(' ')
    const [a, b] = [pet(ka, na), pet(kb, nb)] as Critter[]
    a.world = world([], {})
    a.dice = seeded(seed)
    const made = a.foalKind(b)
    assert.equal(made, kind, q)
    const c = createMob(made, 0, 0, 0) as Critter
    a.foal(b, c)
    statsOf(c, stats, q)
    if (c instanceof Horse && kind === 'horse') assert.equal(c.coat | (c.marks << 8), Number(/Variant=(\d+)/.exec(st)![1]), `${q} 毛色`)
    if (c instanceof Tamable) assert.equal(`"minecraft:${c.variant}"`, /variant=("[^"]+")/.exec(st)![1], q)
    mules += Number(kind === 'mule')
  }
  assert.ok(mules > 3)
})

test('每个群系住哪种狼', () => {
  for (const [biome, texture] of F.biome as string[][]) assert.equal(wolfOf(biome), /wolf_?(\w*)\.png/.exec(texture)![1] || 'pale', biome)
})

test('马铠、狼铠：各种伤害掉多少血、掉多少耐久；摔下来', () => {
  let broke = 0
  for (const [q, out] of F.hurt as [string, string][]) {
    const [kind, nbt, type, amount] = q.split(' ')
    const [did, health, armor] = out.split(',')
    const m = pet(kind, nbt) as Horse | Wolf
    m.world = world([], {})
    assert.equal(m.hurtBy(type, Number(amount)), did === 'true', q)
    near(m.vitals.health, Number(health), 1e-4, q)
    assert.equal(m.armor ? `${m.armor.item}!${m.armor.damage ?? 0}` : '-', armor, `${q} 盔甲`)
    broke += Number(/wolf_armor/.test(q) && armor === '-')
  }
  if (!process.env.F39) assert.ok(broke > 0)
  for (const [q, out] of F.fall as [string, string][]) {
    const [kind, nbt, far, mul] = q.split(' ')
    const m = pet(kind, nbt)
    if (m instanceof Critter) m.world = world([], {})
    m.vitals.causeFallDamage(Number(far), Math.fround(Number(mul)))
    near(m.vitals.health, Number(out), 1e-4, q)
  }
})

test('主人要打的，狼肯不肯打；野马背上多久被甩下来、多久驯服', () => {
  const w = pet('wolf', '{Owner:[I;0,1,0,2]}') as Wolf
  for (const [q, out] of F.want as [string, string][]) {
    const [kind, nbt] = q.split(' ')
    const known = createMob('cow', 0, 0, 0)
    // 还没做的生物：只看名字
    const m = /armor_stand|iron_golem/.test(kind) ? Object.defineProperty(known, 'kind', { value: kind }) : pet(kind, nbt)
    assert.equal(w.wantsToAttack(m), out === 'true', q)
  }
  for (const [q, out] of F.buck as [string, string][]) {
    const [kind, temper, seed] = q.split(' ')
    const h = pet(kind, `{Temper:${temper}}`) as Horse
    h.world = world([], {})
    h.riders.push({})
    h.dice = seeded(seed)
    const g = new Buck(h, 1.2)
    let n = 0
    while (n < 3000 && !h.tamed && h.riders.length) {
      g.tick()
      n++
    }
    assert.equal(`${n},${h.tamed},${h.temper}`, out, q)
  }
})

test('主人走远了：试哪十个地方、落在哪一格', () => {
  let moved = 0
  for (const [name, { in: [regions, at, o, seed], out }] of list<{ in: [Region[], number[], number[], string]; out: string }>(F.warp)) {
    const w = pet('wolf', '{Owner:[I;0,1,0,2]}') as Wolf
    w.body.pos = { x: at[0], y: at[1], z: at[2] }
    w.world = world(regions, { x: o[0], y: o[1], z: o[2] })
    w.dice = seeded(seed)
    const [far, ...to] = out.split(',')
    assert.equal(w.lost, far === 'true', `${name} 远不远`)
    w.warp()
    to.map(Number).forEach((v, i) => near([w.pos.x, w.pos.y, w.pos.z][i], v, 1e-6, `${name} ${'xyz'[i]}`))
    moved += Number(Math.abs(w.pos.x - at[0]) > 0.6)
  }
  assert.ok(moved > 5)
})

test('马蹄声：骑着没有、踩着什么，每一步响什么', () => {
  for (const [q, out] of F.step as [string, string][]) {
    const [kind, block, ridden] = q.split(' ')
    const h = pet(kind, '-') as Horse
    if (ridden === '1') h.riders.push({})
    h.dice = { nextInt: () => 1, nextDouble: () => 0, nextFloat: () => 0, nextBoolean: () => false } // 喷鼻息是随机的，不比
    const t = soundOf(parseState(`minecraft:${block}`)!)
    out.split(';').slice(0, -1).forEach((want, i) => assert.equal(h.hoofs(t).map(([id, v]) => `${id},${v},1.0`).join('+'), want, `${q} 第 ${i} 步`))
  }
})

test('存档：马狼猫的一切读回来还是一样', () => {
  const h = pet('horse', '{Tame:1b,Variant:772,Temper:35,SaddleItem:{id:saddle,count:1},body_armor_item:{id:iron_horse_armor,count:1},attributes:[{id:movement_speed,base:0.3d}]}')
  const back = loadMob(JSON.parse(JSON.stringify(h))) as Horse
  assert.deepEqual(back.toJSON(), h.toJSON())
  assert.equal(back.vitals.armor, 5)
  const mule = pet('mule', '{Tame:1b,ChestedHorse:1b}') as Horse
  mule.items[4] = { item: 'minecraft:apple', count: 7 }
  assert.deepEqual((loadMob(JSON.parse(JSON.stringify(mule))) as Horse).items[4], { item: 'minecraft:apple', count: 7 })
  const c = pet('cat', '{Owner:[I;0,1,0,2],Sitting:1b}') as Cat
  c.variant = 'calico'
  c.collar = 3
  const c2 = loadMob(JSON.parse(JSON.stringify(c))) as Cat
  assert.deepEqual([c2.variant, c2.collar, c2.owner, c2.ordered], ['calico', 3, 'me', true])
  const w = loadMob(JSON.parse(JSON.stringify(pet('wolf', '{Owner:[I;0,1,0,2],Health:31.0f}')))) as Wolf
  assert.deepEqual([w.vitals.maxHealth, w.vitals.health], [40, 31])
})
