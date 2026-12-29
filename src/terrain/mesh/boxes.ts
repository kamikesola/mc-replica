import { BLOCK_OF, BLOCKS, NAME_BY_BLOCK, propOf } from '../blocks'
import { collisionBoxes } from '../../control/shapes'
import { TEXTURE_LAYER, type TextureName } from '../textures/painters'

/**
 * 用几个小盒子拼出来的方块（v22，没有资源包时）：漏斗、铁砧，还有火把、拉杆、按钮、红石线、中继器。
 * v26 起还有酿造台。以前火把、拉杆画成两片大叉，红石电路根本看不懂。尺寸照原版的模型，斜着的（墙上的火把、拉杆的杆）用几截错开的小方块代替。
 */
export interface Box {
  /** 像素坐标 [x0, y0, z0, x1, y1, z1]，一格 16 */
  box: number[]
  /** 画哪几面（-x +x -y +y -z +z） */
  faces: number[]
  layer: number
}

const ALL = [0, 1, 2, 3, 4, 5]
const SIDE4 = [0, 1, 4, 5]
const L = (n: TextureName) => TEXTURE_LAYER[n]
const at = (box: number[], t: TextureName, faces = ALL): Box => ({ box, faces, layer: L(t) })

const cache = new Map<number, Box[]>()
export function boxesOf(s: number): Box[] {
  let b = cache.get(s)
  if (!b) cache.set(s, (b = make(s)))
  return b
}

/** 从朝北的样子转到 facing（绕 y 轴，90° 一下） */
function turn(b: Box[], facing: string): Box[] {
  const n = ['north', 'east', 'south', 'west'].indexOf(facing)
  if (n <= 0) return b
  // 朝向的下标：-x 0、+x 1、-z 4、+z 5；顺时针转一下：北 → 东 → 南 → 西
  const next: Record<number, number> = { 4: 1, 1: 5, 5: 0, 0: 4, 2: 2, 3: 3 }
  let out = b
  for (let i = 0; i < n; i++) out = out.map(({ box: [x0, y0, z0, x1, y1, z1], faces, layer }) => ({ box: [16 - z1, y0, x0, 16 - z0, y1, x1], faces: faces.map((f) => next[f]), layer }))
  return out
}

/** 贴在地上的样子 → 贴在墙上（朝北，背后是南墙）、天花板上 */
function attach(b: Box[], face: string): Box[] {
  if (face === 'floor') return b
  const map: (b: number[]) => number[] = face === 'ceiling' ? ([x0, y0, z0, x1, y1, z1]) => [x0, 16 - y1, z0, x1, 16 - y0, z1] : ([x0, y0, z0, x1, y1, z1]) => [x0, 16 - z1, 16 - y1, x1, 16 - z0, 16 - y0]
  return b.map((q) => ({ ...q, box: map(q.box), faces: ALL }))
}

/** 朝上的样子 → 朝着 facing（v24，活塞） */
function aim(b: Box[], facing: string): Box[] {
  if (facing === 'up') return b
  if (facing === 'down') return b.map(({ box: [x0, y0, z0, x1, y1, z1], faces, layer }) => ({ box: [x0, 16 - y1, z0, x1, 16 - y0, z1], faces: faces.map((f) => (f === 2 || f === 3 ? 5 - f : f)), layer }))
  // 先放倒，脸朝北
  const next: Record<number, number> = { 3: 4, 2: 5, 4: 2, 5: 3, 0: 0, 1: 1 }
  return turn(b.map(({ box: [x0, y0, z0, x1, y1, z1], faces, layer }) => ({ box: [x0, z0, 16 - y1, x1, z1, 16 - y0], faces: faces.map((f) => next[f]), layer })), facing)
}

/** 往四边伸出去的（栅栏、墙、玻璃板）：中间一根柱子，连着哪边就往哪边加一截（arm 写的是朝北的样子） */
function sides(s: number, post: Box[], arm: (how: string) => Box[]): Box[] {
  const out = [...post]
  for (const d of ['north', 'east', 'south', 'west']) {
    const how = String(propOf(s, d))
    if (how !== 'false' && how !== 'none') out.push(...turn(arm(how), d))
  }
  return out
}

function make(s: number): Box[] {
  const name = NAME_BY_BLOCK[BLOCK_OF[s]].replace('minecraft:', '')
  const p = (k: string) => String(propOf(s, k))
  const facing = p('facing')
  if (name === 'hopper') return hopper(facing)
  // v28：4 像素厚的一片，只画正面和背面
  if (name === 'nether_portal') return p('axis') === 'z' ? [at([6, 0, 0, 10, 16, 16], 'nether_portal', [0, 1])] : [at([0, 0, 6, 16, 16, 10], 'nether_portal', [4, 5])]
  // v34：薄薄一层，只有上下两面；星空在着色器里画（materials.ts）
  if (name === 'end_portal') return [at([0, 6, 0, 16, 12, 16], 'end_portal', [2, 3])]
  // v35：龙蛋：一圈圈叠起来（原版 dragon_egg.json）
  if (name === 'dragon_egg') return ([[6, 15, 10, 16], [5, 14, 11, 15], [4, 13, 12, 14], [3, 11, 13, 13], [2, 8, 14, 11], [1, 3, 15, 8], [2, 1, 14, 3], [3, 0, 13, 1]] as const).map(([a, y0, b, y1]) => at([a, y0, a, b, y1, b], 'dragon_egg'))
  if (name === 'end_portal_frame') {
    const base = [at([0, 0, 0, 16, 13, 16], 'end_portal_frame_side', SIDE4), at([0, 0, 0, 16, 13, 16], 'end_portal_frame_top', [3]), at([0, 0, 0, 16, 13, 16], 'end_stone', [2])]
    return p('eye') === 'true' ? [...base, at([4, 13, 4, 12, 16, 12], 'end_portal_frame_eye', [0, 1, 3, 4, 5])] : base
  }
  if (name === 'brewing_stand') {
    // v26：中间一根烈焰棒，三个石头底座，上面放着瓶子（原版 brewing_stand*.json）
    const spots: [number, number][] = [[11, 7], [3, 2], [3, 12]]
    const out = [at([7, 0, 7, 9, 14, 9], 'yellow_concrete'), at([9, 0, 5, 15, 2, 11], 'cobblestone'), at([1, 0, 1, 7, 2, 7], 'cobblestone'), at([1, 0, 9, 7, 2, 15], 'cobblestone')]
    spots.forEach(([x, z], i) => {
      if (p(`has_bottle_${i}`) !== 'true') return
      out.push(at([x - 0.5, 2, z - 0.5, x + 2.5, 5.5, z + 2.5], 'light_blue_concrete'), at([x + 0.3, 5.5, z + 0.3, x + 1.7, 8, z + 1.7], 'ice'))
    })
    return out
  }
  // v40：村子里干活的方块（尺寸照原版的模型）
  if (name === 'composter') {
    const n = Number(p('level'))
    const wall = [[0, 2, 0, 16, 16, 2], [0, 2, 14, 16, 16, 16], [0, 2, 2, 2, 16, 14], [14, 2, 2, 16, 16, 14]].map((b) => at(b, 'composter_side', [0, 1, 4, 5]))
    const top = [[0, 0, 0, 16, 16, 2], [0, 0, 14, 16, 16, 16], [0, 0, 2, 2, 16, 14], [14, 0, 2, 16, 16, 14]].map((b) => at(b, 'composter_top', [3]))
    return [at([0, 0, 0, 16, 2, 16], 'composter_side', [0, 1, 2, 4, 5]), ...wall, ...top, at([2, 0, 2, 14, n ? Math.min(1 + n * 2, 15) : 2, 14], n ? 'compost' : 'composter_top', [3])]
  }
  if (name === 'lectern') {
    // 底座、柱子，斜着的台面用三级小台阶代替；朝着 facing 的那边低
    const slope = [0, 1, 2, 3].map((i) => at([0, 11 + i, 1 + i * 3.5, 16, 13 + i, 4.5 + i * 3.5], 'lectern_side'))
    const book = p('has_book') === 'false' ? [] : [0, 1, 2, 3].map((i) => at([2, 13 + i, 1.5 + i * 3.3, 14, 13.6 + i, 4.8 + i * 3.3], 'lectern_top', [3]))
    return turn([at([0, 0, 0, 16, 2, 16], 'lectern_side'), at([4, 2, 4, 12, 13, 12], 'bookshelf', SIDE4), ...slope, ...book], facing)
  }
  // v41：玻璃罩子里一块黑曜石底座，上面一颗发光的（尺寸照原版的模型）
  if (name === 'beacon') return [at([0, 0, 0, 16, 16, 16], 'beacon_glass'), at([2, 0.1, 2, 14, 3, 14], 'obsidian'), at([3, 3, 3, 13, 14, 13], 'beacon_core')]
  if (name === 'stonecutter') return turn([at([0, 0, 0, 16, 9, 16], 'stonecutter_side', [0, 1, 2, 4, 5]), at([0, 0, 0, 16, 9, 16], 'stonecutter_top', [3]), at([2, 9, 7.9, 14, 14, 8.1], 'saw', [3, 4, 5]), at([4, 14, 7.9, 12, 16, 8.1], 'saw')], facing)
  if (name === 'grindstone') {
    const legs = [at([2, 0, 6, 4, 7, 10], 'log'), at([12, 0, 6, 14, 7, 10], 'log'), at([2, 7, 5, 4, 13, 11], 'planks'), at([12, 7, 5, 14, 13, 11], 'planks')]
    return turn(attach([...legs, at([4, 4, 2, 12, 16, 14], 'grindstone_wheel')], p('face')), facing)
  }
  if (name.endsWith('cauldron')) {
    const feet = [[0, 0], [12, 0], [0, 12], [12, 12]].map(([x, z]) => at([x, 0, z, x + 4, 3, z + 4], 'cauldron_side'))
    const wall = [[0, 3, 0, 16, 16, 2], [0, 3, 14, 16, 16, 16], [0, 3, 2, 2, 16, 14], [14, 3, 2, 16, 16, 14]].map((b) => at(b, 'cauldron_side'))
    const full = name === 'cauldron' ? [] : [at([2, 4, 2, 14, name === 'lava_cauldron' ? 15 : 6 + 3 * Number(p('level')), 14], name === 'lava_cauldron' ? 'lava' : name === 'water_cauldron' ? 'light_blue_concrete' : 'snow', [3])]
    return [...feet, ...wall, at([2, 3, 2, 14, 4, 14], 'cauldron_inner', [2, 3]), ...full]
  }
  if (name === 'bell') {
    const how = p('attachment')
    const body = [at([5, 6, 5, 11, 13, 11], 'bell'), at([4, 4, 4, 12, 6, 12], 'bell')]
    if (how === 'floor') return turn([...body, at([0, 0, 6, 2, 16, 10], 'cobblestone'), at([14, 0, 6, 16, 16, 10], 'cobblestone'), at([2, 13, 7, 14, 15, 9], 'log')], facing)
    if (how === 'ceiling') return turn([...body, at([7, 13, 7, 9, 16, 9], 'log')], facing)
    return turn([...body, at([7, 13, how === 'double_wall' ? 0 : 0, 9, 15, how === 'double_wall' ? 16 : 13], 'log')], facing)
  }
  if (name.endsWith('anvil')) {
    const b = [at([2, 0, 2, 14, 4, 14], 'anvil'), at([4, 4, 3, 12, 5, 13], 'anvil'), at([6, 5, 4, 10, 10, 12], 'anvil', SIDE4), at([3, 10, 0, 13, 16, 16], 'anvil', [0, 1, 2, 4, 5]), at([3, 10, 0, 13, 16, 16], `${name}_top` as TextureName, [3])]
    return turn(b, facing)
  }
  if (name.endsWith('torch')) {
    const head: TextureName = name.startsWith('soul') ? 'light_blue_concrete' : name.startsWith('redstone') ? (p('lit') === 'true' ? 'redstone_on' : 'redstone_off') : 'yellow_concrete'
    if (!name.includes('wall')) return [at([7, 0, 7, 9, 8, 9], 'planks', SIDE4), at([7, 8, 7, 9, 10, 9], head)]
    // 朝北的插在南墙上，往北歪
    return turn([at([7, 3, 14, 9, 6, 16], 'planks'), at([7, 6, 13, 9, 9, 15], 'planks'), at([7, 9, 12, 9, 11, 14], 'planks'), at([7, 11, 11.5, 9, 13, 13.5], head)], facing)
  }
  if (name === 'lever') {
    // 杆歪向哪边：没拉的时候朝着 facing（在墙上就是朝上），拉了倒过来
    const d = p('powered') === 'true' ? 1 : -1
    const stick = [0, 1, 2].map((i) => at([7, 3 + i * 2.5, 7 + d * (0.5 + i * 1.8), 9, 5.5 + i * 2.5, 9 + d * (0.5 + i * 1.8)], 'planks'))
    return turn(attach([at([5, 0, 4, 11, 3, 12], 'cobblestone'), ...stick], p('face')), facing)
  }
  if (name.endsWith('_button')) {
    const t = BLOCKS[BLOCK_OF[s]].textures.top
    return turn(attach([at([5, 0, 6, 11, p('powered') === 'true' ? 1 : 2, 10], t)], p('face')), facing)
  }
  if (name === 'repeater') {
    const torch = (z: number): Box[] => [at([7, 2, z, 9, 5, z + 2], 'planks', SIDE4), at([7, 5, z, 9, 7, z + 2], p('powered') === 'true' ? 'redstone_on' : 'redstone_off')]
    // facing 指着输入那边；朝南的输出在北边，那边的火把不动，另一个跟着延迟往后挪
    const b = [at([0, 0, 0, 16, 2, 16], 'machine_top'), ...torch(2), ...torch(4 + 2 * Number(p('delay')))]
    return turn(b, { south: 'north', west: 'east', north: 'south', east: 'west' }[facing] ?? 'north')
  }
  if (name === 'comparator') {
    // 输入那边两个小火把跟着亮灭，输出那边一个是模式：减法亮着，比较灭着、缩下去一截
    const lit: TextureName = p('powered') === 'true' ? 'redstone_on' : 'redstone_off'
    const torch = (x: number, z: number, t: TextureName, low = 0): Box[] => [at([x, 2, z, x + 2, 5 - low, z + 2], 'planks', SIDE4), at([x, 5 - low, z, x + 2, 7 - low, z + 2], t)]
    const sub = p('mode') === 'subtract'
    const b = [at([0, 0, 0, 16, 2, 16], 'machine_top'), ...torch(4, 11, lit), ...torch(10, 11, lit), ...torch(7, 2, sub ? 'redstone_on' : 'redstone_off', sub ? 0 : 2)]
    return turn(b, { south: 'north', west: 'east', north: 'south', east: 'west' }[facing] ?? 'north')
  }
  if (name === 'cake') {
    const x0 = 1 + 2 * Number(p('bites'))
    return [at([x0, 0, 1, 15, 5, 15], 'brown_concrete_powder', [0, 1, 2, 4, 5]), at([x0, 5, 1, 15, 8, 15], 'white_concrete')]
  }
  // v24：蜂蜜块的碰撞箱小一圈，以前被当成花草画成了大叉
  // v29：楼梯、栅栏、墙、玻璃板。以前没有资源包时全是两片大叉，下界要塞一出来就太难看了
  const own = BLOCKS[BLOCK_OF[s]].textures.side
  // v34：门：薄薄一块，和碰撞箱一样（开着、关着都对）
  if (name.endsWith('_stairs') || name.endsWith('_door')) return collisionBoxes(s).map((b) => at([b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ].map((v) => v * 16), name === 'iron_door' && p('half') === 'lower' ? 'iron_door_bottom' : own))
  if (name.endsWith('_fence')) return sides(s, [at([6, 0, 6, 10, 16, 10], own)], () => [at([7, 6, 0, 9, 9, 6], own, [0, 1, 2, 3, 4]), at([7, 12, 0, 9, 15, 6], own, [0, 1, 2, 3, 4])])
  if (name.endsWith('_pane') || name === 'iron_bars') return sides(s, [at([7, 0, 7, 9, 16, 9], own)], () => [at([7, 0, 0, 9, 16, 7], own)])
  // v36：末地烛：底下一片，上面一根
  if (name === 'end_rod') return aim([at([6, 0, 6, 10, 1, 10], 'end_rod'), at([7, 1, 7, 9, 16, 9], 'end_rod')], facing)
  if (name === 'ender_chest') return turn([at([1, 0, 1, 15, 14, 15], 'ender_chest'), at([7, 7, 0, 9, 11, 1], 'light_gray_concrete')], facing)
  // 潜影盒：底座、盖子之间一道缝
  if (name.endsWith('shulker_box')) {
    const t = (name === 'shulker_box' ? 'shulker_shell' : name.replace('shulker_box', 'concrete')) as TextureName
    return aim([at([0, 0, 0, 16, 7, 16], t), at([1, 7, 1, 15, 8, 15], t, SIDE4), at([0, 8, 0, 16, 16, 16], t)], facing)
  }
  // 旗帜：一根杆，一块布（图案还没有）
  if (name.endsWith('_banner')) {
    const cloth = `${name.replace(/_(wall_)?banner$/, '')}_concrete` as TextureName
    if (name.endsWith('wall_banner')) return turn([at([1, 13, 14, 15, 14.5, 15.5], 'planks'), at([1.5, 0, 13.5, 14.5, 13, 14], cloth)], facing)
    const turned = ['south', 'west', 'north', 'east'][Math.round(Number(propOf(s, 'rotation') ?? 0) / 4) % 4]
    return turn([at([7.3, 0, 7.3, 8.7, 16, 8.7], 'planks'), at([1.5, 2, 6.6, 14.5, 16, 7.1], cloth)], turned)
  }
  // 头：半格大的方块，墙上的贴着墙。龙头长一点，嘴往前伸
  if (/_(skull|head)$/.test(name)) {
    const turned = ['south', 'west', 'north', 'east'][Math.round(Number(propOf(s, 'rotation') ?? 0) / 4) % 4]
    const wall = name.includes('_wall_')
    const dir = wall ? facing : { south: 'north', west: 'east', north: 'south', east: 'west' }[turned]!
    if (name.startsWith('dragon')) {
      const y = wall ? 4 : 0
      const z = wall ? 4 : 0
      return turn([at([2, y, 4 + z, 14, y + 10, 12 + z], 'dragon_skin'), at([4, y, z - 4, 12, y + 4, 4 + z], 'dragon_skin'), at([4, y + 10, 8 + z, 5.5, y + 12, 11 + z], 'dragon_skin'), at([10.5, y + 10, 8 + z, 12, y + 12, 11 + z], 'dragon_skin'), at([3.5, y + 5.5, 3.9 + z, 6, y + 7, 4 + z], 'magenta_concrete', [4]), at([10, y + 5.5, 3.9 + z, 12.5, y + 7, 4 + z], 'magenta_concrete', [4])], dir)
    }
    const t = ({ zombie: 'green_concrete_powder', creeper: 'lime_concrete_powder', wither: 'gray_concrete', player: 'brown_concrete_powder', piglin: 'pink_concrete_powder' }[name.split('_')[0]] ?? 'light_gray_concrete_powder') as TextureName
    const [y, z] = wall ? [4, 8] : [0, 4]
    return turn([at([4, y, z, 12, y + 8, z + 8], t), at([5, y + 3, z - 0.05, 7, y + 5, z], 'black_concrete', [4]), at([9, y + 3, z - 0.05, 11, y + 5, z], 'black_concrete', [4])], dir)
  }
  if (name.endsWith('_wall')) return sides(s, p('up') === 'false' ? [] : [at([4, 0, 4, 12, 16, 12], own)], (how) => [at([5, 0, 0, 11, how === 'tall' ? 16 : 14, 8], own)])
  if (name.endsWith('_fence_gate')) {
    const low = p('in_wall') === 'true' ? 3 : 0
    const bar = (x0: number, z0: number, x1: number, z1: number) => [at([x0, 6 - low, z0, x1, 9 - low, z1], own), at([x0, 12 - low, z0, x1, 15 - low, z1], own)]
    const posts = [at([0, 5 - low, 7, 2, 16 - low, 9], own), at([14, 5 - low, 7, 16, 16 - low, 9], own)]
    return turn(p('open') === 'true' ? [...posts, ...bar(0, 1, 2, 7), ...bar(14, 1, 16, 7)] : [...posts, ...bar(2, 7, 14, 9), at([6, 9 - low, 7, 10, 12 - low, 9], own)], facing)
  }
  if (name.endsWith('lantern')) {
    // v32：底板、灯芯、盖子、提手；挂着的高一格，上面有一截链子
    const up = p('hanging') === 'true' ? 1 : 0
    const y = (b: number[]): number[] => [b[0], b[1] + up, b[2], b[3], b[4] + up, b[5]]
    const out = [at(y([5, 0, 5, 11, 1, 11]), 'anvil'), at(y([5, 1, 5, 11, 6, 11]), name === 'lantern' ? 'lantern' : 'light_blue_concrete', SIDE4), at(y([5, 6, 5, 11, 7, 11]), 'anvil'), at(y([6, 7, 6, 10, 9, 10]), 'anvil', [0, 1, 3, 4, 5])]
    out.push(up ? at([7, 10, 7.5, 9, 16, 8.5], 'anvil', SIDE4) : at([7, 9, 7.5, 9, 11, 8.5], 'anvil', [0, 1, 3, 4, 5]))
    return out
  }
  if (name === 'chain') {
    // v32：一节横一节竖
    const links = [0, 1, 2, 3].map((i) => at(i % 2 ? [7.5, i * 4 + 0.3, 6.5, 8.5, i * 4 + 3.7, 9.5] : [6.5, i * 4 - 0.3, 7.5, 9.5, i * 4 + 4.3, 8.5], 'anvil'))
    return aim(links.map((l) => ({ ...l, box: l.box.map((v) => Math.min(16, Math.max(0, v))) })), p('axis') === 'y' ? 'up' : p('axis') === 'x' ? 'east' : 'north')
  }
  if (name === 'spawner') return [at([0, 0, 0, 16, 16, 16], 'spawner')] // v29
  if (name === 'honey_block') return [at([0, 0, 0, 16, 16, 16], 'honey_block')]
  if (/piston/.test(name)) {
    // v24：朝上的样子：底座 12 高，活塞头 4 厚，伸出去以后中间一根杆
    const front: TextureName = name === 'sticky_piston' || p('type') === 'sticky' ? 'piston_front_sticky' : 'piston_front'
    const plate = [at([0, 12, 0, 16, 16, 16], 'planks', SIDE4), at([0, 12, 0, 16, 16, 16], front, [3])]
    const base = [at([0, 0, 0, 16, 12, 16], 'machine_side', SIDE4), at([0, 0, 0, 16, 12, 16], 'machine_top', [2])]
    if (name === 'piston_head') return aim([...plate, at([0, 12, 0, 16, 16, 16], 'planks', [2]), at([6, 0, 6, 10, 12, 10], 'planks', SIDE4)], facing)
    if (p('extended') === 'true') return aim([...base, at([0, 0, 0, 16, 12, 16], 'piston_inner', [3]), at([6, 12, 6, 10, 16, 10], 'planks', SIDE4)], facing)
    return aim([...base, ...plate], facing)
  }
  if (name.endsWith('_pressure_plate')) {
    const down = p('powered') === 'true' || Number(propOf(s, 'power') ?? 0) > 0
    return [at([1, 0, 1, 15, down ? 0.5 : 1, 15], BLOCKS[BLOCK_OF[s]].textures.top)]
  }
  // 红石线：中间一个点，连着的方向伸出去，爬墙的贴着墙往上
  const power = Number(p('power'))
  const t: TextureName = power === 0 ? 'redstone_off' : power < 5 ? 'redstone_low' : power < 9 ? 'redstone_mid' : power < 13 ? 'redstone_high' : 'redstone_on'
  const out = [at([5, 0, 5, 11, 0.25, 11], t, [3])]
  for (const d of ['north', 'east', 'south', 'west']) {
    const c = p(d)
    if (c === 'none') continue
    const arm = [at([7, 0, 0, 9, 0.25, 5], t, [3])]
    if (c === 'up') arm.push(at([7, 0, 0, 9, 16, 0.25], t, [5]))
    out.push(...turn(arm, d))
  }
  return out
}

/** 漏斗：上面一个敞口的斗，中间收窄，下面的管子朝着 facing（原版 hopper.json） */
function hopper(facing: string): Box[] {
  const o: TextureName = 'hopper_outside'
  const i: TextureName = 'hopper_inside'
  const spout = facing === 'down' ? [at([6, 0, 6, 10, 4, 10], o)] : turn([at([6, 4, 0, 10, 8, 4], o)], facing)
  return [
    at([0, 10, 0, 16, 16, 16], o, [0, 1, 2, 4, 5]),
    // 口沿一圈
    ...[[0, 10, 0, 16, 16, 2], [0, 10, 14, 16, 16, 16], [0, 10, 2, 2, 16, 14], [14, 10, 2, 16, 16, 14]].map((b) => at(b, o, [3])),
    // 里面四壁朝里，底在 11
    at([2, 11, 2, 2, 16, 14], i, [1]),
    at([14, 11, 2, 14, 16, 14], i, [0]),
    at([2, 11, 2, 14, 16, 2], i, [5]),
    at([2, 11, 14, 14, 16, 14], i, [4]),
    at([2, 11, 2, 14, 11, 14], i, [3]),
    at([4, 4, 4, 12, 10, 12], o, [0, 1, 2, 4, 5]),
    ...spout
  ]
}
