import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { baseLevels, gifts, within } from '../src/beacon/beacon'
import { beamColor, beamSegments, blocksBeam, type Segment } from '../src/beacon/beam'
import { EMPTY } from '../src/control/physics'
import { collisionBoxes } from '../src/control/shapes'
import { createMob } from '../src/entity/bestiary'
import { lineOfSight } from '../src/entity/clip'
import { explosionHit } from '../src/entity/explosion'
import type { Mob, MobWorld } from '../src/entity/mob'
import type { HostileWorld } from '../src/entity/monster'
import { ThrownItem } from '../src/entity/thrown'
import type { MobKind } from '../src/entity/types'
import { BLOCKS, BlockType, NAME_BY_BLOCK, NAME_BY_STATE, parseState, STATE_COUNT } from '../src/terrain/blocks'
import { inTag } from '../src/terrain/worldgen/feature/tags'
import { FastLegacyRandom } from '../src/terrain/worldgen/random/FastLegacyRandom'
import { witherAt } from '../src/wither/summon'
import { breakable, type Wither } from '../src/wither/wither'

/** v41：和原版服务端跑出来的数对（tools/vanilla/WitherDump.java 导出） */
type Case = { in: string[]; out: string[] }
const F = JSON.parse(readFileSync(process.env.F41 ?? new URL('./fixtures/wither41.json', import.meta.url), 'utf8')) as Record<string, Case[]>
const near = (a: number, b: number, what: string, e = 2e-6) => assert.ok(Math.abs(a - b) <= e, `${what}：我们 ${a}，原版 ${b}`)
const turned = (a: number, b: number) => ((((a - b + 180) % 360) + 360) % 360) - 180
const ns = (n: string) => `minecraft:${n}`

/** "x,y,z,方块;…" → 一格一格 */
const cells = (s: string): [string, string][] =>
  s.split(';').map((t) => {
    const [x, y, z, ...b] = t.split(',')
    return [`${x},${y},${z}`, ns(b.join(','))]
  })

test('搭好了没有、出在哪、朝哪边', () => {
  let made = 0
  for (const c of F.call) {
    if (c.in[0] === 'warm' || c.in[3] === 'peaceful') continue
    const put = cells(c.in[1])
    // 原版那边是超平坦：-61 以下是泥土
    const world = new Map(put.map(([k, b]) => [k, b.replace(/\[.*/, '')]))
    const [x, y, z] = c.in[2].split(',').map(Number)
    const m = witherAt((a, b, d) => world.get(`${a},${b},${d}`) ?? (b < -60 ? 'minecraft:dirt' : 'minecraft:air'), x, y, z, (n) => inTag(n, 'minecraft:wither_summon_base_blocks'))
    // 导出的时候区块刚加载，偶尔列不出刚生出来的凋灵（'-'），可是方块已经清掉了：只比清掉哪些
    const unseen = c.out[0] === '-' && !c.out[1].includes('1')
    if (c.out[0] === '-' && !unseen) {
      assert.equal(m, null, c.in[0])
      continue
    }
    assert.ok(m, `${c.in[0]} 没叫出来`)
    if (!unseen) {
      const v = c.out[0].split(',').map(Number)
      near(m.pos.x, v[0], c.in[0])
      near(m.pos.y, v[1], c.in[0])
      near(m.pos.z, v[2], c.in[0])
      near(m.yaw, v[3], `${c.in[0]} 朝向`)
    }
    const gone = new Set(m.cells.map((p) => p.join()))
    assert.equal(put.map(([k, b]) => (gone.has(k) || b === 'minecraft:air' ? 0 : 1)).join(''), c.out[1], `${c.in[0]} 清掉哪些`)
    made++
  }
  assert.ok(made > 8, `叫出来 ${made} 次`)
})

test('撞不碎的方块和原版一样', () => {
  const tough = new Set(F.tough[0].out[0].trim().split(' ').map((n) => (n.includes(':') ? n : ns(n))))
  // 空气撞不碎；原版的 canDestroy 还把空气算在外面，名单里有它们
  for (const b of NAME_BY_BLOCK) if (b) assert.equal(!breakable(b), tough.has(b) || /^minecraft:(cave_|void_)?air$/.test(b), b)
})

test('信标几层', () => {
  const seen = new Set<number>()
  for (const c of F.base) {
    const w = new Map(cells(c.in[1]))
    const [x, y, z] = c.in[2].split(',').map(Number)
    const n = baseLevels((a, b, d) => w.get(`${a},${b},${d}`) ?? 'minecraft:air', x, y, z, -64)
    assert.equal(String(n), c.out[0], c.in[0])
    seen.add(n)
  }
  assert.ok(seen.size >= 4)
  // 底下没有世界了：到世界底为止
  const solid = () => 'minecraft:iron_block'
  assert.equal(baseLevels(solid, 0, -62, 0, -64), 2)
  assert.equal(baseLevels(solid, 0, 10, 0, -64), 4)
})

test('光柱：哪些方块挡得住、染成什么颜色', () => {
  const [solid, colors] = F.solid[0].out
  const blocked = new Set(solid.trim().split(' ').map((n) => parseState(ns(n))))
  const wrong: string[] = []
  for (let s = 0; s < STATE_COUNT; s++) if (blocksBeam(s) !== blocked.has(s) && !NAME_BY_STATE[s].startsWith('minecraft:moving')) wrong.push(NAME_BY_STATE[s])
  assert.deepEqual([...new Set(wrong)].slice(0, 20), [])
  const want = new Map(colors.trim().split(' ').map((t) => [ns(t.split('=')[0]), Number(t.split('=')[1])]))
  for (const b of BLOCKS) assert.equal(beamColor(b.name), want.get(b.name) ?? null, b.name)
})

test('光柱一段一段的颜色和长短', () => {
  for (const c of F.beam) {
    const up = ['beacon', ...c.in[1].split(';'), 'air'].map((n) => parseState(ns(n))!)
    let top = up.length - 1
    while (/:air$/.test(NAME_BY_STATE[up[top]])) top--
    const list: Segment[] = []
    // 一次看 10 格和分几次看，结果一样
    let y = -1
    let ok = true
    while (ok && y < top + 1) {
      const r = beamSegments(list, (i) => up[i] ?? parseState('minecraft:air')!, y + 1, Math.min(y + 3, top + 1))
      if (r === null) ok = false
      else y = r
    }
    assert.equal(ok ? list.map((s) => `${s.color}*${s.height};`).join('') : '', c.out[0], c.in.join(' '))
  }
})

test('信标给谁、给什么', () => {
  for (const c of F.give) {
    const [levels, a, b, at] = c.in
    const [x, y, z] = at.split(',').map(Number)
    const p = { x: 100 + x, y: 200 + y, z: 100 + z }
    const list = within({ x: 100, y: 200, z: 100 }, Number(levels), 384, p) ? gifts(Number(levels), a === '-' ? null : a, b === '-' ? null : b) : []
    const text = c.out[0] === '-' ? [] : [...c.out[0].matchAll(/\{([^}]*)\}/g)].map((m) => m[1])
    const got = text.map((t) => `${/id:"(\w+)"/.exec(t)![1]} ${/amplifier:(\d+)/.exec(t)?.[1] ?? 0} ${/duration:(\d+)/.exec(t)![1]}`)
    assert.deepEqual(list.map((g) => `${g.effect} ${g.amplifier} ${g.ticks}`).sort(), got.sort(), c.in.join(' '))
  }
})

// ---------------------------------------------------------------- 凋灵

const S = (s: string): number => parseState(ns(s))!
function field(blocks: string, hostile: Partial<HostileWorld> = {}) {
  const set = new Map<string, number>(blocks === '-' ? [] : cells(blocks).map(([k, b]) => [k, parseState(b)!]))
  const block = (x: number, y: number, z: number): number => set.get(`${x},${y},${z}`) ?? BlockType.air
  const shape = (x: number, y: number, z: number) => (block(x, y, z) === BlockType.air ? EMPTY : collisionBoxes(block(x, y, z)))
  const thrown: ThrownItem[] = []
  const broken: string[] = []
  const booms: number[] = []
  const mobs: Mob[] = []
  const world: MobWorld & { hostile: HostileWorld } = {
    block,
    shape,
    minY: -64,
    player: null,
    setBlock: (x, y, z, s) => void set.set(`${x},${y},${z}`, s),
    grass: { tall: 0, dirt: 0 },
    drop: () => {},
    random: Math.random,
    adultNear: () => null,
    nearMobs: (b) => mobs.filter((m) => m.box.intersects(b)),
    hostile: {
      difficulty: 'normal',
      skyDarken: 0,
      isDay: false,
      light: () => ({ sky: 0, block: 0 }),
      lineOfSight: (a, b) => lineOfSight(shape, a, b),
      attackPlayer: () => true,
      ignitePlayer: () => {},
      shoot: () => {},
      explode: (_m, x, y, z, r) => {
        booms.push(r)
        for (const m of mobs) {
          const h = explosionHit(shape, { x, y, z }, r, m.pos, m.pos.y + m.body.body.eye, m.body.body.width, m.body.body.height)
          if (h) m.hurtBy('player_explosion', h.damage)
        }
      },
      throwItem: (t) => void thrown.push(t),
      breakAt: (x, y, z) => {
        set.set(`${x},${y},${z}`, BlockType.air)
        broken.push(`${x},${y},${z}`)
      },
      ...hostile
    }
  }
  return { world, set, thrown, broken, booms, mobs, shape }
}
const newWither = (x: number, y: number, z: number, yaw = 0) => createMob('wither', x, y, z, yaw) as Wither

test('凋灵一场打下来：飞到哪、三个头盯着谁往哪转、什么时候吐、往哪吐', () => {
  let ticks = 0
  let skulls = 0
  for (const c of F.fight) {
    const [name, blocks, at, nbt, v, difficulty, seed, , main, who] = c.in
    const { world, thrown, mobs, booms } = field(blocks, { difficulty: difficulty as HostileWorld['difficulty'] })
    const [x, y, z, yaw] = at.split(',').map(Number)
    const w = newWither(x, y, z, yaw)
    w.trunk = Math.fround(yaw)
    w.vitals.health = Number(/Health:([\d.]+)/.exec(nbt)![1])
    w.invul = Number(/Invul:(\d+)/.exec(nbt)?.[1] ?? 0)
    const [vx, vy, vz] = v.split(',').map(Number)
    Object.assign(w.body.velocity, { x: vx, y: vy, z: vz })
    const list = who === '-' ? [] : who.split(';').map((t) => createMob(t.split('@')[0] as MobKind, ...(t.split('@')[1].split(',').map(Number) as [number, number, number]), 0))
    // 随手挑一个是从名单里挑的：原版按区块小节排，我们照着它的先后
    mobs.push(...c.out[0].split(',').filter(Boolean).map((i) => list[Number(i)]))
    // 找目标、中间那个头、闲逛：原版那边也没跑
    Object.assign(w, { pickMain: () => {}, shootMain: () => {}, wander: () => {} })
    let n = 0
    const think = w.think.bind(w)
    w.think = (a, b) => {
      w.dice = new FastLegacyRandom(BigInt(Number(seed) + n++)) as unknown as Wither['dice']
      think(a, b)
    }
    for (const [i, line] of c.out[1].split(';').filter(Boolean).entries()) {
      const t = line.split(',')
      const what = `${name} 第 ${i} tick`
      if (Number(main) >= 0) Object.assign(w, { foe: list[Number(main)], hasTarget: true })
      w.tick(world)
      // 碰到一起就会互相推（那是 crowd.ts 的事，这里没接），后面的不比
      // 醒过来那一炸把脚下的石头炸没了，这里没接，后面的也不比
      if (list.some((m) => m.box.intersects(w.box)) || (booms.length && blocks.length > 9)) break
      const r = t.slice(0, 22).map(Number)
      ;[w.pos.x, w.pos.y, w.pos.z, w.body.velocity.x, w.body.velocity.y, w.body.velocity.z].forEach((g, k) => near(g, r[k], `${what} ${"xyzXYZ"[k]}`, 1e-5))
      if (Number(main) >= 0) near(turned(w.yaw, r[7]), 0, `${what} 朝向`, 2e-3)
      assert.equal(Number(w.body.onGround), r[6], `${what} 站着`)
      const ids = w.prey.map((p) => list.indexOf(p as Mob))
      assert.deepEqual(ids, r.slice(9, 12), `${what} 盯着谁`)
      ;[...w.sideYaw, ...w.sidePitch].forEach((g, k) => near(g, r[12 + k], `${what} 头 ${k}`, 2e-3))
      assert.deepEqual([...w.next, ...w.idle], r.slice(16, 20), `${what} 下次再想、闲了几回`)
      near(w.vitals.health, r[20], `${what} 血`)
      assert.equal(w.invul, r[21], `${what} 还伤不到几 tick`)
      const spat = (t.slice(22).join(',') || '').split('+').filter(Boolean)
      assert.equal(thrown.length, spat.length, `${what} 吐了几颗`)
      spat.forEach((s, k) => {
        const q = s.split(',').map(Number)
        const b = thrown[k]
        ;[b.pos.x, b.pos.y, b.pos.z, b.velocity.x, b.velocity.y, b.velocity.z].forEach((g, j) => near(g, q[j], `${what} 头颅 ${j}`, 1e-5))
        assert.equal(Number(b.blue), q[6], `${what} 蓝的`)
      })
      skulls += thrown.splice(0).length
      w.trunk = r[8]
      ticks++
    }
  }
  if (process.env.SAY) console.log(ticks, skulls)
  assert.ok(ticks > 1500 && skulls > 15, `${ticks} tick，${skulls} 颗`)
})

test('凋灵挨打：伤不伤得到、还剩多少血、多久以后撞碎方块', () => {
  let hurt = 0
  for (const c of F.hurt) {
    const [nbt, type, by, direct, amount] = c.in
    const w = newWither(0, 100, 0)
    w.vitals.health = Number(/Health:([\d.]+)/.exec(nbt)![1])
    w.invul = Number(/Invul:(\d+)/.exec(nbt)?.[1] ?? 0)
    const mob = by === '-' ? undefined : createMob(by as MobKind, 0, 100, 0, 0)
    const did = w.hurtBy(type, Number(amount), { by: by === '-' ? undefined : by, byMob: mob })
    const [d, health, smash, idle] = c.out[0].split(',')
    const what = `${c.in.join(' ')}（${direct}）`
    assert.equal(String(did), d, what)
    near(w.vitals.health, Number(health), what, 1e-4)
    assert.equal(w.smashIn, Number(smash), what)
    assert.equal(w.idle[0], Number(idle), what)
    if (did) hurt++
  }
  assert.ok(hurt > 20)
})

test('撞碎身边哪些方块', () => {
  for (const c of F.smash) {
    const [x, y, z] = c.in[1].split(',').map(Number)
    const f = field('-')
    for (let a = -5; a <= 5; a++) for (let b = -4; b < 8; b++) for (let d = -5; d <= 5; d++) f.set.set(`${Math.floor(x) + a},${Math.floor(y) + b},${Math.floor(z) + d}`, S('stone'))
    const w = newWither(x, y, z)
    w.smashIn = 1
    w.think(f.world, f.world.hostile)
    assert.deepEqual(f.broken.sort(), c.out[0].split(';').filter(Boolean).sort(), c.in.join(' '))
  }
  // 关了 mobGriefing 就不撞
  const f = field('0,100,0,stone')
  f.world.griefing = false
  const w = newWither(0.5, 100, 0.5)
  w.smashIn = 1
  w.think(f.world, f.world.hostile)
  assert.deepEqual(f.broken, [])
})

test('头颅怎么飞：黑的和蓝的', () => {
  for (const c of F.fly) {
    const t = new ThrownItem('wither_skull', 110.5, 210, 110.5, null)
    const [x, y, z] = c.in[2].split(',').map(Number)
    const l = Math.hypot(x, y, z)
    t.velocity = { x: (x / l) * 0.1, y: (y / l) * 0.1, z: (z / l) * 0.1 }
    t.blue = c.in[1] === '1'
    const air = { shape: () => EMPTY, block: () => 0, inWater: () => false, targets: () => [], onHit: () => {} }
    c.out[0].split(';').filter(Boolean).forEach((s, i) => {
      t.tick(air)
      const q = s.split(',').map(Number)
      ;[t.pos.x, t.pos.y, t.pos.z, t.velocity.x, t.velocity.y, t.velocity.z].forEach((g, k) => near(g, q[k], `${c.in[0]} 第 ${i} tick ${k}`, 1e-5))
    })
  }
})
