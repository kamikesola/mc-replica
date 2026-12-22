import { validateMod, type ModCatalogEntry, type ModPackage } from './content'
import type { InstalledMod } from './storage'

/**
 * 启动时决定加载哪些 mod（v15，main.ts 用；纯函数，测试里直接调）。
 *
 *   - 自带的（仓库 mods/ 下）和装的（浏览器里）放在一起；装的和自带的同名时，用装的（能拿新版本替换自带的）
 *   - 关掉的不加载；地址栏 ?mods= 再筛一次（不写 = 不筛，?mods= 空 = 一个都不加载）
 *   - 每个都过一遍 validateMod，不对的跳过、记下原因，不影响别的 mod 和游戏
 *
 * 按 id 排序：mod 的数据包按这个顺序叠在原版后面，后面的覆盖前面的同名文件
 */
export function chooseMods(
  bundled: ModPackage[],
  installed: InstalledMod[],
  disabled: Set<string>,
  param: string | null
): { mods: ModPackage[]; catalog: ModCatalogEntry[] } {
  const wanted = param === null ? null : new Set(param.split(',').map((s) => s.trim()).filter(Boolean))
  const all = new Map<string, { pkg: ModPackage; entry: ModCatalogEntry }>()
  const add = (pkg: ModPackage, source: ModCatalogEntry['source'], file?: string) => {
    const m = pkg.manifest
    const id = String(m?.id ?? file ?? '?')
    const overrides = source === 'installed' && all.get(id)?.entry.source === 'bundled'
    all.set(id, {
      pkg,
      entry: {
        id,
        name: String(m?.name ?? id),
        version: String(m?.version ?? ''),
        description: String(m?.description ?? ''),
        source,
        ...(file ? { file } : {}),
        enabled: !disabled.has(id),
        loaded: false,
        ...(overrides ? { overrides } : {}),
        ...(pkg.script !== undefined ? { script: true } : {})
      }
    })
  }
  for (const p of bundled) add(p, 'bundled')
  for (const m of installed) add(m.pkg, 'installed', m.file)

  const mods: ModPackage[] = []
  const catalog: ModCatalogEntry[] = []
  for (const [id, { pkg, entry }] of [...all].sort(([a], [b]) => (a < b ? -1 : 1))) {
    catalog.push(entry)
    if (!entry.enabled || (wanted && !wanted.has(id))) continue
    try {
      validateMod(pkg.manifest)
      mods.push(pkg)
      entry.loaded = true
    } catch (e) {
      entry.error = (e as Error).message
    }
  }
  return { mods, catalog }
}
