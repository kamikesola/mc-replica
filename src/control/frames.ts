import { sound } from '../sound/bus'
import { rayBox } from '../entity/clip'
import type { ArrowTarget } from '../entity/arrow'
import { ItemFrame, type FrameSave } from '../entity/itemFrame'
import type { ThrownTarget } from '../entity/thrown'
import { withCount } from '../items/inventory'
import type { ItemStack } from '../items/items'
import { itemInfo, type ScriptHost } from '../mod/script'
import type { Dimension } from '../sky/formulas'
import type Ground from '../terrain/ground'
import { BLOCK_OF, NAME_BY_BLOCK } from '../terrain/blocks'
import { DIR_NAMES, dirOf, type Dir } from '../terrain/placement'
import { AABB, noCollision, type ShapeFn, type Vec3 } from './physics'

/**
 * 展示框接到游戏里（v36）：挂上去、放东西、转、打下来、墙没了就掉。
 * 和末影水晶一样按维度放在世界信息里，不跟着区块存；人不在的维度里它们不动。
 */

export interface FramesHost {
  terrain: Ground
  shape: ShapeFn
  scripts(): ScriptHost | null
  drop(at: Vec3, st: ItemStack): void
}
export type FramesSave = Partial<Record<Dimension, FrameSave[]>>

/** 后面那一格要是实心的，或者是中继器、比较器（原版 HangingEntity.survives） */
const DIODE = /^minecraft:(repeater|comparator)$/

export class Frames {
  private readonly all = new Map<Dimension, ItemFrame[]>()
  private ticks = 0

  constructor(private readonly h: FramesHost) {}

  get list(): ItemFrame[] {
    const d = this.h.terrain.dimension
    let l = this.all.get(d)
    if (!l) this.all.set(d, (l = []))
    return l
  }
  load(s?: FramesSave): void {
    this.all.clear()
    for (const [d, l] of Object.entries(s ?? {})) this.all.set(d as Dimension, l.map((f) => ItemFrame.load(f)))
  }
  toJSON(): FramesSave {
    return Object.fromEntries([...this.all].filter(([, l]) => l.length).map(([d, l]) => [d, l.map((f) => f.toJSON())]))
  }

  /** 结构自带的（末地城船上的鞘翅） */
  add(x: number, y: number, z: number, face: Dir, item: ItemStack | null): ItemFrame {
    const f = new ItemFrame(x, y, z, face)
    f.item = item
    this.list.push(f)
    return f
  }

  /** 挂得住吗；null：那边还没加载 */
  private holds(f: ItemFrame): boolean | null {
    const s = this.h.terrain.getBlock(...f.wall)
    if (s === null || this.h.terrain.getBlock(f.x, f.y, f.z) === null) return null
    if (!noCollision(f.box.deflate(1e-6), this.h.shape)) return false
    if (!DIODE.test(NAME_BY_BLOCK[BLOCK_OF[s]]) && !solid(this.h.shape, f.wall)) return false
    return !this.list.some((o) => o !== f && !o.removed && o.box.intersects(f.box))
  }

  tick(): void {
    // 原版每 100 tick 看一次
    if (++this.ticks % 100 || !this.list.length) return
    for (const f of this.list) if (this.holds(f) === false) this.breakOff(f, true)
    this.sweep()
  }

  private sweep(): void {
    this.all.set(this.h.terrain.dimension, this.list.filter((f) => !f.removed))
  }

  private ask(f: ItemFrame, action: 'place' | 'insert' | 'rotate' | 'hit', item: ItemStack | null, player: boolean): boolean {
    const sc = this.h.scripts()
    return !sc?.listens('itemFrame') || !sc.emit('itemFrame', { x: f.x, y: f.y, z: f.z, face: DIR_NAMES[f.face], action, item: itemInfo(item), player }).cancelled
  }

  /** 拿着展示框点一面墙：挂上去；挂不住返回 false */
  put(t: { x: number; y: number; z: number; nx: number; ny: number; nz: number }, item: string): boolean {
    const glow = item === 'minecraft:glow_item_frame'
    if (!glow && item !== 'minecraft:item_frame') return false
    const f = new ItemFrame(t.x + t.nx, t.y + t.ny, t.z + t.nz, dirOf(t.nx, t.ny, t.nz), glow)
    if (this.holds(f) !== true || !this.ask(f, 'place', null, true)) return false
    this.list.push(f)
    this.say(f, 'place')
    return true
  }

  /** 右键：空的放一个进去，有东西就转一下。返回手上用掉几个；null：什么都没做 */
  use(f: ItemFrame, held: ItemStack | null): number | null {
    if (f.item) {
      if (!this.ask(f, 'rotate', f.item, true)) return 0
      f.turn = (f.turn + 1) % 8
      this.say(f, 'rotate_item')
      return 0
    }
    if (!held) return null
    if (!this.ask(f, 'insert', held, true)) return 0
    f.item = withCount(held, 1)
    f.turn = 0
    this.say(f, 'add_item')
    return 1
  }
  private say(f: ItemFrame, what: string): void {
    sound(`entity.${f.glow ? 'glow_' : ''}item_frame.${what}`, f.pos, 1, 1, 'neutral') // v37
  }

  /** 打一下：先把里面的打出来，空的再打就下来了。keep：创造模式不掉东西 */
  hit(f: ItemFrame, o: { player: boolean; keep?: boolean; blast?: boolean }): void {
    if (f.removed || !this.ask(f, 'hit', f.item, o.player)) return
    if (f.item && !o.blast) {
      if (!o.keep) this.h.drop(f.pos, f.item)
      f.item = null
      this.say(f, 'remove_item')
      return
    }
    this.breakOff(f, !o.keep)
    this.sweep()
  }
  private breakOff(f: ItemFrame, drops: boolean): void {
    f.removed = true
    this.say(f, 'break')
    if (!drops) return
    this.h.drop(f.pos, { item: f.glow ? 'minecraft:glow_item_frame' : 'minecraft:item_frame', count: 1 })
    if (f.item) this.h.drop(f.pos, f.item)
  }

  /** 爆炸：范围里、中间没挡着的都下来 */
  blast(at: Vec3, r: number, open: (p: Vec3) => boolean): void {
    const box = new AABB(at.x - r * 2, at.y - r * 2, at.z - r * 2, at.x + r * 2, at.y + r * 2, at.z + r * 2)
    for (const f of [...this.list]) if (f.box.intersects(box) && open(f.pos)) this.hit(f, { player: false, blast: true })
  }

  pick(eye: Vec3, dir: Vec3, max: number): { what: ItemFrame; dist: number } | null {
    let best: { what: ItemFrame; dist: number } | null = null
    for (const f of this.list) {
      const d = f.removed ? null : rayBox(eye, dir, f.box)
      if (d !== null && d <= max && (!best || d < best.dist)) best = { what: f, dist: d }
    }
    return best
  }

  /** 箭、雪球打得到 */
  targets(playerOwns: (o: unknown) => boolean): (ArrowTarget & ThrownTarget)[] {
    return this.list
      .filter((f) => !f.removed)
      .map((f) => ({
        pos: f.pos,
        width: 0.75,
        height: 0.75,
        box: f.box,
        kind: f.kind,
        hurtByArrow: (_n, a) => {
          this.hit(f, { player: playerOwns(a.owner) })
          return true
        },
        hurtByThrown: (t) => this.hit(f, { player: playerOwns(t.owner) })
      }))
  }
}

/** 原版 BlockState.isSolid：碰撞箱平均边长 ≥ 0.7291666666666666，或者高度满一格 */
function solid(shape: ShapeFn, [x, y, z]: [number, number, number]): boolean {
  const boxes = shape(x, y, z)
  if (!boxes.length) return false
  const span = (k: 0 | 1 | 2) => Math.max(...boxes.map((b) => b.max(k))) - Math.min(...boxes.map((b) => b.min(k)))
  return (span(0) + span(1) + span(2)) / 3 >= 0.7291666666666666 || span(1) >= 1
}
