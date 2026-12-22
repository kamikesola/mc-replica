import { modBlocks } from '../mod/content'
import { cos as mthCos } from './worldgen/math/Mth'
import { NEEDS_SUPPORT, survives } from './plants'
import { BLOCK_BY_NAME, BLOCK_OF, BlockType, COLLISION, NAME_BY_STATE, propOf, STATE_COUNT, STURDY, withState } from './blocks'
import { DIR_NAMES, DIR_VEC, Dir, inTag, neighborUpdates, opposite, type PlaceWorld } from './placement'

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
const isPiston = (s: number) => is(s, /^(sticky_)?piston$/)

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
  /** 等着重新算的位置（neighborChanged） */
  private queue: [number, number, number][] = []
  private queued = new Set<string>()
  /** 一次 process 最多处理多少个（防止有环路时卡死） */
  maxPerProcess = 20000
  /** 上一次 process 处理了多少（F3 用） */
  lastProcessed = 0

  constructor(private readonly w: RedstoneWorld) {}

  clear(): void {
    this.scheduled.clear()
    this.running.clear()
    this.toggles.length = 0
    this.lastSignal.clear()
    this.queue.length = 0
    this.queued.clear()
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
  observed(x: number, y: number, z: number): void {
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

  /** (x,y,z) 变了：通知曼哈顿距离 2 以内的格子 */
  changed(x: number, y: number, z: number): void {
    for (let dy = -2; dy <= 2; dy++)
      for (let dz = -2; dz <= 2; dz++)
        for (let dx = -2; dx <= 2; dx++) {
          if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 2) continue
          const k = key(x + dx, y + dy, z + dz)
          if (this.queued.has(k)) continue
          this.queued.add(k)
          this.queue.push([x + dx, y + dy, z + dz])
        }
  }

  /** 写一格，形状更新（门的另一半……），再通知周围 */
  private set(x: number, y: number, z: number, s: number): void {
    this.w.set(x, y, z, s)
    this.changed(x, y, z)
    neighborUpdates(this.w, (nx, ny, nz, ns) => {
      this.w.set(nx, ny, nz, ns)
      this.changed(nx, ny, nz)
    }, x, y, z)
  }

  /** 处理所有等着的 neighborChanged */
  process(): void {
    let n = 0
    while (this.queue.length && n < this.maxPerProcess) {
      const [x, y, z] = this.queue.shift()!
      this.queued.delete(key(x, y, z))
      n++
      const s = this.w.get(x, y, z)
      if (s === null || s === BlockType.air) continue
      this.neighborChanged(x, y, z, s)
    }
    this.lastProcessed = n
    // 剩下的下次再算（不丢）
  }

  /** 一个游戏 tick：到期的计划刻 */
  tick(): void {
    this.time++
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
  }

  /** 原版 neighborChanged：周围变了，这一格要不要变 */
  private neighborChanged(x: number, y: number, z: number, s: number): void {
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
    if (NEEDS_SUPPORT[s] && isPart(s) && !survives(this.w, x, y, z, s)) {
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
    } else if (isPiston(s)) {
      this.checkPiston(x, y, z, s)
    } else if (isDispenser(s)) {
      // v22：和活塞一样，上面那格旁边有信号也算。信号刚来的那一下才喷，过 4 tick
      const powered = hasNeighborSignal(this.w, x, y, z) || hasNeighborSignal(this.w, x, y + 1, z)
      if (powered === on(s, 'triggered')) return
      if (powered) this.schedule(x, y, z, 4)
      this.w.set(x, y, z, withState(s, { triggered: powered }))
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
        if (often()) this.schedule(x, y, z, 160)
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

  // ---------------------------------------------------------------- 活塞

  /** 原版 PistonBaseBlock.checkIfExtend：除了正面，周围有信号就推；上面那格周围有信号也推（“半连接”） */
  private checkPiston(x: number, y: number, z: number, s: number): void {
    const facing = dirByName(prop(s, 'facing'))
    let powered = hasNeighborSignal(this.w, x, y, z, facing)
    if (!powered) {
      for (let d = 0; d < 6 && !powered; d++) {
        if (d === Dir.down) continue
        const [dx, dy, dz] = DIR_VEC[d]
        if (signalAt(this.w, x + dx, y + 1 + dy, z + dz, d as Dir) > 0) powered = true
      }
    }
    const extended = on(s, 'extended')
    if (powered && !extended) this.extend(x, y, z, s, facing)
    else if (!powered && extended) this.retract(x, y, z, s, facing)
  }

  /** 推得动吗：0 推得动，1 推不动，2 会被推碎（花草、火把……） */
  private pushReaction(s: number): 0 | 1 | 2 {
    if (s === BlockType.air) return 2
    if (is(s, /^(obsidian|crying_obsidian|bedrock|end_portal_frame|reinforced_deepslate|respawn_anchor|piston_head|moving_piston)$/) || (isPiston(s) && on(s, 'extended'))) return 1
    // 有方块实体的方块原版推不动
    if (is(s, /chest$|furnace|smoker|barrel|hopper|dispenser|dropper|beacon|spawner|sign$|banner$|jukebox|lectern|brewing_stand|enchanting_table|conduit|bell|campfire|beehive|bee_nest|command_block|structure_block|jigsaw|daylight_detector|comparator|crafter|vault|decorated_pot|chiseled_bookshelf|end_gateway|end_portal$/)) return 1
    if (inTag('replaceable', s) || COLLISION[s] === 0 || inTag('beds', s) || inTag('doors', s)) return 2
    return 0
  }

  /** 推：前面一排最多 12 个方块往前挪一格，推碎最前面那个会碎的，前面放活塞头 */
  private extend(x: number, y: number, z: number, s: number, facing: Dir): void {
    const [dx, dy, dz] = DIR_VEC[facing]
    const line: [number, number, number, number][] = []
    let [px, py, pz] = [x + dx, y + dy, z + dz]
    for (;;) {
      const b = this.w.get(px, py, pz)
      if (b === null) return
      const r = this.pushReaction(b)
      if (r === 1) return
      if (r === 2) {
        if (b !== BlockType.air) this.w.set(px, py, pz, BlockType.air) // 推碎（原版会掉落物品）
        break
      }
      line.push([px, py, pz, b])
      if (line.length > 12) return
      px += dx
      py += dy
      pz += dz
    }
    for (let i = line.length - 1; i >= 0; i--) {
      const [bx, by, bz, b] = line[i]
      this.w.set(bx + dx, by + dy, bz + dz, b)
    }
    const sticky = nameOf(s) === 'sticky_piston'
    this.w.set(x, y, z, withState(s, { extended: true }))
    this.w.set(x + dx, y + dy, z + dz, withState(BLOCK_OF_NAME('piston_head'), { facing: DIR_NAMES[facing], type: sticky ? 'sticky' : 'normal', short: false }))
    for (const [bx, by, bz] of [[x, y, z], ...line.map(([a, b, c]) => [a + dx, b + dy, c + dz]), [px, py, pz]]) this.changed(bx, by, bz)
  }

  /** 收：去掉活塞头；粘性活塞把头前面那个方块拉回来 */
  private retract(x: number, y: number, z: number, s: number, facing: Dir): void {
    const [dx, dy, dz] = DIR_VEC[facing]
    const head = this.w.get(x + dx, y + dy, z + dz)
    this.w.set(x, y, z, withState(s, { extended: false }))
    if (head !== null && nameOf(head) === 'piston_head') this.w.set(x + dx, y + dy, z + dz, BlockType.air)
    if (nameOf(s) === 'sticky_piston') {
      const far = this.w.get(x + 2 * dx, y + 2 * dy, z + 2 * dz)
      if (far !== null && far !== BlockType.air && this.pushReaction(far) === 0) {
        this.w.set(x + dx, y + dy, z + dz, far)
        this.w.set(x + 2 * dx, y + 2 * dy, z + 2 * dz, BlockType.air)
      }
    }
    for (const k of [0, 1, 2]) this.changed(x + k * dx, y + k * dy, z + k * dz)
  }
}

const BLOCK_OF_NAME = (n: string) => BLOCK_BY_NAME[`minecraft:${n}`]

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
