/**
 * 把原版的结构模板（.nbt）转成 JSON（v5.2 化石；v32 起堡垒遗迹，v36 起末地城）。
 *
 *   tsx tools/vanilla/structures-to-json.ts <server.jar 或者解压出来的 data/minecraft/structure 目录> datapacks/vanilla/structure [只要这些子目录…]
 *
 * 写到 datapacks（被 git 忽略，和原版的其他数据一样留在你自己的电脑上）。不写子目录就只转我们用得到的：fossil nether_fossils bastion end_city village（v40）。
 * 给 jar 的时候不用先解压；官网下的 server.jar 是套着一层的，也认。
 * 输出的格式见 src/terrain/worldgen/structure/templateFile.ts 的 PackedTemplate。
 */
import { gunzipSync } from 'node:zlib'
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { readNbt } from '../../src/save/nbt'
import { readZip } from '../../src/mod/zip'
import { packNbt } from '../../src/terrain/worldgen/structure/templateFile'

const [src, out, ...only] = process.argv.slice(2)
if (!src || !out) throw new Error('用法：tsx tools/vanilla/structures-to-json.ts <server.jar 或 data/minecraft/structure 目录> datapacks/vanilla/structure [子目录…]')
const wanted = only.length ? only : ['fossil', 'nether_fossils', 'bastion', 'end_city', 'village']

/** 名字（bastion/bridge/…，不带 .nbt）→ 内容 */
async function fromJar(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const dir = 'data/minecraft/structure/'
  const files = await readZip(bytes, (n) => (n.startsWith(dir) && n.endsWith('.nbt')) || /^META-INF\/versions\/.*\.jar$/.test(n))
  const inner = [...files.keys()].find((n) => n.endsWith('.jar'))
  if (inner) return fromJar(files.get(inner)!)
  return new Map([...files].map(([n, b]) => [n.slice(dir.length, -4), b]))
}
function fromDir(dir: string): Map<string, Uint8Array> {
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]))
  return new Map(walk(dir).filter((f) => f.endsWith('.nbt')).map((f) => [relative(dir, f).split('\\').join('/').slice(0, -4), readFileSync(f)]))
}

const all = statSync(src).isDirectory() ? fromDir(src) : await fromJar(readFileSync(src))
for (const sub of wanted) {
  const list = [...all].filter(([n]) => n.startsWith(`${sub}/`))
  for (const [n, b] of list) {
    const dest = join(out, `${n}.json`)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, JSON.stringify(packNbt(readNbt(b[0] === 0x1f ? gunzipSync(b) : b))))
  }
  console.log(list.length ? `${sub}：转换了 ${list.length} 个结构模板` : `没有找到 ${sub}`)
}
