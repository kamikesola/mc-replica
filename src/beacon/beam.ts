import { BLOCK_OF, NAME_BY_BLOCK } from '../terrain/blocks'
import { LIGHT_BLOCK } from '../terrain/light/LightEngine'

/**
 * 信标的光柱（v41，原版 BeaconBlockEntity.tick 里往上看的那一段）：从信标那一格往上，一段一段的，每段一个颜色、几格高。
 * 染色玻璃、染色玻璃板给光柱换颜色：信标上面第一块玻璃直接换成它的颜色，再往上是和下面的颜色对半混。
 * 完全挡光的方块挡得住（基岩除外），一挡住整根都没有。
 */
export interface Segment {
  color: number
  height: number
}

/** 羊毛那 16 种颜色（原版 DyeColor 的 textureDiffuseColor） */
const GLASS: Record<string, number> = {
  white: 0xf9fffe, orange: 0xf9801d, magenta: 0xc74ebd, light_blue: 0x3ab3da, yellow: 0xfed83d, lime: 0x80c71f, pink: 0xf38baa, gray: 0x474f52,
  light_gray: 0x9d9d97, cyan: 0x169c9c, purple: 0x8932b8, blue: 0x3c44aa, brown: 0x835432, green: 0x5e7c16, red: 0xb02e26, black: 0x1d1d21
}
/** 这个方块给光柱什么颜色；不是玻璃是 null */
export function beamColor(name: string): number | null {
  if (name === 'minecraft:beacon') return GLASS.white
  const m = /^minecraft:(.+)_stained_glass(_pane)?$/.exec(name)
  return m ? (GLASS[m[1]] ?? null) : null
}
/** 对半混（原版 ARGB.average）：每个通道相加，除以 2 取整 */
const average = (a: number, b: number) => ((((a >> 16) & 255) + ((b >> 16) & 255)) >> 1 << 16) | ((((a >> 8) & 255) + ((b >> 8) & 255)) >> 1 << 8) | (((a & 255) + (b & 255)) >> 1)

export const blocksBeam = (s: number): boolean => LIGHT_BLOCK[s] >= 15 && NAME_BY_BLOCK[BLOCK_OF[s]] !== 'minecraft:bedrock'

/** 从第 from 格看到第 to 格，接在 list 后面。返回看到了哪一格；挡住了是 null */
export function beamSegments(list: Segment[], block: (y: number) => number, from: number, to: number): number | null {
  let y = from
  for (; y <= to; y++) {
    const s = block(y)
    const c = beamColor(NAME_BY_BLOCK[BLOCK_OF[s]])
    const last = list[list.length - 1]
    if (c !== null) {
      if (list.length <= 1) list.push({ color: c, height: 1 })
      else if (c === last.color) last.height++
      else list.push({ color: average(last.color, c), height: 1 })
    } else if (!last || blocksBeam(s)) return null
    else last.height++
  }
  return y - 1
}
