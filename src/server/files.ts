import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ModManifest, ModPackage } from '../mod/content'
import type { PackInput } from '../terrain/worldgen/Worldgen'

/**
 * node 里从磁盘读数据包、mod、战利品表（v43）。浏览器里这些是打包时收进去的（terrain/worker/datapacks.ts、mod/loader.ts、
 * items/lootFiles.ts），读出来的东西一样。
 * 和 mod/ 下的文件一样，这里不能 import 游戏模块：方块表要等 mod 读完才能建
 */
export const root = fileURLToPath(new URL('../../', import.meta.url))

const slash = (p: string) => p.split('\\').join('/')

/** 一个文件夹下面所有的 .json：路径（从 base 算起） → 内容 */
function jsons(dir: string, base: string, out: Record<string, unknown> = {}): Record<string, unknown> {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) jsons(p, base, out)
    else if (name.endsWith('.json')) out[slash(relative(base, p))] = JSON.parse(readFileSync(p, 'utf8'))
  }
  return out
}

const folders = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory()).sort() : [])

/** 仓库里 mods/ 下的 mod，按文件夹名排序；only 不写就是全部 */
export function modsOnDisk(only?: readonly string[], dir = join(root, 'mods')): ModPackage[] {
  return folders(dir)
    .filter((n) => existsSync(join(dir, n, 'mod.json')) && (!only || only.includes(n)))
    .map((n) => {
      const at = join(dir, n)
      const manifest = JSON.parse(readFileSync(join(at, 'mod.json'), 'utf8')) as ModManifest
      const files = { ...jsons(join(at, 'data'), at), ...jsons(join(at, 'assets'), at) }
      return manifest.script ? { manifest, files, script: readFileSync(join(at, manifest.script), 'utf8') } : { manifest, files }
    })
}

/** 地形用的数据包：自带的、datapacks/ 下你自己放的、mod 的，后面的盖前面的（和 worker/datapacks.ts 一个顺序） */
export function packsOnDisk(mods: readonly ModPackage[], plain = false): PackInput[] {
  const pack = (dir: string, name: string): PackInput => ({
    name,
    files: Object.fromEntries(['worldgen', 'structure', 'data'].flatMap((d) => Object.entries(jsons(join(dir, d), join(dir, '..')))).map(([p, json]) => ['/' + p, json]))
  })
  return [
    { name: 'builtin', files: Object.fromEntries(Object.entries(jsons(join(root, 'data'), root)).map(([p, json]) => ['/' + p, json])) },
    ...(plain ? [] : folders(join(root, 'datapacks'))).map((n) => pack(join(root, 'datapacks', n), n)),
    ...mods.map((m) => ({ name: `mod:${m.manifest.id}`, files: m.files }))
  ]
}

/** datapacks/ 下的战利品表，给 lootLoader.offerLoot */
export function lootOnDisk(): Record<string, () => Promise<unknown>> {
  const out: Record<string, () => Promise<unknown>> = {}
  const base = join(root, 'datapacks')
  for (const n of folders(base))
    for (const at of ['loot_table', 'data/minecraft/loot_table'])
      for (const kind of ['blocks', 'entities', 'shearing']) for (const [p, json] of Object.entries(jsons(join(base, n, at, kind), root))) out['/' + p] = async () => json
  return out
}
