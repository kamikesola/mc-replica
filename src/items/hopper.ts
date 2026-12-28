import { isBox } from './shulkerBox'
import { BLOCK_OF, NAME_BY_BLOCK, propOf } from '../terrain/blocks'
import { chestPartnerDir, DIR_NAMES, DIR_VEC, Dir, opposite } from '../terrain/placement'
import { brewingAccepts, isFuel, furnaceInputChanged, type BlockEntity, type FurnaceEntity, type HopperEntity } from './containers'
import type { ItemEntity } from './entities'
import { sameItem, withCount } from './inventory'
import { maxStack, type ItemStack } from './items'

/**
 * 漏斗（v22，原版 HopperBlockEntity，1.21.4）。
 *
 * 每 tick 数一下冷却；到了就先往前推一个，再从上面拿一个。推了或者拿了，就歇 8 tick——一秒 2.5 个。
 * 推：facing 那边的容器，从第一格开始找一个塞得进去的
 * 拿：上面那格的容器；没有容器，就吸掉在上面的物品（一整堆一次吸进来）。上面是完整方块的话吸不到（蜂巢除外）
 * 有红石信号就停下（方块状态 enabled = false）。
 *
 * 一个容易漏的细节：空漏斗收到别的漏斗推来的第一个东西时，自己也要歇 8 tick；如果它这一 tick 已经轮过了，只歇 7。
 * 一串漏斗能一格一格匀速传下去，就靠这个。结果和原版服务端逐 tick 对照过（tests/fixtures/machines22.json 的 hop）。
 */

/** 一个容器给漏斗、投掷器看的样子：哪些格子、能放什么、能拿什么 */
export interface ContainerView {
  size: number
  get(i: number): ItemStack | null
  set(i: number, st: ItemStack | null): void
  /** 从 d 这一面能碰到哪些格子 */
  slots(d: Dir | null): number[]
  canPlace(i: number, st: ItemStack, d: Dir | null): boolean
  canTake(i: number, st: ItemStack, d: Dir | null): boolean
  /** 是漏斗的话：它自己（冷却） */
  hopper: HopperEntity | null
  /** 改过了（要存档） */
  changed(): void
}

export interface HopperWorld {
  get(x: number, y: number, z: number): number | null
  entity(x: number, y: number, z: number, blockName: string): BlockEntity | null
  /** 这个盒子里地上的物品 */
  items(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): ItemEntity[]
  /** 碰撞箱是不是完整的一格 */
  fullBlock(s: number): boolean
  changed(x: number, y: number, z: number): void
  /** v25：这个盒子里能装东西的矿车 */
  carts?(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): ContainerView[]
  /** 现在是第几 tick */
  readonly time: number
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i)

/** (x, y, z) 的容器（原版 HopperBlockEntity.getContainerAt）：大箱子两半合在一起；上面压着东西的箱子照样能存取 */
export function containerAt(w: Omit<HopperWorld, 'items' | 'time' | 'fullBlock'>, x: number, y: number, z: number, at: [number, number, number] = [x + 0.5, y + 0.5, z + 0.5]): ContainerView | null {
  const b = blockContainer(w, x, y, z)
  if (b || !w.carts) return b
  // v25：没有箱子，看看有没有箱子矿车、漏斗矿车（有好几辆就随便挑一辆）
  const carts = w.carts(at[0] - 0.5, at[1] - 0.5, at[2] - 0.5, at[0] + 0.5, at[1] + 0.5, at[2] + 0.5)
  return carts.length ? carts[Math.floor(Math.random() * carts.length)] : null
}

function blockContainer(w: Omit<HopperWorld, 'items' | 'time' | 'fullBlock'>, x: number, y: number, z: number): ContainerView | null {
  const s = w.get(x, y, z)
  if (s === null) return null
  const name = NAME_BY_BLOCK[BLOCK_OF[s]]
  const be = w.entity(x, y, z, name)
  if (!be || !be.items.length) return null
  const parts: BlockEntity[] = [be]
  const cells: [number, number, number][] = [[x, y, z]]
  if (/chest$/.test(name) && (propOf(s, 'type') ?? 'single') !== 'single') {
    const [dx, , dz] = DIR_VEC[chestPartnerDir(s)]
    const p = w.get(x + dx, y, z + dz)
    if (p !== null && BLOCK_OF[p] === BLOCK_OF[s] && propOf(p, 'type') !== 'single') {
      const other = w.entity(x + dx, y, z + dz, name)
      if (other) {
        // 原版 ChestBlock.combine：type = right 的那一半在前面
        if (propOf(s, 'type') === 'right') parts.push(other)
        else parts.unshift(other)
        cells.push([x + dx, y, z + dz])
      }
    }
  }
  return view(parts, () => cells.forEach((c) => w.changed(...c)))
}

export function view(parts: BlockEntity[], changed: () => void): ContainerView {
  const flat = parts.flatMap((p) => p.items.map((_, i) => [p.items, i] as const))
  const all = range(flat.length)
  const furnace = parts[0].kind === 'furnace' ? (parts[0] as FurnaceEntity) : null
  const brewing = parts[0].kind === 'brewing'
  const box = parts[0].kind === 'chest' && !!parts[0].box
  return {
    size: flat.length,
    get: (i) => flat[i][0][flat[i][1]],
    set: (i, st) => {
      const before = flat[i][0][flat[i][1]]
      flat[i][0][flat[i][1]] = st
      if (furnace && i === 0) furnaceInputChanged(furnace, before)
    },
    // 熔炉：上面放原料，旁边放燃料，下面拿产物（和用完的桶）。v26：酿造台上面放材料，旁边放瓶子和烈焰粉，下面拿瓶子（和龙息剩的空瓶）
    slots: (d) => (brewing && d !== null ? (d === Dir.up ? [3] : d === Dir.down ? [0, 1, 2, 3] : [0, 1, 2, 4]) : furnace && d !== null ? (d === Dir.up ? [0] : d === Dir.down ? [2, 1] : [1]) : all),
    canPlace: (i, st) => box ? !isBox(st.item) : brewing ? brewingAccepts(i, st.item) && (i > 2 || !flat[i][0][flat[i][1]]) : !furnace || (i === 0 ? true : i === 2 ? false : isFuel(furnace.cooking, st.item) || (st.item === 'minecraft:bucket' && furnace.items[1]?.item !== 'minecraft:bucket')),
    canTake: (i, st, d) => brewing ? i !== 3 || st.item === 'minecraft:glass_bottle' : !(furnace && d === Dir.down && i === 1) || /^minecraft:(water_)?bucket$/.test(st.item),
    hopper: parts[0].kind === 'hopper' ? (parts[0] as HopperEntity) : null,
    changed
  }
}

/** 往一格里塞（原版 tryMoveInItem），返回剩下的 */
function moveIn(from: HopperEntity | null, to: ContainerView, st: ItemStack, i: number, d: Dir | null): ItemStack | null {
  if (!to.canPlace(i, st, d)) return st
  const have = to.get(i)
  const empty = range(to.size).every((k) => !to.get(k))
  let left: ItemStack | null = st
  if (!have) {
    to.set(i, st)
    left = null
  } else {
    if (!sameItem(have, st) || have.count > maxStack(have.item)) return st
    const n = Math.min(st.count, maxStack(st.item) - have.count)
    if (n <= 0) return st
    to.set(i, withCount(have, have.count + n))
    left = st.count > n ? withCount(st, st.count - n) : null
  }
  const h = to.hopper
  if (empty && h && h.cooldown <= 8) h.cooldown = 8 - (from && (h.ticked ?? 0) >= (from.ticked ?? 0) ? 1 : 0)
  to.changed()
  return left
}

/** 把一组东西塞进容器（原版 addItem），返回塞不下的 */
export function addItem(from: HopperEntity | null, to: ContainerView, st: ItemStack, d: Dir | null): ItemStack | null {
  let left: ItemStack | null = st
  for (const i of to.slots(d)) {
    if (!left) break
    left = moveIn(from, to, left, i, d)
  }
  return left
}

/** 往前推一个 */
function eject(w: HopperWorld, x: number, y: number, z: number, s: number, be: HopperEntity): boolean {
  const facing = DIR_NAMES.indexOf(propOf(s, 'facing') as 'down') as Dir
  const [dx, dy, dz] = DIR_VEC[facing]
  const to = containerAt(w, x + dx, y + dy, z + dz)
  if (!to) return false
  const d = opposite(facing)
  // 已经满了
  if (to.slots(d).every((i) => (to.get(i)?.count ?? 0) >= maxStack(to.get(i)?.item ?? 'minecraft:air') && to.get(i))) return false
  for (let i = 0; i < be.items.length; i++) {
    const st = be.items[i]
    if (!st) continue
    if (addItem(be, to, withCount(st, 1), d)) continue
    be.items[i] = st.count > 1 ? withCount(st, st.count - 1) : null
    return true
  }
  return false
}

/** 从上面拿一个 / 吸一堆 */
function suck(w: HopperWorld, x: number, y: number, z: number, be: HopperEntity): boolean {
  return takeFrom(w, x + 0.5, y + 0.5, z + 0.5, view([be], () => w.changed(x, y, z)), true)
}

/** 中心在 (cx, cy, cz) 的漏斗（方块，或者漏斗矿车）从上面拿一个、吸一堆，放进 own。solid：上面是完整方块就吸不到 */
export function takeFrom(w: HopperWorld, cx: number, cy: number, cz: number, own: ContainerView, solid: boolean): boolean {
  const [x, y, z] = [Math.floor(cx), Math.floor(cy + 1), Math.floor(cz)]
  const from = containerAt(w, x, y, z, [cx, cy + 1, cz])
  if (from) {
    for (const i of from.slots(Dir.down)) {
      const st = from.get(i)
      if (!st || !from.canTake(i, st, Dir.down)) continue
      if (addItem(null, own, withCount(st, 1), null)) continue
      from.set(i, st.count > 1 ? withCount(st, st.count - 1) : null)
      from.changed()
      return true
    }
    return false
  }
  const above = w.get(x, y, z)
  if (solid && above !== null && w.fullBlock(above) && !/^minecraft:(beehive|bee_nest)$/.test(NAME_BY_BLOCK[BLOCK_OF[above]])) return false
  for (const e of w.items(cx - 0.5, cy + 3 / 16, cz - 0.5, cx + 0.5, cy + 1.5, cz + 0.5)) {
    if (e.removed) continue
    const left = addItem(null, own, e.stack, null)
    if (left && left.count === e.stack.count) continue
    if (left) {
      e.stack = left
      continue // 没吸完不算吸到，接着看下一堆（原版 addItem 返回 false）
    }
    e.removed = true
    return true
  }
  return false
}

/** 漏斗的一个 tick（原版 pushItemsTick）。返回里面的东西有没有动 */
export function hopperTick(w: HopperWorld, x: number, y: number, z: number, s: number, be: HopperEntity): boolean {
  be.cooldown--
  be.ticked = w.time
  if (be.cooldown > 0) return false
  be.cooldown = 0
  if (propOf(s, 'enabled') === 'false') return false
  let moved = be.items.some((i) => i) && eject(w, x, y, z, s, be)
  if (!be.items.every((i) => i && i.count === maxStack(i.item))) moved = suck(w, x, y, z, be) || moved
  if (moved) {
    be.cooldown = 8
    w.changed(x, y, z)
  }
  return moved
}
