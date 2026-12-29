import type { NbtCompound } from '../../../save/nbt'

/**
 * 结构模板的文件（v32）。三种写法，内容一样：
 *
 *   原版的 .nbt     结构方块存出来的。装 mod 的时候（mod/package.ts）、转原版数据的时候（tools/vanilla/structures-to-json.ts）变成下面第二种
 *   压缩的 JSON     { size, palette, runs, nbt, entities }：runs 是 [调色板下标, 连着几格, …]，按 y、z、x 数；-1 是“不管”（结构空位）
 *   一层层画的 JSON { key, layers }：给人写的，见 DrawnTemplate
 *
 * v5.2 的化石是老写法 { size, palette, blocks: [x, y, z, 下标][] }，也认。
 */
export interface PackedTemplate {
  size: [number, number, number]
  palette: { Name: string; Properties?: Record<string, string> }[]
  runs?: number[]
  blocks?: [number, number, number, number][]
  /** 有额外数据的方块：拼图方块、箱子、刷怪笼 */
  nbt?: [number, number, number, NbtLike][]
  entities?: { pos: [number, number, number]; blockPos: [number, number, number]; nbt: NbtLike }[]
}
/** 压缩的 runs → [x, y, z, 调色板下标]（化石用） */
export function listCells(t: PackedTemplate): [number, number, number, number][] {
  if (t.blocks || !t.runs) return t.blocks ?? []
  const [w, , d] = t.size
  const out: [number, number, number, number][] = []
  for (let j = 0, i = 0; j < t.runs.length; j += 2)
    for (let n = 0; n < t.runs[j + 1]; n++, i++) if (t.runs[j] >= 0) out.push([i % w, Math.floor(i / (w * d)), Math.floor(i / w) % d, t.runs[j]])
  return out
}

/** 变成 JSON 的 NBT（long 是字符串） */
export type NbtLike = { [k: string]: unknown }

/**
 * 手写的模板。layers 从下往上，每层是几行字，行从北到南，字从西到东。空格是“不管”（原来是什么就是什么），点是空气。
 *
 *   {
 *     "key": {
 *       "#": "blackstone",
 *       "S": "blackstone_stairs[facing=north]",
 *       "C": { "block": "chest[facing=south]", "loot": "minecraft:chests/bastion_other" },
 *       "J": { "block": "jigsaw[orientation=east_up]", "name": "my:door", "target": "my:door", "pool": "my:rooms", "final": "air" },
 *       "P": { "mob": "piglin", "holding": "golden_sword", "yaw": 90 },
 *       "V": { "mob": "villager", "job": "nitwit" },
 *       "W": { "block": "spawner", "mob": "blaze" }
 *     },
 *     "layers": [["###", "###"], ["#J#", "..."]]
 *   }
 */
export interface DrawnTemplate {
  key: Record<string, string | DrawnCell>
  layers: string[][]
}
export interface DrawnCell {
  block?: string
  /** 箱子：战利品表 */
  loot?: string
  /** 没有 block：在这一格放一只生物；有 block：是刷怪笼，刷这种 */
  mob?: string
  holding?: string
  yaw?: number
  baby?: boolean
  /** v40：村民是干什么的 */
  job?: string
  /** 拼图方块 */
  name?: string
  target?: string
  pool?: string
  final?: string
  joint?: 'aligned' | 'rollable'
  placement_priority?: number
  selection_priority?: number
}

const full = (id: string) => (id.includes(':') ? id : `minecraft:${id}`)
/** "chest[facing=south]" → { Name, Properties } */
export function paletteEntry(s: string): PackedTemplate['palette'][number] {
  const m = /^([a-z0-9_.:/-]+)(?:\[(.*)\])?$/.exec(s.trim())
  if (!m) throw new Error(`看不懂的方块：${s}`)
  const Name = full(m[1])
  return m[2] ? { Name, Properties: Object.fromEntries(m[2].split(',').map((p) => p.split('=').map((x) => x.trim()) as [string, string])) } : { Name }
}

export function packDrawn(t: DrawnTemplate, where = '模板'): PackedTemplate {
  const size: [number, number, number] = [0, t.layers.length, 0]
  for (const l of t.layers) {
    size[2] = Math.max(size[2], l.length)
    for (const row of l) size[0] = Math.max(size[0], [...row].length)
  }
  const palette: PackedTemplate['palette'] = [{ Name: 'minecraft:air' }]
  const index = new Map<string, number>([['.', 0], [' ', -1]])
  const cell = (c: string): DrawnCell => {
    const k = t.key[c]
    if (k === undefined) throw new Error(`${where}：key 里没有「${c}」`)
    return typeof k === 'string' ? { block: k } : k
  }
  const runs: number[] = []
  const nbt: NonNullable<PackedTemplate['nbt']> = []
  const entities: NonNullable<PackedTemplate['entities']> = []
  for (let y = 0; y < size[1]; y++)
    for (let z = 0; z < size[2]; z++) {
      const row = [...(t.layers[y][z] ?? '')]
      for (let x = 0; x < size[0]; x++) {
        const c = row[x] ?? ' '
        let i = index.get(c)
        const own = c in t.key ? cell(c) : undefined
        if (i === undefined || own) {
          const k = own ?? cell(c)
          if (i === undefined) {
            i = k.block ? palette.push(paletteEntry(k.block)) - 1 : 0
            index.set(c, i)
          }
          if (!k.block && k.mob) entities.push({ pos: [x + 0.5, y, z + 0.5], blockPos: [x, y, z], nbt: { id: full(k.mob), PersistenceRequired: 1, Rotation: [k.yaw ?? 0, 0], ...(k.baby && { Age: -24000 }), ...(k.job && { VillagerData: { profession: full(k.job), level: 1 } }), ...(k.holding && { HandItems: [{ id: full(k.holding), count: 1 }, {}] }) } })
          else if (k.mob) nbt.push([x, y, z, { id: 'minecraft:mob_spawner', SpawnData: { entity: { id: full(k.mob) } } }])
          else if (k.loot) nbt.push([x, y, z, { id: palette[i].Name, LootTable: full(k.loot) }])
          else if (palette[i]?.Name === 'minecraft:jigsaw')
            nbt.push([x, y, z, {
              id: 'minecraft:jigsaw', name: full(k.name ?? 'empty'), target: full(k.target ?? k.name ?? 'empty'), pool: full(k.pool ?? 'empty'), final_state: full(k.final ?? 'air'),
              joint: k.joint ?? 'aligned', placement_priority: k.placement_priority ?? 0, selection_priority: k.selection_priority ?? 0
            }])
        }
        if (runs.length && runs[runs.length - 2] === i) runs[runs.length - 1]++
        else runs.push(i, 1)
      }
    }
  return { size, palette, runs, ...(nbt.length && { nbt }), ...(entities.length && { entities }) }
}

/** NBT 里的 long、字节数组 JSON 存不了 */
function plain(v: unknown): unknown {
  if (typeof v === 'bigint') return v.toString()
  if (ArrayBuffer.isView(v)) return Array.from(v as unknown as ArrayLike<unknown>, plain)
  if (Array.isArray(v)) return v.map(plain)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]))
  return v
}
/** 生物身上我们用得到的 */
const MOB_KEYS = ['id', 'Age', 'IsBaby', 'HandItems', 'ArmorItems', 'PersistenceRequired', 'CannotHunt', 'CannotBeHunted', 'Rotation', 'Size', 'Color', 'IsImmuneToZombification', 'VillagerData', 'variant']

/** 原版 .nbt（已经解开压缩、读成对象的）→ 压缩的 JSON */
export function packNbt(root: NbtCompound): PackedTemplate {
  const size = Array.from(root.size as number[]) as [number, number, number]
  // 有几套调色板的（沉船）只用第一套
  const pal = (root.palette ?? (root.palettes as unknown as NbtCompound[][])[0]) as NbtCompound[]
  const palette = pal.map((p) => ({ Name: String(p.Name), ...(p.Properties ? { Properties: p.Properties as Record<string, string> } : {}) }))
  const cells = new Int32Array(size[0] * size[1] * size[2]).fill(-1)
  const nbt: NonNullable<PackedTemplate['nbt']> = []
  for (const b of root.blocks as NbtCompound[]) {
    const [x, y, z] = Array.from(b.pos as number[])
    cells[(y * size[2] + z) * size[0] + x] = Number(b.state)
    if (b.nbt) nbt.push([x, y, z, plain(b.nbt) as NbtLike])
  }
  const runs: number[] = []
  for (const s of cells)
    if (runs.length && runs[runs.length - 2] === s) runs[runs.length - 1]++
    else runs.push(s, 1)
  const entities = ((root.entities ?? []) as NbtCompound[]).map((e) => ({
    pos: Array.from(e.pos as number[]) as [number, number, number],
    blockPos: Array.from(e.blockPos as number[]) as [number, number, number],
    nbt: Object.fromEntries(Object.entries(plain(e.nbt) as NbtLike).filter(([k]) => MOB_KEYS.includes(k)))
  }))
  return { size, palette, runs, ...(nbt.length && { nbt }), ...(entities.length && { entities }) }
}
