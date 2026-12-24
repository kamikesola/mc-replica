/**
 * v33：锻造台、下界合金升级、盔甲纹饰。
 *
 * 和原版服务端对照（tests/fixtures/smith33.json，tools/vanilla/make-smith-fixture.py 让原版的菜单自己算）：
 *   哪些物品能放进哪一格；几百组模板 × 底子 × 材料做出什么；40 段乱点一气，每点一下以后所有格子里的东西；
 *   附魔台、铁砧、砂轮也各乱点 20 段（v33 把四种台子的 Shift 点合到了一起）
 *   身子跟着走的方向、看的方向转到哪（背包里的人像、第三人称用）
 * 服务端装着 tests/fixtures/pack33：配方的先后、不要模板的配方、mod 的样式和材料。这里把它当成一个 mod 装上。
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { setMods } from '../src/mod/content'
import type { ItemStack } from '../src/items/items'
import { repoPath } from './loadDatapack'

const PACK = repoPath('tests/fixtures/pack33')
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(`${d}/${n}`).isDirectory() ? walk(`${d}/${n}`) : [`${d}/${n}`]))
setMods([{ manifest: { id: 't33', name: 't33', version: '1' }, files: Object.fromEntries(walk(PACK).map((f) => [`data${f.slice(PACK.length)}`, JSON.parse(readFileSync(f, 'utf8'))])) } as never])

type StationKind = import('../src/items/station').StationKind
const { StationMenu } = await import('../src/items/station')
const { smithingAccepts, smithingResult } = await import('../src/items/smithing')
const { MAX_STACK } = await import('../src/items/items')
const { itemFromNbt } = await import('../src/terrain/blockEntities')
const { LegacyRandomSource } = await import('../src/terrain/worldgen/random/LegacyRandomSource')
const { cubeFaces } = await import('../src/entity/models')
const { Figure } = await import('../src/player/figure')
const { trimLines, trimPalette, parseTrim, TRIM_PATTERNS } = await import('../src/items/trims')
const { trimMask, trimShades } = await import('../src/entity/trimArt')
const { sameItem } = await import('../src/items/inventory')
const { anvilResult, grindResult } = await import('../src/items/anvil')
const { recipeBook } = await import('../src/items/recipes')

type Case = { in: string[]; out: string[] }
const F = JSON.parse(readFileSync(process.env.F33 ?? repoPath('tests/fixtures/smith33.json'), 'utf8')) as Record<'accept' | 'smith' | 'clicks' | 'turn33' | 'moves33', Record<string, Case>>
const item = (s: string): ItemStack | null => (s === '-' ? null : itemFromNbt(JSON.parse(s)))
const short = (s: string): string => s.replace('minecraft:', '')
/** 和 SmithDump.show 一样写成一行 */
const show = (s: ItemStack | null): string =>
  !s ? '-' : [short(s.item), s.count, s.damage ?? 0, s.repairCost ?? 0, s.name ?? '', Object.entries(s.ench ?? {}).map(([k, v]) => `${short(k)}:${v}`).sort().join(), s.trim ? `${short(s.trim.pattern)}/${short(s.trim.material)}` : ''].join('|')
const menu = (kind: StationKind = 'smithing_table', inventory: (ItemStack | null)[] = new Array(36).fill(null)) => {
  const made: string[] = []
  const world = { creative: () => false, level: () => 0, spendLevels() {}, seed: () => 0, newSeed() {}, bookshelves: () => 0, anvilUsed() {}, dropXp() {}, smithed: (_: unknown, r: ItemStack) => void made.push(r.item) }
  return Object.assign(new StationMenu(kind, inventory, world, new LegacyRandomSource(0n)), { made })
}

test('原版对照：哪些物品放得进哪一格', () => {
  const got = [...MAX_STACK.keys()].map((n) => [n, [0, 1, 2].map((i) => (smithingAccepts(i, n) ? 1 : 0)).join('')]).filter(([, f]) => f !== '000').map((x) => x.join(' ')).sort()
  assert.deepEqual(got, F.accept.all.out[0].split(';').filter(Boolean).sort())
})

test('原版对照：模板 × 底子 × 材料做出什么（附魔、耐久、名字、修理费、纹饰都留着）', () => {
  let made = 0
  for (const [name, c] of Object.entries(F.smith)) {
    const got = show(smithingResult(...(c.in.map(item) as [ItemStack | null, ItemStack | null, ItemStack | null])))
    assert.equal(got, c.out[0], `${name} ${c.in.join(' ')}`)
    if (got !== '-') made++
  }
  assert.ok(made > 150, String(made))
})

test('原版对照：在锻造台、附魔台、铁砧、砂轮里乱点，每一下以后所有格子和手上的东西', () => {
  let made = 0
  for (const [name, c] of [...Object.entries(F.clicks), ...Object.entries(F.moves33)]) {
    const m = menu(c.in[2] as StationKind | undefined)
    for (const s of c.in[0].split(';')) {
      const i = s.indexOf('=')
      const at = m.slots[Number(s.slice(0, i))]
      at.items[at.index] = item(s.slice(i + 1))
    }
    m.update()
    let hand: ItemStack | null = null
    const all = () => m.slots.map((s, i) => (s.items[s.index] ? `${i}=${show(s.items[s.index])};` : '')).join('') + `手=${show(hand)}`
    assert.equal(all(), c.out[0], `${name} 一开始`)
    c.in[1].split(';').forEach((a, i) => {
      const [slot, button] = a.slice(1).split(',').map(Number)
      if (a[0] === 'p') hand = m.click(slot, hand, button === 1)
      else m.quickMove(slot)
      assert.equal(all(), c.out[i + 1], `${name} 第 ${i + 1} 下 ${a}`)
    })
    made += m.made.length
  }
  assert.ok(made > 5, String(made))
})

test('关掉锻造台：三样都还回来，结果不算', () => {
  const m = menu()
  Object.assign(m.items, [{ item: 'minecraft:netherite_upgrade_smithing_template', count: 2 }, { item: 'minecraft:diamond_axe', count: 1, damage: 5 }, { item: 'minecraft:netherite_ingot', count: 3 }])
  m.update()
  assert.deepEqual(m.items[3], { item: 'minecraft:netherite_axe', count: 1, damage: 5 })
  assert.deepEqual(m.leftovers().map((s) => [s.item, s.count]), [['minecraft:netherite_upgrade_smithing_template', 2], ['minecraft:diamond_axe', 1], ['minecraft:netherite_ingot', 3]])
  assert.ok(m.items.every((s) => !s))
})

test('纹饰：说明、颜色（同种材料换深色）、看不懂的不要；mod 的样式和材料', () => {
  const rib = parseTrim('rib', 'minecraft:gold')!
  assert.deepEqual(trimLines(rib), [{ text: '肋骨盔甲纹饰', color: '#DEB12D' }, { text: '金质', color: '#DEB12D' }])
  assert.deepEqual(trimLines({ pattern: 't33:sky', material: 't33:pearl' }).map((l) => l.text), ['天空纹饰', '珍珠'])
  assert.deepEqual(trimPalette({ item: 'minecraft:iron_boots', count: 1, trim: rib }), { asset: 'gold', color: '#DEB12D', dark: false })
  assert.deepEqual(trimPalette({ item: 'minecraft:golden_boots', count: 1, trim: rib }), { asset: 'gold_darker', color: '#DEB12D', dark: true })
  assert.equal(trimPalette({ item: 'minecraft:iron_boots', count: 1 }), null)
  assert.equal(parseTrim('rib', 'cheese'), null)
  assert.equal(itemFromNbt({ id: 'minecraft:iron_boots', count: 1, components: { 'minecraft:trim': { pattern: 'x:y', material: 'gold' } } } as never)!.trim, undefined)
})

test('原版对照：身子往哪转', () => {
  for (const [name, c] of Object.entries(F.turn33)) {
    const f = new Figure()
    f.bodyYaw = Math.fround(Number(c.in[0]))
    const want = c.out[0].split(';')
    c.in[1].split(';').forEach((s, i) => {
      const [dx, dz, yaw, swing] = s.split(',').map(Number)
      f.turn(dx, dz, yaw, swing === 1)
      assert.equal(f.bodyYaw, Math.fround(Number(want[i])), `${name} 第 ${i} tick`)
    })
  }
})

test('人像：走路摆腿、挥手 6 tick、挥到一半重来、转过 180° 不绕远路', () => {
  const f = new Figure()
  const at = (x: number) => ({ x, y: 0, z: 0 })
  for (let i = 0; i < 30; i++) f.tick(at(i * 0.2158), at((i + 1) * 0.2158), -90, 0)
  assert.ok(Math.abs(f.walkSpeed - 0.8632) < 1e-3 && f.walkPos > 20)
  assert.ok(Math.abs(f.bodyYaw + 90) < 0.01)
  for (let i = 0; i < 30; i++) f.tick(at(0), at(0), -90, 0)
  assert.ok(f.walkSpeed < 1e-5)
  f.swing()
  const seen: number[] = []
  for (let i = 0; i < 8; i++) {
    if (i === 1) f.swing() // 才刚开始：不算
    f.tick(at(0), at(0), -90, 0)
    seen.push(Math.round(f.attack * 6))
  }
  assert.deepEqual(seen, [0, 1, 2, 3, 4, 5, 0, 0])
  // 挥到一半以后再挥：从头来
  f.swing()
  for (let i = 0; i < 5; i++) f.tick(at(0), at(0), -90, 0)
  assert.equal(Math.round(f.attack * 6), 4)
  f.swing()
  f.tick(at(0), at(0), -90, 0)
  assert.equal(f.attack, 0)
  f.tick(at(0), at(0), -90, 0)
  assert.equal(Math.round(f.attack * 6), 1)
  f.face(179)
  f.tick(at(0), at(0), -179, 0)
  assert.ok(Math.abs(f.headYaw - f.prevHeadYaw) <= 2)
})

test('方块的四个侧面：贴图的上边在上，相邻两面的贴图接得上', () => {
  const faces = cubeFaces([0, 0, -4, -8, -4, 8, 8, 8])
  const sides = faces.slice(2)
  for (const f of sides) for (let i = 0; i < 4; i++) assert.equal(f.uvs[i][1], f.verts[i][1] === -8 ? 8 : 16)
  // 贴图从左到右是：右侧、正面、左侧、背面，绕一圈；相邻两面共用的那条边 u 一样
  const u = new Map<string, Set<number>>()
  for (const f of sides) f.verts.forEach((v, i) => u.set(`${v[0]},${v[2]}`, (u.get(`${v[0]},${v[2]}`) ?? new Set()).add(f.uvs[i][0])))
  assert.deepEqual([...u.entries()].map(([k, v]) => [k, [...v].sort((a, b) => a - b)]).sort(), [['-4,-4', [8]], ['-4,4', [0, 32]], ['4,-4', [16]], ['4,4', [24]]])
})

test('纹饰的图案：18 种都不一样，不画到脸上、手上；八种颜色从亮到暗', () => {
  const seen = new Set<string>()
  for (const p of TRIM_PATTERNS.keys()) {
    if (!p.startsWith('minecraft:')) continue
    const [outer, inner] = [trimMask(p, false), trimMask(p, true)]
    for (const m of [outer, inner]) {
      assert.equal(m.length, 64 * 32)
      assert.ok(m.some((v) => v) && m.every((v) => v <= 8), p)
      seen.add(m.join(''))
    }
    // 头盔正面只到第 11 行（下面是脸），袖子只到第 26 行；护腿那张不管头和手
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 64; x++) {
        if (x >= 8 && x < 16 && y >= 11 && y < 16) assert.equal(outer[y * 64 + x], 0, `${p} 脸`)
        if (x >= 40 && x < 56 && y >= 26) assert.equal(outer[y * 64 + x], 0, `${p} 手`)
        if (x >= 40 || y < 16) assert.equal(inner[y * 64 + x], 0, `${p} 护腿`)
      }
  }
  assert.equal(seen.size, 36)
  for (const dark of [false, true]) {
    const s = trimShades('#DEB12D', dark).map((c) => c[0] + c[1] + c[2])
    assert.ok(s.every((v, i) => !i || v < s[i - 1]), String(s))
  }
  assert.ok(trimShades('#DEB12D', true).every((c, i) => c.every((v, k) => v < trimShades('#DEB12D', false)[i][k])))
})

test('纹饰跟着盔甲走：不和没纹饰的叠在一起，铁砧、砂轮、修理都留着', () => {
  const trim = parseTrim('rib', 'gold')!
  const boots: ItemStack = { item: 'minecraft:iron_boots', count: 1, damage: 30, trim, ench: { 'minecraft:unbreaking': 2 } }
  assert.equal(sameItem(boots, { ...boots, trim: undefined }), false)
  assert.equal(sameItem(boots, { ...boots, trim: { ...trim } }), true)
  assert.equal(sameItem(boots, { ...boots, trim: { ...trim, pattern: 'minecraft:eye' } }), false)
  assert.equal(sameItem(boots, { ...boots, trim: { ...trim, material: 'minecraft:iron' } }), false)
  assert.deepEqual(grindResult(boots, null)!.trim, trim)
  assert.deepEqual(anvilResult(boots, { item: 'minecraft:iron_ingot', count: 1 }, null, true).result!.trim, trim)
  // 下界合金锭、复制模板的配方
  const four = (item: string) => Array.from({ length: 4 }, () => ({ item: `minecraft:${item}`, count: 1 }))
  assert.equal(recipeBook.find([...four('netherite_scrap'), ...four('gold_ingot'), null], 3)?.result.item, 'minecraft:netherite_ingot')
})
