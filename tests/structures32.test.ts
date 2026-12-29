/**
 * v32：自己画结构。
 *
 *   模板文件：一层层画的 JSON、原版 .nbt（mod 包里的）
 *   放在哪：哨站只在简化下界、离要塞远一点（exclusion_zone）、还不会造的不造、地面上的跟着地面（红宝石 mod 的神坛）
 *   带着的生物：手里的东西、不参加打猎、不会消失，一个区块只放一次
 *   /place：转着放、箱子、桥墩
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setMods } from '../src/mod/content'
import { loadModFromDisk } from './loadMods'
import { builtinPack } from './loadDatapack'
import { makeZip } from './helpers/fileFormats'

const rubies = loadModFromDisk('rubies')
// v34：标签跟着 mod 走，方块表建好以后不能再换，所以一开始就装上；它说的那种结构只有最后一个测试的世界里有
const lighthouse = { manifest: { id: 'lights', name: 'lights', version: '1' }, files: { 'data/minecraft/tags/worldgen/structure/eye_of_ender_located.json': { values: ['lights:lighthouse'] } } }
setMods([rubies, lighthouse as never])

const { packDrawn, listCells } = await import('../src/terrain/worldgen/structure/templateFile')
const { templateNbt } = await import('../tools/vanilla/templateNbt')
const { packageFromFiles } = await import('../src/mod/package')
const { readZip } = await import('../src/mod/zip')
const { Worldgen } = await import('../src/terrain/worldgen/Worldgen')
const { chunkSource } = await import('../src/terrain/worker/surface')
const { EYE_TARGETS, Structures } = await import('../src/terrain/worldgen/structure/structures')
const { EntityManager } = await import('../src/entity')
const { fullStateName, NAME_BY_STATE, parseState } = await import('../src/terrain/blocks')
const { Piglin } = await import('../src/entity/piglins')
const { Hoglin } = await import('../src/entity/hoglin')
type StructureStart = NonNullable<ReturnType<InstanceType<typeof Structures>['startAt']>>

const world = (settings: string, seed = 42n) => {
  // 村庄（v40）会把旁边的地面垫高，神坛碰巧挨着一座的时候就量不准了，先关掉
  const off = { structures: [], placement: { type: 'minecraft:random_spread', spacing: 24, separation: 9, salt: 1 } }
  const wg = new Worldgen([builtinPack(), { name: 'mod', files: { ...rubies.files, 'data/demo/worldgen/structure_set/villages.json': off } } as never])
  wg.setSeed(seed)
  const s = wg.getSettings(settings)
  return chunkSource(wg, settings, s)
}
const OVER = new Worldgen([builtinPack()]).getSettings('demo:overworld_lite')
const nether = world('demo:nether_lite')
const over = world('demo:overworld_lite')
/** 从原点往外找 n 座 */
const find = (s: InstanceType<typeof Structures>, id: string, n: number): StructureStart[] => {
  const out = new Map<string, StructureStart>()
  for (let r = 0; out.size < n && r < 60; r++)
    for (const [x, z] of [[r, 0], [0, r], [-r, r], [r, -r]]) {
      const at = s.nearest(x * 320, z * 320, id, 4)
      if (at) out.set(`${at.x},${at.z}`, s.startAt(at.x >> 4, at.z >> 4)!)
    }
  return [...out.values()].slice(0, n)
}

const DRAWN = {
  key: {
    '#': 'stone_bricks',
    S: 'stone_brick_stairs[facing=east]',
    C: { block: 'chest[facing=south]', loot: 'rubies:chests/shrine' },
    J: { block: 'jigsaw[orientation=east_up]', name: 'my:door', pool: 'my:rooms', final: 'air' },
    P: { mob: 'piglin', holding: 'golden_sword', yaw: 90 },
    H: { mob: 'hoglin', baby: true },
    W: { block: 'spawner', mob: 'blaze' }
  },
  layers: [['###', '# #'], ['CSJ', 'P.H'], ['W']]
}

test('一层层画的模板：空格是不管、点是空气；箱子、接口、刷怪笼、生物', () => {
  const t = packDrawn(DRAWN, '测试')
  assert.deepEqual(t.size, [3, 3, 2])
  const cells = new Map(listCells(t).map(([x, y, z, k]) => [`${x},${y},${z}`, t.palette[k].Name]))
  assert.equal(cells.get('1,0,1'), undefined, '空格不放')
  assert.equal(cells.get('1,1,1'), 'minecraft:air')
  assert.equal(cells.get('1,1,0'), 'minecraft:stone_brick_stairs')
  assert.equal(cells.get('0,1,1'), 'minecraft:air', '站生物的那一格是空气')
  assert.equal(cells.get('1,2,0'), undefined, '短的行、少的行后面都不管')
  const nbt = new Map(t.nbt!.map(([x, y, z, n]) => [`${x},${y},${z}`, n]))
  assert.equal(nbt.get('0,1,0')!.LootTable, 'rubies:chests/shrine')
  assert.equal(nbt.get('2,1,0')!.name, 'my:door')
  assert.equal(nbt.get('2,1,0')!.final_state, 'minecraft:air')
  assert.match(JSON.stringify(nbt.get('0,2,0')), /minecraft:blaze/)
  assert.deepEqual(t.entities!.map((e) => [e.nbt.id, ...e.pos]), [['minecraft:piglin', 0.5, 1, 1.5], ['minecraft:hoglin', 2.5, 1, 1.5]])
  assert.throws(() => packDrawn({ key: {}, layers: [['x']] }, '测试'), /测试.*「x」/)
})

test('mod 包里的原版 .nbt：转成一样的模板；旧文件夹名 structures 也认；坏的跳过并提醒', async () => {
  const nbt = templateNbt(packDrawn(DRAWN))
  const zip = makeZip([
    { name: 'pack.mcmeta', data: '{"pack":{"pack_format":61,"description":"x"}}' },
    { name: 'data/my/structure/hut/a.nbt', data: nbt },
    { name: 'data/my/structures/b.nbt', data: nbt },
    { name: 'data/my/structure/bad.nbt', data: 'not nbt' }
  ] as never)
  const { pkg, warnings } = await packageFromFiles(await readZip(zip), 'huts.zip')
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /bad\.nbt/)
  assert.deepEqual(Object.keys(pkg.files).sort(), ['data/my/structure/b.json', 'data/my/structure/hut/a.json'])
  const norm = (t: ReturnType<typeof packDrawn>) => listCells(t).map(([x, y, z, k]) => [x, y, z, t.palette[k].Name, JSON.stringify(t.palette[k].Properties ?? {})].join()).sort()
  const got = pkg.files['data/my/structure/hut/a.json'] as ReturnType<typeof packDrawn>
  assert.deepEqual(norm(got), norm(packDrawn(DRAWN)))
  assert.deepEqual(got.nbt!.map((n) => n.slice(0, 3).join()).sort(), packDrawn(DRAWN).nbt!.map((n) => n.slice(0, 3).join()).sort())
  assert.equal(got.entities!.length, 2)
  assert.equal((got.entities![0].nbt.HandItems as { id: string }[])[0].id, 'minecraft:golden_sword')
})

test('哨站：只在简化下界有；离要塞那张网的格子 7 个区块以上', () => {
  const list = find(nether.structures, 'demo:outpost', 40)
  assert.equal(list.length, 40)
  const spots: [number, number][] = []
  const s = nether.structures as unknown as { spot(p: object, x: number, z: number): [number, number] }
  for (let gx = -40; gx <= 40; gx++) for (let gz = -40; gz <= 40; gz++) spots.push(s.spot({ spacing: 27, separation: 4, salt: 30084232 }, gx, gz))
  for (const o of list) assert.ok(spots.every(([x, z]) => Math.abs(x - o.cx) > 7 || Math.abs(z - o.cz) > 7), `${o.cx},${o.cz}`)
  assert.ok(find(nether.structures, 'minecraft:fortress', 1).length)
  assert.equal(over.structures.nearest(0, 0, 'demo:outpost'), null)
  // 地形一模一样、只是不叫 demo: 的下界（原版的就是这样）：哨站不能多出来，也不能占了堡垒遗迹的位置
  const base = builtinPack()
  const lite = Object.keys(base.files).find((f) => f.endsWith('noise_settings/nether_lite.json'))!
  const same = new Worldgen([base, { name: 'my', files: { 'data/my/worldgen/noise_settings/nether.json': base.files[lite] } } as never])
  same.setSeed(42n)
  const sets = (id: string) => (chunkSource(same, id, same.getSettings(id)).structures as unknown as { sets: { structures: { structure: string }[] }[] }).sets.flatMap((x) => x.structures.map((y) => y.structure))
  assert.ok(sets('demo:nether_lite').includes('demo:outpost'))
  assert.ok(!sets('my:nether').includes('demo:outpost'))
})

test('还没做的写法（另外两种地形跟着变、池子别名、没有零件）：不造，也不报错', () => {
  const make = (more: object) => {
    const wg = new Worldgen([builtinPack()])
    const reg = wg.registry
    const def = { ...(reg.structureDef.get('demo:outpost') as object), ...more }
    const s = new Structures(1n, ['minecraft:nether_wastes'], () => 'minecraft:nether_wastes', { defs: [['my:a', def]], sets: [['my:s', { structures: [{ structure: 'my:a', weight: 1 }], placement: { type: 'minecraft:random_spread', spacing: 8, separation: 2, salt: 5 } }]], pools: reg.templatePool, templates: reg.structure, processors: reg.processorList })
    return s.nearest(0, 0, 'my:a')
  }
  assert.ok(make({}))
  // v40：村庄用的两样做了
  assert.ok(make({ terrain_adaptation: 'beard_thin' }))
  assert.ok(make({ use_expansion_hack: true }))
  assert.equal(make({ terrain_adaptation: 'beard_box' }), null)
  assert.equal(make({ terrain_adaptation: 'encapsulate' }), null)
  assert.equal(make({ pool_aliases: [{}] }), null)
  assert.equal(make({ start_pool: 'my:nothing' }), null)
})

test('结构里刷什么：写了 spawn_overrides 才有，范围可以是整座或者每一块', () => {
  const wg = new Worldgen([builtinPack()])
  const reg = wg.registry
  const base = reg.structureDef.get('demo:outpost') as object
  const spawns = [{ type: 'minecraft:blaze', weight: 1, minCount: 1, maxCount: 1 }]
  const s = new Structures(1n, ['minecraft:nether_wastes'], () => '', { defs: [['my:a', { ...base, spawn_overrides: { monster: { bounding_box: 'full', spawns } } }], ['my:b', { ...base, spawn_overrides: { monster: { bounding_box: 'piece', spawns } } }], ['my:c', base]] as never, sets: [], pools: reg.templatePool, templates: reg.structure, processors: reg.processorList })
  assert.deepEqual(s.monstersOf('my:a'), { monsters: spawns, rule: 'full' })
  assert.deepEqual(s.monstersOf('my:b'), { monsters: spawns, rule: 'piece' })
  assert.equal(s.monstersOf('my:c'), null)
  assert.equal(s.monstersOf('minecraft:fortress')!.rule, 'fortress')
})

test('红宝石 mod 的神坛：台面跟着地面，小路接在台边上，箱子用 mod 自己的战利品表', () => {
  const list = find(over.structures, 'rubies:shrine', 12)
  assert.equal(list.length, 12)
  let paths = 0
  let chests = 0
  for (const s of list) {
    const altar = s.pieces[0]
    const [mx, mz] = [(altar.box.x0 + altar.box.x1 + 1) >> 1, (altar.box.z0 + altar.box.z1 + 1) >> 1]
    // 地面最上面那块方块有多高，在台子正中间量
    const top = over.proto(mx >> 4, mz >> 4).worldSurfaceWG[(mz & 15) * 16 + (mx & 15)] + OVER.minY - 1
    // 地基 4 层在地下，第 5 层是台面，和地面平
    assert.equal(altar.box.y0 + 4, top)
    paths += s.pieces.length - 1
    for (const p of s.pieces.slice(1)) assert.equal(p.box.y0, altar.box.y0)
    // 真的生成一遍
    for (let cx = s.box.x0 >> 4; cx <= s.box.x1 >> 4; cx++)
      for (let cz = s.box.z0 >> 4; cz <= s.box.z1 >> 4; cz++) {
        for (const [, , , be] of over.blockEntities(cx, cz, over.withDecorations(cx, cz))) if (be.kind === 'chest') {
          assert.equal(be.loot!.table, 'rubies:chests/shrine')
          chests++
        }
      }
  }
  assert.ok(paths >= 15, String(paths))
  assert.equal(chests, 12)
})

test('一座哨站分到各个区块里：每只生物只归一个区块', () => {
  const s = find(nether.structures, 'demo:outpost', 1)[0]
  const all: string[] = []
  for (let cx = (s.box.x0 >> 4) - 1; cx <= (s.box.x1 >> 4) + 1; cx++)
    for (let cz = (s.box.z0 >> 4) - 1; cz <= (s.box.z1 >> 4) + 1; cz++)
      for (const m of nether.madeMobs(cx, cz)) {
        assert.deepEqual([Math.floor(m.x) >> 4, Math.floor(m.z) >> 4], [cx, cz])
        all.push([m.type, m.x, m.y, m.z].join())
      }
  assert.ok(all.length > 3)
  assert.equal(new Set(all).size, all.length)
  // 和一次造出来的一样多
  assert.equal(nether.structures.buildAt('structure', 'demo:outpost', s.cx * 16, 0, s.cz * 16)!.mobs.length, all.length)
})

test('模板里带着的生物：手里的东西、大小、不打猎、不消失；同一个区块不放第二次；存了读回来还是这样', () => {
  const env = { ready: () => true, world: () => ({}) as never, addDrop: () => {} }
  const em = new EntityManager(env)
  em.load(new Map())
  const at = { x: 1.5, y: 5, z: 2.5, yaw: 90 }
  const made = [
    { ...at, type: 'minecraft:piglin', nbt: { HandItems: [{ id: 'minecraft:crossbow', count: 1 }, {}], PersistenceRequired: 1, CannotHunt: 1 } },
    { ...at, type: 'minecraft:hoglin', nbt: { Age: -24000, PersistenceRequired: 1, CannotBeHunted: 1 } },
    { ...at, type: 'minecraft:piglin_brute', nbt: {} },
    { ...at, type: 'minecraft:magma_cube', nbt: { Size: 3 } },
    { ...at, type: 'minecraft:panda', nbt: {} }
  ]
  em.onSpawns(0, 0, [], made as never)
  em.onSpawns(0, 0, [], made as never)
  assert.deepEqual(em.mobs.map((m) => m.kind), ['piglin', 'hoglin', 'piglin_brute', 'magma_cube'], '不认识的不放，也不放第二遍')
  const check = (list: typeof em.mobs) => {
    const [p, h, b, c] = list
    assert.ok(p instanceof Piglin && h instanceof Hoglin)
    assert.equal(p.gear!.main!.item, 'minecraft:crossbow')
    assert.equal(p.isBaby, false)
    assert.ok(p.cannotHunt && p.kept)
    assert.ok(h.isBaby && h.cannotBeHunted && h.kept)
    assert.equal(b.gear!.main!.item, 'minecraft:golden_axe')
    assert.equal(b.kept, false)
    assert.equal((c as unknown as { size: number }).size, 4)
  }
  check(em.mobs)
  assert.equal(em.mobs[0].yaw, 90)
  const em2 = new EntityManager(env)
  em2.load(new Map([['0,0', JSON.parse(JSON.stringify(em.save('0,0')!))]]))
  assert.equal(em2.wantsSpawn(0, 0), false)
  // 没有真的世界，只要读回来，不让它们动
  for (const m of em.mobs) (Object.getPrototypeOf(m) as { tick(): void }).tick = () => {}
  em2.tick()
  check(em2.mobs)
})

test('/place：模板转着放；要塞的桥墩单独给出来；没有的名字是 null', () => {
  const S = nether.structures
  const a = S.buildAt('template', 'demo:outpost/hall', 100, 70, 100, 0)!
  const b = S.buildAt('template', 'demo:outpost/hall', 100, 70, 100, 1)!
  const cells = (r: typeof a) => {
    const m = new Map<string, string>()
    for (let i = 0; i < r.cells.length; i += 4) m.set(`${r.cells[i]},${r.cells[i + 1]},${r.cells[i + 2]}`, fullStateName(r.cells[i + 3]))
    return m
  }
  const [ca, cb] = [cells(a), cells(b)]
  assert.equal(ca.size, cb.size)
  assert.ok(![...ca.values()].some((s) => s.includes('jigsaw')), '接口都变成了别的')
  // 顺时针转 90°：(dx, dz) → (−dz, dx)
  for (const [k, v] of ca) {
    const [x, y, z] = k.split(',').map(Number)
    const w = cb.get(`${100 - (z - 100)},${y},${100 + (x - 100)}`)
    assert.equal(w?.split('[')[0], v.split('[')[0], k)
  }
  const chest = S.buildAt('template', 'demo:outpost/pen', 0, 70, 0)!.blocks
  assert.deepEqual(chest.map((c) => c[3].kind), ['chest'])
  const o = S.buildAt('structure', 'demo:outpost', 5, 0, 5)!
  assert.ok(o.cells.length > 4000 && o.legs.length === 0 && o.mobs.length > 0)
  const f = S.buildAt('structure', 'minecraft:fortress', 5, 0, 5)!
  assert.ok(f.legs.length > 0)
  for (let i = 0; i < f.legs.length; i += 4) assert.equal(NAME_BY_STATE[f.legs[i + 3]], 'minecraft:nether_bricks')
  const low = (a: Int32Array) => {
    let y = Infinity
    for (let i = 1; i < a.length; i += 4) y = Math.min(y, a[i])
    return y
  }
  assert.ok(low(f.legs) < 10 && low(f.cells) > 40, '桥墩一直到底，桥身都在上面')
  assert.ok(f.cells.includes(parseState('minecraft:nether_bricks')!))
  assert.equal(S.buildAt('structure', 'my:nothing', 0, 0, 0), null)
  assert.equal(S.buildAt('template', 'my:nothing', 0, 0, 0), null)
})

// ---------------------------------------------------------------- v34

test('v34：地面上的结构和埋着的要塞在一个世界里：要塞周围的区块生成得出来，要塞、神坛都在', () => {
  // 要塞要改地形，神坛要问地形多高：以前互相等，调用栈溢出，整个世界一个区块都出不来
  const at = over.structures.nearest(0, 0, 'minecraft:stronghold')!
  assert.ok(at)
  const count = (cx: number, cz: number, re: RegExp) => over.withDecorations(cx, cz).reduce((n, s) => n + (re.test(NAME_BY_STATE[s]) ? 1 : 0), 0)
  let bricks = 0
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) bricks += count((at.x >> 4) + dx, (at.z >> 4) + dz, /stone_bricks$/)
  assert.ok(bricks > 1000, `石砖 ${bricks}`)
  // 地形给要塞让位置，别处不动
  assert.ok(over.structures.beardAt(at.x >> 4, at.z >> 4))
  assert.equal(over.structures.beardAt((at.x >> 4) + 40, (at.z >> 4) + 40), null)
  const shrine = find(over.structures, 'rubies:shrine', 1)[0]
  assert.ok(count(shrine.cx, shrine.cz, /stone_brick/) > 0)
})

test('v34：mod 能让末影之眼去找别的结构（标签），也能一圈一圈地放结构（concentric_rings）', () => {
  const files = {
    'data/lights/worldgen/structure/lighthouse.json': rubies.files['data/rubies/worldgen/structure/shrine.json'],
    'data/lights/worldgen/structure_set/lighthouses.json': {
      structures: [{ structure: 'lights:lighthouse', weight: 1 }],
      placement: { type: 'minecraft:concentric_rings', distance: 3, spread: 3, count: 12, preferred_biomes: ['minecraft:plains'], salt: 0 }
    }
  }
  const wg = new Worldgen([builtinPack(), { name: 'mod', files: { ...rubies.files, ...files } } as never])
  wg.setSeed(42n)
  const s = chunkSource(wg, 'demo:overworld_lite', wg.getSettings('demo:overworld_lite')).structures
  const spots = s.allSpots('lights:lighthouses')
  assert.equal(spots.length, 12)
  // 间距 3：第一圈离中心 3×4 = 12 个区块上下，再差几个，再挪 7 格去找喜欢的群系
  for (const [x, z] of spots.slice(0, 3)) assert.ok(Math.abs(Math.hypot(x, z) - 12) < 4 + 11, `${x},${z}`)
  const near = s.nearest(0, 0, EYE_TARGETS)!
  assert.equal(near.id, 'lights:lighthouse')
  assert.ok(spots.some(([x, z]) => x * 16 === near.x && z * 16 === near.z))
  // 没有灯塔的世界：只找要塞（神坛近得多，但是不在标签里）
  assert.equal(over.structures.nearest(0, 0, EYE_TARGETS)!.id, 'minecraft:stronghold')
  assert.equal(over.structures.nearest(0, 0, '#minecraft:nope'), null)
})
