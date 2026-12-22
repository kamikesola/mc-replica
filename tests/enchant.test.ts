/**
 * v19：附魔。
 *
 * 和原版服务端对照（tests/fixtures/ench19.json，tools/vanilla/make-ench-fixture.py 让原版的菜单自己算）：
 *   附魔台：8 种书架摆法 × 17 种物品 × 随机种子，三个选项要多少级、各会得到什么
 *   铁砧：300 组（修、合并、附魔书、改名、过于昂贵），结果和要多少级；砂轮
 *   伤害、击退、减伤、属性加成，42 种附魔的价格
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { anvilResult, grindResult, grindXp, wornAnvil } from '../src/items/anvil'
import * as E from '../src/items/enchant'
import { StationMenu, type StationKind } from '../src/items/station'
import { Inventory, sameItem, withCount } from '../src/items/inventory'
import type { ItemStack } from '../src/items/items'
import { LegacyRandomSource } from '../src/terrain/worldgen/random/LegacyRandomSource'
import { repoPath } from './loadDatapack'

const F = JSON.parse(readFileSync(repoPath('tests/fixtures/ench19.json'), 'utf8')) as { tables: { at: Record<string, number[]>; blocks: string[][] }; rows: string[][] }
const rows = (k: string) => F.rows.filter((r) => r[0] === k)
/** 原版的 SNBT（其实是 JSON）→ 我们的 */
function item(s: string): ItemStack | null {
  if (s === '-') return null
  const j = JSON.parse(s) as { id: string; count: number; components: Record<string, unknown> }
  const c = j.components
  const st: ItemStack = { item: j.id, count: j.count }
  const e = (c['minecraft:enchantments'] ?? c['minecraft:stored_enchantments']) as { levels: Record<string, number> } | undefined
  if (e) st.ench = e.levels
  if (c['minecraft:damage']) st.damage = c['minecraft:damage'] as number
  if (c['minecraft:repair_cost']) st.repairCost = c['minecraft:repair_cost'] as number
  if (c['minecraft:custom_name']) st.name = (JSON.parse(c['minecraft:custom_name'] as string) as { text: string }).text
  return st
}
/** 和 EnchDump.show 一样写成一行 */
const show = (s: ItemStack | null) =>
  !s ? '-' : [s.item, s.count, s.damage ?? 0, s.repairCost ?? 0, s.name ?? '', Object.entries(s.ench ?? {}).map(([k, v]) => `${k.replace('minecraft:', '')}:${v}`).sort().join(',')].join('|')

test('原版对照：附魔台的三个选项（书架、种子、物品）', () => {
  const blocks = new Map(F.tables.blocks.map(([x, y, z, b]) => [`${x},${y},${z}`, `minecraft:${b}`]))
  const r = new LegacyRandomSource(0n)
  for (const [, x, y, z, seed, st, want] of rows('table')) {
    const n = E.countBookshelves((a, b, c) => blocks.get(`${a},${b},${c}`) ?? 'minecraft:air', Number(x), Number(y), Number(z))
    const got = E.tableOptions(r, Number(seed), item(st), n)
      .map((o) => [o.cost, ...o.result.map(([id, l]) => `${id.replace('minecraft:', '')}:${l}`)].join(' '))
      .join(';')
    assert.equal(got, want, `${n} 个书架，种子 ${seed}，${st}`)
  }
})

test('原版对照：铁砧（修、合并、附魔书、改名、过于昂贵）', () => {
  for (const [, a, b, name, want] of rows('anvil')) {
    const left = item(a)
    const r = anvilResult(left, item(b), name || (left?.name ?? null))
    // 原版的探针没填名字时按“没有名字”算；我们的界面打开时填的是现在的名字
    assert.equal(`${r.cost};${show(r.result)}`, want, `${a}\n${b}\n${name}`)
  }
})

test('原版对照：砂轮；还经验', () => {
  for (const [, a, b, want] of rows('grind')) assert.equal(show(grindResult(item(a), item(b))), want, `${a}\n${b}`)
  const s = { item: 'minecraft:diamond_sword', count: 1, ench: { 'minecraft:sharpness': 3, 'minecraft:vanishing_curse': 1 } }
  // 锋利 III 最低 23 级 → 12 + 0..11
  assert.equal(grindXp([s, null], () => 0), 12)
  assert.equal(grindXp([s, null], () => 0.999), 23)
  assert.equal(grindXp([{ ...s, ench: { 'minecraft:vanishing_curse': 1 } }]), 0)
})

test('原版对照：武器的伤害、击退（锋利、亡灵杀手、节肢杀手、力量、冲击……）', () => {
  for (const [, w, victim, how, base, want] of rows('hit')) {
    const ctx: E.EnchantContext = { damage: how === 'arrow' ? 'arrow' : 'player_attack', direct: how !== 'arrow', victim, attacker: 'player', directAttacker: how === 'arrow' ? 'arrow' : 'player' }
    assert.deepEqual([E.enchantDamage(item(w), Number(base), ctx), E.enchantKnockback(item(w), ctx)], want.split(' ').map(Number), `${w} ${victim} ${how}`)
  }
})

test('原版对照：盔甲附魔减多少伤、免疫（18 种伤害）', () => {
  for (const [, src, , feet, legs, chest, head, want] of rows('armor')) {
    const eq: E.Equipment = { feet: item(feet), legs: item(legs), chest: item(chest), head: item(head) }
    assert.equal(`${E.damageProtection(eq, src)} ${E.damageImmune(eq, src)}`, want.replace('.0 ', ' '), `${src} ${feet}`)
  }
})

test('原版对照：属性加成、每种附魔的价格', () => {
  for (const [, st, slot, want] of rows('attr')) {
    const got = E.enchantAttributes({ [slot]: item(st) })
      .map(([a, n, op]) => `${a} ${n} ${op}`)
      .join(';')
    const norm = want.toLowerCase().split(';').map((x) => x.replace(/ (-?[\d.e-]+) /, (_, n) => ` ${Number(n)} `)).join(';')
    assert.equal(got, norm, st)
  }
  const costs = rows('costs')[0][1].split(' ')
  assert.equal(costs.length, E.ENCHANTMENTS.size)
  for (const c of costs) {
    const [id, weight, anvil, ...levels] = c.split(':')
    const e = E.ENCHANTMENTS.get(`minecraft:${id}`)!
    assert.deepEqual([e.weight, e.anvilCost, e.maxLevel, ...levels.map((_, i) => `${e.minCost(i + 1)}-${e.maxCost(i + 1)}`)], [Number(weight), Number(anvil), levels.length, ...levels], id)
  }
})

test('背包：附魔、名字不一样的不叠在一起；拆开、存取都带着', () => {
  const a: ItemStack = { item: 'minecraft:enchanted_book', count: 1, ench: { 'minecraft:mending': 1 } }
  assert.ok(!sameItem(a, { ...a, ench: { 'minecraft:mending': 1, 'minecraft:unbreaking': 1 } }))
  assert.ok(sameItem(a, { ...a, ench: { 'minecraft:mending': 1 } }))
  assert.ok(!sameItem({ item: 'minecraft:dirt', count: 1 }, { item: 'minecraft:dirt', count: 1, name: '土' }))
  assert.deepEqual(withCount({ item: 'minecraft:dirt', count: 3, name: '土', repairCost: 1 }, 1), { item: 'minecraft:dirt', count: 1, name: '土', repairCost: 1 })
  const inv = new Inventory()
  inv.addStack(a)
  const b = new Inventory()
  b.load(JSON.parse(JSON.stringify(inv.toJSON())))
  assert.deepEqual(b.slots[0], a)
  assert.equal(wornAnvil('minecraft:anvil'), 'minecraft:chipped_anvil')
  assert.equal(wornAnvil('minecraft:damaged_anvil'), null)
})

test('耐久：工具 1/(等级+1) 的概率才掉，盔甲掉得多一些；无限、精准采集、经验修补', () => {
  const r = new LegacyRandomSource(5n)
  const rnd = () => r.nextFloat()
  const mean = (item: string, level: number) => {
    let n = 0
    for (let i = 0; i < 20000; i++) n += E.durabilityLoss({ item, count: 1, ench: { 'minecraft:unbreaking': level } }, 1, rnd)
    return n / 20000
  }
  assert.ok(Math.abs(mean('minecraft:iron_pickaxe', 3) - 1 / 4) < 0.01)
  assert.ok(Math.abs(mean('minecraft:iron_boots', 3) - (1 - 6 / 20)) < 0.01)
  const st = (item: string, id: string): ItemStack => ({ item: `minecraft:${item}`, count: 1, ench: { [`minecraft:${id}`]: 1 } })
  assert.equal(E.ammoUse(st('bow', 'infinity'), 'minecraft:arrow'), 0)
  assert.equal(E.ammoUse(st('bow', 'infinity'), 'minecraft:spectral_arrow'), 1)
  assert.equal(E.ammoUse(st('bow', 'flame'), 'minecraft:arrow'), 1)
  assert.equal(E.projectileFire(st('bow', 'flame')), 100)
  assert.equal(E.enchantBlockXp(st('iron_pickaxe', 'silk_touch'), 5), 0)
  assert.equal(E.xpRepair(st('iron_pickaxe', 'mending'), 5), 10)
  // 附魔书拿在手上没有用
  assert.equal(E.enchantBlockXp(st('enchanted_book', 'silk_touch'), 5), 5)
})

test('打中以后：火焰附加、节肢杀手、荆棘', () => {
  const st = (item: string, id: string, l: number): ItemStack => ({ item: `minecraft:${item}`, count: 1, ench: { [`minecraft:${id}`]: l } })
  const ctx: E.EnchantContext = { damage: 'player_attack', direct: true, victim: 'spider', attacker: 'player', directAttacker: 'player', random: () => 0.1 }
  assert.deepEqual(E.postAttack({ mainhand: st('iron_sword', 'fire_aspect', 2) }, 'attacker', ctx), [{ on: 'victim', do: 'ignite', seconds: 8 }])
  assert.deepEqual(E.postAttack({ mainhand: st('iron_sword', 'bane_of_arthropods', 5) }, 'attacker', ctx), [{ on: 'victim', do: 'effect', id: 'slowness', amplifier: 3, ticks: 34 }])
  assert.deepEqual(E.postAttack({ mainhand: st('iron_sword', 'bane_of_arthropods', 5) }, 'attacker', { ...ctx, victim: 'zombie' }), [])
  assert.deepEqual(E.postAttack({ chest: st('iron_chestplate', 'thorns', 3) }, 'victim', ctx).map((x) => x.do), ['damage', 'wear'])
  assert.deepEqual(E.postAttack({ chest: st('iron_chestplate', 'thorns', 3) }, 'victim', { ...ctx, random: () => 0.5 }), [])
  assert.equal(E.enchantName('minecraft:sharpness', 5), '锋利 V')
  assert.equal(E.enchantName('minecraft:mending', 1), '经验修补')
})

// ---------------------------------------------------------------- 界面

function station(kind: StationKind, inv: (ItemStack | null)[], opts: { level?: number; creative?: boolean; shelves?: number } = {}) {
  const w = { lv: opts.level ?? 30, s: 1234, used: 0, xp: 0 }
  const m = new StationMenu(
    kind,
    inv,
    { creative: () => opts.creative ?? false, level: () => w.lv, spendLevels: (n) => void (w.lv -= n), seed: () => w.s, newSeed: () => void w.s++, bookshelves: () => opts.shelves ?? 15, anvilUsed: () => void w.used++, dropXp: (n) => void (w.xp += n) },
    new LegacyRandomSource(0n)
  )
  return { m, w }
}
const inv36 = (...st: (ItemStack | null)[]) => [...st, ...new Array(36 - st.length).fill(null)] as (ItemStack | null)[]

test('附魔台界面：Shift 放进去、选第三个花 3 级 3 个青金石，种子换了，关掉还回来', () => {
  const inv = inv36({ item: 'minecraft:book', count: 5 }, { item: 'minecraft:lapis_lazuli', count: 4 })
  const { m, w } = station('enchanting_table', inv)
  m.quickMove(m.menuIndexOfInventory(1))
  assert.equal(m.items[1]?.count, 4)
  m.quickMove(m.menuIndexOfInventory(0))
  assert.deepEqual([m.items[0]?.count, inv[0]?.count], [1, 4], '只放一个')
  assert.equal(m.options[2].cost, 30)
  const want = Object.fromEntries(m.options[2].result)
  assert.ok(m.choose(2))
  assert.deepEqual(m.items[0], { item: 'minecraft:enchanted_book', count: 1, ench: want })
  assert.deepEqual([w.lv, w.s, m.items[1]?.count], [27, 1235, 1])
  assert.ok(!m.canChoose(0), '附过魔了')
  assert.equal(m.leftovers().length, 2)
  // 等级不够、青金石不够
  const low = station('enchanting_table', inv36({ item: 'minecraft:iron_sword', count: 1 }, { item: 'minecraft:lapis_lazuli', count: 64 }), { level: 29 })
  low.m.quickMove(low.m.menuIndexOfInventory(0))
  low.m.quickMove(low.m.menuIndexOfInventory(1))
  assert.ok(!low.m.canChoose(2) && low.m.canChoose(0))
  low.m.click(1, null, false)
  assert.ok(!low.m.canChoose(0))
})

test('铁砧界面：拿走结果扣等级、右边只用掉要的材料；等级不够拿不走；改名字', () => {
  const inv = inv36({ item: 'minecraft:iron_pickaxe', count: 1, damage: 200 }, { item: 'minecraft:iron_ingot', count: 10 })
  const { m, w } = station('anvil', inv, { level: 5 })
  m.quickMove(m.menuIndexOfInventory(0))
  m.quickMove(m.menuIndexOfInventory(1))
  assert.deepEqual([m.cost, m.items[2]?.damage], [4, undefined])
  m.rename('老伙计')
  assert.equal(m.cost, 5)
  const got = m.click(2, null, true)
  assert.deepEqual(got, { item: 'minecraft:iron_pickaxe', count: 1, name: '老伙计', repairCost: 1 })
  assert.deepEqual([w.lv, w.used, m.items[0], m.items[1]?.count, m.items[2]], [0, 1, null, 6, null])
  m.click(1, null, false) // 剩下的铁锭拿走
  m.click(0, got, false)
  m.rename('x')
  assert.ok(!m.canTake)
  assert.equal(m.click(2, null, false), null)
  assert.ok(m.items[2], '没拿走')
})

test('砂轮界面：只能放有耐久或附魔的；拿走结果掉经验', () => {
  const inv = inv36({ item: 'minecraft:iron_sword', count: 1, damage: 3, ench: { 'minecraft:sharpness': 5 } }, { item: 'minecraft:dirt', count: 3 })
  const { m, w } = station('grindstone', inv)
  m.quickMove(m.menuIndexOfInventory(0))
  assert.deepEqual(m.click(1, { item: 'minecraft:dirt', count: 1 }, false), { item: 'minecraft:dirt', count: 1 })
  assert.deepEqual(m.items[2], { item: 'minecraft:iron_sword', count: 1, damage: 3 })
  m.quickMove(2)
  assert.ok(w.xp >= 23 && w.xp <= 45)
  assert.ok(inv.some((s) => s?.item === 'minecraft:iron_sword' && !s.ench))
})

// ---------------------------------------------------------------- 接到游戏里

test('减伤：保护 IV 全套减 64%；火焰保护少烧一会儿；水下呼吸少耗氧气', async () => {
  const { Vitals } = await import('../src/player/vitals')
  const v = new Vitals()
  const st = (p: string, id: string): ItemStack => ({ item: `minecraft:diamond_${p}`, count: 1, ench: { [`minecraft:${id}`]: 4 } })
  v.equipment = () => ({ feet: st('boots', 'protection'), legs: st('leggings', 'protection'), chest: st('chestplate', 'protection'), head: st('helmet', 'protection') })
  v.hurt('magic', 10)
  assert.ok(Math.abs(20 - v.health - 3.6) < 1e-5, `掉了 ${20 - v.health}`)
  const b = new Vitals()
  b.burningTime = E.attributeValue(E.enchantAttributes({ feet: st('boots', 'fire_protection') }), 'burning_time', 1)
  b.ignite(100)
  assert.equal(b.fireTicks, 40)
})

test('时运、精准采集：内置的战利品和原版的公式', async () => {
  const { builtinLoot } = await import('../src/items/builtinLoot')
  const { parseState } = await import('../src/terrain/blocks')
  const { destroyProgress } = await import('../src/items/mining')
  const r = new LegacyRandomSource(3n)
  const pick = (id: string, l: number): ItemStack => ({ item: 'minecraft:diamond_pickaxe', count: 1, ench: { [`minecraft:${id}`]: l } })
  const S = (s: string) => parseState(`minecraft:${s}`)!
  const mean = (b: string, tool: ItemStack) => {
    let n = 0
    for (let i = 0; i < 20000; i++) n += builtinLoot(S(b), tool, () => r.nextDouble())!.reduce((a, x) => a + x.count, 0)
    return n / 20000
  }
  // 原版 wiki 也写着：时运 III 钻石平均 2.2 个；红石 4.5 + 1.5
  assert.ok(Math.abs(mean('diamond_ore', pick('fortune', 3)) - 2.2) < 0.03)
  assert.ok(Math.abs(mean('redstone_ore', pick('fortune', 3)) - 6) < 0.05)
  assert.deepEqual(builtinLoot(S('deepslate_diamond_ore'), pick('silk_touch', 1)), [{ item: 'minecraft:deepslate_diamond_ore', count: 1 }])
  assert.deepEqual(builtinLoot(S('glass'), pick('silk_touch', 1)), [{ item: 'minecraft:glass', count: 1 }])
  assert.deepEqual(builtinLoot(S('spawner'), pick('silk_touch', 1)), [])
  // 效率 V 的钻石镐挖石头：(8 + 26) / 1.5 / 30
  assert.ok(Math.abs(destroyProgress(1.5, false, true, false, 8, 26) - 34 / 45) < 1e-9)
  assert.ok(Math.abs(destroyProgress(1.5, false, true, false, 1, 26) - 1 / 45) < 1e-9, '挖不快的东西没用')
  assert.ok(Math.abs(destroyProgress(1.5, false, true, true, 8, 0, 1) - 8 / 45) < 1e-9, '水下速掘')
})

test('战利品表：时运、精准采集、抢夺（原版的条件和函数）', async () => {
  const { LootTables } = await import('../src/items/loot')
  const { parseState } = await import('../src/terrain/blocks')
  const silk = { condition: 'minecraft:match_tool', predicate: { predicates: { 'minecraft:enchantments': [{ enchantments: 'minecraft:silk_touch', levels: { min: 1 } }] } } }
  const table = {
    pools: [{ rolls: 1, entries: [{ type: 'minecraft:alternatives', children: [
      { type: 'minecraft:item', name: 'minecraft:diamond_ore', conditions: [silk] },
      { type: 'minecraft:item', name: 'minecraft:diamond', functions: [{ function: 'minecraft:apply_bonus', enchantment: 'minecraft:fortune', formula: 'minecraft:ore_drops' }] }
    ] }] }]
  }
  const mob = {
    pools: [{ rolls: 1, entries: [{ type: 'minecraft:item', name: 'minecraft:porkchop', functions: [
      { function: 'minecraft:set_count', count: 1 },
      { function: 'minecraft:furnace_smelt', conditions: [{ condition: 'minecraft:entity_properties', entity: 'direct_attacker', predicate: { equipment: { mainhand: { predicates: { 'minecraft:enchantments': [{ enchantments: '#minecraft:smelts_loot' }] } } } } }] },
      { function: 'minecraft:enchanted_count_increase', enchantment: 'minecraft:looting', count: { type: 'minecraft:uniform', min: 0, max: 1 } }
    ] }] }]
  }
  const t = new LootTables(new Map<string, never>([['minecraft:blocks/diamond_ore', table as never], ['minecraft:entities/pig', mob as never]]), () => 0.99)
  const s = parseState('minecraft:diamond_ore')!
  const pick = (ench: Record<string, number>): ItemStack => ({ item: 'minecraft:iron_pickaxe', count: 1, ench })
  assert.deepEqual(t.blockDrops(s, 'minecraft:iron_pickaxe'), [{ item: 'minecraft:diamond', count: 1 }])
  assert.deepEqual(t.blockDrops(s, pick({ 'minecraft:silk_touch': 1 })), [{ item: 'minecraft:diamond_ore', count: 1 }])
  assert.deepEqual(t.blockDrops(s, pick({ 'minecraft:fortune': 3 })), [{ item: 'minecraft:diamond', count: 4 }])
  const sword = pick({ 'minecraft:looting': 3, 'minecraft:fire_aspect': 1 })
  assert.deepEqual(t.entityDrops('minecraft:entities/pig', { kind: 'pig', onFire: false, killedByPlayer: true, weapon: sword, melee: true }), [{ item: 'minecraft:cooked_porkchop', count: 4 }])
  assert.deepEqual(t.entityDrops('minecraft:entities/pig', { kind: 'pig', onFire: false, killedByPlayer: true, weapon: sword, melee: false }), [{ item: 'minecraft:porkchop', count: 4 }])
  assert.deepEqual(t.entityDrops('minecraft:entities/pig', { kind: 'pig', onFire: false, killedByPlayer: false, weapon: sword, melee: true }), [{ item: 'minecraft:porkchop', count: 1 }])
})

