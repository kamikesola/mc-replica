/**
 * v15：在游戏里装 mod。读 ZIP、读 PNG、一堆文件 → mod、启动时选加载哪些；
 * 最后用 ZIP 里的 mod（PNG 纹理）启动，看纹理层的像素和 PNG 一样。
 * （测试用的 ZIP、PNG 由 tests/helpers/fileFormats.ts 用 Node 的 zlib 写出来）
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readZip } from '../src/mod/zip'
import { decodePng } from '../src/mod/png'
import { packageFromFiles, slugId, stripRoot, to16 } from '../src/mod/package'
import { chooseMods } from '../src/mod/boot'
import { setMods, type ModPackage } from '../src/mod/content'
import { makePng, makeZip, rgbaPng } from './helpers/fileFormats'

const enc = new TextEncoder()
const json = (o: unknown) => enc.encode(JSON.stringify(o))

/** 16×16 的测试图：左半边红、右半边透明，左上角一个白点 */
function testImage(): Uint8Array {
  const px = new Uint8Array(16 * 16 * 4)
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4
      if (x < 8) px.set(x === 0 && y === 0 ? [255, 255, 255, 255] : [200, 20, 30, 255], i)
      else px.set([0, 0, 0, 0], i)
    }
  return px
}

test('ZIP：不压缩和 deflate 都能读，中文文件名，只解压选中的，坏文件报错', async () => {
  const zip = makeZip([
    { name: 'a.txt', data: 'hello', store: true },
    { name: 'dir/b.json', data: '{"x":1}' },
    { name: '中文/说明.txt', data: '你好' },
    { name: 'dir/', data: '', store: true }
  ])
  const all = await readZip(zip)
  assert.deepEqual([...all.keys()], ['a.txt', 'dir/b.json', '中文/说明.txt'])
  assert.equal(new TextDecoder().decode(all.get('dir/b.json')), '{"x":1}')
  assert.equal(new TextDecoder().decode(all.get('中文/说明.txt')), '你好')
  const some = await readZip(zip.buffer as ArrayBuffer, (n) => n.endsWith('.json'))
  assert.deepEqual([...some.keys()], ['dir/b.json'])
  await assert.rejects(readZip(enc.encode('not a zip at all, just some text bytes')), /不是 ZIP/)
})

test('PNG：RGBA（五种滤波）、RGB、调色板 4 位 + 透明、灰度、灰度 + 透明、16 位；隔行扫描报错', async () => {
  const px = testImage()
  const a = await decodePng(rgbaPng(16, 16, px, [0, 1, 2, 3, 4]))
  assert.equal(a.width, 16)
  assert.deepEqual(a.data, px)
  // RGB：没有透明
  const rgb = Array.from({ length: 2 }, (_, y) => Uint8Array.from([10, 20, 30, 40, 50, 60].map((v) => v + y)))
  const b = await decodePng(makePng({ width: 2, height: 2, color: 2, depth: 8, rows: rgb, filters: [4] }))
  assert.deepEqual([...b.data], [10, 20, 30, 255, 40, 50, 60, 255, 11, 21, 31, 255, 41, 51, 61, 255])
  // 调色板，4 位：一个字节两个像素；tRNS 让 0 号颜色透明
  const pal = await decodePng(makePng({ width: 3, height: 1, color: 3, depth: 4, rows: [Uint8Array.from([0x01, 0x20])], palette: [0, 0, 0, 255, 0, 0, 0, 0, 255], trns: [0] }))
  assert.deepEqual([...pal.data], [0, 0, 0, 0, 255, 0, 0, 255, 0, 0, 255, 255])
  // 灰度 8 位
  const g = await decodePng(makePng({ width: 2, height: 1, color: 0, depth: 8, rows: [Uint8Array.from([0, 128])] }))
  assert.deepEqual([...g.data], [0, 0, 0, 255, 128, 128, 128, 255])
  // 灰度 1 位：0 → 0，1 → 255
  const bw = await decodePng(makePng({ width: 3, height: 1, color: 0, depth: 1, rows: [Uint8Array.from([0b10100000])] }))
  assert.deepEqual([...bw.data].filter((_, i) => i % 4 === 0), [255, 0, 255])
  // 灰度 + 透明（类型 4）
  const ga = await decodePng(makePng({ width: 2, height: 1, color: 4, depth: 8, rows: [Uint8Array.from([50, 255, 200, 0])] }))
  assert.deepEqual([...ga.data], [50, 50, 50, 255, 200, 200, 200, 0])
  // RGBA 16 位：取高字节；用滤波 1，左边的像素是 8 个字节以前
  const deep = await decodePng(makePng({ width: 2, height: 1, color: 6, depth: 16, rows: [Uint8Array.from([1, 9, 2, 9, 3, 9, 255, 9, 4, 0, 5, 0, 6, 0, 0, 0])], filters: [1] }))
  assert.deepEqual([...deep.data], [1, 2, 3, 255, 4, 5, 6, 0])
  const interlaced = rgbaPng(16, 16, px)
  interlaced[8 + 8 + 12] = 1 // IHDR 的 interlace 字节
  await assert.rejects(decodePng(interlaced), /隔行/)
  await assert.rejects(decodePng(enc.encode('GIF89a')), /不是 PNG/)
})

test('纹理大小：16×16 原样；16×48（动画）取第一帧；32×32 缩小；20×20 报错；半透明按 128 分', () => {
  const big = { width: 32, height: 32, data: new Uint8Array(32 * 32 * 4) }
  for (let i = 0; i < 32 * 32; i++) big.data.set([i % 32 < 16 ? 255 : 0, 0, 0, i % 32 < 16 ? 200 : 100], i * 4)
  const s = to16(big)
  assert.deepEqual([...s.subarray(0, 4)], [255, 0, 0, 255])
  assert.deepEqual([...s.subarray(15 * 4, 16 * 4)], [0, 0, 0, 0]) // 右半边 alpha 100 → 透明
  const anim = { width: 16, height: 48, data: new Uint8Array(16 * 48 * 4).fill(255) }
  anim.data.fill(7, 16 * 16 * 4)
  assert.ok(to16(anim).every((v) => v === 255))
  assert.throws(() => to16({ width: 20, height: 20, data: new Uint8Array(1600) }), /16×16/)
})

test('文件名 → id；去掉压缩包外面套的文件夹', () => {
  assert.equal(slugId('My Cool Pack v2.zip'), 'my_cool_pack_v2')
  assert.equal(slugId('123.zip'), 'pack_123')
  assert.equal(slugId('minecraft.zip'), 'pack_minecraft')
  assert.equal(slugId('中文.zip'), 'pack_unnamed')
  const m = stripRoot(new Map([['rubies/mod.json', new Uint8Array()], ['rubies/data/x.json', new Uint8Array()]]))
  assert.deepEqual([...m.keys()], ['mod.json', 'data/x.json'])
  const keep = stripRoot(new Map([['mod.json', new Uint8Array()], ['data/x.json', new Uint8Array()]]))
  assert.deepEqual([...keep.keys()], ['mod.json', 'data/x.json'])
})

/** 一个带 PNG 纹理的小 mod：一种方块（纹理来自 PNG）、一个物品（纹理来自 PNG）、一个配方 */
function gemZip(): Uint8Array {
  const manifest = {
    id: 'gems',
    name: '宝石',
    version: '0.1',
    blocks: [{ id: 'gems:gem_block', name: '宝石块', textures: 'gems:gem_block' }],
    items: [{ id: 'gems:gem', name: '宝石' }]
  }
  return makeZip([
    { name: 'gems/mod.json', data: json(manifest) },
    { name: 'gems/data/gems/recipe/gem_block.json', data: json({ type: 'minecraft:crafting_shaped', pattern: ['##', '##'], key: { '#': 'gems:gem' }, result: { id: 'gems:gem_block' } }) },
    // 8 张排在前面的纹理：自带的程序纹理有 250 张，宝石块的纹理层号就超过 255 了（v15 修的 FACE_TEXTURES 回绕）
    ...Array.from({ length: 8 }, (_, i) => ({ name: `gems/assets/gems/textures/block/a_pad${i}.png`, data: rgbaPng(16, 16, new Uint8Array(1024).fill(90)) })),
    { name: 'gems/assets/gems/textures/block/gem_block.png', data: rgbaPng(16, 16, testImage(), [1, 2]) },
    { name: 'gems/assets/gems/textures/item/gem.png', data: rgbaPng(32, 32, new Uint8Array(32 * 32 * 4).fill(255)) },
    { name: 'gems/assets/gems/textures/item/bad.png', data: 'not a png' },
    { name: 'gems/README.txt', data: '说明' }
  ])
}

test('mod 的压缩包：mod.json、data/ 下的 JSON、assets/ 下的 PNG 纹理；坏的 PNG 跳过并提示', async () => {
  const { pkg, warnings } = await packageFromFiles(await readZip(gemZip()), 'gems.zip')
  assert.equal(pkg.manifest.id, 'gems')
  assert.deepEqual(Object.keys(pkg.files), ['data/gems/recipe/gem_block.json'])
  assert.deepEqual(Object.keys(pkg.manifest.textures!).filter((k) => !k.includes('pad')).sort(), ['gems:gem', 'gems:gem_block'])
  const rgba = Uint8Array.from(atob(pkg.manifest.textures!['gems:gem_block'].rgba!), (c) => c.charCodeAt(0))
  assert.deepEqual(rgba, testImage())
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /bad\.png/)
})

test('原版数据包（pack.mcmeta）：当成只有数据的 mod，id 用文件名，说明来自 pack.mcmeta', async () => {
  const zip = makeZip([
    { name: 'pack.mcmeta', data: json({ pack: { pack_format: 61, description: { text: '更多', extra: [{ text: '配方' }] } } }) },
    { name: 'data/morerecipes/recipe/sticks.json', data: json({ type: 'minecraft:crafting_shapeless', ingredients: ['minecraft:dirt'], result: { id: 'minecraft:stick', count: 4 } }) }
  ])
  const { pkg } = await packageFromFiles(await readZip(zip), 'More Recipes.zip')
  assert.deepEqual(pkg.manifest, { id: 'more_recipes', name: 'More Recipes', version: '数据包格式 61', description: '更多配方' })
  assert.deepEqual(Object.keys(pkg.files), ['data/morerecipes/recipe/sticks.json'])
})

test('装不了的包：什么都不是、JSON 写错、mod.json 不合格、空的数据包', async () => {
  const files = (o: Record<string, string>) => new Map(Object.entries(o).map(([k, v]) => [k, enc.encode(v)]))
  await assert.rejects(packageFromFiles(files({ 'readme.txt': 'hi' }), 'x.zip'), /mod\.json/)
  await assert.rejects(packageFromFiles(files({ 'mod.json': '{ id: ' }), 'x.zip'), /mod\.json 不是合法的 JSON/)
  await assert.rejects(packageFromFiles(files({ 'mod.json': '{"id":"Bad","name":"x","version":"1"}' }), 'x.zip'), /小写字母/)
  await assert.rejects(packageFromFiles(files({ 'mod.json': '{"id":"x","name":"x","version":"1"}', 'data/x/recipe/a.json': '{oops' }), 'x.zip'), /a\.json 不是合法的 JSON/)
  await assert.rejects(packageFromFiles(files({ 'pack.mcmeta': '{"pack":{}}' }), 'x.zip'), /没有 data/)
})

test('启动时选 mod：装的替换自带的同名 mod，关掉的不加载，?mods= 再筛，不合格的跳过并记下原因', () => {
  const pkg = (id: string, extra: object = {}): ModPackage => ({ manifest: { id, name: id.toUpperCase(), version: '1', ...extra }, files: {} })
  const bundled = [pkg('rubies'), pkg('zeta')]
  const installed = [
    { id: 'rubies', file: 'rubies-2.zip', installedAt: 1, pkg: pkg('rubies', { version: '2' }) },
    { id: 'alpha', file: 'alpha.zip', installedAt: 2, pkg: pkg('alpha') },
    { id: 'broken', file: 'broken.zip', installedAt: 3, pkg: pkg('broken', { blocks: [{ id: 'stone', textures: 'stone' }] }) }
  ]
  const r = chooseMods(bundled, installed, new Set(['zeta']), null)
  assert.deepEqual(r.mods.map((m) => `${m.manifest.id}@${m.manifest.version}`), ['alpha@1', 'rubies@2'])
  assert.deepEqual(
    r.catalog.map((c) => [c.id, c.source, c.enabled, c.loaded, !!c.overrides, !!c.error]),
    [
      ['alpha', 'installed', true, true, false, false],
      ['broken', 'installed', true, false, false, true],
      ['rubies', 'installed', true, true, true, false],
      ['zeta', 'bundled', false, false, false, false]
    ]
  )
  assert.match(r.catalog[1].error!, /命名空间/)
  assert.deepEqual(chooseMods(bundled, installed, new Set(), 'zeta').mods.map((m) => m.manifest.id), ['zeta'])
  assert.deepEqual(chooseMods(bundled, installed, new Set(), '').mods, [])
})

test('用压缩包里的 mod 启动：方块的纹理就是 PNG 的像素，透明的地方按镂空画；mod 和数据包的配方都能用', async () => {
  const { pkg } = await packageFromFiles(await readZip(gemZip()), 'gems.zip')
  const pack = makeZip([
    { name: 'pack.mcmeta', data: json({ pack: { pack_format: 61, description: '木棍' } }) },
    { name: 'data/morerecipes/recipe/sticks.json', data: json({ type: 'minecraft:crafting_shapeless', ingredients: ['minecraft:dirt', 'minecraft:dirt'], result: { id: 'minecraft:stick', count: 4 } }) },
    // v33：换掉原版的一个锻造配方，换成别的种类
    { name: 'data/minecraft/recipe/netherite_hoe_smithing.json', data: json({ type: 'minecraft:crafting_shapeless', ingredients: ['minecraft:gravel', 'minecraft:gravel'], result: { id: 'minecraft:flint' } }) }
  ])
  const { pkg: datapack } = await packageFromFiles(await readZip(pack), 'sticks.zip')
  setMods([pkg, datapack])
  const { BLOCK_BY_NAME, FACE_TEXTURES } = await import('../src/terrain/blocks')
  const { TEXTURE_LAYER, TINT_BY_LAYER, CUTOUT, paintAll, TEX } = await import('../src/terrain/textures/painters')
  const { recipeBook } = await import('../src/items/recipes')
  const { isItem } = await import('../src/items/items')
  const b = BLOCK_BY_NAME['gems:gem_block']
  const layer = TEXTURE_LAYER['gems:gem_block' as never]
  assert.ok(layer > 255, String(layer))
  assert.equal(FACE_TEXTURES[b * 6 + 3], layer)
  const px = paintAll().subarray(layer * TEX * TEX * 4, (layer + 1) * TEX * TEX * 4)
  assert.deepEqual(new Uint8Array(px), testImage())
  assert.equal(TINT_BY_LAYER[layer] & CUTOUT, CUTOUT)
  assert.equal(TINT_BY_LAYER[TEXTURE_LAYER['gems:gem' as never]] & CUTOUT, 0) // 全白不透明
  assert.ok(isItem('gems:gem'))
  const G = { item: 'gems:gem', count: 1 }
  assert.deepEqual(recipeBook.find([G, G, G, G], 2)?.result, { item: 'gems:gem_block', count: 1 })
  // 数据包的配方：两块泥土 → 4 根木棍（原版没有这个配方）
  const D = { item: 'minecraft:dirt', count: 1 }
  assert.deepEqual(recipeBook.find([D, D, null, null], 2)?.result, { item: 'minecraft:stick', count: 4 })
  const { smithingResult } = await import('../src/items/smithing')
  const upgrade = (tool: string) => smithingResult({ item: 'minecraft:netherite_upgrade_smithing_template', count: 1 }, { item: `minecraft:diamond_${tool}`, count: 1 }, { item: 'minecraft:netherite_ingot', count: 1 })?.item
  assert.deepEqual([upgrade('hoe'), upgrade('axe')], [undefined, 'minecraft:netherite_axe'])
})

test('压缩包里的纹饰贴图（v33）：灰度图变成深浅图，大一号的缩小，尺寸不对的跳过', async () => {
  const img = (w: number, h: number, at: (x: number, y: number) => number[]) => rgbaPng(w, h, Uint8Array.from(Array.from({ length: w * h }, (_, i) => at(i % w, Math.floor(i / w))).flat()))
  const { pkg, warnings } = await packageFromFiles(
    await readZip(
      makeZip([
        { name: 'mod.json', data: json({ id: 'waves', name: '浪花', version: '1' }) },
        // 第一行放原版的 8 种灰，其余透明
        { name: 'assets/waves/textures/trims/entity/humanoid/wave.png', data: img(64, 32, (x, y) => (y === 0 && x < 8 ? [...Array(3).fill(x === 7 ? 0 : 224 - x * 32), 255] : [255, 255, 255, 0])) },
        { name: 'assets/waves/textures/trims/entity/humanoid_leggings/wave.png', data: img(128, 64, (x, y) => (x >= 2 && x < 4 && y < 2 ? [0, 0, 0, 255] : [0, 0, 0, 0])) },
        { name: 'assets/waves/textures/trims/entity/humanoid/bad.png', data: img(16, 16, () => [0, 0, 0, 255]) },
        { name: 'assets/waves/textures/trims/entity/humanoid/tall.png', data: img(64, 64, () => [0, 0, 0, 255]) }
      ])
    ),
    'waves.zip'
  )
  const mask = (path: string) => Buffer.from(pkg.files[path] as string, 'base64')
  const outer = mask('assets/waves/trims/humanoid/wave')
  assert.equal(outer.length, 64 * 32)
  assert.deepEqual([...outer.subarray(0, 9)], [1, 2, 3, 4, 5, 6, 7, 8, 0])
  const inner = mask('assets/waves/trims/humanoid_leggings/wave')
  assert.deepEqual([[...inner.subarray(0, 3)], inner.reduce((a, b) => a + (b ? 1 : 0), 0)], [[0, 8, 0], 1])
  assert.equal(pkg.files['assets/waves/trims/humanoid/bad'], undefined)
  assert.equal(pkg.files['assets/waves/trims/humanoid/tall'], undefined)
  assert.ok(warnings.some((w) => /bad\.png.*64×32/.test(w)), String(warnings))
})
