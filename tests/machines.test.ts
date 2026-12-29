/**
 * v22：会往下掉的方块、发射器和投掷器、漏斗。
 *
 * 和原版服务端对照（tests/fixtures/machines22.json，tools/vanilla/make-machine-fixture.py 导出）：
 *   掉下来的方块每 tick 在哪，落在 26 种东西上是变回方块还是碎成物品，铁砧砸到牛掉几点血、自己什么时候裂
 *   每一个方块状态：上面的沙子会不会掉进去，掉到这里能不能替换它；混凝土粉末旁边有水会不会变硬
 *   发射器：挑哪一格、东西从哪出来、多快；8 种东西对着 18 种方块各会怎样
 *   火焰弹飞的每一 tick，点着了什么
 *   漏斗：21 种摆法里每一 tick 每个格子有什么
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { collisionBoxes } from '../src/control/shapes'
import { FallingBlock, type FallingBlockWorld } from '../src/entity/fallingBlock'
import { THROWN, ThrownItem, type ThrownHit } from '../src/entity/thrown'
import { createBlockEntity, type BlockEntity, type HopperEntity } from '../src/items/containers'
import { dispense, type DispenseWorld } from '../src/items/dispenser'
import type { ItemEntity } from '../src/items/entities'
import { containerAt, hopperTick, type HopperWorld } from '../src/items/hopper'
import type { ItemStack } from '../src/items/items'
import { BlockType, fullStateName, NAME_BY_BLOCK, BLOCK_OF, parseState, propOf } from '../src/terrain/blocks'
import { canLandIn, Falling, hardened, isFree, touchesWater } from '../src/terrain/falling'
import { fireState } from '../src/terrain/fire'
import { blockEntityFromNbt } from '../src/terrain/blockEntities'
import { boxesOf } from '../src/terrain/mesh/boxes'
import { neighborUpdates } from '../src/terrain/placement'
import { Redstone } from '../src/terrain/redstone'
import { survives } from '../src/terrain/plants'
import STATE_DEFS from '../src/terrain/stateDefs.json'
import { LegacyRandomSource } from '../src/terrain/worldgen/random/LegacyRandomSource'
import { repoPath } from './loadDatapack'

type Row = string[]
const F = JSON.parse(readFileSync(repoPath('tests/fixtures/machines22.json'), 'utf8')) as {
  scenes: Record<string, [number, number, number, string][]>
  fall: Row[]
  touch: Row[]
  free: Row[]
  disp: Row[]
  ball: Row[]
  hop: Row[]
}
const S = (s: string) => {
  const v = parseState(`minecraft:${s}`)
  assert.notEqual(v, undefined, s)
  return v!
}
const AIR = BlockType.air
const Y = -60
const [GRASS, DIRT, BEDROCK] = [S('grass_block[snowy=false]'), S('dirt'), S('bedrock')]
const origin: Record<string, [number, number]> = {}
Object.keys(F.scenes).forEach((n, i) => (origin[n] = [(i % 14) * 20, Math.floor(i / 14) * 20]))

/** 一个场景：和 make-machine-fixture.py 的 place 一样摆，坐标是相对的（y = 0 是草方块上面那一格） */
function scene(name: string) {
  const cells = new Map<string, number>()
  for (const [x, y, z, s] of F.scenes[name]) cells.set(`${x},${y},${z}`, S(s))
  const get = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? (y >= 0 || y < -4 ? AIR : y === -1 ? GRASS : y === -4 ? BEDROCK : DIRT)
  const start = new Map(cells)
  return {
    get,
    set: (x: number, y: number, z: number, s: number) => void cells.set(`${x},${y},${z}`, s),
    shape: (x: number, y: number, z: number) => collisionBoxes(get(x, y, z)),
    /** 变了的格子：{ "0,-3,0": 名字 }，相对 at */
    changed: (at: [number, number, number]) => {
      const out: Record<string, string> = {}
      for (const [k, s] of cells) {
        const [x, y, z] = k.split(',').map(Number)
        if (s !== (start.get(k) ?? AIR)) out[`${x - at[0]},${y - at[1]},${z - at[2]}`] = stateName(s)
      }
      return out
    }
  }
}
const stateName = (s: number) => fullStateName(s).replace('minecraft:', '')
/** 原版的 "x,y,z=状态;"，状态换成我们的写法（属性的顺序不一样） */
const wantChanged = (t: string) =>
  Object.fromEntries(
    t
      .split(';')
      .slice(0, -1)
      .map((c) => [c.slice(0, c.indexOf('=')), stateName(S(c.slice(c.indexOf('=') + 1)))])
  )
const nums = (s: string) => s.split(',').map(Number)
const stack = (t: string): ItemStack | null => (t === '-' ? null : { item: `minecraft:${t.split('*')[0]}`, count: Number(t.split('*')[1] ?? 1) })
const show = (st: ItemStack | null) => (st ? `${st.item.replace('minecraft:', '')}*${st.count}${st.damage ? `!${st.damage}` : ''}` : '-')

// ---------------------------------------------------------------- 往下掉

test('原版对照：每个状态，上面的沙子掉不掉、沙子能不能替换它', () => {
  let n = 0
  const bad: string[] = []
  for (const [name, runs] of F.free) {
    const states = statesOf(`minecraft:${name}`)
    let i = 0
    for (const run of runs.split(',')) {
      const [w, k] = run.split('*')
      for (let j = 0; j < Number(k); j++, i++) {
        const s = states[i]
        n++
        const got = `${isFree(s) ? 1 : 0}${canLandIn(s) ? 1 : 0}`
        if (got !== w) bad.push(`${name}#${i}：我们 ${got}，原版 ${w}`)
      }
    }
  }
  assert.deepEqual(bad.slice(0, 20), [], `${bad.length} 个不一样`)
  assert.ok(n > 27000, `${n}`)
})
/** 一种方块的全部状态，按原版的顺序（属性一个套一个，最后一个变得最快） */
function statesOf(name: string): number[] {
  const defs = STATE_DEFS as unknown as Record<string, { props: [string, string[]][] }>
  let list = ['']
  for (const [k, values] of defs[name]?.props ?? []) list = list.flatMap((t) => values.map((v) => `${t},${k}=${v}`))
  return list.map((t) => parseState(t ? `${name}[${t.slice(1)}]` : name)!)
}

test('原版对照：沙子、沙砾、粉末、铁砧掉下来每 tick 的位置和结果', () => {
  let ticks = 0
  for (const [name, seed, path, changed, dropped, cow] of F.fall) {
    const id = name.split(':')[0]
    const w = scene(`fall_${id}`)
    const blocks = F.scenes[`fall_${id}`]
    const [x, y, z, s] = blocks[blocks.length - 1]
    const [ox, oz] = origin[`fall_${id}`]
    const random = new LegacyRandomSource(BigInt(seed))
    const drops: string[] = []
    const animal = { pos: { x: 0.5, y: 0, z: 0.5 }, width: 0.9, height: 1.4, hp: 10, hurt: (n: number) => (animal.hp = Math.max(0, animal.hp - n)) }
    const fw: FallingBlockWorld = {
      ...w,
      block: w.get,
      minY: -4,
      maxY: 379,
      survives: (a, b, c, st) => survives(w, a, b, c, st),
      living: () => (cow ? [animal] : []),
      random: () => random.nextFloat(),
      // 高草丛下半截被压掉，上半截跟着没
      place: (a, b, c, st) => {
        w.set(a, b, c, st)
        neighborUpdates(w, w.set, a, b, c)
      },
      drop: (_x, _y, _z, st) => void drops.push(`${NAME_BY_BLOCK[BLOCK_OF[st]].replace('minecraft:', '')}*1`)
    }
    w.set(x, y, z, AIR)
    const e = new FallingBlock(x, y, z, S(s))
    for (const p of path.split(';').slice(0, -1)) {
      const [tick, at] = p.split('|')
      while (e.time < Number(tick)) e.tick(fw)
      const [wx, wy, wz] = nums(at)
      const off = Math.max(Math.abs(e.pos.x + ox - wx), Math.abs(e.pos.y + Y - wy), Math.abs(e.pos.z + oz - wz))
      assert.ok(off < 1e-6, `${name} 第 ${tick} tick：我们 ${e.pos.x + ox},${e.pos.y + Y},${e.pos.z + oz}，原版 ${at}`)
      ticks++
    }
    assert.ok(e.removed, `${name} 该停了`)
    assert.deepEqual(w.changed([x, y, z]), wantChanged(changed), name)
    // 砸死的牛掉的肉不算
    const want = dropped.split(';').slice(0, -1)
    if (!cow) assert.deepEqual(drops, want, name)
    else assert.equal(animal.hp, Number(cow), `${name}：牛剩下的血`)
  }
  assert.ok(ticks > 1500, `${ticks}`)
})

test('原版对照：混凝土粉末旁边放上各种东西，会不会变硬', () => {
  for (const [d, block, want] of F.touch) {
    const [dx, dy, dz] = nums(d)
    const s = S(block)
    const w = { get: (x: number, y: number, z: number) => (x === dx && y === dy && z === dz ? s : AIR) }
    const got = touchesWater(w, 0, 0, 0, S('red_concrete_powder')) ? hardened(S('red_concrete_powder')) : S('red_concrete_powder')
    assert.equal(stateName(got), want, `${d} ${block}`)
  }
})

test('沙柱从下往上一格一格掉：每格隔 2 tick，没加载的区块旁边不动', () => {
  const cells = new Map([1, 2, 3].map((y) => [`0,${y},0`, S('sand')]))
  const gone: string[] = []
  let time = 0
  const f: Falling = new Falling({
    get: (x, y, z) => (x > 5 ? null : (cells.get(`${x},${y},${z}`) ?? (y < 0 ? S('stone') : AIR))),
    minY: -64,
    set: () => {},
    drop: (x, y, z) => {
      cells.delete(`${x},${y},${z}`)
      gone.push(`${y}@${time}`)
      f.changed(x, y, z)
    }
  })
  f.changed(0, 0, 0)
  for (time = 1; time <= 10; time++) f.tick()
  assert.deepEqual(gone, ['1@2', '2@4', '3@6'])
  assert.equal(f.size, 0)
})

// ---------------------------------------------------------------- 发射器

test('原版对照：发射器、投掷器挑哪一格、喷出什么、前面变成什么', () => {
  let shots = 0
  for (const [name, seed, items, slots, changed, ents] of F.disp) {
    const w = scene(`disp_${name}`)
    const [x, y, z, state] = F.scenes[`disp_${name}`][0] as [number, number, number, string]
    const [ox, oz] = origin[`disp_${name}`]
    const be = createBlockEntity(state.split('[')[0])!
    items.split(',').forEach((t, i) => (be.items[i] = stack(t)))
    const out: { type: string; pos: number[]; vel: number[] | null; item: string }[] = []
    const rnd = new LegacyRandomSource(BigInt(seed))
    const store = new Map<string, BlockEntity>()
    // 种子和原版走到一样的地方：方块掉东西、箭的散布用的是别的随机数，不比
    let dir = [0, 0, 0]
    let spread = 0
    const dw: DispenseWorld = {
      get: w.get,
      set: w.set,
      random: rnd,
      item: (e: ItemEntity) => void out.push({ type: 'item', pos: [e.pos.x, e.pos.y, e.pos.z], vel: [e.vel.x, e.vel.y, e.vel.z], item: show(e.stack) }),
      shoot: (kind, _item, p, d, power, uncertainty) => {
        out.push({ type: kind, pos: [p.x, p.y, p.z], vel: null, item: '' })
        dir = [d.x * power, d.y * power, d.z * power]
        spread = 0.0172275 * uncertainty * power
      },
      prime: (px, py, pz) => void out.push({ type: 'tnt', pos: [px + 0.5, py, pz + 0.5], vel: null, item: '' }),
      boneMeal: (px, py, pz, s) => {
        if (NAME_BY_BLOCK[BLOCK_OF[s]] === 'minecraft:oak_sapling') return true
        if (propOf(s, 'age') === undefined || propOf(s, 'age') === '7') return false
        w.set(px, py, pz, S('wheat[age=7]'))
        return true
      },
      shear: () => false,
      equip: () => false,
      spawnEgg: () => false,
      vehicle: () => {},
      washed: () => {},
      container: (px, py, pz) =>
        containerAt({ get: w.get, changed: () => {}, entity: (a, b, c, n) => store.get(`${a},${b},${c}`) ?? (store.set(`${a},${b},${c}`, createBlockEntity(n)!), store.get(`${a},${b},${c}`)!) }, px, py, pz),
      evaporates: false
    }
    // containerAt 会给每个方块要一次方块实体：没有的返回 null
    const entity = (a: number, b: number, c: number, n: string) => {
      const k = `${a},${b},${c}`
      if (!store.has(k)) {
        const made = createBlockEntity(n)
        if (!made) return null
        store.set(k, made)
      }
      return store.get(k)!
    }
    dw.container = (px, py, pz) => containerAt({ get: w.get, changed: () => {}, entity }, px, py, pz)
    dispense(dw, be, x, y, z, S(state))
    assert.equal(be.items.map(show).join(','), slots, `${name}:${seed} 剩下的`)
    const got = w.changed([x, y, z])
    // 原版的发射器这时没有红石信号，旁边一变它就把 triggered 改回来，和喷没关系
    const want = wantChanged(changed)
    delete want['0,0,0']
    // 树叶、草之类掉的东西看运气，只比发射器吐的
    assert.deepEqual(got, want, `${name}:${seed} 前面`)
    const wantEnts = ents
      .split(';')
      .slice(0, -1)
      .map((t) => t.split('|'))
      .filter(([type, , , item]) => type !== 'item' || item.split('*')[0] === items.split('*')[0] || !/^(water|lava)_bucket@/.test(name))
    assert.equal(out.length, wantEnts.length, `${name}:${seed} 喷出来几个：${ents}`)
    for (const [i, [type, at, vel, item]] of wantEnts.entries()) {
      const o = out[i]
      const p = nums(at)
      assert.equal(o.type, type, name)
      assert.ok(Math.max(Math.abs(o.pos[0] + ox - p[0]), Math.abs(o.pos[1] + Y - p[1]), Math.abs(o.pos[2] + oz - p[2])) < 1e-6, `${name}:${seed} 位置：我们 ${o.pos}，原版 ${at}`)
      const v = nums(vel)
      if (type === 'item') {
        assert.equal(o.item, item, name)
        assert.ok(v.every((c, k) => Math.abs(c - o.vel![k]) < 1e-6), `${name}:${seed} 速度：我们 ${o.vel}，原版 ${vel}`)
      } else if (type !== 'tnt') {
        // 射出去的用的是实体自己的随机数，每次都不一样：只看在不在散布的范围里
        shots++
        assert.ok(v.every((c, k) => Math.abs(c - dir[k]) <= spread + 1e-6), `${name}:${seed} 散布：原版 ${vel}，方向 ${dir}，最多偏 ${spread}`)
      }
    }
  }
  assert.ok(shots > 80, `${shots}`)
})

test('用剩下的桶：同样的叠起来，放不下就吐出来', () => {
  const be = createBlockEntity('dispenser')!
  be.items = ['bucket*2', ...new Array(8).fill('stone*64')].map(stack)
  const out: string[] = []
  const water = S('water')
  const cells: Record<string, number> = { '1,0,0': water }
  const w = {
    get: (x: number, y: number, z: number) => cells[`${x},${y},${z}`] ?? AIR,
    set: (x: number, y: number, z: number, s: number) => void (cells[`${x},${y},${z}`] = s),
    // 每次都挑中第一格
    random: { nextInt: (n: number) => (n === 1 ? 0 : 1), nextDouble: () => 0.5 },
    item: (e: ItemEntity) => void out.push(show(e.stack))
  } as unknown as DispenseWorld
  dispense(w, be, 0, 0, 0, S('dispenser[facing=east]'))
  assert.equal(show(be.items[0]), 'bucket*1')
  assert.deepEqual(out, ['water_bucket*1'])
  cells['1,0,0'] = water
  dispense(w, be, 0, 0, 0, S('dispenser[facing=east]'))
  assert.equal(show(be.items[0]), 'water_bucket*1', '最后一个就地换')
})

test('原版对照：火焰弹越飞越快，撞到哪一面就在那一面点火', () => {
  for (const [name, start, path, changed, gone, others, cow] of F.ball) {
    const id = `ball_${name.split(':')[0]}`
    const w = scene(id)
    const [ox, oz] = origin[id]
    const s = nums(start)
    const t = new ThrownItem('small_fireball', s[0] - ox, s[1] - Y, s[2] - oz, null)
    t.velocity = { x: s[3], y: s[4], z: s[5] }
    let hit: ThrownHit | null = null
    const animal = { pos: { x: 3.5, y: 3, z: 0.5 }, width: 0.9, height: 1.4 }
    path
      .split(';')
      .slice(0, -1)
      .forEach((p, i) => {
        const inWater = (x: number, y: number, z: number) => NAME_BY_BLOCK[BLOCK_OF[w.get(Math.floor(x), Math.floor(y), Math.floor(z))]] === 'minecraft:water'
        t.tick({ shape: w.shape, inWater, targets: () => (cow ? [animal] : []), onHit: (_t, h) => (hit = h) })
        const [x, y, z] = nums(p)
        const off = Math.max(Math.abs(t.pos.x + ox - x), Math.abs(t.pos.y + Y - y), Math.abs(t.pos.z + oz - z))
        assert.ok(off < 1e-6, `${name} 第 ${i + 1} tick：我们 ${t.pos.x + ox},${t.pos.y + Y},${t.pos.z + oz}，原版 ${p}`)
      })
    assert.equal(t.removed ? '1' : '0', gone, name)
    if (cow) {
      assert.ok(hit && 'target' in hit, name)
      continue
    }
    // 砸到方块：那一面外面是空的就点火；TNT、营火、蜡烛是它们自己着
    const h = hit as ThrownHit | null
    const want = wantChanged(changed)
    const at = h && 'nx' in h ? `${h.x + h.nx},${h.y + h.ny - 3},${h.z + h.nz}` : ''
    for (const [k, v] of Object.entries(want)) if (v.startsWith('fire')) assert.equal(k, at, `${name} 点火的位置`)
    if (h && 'nx' in h && w.get(h.x + h.nx, h.y + h.ny, h.z + h.nz) === AIR && Object.values(want).some((v) => v.startsWith('fire'))) assert.equal(stateName(fireState(w, h.x + h.nx, h.y + h.ny, h.z + h.nz)), want[at], name)
    if (others.startsWith('tnt')) assert.equal(h && 'nx' in h && stateName(w.get(h.x, h.y, h.z)), stateName(S('tnt')))
  }
  assert.equal(THROWN.small_fireball.size, 0.3125)
})

// ---------------------------------------------------------------- 漏斗

test('原版对照：21 种漏斗的摆法，每一 tick 每个格子里有什么', () => {
  let ticks = 0
  for (const [name, count, log] of F.hop) {
    const w = scene(`hop_${name}`)
    const rows = log.split(';').slice(0, -1).map((t) => t.split('|') as [string, string])
    // 第 0 tick 的样子就是开始的样子；容器的顺序和场景里的一样
    const first = rows[0][1].split('/')
    const blocks = F.scenes[`hop_${name}`].slice(0, first.length - 1)
    const store = new Map<string, BlockEntity>()
    blocks.forEach(([x, y, z, s], i) => {
      const be = createBlockEntity(s.split('[')[0])!
      be.items = first[i].split(',').map(stack)
      store.set(`${x},${y},${z}`, be)
    })
    const ground = HOP_ITEMS[name]?.map(([x, y, z, it]) => ({ pos: { x, y, z }, stack: stack(it)!, removed: false })) ?? []
    let time = 0
    const hw: HopperWorld = {
      get: w.get,
      entity: (x, y, z) => store.get(`${x},${y},${z}`) ?? null,
      items: (x0, y0, z0, x1, y1, z1) => ground.filter((g) => !g.removed && g.pos.x + 0.125 > x0 && g.pos.x - 0.125 < x1 && g.pos.y + 0.25 > y0 && g.pos.y < y1 && g.pos.z + 0.125 > z0 && g.pos.z - 0.125 < z1) as unknown as ItemEntity[],
      fullBlock: (s) => collisionBoxes(s).length === 1 && collisionBoxes(s)[0].maxY === 1 && collisionBoxes(s)[0].minY === 0,
      changed: () => {},
      get time() {
        return time
      }
    }
    const now = () => [...store.values()].map((be) => be.items.map(show).join(',')).join('/') + '/' + ground.filter((g) => !g.removed).map((g) => show(g.stack)).sort().join(',')
    let last = now()
    let k = 0
    assert.equal(last, rows[k++][1], `${name} 开始`)
    for (time = 1; time <= Number(count); time++) {
      for (const [p, be] of store) {
        const [x, y, z] = nums(p)
        if (be.kind === 'hopper') hopperTick(hw, x, y, z, w.get(x, y, z), be as HopperEntity)
      }
      const s = now()
      ticks++
      if (s === last) continue
      last = s
      assert.equal(`${time}|${s}`, rows[k]?.join('|'), `${name} 第 ${time} tick`)
      k++
    }
    assert.equal(k, rows.length, `${name} 少动了几次`)
  }
  assert.ok(ticks > 1200, `${ticks}`)
})
/** make-machine-fixture.py 里 hop 的 drops：地上的物品（没有 tick 物理，所以就在原地） */
const HOP_ITEMS: Record<string, [number, number, number, string][]> = {
  items: [[0.5, 1.9, 0.5, 'stone*5'], [0.3, 2.4, 0.6, 'dirt*3'], [1.6, 2.0, 0.5, 'gravel*3'], [0.5, 3.2, 0.5, 'arrow*3']],
  items_one: [[0.5, 1.9, 0.5, 'stone*50'], [0.5, 2.0, 0.5, 'stone*50']],
  items_block: [[0.5, 2.1, 0.5, 'stone*5']],
  items_slab: [[0.5, 2.6, 0.5, 'stone*5']],
  items_hive: [[0.5, 2.1, 0.5, 'stone*5']]
}

// ---------------------------------------------------------------- 接到红石、存档上

/** 一个小世界 + 红石，发射器喷了几次记下来 */
function circuit(blocks: Record<string, string>) {
  const cells = new Map(Object.entries(blocks).map(([k, s]) => [k, S(s)]))
  const shots: number[] = []
  let time = 0
  const get = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) ?? AIR
  const r = new Redstone({ get, set: (x, y, z, s) => void cells.set(`${x},${y},${z}`, s), dispense: () => void shots.push(time) })
  const put = (x: number, y: number, z: number, s: string) => {
    cells.set(`${x},${y},${z}`, S(s))
    r.changed(x, y, z)
    r.process()
  }
  return {
    put,
    shots,
    at: (x: number, y: number, z: number) => stateName(get(x, y, z)),
    run: (n: number) => {
      for (let i = 0; i < n; i++) {
        time++
        r.tick()
      }
    }
  }
}

test('红石：信号来的那一下过 4 tick 喷一次，一直亮着不会再喷；上面那格旁边有信号也算', () => {
  const c = circuit({ '0,0,0': 'dispenser[facing=east]' })
  c.put(1, 1, 0, 'redstone_block') // 斜上方：挨着的是上面那一格
  // v24：信号到了但没人通知它（原版也是），旁边有东西变了才发现
  assert.equal(propOf(S(c.at(0, 0, 0)), 'triggered'), 'false')
  c.put(0, 0, -1, 'stone')
  assert.equal(propOf(S(c.at(0, 0, 0)), 'triggered'), 'true')
  c.run(3)
  assert.deepEqual(c.shots, [])
  c.run(20)
  assert.deepEqual(c.shots, [4])
  c.put(1, 1, 0, 'air')
  c.put(0, 0, -1, 'air')
  assert.equal(propOf(S(c.at(0, 0, 0)), 'triggered'), 'false')
  c.put(0, 0, 1, 'redstone_block')
  c.run(10)
  assert.equal(c.shots.length, 2)
})

test('红石：有信号的漏斗停下，信号没了接着干', () => {
  const c = circuit({ '0,0,0': 'hopper[facing=down]' })
  c.put(0, 1, 0, 'redstone_block')
  assert.equal(propOf(S(c.at(0, 0, 0)), 'enabled'), 'false')
  c.put(0, 1, 0, 'air')
  assert.equal(propOf(S(c.at(0, 0, 0)), 'enabled'), 'true')
})

test('原版存档里的漏斗、发射器：东西和冷却都读得进来', () => {
  const items = [{ Slot: 3, id: 'minecraft:arrow', count: 7 }]
  const [, , , h] = blockEntityFromNbt({ id: 'minecraft:hopper', x: 1, y: 2, z: 3, TransferCooldown: 5, Items: items } as never)!
  assert.deepEqual([h.kind, h.items.length, (h as HopperEntity).cooldown, h.items[3]], ['hopper', 5, 5, { item: 'minecraft:arrow', count: 7 }])
  const [, , , d] = blockEntityFromNbt({ id: 'minecraft:dropper', x: 1, y: 2, z: 3, Items: items } as never)!
  assert.deepEqual([d.items.length, d.items[3]?.count], [9, 7])
})

test('没有资源包时用小盒子拼的方块：每个状态都有东西画，都在一格里', () => {
  let n = 0
  for (const name of ['hopper', 'anvil', 'damaged_anvil', 'torch', 'wall_torch', 'redstone_wall_torch', 'lever', 'oak_button', 'redstone_wire', 'repeater', 'piston', 'sticky_piston', 'piston_head'])
    for (const s of statesOf(`minecraft:${name}`)) {
      const boxes = boxesOf(s)
      assert.ok(boxes.length > 0, name)
      for (const { box, faces, layer } of boxes) {
        assert.ok(layer > 0 && faces.length > 0)
        assert.ok(box.every((v) => v >= 0 && v <= 16) && [0, 1, 2].every((i) => box[i] <= box[i + 3]), `${fullStateName(s)}：${box}`)
      }
      n++
    }
  assert.ok(n > 1300, `${n}`)
})
