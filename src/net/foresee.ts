import { canBreakInCreative } from '../items/tools'
import { isContainer } from '../items/containers'
import { isBed } from '../player/bed'
import type { Person } from '../control/person'
import { BLOCKS, BLOCK_OF, BlockType, FLUIDS, FluidKind, NAME_BY_STATE, propOf, withState } from '../terrain/blocks'
import { useBlock } from '../terrain/placement'
import { toggleWire, useRedstone } from '../terrain/redstone'

/**
 * 点下去会怎样（v46，客人这边）：只猜看得准的几样，画面先变，主人的回音来了再对。
 * 挖掉一格、放下一个方块、开关门。箱子掉什么、村民卖不卖、桶里倒出来流到哪，都等主人。
 */

export type Cells = readonly (readonly [x: number, y: number, z: number, state: number])[]

/** 挖掉这一格剩下什么；挖不动是 null（含水的留下水） */
export function dug(p: Person, x: number, y: number, z: number): Cells | null {
  const s = p.terrain.getBlock(x, y, z)
  if (s === null || !BLOCKS[BLOCK_OF[s]].breakable) return null
  const wet = FLUIDS[s].kind === FluidKind.water && FLUIDS[s].source && BLOCK_OF[s] !== BlockType.water
  return [[x, y, z, wet ? BlockType.water : BlockType.air]]
}

/** 右键方块：哪几格会变；placed：是把手上的放下去了。会发生点什么、可是看不准是 'wait'；什么都不会变是 null */
export function clicked(p: Person): { cells: Cells; placed: boolean } | 'wait' | null {
  const { aim } = p
  const t = aim.target
  if (!t) return null
  const s = p.terrain.getBlock(t.x, t.y, t.z)
  if (s === null) return null
  if (!p.sneaking) {
    const name = NAME_BY_STATE[s]
    if (isBed(s) || isContainer(name) || OPENS.test(name)) return 'wait'
    const to = useRedstone(s) ?? toggleWire(p.realm.placeWorld, t.x, t.y, t.z, s) ?? useBlock(s, p.yaw)
    if (to !== null) {
      const cells: [number, number, number, number][] = [[t.x, t.y, t.z, to]]
      // 门有两半
      const half = propOf(s, 'half')
      const y = t.y + (half === 'lower' ? 1 : -1)
      const other = name.endsWith('_door') ? p.terrain.getBlock(t.x, y, t.z) : null
      if (other !== null && BLOCK_OF[other] === BLOCK_OF[s]) cells.push([t.x, y, t.z, withState(other, { open: propOf(to, 'open') === 'true' })])
      return { cells, placed: false }
    }
  }
  const cells = p.work.plan(t)
  return cells && { cells, placed: true }
}
/** 右键它是做别的事（打开、敲、摘、倒），不会把手上的放下去 */
const OPENS = /^minecraft:(bell|beacon|crafting_table|enchanting_table|(chipped_|damaged_)?anvil|grindstone|smithing_table|ender_chest|dragon_egg|\w*cauldron|sweet_berry_bush|end_portal_frame)$/

export const breaksNow = (p: Person): boolean => p.mode === 'creative' && canBreakInCreative(p.held?.item)
