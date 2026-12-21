/**
 * 子进程用（tests/mods.test.ts）：按给的 mod 列表启动（和浏览器一样先 setMods、再加载游戏模块），
 * 生成几个区块（原版数据包 + mod 的数据包，带地物），把每格的完整状态名按调色板打印成 JSON。
 *
 *   tsx tests/helpers/genChunks.ts <mod,mod|-> <cx,cz> [<cx,cz> ...]
 *
 * mod 名字后面加 !noop：mod 照常加载，但它的 placed_feature 的 count 都改成 0（地物在，但一格都不放）
 */
import { setMods } from '../../src/mod/content'
import { loadModFromDisk } from '../loadMods'
import { builtinPack, vanillaPack } from '../loadDatapack'

const [modArg, ...chunks] = process.argv.slice(2)
const ids = modArg === '-' ? [] : modArg.split(',')
setMods(
  ids.map((arg) => {
    const [id, flag] = arg.split('!')
    const m = loadModFromDisk(id)
    if (flag === 'noop')
      for (const [path, json] of Object.entries(m.files))
        if (path.includes('/worldgen/placed_feature/')) for (const p of (json as { placement: { type: string; count?: number }[] }).placement) if (p.type === 'minecraft:count') p.count = 0
    return m
  })
)

const { Worldgen } = await import('../../src/terrain/worldgen/Worldgen')
const { generateChunk } = await import('../../src/terrain/worker/surface')
const { fullStateName } = await import('../../src/terrain/blocks')
const { mods } = await import('../../src/mod/content')

const packs = [builtinPack(), vanillaPack()!, ...mods().map((m) => ({ name: `mod:${m.manifest.id}`, files: m.files }))]
const wg = new Worldgen(packs)
wg.setSeed(42n)
const id = 'minecraft:overworld'
const s = wg.getSettings(id)
const out: Record<string, { palette: string[]; cells: number[] }> = {}
for (const c of chunks) {
  const [cx, cz] = c.split(',').map(Number)
  const { blocks } = generateChunk(wg, id, s, cx, cz, { mesh: false })
  const palette: string[] = []
  const index = new Map<number, number>()
  const cells = Array.from(blocks as Uint16Array, (st) => {
    let i = index.get(st)
    if (i === undefined) {
      i = palette.length
      index.set(st, i)
      palette.push(fullStateName(st))
    }
    return i
  })
  out[c] = { palette, cells }
}
process.stdout.write(JSON.stringify(out))
