/**
 * 下界传送门（v28）：和原版 1.21.4 的结果逐条对照（tools/vanilla/make-portal-fixture.py 生成），再加上我们自己的部分（两个世界的存档、切换）
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { BLOCK_BY_NAME, BlockType, fullStateName, NAME_BY_STATE, parseState } from '../src/terrain/blocks'
import { collisionBoxes } from '../src/control/shapes'
import { neighborUpdates } from '../src/terrain/placement'
import { ignitable } from '../src/terrain/fire'
import * as P from '../src/terrain/portal'
import { type ArrivalWorld, entryOf, PortalArrival } from '../src/control/travel'
import { portalCells } from '../src/save/anvil'
import { chunkKeyIn, parseDimension, settingsOf } from '../src/save/dimension'
import { MemoryStore } from '../src/save/store'
import { WorldSave } from '../src/save/WorldSave'
import { protoChunk } from '../src/terrain/worker/surface'
import { Worldgen } from '../src/terrain/worldgen/Worldgen'
import { builtinPack } from './loadDatapack'
import type { Axis, Box, PortalWorld, Pos } from '../src/terrain/portal'

type Case = { in: string[]; out: string[] }
const F = JSON.parse(readFileSync(new URL('./fixtures/portals28.json', import.meta.url), 'utf8')) as Record<string, Record<string, Case>>

const nums = (s: string) => s.split(',').map(Number)
const state = (s: string) => parseState(s.includes(':') ? s : `minecraft:${s}`)!
/** 平坦世界（地面在 y = -61）加上摆的方块 */
class Flat implements PortalWorld {
  readonly minY: number = -64
  readonly maxY: number = 319
  readonly cells = new Map<string, number>()
  constructor(blocks = '-', readonly base: (x: number, y: number, z: number) => number = (_x, y) => (y > -61 ? BlockType.air : y === -61 ? BlockType.grass : y === -64 ? BlockType.bedrock : BlockType.dirt)) {
    if (blocks !== '-')
      for (const b of blocks.split(';')) {
        const [x, y, z, s] = b.split(',')
        this.cells.set(`${x},${y},${z}`, state(s.replaceAll('&', ',')))
      }
  }
  get = (x: number, y: number, z: number): number | null => this.cells.get(`${x},${y},${z}`) ?? this.base(x, y, z)
  put = (x: number, y: number, z: number, s: number): void => void this.cells.set(`${x},${y},${z}`, s)
  /** 和游戏里一样：写进去、点着了就开门、邻居跟着变 */
  update(x: number, y: number, z: number, s: number): void {
    if (this.get(x, y, z) === s) return // 没变就不通知（原版 setBlock 返回 false）
    this.put(x, y, z, s)
    neighborUpdates(this, (x, y, z, s) => this.put(x, y, z, s), x, y, z)
  }
  portals(): string {
    return [...this.cells].filter(([, s]) => P.isPortal(s)).map(([k, s]) => `${k},${P.portalAxis(s)}`).sort().join(';')
  }
}
const sorted = (s: string) => s.split(';').filter(Boolean).sort().join(';')

test('点门：什么样的门框点得着、填满哪些格子；拆掉一块以后剩下哪些', () => {
  let lit = 0
  for (const [name, c] of Object.entries(F.light)) {
    const [at, blocks, breaks] = c.in
    const [x, y, z] = nums(at)
    const w = new Flat(blocks)
    w.put(x, y, z, BLOCK_BY_NAME['minecraft:fire'])
    const f = P.findPortal(w, x, y, z)
    if (f) P.fill(f, w.put)
    neighborUpdates(w, w.put, x, y, z)
    assert.equal(w.portals(), sorted(c.out[0]), name)
    if (f) lit++
    if (breaks === '-') continue
    breaks.split(';').forEach((b, i) => {
      const [bx, by, bz, s] = b.split(',')
      w.update(+bx, +by, +bz, state(s))
      assert.equal(w.portals(), sorted(c.out[2 + i]), `${name} 拆第 ${i + 1} 块`)
    })
  }
  assert.ok(lit > 50)
})

test('打火石能不能点：悬空的地方只有门框里才点得着，要看人朝着哪边', () => {
  const DIR: Record<string, Axis> = { a: 'x', c: 'z', d: 'z', e: 'x', f: 'x' }
  for (const [name, c] of Object.entries(F.can)) {
    const [at, dir, blocks] = c.in
    const [x, y, z] = nums(at)
    if (dir === 'a') continue // 朝下看不影响：游戏里用的是人的水平朝向
    assert.equal(ignitable(new Flat(blocks), x, y, z, DIR[dir]) !== null, c.out as unknown as string === 'true', name)
  }
})

const hash = (x: number, y: number, z: number, n: number): number => {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  return (h >>> 0) % n
}
/** 考场地形，和 PortalDump.java 里的一样 */
function terrain(kind: string, seed: number, x: number, y: number, z: number, bottom: number, top: number): string {
  const d = y - bottom
  if (kind.startsWith('nether') && (y === bottom || (y === top && kind !== 'netherroof'))) return 'bedrock'
  if (kind === 'netherroof') return y !== top && d < 121 + (seed % 4) ? 'netherrack' : 'air'
  if (kind === 'hills') {
    const h = hash(x >> 2, seed, z >> 2, 7) + hash(x, seed + 1, z, 2)
    return d < h ? 'stone' : d === h ? ['air', 'air', 'short_grass', 'snow', seed % 2 ? 'lava' : 'water', seed % 2 ? 'lava' : 'water', 'torch', 'air'][hash(x >> 1, seed + 2, z >> 1, 8)] : 'air'
  }
  if (kind === 'spikes') return d <= hash(x, seed, z, 14) ? 'stone' : 'air'
  if (kind === 'caves' || kind === 'nethercaves') return hash(x >> 2, (y >> 2) + seed * 1000, z >> 2, 5) < 3 ? (d < 12 ? 'lava' : 'air') : 'netherrack'
  if (kind === 'nethertight') return hash(x >> 1, (y >> 1) + seed * 1000, z >> 1, 3) === 0 ? 'air' : 'netherrack'
  return 'netherrack'
}

test('造门：丘陵、尖刺、洞穴、下界里的位置和原版一样，没地方就悬空造一个带平台的', () => {
  let platforms = 0
  for (const [name, c] of Object.entries(F.place)) {
    const [kind, seedText, at, axis] = c.in.map(String)
    const nether = kind.startsWith('nether')
    const [cx, cy, cz] = nums(at)
    const bottom = nether ? 0 : -60
    const top = nether ? 127 : -20
    const ids = new Map<string, number>()
    const id = (n: string) => ids.get(n) ?? (ids.set(n, state(n)), ids.get(n)!)
    const flat = new Flat()
    const w = new Flat('-', (x, y, z) => (y < bottom ? (nether ? BlockType.air : flat.base(x, y, z)) : y > top || Math.abs(x - cx) > 20 || Math.abs(z - cz) > 20 ? BlockType.air : id(terrain(kind, +seedText, x, y, z, bottom, top))))
    const nw: PortalWorld = nether ? { get: w.get, minY: 0, maxY: 255 } : w
    const spot = P.placeFor(nw, cx, cy, cz, axis as Axis, nether ? 127 : undefined)
    assert.ok(spot, name)
    if (spot.platform) platforms++
    const r = P.build(spot, axis as Axis, w.put)
    assert.equal([r.x, r.y, r.z, r.width, r.height].join(), c.out[0], `${name} ${c.in}`)
    const put = [...w.cells].filter(([k]) => +k.split(',')[1] >= bottom).map(([k, s]) => {
      const [x, y, z] = nums(k)
      return [x - r.x, y - r.y, z - r.z, fullStateName(s).slice(10, 11)].join()
    })
    // 原版放门框的时候旁边的水和岩浆会碰出黑曜石，那不是门的一部分
    const want = c.out[1].split(';').filter((s) => {
      const [dx, dy, dz] = nums(s)
      const lava = r.y + dy <= top && r.y + dy >= bottom && /lava/.test(terrain(kind, +seedText, r.x + dx, r.y + dy, r.z + dz, bottom, top))
      return s && !s.endsWith('a') && !(lava && !w.cells.has(`${r.x + dx},${r.y + dy},${r.z + dz}`))
    })
    assert.equal(put.filter((s) => !s.endsWith('a')).sort().join(';'), want.sort().join(';'), name)
  }
  assert.ok(platforms >= 5)
})

test('找最近的门：下界看 16 格、主世界 128 格', () => {
  for (const [name, c] of Object.entries(F.near)) {
    const [x, y, z] = nums(c.in[0])
    const list = c.in[2].split(';').map((s) => nums(s.split(',').slice(0, 3).join()) as Pos)
    assert.equal(P.nearest(list, x, y, z, P.searchRadius(String(c.in[1]) === '1'))?.join() ?? '-', c.out as unknown as string, name)
  }
})

test('一片不规则的传送门里最大的一扇', () => {
  for (const [name, c] of Object.entries(F.rect)) {
    const [x, y, z] = nums(c.in[0])
    const r = P.rectangleAt(new Flat(c.in[2]), x, y, z)!
    assert.equal([r.x, r.y, r.z, r.width, r.height].join(), c.out as unknown as string, name)
  }
})

const SIZE: Record<string, [number, number]> = { pig: [0.9, 0.9], zombie: [0.6, 1.95], chicken: [0.4, 0.7], enderman: [0.6, 2.9], item: [0.25, 0.25], cow: [0.9, 1.4], slime: [0.52, 0.52], ghast: [4, 4], spider: [1.4, 0.9] }
test('从哪里进就从哪里出，方向不一样转 90°，卡住了往旁边挪', () => {
  let moved = 0
  for (const [name, c] of Object.entries(F.exit)) {
    const [mob, a, at, b, blocks] = c.in
    const [width, height] = SIZE[mob]
    const rect = (s: string): P.PortalRect => {
      const q = s.split(',')
      return { x: +q[0], y: +q[1], z: +q[2], width: +q[3], height: +q[4], axis: q[5] as Axis }
    }
    const [from, to] = [rect(a), rect(b)]
    const [x, y, z] = nums(at)
    const body = { width: Math.fround(width), height: Math.fround(height) }
    const rel = P.enterAt(from, { x, y, z }, body, mob !== 'item')
    const near = (got: number[], want: number[], what: string) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-6, `${name} ${mob} ${what}: ${got} ≠ ${want}`))
    near([rel.x, rel.y, rel.z], nums(c.out[0]), '相对位置')
    const out = P.leaveAt(to, from.axis, rel, body)
    const w = new Flat(blocks)
    const pos = P.squeezeOut(out.pos, body, (r) => boxesIn(w, r))
    if (Math.abs(pos.x - out.pos.x) + Math.abs(pos.z - out.pos.z) + Math.abs(pos.y - out.pos.y) > 1e-6) moved++
    near([pos.x, pos.y, pos.z, out.turn], nums(c.out[1]), '出来的地方')
  }
  assert.ok(moved >= 15, `${moved}`)
})
function* boxesIn(w: PortalWorld, r: Box): Generator<Box> {
  for (let x = Math.floor(r[0]) - 1; x <= Math.floor(r[3]) + 1; x++)
    for (let y = Math.floor(r[1]) - 1; y <= Math.floor(r[4]) + 1; y++)
      for (let z = Math.floor(r[2]) - 1; z <= Math.floor(r[5]) + 1; z++) for (const b of collisionBoxes(w.get(x, y, z)!)) yield [x + b.minX, y + b.minY, z + b.minZ, x + b.maxX, y + b.maxY, z + b.maxZ]
}

test('站在门里多久才走：和原版 PortalProcessor 逐 tick 对照；走完以后不出来就不会再走', () => {
  for (const [creative, steps, want] of (F as unknown as { wait: [number, string, string[]][] }).wait) {
    const t = new P.PortalTimer(P.PORTAL_COOLDOWN.player)
    const got = [...steps].map((c) => {
      t.cooldown = 0 // 夹具里没有冷却，单独看
      if (c === '1') t.touch(8, -60, 8)
      const go = t.tick(creative ? P.PORTAL_DELAY.creative : P.PORTAL_DELAY.survival)
      return `${t.time}${go ? '!' : ''}${t.time <= 0 ? 'x' : ''}`
    })
    assert.deepEqual(got, want, `${creative} ${steps}`)
  }
  const D = (F as unknown as { delay: Record<string, number> }).delay
  assert.equal(P.PORTAL_COOLDOWN.player, D.player)
  for (const m of ['pig', 'item', 'enderman']) assert.equal(P.PORTAL_COOLDOWN.other, D[m])
  const t = new P.PortalTimer(10)
  t.cooldown = 10
  for (let i = 0; i < 500; i++) {
    t.touch(0, 0, 0)
    assert.equal(t.tick(0), false)
  }
  for (let i = 0; i < 10; i++) t.tick(0)
  t.touch(0, 0, 0)
  assert.equal(t.tick(0), true, '走出来 10 tick 以后又能走了')
})

// ------------------------------------------------------------------ 走过去（travel.ts）

class Side extends Flat implements ArrivalWorld {
  override readonly minY: number = 0
  override readonly maxY: number = 127
  missing = new Set<string>()
  loaded = (cx: number, cz: number) => !this.missing.has(`${cx},${cz}`)
  fill = (cells: Pos[], s: number) => cells.forEach(([x, y, z]) => this.put(x, y, z, s))
  boxes = (r: Box) => boxesIn(this, r)
}
const PLAYER = { width: Math.fround(0.6), height: Math.fround(1.8) }
const RACK = BLOCK_BY_NAME['minecraft:netherrack']
/** 下界：y 0..39 是下界岩，上面是空的 */
const plain = () => new Side('-', (_x, y) => (y < 40 ? RACK : BlockType.air))

test('走过去再走回来：第一次造门，第二次用原来的门，从进去的那个位置出来', () => {
  const over = new Side('-', (_x, y) => (y < 64 ? BlockType.stone : BlockType.air))
  const rect = P.build({ x: 803, y: 64, z: -1605, platform: false }, 'z', over.put)
  const pos = { x: 803.5, y: 64, z: -1604.2 }
  const entry = entryOf(over, [803, 64, -1605], pos, PLAYER)!
  assert.equal(entry.axis, 'z')
  const nether = plain()
  const go = new PortalArrival(nether, 'nether', entry, [])
  assert.deepEqual(go.target, [100, 64, -201])
  nether.missing.add('5,-13')
  assert.equal(go.finish(PLAYER), null, '周围的区块没好就等着')
  nether.missing.clear()
  const r = go.finish(PLAYER)!
  assert.equal(r.made, true)
  assert.equal(r.rect.axis, 'z', '新门和进去的门一个方向')
  assert.equal(r.rect.y, 40)
  assert.equal(r.turn, 0)
  assert.ok(Math.abs(r.pos.z - r.rect.z - (pos.z - rect.z)) < 1e-6 && r.pos.x === r.rect.x + 0.5)
  // 回来：主世界那扇门在 128 格以内，就是它
  const back = entryOf(nether, [r.rect.x, r.rect.y, r.rect.z], r.pos, PLAYER)!
  const home = new PortalArrival(over, 'overworld', back, [[803, 64, -1605], [803, 65, -1605], [900, 64, -1700]])
  const h = home.finish(PLAYER)!
  assert.equal(h.made, false)
  assert.deepEqual([h.rect.x, h.rect.y, h.rect.z], [803, 64, -1605])
  assert.ok(Math.abs(h.pos.z - pos.z) < 1e-6)
  // 第二次去：16 格以内有门，不再造
  const again = new PortalArrival(nether, 'nether', entry, [[r.rect.x, r.rect.y, r.rect.z]]).finish(PLAYER)!
  assert.equal(again.made, false)
  assert.equal(entryOf(nether, [0, 90, 0], pos, PLAYER), null)
})

test('记着的门其实已经没了：到了那边重新造一座', () => {
  const nether = plain()
  const r = new PortalArrival(nether, 'nether', { x: 80, y: 60, z: 80, axis: 'x', rel: { x: 0.5, y: 0, z: 0 } }, [[12, 40, 12]]).finish(PLAYER)!
  assert.equal(r.made, true)
  assert.equal([...nether.cells.values()].filter(P.isPortal).length, 6)
})

// ------------------------------------------------------------------ 存档

test('存档：两个维度各存各的，关掉再开还在下界；旧存档不用改', async () => {
  const store = new MemoryStore()
  await WorldSave.ensure(store, { id: 'w', name: 'w', seed: '1', settings: 'minecraft:overworld' })
  const a = (await WorldSave.open(store, 'w'))!
  assert.equal(a.world.dimension, 'overworld')
  const state = { player: null, dayTime: 1, daylightCycle: true }
  a.edits.set('0,0', new Map([[5, BlockType.stone]]))
  a.world.dirty.add('0,0')
  await a.world.save(a.edits, state)
  assert.deepEqual([...store.chunks.keys()], ['w|0,0'], '老家的键和以前一样')

  a.world.dirty.add('3,3')
  const n = await a.world.enter('nether')
  assert.equal(a.world.dirty.size, 0, '主世界的脏标记不能带过来')
  assert.equal(a.world.settings, 'minecraft:nether')
  assert.equal(n.edits.size, 0, '主世界改的方块不会跑到下界来')
  assert.equal((await store.getWorld('w'))!.dimension, undefined, '还没存就关掉：人还在主世界')
  n.edits.set('0,0', new Map([[7, P.PORTAL_STATE.z]]))
  a.world.dirty.add('0,0')
  const mob = { to: 'overworld' as const, x: 1, y: 2, z: 3, axis: 'x' as const, rel: { x: 0, y: 0, z: 0 }, mob: { kind: 'pig' as const, x: 1, y: 2, z: 3, yaw: 0, health: 10 } }
  await a.world.save(n.edits, { ...state, travelers: [mob] })
  assert.deepEqual([...store.chunks.keys()].sort(), ['w|0,0', 'w|nether:0,0'])

  const b = (await WorldSave.open(store, 'w'))!
  assert.equal(b.world.dimension, 'nether')
  assert.deepEqual([...b.edits.get('0,0')!], [[7, P.PORTAL_STATE.z]])
  assert.deepEqual(b.world.meta.travelers, [mob])
  const o = await b.world.enter('overworld')
  assert.equal(b.world.settings, 'minecraft:overworld')
  assert.deepEqual([...o.edits.keys()], ['0,0'], '下界的区块不会混进来')
  assert.deepEqual([...o.edits.get('0,0')!], [[5, BlockType.stone]])
  await store.deleteWorld('w')
  assert.equal(store.chunks.size, 0)
})

test('老家是下界的存档（v28 以前就能直接开一个下界世界）：下界的键不加前缀，主世界的加', () => {
  assert.equal(chunkKeyIn('minecraft:nether', 'nether', '1,2'), '1,2')
  assert.equal(chunkKeyIn('minecraft:nether', 'overworld', '1,2'), 'overworld:1,2')
  assert.equal(settingsOf('minecraft:nether', 'overworld'), 'minecraft:overworld')
  assert.equal(settingsOf('minecraft:amplified', 'overworld'), 'minecraft:amplified')
  assert.equal(settingsOf('', 'overworld'), '')
  assert.equal(settingsOf('demo:nether_lite', 'nether'), 'demo:nether_lite')
  assert.deepEqual(['nether', 'minecraft:the_nether', '下界', 'the_end', 'moon'].map(parseDimension), ['nether', 'nether', 'nether', 'end', null])
})

test('原版存档里的传送门：从区域文件里找出来', () => {
  // 第 2 段（y 32..47）里 (3, 33, 5) 和 (4, 34, 5) 两格是传送门：4 位一格，一个 long 16 格
  const data = new BigInt64Array(256)
  for (const i of [(1 * 16 + 5) * 16 + 3, (2 * 16 + 5) * 16 + 4]) data[i >> 4] |= 1n << BigInt((i & 15) * 4)
  const rack = { Name: 'minecraft:netherrack' }
  const nbt = { sections: [{ Y: 0, block_states: { palette: [rack] } }, { Y: 1 }, { Y: 2, block_states: { palette: [rack, { Name: 'minecraft:nether_portal', Properties: { axis: 'z' } }], data } }] }
  assert.deepEqual([...portalCells(nbt as never, 0, 128)], [(33 * 16 + 5) * 16 + 3, (34 * 16 + 5) * 16 + 4])
  assert.equal(portalCells({ sections: [{ Y: 0, block_states: { palette: [rack] } }] } as never, 0, 128).length, 0)
})

// ------------------------------------------------------------------ 简化的下界（公开版）

test('简化的下界：上下是基岩，中间空得能走，海是岩浆，区块之间接得上，每次都一样', () => {
  const wg = new Worldgen([builtinPack()])
  wg.setSeed('42')
  const id = 'demo:nether_lite'
  const s = wg.getSettings(id)
  assert.deepEqual([s.minY, s.height, s.seaLevel, s.defaultBlock], [0, 128, 32, 'minecraft:netherrack'])
  const count = new Map<string, number>()
  let air = 0
  let cells = 0
  const chunk = (cx: number, cz: number) => protoChunk(wg, id, s, cx, cz).blocks
  for (let cx = 0; cx < 6; cx++)
    for (let cz = 0; cz < 6; cz++) {
      const b = chunk(cx * 3, cz * 3)
      for (let i = 0; i < 256; i++) assert.equal(NAME_BY_STATE[b[i]] + NAME_BY_STATE[b[127 * 256 + i]], 'minecraft:bedrockminecraft:bedrock')
      for (let i = 0; i < b.length; i++) {
        const n = NAME_BY_STATE[b[i]]
        count.set(n, (count.get(n) ?? 0) + 1)
        const y = i >> 8
        if (y > 32 && y < 120) (cells++, n === 'minecraft:air' && air++)
        if (n === 'minecraft:lava') assert.ok(y < 32)
      }
    }
  assert.ok(air / cells > 0.35 && air / cells < 0.75, `空的占 ${air / cells}`)
  assert.deepEqual([...count.keys()].map((n) => n.slice(10)).sort(), ['air', 'bedrock', 'glowstone', 'gravel', 'lava', 'nether_gold_ore', 'nether_quartz_ore', 'netherrack', 'soul_sand'])
  assert.deepEqual(chunk(2, 3), chunk(2, 3))
  assert.equal(wg.biomes(id).noiseBiome(0, 10, 0), 'minecraft:nether_wastes')
  assert.deepEqual(wg.biome('minecraft:nether_wastes').monsters.map((m) => m.type), ['minecraft:enderman'])
})
