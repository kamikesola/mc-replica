/**
 * v12：盔甲和弓。
 *
 * 和原版服务端对照（tools/vanilla/make-armor-fixture.py）：19 种 盔甲 × 伤害类型 × 伤害，剩下的生命值一样（float）。
 * 和原版字节码对过：玩家的盔甲每次掉 max(1, floor(伤害 / 4)) 点耐久（LivingEntity.doHurtEquipment）。
 * 其余：背包的盔甲格、右键穿上、存档；弓的力度；玩家射的箭（暴击、被玩家打死、能捡）。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { collisionBoxes } from '../src/control/shapes'
import { Arrow } from '../src/entity/arrow'
import { Monster, mobTarget } from '../src/entity/monster'
import { ARMOR, armorSlotOf, armorStats, damageAfterArmor, hurtArmor } from '../src/items/armor'
import { bowFov, bowPower } from '../src/items/bow'
import { Inventory } from '../src/items/inventory'
import { Vitals } from '../src/player/vitals'
import { parseState } from '../src/terrain/blocks'
import { repoPath } from './loadDatapack'

interface Case {
  armor: (string | null)[]
  type: string
  amount: number
  health: number
  durability: number[]
}
const FIX = JSON.parse(readFileSync(repoPath('tests/fixtures/armor12.json'), 'utf8')) as Case[]

test('原版数据：34 种能穿的东西；铁甲一套 15 点护甲、钻石 20 点 + 8 韧性、下界合金 20 点 + 12 韧性 + 0.4 击退抗性', () => {
  assert.equal(ARMOR.size, 34)
  const set = (m: string) => ['boots', 'leggings', 'chestplate', 'helmet'].map((p) => ({ item: `minecraft:${m}_${p}`, count: 1 }))
  assert.deepEqual(armorStats(set('iron')), { armor: 15, toughness: 0, knockbackResistance: 0 })
  assert.deepEqual(armorStats(set('diamond')), { armor: 20, toughness: 8, knockbackResistance: 0 })
  const n = armorStats(set('netherite'))
  assert.deepEqual([n.armor, n.toughness, Math.fround(n.knockbackResistance)], [20, 12, Math.fround(0.4000000059604645)])
  assert.deepEqual([armorSlotOf('minecraft:iron_helmet'), armorSlotOf('minecraft:carved_pumpkin'), armorSlotOf('minecraft:elytra'), armorSlotOf('minecraft:stone')], [3, 3, 2, -1])
})

test('减伤和原版服务端一样：19 种 盔甲 × 伤害类型（普通、箭、岩浆、爆炸、摔落、饿死）× 伤害', () => {
  for (const c of FIX) {
    const v = new Vitals()
    v.isPlayer = false
    v.maxHealth = 200
    v.health = 200
    const st = armorStats(c.armor.map((a) => (a ? { item: a, count: 1 } : null)))
    v.armor = st.armor
    v.toughness = st.toughness
    v.hurt(c.type, c.amount)
    assert.equal(v.health, Math.fround(c.health), `${c.armor.join()} ${c.type} ${c.amount}`)
  }
  assert.equal(FIX.length, 19)
})

test('盔甲掉耐久（原版 doHurtEquipment）：每件 max(1, floor(伤害 / 4))；摔落、饿死不掉；下界合金不怕火；坏了就没了', () => {
  const set = () => ['boots', 'leggings', 'chestplate', 'helmet'].map((p) => ({ item: `minecraft:iron_${p}`, count: 1 }) as { item: string; count: number; damage?: number } | null)
  const w = set()
  hurtArmor(w, 10, false)
  assert.deepEqual(w.map((s) => s!.damage), [2, 2, 2, 2])
  hurtArmor(w, 3, false)
  assert.deepEqual(w.map((s) => s!.damage), [3, 3, 3, 3])
  const nether = ['boots', 'helmet'].map((p) => ({ item: `minecraft:netherite_${p}`, count: 1 }) as { item: string; count: number; damage?: number } | null)
  hurtArmor(nether, 10, true)
  assert.deepEqual(nether.map((s) => s!.damage ?? 0), [0, 0])
  // 铁靴子 195 点耐久：差一点就坏
  const boots: ({ item: string; count: number; damage?: number } | null)[] = [{ item: 'minecraft:iron_boots', count: 1, damage: 194 }]
  assert.equal(hurtArmor(boots, 1, false), 1)
  assert.equal(boots[0], null)
  // 玩家：受伤时通过 onArmorHurt 掉耐久；摔落不调
  const v = new Vitals()
  const hits: [string, number][] = []
  v.onArmorHurt = (t, a) => void hits.push([t, a])
  v.hurt('mob_attack', 4)
  v.invulnerableTime = 0
  v.hurt('fall', 4)
  assert.deepEqual(hits, [['mob_attack', 4]])
  // 韧性：同样 20 点护甲，30 点伤害，钻石（韧性 8）挨 15，没有韧性挨 24
  assert.equal(damageAfterArmor(30, 20, 8), 15)
  assert.equal(damageAfterArmor(30, 20, 0), 24)
})

test('背包的盔甲格：只放得进对的部位、一格一件；Shift 点直接穿上 / 脱下；右键拿着穿上（和身上的交换）；存档 41 格（36 + 4 + 副手），旧存档 36 格也能读', () => {
  const inv = new Inventory()
  // 点盔甲格
  assert.deepEqual(inv.clickArmor(3, { item: 'minecraft:iron_boots', count: 1 }), { item: 'minecraft:iron_boots', count: 1 }, '靴子放不进头')
  assert.deepEqual(inv.clickArmor(3, { item: 'minecraft:iron_helmet', count: 3 }), { item: 'minecraft:iron_helmet', count: 2 })
  assert.deepEqual(inv.armor[3], { item: 'minecraft:iron_helmet', count: 1 })
  assert.deepEqual(inv.clickArmor(3, null), { item: 'minecraft:iron_helmet', count: 1 })
  // Shift
  inv.slots[10] = { item: 'minecraft:diamond_chestplate', count: 1 }
  inv.quickMove(10)
  assert.deepEqual([inv.slots[10], inv.armor[2]?.item], [null, 'minecraft:diamond_chestplate'])
  inv.quickMoveArmor(2)
  assert.deepEqual([inv.armor[2], inv.slots[9]?.item], [null, 'minecraft:diamond_chestplate'])
  // 右键
  inv.slots[0] = { item: 'minecraft:iron_leggings', count: 1 }
  assert.ok(inv.equipFromHand(0))
  assert.equal(inv.slots[0], null)
  inv.slots[0] = { item: 'minecraft:golden_leggings', count: 1 }
  assert.ok(inv.equipFromHand(0))
  assert.deepEqual([inv.armor[1]?.item, inv.slots[0]?.item], ['minecraft:golden_leggings', 'minecraft:iron_leggings'])
  assert.ok(!inv.equipFromHand(5), '空格子')
  // 存档
  const saved = inv.toJSON()
  assert.equal(saved.length, 41) // v38：最后一个是副手
  const back = new Inventory()
  back.load(saved)
  assert.deepEqual(back.armor, inv.armor)
  back.load(saved.slice(0, 36))
  assert.deepEqual(back.armor, [null, null, null, null])
})

test('弓的力度（原版 getPowerForTime）：拉不到 3 tick 射不出去；20 tick 拉满；视野最多窄 15%', () => {
  assert.ok(bowPower(2) < 0.1)
  assert.ok(bowPower(3) >= 0.1)
  assert.equal(bowPower(20), 1)
  assert.equal(bowPower(40), 1)
  assert.ok(Math.abs(bowPower(10) - Math.fround(Math.fround(0.25 + 1) / 3)) < 1e-7)
  assert.equal(bowFov(20), 0.85)
  assert.equal(bowFov(0), 1)
})

test('玩家射的箭：拉满打中怪物 6~10 点（暴击加 0..4），算“被玩家打的”（怪物还手、死了掉稀有物品）；插在地里能捡', () => {
  const z = new Monster('zombie', 5.5, 0, 0.5)
  z.vitals.maxHealth = 200
  z.vitals.health = 200
  const a = new Arrow(0.5, 1.5, 0.5, null, 2, '玩家')
  a.velocity = { x: 3, y: 0, z: 0 }
  a.crit = true
  a.fromPlayer = true
  a.pickup = 'allowed'
  let dealt = 0
  const t = mobTarget(z)
  const hurt = t.hurtByArrow.bind(t)
  const aw = {
    block: () => 0,
    shape: () => [],
    targets: () => [{ ...t, pos: z.pos, width: t.width, height: t.height, hurtByArrow: (d: number, ar: Arrow) => ((dealt = d), hurt(d, ar)) }]
  }
  for (let i = 0; i < 5 && !a.removed; i++) a.tick(aw)
  assert.ok(a.removed)
  assert.ok(dealt >= 6 && dealt <= 10, `${dealt}`)
  assert.ok(z.killedByPlayer)
  assert.ok(z.hasTarget, '僵尸还手')
  // 插在地里才能捡
  const b = new Arrow(0.5, 0.5, 0.5, null)
  b.pickup = 'allowed'
  assert.equal(b.pickable, false)
  b.velocity = { x: 0, y: -1, z: 0 }
  const stone = parseState('minecraft:stone')!
  const air = parseState('minecraft:air')!
  const ground = { block: (_x: number, y: number) => (y < 0 ? stone : air), shape: (_x: number, y: number) => collisionBoxes(y < 0 ? stone : air), targets: () => [] }
  for (let i = 0; i < 10; i++) b.tick(ground)
  assert.ok(b.inGround)
  assert.equal(b.pickable, true)
  const s = new Arrow(0.5, 0.5, 0.5, null)
  assert.equal(s.pickup, 'disallowed', '骷髅的箭捡不起来')
})
