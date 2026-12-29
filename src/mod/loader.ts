import type { ModManifest, ModPackage } from './content'

/**
 * 读 mods/ 下的 mod（v14，主线程）。和 data/、datapacks/ 一样在构建时打包进页面（import.meta.glob）；
 * v15 起还能在游戏里装（mod/storage.ts），选加载哪些见 mod/boot.ts。
 * 这个文件和 content.ts 一样不能 import 游戏模块（main.ts 在加载游戏之前调它）。
 */
const manifests = import.meta.glob('/mods/*/mod.json', { eager: true, import: 'default' }) as Record<string, ModManifest>
const files = import.meta.glob('/mods/*/data/**/*.json', { eager: true, import: 'default' }) as Record<string, unknown>
// v37：声音：sounds.json 直接读，.ogg 只要网址
const sounds = { ...import.meta.glob('/mods/*/assets/*/sounds.json', { eager: true, import: 'default' }), ...import.meta.glob('/mods/*/assets/*/sounds/**/*.ogg', { eager: true, query: '?url', import: 'default' }) } as Record<string, unknown>
// v16：脚本（mod.json 的 script），按文本读进来
const scripts = import.meta.glob('/mods/*/**/*.js', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>

/** 仓库里所有的 mod，按文件夹名排序 */
export function bundledMods(): ModPackage[] {
  return Object.entries(manifests)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([path, manifest]) => {
      const dir = path.slice(0, -'mod.json'.length) // "/mods/rubies/"
      const own = Object.fromEntries(Object.entries({ ...files, ...sounds }).flatMap(([p, json]) => (p.startsWith(dir) ? [[p.slice(dir.length), json]] : [])))
      const script = manifest.script === undefined ? undefined : scripts[dir + manifest.script]
      if (manifest.script !== undefined && script === undefined) throw new Error(`mod ${manifest.id}：mod.json 里写了 script: ${manifest.script}，但文件夹里没有这个文件`)
      return script === undefined ? { manifest, files: own } : { manifest, files: own, script }
    })
}
