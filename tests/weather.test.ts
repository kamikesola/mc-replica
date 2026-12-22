/**
 * v20：天气。和原版服务端用同一个种子对照：天气循环、天黑的程度、每种群系的降水、积雪结冰、炼药锅、耕地淋雨、火、闪电。
 *
 * tests/fixtures/weather20.json 由 tools/vanilla/make-weather-fixture.py 生成（怎么跑的见 WeatherDump.java）。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { serverSkyDarken, skyColor, skyDarken, cloudColor, lightmap } from '../src/sky/formulas'
import { FULL_CUBE } from '../src/control/physics'
import { Mob, type MobWorld } from '../src/entity/mob'
import { darkEnoughToSpawn, Monster } from '../src/entity/monster'
import { BLOCK_OF, BlockType, fullStateName, parseState, propOf, NAME_BY_BLOCK } from '../src/terrain/blocks'
import Chunk from '../src/terrain/chunk/Chunk'
import { Redstone } from '../src/terrain/redstone'
import { BURN_ODDS, Fire, fireState, IGNITE_ODDS, ignitable, isFire, type FireWorld } from '../src/terrain/fire'
import { Growth } from '../src/terrain/growth'
import { LIGHT_BLOCK } from '../src/terrain/light/LightEngine'
import { neighborUpdates } from '../src/terrain/placement'
import { cos } from '../src/terrain/worldgen/math/Mth'
import { LegacyRandomSource } from '../src/terrain/worldgen/random/LegacyRandomSource'
import { WeatherSystem } from '../src/weather'
import { Weather } from '../src/weather/cycle'
import { LightningBolt, lightningTarget, type LightningWorld } from '../src/weather/lightning'
import { MOTION_BLOCKING, precipitationAt, rainingAt, tickPrecipitation, type Climate, type PrecipitationWorld } from '../src/weather/precipitation'
import { repoPath } from './loadDatapack'

type Block = [number, number, number, string]
interface Scene {
  blocks: Block[]
  biome?: string
  dy?: number
}
const F = JSON.parse(readFileSync(repoPath('tests/fixtures/weather20.json'), 'utf8')) as {
  scenes: Record<string, Scene>
  biome: [string, string, string, 'none' | 'frozen', string][]
  darken: [string, string, string, string, string, string][]
  cycle: [string, string][]
  run: string[][]
  firestate: [string, string][]
  israin: [string, string][]
  target: [string, string][]
}
const f32 = Math.fround
const S = (n: string) => {
  const s = parseState(n.includes(':') ? n : `minecraft:${n}`)
  assert.ok(s !== undefined, n)
  return s
}
const rnd = (seed: number) => new LegacyRandomSource(BigInt(seed))

const CLIMATE = new Map<string, Climate>(F.biome.map(([id, t, p, m]) => [id, { id: `minecraft:${id}`, temperature: Number(t), temperatureModifier: m, precipitation: p === 'true' }]))

test('降水：65 种群系各 40 个位置，下雨、下雪还是什么都没有，和原版相同', () => {
  let n = 0
  for (const [id, , , , list] of F.biome)
    for (const e of list.split(';').filter(Boolean)) {
      const [x, y, z, want] = e.split(',')
      assert.equal(precipitationAt(CLIMATE.get(id)!, +x, +y, +z)[0].toUpperCase(), want, `${id} ${e}`)
      n++
    }
  assert.equal(n, 65 * 40)
})

test('天黑的程度：576 个 时间 × 雨 × 雷 的组合，和原版相同', () => {
  for (const [t, rain, thunder, want, raining, thundering] of F.darken) {
    const w = new Weather()
    w.rainLevel = w.prevRainLevel = f32(+rain)
    w.thunderLevel = w.prevThunderLevel = f32(+thunder)
    assert.equal(serverSkyDarken(+t, cos, w.rain(), w.thunder()), +want, `${t} ${rain} ${thunder}`)
    assert.equal(String(w.isRaining), raining)
    assert.equal(String(w.isThundering), thundering)
  }
  // 大晴天中午 0；下雨 3，怪物还是会晒着火、睡不了觉；雷暴 5，中午也能睡
  assert.deepEqual([[0, 0], [1, 0], [1, 1]].map(([r, t]) => serverSkyDarken(6000, cos, r, t)), [0, 3, 5])
})

test('天气循环：12 组，一共 200 多万 tick，什么时候开始、停、倒计时、程度，和原版同一个种子逐个相同', () => {
  let ticks = 0
  let switches = 0
  for (const [head, body] of F.cycle) {
    const [seed, clear, thunder, rain, th, ra, n] = head.split(',').map(Number)
    const w = new Weather()
    const r = rnd(seed)
    Object.assign(w, { clearTime: clear, thunderTime: thunder, rainTime: rain, thundering: th === 1, raining: ra === 1 })
    const rows = new Map(body.split(';').filter(Boolean).map((e) => [Number(e.split(',')[0]), e]))
    let last = ''
    for (let t = 1; t <= n; t++) {
      w.tick(r)
      const now = `${+w.thundering},${+w.raining},${+w.isRaining},${+w.isThundering}`
      const row = rows.get(t)
      if (now !== last) assert.ok(row, `${head}：第 ${t} tick 不该变成 ${now}`)
      if (row) {
        const p = row.split(',')
        assert.equal([t, w.clearTime, w.thunderTime, w.rainTime, now].join(','), p.slice(0, 8).join(','), head)
        assert.ok(Math.abs(w.rainLevel - +p[8]) < 1e-6 && Math.abs(w.thunderLevel - +p[9]) < 1e-6, `${head} ${row} ${w.rainLevel} ${w.thunderLevel}`)
        switches++
      }
      last = now
    }
    ticks += n
  }
  assert.ok(ticks > 2_000_000 && switches > 300, `${ticks} ${switches}`)
})

// ---------------------------------------------------------------- 超平坦世界

const FLOOR: Record<number, number> = { [-1]: S('grass_block'), [-2]: S('dirt'), [-3]: S('dirt'), [-4]: S('bedrock') }

/** 场景：y = 0 是草方块上面那一格 */
function world(sc: Scene, raining: boolean) {
  const cells = new Map<string, number>()
  const glow = sc.blocks.find((b) => b[3] === 'glowstone')
  const w = {
    minY: -4,
    height: 384,
    cells,
    get: (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? FLOOR[y] ?? BlockType.air,
    put: (x: number, y: number, z: number, s: number) => void cells.set(`${x},${y},${z}`, s),
    set: (x: number, y: number, z: number, s: number) => {
      w.put(x, y, z, s)
      neighborUpdates({ get: w.get, light: w.light }, (nx, ny, nz, ns) => w.put(nx, ny, nz, ns), x, y, z)
    },
    light: (x: number, y: number, z: number) => {
      let sky = 15
      for (let yy = y + 1; yy < 20; yy++) sky = Math.min(sky, 15 - Math.max(0, LIGHT_BLOCK[w.get(x, yy, z)]))
      return { sky, block: glow ? Math.max(0, 15 - Math.abs(x - glow[0]) - Math.abs(y - glow[1]) - Math.abs(z - glow[2])) : 0 }
    },
    top: (x: number, z: number) => {
      for (let y = 20; y >= -4; y--) if (MOTION_BLOCKING[w.get(x, y, z)]) return y + 1
      return -4
    },
    climate: () => CLIMATE.get(sc.biome ?? 'plains')!,
    rainingAt: (x: number, y: number, z: number) => rainingAt(w as PrecipitationWorld, raining, x, y, z),
    difficulty: () => 2,
    humid: () => sc.biome === 'jungle'
  }
  for (const [x, y, z, s] of sc.blocks) w.put(x, y, z, S(s))
  return w
}

const norm = (state: string) => state.replaceAll('minecraft:', '').replace(/\[(.*)\]/, (_, p: string) => `[${p.split(',').sort().join(',')}]`)

/** 跑完以后变了的格子（相对被操作的那一格），和原版那边的写法一样 */
function changes(w: ReturnType<typeof world>, before: Map<string, number>, dy: number): string[] {
  const out: string[] = []
  for (const [k, s] of w.cells) {
    const [x, y, z] = k.split(',').map(Number)
    const was = before.get(k) ?? FLOOR[y] ?? BlockType.air
    if (was !== s) out.push(`${x},${y - dy},${z}=${norm(fullStateName(s))}`)
  }
  return out.sort()
}

/** 原版每放一团火，火用世界的随机数抽一次“下次什么时候动”；擦铜也用它，所以这里要照样抽掉 */
const lightning = (w: ReturnType<typeof world>, worldRandom: LegacyRandomSource): LightningWorld & { hits: number } => ({
  hits: 0,
  get: w.get,
  set: (x, y, z, s) => {
    w.set(x, y, z, s)
    if (isFire(s)) worldRandom.nextInt(10)
  },
  spreadsFire: () => true,
  fireTick: () => true,
  powerRod: (x, y, z, s) => w.set(x, y, z, s),
  hurt() {
    this.hits++
  }
})

function replay(filter: RegExp): number {
  const bad: string[] = []
  let n = 0
  for (const [key, seed, after, want, ...extra] of F.run) {
    const [name, when] = key.split('@')
    if (!filter.test(name)) continue
    n++
    const sc = F.scenes[name]
    const dy = sc.dy ?? 0
    const raining = when !== 'dry'
    const w = world(sc, raining)
    const before = new Map(w.cells)
    const r = rnd(+seed)
    if (name.startsWith('fire_')) {
      const s = w.get(0, dy, 0)
      if (BLOCK_OF[s] === S('fire')) new Fire(w as FireWorld, rnd(1)).burn(0, dy, 0, s, r)
    } else if (name.startsWith('farm_')) new Growth({ ...w, skyDarken: () => 0, drop: () => {} }).randomTick(0, dy, 0, w.get(0, dy, 0), r)
    else if (name.startsWith('bolt_')) {
      const b = new LightningBolt(0.5, dy, 0.5, rnd(0))
      Object.assign(b, { random: r, flashes: r.nextInt(3) + 1 })
      const wr = rnd(+seed + 1000)
      const lw = lightning(w, wr)
      const seen: string[] = []
      while (!b.removed) {
        b.tick(lw, wr)
        seen.push(`${b.life}/${b.flashes}`)
      }
      if (seen.join(' ') !== extra[0]) bad.push(`${key} #${seed} 闪的次数 ${seen.join(' ')} ≠ ${extra[0]}`)
      // 牛：点着 160 tick，以后每挨一下再加 1
      if (159 + lw.hits !== +extra[2]) bad.push(`${key} #${seed} 挨了 ${lw.hits} 下 ≠ ${+extra[2] - 159}`)
      if ((wr.nextInt() | 0) !== +extra[3]) bad.push(`${key} #${seed} 擦铜用掉的随机数个数不一样`)
    } else tickPrecipitation(w as PrecipitationWorld, 0, 0, raining, when === 'rain3' ? 3 : when === 'rain8' ? 8 : 1, r)
    const got = changes(w, before, dy).join(';')
    const exp = want.split(';').filter(Boolean).map(norm).sort().join(';')
    if (got !== exp) bad.push(`${key} #${seed}\n   我们 ${got}\n   原版 ${exp}`)
    else if ((r.nextInt() | 0) !== +after) bad.push(`${key} #${seed} 消耗的随机数个数不一样`)
  }
  assert.equal(bad.length, 0, `${bad.length} / ${n} 不同：\n${bad.slice(0, 8).join('\n')}`)
  return n
}

test('火：变老、熄灭、烧掉、蔓延、被雨浇灭，和原版同一个种子逐格相同', () => assert.ok(replay(/^fire_/) > 1000))
test('积雪、结冰、炼药锅接雨雪：和原版逐格相同', () => assert.ok(replay(/^(snow|cauldron)_/) > 1000))
test('耕地淋雨变湿：头顶没东西挡着、群系下的是雨', () => assert.ok(replay(/^farm_/) === 16))
test('闪电：闪几下、点了哪些火、避雷针通电、铜擦掉氧化，和原版同一个种子相同', () => assert.ok(replay(/^bolt_/) >= 200))

test('isRainingAt、点火的样子、避雷针：和原版相同', () => {
  for (const [key, want] of F.israin) {
    const [name, when] = key.split('@')
    assert.equal(String(world(F.scenes[name], when === 'rain').rainingAt(0, 0, 0)), want, key)
  }
  for (const [name, want] of F.firestate) assert.equal(norm(fullStateName(fireState(world(F.scenes[`state_${name}`], false), 0, 0, 0))), norm(want), name)
  for (const [name, want] of F.target) {
    const sc = F.scenes[`target_${name}`]
    if (name === 'none' || name === 'glass') continue // 原版那边会找到隔壁场景的避雷针
    const w = world(sc, true)
    const top = w.top(0, 0)
    const at = lightningTarget(
      {
        ...w,
        surface: (x, z) => {
          for (let y = 20; y >= -4; y--) if (w.get(x, y, z) !== BlockType.air) return y + 1
          return -4
        },
        rods: () => sc.blocks.filter((b) => b[3].startsWith('lightning_rod')).map((b) => [b[0], b[1], b[2]] as [number, number, number]),
        living: () => []
      },
      0,
      0,
      rnd(1)
    )!
    assert.deepEqual([at[0], at[1] - (name === 'tower' ? 6 : 0), at[2]].join(','), want, `${name} ${top}`)
  }
})

test('没有避雷针时：劈附近看得到天的生物，没有就劈地面', () => {
  const w = world({ blocks: [] }, true)
  const t = { ...w, surface: () => 0, rods: () => [] as [number, number, number][] }
  assert.deepEqual(lightningTarget({ ...t, living: () => [] }, 3, 4, rnd(1)), [3, 0, 4])
  assert.deepEqual(lightningTarget({ ...t, living: () => [[2, 0, 5]] }, 3, 4, rnd(1)), [2, 0, 5])
})

test('一场火：木屋烧光，石头屋没事；关掉 doFireTick 就一直是原样', () => {
  const planks: Block[] = []
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) for (let y = 0; y < 4; y++) if (Math.max(Math.abs(x), Math.abs(z)) === 2 || y === 3) planks.push([x, y, z, 'oak_planks'])
  const run = (block: string, enabled: boolean) => {
    const w = world({ blocks: planks.map(([x, y, z]) => [x, y, z, block]) }, false)
    const fire = new Fire(
      {
        ...w,
        set: (x, y, z, s) => {
          w.set(x, y, z, s)
          for (let d = 0; d < 7; d++) {
            const [nx, ny, nz] = [[x, y, z], [x + 1, y, z], [x - 1, y, z], [x, y + 1, z], [x, y - 1, z], [x, y, z + 1], [x, y, z - 1]][d]
            fire.changed(nx, ny, nz, w.get(nx, ny, nz))
          }
        }
      } as FireWorld,
      rnd(7)
    )
    fire.enabled = enabled
    const s = ignitable(w, 0, 0, 1)!
    w.set(0, 0, 1, s)
    fire.changed(0, 0, 1, s)
    for (let t = 0; t < 12000; t++) fire.tick()
    const count = (re: RegExp) => [...w.cells.values()].filter((v) => re.test(fullStateName(v))).length
    return [count(/planks|stone/), count(/fire/)]
  }
  const [left, burning] = run('oak_planks', true)
  assert.ok(left < planks.length / 2, `还剩 ${left}`)
  assert.equal(burning, 0)
  assert.deepEqual(run('stone', true), [planks.length, 0])
  assert.deepEqual(run('oak_planks', false), [planks.length, 1])
})

test('会烧的方块、火的几个小规则', () => {
  assert.deepEqual([IGNITE_ODDS[S('oak_planks')], BURN_ODDS[S('oak_planks')]], [5, 20])
  assert.deepEqual([IGNITE_ODDS[S('oak_leaves')], BURN_ODDS[S('oak_leaves')]], [30, 60])
  assert.equal(IGNITE_ODDS[S('stone')], 0)
  assert.equal(IGNITE_ODDS[S('oak_slab[type=bottom,waterlogged=true]')], 0)
  assert.equal(IGNITE_ODDS[S('crimson_planks')], 0) // 下界的木头不怕火
  const w = world({ blocks: [[0, 0, 0, 'oak_planks'], [5, 0, 0, 'fire'], [5, -1, 0, 'stone']] }, false)
  assert.equal(ignitable(w, 0, 0, 0), null)
  assert.ok(isFire(ignitable(w, 0, 1, 0)!))
  assert.equal(ignitable(w, 0, 5, 0), null) // 半空点不着
  w.set(5, -1, 0, BlockType.air) // 脚下的石头没了：火灭
  assert.equal(w.get(5, 0, 0), BlockType.air)
})

test('天气：命令、睡醒、存档', () => {
  const w = new Weather()
  const r = rnd(5)
  w.set('thunder', r, 6000)
  assert.deepEqual([w.kind, w.rainTime, w.thunderTime, w.clearTime], ['thunder', 6000, 6000, 0])
  assert.equal(w.isRaining, false) // 程度从 0 慢慢来
  for (let i = 0; i < 21; i++) w.tick(r)
  assert.equal(w.isRaining, true)
  for (let i = 0; i < 80; i++) w.tick(r)
  assert.equal(w.isThundering, true)
  const saved = JSON.parse(JSON.stringify(w.toJSON()))
  const again = new Weather()
  again.load(saved)
  assert.equal(again.isThundering, true)
  assert.equal(again.rainTime, w.rainTime)
  w.reset()
  for (let i = 0; i < 101; i++) w.tick(r)
  assert.deepEqual([w.kind, w.rainLevel, w.thunderLevel], ['clear', 0, 0])
  w.set('clear', r)
  assert.ok(w.clearTime >= 12000 && w.clearTime <= 180000)
  again.load(undefined)
  assert.equal(again.kind, 'clear')
  // 关掉 doWeatherCycle：开关、倒计时不动
  w.set('rain', r, 3)
  for (let i = 0; i < 50; i++) w.tick(r, false)
  assert.deepEqual([w.kind, w.rainTime], ['rain', 3])
})

test('下雨时的颜色：天空、云变灰，光照变暗，闪电那一下天空光拉满', () => {
  const rain = { rain: 1, thunder: 0, flash: 0 }
  const storm = { rain: 1, thunder: 1, flash: 0 }
  const sky: [number, number, number] = [0.47, 0.65, 1]
  const spread = (c: number[]) => Math.max(...c) - Math.min(...c)
  assert.ok(spread(skyColor(sky, 0, rain)) < spread(skyColor(sky, 0)) / 3)
  assert.ok(Math.max(...skyColor(sky, 0, storm)) < Math.max(...skyColor(sky, 0, rain)))
  assert.ok(skyColor(sky, 0, { ...storm, flash: 2 })[0] > skyColor(sky, 0, storm)[0] + 0.2)
  assert.ok(Math.abs(skyDarken(0, rain) - (0.6875 * 0.8 + 0.2)) < 1e-9)
  assert.deepEqual(cloudColor(0), [1, 1, 1])
  assert.ok(cloudColor(0, storm)[0] < 0.3)
  const at = (w: typeof rain) => lightmap({ dim: 'overworld', t: 0.5, flicker: 0, gamma: 0.5, weather: w })[15 * 16 * 3]
  assert.ok(at({ ...storm, flash: 1 }) > at(storm) * 1.5)
})


// ---------------------------------------------------------------- 对游戏别的部分的影响

test('区块的“雨落到哪”：放、挖方块以后跟着变，和从头数一遍一样', () => {
  const c = new Chunk(0, 0, -64, 384)
  const r = rnd(3)
  const kinds = ['stone', 'oak_leaves', 'short_grass', 'torch', 'water', 'air', 'air', 'snow[layers=3]', 'oak_slab[waterlogged=true]', 'glass'].map(S)
  const slow = (x: number, z: number) => {
    for (let y = 319; y >= -64; y--) if (MOTION_BLOCKING[c.get(x, y, z)]) return y + 1
    return -64
  }
  assert.equal(c.top(0, 0, MOTION_BLOCKING), -64)
  for (let i = 0; i < 4000; i++) {
    const [x, y, z] = [r.nextInt(4), -64 + r.nextInt(60), r.nextInt(4)]
    c.set(x, y, z, kinds[r.nextInt(kinds.length)])
    if (i % 7 === 0) assert.equal(c.top(x, z, MOTION_BLOCKING), slow(x, z))
  }
})

/** 平地上的生物用的世界：脚下是石头，能调天气 */
function mobWorld(o: { raining?: boolean; thundering?: boolean; darken?: number } = {}): MobWorld {
  return {
    minY: -64,
    shape: (_x: number, y: number) => (y < 0 ? FULL_CUBE : []),
    block: (_x: number, y: number) => (y < 0 ? S('stone') : BlockType.air),
    rainingAt: () => !!o.raining,
    player: null,
    setBlock: () => {},
    grass: { tall: 0, dirt: 0 },
    drop: () => {},
    random: () => 0,
    adultNear: () => null,
    hostile: {
      difficulty: 'normal',
      skyDarken: o.darken ?? 0,
      isDay: (o.darken ?? 0) < 4,
      thundering: o.thundering,
      light: () => ({ sky: 15, block: 0 }),
      lineOfSight: () => true,
      attackPlayer: () => false,
      ignitePlayer: () => {},
      shoot: () => {},
      explode: (_m: unknown, _x: number, _y: number, _z: number, r: number) => void booms.push(r)
    }
  } as unknown as MobWorld
}
const booms: number[] = []

test('下雨：僵尸晒不着，着火的会灭；雷暴的白天露天也刷怪，也不怕太阳', () => {
  const burnt = (o: Parameters<typeof mobWorld>[0]) => {
    const z = new Monster('zombie', 0.5, 0, 0.5)
    for (let i = 0; i < 20; i++) z.tick(mobWorld(o))
    return z.vitals.fireTicks > 0
  }
  assert.equal(burnt({}), true)
  assert.equal(burnt({ raining: true, darken: 3 }), false)
  assert.equal(burnt({ darken: 5 }), false)
  const cow = new Mob('cow', 0.5, 0, 0.5)
  cow.vitals.ignite(200)
  cow.tick(mobWorld({ raining: true }))
  assert.ok(cow.vitals.fireTicks <= 0)
  // 天空光 15：晴天的亮度 15，雷暴按 15 - 10 = 5 算
  const roll = (n: number) => (n === 32 ? 31 : 5)
  assert.equal(darkEnoughToSpawn(mobWorld().hostile!, 0, 0, 0, roll), false)
  assert.equal(darkEnoughToSpawn(mobWorld({ darken: 5 }).hostile!, 0, 0, 0, roll), false)
  assert.equal(darkEnoughToSpawn(mobWorld({ darken: 5, thundering: true }).hostile!, 0, 0, 0, roll), true)
})

test('被雷劈：5 点伤害、烧 8 秒；苦力怕变成闪电苦力怕，爆炸半径 6，存档里也记着；打火石点了就停不下来', () => {
  const pig = new Mob('pig', 0.5, 0, 0.5)
  pig.thunderHit()
  assert.deepEqual([pig.vitals.health, pig.vitals.fireTicks], [5, 160])
  pig.thunderHit() // 无敌时间里：不再掉血，多烧 1 tick（和原版对照数据里的牛一样）
  assert.deepEqual([pig.vitals.health, pig.vitals.fireTicks], [5, 161])
  const c = new Monster('creeper', 0.5, 0, 0.5)
  c.thunderHit()
  const again = Monster.load(JSON.parse(JSON.stringify(c.toJSON())))
  assert.equal(again.powered, true)
  const plain = new Monster('creeper', 0.5, 0, 0.5)
  assert.equal('powered' in plain.toJSON(), false)
  booms.length = 0
  for (const m of [again, plain]) {
    m.vitals.fireTicks = -1
    m.ignited = true // 附近没有目标也会一直膨胀到炸
    for (let i = 0; i < 40 && !m.removed; i++) m.tick(mobWorld())
  }
  assert.deepEqual(booms, [6, 3])
})

test('避雷针通电：旁边的红石线亮，8 tick 以后灭', () => {
  const cells = new Map<string, number>()
  const w = { get: (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (y < 0 ? S('stone') : BlockType.air), set: (x: number, y: number, z: number, s: number) => void cells.set(`${x},${y},${z}`, s) }
  const red = new Redstone(w)
  w.set(0, 0, 0, S('lightning_rod[facing=up,powered=true]'))
  w.set(1, 0, 0, S('redstone_wire'))
  red.changed(0, 0, 0)
  red.process()
  red.schedule(0, 0, 0, 8)
  const power = () => Number(propOf(w.get(1, 0, 0), 'power'))
  assert.equal(power(), 15)
  for (let i = 0; i < 7; i++) red.tick()
  assert.equal(power(), 15)
  red.tick()
  assert.equal(propOf(w.get(0, 0, 0), 'powered'), 'false')
  assert.equal(power(), 0)
})

test('天气系统：雷暴里每个区块每 tick 十万分之一的机会落雷；mod 能拦；下界没有天气', () => {
  const w = world({ blocks: [] }, true)
  let allow = true
  const asked: number[][] = []
  const make = () =>
    new WeatherSystem(
      {
        ...w,
        ...lightning(w, rnd(9)),
        chunks: () => Array.from({ length: 100 }, (_, i) => ({ cx: i % 10, cz: Math.floor(i / 10) })),
        randomTickSpeed: () => 0,
        surface: () => 0,
        rods: () => [],
        living: () => [],
        beforeStrike: (x: number, y: number, z: number) => {
          asked.push([x, y, z])
          return allow
        }
      },
      rnd(11)
    )
  const sys = make()
  const kinds: string[] = []
  sys.onChange = (k) => kinds.push(k)
  sys.cycle = false
  sys.state.set('thunder', rnd(1), 1e9)
  let bolts = 0
  for (let i = 0; i < 20000; i++) {
    const n = sys.bolts.length
    sys.tick()
    if (sys.bolts.length > n) bolts++
  }
  assert.deepEqual(kinds, ['thunder'])
  // 100 个区块 × 20000 tick ÷ 100000 = 平均 20 次
  assert.ok(asked.length > 8 && asked.length < 36, `${asked.length} 次`)
  assert.ok(bolts > 0 && sys.isThundering)
  allow = false
  assert.equal(sys.strike(0, 0, 0), null)
  allow = true
  assert.ok(sys.strike(0.5, 0, 0.5))
  sys.tick()
  assert.equal(sys.flash, 2)
  assert.ok(sys.levels(0.5).flash > 1)
  sys.active = false
  assert.deepEqual([sys.isRaining, sys.rainingAt(0, 0, 0), sys.levels(1).rain], [false, false, 0])
})

test('火烧到 TNT（v21）：点着它，不是烧没了', () => {
  let primed = 0
  for (let seed = 0; seed < 40; seed++) {
    const w = world({ blocks: [[0, -1, 0, 'netherrack'], [1, 0, 0, 'tnt'], [0, 0, 0, 'fire']] }, false)
    const at: string[] = []
    new Fire({ ...w, prime: (x, y, z) => at.push(`${x},${y},${z}`) } as FireWorld, rnd(1)).burn(0, 0, 0, w.get(0, 0, 0), rnd(seed))
    const gone = NAME_BY_BLOCK[BLOCK_OF[w.get(1, 0, 0)]] !== 'minecraft:tnt'
    assert.deepEqual(at, gone ? ['1,0,0'] : [])
    if (gone) primed++
  }
  // 原版 TNT 的“多容易烧掉”是 100，侧面 300 分之 100
  assert.ok(primed > 5 && primed < 25, `${primed}`)
})
