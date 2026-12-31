import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { inflateSync } from 'node:zlib'
import { chunkSource } from '../src/terrain/worker/surface'
import { settleFences, settleLeaves } from '../src/terrain/worldgen/feature/settle'
import type { JigsawPiece } from '../src/terrain/worldgen/structure/jigsaw'
import { Worldgen } from '../src/terrain/worldgen/Worldgen'
import { builtinPack, vanillaPack } from './loadDatapack'
import { LegacyRandomSource } from '../src/terrain/worldgen/random/LegacyRandomSource'
import { FACES } from '../src/terrain/light/LightEngine'
import { fullStateName, NAME_BY_STATE, parseState, propOf, STATE_COUNT } from '../src/terrain/blocks'
import type { ItemStack } from '../src/items/items'
import { Gossip, type GossipKind } from '../src/village/gossip'
import { typeOfBiome, type VillagerType } from '../src/village/professions'
import { Shop } from '../src/village/shop'
import { plan } from '../src/village/village'
import { discount, newOffers, offer, price, soldOut, updateDemand, type Offer } from '../src/village/trades'

/** 对照原版 1.21.4（tools/vanilla/make-village-fixture.py 生成）：F40=别的文件 可以换一份随机的来比 */
const F = JSON.parse(readFileSync(process.env.F40 ?? new URL('./fixtures/village40.json', import.meta.url), 'utf8')) as Record<string, Record<string, { in: string[]; out: string[] }>>

/** VillageDump 写出来的一组东西 → 只留我们有的那些信息 */
const item = (s: string): string => {
  if (s === '-') return '-'
  const [, n, id, rest = ''] = /^(\d+) (\w+)(.*)$/s.exec(s)!
  const out = [`${n} ${id}`]
  for (const m of rest.matchAll(/\[enchantment \/ (\w+)\]=[^}]*\}=>(\d+)/g)) out.push(`${m[1]}=${m[2]}`)
  const dye = /cze\[rgb=(-?\d+)/.exec(rest)
  if (dye) out.push(`dye ${dye[1]}`)
  const potion = /\[potion \/ (\w+)\]/.exec(rest)
  if (potion) out.push(`potion ${potion[1]}`)
  const stew = /mob_effect \/ (\w+)\].*duration=(\d+)/.exec(rest)
  if (stew) out.push(`stew ${stew[1]} ${stew[2]}`)
  return [out[0], ...out.slice(1).sort()].join(' ')
}
const ours = (s: ItemStack | null): string => {
  if (!s) return '-'
  const cut = (id: string) => id.replace('minecraft:', '')
  const out = Object.entries(s.ench ?? {}).map(([k, v]) => `${cut(k)}=${v}`)
  if (s.dye !== undefined) out.push(`dye ${s.dye}`)
  if (s.potion) out.push(`potion ${cut(s.potion)}`)
  if (s.stew) out.push(`stew ${cut(s.stew[0])} ${s.stew[1]}`)
  return [`${s.count} ${cut(s.item)}`, ...out.sort()].join(' ')
}

test('挂出来的买卖：13 种职业从新手升到大师，和原版一样', () => {
  for (const [name, { in: [job, type, seed], out }] of Object.entries(F.offers)) {
    const r = new LegacyRandomSource(BigInt(seed))
    const got: string[] = []
    for (let lv = 1; lv <= 5; lv++) for (const o of newOffers(`minecraft:${job}`, lv, { type: type as VillagerType }, r)) got.push([lv, ours(o.a), ours(o.b), ours(o.sell), o.max, o.xp, String(Math.fround(o.mult) === Math.fround(0.05) ? 0.05 : 0.2)].join('|'))
    const want = out[0].split(/;(?=\d,|$)/).filter(Boolean).map((l) => {
      const m = /^(\d),(.*?),(-|\d+ \w+),(.*),(\d+),(\d+),([\d.]+)$/s.exec(l)!
      return [m[1], item(m[2]), item(m[3]), item(m[4]), m[5], m[6], m[7]].join('|')
    })
    assert.deepEqual(got, want, name)
  }
})

test('价钱：原价、抢手程度、特价', () => {
  for (const [name, { in: [base, max, mult, ops], out }] of Object.entries(F.price)) {
    const o: Offer = offer({ item: 'minecraft:emerald', count: Number(base) }, null, { item: 'minecraft:diamond', count: 1 }, Number(max), 1, Number(mult))
    const got = ops.split(',').map((op) => {
      if (op[0] === 'u') o.uses++
      else if (op[0] === 'r') o.uses = 0
      else if (op[0] === 'd') updateDemand(o)
      else if (op[0] === 's') discount(o, Number(op.slice(1)))
      else o.special = 0
      return `${price(o)} ${o.demand} ${soldOut(o) ? 1 : 0}`
    })
    assert.deepEqual(got, out[0].split(',').filter(Boolean), name)
  }
})

const KINDS: GossipKind[] = ['major_negative', 'minor_negative', 'minor_positive', 'major_positive', 'trading']
test('名声：听说、过一天、忘掉', () => {
  for (const [name, { in: [ops], out }] of Object.entries(F.gossip)) {
    const g = new Gossip()
    const got = ops.split(',').map((op) => {
      const [k, n] = op.slice(1).split(':').map(Number)
      if (op[0] === 'a') g.add('w', KINDS[k], n)
      else if (op[0] === 'd') g.decay()
      else g.drop('w', KINDS[k])
      return `${g.reputation('w')} ${g.reputation('w', (x) => x === 'trading')}`
    })
    assert.deepEqual(got, out[0].split(',').filter(Boolean), name)
  }
})

test('每个群系的人是哪里人', () => {
  const list = F.types.all.out[0].split(';').filter(Boolean).map((l) => l.split(' '))
  assert.equal(list.length, 65)
  for (const [b, t] of list) assert.equal(typeOfBiome(b), t.replace('minecraft:', ''), b)
})

test('一天的安排：大人、小孩每一刻该干什么', () => {
  const short = (p: string) => p.replace('minecraft:', '')
  const [grid, edge] = [[] as string[][], [] as string[][]]
  for (const l of F.plan.all.out[0].split(';').filter(Boolean).map((x) => x.split(' '))) (l.length === 2 ? grid : edge).push(l)
  assert.equal(grid.length, 96)
  grid.forEach(([a, b], i) => assert.deepEqual([plan(i * 250, false), plan(i * 250, true)], [short(a), short(b)], String(i * 250)))
  for (const [t, a, b] of edge) assert.deepEqual([plan(Number(t), false), plan(Number(t) + 24000 * 7, true)], [short(a), short(b)], t)
})

test('铺子：几天里不停地买、补货，抢手程度和价钱和原版一样', () => {
  for (const [name, { in: [job, seed, ops], out }] of Object.entries(F.shop)) {
    const r = new LegacyRandomSource(BigInt(seed))
    const s = new Shop()
    const who = { type: 'plains' as const }
    s.list(`minecraft:${job}`, 1, who, r)
    for (const lv of [2, 3]) s.stock(`minecraft:${job}`, lv, who, r)
    let [now, day] = [0, 0]
    const got = ops.split(',').map((op) => {
      const [a, b] = op.slice(1).split(':').map(Number)
      if (op[0] === 't') [now, day] = [a, b]
      else if (op[0] === 'u') s.offers![a % s.offers!.length].uses++
      else if (op[0] === 'w') s.wants(now, day) && s.restock(now)
      else if (op[0] === 'n') s.greet(a, null)
      else s.farewell()
      return s.offers!.map((o) => `${o.uses}/${o.demand}/${price(o)} `).join('')
    })
    assert.deepEqual(got, out[0].split(',').filter(Boolean), name)
  }
})

test('按形状挡光：每个状态的六个面和原版一样（楼梯铺的屋顶不漏光）', () => {
  const want = new Map(F.faces.all.out[0].split(';').filter(Boolean).map((l) => {
    const [, n, props, mask] = /^Block\{(.+?)\}(\[.*\])? (\w+)$/.exec(l)!
    return [parseState(n + (props ?? ''))!, mask]
  }))
  assert.ok(want.size > 5000)
  for (let s = 0; s < STATE_COUNT; s++) {
    if (/^minecraft:snow$/.test(NAME_BY_STATE[s]) && propOf(s, 'layers') === '8') continue // 满格的雪本来就不透光
    const got = Array.from({ length: 6 }, (_, d) => ((FACES[s] >>> (d * 4)) & 15).toString(16)).join('')
    assert.equal(got, want.get(s) ?? '000000', fullStateName(s))
  }
})

// ---------------------------------------------------------------- 村庄本身

const WORLD = process.env.WORLD ?? '20270401'
const vanilla = vanillaPack()
const world = (() => {
  let src: ReturnType<typeof chunkSource> | undefined
  return () => {
    if (src) return src
    const wg = new Worldgen([builtinPack(), vanilla!])
    wg.setSeed(WORLD)
    return (src = chunkSource(wg, 'minecraft:overworld', wg.getSettings('minecraft:overworld')))
  }
})()
const skip = vanilla ? false : '没有原版数据包'

test('村庄在哪、每一块零件在哪、朝哪、和谁接着：和原版一样', { skip }, () => {
  let n = 0
  for (const [name, { out }] of Object.entries(F.lay)) {
    const [cx, cz] = out[0].split(',').map(Number)
    const s = world().structures.startAt(cx, cz)
    assert.equal(s ? s.id.replace('minecraft:', '') : '-', out[1], `${name} ${out[0]}`)
    if (!s) continue
    n++
    const got = (s.pieces as JigsawPiece[]).map((p) => {
      const e = p.element as { feature?: string; template?: { id: string } }
      return [e.feature ? 'feature' : e.template!.id.replace('minecraft:', ''), p.x, p.y, p.z, p.rot, p.box.x0, p.box.y0, p.box.z0, p.box.x1, p.box.y1, p.box.z1, p.delta, ...p.junctions.map((j) => `${j.x}:${j.y}:${j.z}`)].join()
    })
    assert.deepEqual(got, out[2].split(';').filter(Boolean), `${name} ${s.id}`)
  }
  assert.ok(n > 20, String(n))
})

test('村庄盖好以后的每一格、箱子、村民和傀儡：和原版一样（树长在谁前面除外）', { skip }, () => {
  // 树和花草：原版相邻区块谁先长不固定，所以只看“是不是植物”；树底下的土也会跟着变
  const PLANT = /leaves|_log|^(air|cave_air|vine|cocoa|snow|dead_bush|\w*(grass|fern|flower|tulip|mushroom|bush|bluet|daisy|orchid|allium|poppy|dandelion|lilac|peony|cornflower|sugar_cane|bamboo|petals|berr\w*))\b(?!_block)/
  const kind = (s: string) => (PLANT.test(s) ? '植物' : /^(dirt|grass_block)/.test(s) ? '土' : s)
  const src = world()
  for (const [name, { in: at, out }] of Object.entries(F.real)) {
    const [cx, cz, y0, y1] = at.map(Number)
    const nine: Uint16Array[] = []
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) nine.push(src.withDecorations(cx + dx, cz + dz))
    settleLeaves(nine, 384)
    settleFences(nine, 384)
    const bad: string[] = []
    let i = 0
    for (const e of inflateSync(Buffer.from(out[0], 'base64')).toString().split(';').filter(Boolean)) {
      const [want, n] = [e.slice(0, e.lastIndexOf('*')), +e.slice(e.lastIndexOf('*') + 1)]
      for (const end = i + n; i < end; i++) {
        const got = fullStateName(nine[4][(y0 + 64) * 256 + i]).replace('minecraft:', '')
        if (kind(got) !== kind(want)) bad.push(`${cx * 16 + (i & 15)},${y0 + (i >> 8)},${cz * 16 + ((i >> 4) & 15)} ${got} → ${want}`)
      }
    }
    assert.deepEqual(bad, [], `${name} ${cx},${cz}`)
    const chests = src.blockEntities(cx, cz, nine[4]).flatMap(([x, y, z, b]) => (b.kind === 'chest' && y >= y0 && y <= y1 ? [`${x},${y},${z},${b.loot?.table.replace('minecraft:', '')},${b.loot?.seed}`] : []))
    assert.deepEqual(chests.sort(), out[1].split(';').filter((e) => e && !/null/.test(e)).sort(), `${name} 箱子`)
    const cell = (t: string, x: number, y: number, z: number) => `${t.replace('minecraft:', '')} ${Math.floor(x)} ${Math.floor(y)} ${Math.floor(z)}`
    const mobs = src.madeMobs(cx, cz).map((m) => cell(m.type, m.x, m.y, m.z))
    // 正好在整数坐标上的是地形自己长出来的牛羊，不归村庄管（骆驼是村庄放的，也在整数上）；这个区块外面的（量的时候边上多算了一点）不看
    const want = out[2].split(';').filter(Boolean).map((l) => l.split(',')).filter(([t, x, , z]) => Math.floor(+x) >> 4 === cx && Math.floor(+z) >> 4 === cz && !(+x % 1 === 0 && +z % 1 === 0 && t !== 'camel'))
    assert.deepEqual(mobs.sort(), want.map(([t, x, y, z]) => cell(t, +x, +y, +z)).sort(), `${name} 生物`)
  }
})

test('公开版自己盖的村庄（demo:village）：/locate #village 找得到，/place 盖得出来，每座都有钟、床、工作方块和村民', () => {
  const wg = new Worldgen([builtinPack()])
  wg.setSeed('42')
  const s = chunkSource(wg, 'demo:overworld_lite', wg.getSettings('demo:overworld_lite')).structures
  assert.deepEqual(s.nearest(0, 0, '#minecraft:village'), { id: 'demo:village', x: 96, z: 48 })
  for (const x of [400, 4000, -3000, 9000]) {
    const b = s.buildAt('structure', 'demo:village', x, 0, 400)!
    const n: Record<string, number> = {}
    for (let i = 3; i < b.cells.length; i += 4) {
      const name = NAME_BY_STATE[b.cells[i]].replace('minecraft:', '')
      const what = /_bed$/.test(name) ? 'bed' : name
      n[what] = (n[what] ?? 0) + 1
    }
    const folk = b.mobs.filter((m) => m.type === 'minecraft:villager').length
    assert.ok(n.bell === 1 && n.bed >= 4 && n.dirt_path > 40, `${x} ${JSON.stringify(n)}`)
    assert.ok(folk >= 3 && b.mobs.some((m) => m.type === 'minecraft:iron_golem'), `${x} 村民 ${folk}`)
    assert.equal(b.mobs.filter((m) => m.type === 'minecraft:camel').length, 1, 'v50：每座一只骆驼')
    // 贴着地面盖：最低最高差得不多
    const ys = Array.from(b.cells).filter((_, i) => i % 4 === 1)
    assert.ok(Math.min(...ys.slice(0, 2000)) > 50 && Math.max(...ys.slice(0, 2000)) < 140)
  }
})
