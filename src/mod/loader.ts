import type { ModManifest, ModPackage } from './content'

/**
 * 读 mods/ 下的 mod（v14，主线程）。和 data/、datapacks/ 一样在构建时打包进页面（import.meta.glob）；
 * v15 起还能在游戏里拖进 zip。
 *
 * 地址栏 ?mods= 选加载哪些：不写 = 全部，?mods= 空 = 一个都不加载，?mods=rubies,foo = 只加载这几个。
 * 这个文件和 content.ts 一样不能 import 游戏模块（main.ts 在加载游戏之前调它）。
 */
const manifests = import.meta.glob('/mods/*/mod.json', { eager: true, import: 'default' }) as Record<string, ModManifest>
const files = import.meta.glob('/mods/*/data/**/*.json', { eager: true, import: 'default' }) as Record<string, unknown>

/** 仓库里所有的 mod，按文件夹名排序 */
export function bundledMods(): ModPackage[] {
  return Object.entries(manifests)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([path, manifest]) => {
      const dir = path.slice(0, -'mod.json'.length) // "/mods/rubies/"
      const own = Object.fromEntries(Object.entries(files).flatMap(([p, json]) => (p.startsWith(dir) ? [[p.slice(dir.length), json]] : [])))
      return { manifest, files: own }
    })
}

/** 按 ?mods= 挑 */
export function selectMods(all: ModPackage[], param: string | null): ModPackage[] {
  if (param === null) return all
  const want = new Set(param.split(',').map((s) => s.trim()).filter(Boolean))
  return all.filter((m) => want.has(m.manifest.id))
}
