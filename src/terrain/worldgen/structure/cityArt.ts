import type { NbtLike, PackedTemplate } from './templateFile'
import { paletteEntry } from './templateFile'

/**
 * 公开版的末地城零件（v36）：自己画的 20 块，尺寸、门的位置和原版的零件一样，所以同一套拼法（endCity.ts）能拼起来。
 * 有原版数据的时候用原版的模板；mod 用 data/minecraft/structure/end_city/*.json 可以换掉其中任何一块。
 *
 * 高度约定：桥的地板在零件的 y = 1，塔、房子的地板在 y = 0（桥比它们低一格放，所以接得平）。
 * 每座塔中间一根柱子，南面贴着梯子，从下爬到顶。
 */
type Cell = string

class Canvas {
  private readonly blocks = new Map<number, number>()
  private readonly palette: PackedTemplate['palette'] = []
  private readonly index = new Map<string, number>()
  private readonly nbt = new Map<number, NbtLike>()

  constructor(readonly w: number, readonly h: number, readonly d: number) {}

  private at(x: number, y: number, z: number): number {
    return (y * this.d + z) * this.w + x
  }
  set(x: number, y: number, z: number, c: Cell, nbt?: NbtLike): this {
    if (x < 0 || y < 0 || z < 0 || x >= this.w || y >= this.h || z >= this.d) return this
    let k = this.index.get(c)
    if (k === undefined) {
      this.index.set(c, (k = this.palette.length))
      this.palette.push(paletteEntry(c))
    }
    this.blocks.set(this.at(x, y, z), k)
    if (nbt) this.nbt.set(this.at(x, y, z), nbt)
    else this.nbt.delete(this.at(x, y, z))
    return this
  }
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: Cell): this {
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.set(x, y, z, c)
    return this
  }
  /** 一圈墙：四角是柱子 */
  ring(a: number, b: number, y0: number, y1: number, wall: Cell, corner: Cell = PILLAR): this {
    for (let y = y0; y <= y1; y++)
      for (let i = a; i <= b; i++) {
        const c = i === a || i === b ? corner : wall
        this.set(i, y, a, c).set(i, y, b, c).set(a, y, i, c).set(b, y, i, c)
      }
    return this
  }
  /** 四面往外挑的一圈楼梯（up：倒过来贴在上面的） */
  eave(a: number, b: number, y: number, up: boolean): this {
    const half = up ? 'top' : 'bottom'
    for (let i = a; i <= b; i++) {
      this.set(i, y, a, stairs('south', half)).set(i, y, b, stairs('north', half))
      if (i > a && i < b) this.set(a, y, i, stairs('east', half)).set(b, y, i, stairs('west', half))
    }
    return this
  }
  mark(x: number, y: number, z: number, metadata: string): this {
    return this.set(x, y, z, 'structure_block[mode=data]', { id: 'minecraft:structure_block', mode: 'DATA', metadata })
  }
  chest(x: number, y: number, z: number, facing: string): this {
    return this.set(x, y, z, `chest[facing=${facing}]`, { id: 'minecraft:chest', Items: [] }).mark(x, y + 1, z, 'Chest')
  }
  /** 塔心：一根柱子，南面是梯子 */
  climb(c: number, y0: number, y1: number): this {
    return this.fill(c, y0, c, c, y1, c, PILLAR).fill(c, y0, c + 1, c, y1, c + 1, 'ladder[facing=south]')
  }
  done(): PackedTemplate {
    const cells = [...this.blocks].sort(([a], [b]) => a - b)
    const pos = (i: number): [number, number, number] => [i % this.w, Math.floor(i / (this.w * this.d)), Math.floor(i / this.w) % this.d]
    return { size: [this.w, this.h, this.d], palette: this.palette, blocks: cells.map(([i, k]) => [...pos(i), k]), nbt: [...this.nbt].map(([i, n]) => [...pos(i), n]) }
  }
}

const AIR = 'air'
const PURPUR = 'purpur_block'
const PILLAR = 'purpur_pillar[axis=y]'
const BRICK = 'end_stone_bricks'
const GLASS = 'magenta_stained_glass'
const stairs = (facing: string, half = 'bottom'): Cell => `purpur_stairs[facing=${facing},half=${half}]`
const slab = (type: string): Cell => `purpur_slab[type=${type}]`
const rod = (facing: string): Cell => `end_rod[facing=${facing}]`

/** 房间的墙：下面一圈末地石砖，中间隔一格一扇窗 */
function walls(c: Canvas, a: number, b: number, y: number): Canvas {
  c.ring(a, b, y, y + 2, BRICK)
  for (let i = a + 2; i < b - 1; i += 3) for (const [x, z] of [[i, a], [i, b], [a, i], [b, i]]) c.set(x, y + 1, z, GLASS)
  return c
}

/** 楼上的一层：w×8×w，下面 4 格是楼下那间（只加一架梯子和挑出来的屋檐），上面 4 格是自己的 */
function storey(w: number, ladderX: number, guards: number, chests: boolean): Canvas {
  const c = new Canvas(w, 8, w)
  const e = w - 1
  c.eave(1, e - 1, 3, true)
  c.fill(1, 4, 1, e - 1, 4, e - 1, PURPUR)
  for (let i = 0; i < w; i++) for (const [x, z] of [[i, 0], [i, e], [0, i], [e, i]]) c.set(x, 4, z, slab('top'))
  c.fill(ladderX, 1, 3, ladderX, 4, 3, 'ladder[facing=south]')
  walls(c, 1, e - 1, 5)
  for (const [x, z, f] of [[0, 1, 'west'], [e, 1, 'east'], [0, e - 1, 'west'], [e, e - 1, 'east']] as const) c.set(x, 6, z, rod(f))
  if (guards > 0) c.mark(e - 2, 6, e - 2, 'Sentry')
  if (guards > 1) c.mark(2, 6, e - 2, 'Sentry')
  if (chests) c.chest(w / 2 - 1, 5, e - 2, 'north').chest(w / 2, 5, e - 2, 'north')
  return c
}

/** 屋顶：一层板，四边一圈垛口 */
function roof(w: number, rods: boolean): Canvas {
  const c = new Canvas(w, 2, w)
  const e = w - 1
  c.eave(0, e, 0, true).fill(1, 0, 1, e - 1, 0, e - 1, PURPUR).fill(1, 1, 1, e - 1, 1, e - 1, AIR)
  for (let i = 0; i < w; i++) for (const [x, z] of [[i, 0], [i, e], [0, i], [e, i]]) c.set(x, 1, z, i % 2 ? AIR : slab('bottom'))
  if (rods) for (const x of [0, e]) for (const z of [0, e]) c.set(x, 1, z, rod('up'))
  return c
}

/** 细塔的一截：7×h×7，外面一圈空着 */
function shaft(h: number, y0: number, floors: readonly number[]): Canvas {
  const c = new Canvas(7, h, 7)
  c.fill(0, y0, 0, 6, h - 1, 6, AIR).ring(1, 5, y0, h - 1, PURPUR)
  for (const y of floors) c.fill(2, y, 2, 4, y, 4, BRICK)
  const mid = y0 + 2
  for (const [x, z] of [[3, 1], [3, 5], [1, 3], [5, 3]]) c.set(x, mid, z, GLASS)
  return c.climb(3, 0, h - 1)
}

/** 桥的横截面：地板、栏杆、下面的梁；y 是地板的高度 */
function deck(c: Canvas, z: number, y: number): Canvas {
  c.fill(0, y, z, 4, y, z, PURPUR).fill(1, y + 1, z, 3, c.h - 1, z, AIR)
  c.set(0, y - 1, z, stairs('east', 'top')).set(4, y - 1, z, stairs('west', 'top'))
  for (const x of [0, 4]) c.fill(x, y + 1, z, x, c.h - 1, z, AIR).set(x, y + 1, z, BRICK)
  return c
}

const DRAW: Record<string, () => Canvas> = {
  base_floor() {
    const c = new Canvas(10, 4, 10)
    c.fill(0, 0, 0, 9, 3, 9, AIR).fill(1, 0, 1, 8, 0, 8, PURPUR).fill(3, 0, 9, 6, 0, 9, PURPUR)
    walls(c, 1, 8, 1)
    c.fill(4, 1, 8, 5, 2, 8, AIR).set(3, 2, 9, rod('south')).set(6, 2, 9, rod('south'))
    return c
  },
  base_roof: () => roof(12, true),
  second_floor_1: () => storey(12, 3, 0, false),
  second_floor_2: () => storey(12, 3, 1, false),
  second_roof: () => roof(14, true),
  third_floor_1: () => storey(14, 10, 1, false),
  third_floor_2: () => storey(14, 10, 2, true),
  third_roof: () => roof(16, true),
  tower_base() {
    // 下面三格在楼里：只有柱子和梯子；第四格穿过屋顶
    return shaft(7, 3, [3])
  },
  tower_piece: () => shaft(4, 0, [0]),
  tower_floor: () => shaft(4, 0, [0, 2]),
  tower_top() {
    const c = new Canvas(9, 5, 9)
    c.fill(0, 1, 0, 8, 4, 8, AIR).eave(0, 8, 0, true).fill(1, 0, 1, 7, 0, 7, PURPUR).climb(4, 0, 0)
    for (const x of [1, 7]) for (const z of [1, 7]) c.fill(x, 1, z, x, 3, z, PILLAR)
    for (let i = 2; i < 7; i++) for (const [x, z] of [[i, 1], [i, 7], [1, i], [7, i]]) c.set(x, 1, z, slab('bottom'))
    c.fill(1, 4, 1, 7, 4, 7, slab('bottom')).fill(3, 4, 3, 5, 4, 5, PURPUR).mark(4, 1, 4, 'Sentry')
    return c
  },
  fat_tower_base() {
    const c = new Canvas(13, 4, 13)
    c.fill(3, 0, 3, 9, 0, 9, PURPUR).fill(4, 1, 4, 8, 3, 8, AIR).ring(3, 9, 1, 1, PURPUR)
    c.fill(3, 2, 3, 9, 3, 9, AIR).ring(2, 10, 2, 2, PURPUR).ring(3, 9, 2, 2, BRICK, BRICK).ring(1, 11, 3, 3, PURPUR).ring(2, 10, 3, 3, BRICK, BRICK)
    return c.climb(6, 0, 3)
  },
  fat_tower_middle() {
    const c = new Canvas(13, 8, 13)
    c.fill(1, 0, 1, 11, 7, 11, AIR).ring(1, 11, 0, 7, PURPUR)
    c.fill(2, 0, 2, 10, 0, 10, BRICK)
    // 半空一圈走廊，中间是空的
    c.fill(2, 4, 2, 10, 4, 10, PURPUR).fill(4, 4, 4, 8, 4, 8, AIR).fill(6, 4, 8, 6, 4, 8, slab('top'))
    for (const i of [3, 9]) for (const [x, z] of [[i, 1], [i, 11], [1, i], [11, i]]) c.fill(x, 1, z, x, 2, z, GLASS).fill(x, 6, z, x, 6, z, GLASS)
    for (const x of [1, 11]) for (const z of [1, 11]) c.set(x, 7, z, PURPUR)
    return c.climb(6, 0, 7).mark(3, 5, 3, 'Sentry').mark(9, 1, 9, 'Sentry')
  },
  fat_tower_top() {
    const c = new Canvas(17, 6, 17)
    c.fill(1, 1, 1, 15, 5, 15, AIR).eave(1, 15, 0, true).fill(2, 0, 2, 14, 0, 14, PURPUR).climb(8, 0, 0)
    for (let i = 1; i <= 15; i++) for (const [x, z] of [[i, 1], [i, 15], [1, i], [15, i]]) c.set(x, 1, z, i % 2 ? PURPUR : slab('bottom'))
    walls(c, 4, 12, 1).ring(4, 12, 4, 4, PURPUR).fill(7, 1, 12, 9, 2, 12, AIR).fill(3, 5, 3, 13, 5, 13, slab('bottom')).fill(6, 5, 6, 10, 5, 10, PURPUR)
    c.chest(6, 1, 5, 'south').chest(10, 1, 5, 'south').set(8, 1, 5, 'ender_chest[facing=south]')
    return c.mark(5, 1, 11, 'Sentry').mark(11, 1, 5, 'Sentry').mark(3, 1, 8, 'Sentry')
  },
  bridge_piece() {
    const c = new Canvas(5, 6, 4)
    for (let z = 0; z < 4; z++) deck(c, z, 1)
    for (const x of [0, 4]) c.set(x, 3, 1, rod('up'))
    return c
  },
  bridge_end() {
    const c = new Canvas(5, 6, 2)
    for (let z = 0; z < 2; z++) {
      deck(c, z, 1)
      for (const x of [0, 4]) c.fill(x, 2, z, x, 4, z, PILLAR)
      c.fill(0, 5, z, 4, 5, z, PURPUR).set(1, 4, z, stairs('west', 'top')).set(3, 4, z, stairs('east', 'top'))
    }
    return c
  },
  bridge_steep_stairs() {
    const c = new Canvas(5, 7, 4)
    c.fill(0, 0, 0, 4, 6, 3, AIR)
    for (let z = 0; z < 4; z++) {
      const y = 5 - z
      c.fill(0, y - 1, z, 4, y - 1, z, PURPUR).fill(1, y, z, 3, y, z, stairs('north'))
      for (const x of [0, 4]) c.set(x, y, z, BRICK).set(x, y + 1, z, slab('bottom'))
    }
    return c
  },
  bridge_gentle_stairs() {
    const c = new Canvas(5, 7, 8)
    c.fill(0, 0, 0, 4, 6, 7, AIR)
    for (let z = 0; z < 8; z++) {
      const y = 5 - (z >> 1)
      c.fill(0, y - 1, z, 4, y - 1, z, PURPUR).fill(1, y, z, 3, y, z, slab(z % 2 ? 'bottom' : 'double'))
      for (const x of [0, 4]) c.set(x, y, z, BRICK)
      if (z % 4 === 1) for (const x of [0, 4]) c.set(x, y + 1, z, rod('up'))
    }
    return c
  },
  ship() {
    // 一条方头平底的帆船，船头朝北
    const c = new Canvas(13, 24, 29)
    /** 这一层、这个位置的船身半宽；−1 是船外面 */
    const half = (y: number, z: number): number => {
      const bow = Math.min(5, Math.floor((z - 2) * 0.9)) // 船头收尖
      const stern = Math.min(5, 28 - z + 3)
      return z < 2 || z > 27 ? -1 : Math.min(bow, stern) - Math.max(0, 5 - y)
    }
    for (let y = 2; y <= 8; y++)
      for (let z = 0; z < 29; z++) {
        const k = half(y, z)
        for (let x = -k; x <= k && k >= 0; x++) {
          const edge = Math.abs(x) === k || half(y, z - 1) < Math.abs(x) || half(y, z + 1) < Math.abs(x) || half(y - 1, z) < Math.abs(x)
          c.set(6 + x, y, z, y === 8 || (edge && y !== 6) ? PURPUR : edge ? BRICK : y < 4 ? 'obsidian' : AIR)
        }
      }
    // 龙骨
    for (let z = 6; z < 27; z++) c.set(6, 1, z, 'purpur_pillar[axis=z]')
    // 船舷、船头的撞角
    for (let z = 2; z < 28; z++) {
      const k = half(8, z)
      if (k < 0) continue
      const out = half(8, z - 1)
      for (let x = k; x > Math.min(out, k - 1) && x >= 0; x--) c.set(6 + x, 9, z, z % 3 ? slab('bottom') : BRICK).set(6 - x, 9, z, z % 3 ? slab('bottom') : BRICK)
    }
    for (let i = -5; i <= 5; i++) c.set(6 + i, 9, 27, BRICK)
    c.set(6, 9, 2, PILLAR).set(6, 10, 2, PURPUR).set(6, 10, 1, PURPUR).set(6, 10, 0, 'dragon_wall_head[facing=north]')
    // 船尾楼：一间开着门的小屋，里面有酿造台
    for (let y = 9; y <= 12; y++) for (let z = 21; z <= 26; z++) for (let x = 2; x <= 10; x++) c.set(x, y, z, y === 12 ? PURPUR : x === 2 || x === 10 || z === 21 || z === 26 ? (y === 10 && (x + z) % 2 ? GLASS : BRICK) : AIR)
    c.fill(6, 9, 21, 6, 10, 21, AIR).set(4, 9, 25, PURPUR)
    c.set(4, 10, 25, 'brewing_stand[has_bottle_0=true,has_bottle_1=false,has_bottle_2=true]', {
      id: 'minecraft:brewing_stand', BrewTime: 0, Fuel: 0,
      Items: [0, 2].map((Slot) => ({ Slot, count: 1, id: 'minecraft:potion', components: { 'minecraft:potion_contents': { potion: 'minecraft:strong_healing' } } }))
    })
    for (let x = 2; x <= 10; x += 2) c.set(x, 13, 26, slab('bottom')).set(x, 13, 21, slab('bottom'))
    // 下舱的入口：小屋里的梯子
    c.fill(8, 4, 25, 8, 8, 25, 'ladder[facing=north]').fill(8, 4, 26, 8, 8, 26, PURPUR)
    // 舱里：两个箱子，中间墙上挂着鞘翅
    c.fill(2, 4, 9, 10, 7, 9, PURPUR).fill(6, 5, 9, 6, 6, 9, BRICK)
    c.chest(5, 4, 10, 'south').chest(7, 4, 10, 'south').mark(6, 5, 10, 'Elytra')
    c.set(6, 7, 14, rod('down')).set(6, 7, 20, rod('down'))
    // 桅杆和两面帆
    c.fill(6, 9, 12, 6, 22, 12, PILLAR).set(6, 23, 12, rod('up'))
    for (const [y0, y1, w] of [[11, 15, 5], [17, 20, 4]] as const) {
      c.fill(6 - w, y1 + 1, 12, 6 + w, y1 + 1, 12, 'purpur_pillar[axis=x]')
      for (let y = y0; y <= y1; y++) for (let x = -w; x <= w; x++) c.set(6 + x, y, 11, Math.abs(x) === w || y === y0 ? BRICK : GLASS)
    }
    return c.mark(6, 4, 17, 'Sentry').mark(6, 13, 24, 'Sentry').mark(4, 9, 6, 'Sentry')
  }
}

const made = new Map<string, PackedTemplate>()
/** minecraft:end_city/ship → 自己画的那块；不是末地城的零件返回 undefined */
export function cityArt(id: string): PackedTemplate | undefined {
  const name = id.startsWith('minecraft:end_city/') ? id.slice(19) : ''
  if (!Object.hasOwn(DRAW, name)) return undefined
  let t = made.get(name)
  if (!t) made.set(name, (t = DRAW[name]().done()))
  return t
}
