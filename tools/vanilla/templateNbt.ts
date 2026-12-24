import { gzipSync } from 'node:zlib'
import { listCells, type PackedTemplate } from '../../src/terrain/worldgen/structure/templateFile'

/** 结构模板 → 原版的 .nbt（v32，gzip 过的）。data-to-pack.ts 用它，测试里也用它造 mod 包 */
/** 写 NBT：整数写成 int，带 F64 标记的列表写成 double，别的按样子来 */
class F64 { constructor(readonly v: number[]) {} }
class F32 { constructor(readonly v: number[]) {} }
type V = number | string | V[] | F64 | F32 | { [k: string]: V }
const u16 = (n: number) => Buffer.from([n >> 8, n & 255])
const i32 = (n: number) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b }
const str = (s: string) => { const b = Buffer.from(s, 'utf8'); return Buffer.concat([u16(b.length), b]) }
const type = (v: V) => (typeof v === 'number' ? 3 : typeof v === 'string' ? 8 : Array.isArray(v) || v instanceof F64 || v instanceof F32 ? 9 : 10)
function body(v: V): Buffer {
  if (typeof v === 'number') return i32(v)
  if (typeof v === 'string') return str(v)
  if (v instanceof F64) return Buffer.concat([Buffer.from([6]), i32(v.v.length), ...v.v.map((x) => { const b = Buffer.alloc(8); b.writeDoubleBE(x); return b })])
  if (v instanceof F32) return Buffer.concat([Buffer.from([5]), i32(v.v.length), ...v.v.map((x) => { const b = Buffer.alloc(4); b.writeFloatBE(x); return b })])
  if (Array.isArray(v)) return Buffer.concat([Buffer.from([v.length ? type(v[0]) : 0]), i32(v.length), ...v.map(body)])
  return Buffer.concat([...Object.entries(v).map(([k, x]) => Buffer.concat([Buffer.from([type(x)]), str(k), body(x)])), Buffer.from([0])])
}

export function templateNbt(t: PackedTemplate): Buffer {
  const nbt = new Map((t.nbt ?? []).map(([x, y, z, v]) => [`${x},${y},${z}`, v as V]))
  const root = {
    DataVersion: 4189,
    size: t.size,
    palette: t.palette.map((p) => ({ Name: p.Name, ...(p.Properties && { Properties: p.Properties }) })),
    blocks: listCells(t).map(([x, y, z, state]) => ({ pos: [x, y, z], state, ...(nbt.has(`${x},${y},${z}`) && { nbt: nbt.get(`${x},${y},${z}`)! }) })),
    entities: (t.entities ?? []).map((e) => ({ pos: new F64(e.pos), blockPos: e.blockPos, nbt: { ...(e.nbt as { [k: string]: V }), Rotation: new F32((e.nbt.Rotation as number[]) ?? [0, 0]) } }))
  }
  return gzipSync(Buffer.concat([Buffer.from([10]), u16(0), body(root as unknown as V)]))
}
