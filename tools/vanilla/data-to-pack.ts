/**
 * 把仓库里 data/<命名空间> 的数据变成原版能装的数据包（v32）：结构模板的 JSON（手画的、压缩的都行）写成 .nbt，别的 JSON 照抄。
 * 对照的时候让原版服务端装上我们自己画的结构，看两边拼出来、放下去是不是一样。做 mod 的人也能用它把手画的结构拿到原版里看。
 *
 *   tsx tools/vanilla/data-to-pack.ts <data 目录> <命名空间> <输出的数据包目录>
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { packDrawn, type DrawnTemplate, type PackedTemplate } from '../../src/terrain/worldgen/structure/templateFile'
import { templateNbt } from './templateNbt'

const [src, ns, out] = process.argv.slice(2)

const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]))
const put = (p: string, b: Buffer | string) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, b) }
put(join(out, 'pack.mcmeta'), JSON.stringify({ pack: { pack_format: 61, description: `mc-replica ${ns}` } }))
let n = 0
for (const f of walk(join(src, ns))) {
  const rel = relative(src, f)
  const json = JSON.parse(readFileSync(f, 'utf8')) as unknown
  if (!rel.includes('/structure/') || rel.includes('/worldgen/')) {
    if (/(worldgen.(template_pool|processor_list|structure|structure_set)|recipe|trim_material|trim_pattern)[\\/]/.test(rel)) put(join(out, 'data', rel), JSON.stringify(json))
    continue
  }
  const t = 'layers' in (json as object) ? packDrawn(json as DrawnTemplate, rel) : (json as PackedTemplate)
  put(join(out, 'data', rel).replace(/\.json$/, '.nbt'), templateNbt(t))
  n++
}
console.log('写出', out, n, '个结构模板')
