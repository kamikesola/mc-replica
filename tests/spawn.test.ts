/**
 * v11：区块生成时放的动物，和原版服务端生成的世界逐只对照。
 *
 * tests/fixtures/spawn11.json 由 tools/vanilla/make-entity-fixture.py 生成：种子 42、完整地物（关掉结构），
 * tools/vanilla/areas.txt 的 21 个区域各 4×4 个区块，存档里每个区块的动物（种类、位置、朝向）。
 * 这里用我们的地形（原型 + 地物 + 树叶落定 + 光照）跑 spawnForChunk，逐只比较。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { spawnForChunk, type SpawnLevel } from '../src/entity/spawn'
import { lightChunk, LP } from '../src/terrain/light/LightEngine'
import { chunkSource } from '../src/terrain/worker/surface'
import { settleLeaves } from '../src/terrain/worldgen/feature/settle'
import { Worldgen } from '../src/terrain/worldgen/Worldgen'
import { repoPath, vanillaPack } from './loadDatapack'

const vanilla = vanillaPack()
interface Chunk {
  chunk: [number, number]
  mobs: [string, number, number, number, number][]
}

const POLAR = new Set(['minecraft:frozen_ocean', 'minecraft:deep_frozen_ocean'])

test('和原版对照：区块生成时放的动物（种类、位置、朝向）', { skip: vanilla ? false : '没有 datapacks/vanilla，跳过' }, () => {
  const fixture = JSON.parse(readFileSync(repoPath('tests/fixtures/spawn11.json'), 'utf8')) as Chunk[]
  const wg = new Worldgen([vanilla!])
  wg.setSeed(42n)
  const s = wg.getSettings('minecraft:overworld')
  const src = chunkSource(wg, 'minecraft:overworld', s)
  const biomes = wg.biomes('minecraft:overworld')
  const final = new Map<string, Uint16Array>()
  const get = (cx: number, cz: number) => {
    const k = `${cx},${cz}`
    let b = final.get(k)
    if (!b) final.set(k, (b = src.withDecorations(cx, cz)))
    return b
  }
  let mobs = 0
  const wrong: string[] = []
  for (const f of fixture) {
    const [cx, cz] = f.chunk
    const nine: Uint16Array[] = []
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) nine.push(get(cx + dx, cz + dz).slice())
    settleLeaves(nine, s.height)
    const light = lightChunk(nine, s.height, true)
    const level: SpawnLevel = {
      minY: s.minY,
      height: s.height,
      seaLevel: s.seaLevel,
      state: (x, y, z) => {
        const lx = x - cx * 16
        const lz = z - cz * 16
        if (y < s.minY || y >= s.minY + s.height) return 0
        const c = nine[(Math.floor(lz / 16) + 1) * 3 + Math.floor(lx / 16) + 1]
        return c[((y - s.minY) * 16 + (lz & 15)) * 16 + (lx & 15)]
      },
      brightness: (x, y, z) => {
        const v = light[((y - s.minY) * LP + z - cz * 16 + 1) * LP + x - cx * 16 + 1]
        return Math.max(v & 15, v >> 4)
      },
      biome: (x, y, z) => biomes.getBiome(x, y, z),
      creatures: (b) => {
        const d = wg.biome(b)
        return { spawners: d.creatures, probability: d.creatureProbability }
      },
      biomeInTag: (b) => POLAR.has(b)
    }
    const ours = spawnForChunk(level, wg.seed, cx, cz)
      .map((m) => [`minecraft:${m.type}`, m.x, m.y, m.z, m.yaw] as Chunk['mobs'][0])
      .sort((a, b) => a[1] - b[1] || a[3] - b[3] || a[2] - b[2])
    mobs += f.mobs.length
    const fmt = (l: Chunk['mobs']) => l.map((m) => `${m[0].slice(10)}@${m[1]},${m[2]},${m[3]}/${m[4].toFixed(3)}`).join(' ')
    if (fmt(ours) !== fmt(f.mobs)) wrong.push(`${cx},${cz}\n  原版 ${fmt(f.mobs)}\n  我们 ${fmt(ours)}`)
  }
  assert.ok(mobs > 50, `原版存档里只有 ${mobs} 只动物`)
  assert.deepEqual(wrong, [], `${wrong.length} / ${fixture.length} 个区块不一致`)
})
