import type { AABB } from '../control/physics'
import { modBlocks } from '../mod/content'
import { cos as mthCos } from './worldgen/math/Mth'
import { NEEDS_SUPPORT, survives } from './plants'
import { BLOCK_BY_NAME, BLOCK_OF, BlockType, COLLISION, NAME_BY_STATE, propOf, STATE_COUNT, STURDY, withState } from './blocks'
import { ACTIVATOR_RAIL, DETECTOR_RAIL, isRail, isSlope, isStraight, placeRail, POWERED_RAIL, railLinks, railPower, railsAround, shapeOf, type RailWorld } from './rails'
import { DIR_NAMES, DIR_VEC, Dir, inTag, neighborUpdates, opposite, updateShape, type PlaceWorld } from './placement'
import { createMoving, facingOf, fitsHead, headState, isMovingState, isPistonBase, isPushable, movingState, PISTON_HEAD, Push, pushEntities, pushReaction, resolvePush, STICKY_PISTON, type Cell, type Moving, type PushBody, type PushWorld } from './piston'
import { broke, event } from '../sound/blocks'
import { soundAt, within } from '../sound/bus'

/**
 * 红石（v9.1）：移植自原版 1.21.4 的 RedStoneWireBlock、RedstoneTorchBlock、LeverBlock、ButtonBlock、DiodeBlock（中继器）、
 * RedstoneLampBlock、DoorBlock / TrapDoorBlock / FenceGateBlock 的红石部分、PistonBaseBlock，以及 Level 里的信号查询。
 *
 * 信号有两种（原版的叫法是 signal 和 direct signal，玩家习惯叫“弱充能”和“强充能”）：
 *   getSignal(方块, 方向)        方块往这个方向“发”多少信号（0..15）。拉杆、红石块对 6 个方向都发；
 *                                 火把不往它插着的那个方块发；中继器只往前发；红石线只往它连着的方向和下面发
 *   getDirectSignal(方块, 方向)  能“穿过”实心方块的信号：拉杆给它贴着的方块，火把给头顶的方块，红石线给脚下和指着的方块
 * 实心方块（导体）自己不发信号，但被强充能时，对所有方向发出它收到的最大强充能（原版 Level.getSignal）。
 *
 * 方向的约定和原版一样：getSignal(邻居, d) 里 d 是“从收信号的方块指向邻居”的方向。
 *
 * 更新的方式也照原版：一格变了，通知它周围的方块（neighborChanged）；红石线、灯、门这些马上重新算，
 * 火把、中继器、灯熄灭、按钮弹起要等几个 tick（计划刻）。原版通知的范围是“这一格的邻居，以及邻居的邻居”，
 * 这里一律通知曼哈顿距离 2 以内的格子，多通知的那些重新算一遍结果不变。
 *
 * v23：比较器、侦测器、压力板、标靶、阳光探测器，中继器锁定，火把烧坏，计划刻的先后（同一 tick 到期的按优先级，再按约的先后）。
 * 150 个电路逐 tick 和原版服务端对照过（tests/fixtures/circuits23.json）。
 */

export interface RedstoneWorld extends PlaceWorld {
  /** 写一格（会重建网格、更新光照、记改动） */
  set(x: number, y: number, z: number, s: number): void
  /** v21：通电的 TNT 点着了（方块已经拿掉） */
  prime?(x: number, y: number, z: number): void
  /** v22：发射器、投掷器该喷一次了 */
  dispense?(x: number, y: number, z: number, s: number): void
  /** v23：没了支撑，掉下来（方块已经拿掉） */
  drop?(x: number, y: number, z: number, s: number): void
  /** v23：比较器现在输出多少（方块状态里只有亮不亮，强度另外存） */
  output?(x: number, y: number, z: number): number
  setOutput?(x: number, y: number, z: number, power: number): void
  /** v23：这一格的容器有多满（0..15）；不是容器返回 null */
  fullness?(x: number, y: number, z: number, s: number): number | null
  /** v23：陷阱箱几个人开着 */
  openers?(x: number, y: number, z: number): number
  /** v23：mod 登记过的方块收到的信号变了 */
  signal?(x: number, y: number, z: number, s: number, power: number): void
  /** v23：压力板、按钮那一格里有几个什么 */
  pressing?(x: number, y: number, z: number, s: number): Pressing
  /** v25：(x, y, z) 的探测铁轨上有几辆矿车；第一辆能装东西的有多满（0..15，没有是 0） */
  carts?(x: number, y: number, z: number): { count: number; fullness: number }
  /** v24：正在动的方块存在哪；活塞旁边的实体；要推了，返回 false 就不推（mod） */
  moving?(x: number, y: number, z: number): Moving | null
  setMoving?(x: number, y: number, z: number, m: Moving | null): void
  near?(region: AABB): Iterable<PushBody>
  beforePiston?(x: number, y: number, z: number, facing: Dir, extending: boolean, cells: Cell[]): boolean
  /** v23：阳光探测器看到的天：天空光（扣掉天黑的程度）、太阳的角度；还不知道返回 null */
  sky?(x: number, y: number, z: number): { light: number; angle: number } | null
}

/** 压着的：一共几个实体、几个活的、几支箭 */
export interface Pressing {
  all: number
  living: number
  arrows: number
}

const nameOf = (s: number) => (NAME_BY_STATE[s] ?? '').slice(10)
const is = (s: number, re: RegExp) => re.test(nameOf(s))
const prop = (s: number, k: string) => propOf(s, k)
const on = (s: number, k: string) => propOf(s, k) === 'true'
const dirByName = (n: string | undefined): Dir => DIR_NAMES.indexOf(n as (typeof DIR_NAMES)[number]) as Dir
const key = (x: number, y: number, z: number) => `${x},${y},${z}`
/** 同一格排第二次时，键后面加的 */
const AGAIN = '+'

const isWire = (s: number) => is(s, /^redstone_wire$/)
const isTorch = (s: number) => is(s, /^redstone_(wall_)?torch$/)
const isRepeater = (s: number) => is(s, /^repeater$/)
const isComparator = (s: number) => is(s, /^comparator$/)
const isDiode = (s: number) => isRepeater(s) || isComparator(s)
const OBSERVER = BLOCK_BY_NAME['minecraft:observer']
const isObserver = (s: number) => BLOCK_OF[s] === OBSERVER
const isPlate = (s: number) => is(s, /_pressure_plate$/)
const isButton = (s: number) => is(s, /_button$/)
const isDispenser = (s: number) => is(s, /^(dispenser|dropper)$/)

/** mod 方块（v23）：mod.json 里写了 redstone（发多少信号）、comparator（比较器读到多少）的；数字，或者拿哪个属性当强度 */
const MOD_SIGNAL = new Map<number, number | string>()
const MOD_ANALOG = new Map<number, number | string>()
for (const m of modBlocks()) {
  if (m.redstone !== undefined) MOD_SIGNAL.set(BLOCK_BY_NAME[m.id], m.redstone)
  if (m.comparator !== undefined) MOD_ANALOG.set(BLOCK_BY_NAME[m.id], m.comparator)
}
function modPower(s: number, from: number | string): number {
  const v = typeof from === 'number' ? from : prop(s, from)
  return Math.min(Math.max(v === 'true' ? 15 : Number(v) || 0, 0), 15)
}

/**
 * 原版 isRedstoneConductor：完整的、不透明的方块能“导”强充能。
 * 原版默认是“碰撞箱是完整方块”，玻璃、树叶、红石块、侦测器、活塞、萤石、TNT 等改成了不导（v23 起每个状态和原版对照过）
 */
export function isConductor(s: number): boolean {
  // 灵魂沙、泥巴矮一点，原版写明了照样导
  if (is(s, /^(soul_sand|mud)$/)) return true
  return COLLISION[s] === 1 && !is(s, /glass|leaves|^redstone_block$|observer|piston|^ice$|frosted_ice|honey_block|^glowstone$|sea_lantern|beacon|chorus_flower|^tnt$|copper_(grate|bulb)$/)
}

/** 原版 isSignalSource：会发信号的方块（红石线连向它们） */
export function isSignalSource(s: number): boolean {
  return MOD_SIGNAL.has(BLOCK_OF[s]) || isWire(s) || isTorch(s) || isRepeater(s) || isButton(s) || is(s, /^(lever|redstone_block|lightning_rod|comparator|observer|target|daylight_detector|.*pressure_plate|tripwire_hook|trapped_chest|lectern|detector_rail|jukebox|sculk_sensor|calibrated_sculk_sensor)$/)
}

// ---------------------------------------------------------------- 信号

/** 拉杆、按钮连着的方向（原版 FaceAttachedHorizontalDirectionalBlock.getConnectedDirection 的反方向 = 从它指向贴着的方块……这里直接按原版的写法） */
function attachedDir(s: number): Dir {
  const face = prop(s, 'face')
  return face === 'floor' ? Dir.up : face === 'ceiling' ? Dir.down : dirByName(prop(s, 'facing'))
}

/**
 * 红石线算自己的强度时，别的红石线不给它“强充能”（原版的 shouldSignal = false），
 * 否则两根线会通过脚下的方块互相充能、永远不灭
 */
let wiresGivePower = true

/** 原版 BlockState.getSignal：方块 s（在 x,y,z）往方向 d 的反方向发多少信号（d 从收信号的一方指向 s） */
function getSignal(w: PlaceWorld, x: number, y: number, z: number, s: number, d: Dir): number {
  if (s === BlockType.air) return 0
  if (isWire(s)) {
    if (!wiresGivePower || d === Dir.down) return 0
    const power = Number(prop(s, 'power'))
    if (power === 0) return 0
    if (d === Dir.up) return power
    const conn = wireConnections(w, x, y, z, s)
    return conn[opposite(d)] !== 'none' ? power : 0
  }
  const mod = MOD_SIGNAL.size ? MOD_SIGNAL.get(BLOCK_OF[s]) : undefined
  if (mod !== undefined) return modPower(s, mod)
  const name = nameOf(s)
  if (name === 'redstone_block') return 15
  if (name === 'lever' || isButton(s)) return on(s, 'powered') ? 15 : 0
  if (name === 'redstone_torch') return on(s, 'lit') && d !== Dir.up ? 15 : 0
  if (name === 'redstone_wall_torch') return on(s, 'lit') && dirByName(prop(s, 'facing')) !== d ? 15 : 0
  if (isRepeater(s)) return on(s, 'powered') && dirByName(prop(s, 'facing')) === d ? 15 : 0
  if (name === 'lightning_rod' || name === 'tripwire_hook' || name === 'lectern' || name === 'detector_rail') return on(s, 'powered') ? 15 : 0 // v20：被雷劈了 8 tick
  // v23
  if (name === 'comparator') return on(s, 'powered') && dirByName(prop(s, 'facing')) === d ? ((w as RedstoneWorld).output?.(x, y, z) ?? 0) : 0
  if (name === 'observer') return on(s, 'powered') && dirByName(prop(s, 'facing')) === d ? 15 : 0
  if (name === 'calibrated_sculk_sensor' && dirByName(prop(s, 'facing')) === d) return 0 // 正面是用来调频率的
  if (isPlate(s) || /^(target|daylight_detector|(calibrated_)?sculk_sensor)$/.test(name)) return plateSignal(s)
  if (name === 'trapped_chest') return Math.min((w as RedstoneWorld).openers?.(x, y, z) ?? 0, 15)
  return 0
}

/** 压力板：0 / 15，测重的看 power */
const plateSignal = (s: number) => (prop(s, 'power') !== undefined ? Number(prop(s, 'power')) : on(s, 'powered') ? 15 : 0)

/** 原版 BlockState.getDirectSignal：强充能 */
function getDirectSignal(w: PlaceWorld, x: number, y: number, z: number, s: number, d: Dir): number {
  if (s === BlockType.air) return 0
  if (isWire(s)) return wiresGivePower ? getSignal(w, x, y, z, s, d) : 0
  const name = nameOf(s)
  if (name === 'lever' || isButton(s)) return on(s, 'powered') && attachedDir(s) === d ? 15 : 0
  if (isTorch(s)) return d === Dir.down ? getSignal(w, x, y, z, s, d) : 0
  if (isDiode(s) || name === 'observer') return getSignal(w, x, y, z, s, d)
  if (isPlate(s) || /^(trapped_chest|detector_rail|(calibrated_)?sculk_sensor|lectern)$/.test(name)) return d === Dir.up ? getSignal(w, x, y, z, s, d) : 0
  if (name === 'tripwire_hook') return on(s, 'powered') && dirByName(prop(s, 'facing')) === d ? 15 : 0
  if (name === 'lightning_rod') return on(s, 'powered') && dirByName(prop(s, 'facing')) === d ? 15 : 0
  return 0
}

/** 原版 Level.getDirectSignalTo：(x,y,z) 收到的最大强充能 */
function directSignalTo(w: PlaceWorld, x: number, y: number, z: number): number {
  let m = 0
  for (let d = 0; d < 6 && m < 15; d++) {
    const [dx, dy, dz] = DIR_VEC[d]
    const n = w.get(x + dx, y + dy, z + dz)
    if (n !== null) m = Math.max(m, getDirectSignal(w, x + dx, y + dy, z + dz, n, d as Dir))
  }
  return m
}

/** 原版 Level.getSignal(pos, d)：(x,y,z) 这一格往 d 的反方向发出的信号；实心方块转发它收到的强充能 */
export function signalAt(w: PlaceWorld, x: number, y: number, z: number, d: Dir): number {
  const s = w.get(x, y, z)
  if (s === null) return 0
  const i = getSignal(w, x, y, z, s, d)
  return isConductor(s) ? Math.max(i, directSignalTo(w, x, y, z)) : i
}

/** 原版 Level.getBestNeighborSignal：周围 6 格给 (x,y,z) 的最大信号 */
export function bestNeighborSignal(w: PlaceWorld, x: number, y: number, z: number, except?: Dir): number {
  let m = 0
  for (let d = 0; d < 6 && m < 15; d++) {
    if (d === except) continue
    const [dx, dy, dz] = DIR_VEC[d]
    m = Math.max(m, signalAt(w, x + dx, y + dy, z + dz, d as Dir))
  }
  return m
}

/**
 * 比较器能从这种方块状态读到多少（v23，原版 getAnalogOutputSignal，导出的表见测试）；读不了返回 null。
 * 容器不在这里，看 RedstoneWorld.fullness
 */
export function analogOf(s: number): number | null {
  const mod = MOD_ANALOG.size ? MOD_ANALOG.get(BLOCK_OF[s]) : undefined
  if (mod !== undefined) return modPower(s, mod)
  const n = nameOf(s)
  const num = (k: string) => Number(prop(s, k) ?? 0)
  if (n === 'cake') return (7 - num('bites')) * 2
  if (n.endsWith('candle_cake')) return 14
  if (n === 'composter' || n.endsWith('cauldron')) return n === 'lava_cauldron' ? 3 : num('level')
  if (n === 'beehive' || n === 'bee_nest') return num('honey_level')
  if (n === 'end_portal_frame') return on(s, 'eye') ? 15 : 0
  if (n === 'respawn_anchor') return Math.floor((num('charges') / 4) * 15)
  if (/^(waxed_)?(\w+_)?copper_bulb$/.test(n)) return on(s, 'lit') ? 15 : 0
  return null
}

/** 容器有多满（原版 AbstractContainerMenu.getRedstoneSignalFromContainer）：空的 0，有一个东西就至少是 1，全满才是 15 */
export function fullnessOf(slots: readonly ({ count: number } | null)[], max: (i: number) => number): number {
  let f = 0
  slots.forEach((st, i) => {
    if (st) f = Math.fround(f + Math.fround(st.count / Math.min(64, max(i))))
  })
  f = Math.fround(f / slots.length)
  return Math.floor(f * 14) + (f > 0 ? 1 : 0)
}

export const hasNeighborSignal = (w: PlaceWorld, x: number, y: number, z: number, except?: Dir) => bestNeighborSignal(w, x, y, z, except) > 0

// ---------------------------------------------------------------- 红石线

/** 原版 RedStoneWireBlock.shouldConnectTo：红石线连向哪些方块 */
function connectsTo(s: number, d: Dir | null): boolean {
  if (isWire(s)) return true
  if (isRepeater(s)) {
    const f = dirByName(prop(s, 'facing'))
    return d !== null && (f === d || f === opposite(d))
  }
  if (isObserver(s)) return d === dirByName(prop(s, 'facing'))
  return isSignalSource(s) && d !== null
}

/**
 * 原版 RedStoneWireBlock.getConnectionState：红石线 4 个方向是 none / side / up（爬上旁边方块的侧面）。
 * 只连了一边时延长成一条直线；一边都没连时是十字
 */
export function wireConnections(w: PlaceWorld, x: number, y: number, z: number, s?: number): Record<number, 'none' | 'side' | 'up'> {
  const above = w.get(x, y + 1, z) ?? BlockType.air
  const aboveOpen = !isConductor(above)
  const out: Record<number, 'none' | 'side' | 'up'> = {}
  for (const d of [Dir.north, Dir.east, Dir.south, Dir.west]) {
    const [dx, , dz] = DIR_VEC[d]
    const n = w.get(x + dx, y, z + dz) ?? BlockType.air
    let c: 'none' | 'side' | 'up' = 'side'
    // 原版 getConnectingSide：上面不是导体时，可以沿旁边方块的侧面爬上去 ——
    // 旁边方块的顶面能放红石线（顶面坚固，或者是漏斗、活板门），并且它上面就是红石线
    const up = w.get(x + dx, y + 1, z + dz) ?? BlockType.air
    if (aboveOpen && ((STURDY[n] >> Dir.up) & 1 || is(n, /hopper|trapdoor/)) && isWire(up)) c = (STURDY[n] >> opposite(d)) & 1 ? 'up' : 'side'
    else {
      const below = w.get(x + dx, y - 1, z + dz) ?? BlockType.air
      if (!connectsTo(n, d) && (isConductor(n) || !isWire(below))) c = 'none'
    }
    out[d] = c
  }
  // v23：点成了一个点的（右键），旁边没东西连就还是一个点
  if (s !== undefined && isDot(s) && [Dir.north, Dir.east, Dir.south, Dir.west].every((d) => out[d] === 'none')) return out
  const ns = out[Dir.north] !== 'none' || out[Dir.south] !== 'none'
  const ew = out[Dir.east] !== 'none' || out[Dir.west] !== 'none'
  if (!ew) {
    if (out[Dir.north] === 'none') out[Dir.north] = 'side'
    if (out[Dir.south] === 'none') out[Dir.south] = 'side'
  }
  if (!ns) {
    if (out[Dir.east] === 'none') out[Dir.east] = 'side'
    if (out[Dir.west] === 'none') out[Dir.west] = 'side'
  }
  return out
}

const SIDES = ['north', 'east', 'south', 'west'] as const
const isDot = (s: number) => isWire(s) && SIDES.every((d) => prop(s, d) === 'none')
const isCross = (s: number) => isWire(s) && SIDES.every((d) => prop(s, d) === 'side')
/** 四面都伸出去的样子（刚放下时从它开始算） */
export const wireCross = (s: number): number => withState(s, { north: 'side', east: 'side', south: 'side', west: 'side' })

/** 右键红石线（原版 RedStoneWireBlock.useWithoutItem）：十字和一个点来回换，点不给四周供电；连着别的线的点不动 */
export function toggleWire(w: PlaceWorld, x: number, y: number, z: number, s: number): number | null {
  if (!isCross(s) && !isDot(s)) return null
  const next = wireShape(w, x, y, z, isCross(s) ? withState(s, { north: 'none', east: 'none', south: 'none', west: 'none' }) : wireCross(s))
  return next === s ? null : next
}

/** 红石线的形状（给 placement.updateShape 用） */
export function wireShape(w: PlaceWorld, x: number, y: number, z: number, s: number): number {
  const c = wireConnections(w, x, y, z, s)
  return withState(s, { north: c[Dir.north], east: c[Dir.east], south: c[Dir.south], west: c[Dir.west] })
}

/** 原版 RedStoneWireBlock.calculateTargetStrength：周围的信号（不算红石线），和相邻红石线（含上下台阶）减 1 */
function wireStrength(w: PlaceWorld, x: number, y: number, z: number): number {
  wiresGivePower = false
  const i = bestNeighborSignal(w, x, y, z)
  wiresGivePower = true
  if (i >= 15) return i
  let j = 0
  const wirePower = (s: number | null) => (s !== null && isWire(s) ? Number(prop(s, 'power')) : 0)
  const aboveConductor = isConductor(w.get(x, y + 1, z) ?? BlockType.air)
  for (const d of [Dir.north, Dir.east, Dir.south, Dir.west]) {
    const [dx, , dz] = DIR_VEC[d]
    const n = w.get(x + dx, y, z + dz)
    j = Math.max(j, wirePower(n))
    if (n !== null && isConductor(n)) {
      if (!aboveConductor) j = Math.max(j, wirePower(w.get(x + dx, y + 1, z + dz)))
    } else j = Math.max(j, wirePower(w.get(x + dx, y - 1, z + dz)))
  }
  return Math.max(i, j - 1)
}

// ---------------------------------------------------------------- 更新

/** 按钮按下去多久弹起（原版：石头 20 tick，木头 30 tick） */
const PLATE_TICKS = (s: number) => (is(s, /weighted/) ? 10 : 20)
/** 只有活的才压得动石头的 */
const STONE_PLATE = /^(stone|polished_blackstone)_pressure_plate$/
const buttonTicks = (s: number) => (is(s, /^(stone|polished_blackstone)_button$/) ? 20 : 30)

interface Scheduled {
  x: number
  y: number
  z: number
  block: number
  t: number
  priority: number
  order: number
}
const tickKey = (x: number, y: number, z: number, s: number) => `${x},${y},${z},${BLOCK_OF[s]}`

/** 实体碰到会有反应的：压力板、按钮。每个实体每 tick 要查几格，所以做成表 */
export const TOUCHABLE = Uint8Array.from({ length: STATE_COUNT }, (_, s) => (isPlate(s) || isButton(s) ? 1 : 0))
/** 读存档时要重新约计划刻的：压着的压力板、按钮，亮着的侦测器、标靶，阳光探测器（计划刻不存档） */
export const WAKES = Uint8Array.from({ length: STATE_COUNT }, (_, s) => (((isPlate(s) || is(s, /^target$/)) && plateSignal(s) > 0) || ((isButton(s) || isObserver(s)) && on(s, 'powered')) || is(s, /^daylight_detector$/) ? 1 : 0))

/** 压力板、按钮多大一块算压着：[x0, y0, z0, x1, y1, z1]，方块内坐标 */
export function touchBox(s: number): number[] {
  if (isPlate(s)) return [1 / 16, 0, 1 / 16, 15 / 16, 0.25, 15 / 16]
  const h = (on(s, 'powered') ? 1 : 2) / 16
  const f = dirByName(prop(s, 'facing'))
  const [a, b, c, d] = [5 / 16, 11 / 16, 6 / 16, 10 / 16]
  if (prop(s, 'face') !== 'wall') {
    const [y0, y1] = prop(s, 'face') === 'floor' ? [0, h] : [1 - h, 1]
    return f === Dir.north || f === Dir.south ? [a, y0, c, b, y1, d] : [c, y0, a, d, y1, b]
  }
  return f === Dir.north ? [a, c, 1 - h, b, d, 1] : f === Dir.south ? [a, c, 0, b, d, h] : f === Dir.west ? [1 - h, c, a, 1, d, b] : [0, c, a, h, d, b]
}

/** 没了支撑会掉、又归红石管的零件 */
const isPart = (s: number) => isWire(s) || isTorch(s) || isDiode(s) || isPlate(s) || isButton(s) || is(s, /^lever$|rail$/)

/** 阳光探测器：light 天空光减去天黑的程度，angle 太阳的角度（原版 getSunAngle，弧度） */
export function daylightPower(light: number, angle: number, inverted: boolean): number {
  let i = light
  if (inverted) i = 15 - i
  else if (i > 0) {
    // 早晚太阳斜着，要弱一些
    const to = angle < Math.fround(Math.PI) ? 0 : Math.fround(Math.PI * 2)
    const a = Math.fround(angle + Math.fround(Math.fround(to - angle) * Math.fround(0.2)))
    i = Math.round(Math.fround(i * mthCos(a)))
  }
  return Math.min(Math.max(i, 0), 15)
}

/**
 * 射中标靶的强度（原版 TargetBlock.getRedstoneStrength）：离那一面的正中多远（两个方向取大的），正中 15，边上 1。
 * d 是射中的那一面，(fx, fy, fz) 是射中的点在方块里的位置
 */
export function targetPower(d: Dir, fx: number, fy: number, fz: number): number {
  const off = [fx, fy, fz].map((v) => Math.abs(v - Math.floor(v) - 0.5))
  const axis = d < 2 ? 1 : d < 4 ? 2 : 0
  const far = Math.max(...off.filter((_, i) => i !== axis))
  return Math.max(1, Math.ceil(15 * Math.min(Math.max((0.5 - far) / 0.5, 0), 1)))
}

export { getSignal as signalOf, getDirectSignal as directSignalOf }

/** 只改了状态（亮了、开了）时，原版不通知旁边的（setBlock 的标志没有 1） */
const QUIET = (s: number) => is(s, /^(redstone_lamp|hopper|dispenser|dropper)$|door$|fence_gate$/)
/** 等着重新算的一格。direct：原版真的会通知到它；signal：是有信号的方块通知的；placed：自己刚放下 */
interface Pending {
  x: number
  y: number
  z: number
  direct: boolean
  signal: boolean
  placed: boolean
}
/** 通知谁的邻居；第 4 个是 true 时连它自己也通知 */
type Center = [number, number, number, true?]
/** 原版 NeighborUpdater.UPDATE_ORDER */
const UPDATE_ORDER = [4, 5, 0, 1, 2, 3] // 西 东 下 上 北 南（写数字：placement 和这个文件互相引用，这时候 Dir 还没有值）
const HERE: Cell[] = [[0, 0, 0]]
/**
 * 红石线的强度变了：自己和 6 个邻居，各自再通知一圈。原版把这 7 格放进 HashSet 再遍历，先后由坐标的哈希决定
 * ——所以同一个电路换个地方摆，两个活塞谁先动可能不一样，这是原版出了名的毛病，这里也照样
 */
function wireOrder(x: number, y: number, z: number): Cell[] {
  const bucket = ([dx, dy, dz]: Cell) => {
    const h = (Math.imul((y + dy + Math.imul(z + dz, 31)) | 0, 31) + x + dx) | 0
    return (h ^ (h >>> 16)) & 15
  }
  return [...HERE, ...(DIR_VEC as Cell[])].map((c): [Cell, number] => [c, bucket(c)]).sort((a, b) => a[1] - b[1]).map(([c]) => c)
}
/** 这一格从 was 变成 now，原版通知哪几格的邻居（相对坐标）；was 不知道就只看 now */
function notifies(was: number | undefined, now: number, x: number, y: number, z: number): Center[] {
  const kept = was !== undefined && BLOCK_OF[was] === BLOCK_OF[now]
  if (kept && QUIET(now)) return []
  const out: Center[] = []
  // v25：动力铁轨这些通电、断电：下面那格周围也通知，坡还有上面那格周围
  if (kept && isRail(now) && prop(was, 'powered') !== prop(now, 'powered')) out.push([0, -1, 0], ...(isSlope(shapeOf(now)) ? [[0, 1, 0] as Center] : []))
  for (const s of kept || was === undefined ? [now] : [was, now]) {
    if (isWire(s)) {
      if (kept && prop(was, 'power') === prop(now, 'power')) return []
      return wireOrder(x, y, z)
    }
    if (isTorch(s)) return [...HERE, ...(DIR_VEC as Cell[])]
    if (isDiode(s) || (isObserver(s) && (kept || on(s, 'powered')))) {
      const [dx, dy, dz] = DIR_VEC[facingOf(s)]
      // 亮、灭只通知前面那一格和它的邻居
      out.push([-dx, -dy, -dz, true])
      if (kept) return out
    } else if (is(s, /^lever$|_button$/)) {
      const [dx, dy, dz] = DIR_VEC[attachedDir(s)]
      out.push([-dx, -dy, -dz])
    } else if (isPlate(s) || is(s, /^(trapped_chest|lectern|(calibrated_)?sculk_sensor)$/)) out.push([0, -1, 0])
    else if (is(s, /^(lightning_rod|tripwire_hook)$/)) {
      const [dx, dy, dz] = DIR_VEC[facingOf(s)]
      out.push([-dx, -dy, -dz])
    }
  }
  return [...HERE, ...out]
}

export class Redstone {
  /** 当前游戏时间（tick） */
  time = 0
  /** 计划刻：“位置,方块” → 到期时间、优先级（小的先）、约的先后 */
  private scheduled = new Map<string, Scheduled>()
  /** 这一 tick 里到期了、还没轮到的（原版 willTickThisTick：轮到之前不重复约） */
  private running = new Set<string>()
  private order = 0
  /** mod 要听信号的方块（mc.onSignal），和它们上次收到多少 */
  readonly listening = new Set<number>()
  private lastSignal = new Map<string, number>()
  /** 火把最近熄灭的时间（原版 RECENT_TOGGLES）：60 tick 里灭了 8 次就烧坏了 */
  private toggles: { k: string; t: number }[] = []
  /** 等着重新算的位置（neighborChanged），按先后；最后一个是原版会不会真的通知到它 */
  private queue = new Map<string, Pending>()
  /** 刚改掉的格子原来是什么（observed 记的，changed 用掉） */
  private was = new Map<string, number>()
  /** 等着的方块事件（原版 blockEvents）：活塞要动。一样的只排一次 */
  private events = new Map<string, { x: number; y: number; z: number; block: number; type: number; facing: Dir }>()
  /** 正在跑计划刻、方块事件（原版 isHandlingTick） */
  private handling = false
  /** 正在动的方块；世界自己有地方放（Terrain 的方块实体）就不用这个 */
  readonly movings = new Map<string, Moving>()
  /** 一次 process 最多处理多少个（防止有环路时卡死） */
  maxPerProcess = 20000
  /** 上一次 process 处理了多少（F3 用） */
  lastProcessed = 0

  constructor(private readonly w: RedstoneWorld) {}

  /** 世界的上下边界：活塞推不出去 */
  bounds = { minY: -64, height: 384 }
  private get pushWorld(): PushWorld {
    return { get: (x, y, z) => this.w.get(x, y, z), ...this.bounds }
  }

  /** 看托不托得住、连不连得上时用的世界：正在收回来的活塞，底座还在原地，算伸着的底座 */
  private readonly seen: PlaceWorld = {
    get: (x, y, z) => {
      const s = this.w.get(x, y, z)
      if (s === null || !isMovingState(s)) return s
      const m = this.moving(x, y, z)
      return m && !m.extending && m.source ? withState(m.state, { extended: true }) : s
    },
    light: (x, y, z) => this.w.light?.(x, y, z) ?? null
  }

  clear(): void {
    this.scheduled.clear()
    this.running.clear()
    this.toggles.length = 0
    this.lastSignal.clear()
    this.queue.clear()
    this.was.clear()
    this.events.clear()
    this.movings.clear()
  }

  get pending(): number {
    return this.scheduled.size
  }

  schedule(x: number, y: number, z: number, delay: number, priority = 0): void {
    const s = this.w.get(x, y, z)
    if (s === null) return
    const k = tickKey(x, y, z, s)
    if (!this.scheduled.has(k)) this.scheduled.set(k, { x, y, z, block: BLOCK_OF[s], t: this.time + delay, priority, order: this.order++ })
  }

  private isScheduled(x: number, y: number, z: number, s: number): boolean {
    return this.scheduled.has(tickKey(x, y, z, s))
  }

  /**
   * (x, y, z) 的方块状态变了（v23，原版 updateShape 里侦测器那一条）：脸朝着它的侦测器 2 tick 以后亮一下。
   * 谁改的都算，所以由 Terrain.writeBlock 叫，不走 changed
   */
  observed(x: number, y: number, z: number, old?: number): void {
    if (old !== undefined && !this.was.has(key(x, y, z))) this.was.set(key(x, y, z), old)
    for (let d = 0; d < 6; d++) {
      const [dx, dy, dz] = DIR_VEC[d]
      const s = this.w.get(x + dx, y + dy, z + dz)
      if (s !== null && isObserver(s) && !on(s, 'powered') && dirByName(prop(s, 'facing')) === opposite(d as Dir)) this.schedule(x + dx, y + dy, z + dz, 2)
    }
  }

  /** 区块读进来时看到 WAKES 里的方块（v23） */
  wake(x: number, y: number, z: number, s: number): void {
    this.schedule(x, y, z, is(s, /^daylight_detector$/) ? 1 : 20)
  }

  /** 容器里的东西变了（v23，原版 updateNeighbourForOutputSignal）：旁边的、隔着一个实心方块的比较器重新算 */
  analogChanged(x: number, y: number, z: number): void {
    for (const d of [Dir.north, Dir.east, Dir.south, Dir.west]) {
      const [dx, , dz] = DIR_VEC[d]
      for (const k of [1, 2]) {
        const s = this.w.get(x + k * dx, y, z + k * dz)
        if (s === null) break
        if (isComparator(s)) this.checkDiode(x + k * dx, y, z + k * dz, s)
        if (!isConductor(s)) break
      }
    }
  }

  /** 玩家刚放下（原版 setPlacedBy）：比较器、中继器一放下就有信号的，1 tick 后就亮 */
  placed(x: number, y: number, z: number): void {
    const s = this.w.get(x, y, z)
    if (s === null || !isDiode(s) || !this.shouldTurnOn(x, y, z, s)) return
    this.scheduled.delete(tickKey(x, y, z, s))
    this.schedule(x, y, z, 1)
  }

  /** 右键换了模式（方块状态已经写进去）：比较器、阳光探测器马上重新算，不等 */
  used(x: number, y: number, z: number): void {
    const s = this.w.get(x, y, z)
    if (s === null) return
    if (isComparator(s)) this.refreshComparator(x, y, z, s)
    else if (is(s, /^daylight_detector$/)) this.daylight(x, y, z, s)
    this.process()
  }

  /** 实体碰到这一格（原版 entityInside）：踩下压力板；木按钮能被箭按住 */
  touched(x: number, y: number, z: number, s: number): void {
    if (isPlate(s) ? plateSignal(s) === 0 : isButton(s) && !on(s, 'powered')) {
      this.press(x, y, z, s)
      this.process()
    } else if (BLOCK_OF[s] === DETECTOR_RAIL && !on(s, 'powered')) {
      this.detect(x, y, z, s)
      this.process()
    }
  }

  /** 射中标靶（原版 TargetBlock）：离正中越近越强，箭 20 tick，别的 8 tick。还亮着的时候不理 */
  hitTarget(x: number, y: number, z: number, power: number, ticks: number): void {
    const s = this.w.get(x, y, z)
    if (s === null || !is(s, /^target$/) || this.isScheduled(x, y, z, s)) return
    this.set(x, y, z, withState(s, { power }))
    this.schedule(x, y, z, ticks)
    this.process()
  }

  /**
   * (x,y,z) 变了：通知曼哈顿距离 2 以内的格子。
   * 大部分方块多通知几次没关系，算出来一样；活塞和发射器不行：“半连接”就是信号到了但没人通知，所以另外记着原版会不会通知到（direct）
   */
  changed(x: number, y: number, z: number, direct = true): void {
    const k = key(x, y, z)
    const now = this.w.get(x, y, z) ?? BlockType.air
    const was = this.was.get(k)
    this.was.delete(k)
    if (was !== undefined && BLOCK_OF[was] === PISTON_HEAD && BLOCK_OF[now] !== PISTON_HEAD) {
      // 活塞头被挖掉了：底座跟着掉（原版 PistonHeadBlock.onRemove）
      const [dx, dy, dz] = DIR_VEC[facingOf(was)]
      const b = this.w.get(x - dx, y - dy, z - dz)
      if (b !== null && fitsHead(b, was)) {
        this.set(x - dx, y - dy, z - dz, BlockType.air)
        this.w.drop?.(x - dx, y - dy, z - dz, b)
      }
    }
    const push = (dx: number, dy: number, dz: number, near: boolean, signal = false, placed = false) => {
      const k = key(x + dx, y + dy, z + dz)
      const had = this.queue.get(k)
      // v25：铁轨每被有信号的方块通知一次就重新看一遍四周，前后两次之间旁边可能已经变了，所以两次都要
      if (had?.direct && near && signal && isRail(this.w.get(x + dx, y + dy, z + dz)) && !had.placed) {
        this.queue.delete(k + AGAIN)
        this.queue.set(k + AGAIN, { x: x + dx, y: y + dy, z: z + dz, direct: true, signal, placed })
        return
      }
      if (had && (had.direct || !near)) {
        had.signal ||= signal
        had.placed ||= placed
        return
      }
      // 原来只是顺便再算一遍的，现在真的被通知到了：排到后面去
      if (had) this.queue.delete(k)
      this.queue.set(k, { x: x + dx, y: y + dy, z: z + dz, direct: near, signal, placed })
    }
    const around = (cx: number, cy: number, cz: number, from: boolean) => {
      for (const d of UPDATE_ORDER) push(cx + DIR_VEC[d][0], cy + DIR_VEC[d][1], cz + DIR_VEC[d][2], true, from)
    }
    if (direct) {
      if (was !== undefined && isRail(was) && was !== now) {
        // v25：铁轨每改一次（连形状变了也算）都先按原来的样子通知（原版 BaseRailBlock.onRemove）：
        // 坡通知上面那格周围，动力铁轨这些通知自己和下面那格周围。这时候新的那块还没来得及看四周
        const from = isSignalSource(was)
        if (isSlope(shapeOf(was))) around(0, 1, 0, from)
        if (isStraight(was)) {
          around(0, 0, 0, from)
          around(0, -1, 0, from)
        }
      }
      // 只是换了状态的话，自己不算（原版 onPlace 只在换了方块时才看一眼信号；发射器放下时也不看）
      if ((was === undefined || BLOCK_OF[was] !== BLOCK_OF[now]) && !isDispenser(now)) push(0, 0, 0, true, false, true)
      // 先后也照原版（西 东 下 上 北 南）：几个活塞同时来电时，先轮到谁就是谁先推
      for (const [cx, cy, cz, front] of notifies(was, now, x, y, z)) {
        // 中继器、侦测器先通知正前面那一格，再通知它的邻居
        if (front) push(cx, cy, cz, true)
        // 是不是“有信号的方块”通知的（三岔口的铁轨只听它们的）：紧挨着的那一圈，原版给的是换掉之前的方块
        const from = isSignalSource(cx || cy || cz ? (isSignalSource(now) ? now : (was ?? now)) : (was ?? now))
        around(cx, cy, cz, from)
      }
    }
    for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) <= 2) push(dx, dy, dz, false)
  }

  /** 写一格，形状更新（门的另一半……），再通知周围 */
  private set(x: number, y: number, z: number, s: number): void {
    this.w.set(x, y, z, s)
    this.notify(x, y, z)
  }

  /** 这一格已经写好了：形状更新、通知周围；待不住了的掉东西 */
  private notify(x: number, y: number, z: number, direct = true): void {
    this.changed(x, y, z, direct)
    neighborUpdates(this.seen, (nx, ny, nz, ns, old) => {
      this.w.set(nx, ny, nz, ns)
      this.changed(nx, ny, nz)
      // 两格高的花草，上面那一半先没了的话已经掉过了；门、床的另一半在推碎的时候算过了
      if (ns === BlockType.air && !inTag('doors', old) && !inTag('beds', old) && !(NEEDS_SUPPORT[old] && prop(old, 'half') === 'lower' && this.w.get(nx, ny + 1, nz) === BlockType.air)) this.w.drop?.(nx, ny, nz, old)
    }, x, y, z)
  }

  /** 处理所有等着的 neighborChanged */
  process(): void {
    let n = 0
    while (this.queue.size && n < this.maxPerProcess) {
      const [k, p] = this.queue.entries().next().value!
      const { x, y, z } = p
      this.queue.delete(k)
      n++
      const s = this.w.get(x, y, z)
      if (s === null || s === BlockType.air) continue
      this.neighborChanged(x, y, z, s, p)
    }
    this.lastProcessed = n
    // 剩下的下次再算（不丢）
  }

  /** 一个游戏 tick：到期的计划刻 */
  tick(): void {
    this.time++
    this.was.clear()
    this.handling = true
    const due = [...this.scheduled].filter(([, q]) => q.t <= this.time).sort(([, a], [, b]) => a.t - b.t || a.priority - b.priority || a.order - b.order)
    for (const [k] of due) {
      this.scheduled.delete(k)
      this.running.add(k)
    }
    for (const [k, { x, y, z, block }] of due) {
      this.running.delete(k)
      const s = this.w.get(x, y, z)
      if (s === null || BLOCK_OF[s] !== block) continue
      this.scheduledTick(x, y, z, s)
      this.process()
    }
    this.process()
    this.runEvents()
    this.handling = false
  }

  /** 原版 neighborChanged：周围变了，这一格要不要变 */
  private neighborChanged(x: number, y: number, z: number, s: number, { direct, signal, placed }: Pending): void {
    if (this.listening.size && this.listening.has(BLOCK_OF[s])) {
      const k = tickKey(x, y, z, s)
      const power = bestNeighborSignal(this.w, x, y, z)
      if (power !== (this.lastSignal.get(k) ?? 0)) {
        this.lastSignal.set(k, power)
        this.w.signal?.(x, y, z, s, power)
        return
      }
    }
    const name = nameOf(s)
    if (isRail(s) && placed) {
      // v25：刚放下：看四周决定形状，连上的那几块也转过来
      s = this.railShape(x, y, z, s, true)
      // 普通铁轨放下时不检查托不托得住，等旁边变了再说（原版也是）
      if (!isRail(s) || !isStraight(s)) return
    }
    if (NEEDS_SUPPORT[s] && isPart(s) && (direct || !isRail(s)) && !survives(this.seen, x, y, z, s)) {
      // v23：活塞把脚下的方块推走了之类（玩家挖掉的在 Terrain.updateBlock 里已经掉了）
      this.set(x, y, z, BlockType.air)
      this.w.drop?.(x, y, z, s)
    } else if (name === 'tnt') {
      // v21：放下的那一刻、周围变了的时候，有信号就点着（原版 TntBlock.onPlace / neighborChanged）
      if (!hasNeighborSignal(this.w, x, y, z)) return
      this.set(x, y, z, BlockType.air)
      this.w.prime?.(x, y, z)
    } else if (isWire(s)) {
      // 强度和连接一起更新（连接也看斜上 / 斜下的红石线，6 个邻居的形状更新管不到）
      const next = withState(wireShape(this.w, x, y, z, s), { power: wireStrength(this.w, x, y, z) })
      if (next !== s) this.set(x, y, z, next)
    } else if (isTorch(s)) {
      if (on(s, 'lit') === this.torchPowered(x, y, z, s) && !this.running.has(tickKey(x, y, z, s))) this.schedule(x, y, z, 2)
    } else if (isDiode(s)) {
      if (isRepeater(s)) {
        const locked = this.sideInput(x, y, z, s) > 0
        if (locked !== on(s, 'locked')) this.set(x, y, z, (s = withState(s, { locked })))
      }
      this.checkDiode(x, y, z, s)
    } else if (isObserver(s)) {
      // 放下来就是亮着的（活塞推过来的）：灭掉
      if (on(s, 'powered') && !this.isScheduled(x, y, z, s) && !this.running.has(tickKey(x, y, z, s))) this.set(x, y, z, withState(s, { powered: false }))
    } else if (name === 'daylight_detector') {
      if (!this.isScheduled(x, y, z, s)) this.schedule(x, y, z, 20 - (this.time % 20))
    } else if (name === 'redstone_lamp') {
      const powered = hasNeighborSignal(this.w, x, y, z)
      if (on(s, 'lit') && !powered) this.schedule(x, y, z, 4)
      else if (!on(s, 'lit') && powered) this.set(x, y, z, withState(s, { lit: true }))
    } else if (isButton(s)) {
      if (on(s, 'powered') && !this.running.has(tickKey(x, y, z, s))) this.schedule(x, y, z, buttonTicks(s))
    } else if (inTag('doors', s)) {
      // 原版 DoorBlock.neighborChanged：上下两半，任何一半旁边有信号就开
      const otherY = prop(s, 'half') === 'lower' ? y + 1 : y - 1
      const powered = hasNeighborSignal(this.w, x, y, z) || hasNeighborSignal(this.w, x, otherY, z)
      if (powered !== on(s, 'powered')) this.set(x, y, z, withState(s, { powered, open: powered }))
    } else if (inTag('trapdoors', s) || inTag('fence_gates', s)) {
      const powered = hasNeighborSignal(this.w, x, y, z)
      if (powered !== on(s, 'powered')) this.set(x, y, z, withState(s, { powered, open: powered }))
    } else if (isPistonBase(s)) {
      if (direct) this.checkPiston(x, y, z, s)
    } else if (BLOCK_OF[s] === PISTON_HEAD) {
      // 原版 PistonHeadBlock.canSurvive：后面得是伸着的底座，或者正在动的
      const f = facingOf(s)
      const [dx, dy, dz] = DIR_VEC[f]
      const b = this.w.get(x - dx, y - dy, z - dz)
      const fits = b === null || (isMovingState(b) && facingOf(b) === f) || fitsHead(b, s)
      if (!fits) this.set(x, y, z, BlockType.air)
      else if (direct && b !== null && isPistonBase(b)) this.checkPiston(x - dx, y - dy, z - dz, b) // 头被通知了，转告底座
    } else if (isDispenser(s)) {
      // v22：和活塞一样，上面那格旁边有信号也算。信号刚来的那一下才喷，过 4 tick
      if (!direct) return
      const powered = hasNeighborSignal(this.w, x, y, z) || hasNeighborSignal(this.w, x, y + 1, z)
      if (powered === on(s, 'triggered')) return
      if (powered) this.schedule(x, y, z, 4)
      this.w.set(x, y, z, withState(s, { triggered: powered }))
    } else if (isRail(s)) {
      if (direct) this.railChanged(x, y, z, s, signal, placed)
    } else if (name === 'hopper') {
      // v22：有信号的漏斗停下
      const enabled = !hasNeighborSignal(this.w, x, y, z)
      if (enabled !== on(s, 'enabled')) this.w.set(x, y, z, withState(s, { enabled }))
    }
  }

  /** 原版 scheduledTick */
  private scheduledTick(x: number, y: number, z: number, s: number): void {
    const name = nameOf(s)
    if (isTorch(s)) {
      const powered = this.torchPowered(x, y, z, s)
      this.toggles = this.toggles.filter((q) => this.time - q.t <= 60)
      const k = key(x, y, z)
      const often = () => this.toggles.filter((q) => q.k === k).length >= 8
      if (on(s, 'lit')) {
        if (!powered) return
        this.set(x, y, z, withState(s, { lit: false }))
        this.process()
        this.toggles.push({ k, t: this.time })
        // 烧坏了：旁边不再变就一直灭着
        if (often()) {
          event('torch', x, y, z)
          this.schedule(x, y, z, 160)
        }
      } else if (!powered && !often()) this.set(x, y, z, withState(s, { lit: true }))
    } else if (isRepeater(s)) {
      // 原版 DiodeBlock.tick：轮到的时候信号已经没了，也要亮一次再灭，所以再短的脉冲都会被拉长到和延迟一样
      if (this.sideInput(x, y, z, s) > 0) return
      const want = this.repeaterInput(x, y, z, s) > 0
      if (on(s, 'powered')) {
        if (!want) this.set(x, y, z, withState(s, { powered: false }))
        return
      }
      this.set(x, y, z, withState(s, { powered: true }))
      if (!want) this.schedule(x, y, z, Number(prop(s, 'delay')) * 2, -2)
    } else if (isComparator(s)) this.refreshComparator(x, y, z, s)
    else if (isObserver(s)) {
      const powered = !on(s, 'powered')
      this.set(x, y, z, withState(s, { powered }))
      if (powered) this.schedule(x, y, z, 2)
    } else if (isPlate(s)) {
      if (plateSignal(s) > 0) this.press(x, y, z, s)
    } else if (name === 'target') {
      if (prop(s, 'power') !== '0') this.set(x, y, z, withState(s, { power: 0 }))
    } else if (name === 'daylight_detector') {
      this.daylight(x, y, z, s)
      this.schedule(x, y, z, 20)
    } else if (name === 'redstone_lamp') {
      if (on(s, 'lit') && !hasNeighborSignal(this.w, x, y, z)) this.set(x, y, z, withState(s, { lit: false }))
    } else if (isButton(s)) {
      if (on(s, 'powered')) this.press(x, y, z, s)
    } else if (name === 'lightning_rod') {
      if (on(s, 'powered')) this.set(x, y, z, withState(s, { powered: false }))
    } else if (isDispenser(s)) this.w.dispense?.(x, y, z, s)
    else if (BLOCK_OF[s] === DETECTOR_RAIL) {
      if (on(s, 'powered')) this.detect(x, y, z, s)
    }
  }

  /** 火把插着的方块有没有信号（原版 RedstoneTorchBlock.hasNeighborSignal） */
  private torchPowered(x: number, y: number, z: number, s: number): boolean {
    const d = nameOf(s) === 'redstone_torch' ? Dir.down : opposite(dirByName(prop(s, 'facing')))
    const [dx, dy, dz] = DIR_VEC[d]
    return signalAt(this.w, x + dx, y + dy, z + dz, d) > 0
  }

  // ---------------------------------------------------------------- 比较器、压力板、阳光（v23）

  /** 原版 DiodeBlock / ComparatorBlock.checkTickOnNeighbor：该变了就约一次 */
  private checkDiode(x: number, y: number, z: number, s: number): void {
    if (this.running.has(tickKey(x, y, z, s))) return
    const rep = isRepeater(s)
    if (rep && this.sideInput(x, y, z, s) > 0) return // 锁住了
    const turnOn = this.shouldTurnOn(x, y, z, s)
    if (on(s, 'powered') === turnOn && (rep || this.comparatorOutput(x, y, z, s) === (this.w.output?.(x, y, z) ?? 0))) return
    // 前面还是一个朝向不同的中继器 / 比较器：先轮到自己（原版 shouldPrioritize），一串才能一起变
    const front = opposite(dirByName(prop(s, 'facing')))
    const [dx, , dz] = DIR_VEC[front]
    const f = this.w.get(x + dx, y, z + dz)
    const first = f !== null && isDiode(f) && dirByName(prop(f, 'facing')) !== front
    this.schedule(x, y, z, rep ? Number(prop(s, 'delay')) * 2 : 2, rep ? (first ? -3 : on(s, 'powered') ? -2 : -1) : first ? -1 : 0)
  }

  private shouldTurnOn(x: number, y: number, z: number, s: number): boolean {
    const i = this.repeaterInput(x, y, z, s)
    if (isRepeater(s) || i === 0) return i > 0
    const side = this.sideInput(x, y, z, s)
    return i > side || (i === side && prop(s, 'mode') === 'compare')
  }

  /** 比较模式：旁边不比后面强就原样通过；减法模式：后面减旁边 */
  private comparatorOutput(x: number, y: number, z: number, s: number): number {
    const i = this.repeaterInput(x, y, z, s)
    const side = i === 0 ? 0 : this.sideInput(x, y, z, s)
    return side > i ? 0 : prop(s, 'mode') === 'subtract' ? i - side : i
  }

  private refreshComparator(x: number, y: number, z: number, s: number): void {
    const out = this.comparatorOutput(x, y, z, s)
    const old = this.w.output?.(x, y, z) ?? 0
    this.w.setOutput?.(x, y, z, out)
    if (old === out && prop(s, 'mode') !== 'compare') return
    const powered = this.shouldTurnOn(x, y, z, s)
    if (powered !== on(s, 'powered')) this.set(x, y, z, withState(s, { powered }))
    else if (old !== out) this.changed(x, y, z)
  }

  /** 两边进来的（原版 getAlternateSignal）：中继器只认别的中继器、比较器（锁定），比较器认红石块、红石线、别的强充能 */
  private sideInput(x: number, y: number, z: number, s: number): number {
    const f = dirByName(prop(s, 'facing'))
    let m = 0
    for (const d of f === Dir.north || f === Dir.south ? [Dir.east, Dir.west] : [Dir.north, Dir.south]) {
      const [dx, , dz] = DIR_VEC[d]
      const n = this.w.get(x + dx, y, z + dz)
      if (n === null) continue
      const direct = () => getDirectSignal(this.w, x + dx, y, z + dz, n, d)
      if (isRepeater(s)) m = Math.max(m, isDiode(n) ? direct() : 0)
      else m = Math.max(m, is(n, /^redstone_block$/) ? 15 : isWire(n) ? Number(prop(n, 'power')) : isSignalSource(n) ? direct() : 0)
    }
    return m
  }

  /** 比较器从 (x, y, z) 读到多少；读不了返回 null */
  private analog(x: number, y: number, z: number, s: number): number | null {
    // v25：探测铁轨：上面那辆箱子矿车有多满
    if (BLOCK_OF[s] === DETECTOR_RAIL) return on(s, 'powered') ? (this.w.carts?.(x, y, z).fullness ?? 0) : 0
    return analogOf(s) ?? this.w.fullness?.(x, y, z, s) ?? null
  }

  /** 压力板、按钮：数一数上面有什么（原版 checkPressed） */
  private press(x: number, y: number, z: number, s: number): void {
    const p = this.w.pressing?.(x, y, z, s) ?? { all: 0, living: 0, arrows: 0 }
    if (isButton(s)) {
      const held = p.arrows > 0 && !is(s, /^(stone|polished_blackstone)_button$/)
      if (held !== on(s, 'powered')) this.set(x, y, z, withState(s, { powered: held }))
      if (held) this.schedule(x, y, z, buttonTicks(s))
      return
    }
    const n = is(s, STONE_PLATE) ? p.living : p.all
    let next: number
    if (prop(s, 'power') !== undefined) {
      // 测重压力板：轻质 15 个满，重质 150 个满
      const max = is(s, /^light/) ? 15 : 150
      next = withState(s, { power: Math.ceil(Math.fround(Math.fround(Math.min(n, max) / max) * 15)) })
    } else next = withState(s, { powered: n > 0 })
    if (next !== s) this.set(x, y, z, next)
    if (n > 0) this.schedule(x, y, z, PLATE_TICKS(s))
  }

  /** 原版 DaylightDetectorBlock.updateSignalStrength */
  private daylight(x: number, y: number, z: number, s: number): void {
    const sky = this.w.sky?.(x, y, z)
    if (!sky) return
    const power = daylightPower(sky.light, sky.angle, on(s, 'inverted'))
    if (String(power) !== prop(s, 'power')) this.set(x, y, z, withState(s, { power }))
  }

  /** 中继器、比较器的输入：facing 指向输入的那一格（原版 DiodeBlock.getInputSignal，红石线直接取强度） */
  private repeaterInput(x: number, y: number, z: number, s: number): number {
    const d = dirByName(prop(s, 'facing'))
    const [dx, , dz] = DIR_VEC[d]
    const n = this.w.get(x + dx, y, z + dz)
    if (n === null) return 0
    const i = isWire(n) ? Number(prop(n, 'power')) : signalAt(this.w, x + dx, y, z + dz, d)
    if (!isComparator(s)) return i
    // v23：比较器后面是容器、蛋糕……读它有多满；隔着一个实心方块也读得到
    const a = this.analog(x + dx, y, z + dz, n)
    if (a !== null) return a
    if (i >= 15 || !isConductor(n)) return i
    const far = this.w.get(x + 2 * dx, y, z + 2 * dz)
    return (far === null ? null : this.analog(x + 2 * dx, y, z + 2 * dz, far)) ?? i
  }

  // ---------------------------------------------------------------- 铁轨（v25）

  private readonly rails: RailWorld = {
    get: (x, y, z) => this.w.get(x, y, z),
    set: (x, y, z, s) => {
      if (this.w.get(x, y, z) !== s) this.set(x, y, z, s)
    }
  }

  /** 刚放下的铁轨：每转一块，它引起的通知马上算完，再转下一块（原版 onPlace 不在通知队列里）；本来排着的先放一边 */
  private readonly railsNow: RailWorld = {
    get: this.rails.get,
    set: (x, y, z, s) => {
      const rest = this.queue
      this.queue = new Map()
      this.rails.set(x, y, z, s)
      this.process()
      for (const [k, p] of rest) if (!this.queue.has(k)) this.queue.set(k, p)
    }
  }

  private railShape(x: number, y: number, z: number, s: number, always: boolean): number {
    placeRail(always ? this.railsNow : this.rails, x, y, z, s, hasNeighborSignal(this.w, x, y, z), always)
    const next = this.w.get(x, y, z)!
    if (always && BLOCK_OF[next] === DETECTOR_RAIL) this.detect(x, y, z, next)
    return this.w.get(x, y, z)!
  }

  /** 原版 RailBlock / PoweredRailBlock.updateState */
  private railChanged(x: number, y: number, z: number, s: number, signal: boolean, placed: boolean): void {
    const b = BLOCK_OF[s]
    if (b === POWERED_RAIL || b === ACTIVATOR_RAIL) {
      const get = this.rails.get
      const near = (x: number, y: number, z: number) => hasNeighborSignal(this.w, x, y, z)
      const powered = near(x, y, z) || railPower(get, near, x, y, z, s, true) || railPower(get, near, x, y, z, s, false)
      if (powered !== on(s, 'powered')) this.set(x, y, z, withState(s, { powered }))
    } else if (b !== DETECTOR_RAIL && signal && !placed && railsAround(this.rails, x, y, z, s) === 3) this.railShape(x, y, z, s, false)
  }

  /** 探测铁轨：上面有没有矿车（原版 DetectorRailBlock.checkPressed），20 tick 后再看一眼 */
  private detect(x: number, y: number, z: number, s: number): void {
    if (!survives(this.seen, x, y, z, s)) return
    const carts = this.w.carts?.(x, y, z)
    const powered = !!carts && carts.count > 0
    if (powered !== on(s, 'powered')) {
      this.set(x, y, z, withState(s, { powered }))
      for (const [a, b, c] of railLinks(s, x, y, z)) if (!this.queue.has(key(a, b, c))) this.queue.set(key(a, b, c), { x: a, y: b, z: c, direct: true, signal: false, placed: false })
    }
    if (powered) this.schedule(x, y, z, 20)
    this.analogChanged(x, y, z)
  }

  // ---------------------------------------------------------------- 活塞（v24）

  /** 原版 PistonBaseBlock.getNeighborSignal：除了正面，周围有信号；上面那格周围有信号也算（“半连接”） */
  private pistonPowered(x: number, y: number, z: number, facing: Dir): boolean {
    if (hasNeighborSignal(this.w, x, y, z, facing)) return true
    for (let d = 1; d < 6; d++) {
      const [dx, dy, dz] = DIR_VEC[d]
      if (signalAt(this.w, x + dx, y + 1 + dy, z + dz, d as Dir) > 0) return true
    }
    return false
  }

  /** 原版 checkIfExtend：该动了就排一个方块事件，这一 tick 的计划刻都跑完再动 */
  private checkPiston(x: number, y: number, z: number, s: number): void {
    const facing = facingOf(s)
    const powered = this.pistonPowered(x, y, z, facing)
    const [dx, dy, dz] = DIR_VEC[facing]
    if (!on(s, 'extended')) {
      if (powered && resolvePush(this.pushWorld, [x, y, z], facing, true)) this.event(x, y, z, s, 0, facing)
      return
    }
    if (powered) return
    // 刚推出去的那个方块还在路上就断电了：把它留在那，自己收回来
    const m = this.moving(x + 2 * dx, y + 2 * dy, z + 2 * dz)
    const drop = m !== null && m.facing === facing && m.extending && (m.last < 0.5 || m.ticked === this.time || this.handling)
    this.event(x, y, z, s, drop ? 2 : 1, facing)
  }

  private event(x: number, y: number, z: number, s: number, type: number, facing: Dir): void {
    this.events.set(`${x},${y},${z},${BLOCK_OF[s]},${type},${facing}`, { x, y, z, block: BLOCK_OF[s], type, facing })
  }

  /** 原版 runBlockEvents */
  private runEvents(): void {
    for (let n = 0; this.events.size && n < this.maxPerProcess; n++) {
      const [k, e] = this.events.entries().next().value!
      this.events.delete(k)
      const s = this.w.get(e.x, e.y, e.z)
      if (s === null || BLOCK_OF[s] !== e.block) continue
      this.pistonEvent(e.x, e.y, e.z, s, e.type, e.facing)
      this.process()
    }
  }

  moving(x: number, y: number, z: number): Moving | null {
    return this.w.moving ? this.w.moving(x, y, z) : (this.movings.get(key(x, y, z)) ?? null)
  }
  private setMoving(x: number, y: number, z: number, m: Moving | null): void {
    if (this.w.setMoving) this.w.setMoving(x, y, z, m)
    else if (m) this.movings.set(key(x, y, z), m)
    else this.movings.delete(key(x, y, z))
  }

  /** 原版 PistonBaseBlock.triggerEvent：0 推，1 收，2 收但是不拉（刚推出去的方块还在路上） */
  private pistonEvent(x: number, y: number, z: number, s: number, type: number, param: Dir): void {
    const facing = facingOf(s)
    const powered = this.pistonPowered(x, y, z, facing)
    if (type === 0 ? !powered : powered) return
    if (type !== 0) soundAt('block.piston.contract', x, y, z, 0.5, within(0.6, 0.15))
    if (type === 0) {
      if (!this.moveBlocks(x, y, z, facing, true, BLOCK_OF[s] === STICKY_PISTON)) return
      // 先把“旁边变了”都算完，底座再伸出去：供电的侦测器自己也被推走时，这一下断电底座看不到（原版也是）
      this.process()
      this.set(x, y, z, withState(s, { extended: true }))
      soundAt('block.piston.extend', x, y, z, 0.5, within(0.6, 0.25))
      return
    }
    const sticky = BLOCK_OF[s] === STICKY_PISTON
    const [dx, dy, dz] = DIR_VEC[facing]
    const front: Cell = [x + dx, y + dy, z + dz]
    const head = this.moving(...front)
    if (head) this.finishMoving(...front, head)
    // 底座也要 2 tick：先换成正在动的
    this.w.set(x, y, z, movingState(facing, sticky))
    this.setMoving(x, y, z, createMoving(withState(s, { extended: false, facing: DIR_NAMES[param] }), facing, false, true))
    this.notify(x, y, z)
    this.process()
    if (sticky) {
      const two: Cell = [x + 2 * dx, y + 2 * dy, z + 2 * dz]
      const m = this.moving(...two)
      if (m && m.facing === facing && m.extending) {
        this.finishMoving(...two, m)
        return
      }
      const far = this.w.get(...two)
      if (type === 1 && far !== null && far !== BlockType.air && isPushable(this.pushWorld, two[1], far, opposite(facing), false, facing) && pushReaction(far) === Push.normal) {
        this.moveBlocks(x, y, z, facing, false, true)
        return
      }
    }
    this.set(...front, BlockType.air)
  }

  /** 原版 PistonBaseBlock.moveBlocks：要动的方块全部换成 moving_piston，被推碎的掉东西，再一起通知 */
  private moveBlocks(x: number, y: number, z: number, facing: Dir, extending: boolean, sticky: boolean): boolean {
    const [fx, fy, fz] = DIR_VEC[facing]
    const front: Cell = [x + fx, y + fy, z + fz]
    const at = this.w.get(...front)
    if (!extending && at !== null && BLOCK_OF[at] === PISTON_HEAD) this.w.set(...front, BlockType.air)
    const r = resolvePush(this.pushWorld, [x, y, z], facing, extending)
    if (!r) return false
    if (this.w.beforePiston && !this.w.beforePiston(x, y, z, facing, extending, r.push)) return false
    const [dx, dy, dz] = DIR_VEC[r.dir]
    const states = r.push.map((p) => this.w.get(...p)!)
    for (const p of [...r.destroy].reverse()) {
      const s = this.w.get(...p)!
      // 门、床两半只掉一个：战利品表只认门的下半、床头
      this.w.drop?.(...p, inTag('doors', s) ? withState(s, { half: 'lower' }) : inTag('beds', s) ? withState(s, { part: 'head' }) : s)
      this.w.set(...p, BlockType.air)
      broke(...p, s)
    }
    const left = new Map(r.push.map((p) => [key(...p), p]))
    const touched: Cell[] = []
    for (let i = r.push.length - 1; i >= 0; i--) {
      const [px, py, pz] = r.push[i]
      const to: Cell = [px + dx, py + dy, pz + dz]
      left.delete(key(...to))
      this.w.set(...to, movingState(facing, false))
      this.setMoving(...to, createMoving(states[i], facing, extending, false))
      touched.push(to)
    }
    if (extending) {
      left.delete(key(...front))
      this.w.set(...front, movingState(facing, sticky))
      this.setMoving(...front, createMoving(headState(facing, sticky), facing, true, true))
    }
    for (const p of left.values()) this.w.set(...p, BlockType.air)
    // 要去的地方只通知形状（侦测器、火把），原来在的地方才算“邻居变了”（原版的 68 号标志）
    for (const p of touched) this.notify(...p, false)
    for (const p of [...r.destroy, ...r.push]) this.notify(...p)
    if (extending) this.notify(...front)
    return true
  }

  /** 走完了的方块看一眼四周再落下（原版 Block.updateFromNeighbourShapes） */
  private settle(x: number, y: number, z: number, s: number): number {
    for (const d of [Dir.west, Dir.east, Dir.north, Dir.south, Dir.down, Dir.up]) {
      const [dx, dy, dz] = DIR_VEC[d]
      s = updateShape(this.seen, x, y, z, s, d, this.seen.get(x + dx, y + dy, z + dz) ?? BlockType.air)
      if (s === BlockType.air) break
    }
    return s
  }

  private land(x: number, y: number, z: number, s: number): void {
    this.set(x, y, z, s)
    // 侦测器被推动了，自己也亮一下
    if (isObserver(s) && !on(s, 'powered')) this.schedule(x, y, z, 2)
  }

  /** 原版 PistonMovingBlockEntity.finalTick：不等了，马上到位（伸到一半的头直接没了） */
  private finishMoving(x: number, y: number, z: number, m: Moving): void {
    if (m.last >= 1) return
    this.setMoving(x, y, z, null)
    const here = this.w.get(x, y, z)
    if (here !== null && isMovingState(here)) this.land(x, y, z, m.source ? BlockType.air : this.settle(x, y, z, m.state))
  }

  /** 正在动的方块走一 tick（原版 PistonMovingBlockEntity.tick），在方块实体那一步由外面叫 */
  tickMoving(x: number, y: number, z: number, m: Moving): void {
    m.ticked = this.time
    m.last = m.progress
    if (m.last < 1) {
      const next = m.progress + 0.5
      pushEntities(m, x, y, z, next, this.time, (box) => this.w.near?.(box) ?? [])
      m.progress = Math.min(next, 1)
      return
    }
    this.setMoving(x, y, z, null)
    const here = this.w.get(x, y, z)
    if (here === null || !isMovingState(here)) return
    let s = this.settle(x, y, z, m.state)
    if (s === BlockType.air) {
      // 到了新地方待不住：掉东西
      this.set(x, y, z, BlockType.air)
      this.w.drop?.(x, y, z, m.state)
    } else {
      if (on(s, 'waterlogged')) s = withState(s, { waterlogged: false })
      this.land(x, y, z, s)
    }
    this.process()
  }
}

/** 右键：拉杆扳动、按钮按下、中继器调延迟（1→2→3→4→1）。不是这些返回 null */
export function useRedstone(s: number): number | null {
  if (is(s, /^lever$/)) return withState(s, { powered: !on(s, 'powered') })
  if (isButton(s)) return on(s, 'powered') ? s : withState(s, { powered: true })
  if (isRepeater(s)) return withState(s, { delay: (Number(prop(s, 'delay')) % 4) + 1 })
  // v23：改完要再叫 Redstone.used
  if (isComparator(s)) return withState(s, { mode: prop(s, 'mode') === 'compare' ? 'subtract' : 'compare' })
  if (is(s, /^daylight_detector$/)) return withState(s, { inverted: !on(s, 'inverted') })
  return null
}
