/**
 * v27：史莱姆、女巫、末影人。
 *
 * 和原版逐个对照（tools/vanilla/make-monster-fixture.py 让原版服务端跑出来的 tests/fixtures/monsters27.json）。
 * 生物的随机数两边都换成同一条“纸带”（一串 0..1 的数循环着用），所以能一步一步对：
 *   史莱姆：哪些区块刷、多大、每种大小的属性、在平地 / 墙里 / 水里 / 台阶上每一 tick 在哪、分裂成什么样、渗浆放出几只
 *   女巫：什么时候扔哪一瓶、扔的速度，什么时候喝什么，魔法打几折
 *   末影人：能不能传送、落在哪，在不在看它，对上眼到追过来的过程，挨打躲不躲，拿哪个方块、放在哪
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { EMPTY, type Vec3 } from '../src/control/physics'
import { collisionBoxes } from '../src/control/shapes'
import { EntityManager } from '../src/entity'
import { createMob, loadMob } from '../src/entity/bestiary'
import { lineOfSight } from '../src/entity/clip'
import { Enderman, holdable, staredAt } from '../src/entity/enderman'
import type { MobPlayer, MobWorld } from '../src/entity/mob'
import type { HostileWorld, Monster } from '../src/entity/monster'
import { slimeOk, spawnMonsters, type NaturalWorld } from '../src/entity/natural'
import { makeSlime, naturalSize, oozeCount, Slime, slimeChunk } from '../src/entity/slime'
import type { ThrownItem } from '../src/entity/thrown'
import { Witch } from '../src/entity/witch'
import { LootTables } from '../src/items/loot'
import { potionOf } from '../src/items/potions'
import { BlockType, fullStateName, NAME_BY_STATE, parseState } from '../src/terrain/blocks'
import { repoPath } from './loadDatapack'

type Rows = string[][]
const VANILLA = JSON.parse(readFileSync(repoPath('tests/fixtures/monsters27.json'), 'utf8')) as {
  in: Record<string, Record<string, (string | number)[]>>
} & Record<'chunk' | 'size' | 'spawn' | 'slime' | 'split' | 'ooze' | 'witch' | 'resist' | 'tele' | 'stare' | 'ender' | 'hurt' | 'take' | 'put' | 'holdable', Rows>

const near = (a: number, b: number, eps: number, what: string) => assert.ok(Math.abs(a - b) <= eps, `${what}：${a}，原版 ${b}`)
const nums = (s: string) => s.split(',').map(Number)
const S = (s: string) => parseState(s.replaceAll('&', ','))!

/** 循环着用的随机数 */
function tape(s: string): () => number {
  const v = nums(s)
  let i = 0
  return () => v[i++ % v.length]
}

const DEFAULT_PLAYER = { held: null, alive: true, targetable: true, width: 0.6, height: 1.8 }

/** 原版的超平坦：y = -61 是草方块，下面两层泥土、一层基岩 */
function flat(blocks: string, random: () => number, player: MobPlayer | null = null, hostile: Partial<HostileWorld> = {}) {
  const set = new Map<string, number>()
  if (blocks !== '-')
    for (const b of blocks.split(';')) {
      const [x, y, z, s] = b.split(',')
      set.set(`${x},${y},${z}`, S(s))
    }
  const block = (x: number, y: number, z: number): number => set.get(`${x},${y},${z}`) ?? (y >= -60 ? BlockType.air : y === -61 ? S('minecraft:grass_block') : y > -64 ? S('minecraft:dirt') : y === -64 ? S('minecraft:bedrock') : BlockType.air)
  const shape = (x: number, y: number, z: number) => {
    const s = block(x, y, z)
    return s === BlockType.air ? EMPTY : collisionBoxes(s)
  }
  const thrown: ThrownItem[] = []
  const hits: number[] = []
  const world: MobWorld = {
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
      isDay: false, // 单独看 AI：不管太阳
      light: () => ({ sky: 15, block: 0 }),
      lineOfSight: (a: Vec3, b: Vec3) => lineOfSight(shape, a, b),
      attackPlayer: (_m, d) => (hits.push(d), true),
      ignitePlayer: () => {},
      shoot: () => {},
      explode: () => {},
      throwItem: (t) => void thrown.push(t),
      ...hostile
    }
  }
  return { world, set, thrown, hits, block }
}

/** 'x,y,z,yaw,pitch' → 玩家（原版 yaw 0 朝南；眼睛高 1.62） */
function stand(s: string, more: Partial<MobPlayer> = {}): MobPlayer {
  const [x, y, z, yaw = 0, pitch = 0] = nums(s)
  const [a, b] = [(yaw * Math.PI) / 180, (pitch * Math.PI) / 180]
  return { ...DEFAULT_PLAYER, x, y, z, eyeY: y + 1.62, look: { x: -Math.sin(a) * Math.cos(b), y: -Math.sin(b), z: Math.cos(a) * Math.cos(b) }, ...more }
}

const spawnAt = <T extends Monster>(kind: 'slime' | 'witch' | 'enderman', s: string): T => {
  const [x, y, z, yaw = 0] = nums(s)
  return createMob(kind, x, y, z, yaw) as T
}

// ---------------------------------------------------------------- 史莱姆

test('史莱姆区块：8 个种子、每个 294 个区块，和原版一样', () => {
  let n = 0
  for (const [seed, pts, bits] of VANILLA.chunk)
    pts.split(';').forEach((p, i) => {
      const [x, z] = nums(p)
      assert.equal(slimeChunk(BigInt(seed), x, z), bits[i] === '1', `种子 ${seed} 区块 ${p}`)
      n += Number(bits[i])
    })
  assert.ok(n > 180 && n < 290, `大约十分之一：${n}`)
})

test('史莱姆：每种大小的血、速度、攻击、碰撞箱、经验', () => {
  for (const [size, line] of VANILLA.size) {
    const s = makeSlime(Number(size), 0, 0, 0, 0)
    const b = s.body.body
    const got = [s.vitals.health, s.movementSpeed, s.size, b.width, b.height, b.eye, s.xpReward()]
    nums(line).forEach((v, i) => near(got[i], v, 1e-6, `大小 ${size} 第 ${i} 项`))
  }
})

test('自己刷出来的史莱姆多大', () => {
  for (const [t, size, diff] of VANILLA.spawn) assert.equal(naturalSize(tape(t), nums(diff)[1]), Number(size), t)
  // 困难难度偶尔大一号
  assert.equal(naturalSize(tape('0.05,0.01'), 0.125), 2)
  assert.equal(naturalSize(tape('0.9,0.01'), 1), 4)
})

test('史莱姆怎么跳：69 个场景每一 tick 的位置和朝向', () => {
  let worst = 0
  let steps = 0
  let reached = 0
  for (const [name, path] of VANILLA.slime) {
    const [size, at, t, ticks, player, blocks] = VANILLA.in.slime[name].map(String)
    const { world } = flat(blocks, tape(t), player === '-' ? null : stand(player))
    const target = world.player
    const s = spawnAt<Slime>('slime', at)
    s.setSize(Number(size))
    s.heading = s.yaw
    if (player !== '-') s.hasTarget = true
    const want = path.split(';')
    for (let i = 0; i < Number(ticks); i++) {
      s.tick(world)
      const [x, y, z, yaw] = nums(want[i])
      // 踩到玩家头上以后，朝哪边只差一点点就会反过来，后面的不比了
      if (target && Math.hypot(target.x - x, target.z - z) < 0.6) {
        reached++
        break
      }
      steps++
      const off = Math.hypot(s.pos.x - x, s.pos.y - y, s.pos.z - z)
      worst = Math.max(worst, off)
      assert.ok(off < 0.02, `${name} 第 ${i + 1} tick：${s.pos.x},${s.pos.y},${s.pos.z}，原版 ${want[i]}`)
      const turn = Math.abs(((((s.yaw - yaw + 180) % 360) + 360) % 360) - 180)
      assert.ok(turn < 0.6, `${name} 第 ${i + 1} tick 朝向 ${s.yaw}，原版 ${yaw}`)
    }
  }
  console.log(`史莱姆：比了 ${steps} tick，位置最多差 ${worst.toExponential(1)} 格；${reached} 只跳到了玩家那里`)
  assert.ok(steps > 11000)
})

test('史莱姆分裂：几只、多大、在哪、朝哪', () => {
  for (const [size, at, t, out] of VANILLA.split) {
    const s = spawnAt<Slime>('slime', at)
    s.setSize(Number(size))
    const kids = s.offspring(tape(t)) as Slime[]
    const want = out ? out.split(';') : []
    assert.equal(kids.length, want.length, `大小 ${size}`)
    const text = (k: Slime) => `${k.size}@${k.pos.x.toFixed(4)},${k.pos.y.toFixed(4)},${k.pos.z.toFixed(4)},${k.yaw.toFixed(2)}/${k.vitals.health}`
    const theirs = want.map((w) => {
      const [, n, p, hp] = /^(\d+)@(.*)\/(.*)$/.exec(w)!
      const [x, y, z, yaw] = nums(p)
      return `${n}@${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)},${yaw.toFixed(2)}/${Number(hp)}`
    })
    assert.deepEqual(kids.map(text).sort(), theirs.sort())
  }
})

test('渗浆：周围史莱姆多了就放不出来', () => {
  for (const [near, n] of VANILLA.ooze) assert.equal(oozeCount(Number(near)), Number(n), `旁边有 ${near} 只`)
})

// ---------------------------------------------------------------- 女巫

test('女巫扔药水：60 个场景，第几 tick 扔、扔哪一瓶、从哪扔、多快', () => {
  let n = 0
  for (const [name, line] of VANILLA.witch) {
    if (!name.startsWith('throw')) continue
    const [at, t, ticks, player, victim] = VANILLA.in.witch[name].map(String)
    const [hp, ...fx] = victim.split(',')
    const { world, thrown } = flat('-', tape(t), stand(player, { health: Number(hp), hasEffect: (e) => fx.includes(e) }))
    const w = spawnAt<Witch>('witch', at)
    w.hasTarget = true
    const got: string[] = []
    const speeds: Vec3[] = []
    for (let i = 1; i <= Number(ticks); i++) {
      w.tick(world)
      for (const o of thrown.splice(0)) {
        got.push(`${i}!splash_potion:${potionOf(o.stack)!.slice(10)}`)
        speeds.push({ ...o.velocity })
      }
    }
    const want = line.split(';').filter((s) => s.includes('!'))
    assert.deepEqual(got, want.map((s) => s.split('@')[0]), name)
    // 原版的散布用的是另一种随机数（高斯），纸带对不上；速度比大小和大致方向
    want.forEach((s, i) => {
      const [vx, vy, vz] = nums(s.split('/')[1])
      const v = speeds[i]
      near(Math.hypot(v.x, v.y, v.z), 0.75, 1e-6, `${name} 速度`)
      const dot = (v.x * vx + v.y * vy + v.z * vz) / Math.hypot(v.x, v.y, v.z) / Math.hypot(vx, vy, vz)
      assert.ok(dot > 0.93, `${name} 方向差太多：${dot}`)
      n++
    })
  }
  assert.ok(n > 100)
})

test('女巫喝药：什么时候喝哪一瓶、喝多久、喝完血和效果', () => {
  for (const [name, line] of VANILLA.witch) {
    if (!name.startsWith('drink')) continue
    const [at, t, ticks, , , me, blocks] = VANILLA.in.witch[name].map(String)
    const { world } = flat(blocks, tape(t))
    const w = spawnAt<Witch>('witch', at)
    const [hp, fire] = nums(me)
    w.vitals.health = hp
    if (fire) w.vitals.fireTicks = fire
    const got: string[] = []
    let last = ''
    for (let i = 1; i <= Number(ticks); i++) {
      w.tick(world)
      const fx = [...w.vitals.effects].map(([k, e]) => `${k},${e.amplifier}`).sort().join('&')
      const s = `${w.drinking ? `potion:${potionOf(w.drinking)!.slice(10)}` : '-'}|${w.vitals.health.toFixed(1)}|${fx}|${Number(w.movementSpeed.toFixed(6))}`
      if (s !== last) got.push(`${i}=${s}`)
      last = s
    }
    const want = line.split(';').filter(Boolean).map((s) => s.replace(/\|(0|0\.25)(\.0)?$/, '|$1'))
    assert.deepEqual(got, want, name)
  }
})

test('女巫不太怕魔法', () => {
  for (const [type, left] of VANILLA.resist) {
    const w = spawnAt<Witch>('witch', '0,0,0')
    w.hurtBy(type === 'own' ? 'indirect_magic' : type, type === 'own' ? 0 : 10)
    assert.equal(w.vitals.health, Number(left), type)
  }
})

// ---------------------------------------------------------------- 末影人

test('末影人传送：120 个地方，能不能去、落在哪', () => {
  let ok = 0
  for (const [at, to, blocks, can, where] of VANILLA.tele) {
    const { world } = flat(blocks, tape('0.5'))
    const e = spawnAt<Enderman>('enderman', at)
    const [x, y, z] = nums(to)
    assert.equal(e.teleportTo(world, x, y, z), can === 'true', `${at} → ${to} ${blocks}`)
    const [wx, wy, wz] = nums(where)
    near(e.pos.x, wx, 1e-6, 'x')
    near(e.pos.y, wy, 1e-6, `${to} ${blocks} y`)
    near(e.pos.z, wz, 1e-6, 'z')
    if (can === 'true') ok++
  }
  assert.ok(ok > 30)
})

test('在不在看末影人：220 个角度、距离、隔着东西、戴着南瓜', () => {
  let yes = 0
  for (const [at, player, head, blocks, looking] of VANILLA.stare) {
    const { world } = flat(blocks, tape('0.5'))
    const p = stand(player, { head: head === '-' ? null : `minecraft:${head}` })
    const [x, y, z] = nums(at)
    assert.equal(staredAt(p, { x, y: y + 2.55, z }, (a, b) => lineOfSight(world.shape, a, b)), looking === 'true', `${at} ${player} ${head} ${blocks}`)
    if (looking === 'true') yes++
  }
  assert.ok(yes > 50)
})

test('和末影人对上眼：3 个目标 tick 以后才翻脸，移开就没事；4 格内盯着它传送走，16 格外传送过来', () => {
  for (const [name, line] of VANILLA.ender) {
    const [at, t, ticks, player] = VANILLA.in.ender[name].map(String)
    const acts = player.split(';').map((a) => a.split('/'))
    // 原版的探针里世界时间不走，它不会走路（只会传送），这里也不让它走
    const f = flat('-', tape(t))
    const e = spawnAt<Enderman>('enderman', at)
    ;(e as unknown as { navigate(): boolean }).navigate = () => false
    const got: string[] = []
    let last = ''
    for (let i = 1; i <= Number(ticks); i++) {
      for (const [n, p] of acts) if (Number(n) === i) f.world.player = stand(p)
      e.tick(f.world)
      const r = (v: number) => String(Math.round(v * 1e3) / 1e3)
      const s = `${e.hasTarget ? 1 : 0}|${r(e.pos.x)},${r(e.pos.y)},${r(e.pos.z)}|${r(e.movementSpeed)}|${e.hasTarget ? 1 : 0}${e.stared ? 1 : 0}`
      if (s !== last) got.push(`${i}=${s}`)
      last = s
    }
    const want = line.split(';').filter(Boolean).map((s) => {
      const [a, pos, speed, flags] = s.split('|')
      const r = (v: string) => String(Math.round(Number(v) * 1e3) / 1e3)
      return `${a}|${pos.split(',').map(r).join()}|${r(speed)}|${flags}`
    })
    assert.deepEqual(got, want, name)
  }
})

test('末影人挨打：箭、药水瓶躲开，水瓶照疼，淹着烫着大多会传送走', () => {
  for (const [name, how, t, ok, hp, where] of VANILLA.hurt) {
    const r = tape(t)
    const { world } = flat('-', r)
    // 真的伤到了，原版先叫一声，音调用掉两个随机数
    if (/^(drown|generic|splash_potion:water)$/.test(how)) r(), r()
    const e = spawnAt<Enderman>('enderman', '40.5,-60,40.5')
    ;(e as unknown as { world: MobWorld }).world = world
    const hurt =
      how === 'arrow' ? e.hurtBy('arrow', 3)
      : how === 'player' ? e.hurtBy('player_attack', 3, { byPlayer: true })
      : how.startsWith('splash') ? e.hurtBy('indirect_magic', 3, { potion: how.endsWith('water') ? 'water' : 'other' })
      : e.hurtBy(how, 3)
    assert.equal(hurt, ok === 'true', `${name} ${how} ${t}`)
    assert.equal(e.vitals.health, Number(hp), `${name} ${how} ${t} 血`)
    nums(where).forEach((v, i) => near([e.pos.x, e.pos.y, e.pos.z][i], v, 1e-6, `${name} ${how} ${t}`))
  }
})

test('末影人拿得走哪些方块', () => {
  const have = new Set<string>()
  for (let s = 0; s < NAME_BY_STATE.length; s++) if (NAME_BY_STATE[s] && holdable(s)) have.add(NAME_BY_STATE[s].slice(10))
  assert.equal([...have].sort().join(' '), VANILLA.holdable[0][0])
})

test('末影人拿方块、放方块：各 150 个地方', () => {
  let took = 0
  let put = 0
  const cell = (e: Enderman, key: string) => {
    const [x, y, z] = key.split(',').map(Number)
    return `${x - Math.floor(e.pos.x)},${y - Math.floor(e.pos.y)},${z - Math.floor(e.pos.z)}`
  }
  const run = (kind: 'take' | 'put') => {
    for (const [at, t, blocks, held, , after, diff] of VANILLA[kind]) {
      const r = tape(t)
      r() // 原版先抽一个数看这次做不做
      const f = flat(blocks, r)
      const e = spawnAt<Enderman>('enderman', at)
      if (held !== '-') e.carried = S(held)
      const changed: string[] = []
      f.world.setBlock = (x, y, z, s) => void changed.push(`${cell(e, `${x},${y},${z}`)}=${fullStateName(s).replace('minecraft:', '')}`)
      if (kind === 'take') took += Number(e.takeBlock(f.world))
      else put += Number(e.placeBlock(f.world))
      // 原版的旁边的方块会跟着变（草没了底下的掉下来、雪草方块变回来），那是方块更新的事，这里只看它自己动的那一格
      const own = diff.split(';').filter((d) => d && (!changed.length || d.split('=')[0] === changed[0].split('=')[0]))
      assert.equal(changed.filter((c) => !/=air$/.test(c) || kind === 'take').join(';'), own.join(';'), `${kind} ${at} ${t} ${held} ${blocks}`)
      assert.equal(e.carried === null ? '-' : fullStateName(e.carried).replace('minecraft:', ''), after, `${kind} ${at} ${t} 手里`)
    }
  }
  run('take')
  run('put')
  assert.ok(took > 20 && put > 30, `${took} ${put}`)
})

test('正好斜着穿过格子的棱：先走哪一格看最后一位小数，和原版一样', () => {
  // 原版末影人站在 (8, 8)、伸手拿 (10, 6)：旁边的石头 (8, 7) 和南瓜 (9, 6) 都没挡住它
  const f = flat('8,-60,7,minecraft:stone;9,-60,6,minecraft:pumpkin;10,-60,6,minecraft:pumpkin', tape('0.924,0.258,0.001'))
  const e = spawnAt<Enderman>('enderman', '8.657,-60,8.351')
  assert.equal(e.takeBlock(f.world), true)
  assert.equal(f.block(10, -60, 6), BlockType.air)
})

// ---------------------------------------------------------------- 放在一起跑（不和原版逐 tick 对照的部分）

test('史莱姆在哪刷：沼泽看高度、月亮、亮度，别处只在史莱姆区块的地下', () => {
  const [cx, cz] = [...Array(400).keys()].map((i) => [i % 20, Math.floor(i / 20)]).find(([x, z]) => slimeChunk(42n, x, z))!
  const [ox, oz] = [...Array(400).keys()].map((i) => [i % 20, Math.floor(i / 20)]).find(([x, z]) => !slimeChunk(42n, x, z))!
  const rate = (o: { x: number; y: number; z: number; swamp?: boolean; moon?: number; block?: number }) => {
    let r = 0
    const random = () => (r = (r * 16807 + 11) % 2147483647) / 2147483647
    r = 12345
    const { world } = flat('-', random, null, { skyDarken: 11, light: () => ({ sky: 0, block: o.block ?? 0 }) })
    let n = 0
    for (let i = 0; i < 20000; i++) if (slimeOk({ slimy: () => !!o.swamp, seed: 42n, moonPhase: o.moon ?? 0, random, hostile: world.hostile! }, o.x, o.y, o.z)) n++
    return n / 20000
  }
  const [x, z, a, b] = [cx * 16 + 3, cz * 16 + 3, ox * 16 + 3, oz * 16 + 3]
  near(rate({ x, y: 20, z }), 0.1, 0.01, '史莱姆区块')
  near(rate({ x, y: 20, z, block: 15 }), 0.1, 0.01, '史莱姆区块再亮也刷')
  assert.equal(rate({ x, y: 40, z }), 0, 'y 40 以上不刷')
  assert.equal(rate({ x: a, y: 20, z: b }), 0, '别的区块不刷')
  near(rate({ x: a, y: 60, z: b, swamp: true }), 0.5, 0.015, '沼泽满月')
  near(rate({ x: a, y: 60, z: b, swamp: true, moon: 2 }), 0.25, 0.015, '沼泽半月')
  assert.equal(rate({ x: a, y: 60, z: b, swamp: true, moon: 4 }), 0, '沼泽新月一只都没有')
  assert.equal(rate({ x: a, y: 50, z: b, swamp: true }), 0)
  assert.equal(rate({ x: a, y: 70, z: b, swamp: true }), 0)
  near(rate({ x: a, y: 60, z: b, swamp: true, block: 7 }), 0.5 / 8, 0.01, '亮度 7')
})

function natural(list: string[], o: Partial<NaturalWorld> = {}): Monster[] {
  const out: Monster[] = []
  const f = flat('-', Math.random, null, { light: () => ({ sky: 0, block: 0 }), skyDarken: 11 })
  const w: NaturalWorld = {
    hostile: f.world.hostile!,
    difficulty: 'normal',
    minY: -64,
    state: f.block,
    surface: () => -61,
    monsters: () => list.map((type) => ({ type: `minecraft:${type}`, weight: 1, minCount: 4, maxCount: 4 })),
    chunks: () => [[2, 2], [3, 2], [2, 3], [-3, -3], [-4, 2], [3, -4]],
    players: [{ x: 0, y: -60, z: 0 }],
    spawn: { x: 1000, z: 1000 },
    seed: 42n,
    moonPhase: 0,
    mobs: [],
    random: Math.random,
    ...o
  }
  for (let i = 0; i < 4000 && out.length < 160; i++) {
    out.push(...spawnMonsters(w))
    w.mobs = []
  }
  return out
}

test('自己刷怪：女巫、末影人、各种大小的史莱姆；mod 能拦', () => {
  const got = natural(['witch', 'enderman'])
  assert.ok(got.some((m) => m instanceof Witch) && got.some((m) => m instanceof Enderman))
  const slimes = natural(['slime'], { chunks: () => [...Array(441).keys()].map((i) => [(i % 21) - 10, Math.floor(i / 21) - 10] as [number, number]).filter(([x, z]) => slimeChunk(42n, x, z) && Math.hypot(x, z) > 2) }) as Slime[]
  assert.ok(slimes.length >= 100)
  assert.deepEqual([...new Set(slimes.map((s) => s.size))].sort(), [1, 2, 4])
  for (const s of slimes) assert.ok(slimeChunk(42n, Math.floor(s.pos.x) >> 4, Math.floor(s.pos.z) >> 4))
  assert.equal(natural(['witch'], { allow: () => false }).length, 0)
})

test('打死一只大的：变成几只小的，最小的才掉黏液球；存档读回来大小、手里的方块都在', () => {
  const drops: string[] = []
  const f = flat('-', Math.random)
  const em = new EntityManager({ ready: () => true, world: () => f.world, addDrop: (d) => drops.push(d.stack.item) })
  let n = 0
  for (let round = 0; round < 6; round++) {
    const big = em.summon('slime', 8.5, -60, 8.5) as Slime
    big.setSize(4)
    for (let i = 0; i < 2000 && em.mobs.length; i++) {
      for (const m of em.mobs) if (!m.dead && m.hurtBy('player_attack', 100, { byPlayer: true })) n++
      em.tick()
    }
    assert.equal(em.mobs.length, 0)
  }
  // 每一轮：1 只大的 → 2..4 只中的 → 每只 2..4 只小的，一共 7..21 只
  assert.ok(n >= 42 && n <= 126, String(n))
  assert.ok(drops.length > 0 && drops.every((d) => d === 'minecraft:slime_ball'))
  const s = loadMob(JSON.parse(JSON.stringify(makeSlime(4, 1, 2, 3, 0).toJSON()))) as Slime
  assert.deepEqual([s.size, s.vitals.health, s.body.body.width], [4, 16, 0.52 * 4])
  const e = createMob('enderman', 1, 2, 3) as Enderman
  e.carried = S('minecraft:tnt[unstable=false]')
  assert.equal(e.persistent, true)
  const back = loadMob(JSON.parse(JSON.stringify(e.toJSON()))) as Enderman
  assert.equal(back.carried, e.carried)
  assert.ok(loadMob(createMob('witch', 0, 0, 0).toJSON()) instanceof Witch)
})

test('战利品表的 slime.size 条件', () => {
  const t = new LootTables(new Map([['minecraft:entities/slime', { type: 'minecraft:entity', pools: [{ rolls: 1, conditions: [{ condition: 'minecraft:entity_properties', entity: 'this', predicate: { type_specific: { type: 'minecraft:slime', size: 1 } } }], entries: [{ type: 'minecraft:item', name: 'minecraft:slime_ball' }] }] }]]) as never)
  const ctx = { kind: 'slime', onFire: false, color: 'white', sheared: false }
  assert.equal(t.entityDrops('minecraft:entities/slime', { ...ctx, size: 1 } as never)?.length, 1)
  assert.equal(t.entityDrops('minecraft:entities/slime', { ...ctx, size: 2 } as never)?.length, 0)
})

test('史莱姆贴着人才掉血，最小的不疼', () => {
  for (const [size, dist, want] of [[2, 1, 2], [4, 1.5, 4], [1, 0.3, 0], [2, 4, 0]] as const) {
    const f = flat('-', () => 0.5, stand(`${8.5 + dist},-60,8.5`))
    const s = makeSlime(size, 8.5, -60, 8.5, 0)
    s.tick(f.world)
    assert.deepEqual(f.hits, want ? [want] : [], `大小 ${size} 隔着 ${dist}`)
  }
})

test('末影人：走过来打人 7 点；大白天忘了；淋雨掉血；关了 mobGriefing 不搬方块', () => {
  const f = flat('-', () => 0.5, stand('12.5,-60,8.5,0,0'))
  const e = createMob('enderman', 8.5, -60, 8.5) as Enderman
  e.tick(f.world)
  assert.equal(e.hasTarget, false)
  e.hurtBy('player_attack', 1, { byPlayer: true })
  assert.equal(e.hasTarget, true)
  for (let i = 0; i < 60; i++) e.tick(f.world)
  assert.ok(f.hits.length >= 1 && f.hits.every((h) => h === 7), String(f.hits))
  // 白天、露天、追了 600 tick 以后：迟早传送走，不追了（纸带里要有很小的数）
  let i = 0
  const day = flat('-', () => [0.01, 0.6, 0.7, 0.8][i++ % 4], null, { isDay: true, attackPlayer: () => true })
  const d = createMob('enderman', 8.5, -60, 8.5) as Enderman
  for (let k = 0; k < 599; k++) d.tick(day.world)
  const at = { ...d.pos }
  for (let k = 0; k < 40; k++) d.tick(day.world)
  assert.ok(Math.hypot(d.pos.x - at.x, d.pos.z - at.z) > 3, '传送走了')
  // 淋雨
  const wet = flat('-', () => 0.05)
  wet.world.rainingAt = () => true
  const w = createMob('enderman', 8.5, -60, 8.5) as Enderman
  for (let k = 0; k < 25; k++) w.tick(wet.world)
  assert.equal(w.vitals.health, 40 - 3, '半秒 1 点')
  const g = flat('9,-60,8,minecraft:dirt;8,-60,9,minecraft:dirt;7,-60,8,minecraft:dirt;8,-60,7,minecraft:dirt', Math.random)
  g.world.griefing = false
  const m = createMob('enderman', 8.5, -60, 8.5) as Enderman
  ;(m as unknown as { navigate(): boolean }).navigate = () => false
  for (let k = 0; k < 3000; k++) m.tick(g.world)
  assert.equal(m.carried, null)
  g.world.griefing = true
  for (let k = 0; k < 6000 && m.carried === null; k++) m.tick(g.world)
  assert.ok(m.carried !== null, '搬走了一块')
})
