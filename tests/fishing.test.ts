/**
 * v21：桶、TNT、钓鱼，还有水会冲走掉落物。
 *
 * 和原版服务端对照（tests/fixtures/fishing21.json，tools/vanilla/make-fishing-fixture.py 导出）：
 *   点着的 TNT、掉落物 16 种地形里每 tick 在哪；爆炸把旁边点着的 TNT 推多快
 *   每一个方块状态：倒水、倒岩浆、用空桶舀，会变成什么
 *   浮标：甩出去的位置和速度，飞、落水、等鱼、咬钩的每一 tick（连随机数用掉几个都一样），开阔水面，收线的速度
 *   钓上来什么：同一个种子抽到的东西、磨损、附魔都一样
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { collisionBoxes } from '../src/control/shapes'
import { explosionHit } from '../src/entity/explosion'
import { castHook, FishingHook, openWater, pullHooked, reelVelocity, type HookTarget, type HookWorld } from '../src/entity/fishing'
import { chainFuse, PrimedTnt, TNT_SIZE } from '../src/entity/tnt'
import { pour, scoop, useCauldron, type Liquid } from '../src/items/bucket'
import { ItemEntity } from '../src/items/entities'
import FISHING from '../src/items/fishingLoot.json'
import { LootTables } from '../src/items/loot'
import { BlockType, parseState, propOf, withState } from '../src/terrain/blocks'
import STATE_DEFS from '../src/terrain/stateDefs.json'
import { LegacyRandomSource } from '../src/terrain/worldgen/random/LegacyRandomSource'
import { repoPath } from './loadDatapack'

type Row = string[]
const F = JSON.parse(readFileSync(repoPath('tests/fixtures/fishing21.json'), 'utf8')) as {
  scenes: Record<string, [number, number, number, string][]>
  tnt: Row[]
  item: Row[]
  push: Row[]
  bucket: Row[]
  open: Row[]
  hook: Row[]
  launch: Row[]
  reel: Row[]
  loot: Row[]
}
const S = (s: string) => {
  const v = parseState(`minecraft:${s}`)
  assert.notEqual(v, null, s)
  return v!
}
const AIR = BlockType.air

// 和 make-fishing-fixture.py 的 place 一样摆：每个场景隔 30 格，一行 12 个，y = 0 是草方块上面那一格
const Y = -60
const cells = new Map<string, number>()
const origin: Record<string, [number, number]> = {}
Object.entries(F.scenes).forEach(([name, blocks], i) => {
  const [ox, oz] = [(i % 12) * 30, Math.floor(i / 12) * 30]
  origin[name] = [ox, oz]
  for (const [x, y, z, s] of blocks) cells.set(`${ox + x},${Y + y},${oz + z}`, S(s))
})
const [GRASS, DIRT, BEDROCK] = [S('grass_block[snowy=false]'), S('dirt'), S('bedrock')]
const block = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (y > Y - 1 || y < Y - 4 ? AIR : y === Y - 1 ? GRASS : y === Y - 4 ? BEDROCK : DIRT)
const world = { block, shape: (x: number, y: number, z: number) => collisionBoxes(block(x, y, z)) }
const nums = (s: string) => s.split(',').map(Number)
const V = ([x, y, z]: number[]) => ({ x, y, z })
const far = (a: { x: number; y: number; z: number }, b: number[]) => Math.max(Math.abs(a.x - b[0]), Math.abs(a.y - b[1]), Math.abs(a.z - b[2]))

test('原版对照：点着的 TNT 在草地、冰、粘液块、灵魂沙、蜘蛛网、水流、瀑布里每 tick 的位置', () => {
  for (const [name, start, path] of F.tnt) {
    const s = nums(start)
    const t = new PrimedTnt(s[0], s[1], s[2], 80, V(s.slice(3)))
    path.split(';').slice(0, -1).forEach((p, i) => {
      assert.equal(t.tick(world), false)
      assert.ok(far(t.pos, nums(p)) < 1e-9, `${name} 第 ${i + 1} tick：我们 ${Object.values(t.pos)}，原版 ${p}`)
    })
    assert.equal(t.tick(world), true, '第 80 tick 炸')
  }
})

test('原版对照：掉落物在同样的地形里每 tick 的位置（水会把它冲走）', () => {
  for (const [name, start, path] of F.item) {
    const s = nums(start)
    const e = new ItemEntity({ item: 'minecraft:stone', count: 1 }, V(s), V(s.slice(3)))
    path.split(';').slice(0, -1).forEach((p, i) => {
      e.tick(world)
      assert.ok(far(e.pos, nums(p)) < 1e-6, `${name} 第 ${i + 1} tick：我们 ${Object.values(e.pos)}，原版 ${p}`)
    })
  }
})

test('原版对照：爆炸把旁边点着的 TNT 推多快', () => {
  for (const [name, at, v] of F.push) {
    const [cx, cy, cz, x, y, z] = nums(at)
    // 点着的 TNT 没有“眼睛”，方向按脚下算
    const h = explosionHit(world.shape, { x: cx, y: cy, z: cz }, 4, { x, y, z }, y, TNT_SIZE.width, TNT_SIZE.height)
    assert.ok(far(h?.push ?? { x: 0, y: 0, z: 0 }, nums(v)) < 1e-9, `${name}：我们 ${h && Object.values(h.push)}，原版 ${v}`)
  }
})

test('被炸到的 TNT 引线 10..29 tick', () => {
  assert.equal(chainFuse(() => 0), 10)
  assert.equal(chainFuse(() => 0.9999), 29)
})

test('原版对照：每个状态倒水、倒岩浆、舀，变成什么', () => {
  let n = 0
  const bad: string[] = []
  for (const [name, runs] of F.bucket) {
    const states = statesOf(`minecraft:${name}`)
    let i = 0
    for (const run of runs.split(',')) {
      const [w, k] = run.split('*')
      const [water, lava, take] = w.split(' ')
      for (let j = 0; j < Number(k); j++, i++) {
        const s = states[i]
        if (s === null || /^(\w+_coral(_wall)?_fan|(tube|brain|bubble|fire|horn)_coral|sea_pickle)$/.test(name)) continue
        // 斜着的铁轨没有靠山，一碰就掉，对不了
        if (/ascending/.test(propOf(s, 'shape') ?? '')) continue
        n++
        const got = [word(s, 'water'), word(s, 'lava'), draw(s)].join(' ')
        if (got !== [water, lava, take.replace(/:air$/, ':dry')].join(' ') && got !== [water, lava, take].join(' ')) bad.push(`${name}#${i}：我们 ${got}，原版 ${w}`)
      }
    }
  }
  assert.deepEqual(bad.slice(0, 20), [], `${bad.length} 个不一样`)
  assert.ok(n > 27000, `${n}`)
})
/** 一种方块的全部状态，按原版的顺序（属性一个套一个，最后一个变得最快） */
function statesOf(name: string): (number | null)[] {
  const defs = STATE_DEFS as unknown as Record<string, { props: [string, string[]][] }>
  let list = [{ s: parseState(name)!, text: '' }]
  for (const [k, values] of defs[name]?.props ?? []) list = list.flatMap(({ text }) => values.map((v) => ({ s: 0, text: `${text},${k}=${v}` })))
  // 活珊瑚、海泡菜在我们这里永远含水，没有“干的”那种状态
  return list.map(({ s, text }) => {
    if (!text) return s
    const id = parseState(`${name}[${text.slice(1)}]`)!
    return propOf(id, 'waterlogged') === 'true' && text.includes('waterlogged=false') ? null : id
  })
}

test('原版对照：开阔水面', () => {
  for (const [name, want] of F.open) {
    const [scene, dy] = name.split('@')
    const [x, z] = origin[`open_${scene}`]
    assert.equal(String(openWater(world, x, Y + Number(dy), z)), want, name)
  }
})

test('原版对照：甩竿的位置、方向、散布的范围', () => {
  for (const [yaw, pitch, eye, at, v] of F.launch) {
    const h = castHook({ x: 8.5, y: Number(eye), z: 8.5 }, Number(yaw), Number(pitch), { nextInt: () => 0, nextFloat: () => 0, nextDouble: () => 0 })
    assert.ok(far(h.pos, nums(at)) < 1e-9, `${yaw} ${pitch}：${Object.values(h.pos)}，原版 ${at}`)
    // 散布：每个分量 × (0.6 / 长度 + 0.5 ± 0.0103365)；没有散布时的分量除一下，看比例在不在范围里
    const [a, b] = [Object.values(h.velocity), nums(v)]
    a.forEach((c, i) => {
      if (Math.abs(c) < 1e-9) return assert.ok(Math.abs(b[i]) < 1e-9)
      const l = lengthOf(Number(pitch))
      const k = b[i] / (c / (0.6 / l + 0.5))
      assert.ok(Math.abs(k - (0.6 / l + 0.5)) <= 0.0103365 + 1e-9, `${yaw} ${pitch} 第 ${i} 个：${k}`)
    })
  }
})
const lengthOf = (pitch: number) => {
  const up = Math.min(Math.max(Math.tan((pitch * Math.PI) / 180), -5), 5)
  return Math.sqrt(1 + up * up)
}

test('原版对照：浮标每一 tick（飞、撞墙、落水、漂、等鱼、咬钩），随机数用掉的个数也一样', () => {
  let bites = 0
  for (const [name, args, sync, at, path, gone, rest] of F.hook) {
    const a = nums(args)
    const r = new LegacyRandomSource(BigInt(a[2]))
    const h = new FishingHook(V(nums(at)), V(a.slice(9)), a[0], a[1])
    const seesSky = (x: number, y: number, z: number) => {
      for (let yy = y; yy < Y + 30; yy++) if (block(x, yy, z) !== AIR) return false
      return true
    }
    const w: HookWorld = {
      ...world,
      rainingAt: () => false,
      seesSky,
      targets: () => [],
      random: r,
      sync: () => {
        const q = new LegacyRandomSource(BigInt(sync))
        return () => q.nextFloat()
      },
      // 原版进水时（doWaterSplashEffect）算水花的位置，也用这个随机数：声音 2 个，气泡 6 × 3，水花 6 × 2
      fx: (kind) => {
        if (kind !== 'enter') return
        r.nextFloat()
        r.nextFloat()
        for (let i = 0; i < 30; i++) r.nextDouble()
      }
    }
    let i = 0
    for (const rec of path.split(';').slice(0, -1)) {
      const [tick, pos, vel, info] = rec.split('|')
      while (i < Number(tick)) {
        h.tick(w)
        i++
      }
      const [state, , , , open, ground, nibble, hooking, lured, dry] = info.split(',')
      const got = [h.state.toUpperCase(), h.open, h.onGround, h.nibble, h.hooking, h.lured, h.dry].join()
      const want = [state, open, ground, nibble, hooking, lured, dry].join()
      if (!h.removed) assert.equal(got, want, `${name} 第 ${tick} tick`)
      assert.ok(far(h.pos, nums(pos)) < 1e-6, `${name} 第 ${tick} tick：我们 ${Object.values(h.pos)}，原版 ${pos}`)
      assert.ok(far(h.velocity, nums(vel)) < 1e-6, `${name} 第 ${tick} tick 的速度：我们 ${Object.values(h.velocity)}，原版 ${vel}`)
      if (h.nibble > 0) bites++
    }
    if (gone === 'true' && !h.removed) {
      for (let k = 0; k < 25 && !h.tooFar(V(a.slice(3))); k++) h.tick(w)
      assert.ok(h.tooFar(V(a.slice(3))), `${name} 该没了`)
    }
    assert.equal(r.nextInt(), Number(rest), `${name} 随机数`)
  }
  assert.ok(bites > 10, `咬钩的记录 ${bites} 条`)
})

test('原版对照：收线——钓到的东西、钩住的东西飞过来多快', () => {
  for (const [at, fish, cow] of F.reel) {
    const [px, py, pz, x, y, z] = nums(at)
    assert.ok(far(reelVelocity({ x, y, z }, { x: px, y: py, z: pz }), nums(fish).slice(1)) < 1e-9)
    const h = new FishingHook({ x, y, z }, { x: 0, y: 0, z: 0 })
    const t: HookTarget = { pos: { x, y, z }, velocity: { x: 0, y: 0, z: 0 }, width: 0.9, height: 1.4, gone: () => false }
    h.hooked = t
    pullHooked(h, { x: px, y: py, z: pz })
    assert.ok(far(t.velocity, nums(cow).slice(1)) < 1e-9)
  }
})

test('原版对照：同一个种子钓上来的东西、磨损、附魔都一样', () => {
  const t = new LootTables(new Map(Object.entries(FISHING as unknown as Record<string, Record<string, unknown>>)))
  let n = 0
  for (const [luck, open, ...rows] of F.loot)
    rows.forEach((row, seed) => {
      const [want, rest] = row.split('|')
      const r = new LegacyRandomSource(BigInt(seed))
      const got = t.fishing({ luck: Number(luck), open: open === 'true', biome: 'minecraft:plains' }, r)!
      assert.equal(got.length, 1)
      const st = got[0]
      const ench = Object.entries(st.ench ?? {}).map(([k, v]) => `${k.replace('minecraft:', '')}=${v}`).sort().join(',')
      assert.equal(`${st.item.replace('minecraft:', '')} ${st.count} ${st.damage ?? 0} ${ench}`.trim(), want, `运气 ${luck}、开阔 ${open}、种子 ${seed}`)
      assert.equal(r.nextInt(), Number(rest))
      n++
    })
  assert.equal(n, 8500)
})

test('钓鱼：丛林里能钓到竹子，别处不行；没有开阔水面钓不到宝藏', () => {
  const t = new LootTables(new Map(Object.entries(FISHING as unknown as Record<string, Record<string, unknown>>)))
  const seen = (biome: string, open: boolean) => {
    const s = new Set<string>()
    for (let i = 0; i < 6000; i++) s.add(t.fishing({ luck: 0, open, biome }, new LegacyRandomSource(BigInt(i)))![0].item)
    return s
  }
  assert.ok(seen('minecraft:jungle', false).has('minecraft:bamboo'))
  const plains = seen('minecraft:plains', false)
  assert.ok(!plains.has('minecraft:bamboo') && !plains.has('minecraft:saddle') && plains.has('minecraft:lily_pad'))
  assert.ok(seen('minecraft:plains', true).has('minecraft:saddle'))
})

test('浮标钩住生物、掉落物：跟着走；它没了就掉下去', () => {
  let gone = false
  const pig: HookTarget = { pos: { x: 0.5, y: Y, z: 4 }, velocity: { x: 0, y: 0, z: 0 }, width: 0.9, height: 0.9, gone: () => gone }
  const h = new FishingHook({ x: 0.5, y: Y + 0.5, z: 0.5 }, { x: 0, y: 0.05, z: 0.9 })
  const w: HookWorld = { ...world, block: (x, y) => (y < Y ? GRASS : (void x, AIR)), shape: (x, y) => (y < Y ? collisionBoxes(GRASS) : (void x, [])), rainingAt: () => false, seesSky: () => true, targets: () => [pig], random: new LegacyRandomSource(1n) }
  for (let i = 0; i < 8; i++) h.tick(w)
  assert.equal(h.state, 'hooked')
  pig.pos = { x: 3, y: Y + 1, z: 9 }
  h.tick(w)
  assert.ok(far(h.pos, [3, Y + 1 + 0.72, 9]) < 1e-9)
  gone = true
  h.tick(w)
  assert.equal(h.state, 'flying')
})

test('炼药锅：桶装满、舀空，玻璃瓶一格一格来', () => {
  const c = (s: string, item: string) => {
    const r = useCauldron(S(s), `minecraft:${item}`)
    return r && [r.state, r.item.replace('minecraft:', '')]
  }
  assert.deepEqual(c('cauldron', 'water_bucket'), [S('water_cauldron[level=3]'), 'bucket'])
  assert.deepEqual(c('water_cauldron[level=1]', 'lava_bucket'), [S('lava_cauldron'), 'bucket'])
  assert.deepEqual(c('lava_cauldron', 'bucket'), [S('cauldron'), 'lava_bucket'])
  assert.equal(c('water_cauldron[level=2]', 'bucket'), null)
  assert.deepEqual(c('powder_snow_cauldron[level=3]', 'bucket'), [S('cauldron'), 'powder_snow_bucket'])
  assert.deepEqual(c('water_cauldron[level=1]', 'glass_bottle'), [S('cauldron'), 'potion'])
  assert.deepEqual(c('water_cauldron[level=2]', 'potion'), [S('water_cauldron[level=3]'), 'glass_bottle'])
  assert.equal(c('water_cauldron[level=3]', 'potion'), null)
  assert.equal(c('stone', 'water_bucket'), null)
})

test('掉落物：挨着的同样东西合成一堆，不超过一组；不一样的不合', () => {
  const at = (x: number, item: string, count: number, extra = {}) => new ItemEntity({ item, count, ...extra }, { x, y: 0, z: 0 }, { x: 0, y: 0, z: 0 })
  const list = [at(0, 'minecraft:dirt', 5), at(0.3, 'minecraft:dirt', 20), at(0.6, 'minecraft:dirt', 50), at(0.2, 'minecraft:stone', 1), at(3, 'minecraft:dirt', 1)]
  for (const e of list) e.mergeWith(list)
  assert.deepEqual(list.filter((e) => !e.removed).map((e) => [e.stack.item.slice(10), e.stack.count]), [['dirt', 25], ['dirt', 50], ['stone', 1], ['dirt', 1]])
})

function word(s: number, l: Liquid): string {
  const r = pour(s, l)
  if (!r) return 'n'
  if (r.state === s) return 's'
  if (r.state === BlockType.water || r.state === BlockType.lava) return 'f'
  if (r.state === withState(s, { waterlogged: 'true' })) return 'w'
  return r.state === withState(withState(s, { waterlogged: 'true' }), { lit: 'false' }) ? 'x' : '?'
}
function draw(s: number): string {
  const r = scoop(s)
  if (!r) return '-'
  return `${r.item.replace('minecraft:', '')}:${r.state === AIR ? 'air' : r.state === withState(s, { waterlogged: 'false' }) ? 'dry' : '?'}`
}
