import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { ModManifest, ModPackage } from '../src/mod/content'
import { repoPath } from './loadDatapack'

/** 测试用：从磁盘读 mods/<id>/（和浏览器里 src/mod/loader.ts 读出来的一样） */
export function loadModFromDisk(id: string): ModPackage {
  const dir = repoPath(`mods/${id}`)
  const manifest = JSON.parse(readFileSync(join(dir, 'mod.json'), 'utf8')) as ModManifest
  const files: Record<string, unknown> = {}
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name)
      if (statSync(p).isDirectory()) walk(p)
      else if (name.endsWith('.json')) files[relative(dir, p).split('\\').join('/')] = JSON.parse(readFileSync(p, 'utf8'))
    }
  }
  if (existsSync(join(dir, 'data'))) walk(join(dir, 'data'))
  if (existsSync(join(dir, 'assets'))) walk(join(dir, 'assets')) // v37：sounds.json
  // v16：脚本
  if (manifest.script) return { manifest, files, script: readFileSync(join(dir, manifest.script), 'utf8') }
  return { manifest, files }
}
