import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import Player from '../src/player'
import { livingTick } from '../src/player/living'
import { digFactor } from '../src/player/effects'
import { DAMAGE, Vitals } from '../src/player/vitals'
import { attributeValue } from '../src/items/enchant'
import { brewTick, ContainerMenu, createBlockEntity, type BrewingEntity } from '../src/items/containers'
import { view } from '../src/items/hopper'
import { MAX_STACK, stackName, type ItemStack } from '../src/items/items'
import { Inventory, sameItem, withCount } from '../src/items/inventory'
import { CraftingGrid } from '../src/items/crafting'
import { dispense, type DispenseWorld } from '../src/items/dispenser'
import { lightmap } from '../src/sky/formulas'
import { BlockEntities, blockEntityFromNbt } from '../src/terrain/blockEntities'
import { brew, isIngredient, POTIONS, potionLines, potionOf, potionStack } from '../src/items/potions'
import { Dir } from '../src/terrain/placement'
import { Mob, visibility } from '../src/entity/mob'
import { EffectCloud, splash, splashWater, tipHit, type Drenched } from '../src/entity/splash'
import { ThrownItem } from '../src/entity/thrown'
import { Monster } from '../src/entity/monster'
import { isMonsterKind, type MobKind } from '../src/entity/types'
import { EMPTY, FULL_CUBE } from '../src/control/physics'
import { BlockType, NAME_BY_STATE, parseState } from '../src/terrain/blocks'

/**
 * 酿造和药水（v26）。fixtures/brewing26.json 是原版 1.21.4 服务端跑出来的（tools/vanilla/make-brew-fixture.py）：
 * in 是每个场景的输入，其余每一项是原版的结果。
 */
type Rows = [string, string][]
interface Fixture {
  in: {
    stand: Record<string, [number, string]>
    fx: Record<string, [MobKind, number, string]>
    move: Record<string, [number, [number, number, number], number, string[]]>
    splash: Record<string, [string, number, [MobKind, number, number, number, number?][]]>
    cloud: Record<string, [string, [MobKind, number, number, number, number][]]>
    throw: Record<string, [number, number, number]>
  }
  mix: [string, string, string][]
  ingredient: [string][]
  attr: [string, string, string][]
  slots: Rows
  hop: Rows
  tip: [string, string, string][]
  seen: [string, string, string][]
  stand: Rows
  fx: Rows
  move: Rows
  splash: Rows
  cloud: Rows
  throw: Rows
}
const VANILLA = JSON.parse(readFileSync(new URL('./fixtures/brewing26.json', import.meta.url), 'utf8')) as Fixture

const make = (kind: MobKind, x = 0, y = 0, z = 0): Mob => (isMonsterKind(kind) ? new Monster(kind, x, y, z) : new Mob(kind, x, y, z))
type Fx = { amplifier: number; duration: number; hidden?: Fx }
const fxText = (id: string, e: Fx): string => `${id},${e.amplifier},${e.duration}${e.hidden ? `<${fxText(id, e.hidden)}` : ''}`
const allFx = (v: Vitals) => [...v.effects].map(([k, e]) => fxText(k, e)).sort().join('&')
/** 原版打印的 float（17.6）和我们的 double（17.600000381…）按 float 比 */
const nums = (s: string) => s.split(',').map((n) => Math.fround(Number(n))).join()

const flat = {
  shape: (_x: number, y: number) => (y < 0 ? FULL_CUBE : EMPTY),
  block: (_x: number, y: number) => (y < 0 ? BlockType.stone : BlockType.air),
  minY: -64
}

const NS = (s: string) => `minecraft:${s}`
/** 场景里的写法 potion:swiftness、sugar*3、- */
function stackOf(s: string): ItemStack | null {
  if (s === '-') return null
  const [n, count = '1'] = s.split('*')
  const [item, potion] = n.split(':')
  return potion ? potionStack(NS(item), potion, Number(count)) : { item: NS(item), count: Math.min(Number(count), MAX_STACK.get(NS(item))!) } // 格子里放不下超过一组的（海龟壳只能 1 个）
}
function textOf(st: ItemStack | null): string {
  if (!st) return '-'
  const p = potionOf(st)
  return st.item.slice(10) + (p ? `:${p.slice(10)}` : '') + (st.count > 1 ? `*${st.count}` : '')
}

test('281 个酿造配方：每种瓶子、每种药水、全部物品当材料，和原版一样', () => {
  const have: string[] = []
  for (const bottle of ['potion', 'splash_potion', 'lingering_potion'])
    for (const p of POTIONS.keys())
      for (const item of MAX_STACK.keys()) {
        const out = brew(potionStack(NS(bottle), p), item)
        if (out) have.push([`${bottle}:${p.slice(10)}`, item.slice(10), textOf(out)].join())
      }
  assert.deepEqual(have.sort(), VANILLA.mix.map((m) => m.join()).sort())
  assert.equal([...MAX_STACK.keys()].filter(isIngredient).map((i) => i.slice(10)).sort().join(' '), VANILLA.ingredient[0][0])
  assert.equal(brew({ item: 'minecraft:glass_bottle', count: 1 }, 'minecraft:nether_wart'), null)
})

test('酿造台：120 座随机放东西、换东西，1500 tick 里每一格、进度、燃料、露出来的瓶子都一样', () => {
  for (const [name, out] of VANILLA.stand) {
    const [n, text] = VANILLA.in.stand[name]
    const be = createBlockEntity('minecraft:brewing_stand') as BrewingEntity
    const acts = text.split(';').map((s) => s.split('/'))
    const got: string[] = []
    let last = ''
    for (let t = 0; t <= n; t++) {
      for (const [at, i, what] of acts) if (Number(at) === t) be.items[Number(i)] = stackOf(what)
      const r = brewTick(be)
      const s = `${be.fuel}|${be.items.map(textOf).join()}|${r.bottles.map((b) => (b ? 1 : 0)).join('')}`
      const key = s + (be.brewTime > 0 ? '+' : '')
      if (key !== last) got.push(`${t}|${be.brewTime}|${s}`)
      last = key
    }
    assert.equal(got.join(';'), out.replace(/;$/, ''), `${name} ${text}`)
  }
})

test('漏斗从每一面能放什么、拿什么', () => {
  const be = createBlockEntity('minecraft:brewing_stand')!
  const v = view([be], () => {})
  for (const [d, slots] of VANILLA.slots) assert.equal(v.slots(Number(d) as Dir).join() + ',', slots, `第 ${d} 面`)
  const rules = new Map(VANILLA.hop)
  for (const item of MAX_STACK.keys()) {
    const st = { item, count: 1 }
    const bits = (f: (i: number) => boolean) => [0, 1, 2, 3, 4].map((i) => (f(i) ? 1 : 0)).join('')
    assert.equal(`${bits((i) => v.canPlace(i, st, Dir.up))} ${bits((i) => v.canTake(i, st, Dir.down))}`, rules.get(item.slice(10)) ?? '00000 11101', item)
  }
  // 有瓶子的格子不能再塞
  be.items[0] = potionStack('minecraft:potion', 'water')
  assert.equal(v.canPlace(0, potionStack('minecraft:potion', 'water'), Dir.up), false)
})

test('每种效果给玩家加多少属性、挖得多快，和原版一样', () => {
  for (const [id, amp, line] of VANILLA.attr) {
    const v = new Vitals()
    v.addEffect(id, Number(amp), 1000)
    for (const part of line.split(' ')) {
      const [name, a, b] = part.split(',')
      if (name === 'dig') assert.ok(Math.abs(0.2 * digFactor(v.effects) - Number(a)) < 1e-7, `${id} ${amp} 挖`)
      else if (name === 'jump') {
        const p = new Player()
        livingTick(p, v, { forward: 0, left: 0, jump: false, sneak: false, sprint: false, yaw: 0 }, { ...flat, block: () => BlockType.air, shape: () => EMPTY })
        assert.ok(Math.abs(p.jumpBoost - Number(a)) < 1e-6, `${id} ${amp} 跳`)
      } else if (name === 'max_health') assert.equal(v.maxHealth, Number(b))
      else if (name === 'max_absorption') assert.equal(v.maxAbsorption, Number(b))
      else {
        // 虚弱把攻击力减到负的，原版最低是 0
        const have = Math.max(attributeValue(v.effectMods, name, Number(a)), name === 'luck' ? -1024 : 0)
        assert.ok(Math.abs(have - Number(b)) < 1e-6, `${id} ${amp} ${name}：${have}，原版 ${b}`)
      }
    }
  }
})

test('效果怎么叠、怎么过期、怎么扣血回血（160 串，每 tick 和原版比）', () => {
  let ticks = 0
  const bad: string[] = []
  for (const [name, out] of VANILLA.fx) {
    const [kind, n, text] = VANILLA.in.fx[name]
    const m = make(kind)
    const v = m.vitals
    v.maxHealth = v.health = 20
    v.armor = m.type.attributes?.armor ?? 0
    const acts = text.split(';').map((s) => s.split('/'))
    const all = out.split(';').filter(Boolean).map((s) => s.split('|'))
    let last = ''
    let deadFor = 0
    const got: string[][] = []
    for (let t = 0; t <= n; t++) {
      if (t > 0) {
        v.tickCount++
        if (v.hurtTime > 0) v.hurtTime--
        if (v.invulnerableTime > 0) v.invulnerableTime--
        // 死了 20 tick 以后从世界里拿走，后面的不用比了
        if (v.health <= 0 && ++deadFor === 20) break
        v.tickEffects()
      }
      let ok = ''
      let act = false
      for (const [at, what, arg] of acts) {
        if (Number(at) !== t) continue
        act = true
        if (what === 'add') {
          const [id, amp, dur] = arg.split(',')
          ok += v.addEffect(id, Number(amp), Number(dur)) ? 1 : 0
        } else if (what === 'rm') ok += v.removeEffect(arg) ? 1 : 0
        else if (what === 'hurt') ok += v.hurt('generic', Number(arg)) ? 1 : 0
        else {
          v.setHealth(Number(arg))
          v.dead = false // 原版只看生命值，死了的设回 12 就又活了
        }
      }
      const s = `${v.health},${v.absorption},${v.maxHealth}`
      const now = `${s}|${[...v.effects].map(([k, e]) => fxText(k, e).replace(/,-?\d+(?=$|&|<)/g, '')).sort().join('&')}`
      if (act || now !== last) got.push([String(t), ok, s, allFx(v)])
      last = now
      ticks++
    }
    const want = deadFor === 20 ? all.slice(0, got.length) : all
    const norm = (r: string[]) => [r[0], r[1], nums(r[2]), r[3]].join('|')
    const [g, w] = [got.map(norm), want.map(norm)]
    if (g.join(';') === w.join(';')) continue
    bad.push(`${name} ${kind} ${text}\n${g.filter((x, i) => x !== w[i]).slice(0, 2)}\n${w.filter((x, i) => x !== g[i]).slice(0, 2)}`)
  }
  // f154：金心被中毒打光的那一 tick，原版在遍历效果表的时候删了一项，抛了 ConcurrentModificationException，
  // 剩下的效果这一 tick 就没数；删的时候前面有谁又看 HashMap 的顺序。我们不学这个
  assert.deepEqual(bad.filter((b) => !b.startsWith('f154 ')), [])
  assert.ok(ticks > 35000, String(ticks))
})

test('缓降、飘浮、跳跃提升、抗性提升的落地（57 只猪，每 tick 的位置、速度、生命）', () => {
  for (const [name, out] of VANILLA.move) {
    const [h, v0, n, effects] = VANILLA.in.move[name]
    const p = new Player()
    p.fixedBody = { width: Math.fround(0.9), height: Math.fround(0.9), eye: 0.765 }
    p.pos = { x: 0.5, y: h, z: 0.5 }
    p.mobSpeed = 0
    p.velocity = { x: v0[0], y: v0[1], z: v0[2] }
    const v = new Vitals()
    v.isPlayer = false
    for (const e of effects) {
      const [id, amp, dur] = e.split(',')
      v.addEffect(id, Number(amp), Number(dur))
    }
    const want = out.split(';').filter(Boolean).map((s) => s.split(',').map(Number))
    // 场景在世界里的哪一格：第一 tick 走之前的位置
    const ox = Math.floor(want[0][0] - v0[0]) - 0
    const oz = Math.floor(want[0][2] - v0[2]) - 0
    for (let t = 0; t < n; t++) {
      livingTick(p, v, { forward: 0, left: 0, jump: false, sneak: false, sprint: false, yaw: 0 }, flat, { firstTick: t === 0 })
      const w = want[t]
      const have = [p.pos.x + ox, p.pos.y - 60, p.pos.z + oz, p.velocity.y, v.health]
      have.forEach((x, i) => assert.ok(Math.abs(x - w[i]) < 1e-6, `${name} ${effects} 第 ${t} tick：${have}，原版 ${w}`))
    }
  }
  assert.ok(DAMAGE.indirect_magic)
})

/** 场景里的一只：满血 20 设成 10 */
function soak(kind: MobKind, x: number, y: number, z: number): { m: Mob; e: Drenched } {
  const m = make(kind, x, y, z)
  m.vitals.maxHealth = 20
  m.vitals.health = 10
  const b = m.body.body
  return { m, e: { key: m, pos: m.pos, width: b.width, height: b.height, vitals: m.vitals, hurt: (n) => void m.vitals.hurt('indirect_magic', n) } }
}

test('喷溅药水：60 瓶，离多远沾多少，亡灵反过来，水灭火', () => {
  for (const [name, out] of VANILLA.splash) {
    const [potion, hit, who] = VANILLA.in.splash[name]
    const list = who.map(([k, x, y, z, fire]) => {
      const s = soak(k, x, y, z)
      if (fire) s.m.vitals.fireTicks = fire
      return s
    })
    const at = { x: 0, y: 0, z: 0 }
    if (potion === 'water') splashWater(at, list.map((s) => s.e))
    else splash(at, POTIONS.get(NS(potion))!.effects, list.map((s) => s.e), hit < 0 ? null : list[hit].m)
    const got = list.map(({ m }) => `${m.vitals.health}|${allFx(m.vitals)}|${m.vitals.onFire ? 1 : 0}`)
    const want = out.split(';').filter(Boolean).map((s) => s.replace(/^([\d.]+)/, (h) => String(Number(h))))
    assert.deepEqual(got, want, `${name} ${potion} ${JSON.stringify(who)}`)
  }
})

test('滞留药水：24 团药水云，每 tick 多大、谁在什么时候沾上', () => {
  // 原版按区块找实体：同一 tick 踩进来好几个时先轮到谁，看他们在哪个区块、谁先来的（场景摆在哪和 make-brew-fixture.py 的 at() 一样）
  let n = Object.keys(VANILLA.in.fx).length + Object.keys(VANILLA.in.move).length + Object.keys(VANILLA.in.splash).length
  for (const [name, out] of VANILLA.cloud) {
    n++
    const [ox, oz] = [8.5 + (n % 14) * 24, 8.5 + (Math.floor(n / 14) % 14) * 24]
    const chunk = (p: { x: number; z: number }) => Math.floor((p.x + ox) / 16) * 1000 + Math.floor((p.z + oz) / 16)
    const [potion, who] = VANILLA.in.cloud[name]
    const cloud = new EffectCloud({ x: 0, y: 0, z: 0 }, POTIONS.get(NS(potion))!.effects, 0)
    const list = who.map(([k, x, y, z, from]) => ({ ...soak(k, x, y, z), from, last: '' }))
    const got: string[] = []
    for (let t = 1; !cloud.removed; t++) {
      cloud.tick(
        [...list]
          .filter((s) => s.from <= t)
          .sort((a, b) => a.from - b.from)
          .map((s) => s.e)
          .sort((a, b) => chunk(a.pos) - chunk(b.pos))
      )
      let line = `${t}|${cloud.removed ? 'gone' : f(cloud.radius)}`
      list.forEach((s, i) => {
        if (s.from > t) return
        const x = `${f(s.m.vitals.health)}/${allFx(s.m.vitals)}`
        if (x !== s.last) line += `|${i}=${x}`
        s.last = x
      })
      got.push(line)
    }
    const want = out.split(';').filter(Boolean).map((s) => s.replace(/(^\d+\||=)([\d.]+)/g, (_, a: string, n: string) => a + f(Number(n))))
    assert.deepEqual(got, want, `${name} ${potion} ${JSON.stringify(who)}`)
  }
})
const f = (n: number) => Math.fround(n).toFixed(4)

test('扔出去的药水飞的路线', () => {
  for (const [name, out] of VANILLA.throw) {
    const v = VANILLA.in.throw[name]
    const t = new ThrownItem('splash_potion', 0, 0, 0, null)
    t.velocity = { x: v[0], y: v[1], z: v[2] }
    const want = out.split(';').filter(Boolean).map((s) => s.split(',').map(Number))
    let o: number[] | null = null
    for (const w of want) {
      t.tick({ shape: () => EMPTY, inWater: () => false, targets: () => [], onHit: () => {} })
      o ??= [w[0] - t.pos.x, w[1] - t.pos.y, w[2] - t.pos.z]
      ;[t.pos.x, t.pos.y, t.pos.z].forEach((x, i) => assert.ok(Math.abs(x + o![i] - w[i]) < 1e-9, name))
    }
    o!.forEach((x) => assert.ok(Math.abs(x * 2 - Math.round(x * 2)) < 1e-6, '第一 tick 就对得上整数格'))
  }
})

test('药箭射中：46 种药水 × 牛、僵尸、蜘蛛', () => {
  for (const [kind, potion, want] of VANILLA.tip) {
    const { m } = soak(kind as MobKind, 0, 0, 0)
    tipHit(m.vitals, potionStack('minecraft:tipped_arrow', potion))
    assert.equal(`${m.vitals.health.toFixed(1)}|${allFx(m.vitals)}`, want, `${kind} ${potion}`)
  }
})

test('隐身的人多远才被看见', () => {
  for (const [n, plain, hidden] of VANILLA.seen) {
    assert.equal(visibility({ armorPieces: Number(n) }), Number(plain))
    assert.ok(Math.abs(visibility({ invisible: true, armorPieces: Number(n) }) - Number(hidden)) < 1e-12, n)
  }
})

test('药水名字、说明、叠放：种类不一样的不叠；老存档里没写种类的就是水瓶', () => {
  const name = (s: string) => stackName(stackOf(s)!)
  assert.deepEqual(['potion:water', 'splash_potion:water', 'potion:awkward', 'potion:long_swiftness', 'splash_potion:strong_healing', 'lingering_potion:turtle_master', 'tipped_arrow:poison', 'tipped_arrow:awkward'].map(name), [
    'Water Bottle',
    'Splash Water Bottle',
    'Awkward Potion',
    'Potion of Swiftness',
    'Splash Potion of Healing',
    'Lingering Potion of the Turtle Master',
    'Arrow of Poison',
    'Tipped Arrow'
  ])
  assert.deepEqual(potionLines(stackOf('potion:strong_turtle_master')!).map((l) => l.text), ['缓慢 VI (0:20)', '抗性提升 IV (0:20)'])
  assert.deepEqual(potionLines(stackOf('lingering_potion:swiftness')!).map((l) => l.text), ['迅捷 (0:45)'])
  assert.deepEqual(potionLines(stackOf('tipped_arrow:swiftness')!).map((l) => l.text), ['迅捷 (0:22)'])
  assert.deepEqual(potionLines(stackOf('potion:healing')!).map((l) => l.text), ['瞬间治疗'])
  const a = stackOf('tipped_arrow:poison')!
  assert.equal(sameItem(a, stackOf('tipped_arrow:poison')!), true)
  assert.equal(sameItem(a, stackOf('tipped_arrow:slowness')!), false)
  assert.deepEqual(withCount(a, 9), { item: 'minecraft:tipped_arrow', count: 9, potion: 'minecraft:poison' })
  assert.deepEqual(potionStack('minecraft:potion', 'minecraft:water'), { item: 'minecraft:potion', count: 1 })
})

test('合成药箭：中间滞留药水、周围 8 支箭', () => {
  const g = new CraftingGrid(3)
  for (let i = 0; i < 9; i++) g.slots[i] = i === 4 ? stackOf('lingering_potion:poison') : { item: 'minecraft:arrow', count: 2 }
  assert.deepEqual(g.result(), { item: 'minecraft:tipped_arrow', count: 8, potion: 'minecraft:poison' })
  const [made] = g.craftOnce(new Inventory())!
  assert.equal(made.count, 8)
  assert.equal(g.slots[4], null)
  assert.equal(g.slots[0]!.count, 1)
  assert.equal(g.result(), null)
})

test('酿造台界面：Shift 点把东西放到该放的格子', () => {
  const be = createBlockEntity('minecraft:brewing_stand') as BrewingEntity
  const inv = new Inventory()
  const menu = new ContainerMenu('brewing', [be], inv.slots)
  const put = (i: number, s: string) => {
    inv.slots[i] = stackOf(s)
    menu.quickMove(menu.menuIndexOfInventory(i))
  }
  put(0, 'blaze_powder*64')
  assert.deepEqual(be.items.map(textOf), ['-', '-', '-', '-', 'blaze_powder*64'])
  put(1, 'blaze_powder*3')
  assert.deepEqual(be.items.map(textOf), ['-', '-', '-', 'blaze_powder*3', 'blaze_powder*64'], '燃料满了才当材料')
  put(2, 'potion:water')
  put(3, 'splash_potion:water')
  put(4, 'glass_bottle*5')
  assert.deepEqual(be.items.slice(0, 3).map(textOf), ['potion:water', 'splash_potion:water', 'glass_bottle'])
  assert.equal(textOf(inv.slots[4]), 'glass_bottle*4')
  put(5, 'sugar*2')
  assert.equal(textOf(inv.slots[5]), 'sugar*2', '材料格占着就不动')
  put(6, 'dirt*7')
  assert.equal(textOf(inv.slots[9]), 'dirt*7')
  menu.quickMove(0)
  assert.equal(be.items[0], null)
  assert.equal(textOf(inv.slots[8]), 'potion:water', '倒着找空格')
  // 手上一组空瓶左键点：只放一个
  assert.deepEqual(menu.click(0, { item: 'minecraft:glass_bottle', count: 5 }, false), { item: 'minecraft:glass_bottle', count: 4 })
  assert.deepEqual(menu.click(0, { item: 'minecraft:stone', count: 1 }, false), { item: 'minecraft:stone', count: 1 }, '石头放不进瓶子的格子')
})

test('存档：玩家和生物身上的效果（连后面藏着的）、酿到一半的酿造台、原版存档里的药水', () => {
  const v = new Vitals()
  v.addEffect('speed', 0, 1000)
  v.addEffect('speed', 1, 100)
  v.addEffect('health_boost', 1, -1)
  v.setHealth(27)
  const w = new Vitals()
  w.load(JSON.parse(JSON.stringify(v.toJSON())))
  assert.equal(allFx(w), 'health_boost,1,-1&speed,1,100<speed,0,1000')
  assert.equal(w.health, 27)
  // v25 以前的存档：[等级, 剩余]
  w.load({ effects: { poison: [0, 50] } })
  assert.equal(allFx(w), 'poison,0,50')

  const { m } = soak('zombie', 0, 0, 0)
  m.vitals.addEffect('strength', 1, 300)
  m.vitals.addEffect('absorption', 0, 300)
  const back = Monster.load(JSON.parse(JSON.stringify(m.toJSON())))
  assert.equal(allFx(back.vitals), allFx(m.vitals))
  assert.equal(back.vitals.absorption, 4)
  assert.equal(back.vitals.addEffect('poison', 0, 100), false, '亡灵不会中毒')

  const entities = new BlockEntities(() => 0)
  const be = entities.getOrCreate(3, 5, 7, 'minecraft:brewing_stand') as BrewingEntity
  be.items = ['potion:water', '-', '-', 'nether_wart', 'blaze_powder'].map(stackOf)
  for (let i = 0; i < 150; i++) brewTick(be)
  const copy = new BlockEntities(() => 0)
  copy.load('0,0', JSON.parse(JSON.stringify(entities.save('0,0'))))
  const again = copy.get(3, 5, 7) as BrewingEntity
  assert.deepEqual(again, be)
  assert.deepEqual([again.brewTime, again.fuel], [400 - 149, 19])
  for (let i = 0; i < 251; i++) brewTick(again)
  assert.equal(textOf(again.items[0]), 'potion:awkward')

  const nbt = blockEntityFromNbt({
    id: 'minecraft:brewing_stand',
    x: 1,
    y: 2,
    z: 3,
    Fuel: 7,
    BrewTime: 33,
    Items: [
      { Slot: 0, id: 'minecraft:splash_potion', count: 1, components: { 'minecraft:potion_contents': { potion: 'minecraft:long_poison' } } },
      { Slot: 1, id: 'minecraft:potion', count: 1, components: { 'minecraft:potion_contents': 'minecraft:water' } },
      { Slot: 3, id: 'minecraft:gunpowder', count: 2 }
    ]
  } as never)!
  const read = nbt[3] as BrewingEntity
  assert.deepEqual([read.fuel, read.brewTime, read.ingredient, ...read.items.map(textOf)], [7, 33, 'minecraft:gunpowder', 'splash_potion:long_poison', 'potion:water', '-', 'gunpowder*2', '-'])
})

test('龙息酿完掉出一个玻璃瓶；最后一瓶什么都不剩（和原版一样）', () => {
  const be = createBlockEntity('minecraft:brewing_stand') as BrewingEntity
  be.items = ['splash_potion:swiftness', '-', '-', 'dragon_breath*2', 'blaze_powder'].map(stackOf)
  const run = () => {
    for (let i = 0; i < 500; i++) {
      const r = brewTick(be)
      if (r.done) return r.left
    }
    assert.fail('没酿好')
  }
  assert.deepEqual(run(), { item: 'minecraft:glass_bottle', count: 1 })
  assert.equal(textOf(be.items[3]), 'dragon_breath')
  be.items[0] = stackOf('splash_potion:poison')
  assert.equal(run(), null)
  assert.deepEqual(be.items.map(textOf), ['lingering_potion:poison', '-', '-', '-', '-'])
})

test('发射器：喷溅药水、滞留药水、药箭射出去，水瓶把泥土变成泥巴', () => {
  const s = parseState('minecraft:dispenser[facing=east]')!
  const shots: [string, string, number, number][] = []
  const set: string[] = []
  let front = 'minecraft:air'
  const w = {
    get: (x: number) => (x === 1 ? parseState(front)! : BlockType.air),
    set: (x: number, _y: number, _z: number, b: number) => void set.push(`${x}:${NAME_BY_STATE[b]}`),
    random: { nextInt: () => 0, nextDouble: () => 0.5 },
    shoot: (kind: string, st: ItemStack, _p: unknown, _d: unknown, power: number, spread: number) => void shots.push([kind, textOf(st), Number(power.toFixed(3)), spread]),
    item: () => {},
    container: () => null,
    evaporates: false
  } as unknown as DispenseWorld
  const fire = (what: string) => {
    const be = createBlockEntity('minecraft:dispenser')!
    be.items[0] = stackOf(what)
    dispense(w, be, 0, 0, 0, s)
    return be.items.map(textOf).filter((t) => t !== '-').join()
  }
  assert.equal(fire('splash_potion:harming'), '')
  fire('lingering_potion:poison')
  assert.equal(fire('tipped_arrow:slowness*2'), 'tipped_arrow:slowness')
  assert.deepEqual(shots, [
    ['splash_potion', 'splash_potion:harming', 1.375, 3],
    ['lingering_potion', 'lingering_potion:poison', 1.375, 3],
    ['arrow', 'tipped_arrow:slowness', 1.1, 6]
  ])
  front = 'minecraft:dirt'
  assert.equal(fire('potion:water'), 'glass_bottle')
  assert.deepEqual(set, ['1:minecraft:mud'])
  assert.equal(fire('potion:awkward'), '', '别的药水吐在地上')
  assert.equal(set.length, 1)
})

test('力量、虚弱、急迫改怪物和玩家打人；夜视把黑的地方照亮', () => {
  const z = make('zombie')
  const base = z.movementSpeed
  z.vitals.addEffect('speed', 1, 100)
  assert.ok(Math.abs(z.movementSpeed / base - 1.4) < 1e-6)
  const at = (nightVision: number) => [...lightmap({ dim: 'overworld', t: 0.5, flicker: 0, gamma: 0.5, nightVision }).slice(0, 3)]
  assert.ok(Math.max(...at(0)) < 40)
  assert.ok(Math.min(...at(1)) > 200)
})
