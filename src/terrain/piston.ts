import { AABB, EMPTY, type ShapeFn } from '../control/physics'
import { collisionBoxes } from '../control/shapes'
import { modBlocks } from '../mod/content'
import { BLOCK_BY_NAME, BLOCK_OF, BlockType, FluidKind, FLUIDS, fullStateName, NAME_BY_STATE, parseState, propOf, withState } from './blocks'
import { DIR_NAMES, DIR_VEC, Dir, opposite, type PlaceWorld } from './placement'
import PUSH from './push.json'

/**
 * 活塞（v24）：移植自原版 1.21.4 的 PistonBaseBlock.isPushable、PistonStructureResolver、PistonMovingBlockEntity。
 * 什么时候推、推的时候方块怎么换，在 redstone.ts（Redstone.pistonEvent）；这里是推的规则和“正在动的方块”。
 *
 * 推一次要 2 tick：方块先换成 moving_piston（看不见，不挡光），真正的样子和走到哪了存在 Moving 里，
 * 每 tick 走半格，路上碰到实体就推开；走完再换回原来的方块。
 */

// ---------------------------------------------------------------- 推得动吗

/** 0 推得拉得，1 推不动，2 一推就碎，3 只能推、不能拉也不会被粘走（带釉陶瓦） */
export enum Push {
  normal,
  never,
  destroy,
  pushOnly
}
const REACTION = new Map<number, Push>()
for (const [k, names] of Object.entries(PUSH)) for (const n of names) REACTION.set(BLOCK_BY_NAME[`minecraft:${n}`], k === 'never' ? Push.never : k === 'destroy' ? Push.destroy : Push.pushOnly)

const SLIME = BLOCK_BY_NAME['minecraft:slime_block']
const HONEY = BLOCK_BY_NAME['minecraft:honey_block']
/** 会粘东西的 → 粘性的种类；种类不同的互相不粘 */
const STICKY = new Map<number, string>([
  [SLIME, 'slime'],
  [HONEY, 'honey']
])
for (const m of modBlocks()) {
  REACTION.set(BLOCK_BY_NAME[m.id], { normal: Push.normal, never: Push.never, destroy: Push.destroy, push_only: Push.pushOnly }[m.push])
  if (m.sticky) STICKY.set(BLOCK_BY_NAME[m.id], m.sticky)
}

export const PISTON = BLOCK_BY_NAME['minecraft:piston']
export const STICKY_PISTON = BLOCK_BY_NAME['minecraft:sticky_piston']
export const PISTON_HEAD = BLOCK_BY_NAME['minecraft:piston_head']
export const MOVING_PISTON = BLOCK_BY_NAME['minecraft:moving_piston']
const MOVING_STATE = parseState('minecraft:moving_piston[facing=north,type=normal]')!
const HEAD_STATE = parseState('minecraft:piston_head[facing=north,short=false,type=normal]')!

export const isPistonBase = (s: number) => BLOCK_OF[s] === PISTON || BLOCK_OF[s] === STICKY_PISTON
export const facingOf = (s: number): Dir => DIR_NAMES.indexOf(propOf(s, 'facing') as (typeof DIR_NAMES)[number]) as Dir
export const movingState = (d: Dir, sticky: boolean) => withState(MOVING_STATE, { facing: DIR_NAMES[d], type: sticky ? 'sticky' : 'normal' })
export const headState = (d: Dir, sticky: boolean, short = false) => withState(HEAD_STATE, { facing: DIR_NAMES[d], type: sticky ? 'sticky' : 'normal', short })

const isLiquid = (s: number) => FLUIDS[s].kind !== FluidKind.none && /^minecraft:(flowing_)?(water|lava)$/.test(NAME_BY_STATE[s])
/** b 是不是活塞头 head 的底座（原版 isFittingBase） */
export const fitsHead = (b: number, head: number) => isPistonBase(b) && propOf(b, 'extended') === 'true' && facingOf(b) === facingOf(head) && (BLOCK_OF[b] === STICKY_PISTON) === (propOf(head, 'type') === 'sticky')

/** 原版 BlockState.getPistonPushReaction，加上“有方块实体的、挖不动的推不动”；伸出去的活塞也推不动 */
export function pushReaction(s: number): Push {
  if (isPistonBase(s)) return propOf(s, 'extended') === 'true' ? Push.never : Push.normal
  return REACTION.get(BLOCK_OF[s]) ?? (isLiquid(s) ? Push.destroy : Push.normal) // 流动的水在我们这里是另外的编号
}

/** 活塞看到的世界：多知道上下边界 */
export interface PushWorld extends PlaceWorld {
  minY?: number
  height?: number
}

/**
 * 原版 PistonBaseBlock.isPushable：高度 y 的方块 s 能不能往 move 挪。
 * destroy：会碎的算不算能；along：从哪个方向推到它的（只能推的方块，从侧面粘过去不动）
 */
export function isPushable(w: PushWorld, y: number, s: number | null, move: Dir, destroy: boolean, along: Dir): boolean {
  if (s === null) return false // 没加载
  const lo = w.minY ?? -64
  const hi = lo + (w.height ?? 384) - 1
  if (y < lo || y > hi) return false
  if (s === BlockType.air) return true
  if ((move === Dir.down && y === lo) || (move === Dir.up && y === hi)) return false
  const r = pushReaction(s)
  return r === Push.normal || (r === Push.destroy && destroy) || (r === Push.pushOnly && move === along)
}

// ---------------------------------------------------------------- 一起动的是哪些

export const MAX_PUSH = 12
export type Cell = [number, number, number]
const same = (a: Cell, b: Cell) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
const step = (p: Cell, d: Dir, n = 1): Cell => [p[0] + DIR_VEC[d][0] * n, p[1] + DIR_VEC[d][1] * n, p[2] + DIR_VEC[d][2] * n]

const isSticky = (s: number | null) => s !== null && STICKY.has(BLOCK_OF[s])
/** 原版 canStickToEachother：有一边是粘的就粘，两边是不同的粘法（粘液块和蜂蜜块）不粘 */
function sticks(a: number, b: number): boolean {
  const [i, j] = [STICKY.get(BLOCK_OF[a]), STICKY.get(BLOCK_OF[b])]
  return i !== undefined && j !== undefined ? i === j : i !== undefined || j !== undefined
}

/**
 * 原版 PistonStructureResolver：从活塞面前那一格开始，找出要一起动的（push，最多 12 个）和被推碎的（destroy）。
 * push 里靠前的先被碰到，搬的时候要从后往前搬。动不了返回 null。
 */
export function resolvePush(w: PushWorld, piston: Cell, facing: Dir, extending: boolean): { push: Cell[]; destroy: Cell[]; dir: Dir } | null {
  const start = extending ? step(piston, facing) : step(piston, facing, 2)
  const dir = extending ? facing : opposite(facing)
  const back = opposite(dir)
  const push: Cell[] = []
  const destroy: Cell[] = []
  const at = (p: Cell) => w.get(p[0], p[1], p[2])
  const ok = (p: Cell, s: number | null, d: boolean, along: Dir) => isPushable(w, p[1], s, dir, d, along)

  /** 原版 addBlockLine：从 p 开始往前一整条；粘的往后也带上 */
  const line = (p: Cell, along: Dir): boolean => {
    let s = at(p)
    if (s === BlockType.air || !ok(p, s, false, along) || same(p, piston) || push.some((q) => same(q, p))) return true
    let n = 1
    if (n + push.length > MAX_PUSH) return false
    while (isSticky(s)) {
      const q = step(p, back, n)
      const prev = s!
      s = at(q)
      if (s === null || s === BlockType.air || !sticks(prev, s) || !ok(q, s, false, back) || same(q, piston)) break
      if (++n + push.length > MAX_PUSH) return false
    }
    let added = 0
    for (let i = n - 1; i >= 0; i--, added++) push.push(step(p, back, i))
    for (let i = 1; ; i++) {
      const q = step(p, dir, i)
      const hit = push.findIndex((o) => same(o, q))
      if (hit >= 0) {
        // 前面碰到已经在单子里的：把刚加的这些挪到它前面（原版 reorderListAtCollision）
        const tail = push.splice(push.length - added, added)
        push.splice(hit, 0, ...tail)
        for (let k = 0; k <= hit + added; k++) if (isSticky(at(push[k])) && !branch(push[k])) return false
        return true
      }
      s = at(q)
      if (s === BlockType.air) return true
      if (!ok(q, s, true, dir) || same(q, piston)) return false
      if (pushReaction(s!) === Push.destroy) {
        destroy.push(q)
        return true
      }
      if (push.length >= MAX_PUSH) return false
      push.push(q)
      added++
    }
  }
  /** 原版 addBranchingBlocks：粘的方块把侧面 4 个也带上 */
  const branch = (p: Cell): boolean => {
    const s = at(p)!
    for (let d = 0; d < 6; d++) {
      if (d >> 1 === dir >> 1) continue
      const q = step(p, d as Dir)
      const t = at(q)
      if (t !== null && sticks(t, s) && !line(q, d as Dir)) return false
    }
    return true
  }

  const first = at(start)
  if (!ok(start, first, false, facing)) {
    if (!extending || first === null || pushReaction(first) !== Push.destroy) return null
    return { push, destroy: [start], dir }
  }
  if (!line(start, dir)) return null
  for (let i = 0; i < push.length; i++) if (isSticky(at(push[i])) && !branch(push[i])) return null
  return { push, destroy, dir }
}

// ---------------------------------------------------------------- 正在动的方块

/**
 * 原版 PistonMovingBlockEntity，也是方块实体（跟着区块存档）。
 * 伸出去：从 (x, y, z) 退后一格的地方走到 (x, y, z)；收回来反过来。source：活塞自己（伸的时候是头，收的时候是底座）
 */
export interface Moving {
  kind: 'piston'
  items: never[]
  /** 是哪个方块；state 是这次打开时的编号，存档靠 block */
  block: string
  state: number
  facing: Dir
  extending: boolean
  source: boolean
  progress: number
  /** 上一 tick 走到哪（画面在两个之间插值） */
  last: number
  /** 哪一 tick 走过（不用存档） */
  ticked: number
}

export const createMoving = (state: number, facing: Dir, extending: boolean, source: boolean): Moving => ({ kind: 'piston', items: [], block: fullStateName(state), state, facing, extending, source, progress: 0, last: 0, ticked: -1 })

/** 往哪边走 */
export const moveDir = (m: Moving): Dir => (m.extending ? m.facing : opposite(m.facing))
/** 走到 progress 时，离自己那一格还差多少（沿 facing 的方向） */
const shift = (m: Moving, progress: number) => (m.extending ? progress - 1 : 1 - progress)
export function movingOffset(m: Moving, partial: number): Cell {
  const k = shift(m, m.last + (m.progress - m.last) * Math.min(partial, 1))
  const [dx, dy, dz] = DIR_VEC[m.facing]
  return [dx * k, dy * k, dz * k]
}

/** 收回来的底座，碰撞算的是活塞头（原版 getCollisionRelatedBlockState） */
const collisionState = (m: Moving) => (!m.extending && m.source && isPistonBase(m.state) ? headState(facingOf(m.state), BLOCK_OF[m.state] === STICKY_PISTON, m.progress > 0.25) : m.state)

/** 活塞正在往哪推实体：这时候往同一个方向走的方块不挡它（原版 NOCLIP） */
let noClip: Dir | null = null

/** 正在动的方块的碰撞箱（原版 PistonMovingBlockEntity.getCollisionShape），会伸到旁边一格 */
export function movingShape(m: Moving): readonly AABB[] {
  const base = !m.extending && m.source && isPistonBase(m.state) ? collisionBoxes(withState(m.state, { extended: true })) : EMPTY
  if (m.progress < 1 && noClip === moveDir(m)) return base
  // 伸出去的头，杆先是短的（原版 extending != 1 - progress < 0.25）
  const s = m.source ? headState(m.facing, false, m.extending !== 1 - m.progress < 0.25) : m.state
  const k = shift(m, m.progress)
  const [dx, dy, dz] = DIR_VEC[m.facing]
  return [...base, ...collisionBoxes(s).map((b) => b.move(dx * k, dy * k, dz * k))]
}

// ---------------------------------------------------------------- 推实体

/** 会被推的实体（control 把玩家、生物、掉落物……包成这样） */
export interface PushBody {
  /** 是哪个实体（一 tick 最多推 0.51 格，按它记） */
  key: object
  box(): AABB
  readonly velocity: { x: number; y: number; z: number }
  readonly onGround: boolean
  /** 走 (x, y, z)，照常碰撞（原版 Entity.move，MoverType.PISTON） */
  move(x: number, y: number, z: number): void
  /** 是不是站在 (x, y, z) 这一格上 */
  standsOn(x: number, y: number, z: number): boolean
}

/** 原版 PistonMath.getMovementArea：盒子往 d 走 k，扫过的那一片（不含盒子自己） */
function sweep(b: AABB, d: Dir, k: number): AABB {
  const [x, y, z] = DIR_VEC[d]
  return x < 0 ? new AABB(b.minX - k, b.minY, b.minZ, b.minX, b.maxY, b.maxZ)
    : x > 0 ? new AABB(b.maxX, b.minY, b.minZ, b.maxX + k, b.maxY, b.maxZ)
    : y < 0 ? new AABB(b.minX, b.minY - k, b.minZ, b.maxX, b.minY, b.maxZ)
    : y > 0 ? new AABB(b.minX, b.maxY, b.minZ, b.maxX, b.maxY + k, b.maxZ)
    : z < 0 ? new AABB(b.minX, b.minY, b.minZ - k, b.maxX, b.maxY, b.minZ)
    : new AABB(b.minX, b.minY, b.maxZ, b.maxX, b.maxY, b.maxZ + k)
}
const union = (a: AABB, b: AABB) => new AABB(Math.min(a.minX, b.minX), Math.min(a.minY, b.minY), Math.min(a.minZ, b.minZ), Math.max(a.maxX, b.maxX), Math.max(a.maxY, b.maxY), Math.max(a.maxZ, b.maxZ))
/** b 要往 d 走多远才让 a 不碰着它（原版 getMovement） */
const overlap = (a: AABB, d: Dir, b: AABB): number => {
  const axis = d < 2 ? 1 : d < 4 ? 2 : 0
  return DIR_VEC[d][axis] > 0 ? a.max(axis) - b.min(axis) : b.max(axis) - a.min(axis)
}

/** 每个实体这一 tick 已经被活塞推了多少（原版 Entity.limitPistonMovement：每个方向最多 0.51） */
const pushed = new WeakMap<object, { t: number; d: Cell }>()
function pistonMove(e: PushBody, d: Dir, k: number, through: Dir, time: number): void {
  const [x, y, z] = DIR_VEC[d]
  const axis = x ? 0 : y ? 1 : 2
  let done = pushed.get(e.key)
  if (!done || done.t !== time) pushed.set(e.key, (done = { t: time, d: [0, 0, 0] }))
  const want = (x + y + z) * k
  const total = Math.min(Math.max(want + done.d[axis], -0.51), 0.51)
  const real = total - done.d[axis]
  done.d[axis] = total
  if (Math.abs(real) <= Math.fround(1e-5)) return
  noClip = through
  try {
    e.move(axis === 0 ? real : 0, axis === 1 ? real : 0, axis === 2 ? real : 0)
  } finally {
    noClip = null
  }
}

/** 正在动的方块这一 tick 走半格，把实体推开（原版 moveCollidedEntities、moveStuckEntities）。(x, y, z) 是它的格子 */
export function pushEntities(m: Moving, x: number, y: number, z: number, next: number, time: number, near: (region: AABB) => Iterable<PushBody>): void {
  const dir = moveDir(m)
  const by = next - m.progress
  const k = shift(m, m.progress)
  const [fx, fy, fz] = DIR_VEC[m.facing]
  const place = (b: AABB) => b.move(x + fx * k, y + fy * k, z + fz * k)
  const boxes = collisionBoxes(collisionState(m)).map(place)
  if (!boxes.length) return
  const bounds = boxes.reduce(union)
  const slime = BLOCK_OF[m.state] === SLIME
  for (const e of [...near(union(sweep(bounds, dir, by), bounds))]) {
    if (slime) {
      // 粘液块把实体弹出去
      const [vx, vy, vz] = DIR_VEC[dir]
      if (vx) e.velocity.x = vx
      else if (vy) e.velocity.y = vy
      else e.velocity.z = vz
    }
    let d = 0
    for (const b of boxes) {
      const area = sweep(b, dir, by)
      const own = e.box()
      if (!area.intersects(own)) continue
      d = Math.max(d, overlap(area, dir, own))
      if (d >= by) break
    }
    if (d <= 0) continue
    pistonMove(e, dir, Math.min(d, by) + 0.01, dir, time)
    if (!m.extending && m.source) outOfBase(x, y, z, e, dir, by, time)
  }
  // 蜂蜜块：站在上面的跟着横着走
  if (BLOCK_OF[m.state] !== HONEY || dir < 2) return
  const top = collisionBoxes(m.state).reduce((h, b) => Math.max(h, b.maxY), 0)
  const region = place(new AABB(0, top, 0, 1, 1.5000010000000001, 1))
  for (const e of [...near(region)]) {
    if (!e.onGround) continue
    const b = e.box()
    const [px, pz] = [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2]
    if (e.standsOn(x, y, z) || (px >= region.minX && px <= region.maxX && pz >= region.minZ && pz <= region.maxZ)) pistonMove(e, dir, by, dir, time)
  }
}

/** 收回来时被头带进底座那一格的，再推出去（原版 fixEntityWithinPistonBase） */
function outOfBase(x: number, y: number, z: number, e: PushBody, dir: Dir, by: number, time: number): void {
  const own = e.box()
  const cell = new AABB(x, y, z, x + 1, y + 1, z + 1)
  if (!own.intersects(cell)) return
  const back = opposite(dir)
  const d = overlap(cell, back, own) + 0.01
  const cut = new AABB(Math.max(cell.minX, own.minX), Math.max(cell.minY, own.minY), Math.max(cell.minZ, own.minZ), Math.min(cell.maxX, own.maxX), Math.min(cell.maxY, own.maxY), Math.min(cell.maxZ, own.maxZ))
  if (Math.abs(d - (overlap(cell, back, cut) + 0.01)) < 0.01) pistonMove(e, back, Math.min(d, by) + 0.01, dir, time)
}

/** 碰撞用的形状：moving_piston 换成正在动的那个方块（其余的不变）。它会伸到旁边那一格，所以找碰撞箱时要往外多看 reach 格 */
export function withMoving(shape: ShapeFn, moving: (x: number, y: number, z: number) => Moving | null, reach = () => 1): ShapeFn {
  return Object.assign(
    (x: number, y: number, z: number) => {
      const m = moving(x, y, z)
      return m ? movingShape(m) : shape(x, y, z)
    },
    { reach }
  )
}

export const isMovingState = (s: number) => BLOCK_OF[s] === MOVING_PISTON
