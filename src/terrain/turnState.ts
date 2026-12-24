import { STATE_COUNT, STATES } from './blocks'
import { stateAt } from './states'

/**
 * 方块状态转 90°、180°、270°（v32，原版 BlockState.rotate）：楼梯换个朝向，栅栏换几面连着。
 *
 * 原版每种方块自己写怎么转，写来写去就这几样，按属性的名字认就行：
 *   facing / axis / rotation（告示牌 0..15）/ north east south west（栅栏、墙、藤蔓）/ shape（铁轨）/ orientation（拼图方块、合成器）
 * 门的左右、楼梯的拐角、箱子的左右半边是相对自己说的，转了也不变。
 *
 * 和原版逐个状态对过（tests/fixtures/bastion32.json 的 turn）。
 */

/** 顺时针转几个 90°。顺序和原版 Rotation 一样 */
export type Rot = 0 | 1 | 2 | 3

const RING = ['north', 'east', 'south', 'west']
/** 一个方向转 r 个 90°；上下不变 */
export const turnDir = (d: string, r: Rot): string => {
  const i = RING.indexOf(d)
  return i < 0 ? d : RING[(i + r) % 4]
}
/** 铁轨：north_south、ascending_east、south_east…… */
function turnRail(v: string, r: Rot): string {
  if (v.startsWith('ascending_')) return `ascending_${turnDir(v.slice(10), r)}`
  const [a, b] = v.split('_').map((d) => turnDir(d, r))
  // 名字里南北总写在前面
  if (/north|south/.test(a) && /north|south/.test(b)) return 'north_south'
  if (/east|west/.test(a) && /east|west/.test(b)) return 'east_west'
  return /north|south/.test(a) ? `${a}_${b}` : `${b}_${a}`
}

/** 动力、探测、激活铁轨转 180°：原版漏写了一个 return，平着的会变成横过来（1.21.4 还是这样），照它的来 */
const turnBooster = (v: string): string => (v === 'north_south' ? 'east_west' : v === 'east_west' ? 'north_south' : turnRail(v, 2))
/** 有四面、但原版没写怎么转的 */
const STUCK = /^minecraft:(fire|chorus_plant)$/

const tables: (Uint16Array | null)[] = [null, null, null]

/** 转 r 个 90° 以后的状态：下标是原来的编号 */
export function turned(r: Rot): Uint16Array | null {
  if (r === 0) return null
  const have = tables[r - 1]
  if (have) return have
  const out = new Uint16Array(STATE_COUNT)
  for (let b = 0; b < STATES.defs.length; b++) {
    const d = STATES.defs[b]
    // 每个属性：第 i 个取值转完是第几个
    const maps = d.props.map(([name, values]): number[] | null => {
      const to = (f: (v: string) => string) => values.map((v, i) => { const j = values.indexOf(f(v)); return j < 0 ? i : j })
      if (name === 'facing') return to((v) => turnDir(v, r))
      if (name === 'axis') return to((v) => (r === 2 || v === 'y' ? v : v === 'x' ? 'z' : 'x'))
      if (name === 'rotation') return to((v) => String((Number(v) + r * 4) % 16))
      if (name === 'shape' && values.includes('ascending_north')) return to((v) => (r === 2 && !values.includes('south_east') ? turnBooster(v) : turnRail(v, r)))
      if (name === 'orientation') return to((v) => v.split('_').map((q) => turnDir(q, r)).join('_'))
      return null
    })
    // 四面的连接：转完以后的 east 是原来的 north……
    const sides = RING.map((s) => d.props.findIndex(([n]) => n === s))
    const ring = sides.every((i) => i >= 0) && !STUCK.test(d.name)
    for (let i = 0; i < d.count; i++) {
      const v = d.props.map(([, values], k) => Math.floor(i / d.stride[k]) % values.length)
      const w = v.map((x, k) => maps[k]?.[x] ?? x)
      if (ring) for (let k = 0; k < 4; k++) w[sides[(k + r) % 4]] = v[sides[k]]
      out[stateAt(STATES, b, i)] = stateAt(STATES, b, w.reduce((s, x, k) => s + x * d.stride[k], 0))
    }
  }
  return (tables[r - 1] = out)
}
