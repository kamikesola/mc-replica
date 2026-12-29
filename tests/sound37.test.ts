import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { onPos, supportOf, updateFluids, type MoveWorld } from '../src/control/movement'
import type { ShapeFn } from '../src/control/physics'
import { collisionBoxes } from '../src/control/shapes'
import Player from '../src/player'
import { ears, type Heard } from '../src/sound/bus'
import { BodyNoise, PLAYER_VOICE } from '../src/sound/body'
import { createMob } from '../src/entity/bestiary'
import { Archery } from '../src/control/archery'
import type { Me } from '../src/control/me'
import { Melee } from '../src/control/melee'
import { Frames } from '../src/control/frames'
import { Dragon } from '../src/entity/dragon/dragon'
import type { Enderman } from '../src/entity/enderman'
import type { Ghast } from '../src/entity/ghast'
import type { Hoglin } from '../src/entity/hoglin'
import type { Mob, MobPlayer, MobWorld } from '../src/entity/mob'
import type { HostileWorld } from '../src/entity/monster'
import type { ZombifiedPiglin } from '../src/entity/piglin'
import type { Piglin } from '../src/entity/piglins'
import { livingTick } from '../src/player/living'
import { DragonNoise, revival } from '../src/sound/dragon'
import { FluidTicker } from '../src/terrain/fluid/FluidTicker'
import { Redstone } from '../src/terrain/redstone'
import type { ItemStack } from '../src/items/items'
import { Vitals } from '../src/player/vitals'
import type { Shulker } from '../src/entity/shulker'
import { makeSlime } from '../src/entity/slime'
import { MOB_NAMES } from '../src/entity/types'
import { packageFromFiles } from '../src/mod/package'
import { broke, changed, chipped, placed } from '../src/sound/blocks'
import { Library } from '../src/sound/library'
import { audible, fade, loudOf, pitchOf, reachOf, type Volumes } from '../src/sound/mix'
import { SelfNoise } from '../src/sound/self'
import { sideOf, subtitleOf } from '../src/sound/subtitles'
import { murmur, Surroundings, type Around } from '../src/sound/surroundings'
import { make, RATE, variants } from '../src/sound/synth'
import { loudness } from '../src/sound/synth/dsp'
import { munch, swallowed } from '../src/sound/things'
import { soundIds } from './helpers/soundIds'
import { mobVoice, soundOf, soundTypes } from '../src/sound/tables'
import { BlockType, parseState, STATE_COUNT } from '../src/terrain/blocks'

const F = JSON.parse(readFileSync(process.env.F37 ?? new URL('./fixtures/sound37.json', import.meta.url), 'utf8')) as { walk: Record<string, { in: string[]; out: string }> }
const st = (n: string) => parseState(n.includes(':') ? n : `minecraft:${n}`)!

const GRASS = st('grass_block')
const heard: Heard[] = []
const listen = () => {
  heard.length = 0
  ears.hear = (s) => void heard.push(s)
}
test('走路、爬梯子、下水、游泳：第几 tick 响、响什么、多大声，和原版服务端一样', () => {
  let n = 0
  for (const [name, c] of Object.entries(F.walk)) {
    const [who, list, at, sneak, moves] = c.in
    const cells = new Map(list.split(';').map((l) => {
      const [x, y, z, ...s] = l.split(',')
      return [`${x},${y},${z}`, st(s.join(','))]
    }))
    const block = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (y <= -61 ? GRASS : BlockType.air) // 平坦世界的地
    const world = { block, shape: ((x, y, z) => collisionBoxes(block(x, y, z))) as ShapeFn } as unknown as MoveWorld
    const p = new Player()
    const [x, y, z] = at.split(',').map(Number)
    p.pos = { x, y, z }
    if (who === 'zombie') p.fixedBody = { width: 0.6, height: 1.95, eye: 1.74 }
    if (sneak === '1') p.pose = 'crouching'
    const noise = new BodyNoise(who === 'player' ? PLAYER_VOICE : mobVoice(who))
    listen()
    const steps = c.out.split(';')
    moves.split(';').forEach((m, i) => {
      const [vx, vy, vz] = m.split(',').map(Number)
      const [step, ...sounds] = steps[i].split('|')
      const [dx, dy, dz, ground] = step.split(',').map(Number)
      heard.length = 0
      const v = { x: vx, y: vy, z: vz }
      updateFluids(p, world, false)
      noise.water(p, v)
      p.pos = { x: p.pos.x + dx, y: p.pos.y + dy, z: p.pos.z + dz }
      p.onGround = ground === 1
      if (!p.inWater && who !== 'player') {
        updateFluids(p, world, false)
        noise.water(p, v)
      }
      const after = { x: Math.abs(dx - vx) > 1e-5 ? 0 : vx, y: dy !== vy && Math.abs(dy - vy) > 1e-9 ? 0 : vy, z: Math.abs(dz - vz) > 1e-5 ? 0 : vz }
      noise.walk(p, { moved: { x: dx, y: dy, z: dz }, before: v, after }, sneak === '1', { block, support: (back) => supportOf(p, world, back), under: (d, held) => onPos(p, world, d, held) })
      // 摔、喊疼、平时叫在别的测试里
      const want = sounds.filter((s) => s && !/fall|hurt|ambient|death/.test(s)).map((s) => s.split(','))
      assert.deepEqual(
        heard.map((h) => `${h.id} ${h.volume.toFixed(4)} ${/swim|splash/.test(h.id) ? '~' : h.pitch.toFixed(3)}`),
        want.map(([id, vol, pitch]) => `${id} ${(+vol).toFixed(4)} ${/swim|splash/.test(id) ? '~' : (+pitch).toFixed(3)}`),
        `${name} ${i}`
      )
      n += want.length
    })
  }
  ears.hear = null
  assert.ok(n > 150, String(n))
})

// ---------------------------------------------------------------- 听见了什么

/** 跑 f，把响过的都记下来 */
function hear(f: () => void): Heard[] {
  const out: Heard[] = []
  const was = ears.hear
  ears.hear = (s) => void out.push(s)
  try {
    f()
  } finally {
    ears.hear = was
  }
  return out
}
const names = (l: Heard[]) => l.map((s) => s.id)

test('每一种方块都有声音，名字都合得出来', () => {
  const types = soundTypes()
  assert.ok(types.length > 100)
  for (let s = 0; s < STATE_COUNT; s++) assert.ok(soundOf(s).step, String(s))
  assert.equal(soundOf(st('stone')).step, 'block.stone.step')
  assert.equal(soundOf(st('oak_planks')).break, 'block.wood.break')
  assert.equal(soundOf(st('grass_block')).step, 'block.grass.step')
  assert.equal(soundOf(st('deepslate')).hit, 'block.deepslate.hit')
})

test('放下和挖掉：音量（自己的 + 1）/ 2，音高 × 0.8；敲一下轻得多', () => {
  const s = st('stone')
  const [a, b, c] = hear(() => {
    broke(1, 2, 3, s)
    placed(1, 2, 3, s)
    chipped(1, 2, 3, s)
  })
  assert.deepEqual([a.id, a.x, a.y, a.z, a.volume, a.pitch, a.source], ['block.stone.break', 1.5, 2.5, 3.5, 1, 0.8, 'blocks'])
  assert.deepEqual([b.id, b.volume, b.pitch], ['block.stone.place', 1, 0.8])
  assert.deepEqual([c.id, c.volume, c.pitch], ['block.stone.hit', 0.25, 0.5])
  assert.deepEqual(names(hear(() => broke(0, 0, 0, st('fire')))), ['block.fire.extinguish'], '踩灭的火不是“方块碎了”')
})

test('状态变了才响：门只响一格，红石线、含水变了不响', () => {
  const go = (a: string, b: string) => names(hear(() => changed(0, 0, 0, st(a), st(b))))
  assert.deepEqual(go('oak_door[half=lower]', 'oak_door[half=lower,open=true]'), ['block.wooden_door.open'])
  assert.deepEqual(go('oak_door[half=lower,open=true]', 'oak_door[half=lower]'), ['block.wooden_door.close'])
  assert.deepEqual(go('oak_door[half=upper]', 'oak_door[half=upper,open=true]'), [])
  assert.deepEqual(go('iron_door[half=lower]', 'iron_door[half=lower,open=true]'), ['block.iron_door.open'])
  assert.deepEqual(go('iron_trapdoor', 'iron_trapdoor[open=true]'), ['block.iron_trapdoor.open'])
  assert.deepEqual(go('cherry_fence_gate', 'cherry_fence_gate[open=true]'), ['block.cherry_wood_fence_gate.open'])
  assert.deepEqual(go('oak_trapdoor', 'oak_trapdoor[waterlogged=true]'), [])
  assert.deepEqual(go('stone_button', 'stone_button[powered=true]'), ['block.stone_button.click_on'])
  assert.deepEqual(go('oak_pressure_plate[powered=true]', 'oak_pressure_plate'), ['block.wooden_pressure_plate.click_off'])
  assert.deepEqual(go('light_weighted_pressure_plate', 'light_weighted_pressure_plate[power=3]'), ['block.metal_pressure_plate.click_on'])
  assert.deepEqual(go('light_weighted_pressure_plate[power=2]', 'light_weighted_pressure_plate[power=3]'), [], '一直踩着，多一个少一个不响')
  assert.deepEqual(go('comparator', 'comparator[powered=true]'), [])
  assert.deepEqual(go('comparator', 'comparator[mode=subtract]'), ['block.comparator.click'])
  assert.deepEqual(go('campfire[lit=true]', 'campfire[lit=false]'), ['block.fire.extinguish'])
  assert.deepEqual(go('campfire[lit=false]', 'campfire[lit=true]'), [])
  assert.deepEqual(go('redstone_wire', 'redstone_wire[power=9]'), [])
  assert.deepEqual(go('oak_door', 'spruce_door[open=true]'), [], '换了方块不算')
  const [off] = hear(() => changed(0, 0, 0, st('lever[powered=true]'), st('lever')))
  assert.deepEqual([off.id, off.volume, off.pitch], ['block.lever.click', 0.3, 0.5])
})

test('摔：掉血多的换一声；地也响一声，轻一半、低一些；飞着、潜行着没有脚步声', () => {
  const p = new Player()
  p.pos = { x: 0.5, y: 0, z: 0.5 }
  const n = new BodyNoise(PLAYER_VOICE)
  const block = (_x: number, y: number) => (y < 0 ? st('stone') : BlockType.air)
  const fall = (d: number) => hear(() => n.fall(p, d, { block })).map((s) => [s.id, s.volume, s.pitch])
  assert.deepEqual(fall(4), [['entity.player.small_fall', 1, 1], ['block.stone.fall', 0.5, 0.75]])
  assert.equal(fall(5)[0][0], 'entity.player.big_fall')
  assert.equal(hear(() => n.fall(p, 5, { block: () => BlockType.air })).length, 1, '脚下是空的')
  const walk = (set: () => void, sneaking = false) => {
    Object.assign(p, { onGround: true, flying: false })
    set()
    const s = { moved: { x: 0.3, y: 0, z: 0 }, before: { x: 0.3, y: 0, z: 0 }, after: { x: 0.3, y: 0, z: 0 } }
    return hear(() => {
      for (let i = 0; i < 50; i++) n.walk(p, s, sneaking, { block, support: () => [0, -1, 0], under: () => [0, -1, 0] })
    }).length
  }
  assert.ok(walk(() => {}) >= 6)
  assert.equal(walk(() => (p.flying = true)), 0)
  assert.equal(walk(() => {}, true), 0)
  n.lit = true
  assert.equal(hear(() => (n.doused(p), n.doused(p))).length, 1)
})

// ---------------------------------------------------------------- 生物

test('多久叫一次：叫完至少隔 80（怪物）、120（动物）tick，平均再等 40', () => {
  for (const [kind, every] of [
    ['zombie', 80],
    ['pig', 120]
  ] as const) {
    const m = createMob(kind, 0, 64, 0)
    const at: number[] = []
    for (let t = 0; t < 200000; t++) if (hear(() => m.noise.tick()).length) at.push(t)
    const gaps = at.slice(1).map((t, i) => t - at[i])
    assert.ok(Math.min(...gaps) > every, `${kind} 最短 ${Math.min(...gaps)}`)
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length
    // 第 k tick 的机会是 k / 1000：平均要等 √(1000π / 2) ≈ 39.6
    assert.ok(Math.abs(mean - every - 40) < 5, `${kind} 平均 ${mean}`)
  }
})

test('疼了、死了各叫一声；无敌时间里补的伤害不叫；疼过要隔一阵才会再叫', () => {
  const m = createMob('zombie', 0, 64, 0)
  ;(m.noise as unknown as { quiet: number }).quiet = 900 // 早就该叫了
  assert.deepEqual(names(hear(() => m.hurtBy('generic', 1))), ['entity.zombie.hurt'])
  assert.deepEqual(names(hear(() => m.hurtBy('generic', 3))), [], '补差值')
  for (let t = 0; t < 80; t++) assert.equal(hear(() => m.noise.tick()).length, 0)
  const pig = createMob('pig', 0, 64, 0)
  const [dead] = hear(() => pig.hurtBy('generic', 100))
  assert.deepEqual([dead.id, dead.source, dead.volume], ['entity.pig.death', 'neutral', 1])
  for (let t = 0; t < 2000; t++) assert.equal(hear(() => pig.noise.tick()).length, 0, '死了就不叫了')
})

test('史莱姆的大小、小动物的音高、恶魂传多远、潜影贝关着壳', () => {
  const [small] = hear(() => makeSlime(1, 0, 64, 0, 0).noise.cry(false))
  const [big] = hear(() => makeSlime(4, 0, 64, 0, 0).noise.cry(false))
  assert.deepEqual([small.id, small.volume, big.id, big.volume], ['entity.slime.hurt_small', 0.4, 'entity.slime.hurt', 1.6])
  const calf = createMob('cow', 0, 64, 0)
  calf.age = -100
  for (let i = 0; i < 50; i++) {
    const [s] = hear(() => calf.noise.cry(false))
    assert.ok(s.pitch >= 1.3 && s.pitch <= 1.7 && Math.abs(s.volume - 0.4) < 1e-6)
  }
  const [g] = hear(() => createMob('ghast', 0, 64, 0).noise.cry(false))
  assert.equal(reachOf(g.volume), 80)
  const sh = createMob('shulker', 0, 64, 0) as Shulker
  assert.equal(sh.mood, null)
  assert.deepEqual(names(hear(() => sh.noise.cry(false))), ['entity.shulker.hurt_closed'])
  assert.deepEqual(names(hear(() => sh.setPeek(100))), ['entity.shulker.open'])
  assert.equal(sh.mood, 'shulker.ambient')
  assert.deepEqual(names(hear(() => sh.setPeek(100))), [], '本来就开着')
  assert.equal(createMob('creeper', 0, 64, 0).mood, null)
})

// ---------------------------------------------------------------- 自己

test('怎么疼的怎么叫；穿上才响；每 5 级响一声，5 秒里最多一次', () => {
  const p = new Player()
  const n = new SelfNoise(p)
  const cry = (t: string, dead = false) => names(hear(() => n.cry(t, dead)))[0]
  assert.equal(cry('fall'), 'entity.player.hurt')
  assert.equal(cry('drown'), 'entity.player.hurt_drown')
  for (const t of ['lava', 'on_fire', 'hot_floor', 'fireball']) assert.equal(cry(t), 'entity.player.hurt_on_fire', t)
  assert.equal(cry('thorns'), 'enchant.thorns.hit')
  assert.equal(cry('lava', true), 'entity.player.death')
  const boots = { item: 'minecraft:golden_boots', count: 1 }
  assert.deepEqual(names(hear(() => n.tick([boots, null, null, null], 3))), [], '刚进来的时候本来就穿着')
  assert.deepEqual(names(hear(() => n.tick([boots, null, { item: 'minecraft:chainmail_chestplate', count: 1 }, null], 3))), ['item.armor.equip_chain'])
  assert.deepEqual(names(hear(() => n.tick([null, null, { item: 'minecraft:elytra', count: 1 }, null], 3))), ['item.armor.equip_elytra'])
  const none = [null, null, null, null]
  hear(() => n.tick(none, 3))
  const [up] = hear(() => n.tick(none, 5))
  assert.deepEqual([up.id, up.volume.toFixed(4)], ['entity.player.levelup', ((5 / 30) * 0.75).toFixed(4)])
  for (let i = 0; i < 50; i++) n.tick(none, 5)
  assert.equal(hear(() => n.tick(none, 10)).length, 0, '太近了')
  for (let i = 0; i < 100; i++) n.tick(none, 10)
  assert.equal(hear(() => n.tick(none, 12)).length, 0)
  assert.equal(hear(() => n.tick(none, 45))[0].volume, 0.75, '30 级以上一样响')
})

test('吃一个面包：过了两成多，每 4 tick 嚼一下，吃完打嗝；喝药水不打嗝', () => {
  const eat = (item: string) =>
    names(
      hear(() => {
        for (let left = 32; left > 0; left--) munch(item, 32 - left, 32, { x: 0, y: 0, z: 0 })
        swallowed(item, { x: 0, y: 0, z: 0 })
      })
    )
  const bread = eat('minecraft:bread')
  assert.equal(bread.filter((s) => s === 'entity.generic.eat').length, 8)
  assert.equal(bread.at(-1), 'entity.player.burp')
  const potion = eat('minecraft:potion')
  assert.equal(potion.length, 7)
  assert.ok(potion.every((s) => s === 'entity.generic.drink'))
})

// ---------------------------------------------------------------- 周围

function around(o: Partial<Around> = {}): { w: Around; hums: Map<string, [string, number, number]> } {
  const hums = new Map<string, [string, number, number]>()
  return {
    hums,
    w: {
      block: () => 0, light: () => ({ sky: 15, block: 0 }), top: () => 60, rainingAt: () => true, rain: () => 0, dimension: () => 'overworld', biome: () => 'minecraft:plains',
      feet: () => ({ x: 0, y: 64, z: 0 }), eye: () => ({ x: 0, y: 65.6, z: 0 }), under: () => false, glide: () => null, carts: () => [], hum: (k, id, v, p) => void hums.set(k, [id, v, p]), ...o
    }
  }
}

test('抽中火、岩浆、流水：响的机会、上面盖着的岩浆不响', () => {
  const count = (s: string, id: string, up = 0) => {
    let n = 0
    for (let i = 0; i < 60000; i++) n += hear(() => murmur(st(s), 0, 0, 0, () => up)).filter((x) => x.id === id).length
    return n / 60000
  }
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < b * 0.2, `${a} ≈ ${b}`)
  near(count('fire', 'block.fire.ambient'), 1 / 24)
  near(count('lava', 'block.lava.pop'), 1 / 100)
  near(count('lava', 'block.lava.ambient'), 1 / 200)
  assert.equal(count('lava', 'block.lava.pop', st('stone')), 0)
  near(count('water[level=3]', 'block.water.ambient'), 1 / 64)
  assert.equal(count('water', 'block.water.ambient'), 0, '不流的水没有声音')
  assert.equal(count('water[level=8]', 'block.water.ambient'), 0, '往下落的也没有')
  near(count('furnace[lit=true]', 'block.furnace.fire_crackle'), 0.1)
  assert.equal(count('furnace', 'block.furnace.fire_crackle'), 0)
})

test('洞里的怪声：全黑 6000 tick 一次，从两格外传来；照得到天、有火把就不会', () => {
  const times = (light: { sky: number; block: number }, ticks: number, o: Partial<Around> = {}) => {
    const s = new Surroundings(around({ light: () => light, ...o }).w)
    const out: [number, Heard][] = []
    for (let t = 1; t <= ticks; t++) for (const h of hear(() => s.tick())) out.push([t, h])
    return out
  }
  const dark = times({ sky: 0, block: 0 }, 12500)
  assert.deepEqual(names(dark.map(([, h]) => h)), ['ambient.cave', 'ambient.cave'])
  assert.ok(Math.abs(dark[0][0] - 6000) <= 1 && Math.abs(dark[1][0] - 12000) <= 2)
  const h = dark[0][1]
  assert.ok(Math.abs(Math.hypot(h.x, h.y - 65.6, h.z) - 2) < 1e-9)
  assert.equal(times({ sky: 0, block: 14 }, 20000).length, 0)
  assert.equal(times({ sky: 1, block: 0 }, 20000).length, 0)
  assert.equal(times({ sky: 0, block: 0 }, 6100, { dimension: () => 'nether', biome: () => 'minecraft:warped_forest' })[0][1].id, 'ambient.warped_forest.mood')
})

test('雨声：淋得到的地方才有；头顶挡着就小声、低沉', () => {
  const run = (o: Partial<Around>) => {
    const s = new Surroundings(around({ rain: () => 1, ...o }).w)
    const out: Heard[] = []
    for (let t = 0; t < 400; t++) out.push(...hear(() => s.tick()))
    return out
  }
  const open = run({ top: () => 63 })
  assert.ok(open.length > 100 && open.every((h) => h.id === 'weather.rain' && h.volume === 0.2 && h.pitch === 1), String(open.length))
  const roof = run({ top: () => 70 })
  assert.ok(roof.length > 100 && roof.every((h) => h.id === 'weather.rain.above' && h.volume === 0.1 && h.pitch === 0.5))
  assert.equal(run({ rainingAt: () => false }).length, 0)
  assert.equal(run({ top: () => 200 }).length, 0, '山洞深处听不见')
  assert.equal(run({ rain: () => 0 }).length, 0)
})

test('一直响着的：鞘翅、矿车、水下', () => {
  let ticks = 10
  let speed = 3
  const a = around({ glide: () => ({ ticks, speed }), carts: () => [{ key: a, pos: { x: 0, y: 0, z: 0 }, speed: 0.4, mine: true }, { key: test, pos: { x: 0, y: 0, z: 0 }, speed: 0, mine: false }], under: () => ticks > 40 })
  const s = new Surroundings(a.w)
  s.tick()
  assert.equal(a.hums.has('elytra'), false, '刚张开')
  ticks = 30
  s.tick()
  assert.deepEqual(a.hums.get('elytra'), ['item.elytra.flying', 0.5, 1.2])
  ticks = 100
  speed = 1
  assert.deepEqual(names(hear(() => s.tick())), ['ambient.underwater.enter'])
  assert.deepEqual(a.hums.get('elytra'), ['item.elytra.flying', 0.25, 1])
  assert.equal(a.hums.get('water')![1], 1 / 40)
  assert.equal([...a.hums.keys()].filter((k) => k.startsWith('cart')).length, 1, '不动的车没有声音')
  assert.ok(Math.abs(a.hums.get('ride')![1] - 0.3) < 1e-9)
  assert.deepEqual(names(hear(() => s.tick())), [], '一直在水下不会一直响')
  ticks = 30
  assert.deepEqual(names(hear(() => s.tick())), ['ambient.underwater.exit'])
})

// ---------------------------------------------------------------- 挑哪一段、多响

test('远近：走到 16 格 × 音量就听不见，音量 1 以上不会更响', () => {
  const v: Volumes = { master: 0.5, by: { weather: 1, blocks: 0.5, hostile: 1, neutral: 1, players: 1, ambient: 0 } }
  assert.equal(loudOf(5, v, 'hostile'), 0.5)
  assert.equal(loudOf(0.4, v, 'blocks'), 0.1)
  assert.equal(reachOf(0.2), 16)
  assert.equal(reachOf(10), 160)
  assert.equal(fade(8, 16), 0.5)
  assert.equal(fade(20, 16), 0)
  const s = { x: 0, y: 0, z: 0, volume: 1, source: 'hostile' as const }
  assert.equal(audible(s, { x: 15.9, y: 0, z: 0 }, v), true)
  assert.equal(audible(s, { x: 16, y: 0, z: 0 }, v), false)
  assert.equal(audible({ ...s, volume: 5 }, { x: 70, y: 0, z: 0 }, v), true)
  assert.equal(audible({ ...s, everywhere: true }, { x: 1e6, y: 0, z: 0 }, v), true)
  assert.equal(audible({ ...s, source: 'ambient' }, { x: 0, y: 0, z: 0 }, v), false, '滑块拉到底')
  assert.deepEqual([pitchOf(0.1), pitchOf(1.3), pitchOf(9)], [0.5, 1.3, 2])
})

test('sounds.json：按 weight 抽、replace、指到别的声音、绕圈', () => {
  let r = 0
  const lib = new Library((id) => (id === 'block.stone.break' ? 4 : 0), () => r)
  assert.deepEqual(lib.pick('block.stone.break'), { synth: 'block.stone.break', variant: 0, volume: 1, pitch: 1, reach: 16 })
  assert.equal(lib.pick('no.such'), null)
  assert.deepEqual(lib.add('minecraft', { 'a.b': { sounds: ['x/one', { name: 'x/two', weight: 3, volume: 0.5, pitch: 1.5, attenuation_distance: 32 }] }, broken: {} as never }), ['broken：没有 sounds'])
  assert.deepEqual(lib.pick('a.b'), { file: 'minecraft:x/one', volume: 1, pitch: 1, reach: 16 })
  r = 0.26
  assert.deepEqual(lib.pick('minecraft:a.b'), { file: 'minecraft:x/two', volume: 0.5, pitch: 1.5, reach: 32 })
  // 后加的接在后面
  lib.add('minecraft', { 'a.b': { sounds: ['x/three'] } })
  r = 0.7
  assert.equal((lib.pick('a.b') as { file: string }).file, 'minecraft:x/two', '权重 1、3、1：0.7 落在中间那个')
  r = 0.99
  assert.equal((lib.pick('a.b') as { file: string }).file, 'minecraft:x/three')
  r = 0
  lib.add('minecraft', { 'a.b': { replace: true, sounds: ['x/four'] } })
  assert.equal((lib.pick('a.b') as { file: string }).file, 'minecraft:x/four')
  // mod 的：指到游戏自己的声音，音高乘起来
  r = 0
  lib.add('rubies', { clink: { sounds: [{ name: 'block.stone.break', type: 'event', pitch: 1.5, volume: 0.5 }] } })
  assert.deepEqual(lib.pick('rubies:clink'), { synth: 'block.stone.break', variant: 0, volume: 0.5, pitch: 1.5, reach: 16 })
  lib.add('rubies', { twice: { sounds: [{ name: 'rubies:clink', type: 'event', pitch: 0.5 }] } })
  assert.equal(lib.pick('rubies:twice')!.pitch, 0.75, '隔着两层')
  // 自己指自己：用合成的；互相指：不出声，不卡死
  lib.add('minecraft', { 'block.stone.break': { sounds: [{ name: 'block.stone.break', type: 'event', pitch: 2 }] }, p: { sounds: [{ name: 'q', type: 'event' }] }, q: { sounds: [{ name: 'p', type: 'event' }] } })
  assert.equal(lib.pick('block.stone.break')!.pitch, 2)
  assert.equal(lib.pick('p'), null)
})

test('字幕：每个会响的名字都有字；左右分得清', () => {
  const missing = soundIds().filter((id) => !/\.loop$/.test(id) && !subtitleOf(id, MOB_NAMES))
  assert.deepEqual(missing, [])
  assert.equal(subtitleOf('entity.zombie.ambient', MOB_NAMES), '僵尸在叫')
  assert.equal(subtitleOf('entity.zombie.hurt', MOB_NAMES), '僵尸受伤')
  // yaw 0 朝北（−z）：东边（+x）在右边；转向西（往左 90°）以后，东边在背后，北边在右边
  assert.equal(sideOf(5, 0, 0), 1)
  assert.equal(sideOf(-5, 0, 0), -1)
  assert.equal(sideOf(0, -5, 0), 0)
  assert.equal(sideOf(0, -5, Math.PI / 2), 1)
})

// ---------------------------------------------------------------- 合成

test('游戏里会响的名字都合得出来：不是空的、没有坏数、差不多响、不爆音', () => {
  const ids = soundIds()
  assert.ok(ids.length > 700, String(ids.length))
  for (const id of ids) {
    const n = variants(id)
    assert.ok(n > 0, `${id} 合不出来`)
    const c = make(id, 0)!
    assert.ok(c.data.length > RATE * 0.02 && c.data.length < RATE * 10, `${id} 长 ${c.data.length / RATE} 秒`)
    let peak = 0
    for (const x of c.data) peak = Math.max(peak, Number.isFinite(x) ? Math.abs(x) : Infinity)
    assert.ok(peak < 1, `${id} 最高 ${peak}`)
    const l = loudness(c.data)
    assert.ok(l > 0.02 && l < 0.25, `${id} 响度 ${l}`)
  }
})

test('同一个变体每次一样，不同的变体不一样；循环的接得上', () => {
  const a = make('block.gravel.step', 1)!.data
  assert.deepEqual(make('block.gravel.step', 1)!.data, a)
  assert.notDeepEqual(make('block.gravel.step', 2)!.data, a)
  assert.equal(make('no.such.sound'), null)
  for (const id of ['item.elytra.flying', 'entity.minecart.riding', 'ambient.underwater.loop']) {
    const c = make(id)!
    assert.equal(c.loop, true)
    // 最后一个样本接到第一个：跳的那一下不比平常相邻两个大多少
    const d = c.data
    let step = 0
    for (let i = 1; i < d.length; i++) step = Math.max(step, Math.abs(d[i] - d[i - 1]))
    assert.ok(Math.abs(d[0] - d[d.length - 1]) <= step, id)
    // 接头那一段不会忽然变小
    const power = (a: number, b: number) => d.subarray(a, b).reduce((n, x) => n + x * x, 0) / (b - a)
    const w = Math.floor(RATE * 0.1)
    for (let i = 0; i < 4; i++) assert.ok(power(i * w, (i + 1) * w) > power(0, d.length) * 0.15, `${id} ${i}`)
  }
})

test('材料听起来不一样：玻璃比石头亮，石头比羊毛亮；疼的叫声比平常的短', () => {
  /** 频谱的重心：越大越亮 */
  const bright = (id: string) => {
    let z = 0
    let n = 0
    for (let v = 0; v < 3; v++) {
      const d = make(id, v)!.data
      for (let i = 1; i < d.length; i++) {
        z += (d[i] - d[i - 1]) ** 2
        n += d[i] ** 2
      }
    }
    return Math.sqrt(z / n)
  }
  assert.ok(bright('block.glass.break') > bright('block.stone.break'))
  assert.ok(bright('block.stone.break') > bright('block.wool.break'))
  assert.ok(bright('block.sand.step') > bright('block.wood.step'))
  assert.ok(make('entity.cow.hurt')!.data.length < make('entity.cow.ambient')!.data.length * 0.7)
})

// ---------------------------------------------------------------- mod

test('mod 的包：sounds.json 和 .ogg 收进来，不是 Ogg 的跳过并说明', async () => {
  const enc = (s: string) => new TextEncoder().encode(s)
  const ogg = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 1, 2, 3])
  const r = await packageFromFiles(
    new Map([
      ['mod.json', enc('{"id":"bells","name":"铃","version":"1"}')],
      ['assets/bells/sounds.json', enc('{"ding":{"sounds":["bells:ding"]}}')],
      ['assets/bells/sounds/ding.ogg', ogg],
      ['assets/bells/sounds/bad.ogg', enc('RIFF')]
    ]),
    'bells.zip'
  )
  assert.deepEqual(r.pkg.files['assets/bells/sounds.json'], { ding: { sounds: ['bells:ding'] } })
  assert.equal(r.pkg.files['assets/bells/sounds/ding.ogg'], 'base64:T2dnUwECAw==')
  assert.equal('assets/bells/sounds/bad.ogg' in r.pkg.files, false)
  assert.match(r.warnings.join(), /bad\.ogg：不是 Ogg/)
})

// ---------------------------------------------------------------- 打、拉弩（从主控类里搬出来的）

/** 站在原点朝北的一个人，手里拿着 held */
function person(held: ItemStack | null): Me {
  const player = new Player()
  player.pos = { x: 0, y: 64, z: 0 }
  player.prevPos = { ...player.pos }
  player.onGround = true
  const vitals = new Vitals()
  const slots = [held]
  return {
    player, vitals, head: { rotation: { x: 0, y: 0 } }, yaw: 0, eye: 1.62, mode: 'survival', slot: 0, held, enchantMods: [], drops: [], scripts: null, useDelay: 0, attackTicker: 100,
    inventory: { slots, armor: [null, null, null, null] }, equipment: { mainhand: held, feet: null, legs: null, chest: null, head: null }, entities: { mobs: [] }, heldInfo: () => null, spend: () => {}
  } as unknown as Me
}

test('打中的声音：冷却好了、没好、打不动、暴击、疾跑、横扫', () => {
  const hit = (item: string | null, set: (me: Me, m: Mob) => void = () => {}) => {
    const me = person(item ? { item, count: 1 } : null)
    const m = createMob('zombie', 0, 64, -1.5)
    ;(me.entities.mobs as Mob[]).push(m)
    set(me, m)
    return names(hear(() => new Melee(me).attack(m))).filter((s) => s.startsWith('entity.player')).map((s) => s.replace('entity.player.attack.', ''))
  }
  assert.deepEqual(hit(null), ['strong'])
  assert.deepEqual(hit(null, (me) => (me.attackTicker = 1)), ['weak'])
  assert.deepEqual(hit(null, (_me, m) => m.hurtBy('generic', 5)), ['nodamage'], '还在无敌')
  assert.deepEqual(hit('minecraft:iron_axe', (me) => Object.assign(me.player, { onGround: false, velocity: { x: 0, y: -0.3, z: 0 } }) && (me.vitals.fallDistance = 1)), ['crit'])
  assert.deepEqual(hit('minecraft:iron_axe', (me) => (me.player.sprinting = true)), ['knockback', 'strong'])
  assert.deepEqual(hit('minecraft:iron_sword'), ['sweep'])
})

test('拉弩：两成响一声，五成响一声；有快速装填的只响一声', () => {
  const pull = (ench?: Record<string, number>) => {
    const st = { item: 'minecraft:crossbow', count: 1, ...(ench && { ench }) }
    const a = new Archery(person(st))
    const out: string[] = []
    for (let t = 1; t <= 25; t++) out.push(...names(hear(() => a.charging(st, t))).map((s) => `${t} ${s.replace('item.crossbow.', '')}`))
    return out
  }
  assert.deepEqual(pull(), ['5 loading_start', '13 loading_middle'])
  assert.deepEqual(pull({ 'minecraft:quick_charge': 2 }), ['3 quick_charge_2'])
})

// ---------------------------------------------------------------- 在 AI、流体、红石里响的

/** 一块平地（y < 0 是石头），站着一个人 */
function field(o: { player?: Partial<MobPlayer> | null; cells?: Record<string, string>; hostile?: Partial<HostileWorld> } = {}) {
  const cells = new Map(Object.entries(o.cells ?? {}).map(([k, v]) => [k, st(v)]))
  const block = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (y < 0 ? st('stone') : BlockType.air)
  const shape: ShapeFn = (x, y, z) => collisionBoxes(block(x, y, z))
  const world = {
    block, shape, minY: -64, grass: { tall: 0, dirt: st('dirt') }, random: Math.random, adultNear: () => null, drop: () => {}, griefing: true, piglinSafe: true, gameTime: 0,
    setBlock: (x: number, y: number, z: number, s: number) => void cells.set(`${x},${y},${z}`, s),
    player: o.player === null ? null : { x: 0.5, y: 0, z: 0.5, eyeY: 1.62, held: null, alive: true, targetable: true, width: 0.6, height: 1.8, look: { x: 0, y: 0, z: 1 }, ...o.player },
    nearMobs: () => [], items: () => [],
    hostile: { difficulty: 'normal', skyDarken: 11, isDay: false, light: () => ({ sky: 0, block: 0 }), lineOfSight: () => true, attackPlayer: () => true, ignitePlayer: () => {}, shoot: () => {}, explode: () => {}, throwItem: () => {}, ...o.hostile }
  } as unknown as MobWorld
  return { world, block }
}
const say = (m: Mob, world: MobWorld, ticks: number, re = /./) => {
  const out: string[] = []
  for (let i = 0; i < ticks; i++) out.push(...hear(() => m.tick(world)).filter((s) => re.test(s.id)).map((s) => `${i} ${s.id.replace('entity.', '')} ${s.volume}`))
  return out
}

test('苦力怕走近才嘶一声，一次膨胀只嘶一声；恶魂先叫，半秒以后才吐', () => {
  const c = createMob('creeper', 0.5, 0, 3)
  const hiss = say(c, field().world, 300, /primed/) // 多久盯上人是抽签的，多等一会儿；炸了就没了，还是只有一声
  assert.equal(hiss.length, 1, hiss.join())
  const g = createMob('ghast', 0.5, 20, 20) as Ghast
  const w = field().world
  const heardAt: string[] = []
  for (let i = 1; i <= 100; i++) heardAt.push(...hear(() => g.aim(w, w.hostile!, w.player)).map((s) => `${i} ${s.id} ${s.volume}`))
  assert.deepEqual(heardAt, ['10 entity.ghast.warn 10', '20 entity.ghast.shoot 10', '70 entity.ghast.warn 10', '80 entity.ghast.shoot 10'])
})

test('史莱姆：起跳一声、落地一声；小的尖、轻', () => {
  const run = (size: number) => {
    const s = makeSlime(size, 8.5, 0, 8.5, 0)
    const { world } = field({ player: null })
    const l: Heard[] = []
    for (let i = 0; i < 400; i++) l.push(...hear(() => s.tick(world)).filter((h) => /squish|jump/.test(h.id)))
    return l
  }
  const big = run(4)
  assert.ok(big.length >= 10)
  assert.ok(big.every((h) => h.volume === 1.6))
  const pure = names(big).map((n) => n.replace('entity.slime.', '')).join(' ').replace(/^squish /, '')
  assert.match(pure, /^(jump squish ?)+(jump)?$/, '一跳一落，交替着来')
  assert.ok(big.filter((h) => h.id.endsWith('jump')).every((h) => h.pitch < 1))
  const small = run(1)
  assert.deepEqual([...new Set(names(small))].sort(), ['entity.slime.jump_small', 'entity.slime.squish_small'])
  assert.ok(small.filter((h) => h.id.includes('jump')).every((h) => h.pitch > 1.1))
})

test('僵尸猪灵：惹了它，一秒之内吼一声；末影人被盯急了那一声，20 秒里只有一次', () => {
  const z = createMob('zombified_piglin', 0.5, 0, 12) as ZombifiedPiglin
  const { world } = field()
  assert.equal(z.mood, 'zombified_piglin.ambient')
  z.tick(world)
  z.provoke()
  const roar = say(z, world, 40, /angry/).filter((s) => s.endsWith(' 2'))
  assert.ok(roar.length <= 1)
  z.anger = 100
  assert.equal(z.mood, 'zombified_piglin.angry')
  // 抽到 0 tick 就不吼；多来几只，大多数都吼一声
  let n = 0
  for (let i = 0; i < 40; i++) {
    const o = createMob('zombified_piglin', 0.5, 0, 12) as ZombifiedPiglin
    o.tick(world)
    o.provoke()
    const l = say(o, world, 40, /angry/).filter((s) => s.endsWith(' 2'))
    assert.ok(l.length <= 1)
    n += l.length
  }
  assert.ok(n >= 32, String(n))

  const e = createMob('enderman', 0.5, 0, 12) as Enderman
  const stare = field({ player: { look: undefined } }).world
  const ender = e as unknown as { target(): void; forget(): void; ticks: number }
  e.tick(stare)
  assert.equal(e.mood, 'enderman.ambient')
  assert.deepEqual(names(hear(() => ender.target())), [], '挨打翻脸，不是被盯的')
  ender.forget()
  e.stared = true
  assert.deepEqual(names(hear(() => ender.target())), ['entity.enderman.stare'])
  assert.equal(e.mood, 'enderman.scream')
  ender.forget()
  e.stared = true
  assert.deepEqual(names(hear(() => ender.target())), [])
  ender.forget()
  e.stared = true
  ender.ticks += 400
  assert.deepEqual(names(hear(() => ender.target())), ['entity.enderman.stare'])
})

test('猪灵、疣猪兽看它在干什么；蛮兵开打的时候吼', () => {
  const p = createMob('piglin', 0, 0, 0) as Piglin
  const mood = (activity: string, more: Record<string, unknown> = {}) => {
    const b = p.brain as unknown as { activity: string; set(k: string, v: unknown): void; forget(...k: string[]): void }
    b.activity = activity
    for (const [k, v] of Object.entries(more)) b.set(k, v)
    const m = p.mood
    b.forget(...Object.keys(more))
    return m.replace('piglin.', '')
  }
  assert.equal(mood('idle'), 'ambient')
  assert.equal(mood('fight'), 'angry')
  assert.equal(mood('avoid'), 'retreat')
  assert.equal(mood('admire_item'), 'admiring_item')
  assert.equal(mood('celebrate'), 'celebrate')
  assert.equal(mood('idle', { nearest_player_holding_wanted_item: 'player' }), 'jealous')
  assert.equal(mood('idle', { nearest_repellent: { x: 0, y: 0, z: 0 } }), 'retreat')
  p.away = 5
  assert.equal(mood('idle'), 'retreat', '在主世界发抖')

  const b = createMob('piglin_brute', 0.5, 0, 5)
  const l = say(b, field().world, 25, /angry/)
  assert.ok(l.length >= 1 && l[0].includes('piglin_brute.angry'), l.join())
  const h = createMob('hoglin', 0.5, 0, 5) as Hoglin
  assert.equal(h.mood, 'hoglin.ambient')
  assert.ok(say(h, field().world, 45, /angry/).length >= 1)
  assert.equal(h.mood, 'hoglin.angry')
})

test('鸡下蛋、羊吃草、潜影贝发导弹、末影人两头都响', () => {
  const c = createMob('chicken', 8, 0, 8)
  c.eggTime = 1
  assert.deepEqual(say(c, field({ player: null }).world, 1, /egg/), ['0 chicken.egg 1'])
  const s = createMob('sheep', 8.5, 0, 8.5)
  const { world, block } = field({ player: null, cells: { '8,-1,8': 'grass_block' } })
  assert.deepEqual(names(hear(() => (s as unknown as { eatGrass(w: MobWorld): void }).eatGrass(world))), ['block.grass.break'])
  assert.equal(block(8, -1, 8), st('dirt'))
  const e = createMob('enderman', 0.5, 0, 0.5) as Enderman
  const two = hear(() => assert.equal(e.teleportTo(field({ player: null }).world, 9.5, 0, 9.5), true))
  assert.deepEqual(two.map((x) => [x.id, x.x]), [['entity.enderman.teleport', 0.5], ['entity.enderman.teleport', 9.5]])
})

test('岩浆碰到水、红石火把烧坏了', () => {
  const cells = new Map<string, number>()
  const w = { get: (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (y < 0 ? BlockType.stone : BlockType.air), set: (x: number, y: number, z: number, s: number) => void cells.set(`${x},${y},${z}`, s) }
  const f = new FluidTicker(w)
  w.set(0, 0, 0, BlockType.lava)
  w.set(1, 0, 0, BlockType.water)
  const l = hear(() => {
    f.blockChanged(0, 0, 0)
    for (let i = 0; i < 40; i++) f.tick()
  })
  assert.deepEqual(names(l), ['block.lava.extinguish'])
  assert.equal(w.get(0, 0, 0), BlockType.obsidian)

  // 火把插在石头上，石头另一边的拉杆一直扳来扳去：60 tick 里灭了 8 次就烧坏
  cells.clear()
  const rs = new Redstone({ ...w, light: () => null, prime: () => {} } as never)
  const put = (x: number, y: number, z: number, s: string) => {
    w.set(x, y, z, st(s))
    rs.changed(x, y, z)
    rs.process()
  }
  const burnt = hear(() => {
    put(0, 0, 0, 'stone')
    put(0, 1, 0, 'redstone_torch')
    for (let i = 0; i < 80; i++) {
      if (i % 3 === 0) put(-1, 0, 0, `lever[face=wall,facing=west,powered=${i % 6 === 0}]`)
      rs.tick()
    }
  })
  assert.ok(names(burnt).includes('block.redstone_torch.burnout'), names(burnt).join())
})

test('烫着了、着火了跳进水里', () => {
  const p = new Player()
  p.pos = { x: 0.5, y: 0, z: 0.5 }
  p.prevPos = { ...p.pos }
  p.noise = new BodyNoise(PLAYER_VOICE)
  const v = new Vitals()
  const idle = { forward: 0, left: 0, jump: false, sneak: false, sprint: false, yaw: 0 }
  const lava = field({ cells: { '0,0,0': 'lava' } }).world
  assert.deepEqual(names(hear(() => livingTick(p, v, idle, lava))).filter((n) => /generic/.test(n)), ['entity.generic.burn'])
  const water = field({ cells: { '0,0,0': 'water', '0,1,0': 'water' } }).world
  assert.ok(v.fireTicks > 0)
  livingTick(p, v, idle, field().world) // 从岩浆里出来，还烧着
  assert.ok(names(hear(() => livingTick(p, v, idle, water))).includes('entity.generic.extinguish_fire'))
  assert.equal(names(hear(() => livingTick(p, v, idle, water))).includes('entity.generic.extinguish_fire'), false)
})

test('龙：翅膀扇到底响一下、隔一阵吼一声、死的那一声到处都听得见；复活时哪几 tick 有吼声', () => {
  const d = new Dragon(0, 90, 0)
  const n = new DragonNoise(d)
  d.setPhase('holding')
  let flaps = 0
  let growls = 0
  for (let i = 0; i < 2000; i++) {
    d.prevFlap = d.flap
    d.flap += 0.05
    for (const s of hear(() => n.tick())) {
      if (s.id.endsWith('flap')) flaps++
      if (s.id.endsWith('growl')) growls++
    }
  }
  assert.ok(Math.abs(flaps - 100) <= 1, String(flaps))
  assert.ok(growls >= 5 && growls <= 10, String(growls))
  d.vitals.health = 0
  const dead = [...hear(() => n.tick()), ...hear(() => n.tick())]
  assert.deepEqual(dead.map((s) => [s.id, s.everywhere]), [['entity.ender_dragon.death', true]])
  const at = (step: string) => Array.from({ length: 120 }, (_, t) => t).filter((t) => hear(() => revival(step, t)).length)
  assert.deepEqual(at('prepare'), [0, 50, 51, 52, 95, 96, 97, 98, 99])
  assert.deepEqual(at('dragon'), [1, 2, 3, 4, ...Array.from({ length: 20 }, (_, i) => 80 + i)])
  assert.deepEqual(at('pillars'), [])
})

test('展示框：挂、放、转、打出来、打下来；荧光的是另一套', () => {
  const block = (x: number, y: number, z: number) => (x === 0 && y === 5 && z === 0 ? st('stone') : BlockType.air)
  const f = new Frames({ terrain: { dimension: 'overworld', getBlock: block } as never, shape: (x, y, z) => collisionBoxes(block(x, y, z)), scripts: () => null, drop: () => {} })
  const l = names(
    hear(() => {
      f.put({ x: 0, y: 5, z: 0, nx: 0, ny: 0, nz: 1 }, 'minecraft:glow_item_frame')
      const one = f.list[0]
      f.use(one, { item: 'minecraft:apple', count: 1 })
      f.use(one, null)
      f.hit(one, { player: true })
      f.hit(one, { player: true })
    })
  )
  assert.deepEqual(l, ['place', 'add_item', 'rotate_item', 'remove_item', 'break'].map((x) => `entity.glow_item_frame.${x}`))
})
