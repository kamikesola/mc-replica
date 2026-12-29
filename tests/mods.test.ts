/**
 * v14：mod。用 mods/rubies（示例 mod）启动：和浏览器一样先 setMods()，再加载游戏模块
 * （node:test 每个测试文件是单独的进程，所以这里加载的 mod 不会影响别的测试）。
 *
 *   注册：方块、状态、碰撞箱、破坏时间、光照、爆炸抗性、纹理、物品、名字、标签、工具
 *   数据：合成、烧炼配方，战利品表
 *   世界生成：红宝石矿石按 biome_modifier 加进主世界群系；原版的地物一格都不变（子进程分别带 / 不带 mod 生成，逐格比较）
 *   存档：按名字存，读回来还是同一个方块
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { setMods, type ModPackage } from '../src/mod/content'
import { loadModFromDisk } from './loadMods'
import { repoPath, vanillaPack } from './loadDatapack'

const rubies = loadModFromDisk('rubies')
setMods([rubies])

const blocks = await import('../src/terrain/blocks')
const { BLOCK_BY_NAME, BLOCK_OF, NAME_BY_BLOCK, BlockType, COLLISION, FACE_TEXTURES, HARDNESS, NEEDS_TOOL, SOLID, STATE_COUNT, fullStateName, parseState } = blocks
const { LIGHT_BLOCK, LIGHT_EMISSION } = await import('../src/terrain/light/LightEngine')
const { RESISTANCE } = await import('../src/entity/explosion')
const { TEXTURE_LAYER, TINT_BY_LAYER, CUTOUT, paintAll, TEX } = await import('../src/terrain/textures/painters')
const { blockOfItem, isItem, itemName, itemOfBlock, maxStack } = await import('../src/items/items')
const { inTag } = await import('../src/terrain/worldgen/feature/tags')
const { isCorrectTool, miningSpeed } = await import('../src/items/tools')
const { recipeBook } = await import('../src/items/recipes')
const { cookingRecipe } = await import('../src/items/smelting')
const { LootTables } = await import('../src/items/loot')
const content = await import('../src/mod/content')
const { applyBiomeModifiers, biomeMatches } = await import('../src/terrain/worldgen/feature/biomeModifier')

const ORE = BLOCK_BY_NAME['rubies:ruby_ore']
const DEEP = BLOCK_BY_NAME['rubies:deepslate_ruby_ore']
const RUBY_BLOCK = BLOCK_BY_NAME['rubies:ruby_block']
const LAMP = BLOCK_BY_NAME['rubies:ruby_lamp']

test('mod 的方块接在原版后面注册：名字 ↔ 编号，原版的编号不变', () => {
  for (const b of [ORE, DEEP, RUBY_BLOCK, LAMP]) assert.ok(b !== undefined && b > BLOCK_BY_NAME['minecraft:stone'])
  assert.ok(Math.min(ORE, DEEP, RUBY_BLOCK, LAMP) > Math.max(...Object.entries(BLOCK_BY_NAME).filter(([n]) => n.startsWith('minecraft:')).map(([, b]) => b)))
  assert.equal(NAME_BY_BLOCK[ORE], 'rubies:ruby_ore')
  assert.equal(BlockType.stone, 1) // 手写的原版编号还是原来的
  assert.equal(BLOCK_BY_NAME['minecraft:stone'], BlockType.stone)
  // 默认状态就是方块编号；状态名来回转
  assert.equal(BLOCK_OF[ORE], ORE)
  assert.equal(fullStateName(ORE), 'rubies:ruby_ore')
  assert.equal(parseState('rubies:ruby_lamp'), LAMP)
  assert.equal(parseState('minecraft:oak_log[axis=x]') !== undefined, true)
  assert.equal(fullStateName(parseState('minecraft:oak_log[axis=x]')!), 'minecraft:oak_log[axis=x]')
  assert.ok(LAMP < STATE_COUNT)
})

test('方块的属性：实心、碰撞箱、破坏时间、要工具、光照、爆炸抗性', () => {
  assert.equal(SOLID[ORE], 1)
  assert.equal(COLLISION[ORE], 1)
  assert.equal(HARDNESS[ORE], 3)
  assert.equal(HARDNESS[DEEP], 4.5)
  assert.equal(HARDNESS[LAMP], Math.fround(0.3)) // 原版 destroyTime 也是 float
  assert.equal(NEEDS_TOOL[ORE], 1)
  assert.equal(NEEDS_TOOL[LAMP], 0)
  assert.equal(LIGHT_EMISSION[LAMP], 15)
  assert.equal(LIGHT_EMISSION[ORE], 0)
  assert.equal(LIGHT_BLOCK[ORE], 15)
  assert.equal(RESISTANCE[ORE], 3)
  assert.equal(RESISTANCE[RUBY_BLOCK], 6)
})

test('纹理：像素画画在底图上（底图和原来的石头纹理一模一样），六个面都是它；红宝石有透明像素，按镂空画', () => {
  const layer = TEXTURE_LAYER['rubies:ruby_ore' as never]
  assert.ok(layer > 0)
  for (let f = 0; f < 6; f++) assert.equal(FACE_TEXTURES[ORE * 6 + f], layer)
  const px = paintAll()
  const at = (l: number, x: number, y: number) => [...px.subarray((l * TEX * TEX + y * TEX + x) * 4, (l * TEX * TEX + y * TEX + x) * 4 + 4)]
  const tex = rubies.manifest.textures!['rubies:ruby_ore'] as { palette: Record<string, string>; rows: string[] }
  const stone = TEXTURE_LAYER.stone
  let kept = 0
  let painted = 0
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const ch = tex.rows[y][x]
      if (tex.palette[ch]) {
        const n = parseInt(tex.palette[ch].slice(1), 16)
        assert.deepEqual(at(layer, x, y), [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255])
        painted++
      } else {
        assert.deepEqual(at(layer, x, y), at(stone, x, y))
        kept++
      }
    }
  assert.ok(kept > 100 && painted > 20)
  assert.equal(TINT_BY_LAYER[layer] & CUTOUT, 0)
  assert.equal(TINT_BY_LAYER[TEXTURE_LAYER['rubies:ruby' as never]] & CUTOUT, CUTOUT)
  assert.equal(at(TEXTURE_LAYER['rubies:ruby' as never], 0, 0)[3], 0)
})

test('物品：方块物品自动注册，物品 ↔ 方块，名字用 mod 写的', () => {
  for (const id of ['rubies:ruby', 'rubies:ruby_ore', 'rubies:deepslate_ruby_ore', 'rubies:ruby_block', 'rubies:ruby_lamp']) assert.ok(isItem(id), id)
  assert.equal(maxStack('rubies:ruby'), 64)
  assert.equal(blockOfItem('rubies:ruby_block'), RUBY_BLOCK)
  assert.equal(blockOfItem('rubies:ruby'), undefined)
  assert.equal(itemOfBlock(LAMP), 'rubies:ruby_lamp')
  assert.equal(itemName('rubies:ruby'), '红宝石')
  assert.equal(itemName('rubies:deepslate_ruby_ore'), '深层红宝石矿石')
  assert.equal(itemName('minecraft:oak_planks'), 'Oak Planks')
  // 原版的物品不受影响
  assert.equal(blockOfItem('minecraft:redstone'), BLOCK_BY_NAME['minecraft:redstone_wire'])
})

test('标签和工具：用镐挖，矿石要铁镐（needs_iron_tool 传给了 incorrect_for_stone_tool 等）', () => {
  assert.ok(inTag('rubies:ruby_ore', 'minecraft:mineable/pickaxe'))
  assert.ok(inTag('rubies:ruby_lamp', '#minecraft:mineable/pickaxe'))
  assert.ok(inTag('rubies:ruby_ore', 'minecraft:needs_iron_tool'))
  assert.ok(inTag('minecraft:diamond_ore', 'minecraft:mineable/pickaxe')) // 原版的还在
  assert.ok(!isCorrectTool('minecraft:stone_pickaxe', ORE))
  assert.ok(!isCorrectTool('minecraft:wooden_pickaxe', ORE))
  assert.ok(!isCorrectTool('minecraft:golden_pickaxe', DEEP))
  assert.ok(isCorrectTool('minecraft:iron_pickaxe', ORE))
  assert.ok(isCorrectTool('minecraft:diamond_pickaxe', DEEP))
  assert.equal(miningSpeed('minecraft:iron_pickaxe', ORE), 6)
  assert.equal(miningSpeed('minecraft:iron_shovel', ORE), 1)
  assert.ok(isCorrectTool('minecraft:wooden_pickaxe', LAMP))
})

test('配方：9 个红宝石 → 红宝石块 → 9 个红宝石；红宝石灯；熔炉、高炉把矿石烧成红宝石', () => {
  const R = { item: 'rubies:ruby', count: 1 }
  assert.deepEqual(recipeBook.find(Array(9).fill(R), 3)?.result, { item: 'rubies:ruby_block', count: 1 })
  assert.deepEqual(recipeBook.find([{ item: 'rubies:ruby_block', count: 1 }, null, null, null], 2)?.result, { item: 'rubies:ruby', count: 9 })
  const G = { item: 'minecraft:glowstone', count: 1 }
  assert.deepEqual(recipeBook.find([null, R, null, R, G, R, null, R, null], 3)?.result, { item: 'rubies:ruby_lamp', count: 1 })
  assert.equal(recipeBook.find([R, R, null, null], 2), null)
  assert.deepEqual(cookingRecipe('smelting', 'rubies:ruby_ore'), { id: 'rubies:ruby_from_smelting_ruby_ore', result: 'rubies:ruby', count: 1, time: 200, experience: 1 })
  assert.equal(cookingRecipe('blasting', 'rubies:deepslate_ruby_ore')?.time, 100)
  assert.equal(cookingRecipe('smoking', 'rubies:ruby_ore'), null)
  // 原版的配方还在
  assert.equal(recipeBook.find([{ item: 'minecraft:oak_log', count: 1 }, null, null, null], 2)?.result.item, 'minecraft:oak_planks')
})

test('战利品表：矿石掉红宝石（没有精准采集），块和灯掉自己；表名是 <命名空间>:blocks/<名字>', () => {
  assert.equal(content.blockLootTable('rubies:ruby_ore'), 'rubies:blocks/ruby_ore')
  assert.equal(content.blockLootTable('minecraft:stone'), 'minecraft:blocks/stone')
  const tables = new Map(content.modData('loot_table') as [string, Record<string, unknown>][])
  assert.deepEqual([...tables.keys()], ['rubies:blocks/deepslate_ruby_ore', 'rubies:blocks/ruby_block', 'rubies:blocks/ruby_lamp', 'rubies:blocks/ruby_ore', 'rubies:chests/shrine'])
  const loot = new LootTables(tables)
  assert.deepEqual(loot.blockDrops(ORE, 'minecraft:iron_pickaxe'), [{ item: 'rubies:ruby', count: 1 }])
  assert.deepEqual(loot.blockDrops(DEEP, 'minecraft:diamond_pickaxe'), [{ item: 'rubies:ruby', count: 1 }])
  assert.deepEqual(loot.blockDrops(LAMP), [{ item: 'rubies:ruby_lamp', count: 1 }])
  assert.equal(loot.blockDrops(BlockType.stone), null) // 没有表：照旧掉方块自己（Control 里处理）
})

test('群系修改器：按维度挑群系，加在那个阶段的最后，原来的列表不动', () => {
  const lists = [['minecraft:a'], [], [], [], [], [], ['minecraft:ore_coal', 'minecraft:ore_iron'], ['minecraft:x']]
  const m = [{ type: 'add_features', biomes: '#minecraft:is_overworld', features: ['rubies:ore_ruby'], step: 'underground_ores' }]
  const out = applyBiomeModifiers('minecraft:plains', lists, m, 'minecraft:overworld')
  assert.deepEqual(out[6], ['minecraft:ore_coal', 'minecraft:ore_iron', 'rubies:ore_ruby'])
  assert.deepEqual(lists[6], ['minecraft:ore_coal', 'minecraft:ore_iron'])
  assert.equal(applyBiomeModifiers('minecraft:nether_wastes', lists, m, 'minecraft:nether'), lists)
  // 列表不够长时补上空的阶段
  assert.deepEqual(applyBiomeModifiers('minecraft:x', [], [{ ...m[0], step: 'top_layer_modification' }], 'minecraft:overworld').length, 11)
  assert.ok(biomeMatches('*', 'minecraft:the_end', 'minecraft:end'))
  assert.ok(biomeMatches(['minecraft:plains', 'desert'], 'minecraft:desert', 'minecraft:overworld'))
  assert.ok(biomeMatches('#minecraft:is_end', 'minecraft:the_end', 'minecraft:end'))
  assert.ok(!biomeMatches('#minecraft:is_overworld', 'minecraft:the_end', 'minecraft:end'))
  assert.throws(() => applyBiomeModifiers('minecraft:plains', lists, [{ ...m[0], step: 'nope' }], 'minecraft:overworld'), /生成阶段/)
})

test('mod.json 检查：id、命名空间、纹理大小；游戏模块加载以后再 setMods 会报错', () => {
  assert.throws(() => setMods([]), /之前调用/)
  const m = (extra: Partial<ModPackage['manifest']>) => ({ id: 'x', name: 'x', version: '1', ...extra })
  assert.doesNotThrow(() => content.validateMod(rubies.manifest))
  assert.throws(() => content.validateMod(m({ id: 'Bad-Id' })), /小写字母/)
  assert.throws(() => content.validateMod(m({ id: 'minecraft' })), /不能是 minecraft/)
  assert.throws(() => content.validateMod(m({ blocks: [{ id: 'stone', textures: 'stone' }] })), /命名空间/)
  assert.throws(() => content.validateMod(m({ blocks: [{ id: 'y:stone', textures: 'stone' }] })), /自己命名空间/)
  assert.throws(() => content.validateMod(m({ textures: { 'x:t': { palette: {}, rows: ['....'] } } })), /16 行/)
})

// ---------------------------------------------------------------- 世界生成（子进程）

const vanilla = vanillaPack()
const gen = (mods: string, chunks: string[]) => {
  // 子进程用和这个测试一样的 tsx 加载器（tsx --test 启动时带的参数）
  const loader = process.execArgv.filter((a) => !a.startsWith('--test'))
  const out = execFileSync(process.execPath, [...loader, repoPath('tests/helpers/genChunks.ts'), mods, ...chunks], { encoding: 'utf8', maxBuffer: 1 << 28 })
  const json = JSON.parse(out) as Record<string, { palette: string[]; cells: number[] }>
  return Object.fromEntries(Object.entries(json).map(([k, v]) => [k, v.cells.map((i) => v.palette[i])]))
}

test('世界生成：红宝石矿石在主世界地下生成；原版的地物顺序不变（mod 的地物一格都不放时，和不装 mod 逐格相同）', { skip: vanilla ? false : '没有 datapacks/vanilla，跳过', timeout: 600_000 }, () => {
  const chunks = ['0,0', '3,-2']
  const none = gen('-', chunks)
  const noop = gen('rubies!noop', chunks)
  const real = gen('rubies', chunks)
  for (const c of chunks) {
    assert.deepEqual(noop[c], none[c], `区块 ${c}：mod 的地物不放东西时应该和原版一模一样`)
    const rubiesHere = real[c].filter((n) => n.startsWith('rubies:')).length
    assert.ok(rubiesHere > 5, `区块 ${c} 只有 ${rubiesHere} 格红宝石矿石`)
  }
  // 区块 0,0：矿石之后的地物没碰到这些格子，只差在红宝石矿石上，而且只替换了石头类（stone_ore_replaceables / deepslate_ore_replaceables）。
  // 区块 3,-2 是繁茂洞穴：后面的苔藓、黏土地物只认石头类，红宝石矿石占了位置，它们放的地方跟着变了（原版装别的矿石 mod 也一样）
  const c = '0,0'
  const diff = real[c].flatMap((n, i) => (n === none[c][i] ? [] : [[none[c][i], n]]))
  assert.ok(diff.length > 0)
  for (const [was, now] of diff) {
    if (now === 'rubies:ruby_ore') assert.match(was, /^minecraft:(stone|granite|diorite|andesite)$/)
    else {
      assert.equal(now, 'rubies:deepslate_ruby_ore')
      assert.match(was, /^minecraft:(deepslate|tuff)/)
    }
  }
})

test('存档按名字存：mod 方块存成 rubies:ruby_ore，读回来是同一个状态；没装这个 mod 的游戏读到的是不认识的名字', () => {
  assert.equal(parseState(fullStateName(DEEP)), DEEP)
  assert.equal(parseState('othermod:thing'), undefined)
})

test('v19：mod 的附魔：和原版同样的 JSON，名字、能附什么、互斥、效果都认；不进附魔台，原版的结果不变', async () => {
  const E = await import('../src/items/enchant')
  const e = E.ENCHANTMENTS.get('rubies:insight')!
  assert.equal(E.enchantName('rubies:insight', 3), '洞察 III')
  assert.ok(e.supported.has('minecraft:iron_pickaxe') && !e.supported.has('minecraft:bow'))
  assert.ok(!E.compatible(e, E.ENCHANTMENTS.get('minecraft:silk_touch')!))
  assert.ok(E.compatible(e, E.ENCHANTMENTS.get('minecraft:fortune')!))
  const pick = (l: number) => ({ item: 'minecraft:iron_pickaxe', count: 1, ench: { 'rubies:insight': l } })
  assert.deepEqual([1, 2, 3].map((l) => E.enchantBlockXp(pick(l), 5)), [10, 15, 20])
  const { LegacyRandomSource } = await import('../src/terrain/worldgen/random/LegacyRandomSource')
  const r = new LegacyRandomSource(0n)
  for (let seed = 0; seed < 300; seed++) for (const o of E.tableOptions(r, seed, { item: 'minecraft:book', count: 1 }, 15)) assert.ok(!o.result.some(([id]) => id.startsWith('rubies:')))
})

test('mod 方块发红石信号、给比较器读（v23）：写数字，或者拿一个属性当强度', async () => {
  const { validateMod } = await import('../src/mod/content')
  const block = (extra: object) => ({ id: 'foo', name: 'foo', version: '1', blocks: [{ id: 'foo:bar', textures: 'stone', ...extra }] })
  validateMod(block({ redstone: 15 }))
  validateMod(block({ redstone: 'power', properties: { power: ['0', '7'] } }))
  assert.throws(() => validateMod(block({ redstone: 16 })), /0 到 15/)
  assert.throws(() => validateMod(block({ comparator: 'level' })), /属性名/)
  const { signalOf, isSignalSource, analogOf } = await import('../src/terrain/redstone')
  const w = { get: () => 0 }
  // 示例 mod：红宝石块往四面发 7
  assert.equal(signalOf({ get: () => 0 }, 0, 0, 0, RUBY_BLOCK, 1), 7)
  assert.equal(isSignalSource(RUBY_BLOCK), true)
  // 红宝石灯不发
  assert.equal(signalOf(w, 0, 0, 0, LAMP, 1), 0)
  assert.equal(isSignalSource(LAMP), false)
  assert.equal(analogOf(LAMP), null)
})

test('mod 方块和活塞（v24）：push 说推不推得动，sticky 带着旁边的一起走', async () => {
  const { validateMod } = await import('../src/mod/content')
  const block = (extra: object) => ({ id: 'foo', name: 'foo', version: '1', blocks: [{ id: 'foo:bar', textures: 'stone', ...extra }] })
  validateMod(block({ push: 'never', sticky: 'slime' }))
  assert.throws(() => validateMod(block({ push: 'maybe' })), /push/)
  assert.throws(() => validateMod(block({ sticky: 'glue' })), /sticky/)
  const { Push, pushReaction, resolvePush } = await import('../src/terrain/piston')
  // 示例 mod：红宝石灯能推不能拉；红宝石块像蜂蜜块，和粘液块不粘
  assert.equal(pushReaction(LAMP), Push.pushOnly)
  assert.equal(pushReaction(ORE), Push.normal)
  const S = (n: string) => BLOCK_BY_NAME[`minecraft:${n}`]
  const cells = new Map([['1,5,0', RUBY_BLOCK], ['1,6,0', S('stone')], ['1,4,0', S('slime_block')], ['1,5,1', LAMP]])
  const r = resolvePush({ get: (x, y, z) => cells.get(`${x},${y},${z}`) ?? 0 }, [0, 5, 0], 5, true)!
  assert.deepEqual(r.push.map(String).sort(), ['1,5,0', '1,6,0'])
})

test('mod 药水和酿造配方（v26）：酿得出来、叫得出名字、写错了报得清楚', async () => {
  const { brew, isIngredient, POTIONS, potionColor, potionEffects, potionStack } = await import('../src/items/potions')
  const { stackName } = await import('../src/items/items')
  const awkward = potionStack('minecraft:potion', 'awkward')
  assert.equal(isIngredient('rubies:ruby'), true)
  const courage = brew(awkward, 'rubies:ruby')!
  assert.deepEqual(courage, { item: 'minecraft:potion', count: 1, potion: 'rubies:courage' })
  assert.deepEqual(potionEffects(courage), [['strength', 0, 1800], ['resistance', 0, 1800]])
  assert.equal(potionColor(courage), 0xe0304a)
  // 三种瓶子、火药、龙息都管用
  const thrown = brew(courage, 'minecraft:gunpowder')!
  assert.deepEqual([courage, thrown, brew(thrown, 'minecraft:dragon_breath')!, potionStack('minecraft:tipped_arrow', 'rubies:courage')].map(stackName), ['勇气药水', '喷溅型勇气药水', '滞留型勇气药水', '勇气药水之箭'])
  assert.equal(brew(thrown, 'minecraft:glowstone_dust')!.potion, 'rubies:strong_courage')
  assert.equal(brew(potionStack('minecraft:potion', 'water'), 'rubies:ruby'), null)
  assert.equal(POTIONS.size, 48)
  const { validateMod } = await import('../src/mod/content')
  const potion = (extra: object) => ({ id: 'foo', name: 'foo', version: '1', potions: [{ id: 'foo:p', effects: [{ id: 'speed' }], ...extra }] })
  validateMod(potion({ color: '#00ff00' }))
  validateMod(potion({ effects: [] }))
  assert.throws(() => validateMod(potion({ id: 'minecraft:p' })), /自己命名空间/)
  assert.throws(() => validateMod(potion({ color: 'red' })), /#rrggbb/)
  assert.throws(() => validateMod(potion({ effects: [{ id: 'speed', duration: 0 }] })), /duration/)
  assert.throws(() => validateMod(potion({ effects: [{ id: 'speed', amplifier: 300 }] })), /amplifier/)
  assert.throws(() => validateMod(potion({ effects: undefined })), /effects/)
  assert.throws(() => validateMod({ id: 'foo', name: 'foo', version: '1', brewing: [{ potion: 'awkward', ingredient: 'stone' }] } as never), /potion、ingredient、result/)
})

test('mod 的盔甲纹饰（v33）：材料、样式、模板、配方，图案画在盔甲上', async () => {
  const { TRIM_MATERIALS, TRIM_PATTERNS, trimLines, trimPalette } = await import('../src/items/trims')
  const { smithingAccepts, smithingResult } = await import('../src/items/smithing')
  const { MASK_W, trimMask, trimShades } = await import('../src/entity/trimArt')
  const { ITEM_TAGS } = await import('../src/items/recipes')
  const FACET = 'rubies:facet_armor_trim_smithing_template'
  const one = (item: string) => ({ item, count: 1 })
  assert.equal(TRIM_PATTERNS.size, 19)
  assert.equal(TRIM_MATERIALS.size, 12)
  // 标签是加进去的，原版的 11 种还在
  assert.equal(ITEM_TAGS['minecraft:trim_materials'].length, 12)
  assert.ok(smithingAccepts(0, FACET) && smithingAccepts(2, 'rubies:ruby') && !smithingAccepts(1, 'rubies:ruby'))
  // 自己的样式 × 原版的材料、原版的样式 × 自己的材料都行
  const a = smithingResult(one(FACET), one('minecraft:iron_helmet'), one('minecraft:gold_ingot'))!
  assert.deepEqual(a.trim, { pattern: 'rubies:facet', material: 'minecraft:gold' })
  const b = smithingResult(one('minecraft:rib_armor_trim_smithing_template'), a, one('rubies:ruby'))!
  assert.deepEqual(b.trim, { pattern: 'minecraft:rib', material: 'rubies:ruby' })
  assert.deepEqual(trimLines({ pattern: 'rubies:facet', material: 'rubies:ruby' }), [{ text: '棱面盔甲纹饰', color: '#d8283c' }, { text: '红宝石质', color: '#d8283c' }])
  assert.deepEqual(trimPalette(b), { asset: 'ruby', color: '#d8283c', dark: false })
  assert.equal(trimShades('#d8283c', false).length, 8)
  // 字符画在胸前（20..28 × 21..32）的正中间
  const mask = trimMask('rubies:facet', false)
  const rows = [23, 24, 25, 26, 27, 28, 29].map((y) => [...mask.slice(y * MASK_W + 20, y * MASK_W + 28)].map((v) => ({ 0: '.', 1: '+', 3: '#', 6: '-' })[v]).join(''))
  assert.deepEqual(rows, ['...++...', '..+##+..', '.+#..##.', '+#....#-', '.##..#-.', '..##--..', '...--...'])
  assert.notDeepEqual(trimMask('rubies:facet', true), trimMask('minecraft:rib', true))
})

test('v37：mod 方块写了 sound 的用那种声音，没写的像石头', async () => {
  const { soundOf } = await import('../src/sound/tables')
  const { parseState } = await import('../src/terrain/blocks')
  const of = (id: string) => soundOf(parseState(id)!).break
  assert.equal(of('rubies:ruby_lamp'), 'block.glass.break')
  assert.equal(of('rubies:ruby_block'), 'block.metal.break')
  assert.equal(of('rubies:ruby_ore'), 'block.stone.break')
})

test('mod 的村民职业和买卖（v40）：工作方块认得出来，挂出来的就是写的那几条；写错的说清楚错在哪', async () => {
  const { professionAt, professionOf } = await import('../src/village/professions')
  const { readProfession, readTrade } = await import('../src/village/modTrades')
  const { newOffers, price } = await import('../src/village/trades')
  const { enchantLevel } = await import('../src/items/enchant')
  assert.equal(professionAt('rubies:ruby_lamp'), 'rubies:jeweler')
  assert.equal(professionOf('rubies:jeweler').name, '珠宝匠')
  const r = { nextInt: () => 0, nextFloat: () => 0 }
  const show = (l: number) => newOffers('rubies:jeweler', l, { type: 'plains' }, r).map((o) => `${price(o)} ${o.a.item}${o.b ? ` + ${o.b.count} ${o.b.item}` : ''} → ${o.sell.count} ${o.sell.item} ×${o.max}`)
  assert.deepEqual(show(1), ['3 rubies:ruby → 1 minecraft:emerald ×16', '2 minecraft:emerald → 1 minecraft:gold_ingot ×12'])
  assert.deepEqual(show(5), ['24 minecraft:emerald + 2 rubies:ruby → 1 minecraft:diamond_pickaxe ×3'])
  const pick = newOffers('rubies:jeweler', 5, { type: 'plains' }, r)[0].sell
  assert.equal(enchantLevel(pick, 'minecraft:fortune'), 2)
  assert.throws(() => readProfession('x:y', { station: 'minecraft:lectern' }), /已经是别的职业/)
  assert.throws(() => readProfession('x:y', { name: 'y' }), /station/)
  assert.throws(() => readProfession('x:y', { station: 'minecraft:stone', color: 'red' }), /#rrggbb/)
  const ok = { profession: 'minecraft:mason', want: { id: 'minecraft:emerald' }, give: { id: 'minecraft:stone' } }
  assert.throws(() => readTrade({ ...ok, profession: 'x:y' }), /没有 x:y 这种职业/)
  assert.throws(() => readTrade({ ...ok, level: 6 }), /level 要是 1–5/)
  assert.throws(() => readTrade({ ...ok, give: { id: 'x:y' } }), /give 没有 x:y/)
  assert.throws(() => readTrade({ ...ok, give: { id: 'minecraft:stone', enchantments: { 'x:z': 1 } } }), /x:z 这种附魔/)
})

test('mod 的信标（v41）：红宝石块能垫、红宝石能付，2 层多一种效果；写错的说清楚错在哪', async () => {
  const { isBase, isPayment, readEffect, TIERS } = await import('../src/beacon/beacon')
  assert.ok(isBase('rubies:ruby_block') && isBase('minecraft:iron_block') && !isBase('rubies:ruby_ore'))
  assert.ok(isPayment('rubies:ruby') && isPayment('minecraft:iron_ingot') && !isPayment('minecraft:stick'))
  assert.deepEqual(TIERS[1], ['resistance', 'jump_boost', 'night_vision'])
  assert.throws(() => readEffect({ effect: 'x:y', level: 1 }), /药水效果/)
  assert.throws(() => readEffect({ effect: 'speed', level: 5 }), /1–4/)
})
