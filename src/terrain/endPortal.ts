import { BLOCK_BY_NAME, BLOCK_OF, BlockType, parseState, propOf, withState } from './blocks'
import { blocksMotion } from '../entity/teleport'
import { DIR_VEC } from './placement'

/**
 * 末地传送门（v34，移植自原版 1.21.4 的 EndPortalFrameBlock、BlockPattern、EndPlatformFeature、EndPodiumFeature）：只有规则，不碰画面和存档。
 *
 *   1. 十二个框架围一圈，都放上末影之眼，中间 3×3 变成传送门（complete）
 *   2. 走进去马上就走，不用站着等。到了末地，脚下现铺一块 5×5 的黑曜石（platform）
 *   3. 主岛正中间有一座基岩的门，从那里回去（podium）
 *
 * tests/end34.test.ts 逐条对照原版。
 */
type Cell = [x: number, y: number, z: number, state: number]
type Get = (x: number, y: number, z: number) => number | null

const FRAME = BLOCK_BY_NAME['minecraft:end_portal_frame']
export const END_PORTAL = BLOCK_BY_NAME['minecraft:end_portal']
const OBSIDIAN = BLOCK_BY_NAME['minecraft:obsidian']

/** 没放眼睛的框架 */
export const emptyFrame = (s: number | null): boolean => s !== null && BLOCK_OF[s] === FRAME && !hasEye(s)
const hasEye = (s: number): boolean => String(propOf(s, 'eye')) === 'true'
export const withEye = (s: number): number => withState(s, { eye: true })

/** 从上往下看：四条边的框架各朝哪边；四个角和中间是什么都行 */
const PATTERN = ['?vvv?', '>???<', '>???<', '>???<', '?^^^?']
const FACES: Record<string, string> = { v: 'north', '>': 'west', '<': 'east', '^': 'south' }

/**
 * 刚放上眼睛的框架在 (x, y, z)：一圈都齐了，返回要变成传送门的九格。
 *
 * 原版是把图案按 24 种方向都比一遍，从放眼睛的那一格往东、往上、往南 5 格里找起点。正常的门（框架都朝里）只有一种方向对得上，
 * 但是框架乱朝的时候，有几种奇怪的摆法也算齐了——而填传送门的位置还是按正常的算，所以会填到圈外面去。这里和原版一样。
 */
export function complete(get: Get, x: number, y: number, z: number): Cell[] | null {
  const facing = (x: number, y: number, z: number): string | null => {
    const s = get(x, y, z)
    return s !== null && BLOCK_OF[s] === FRAME && hasEye(s) ? String(propOf(s, 'facing')) : null
  }
  for (let dz = 0; dz < 5; dz++)
    for (let dy = 0; dy < 5; dy++)
      for (let dx = 0; dx < 5; dx++)
        for (const f of DIR_VEC)
          for (const u of DIR_VEC) {
            // 竖起来的图案不可能对上（框架只朝四边），直接跳过
            if (f[1] === 0 || u[1] !== 0) continue
            const c = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]]
            const ok = PATTERN.every((row, j) => [...row].every((ch, i) => ch === '?' || facing(x + dx + c[0] * i - u[0] * j, y + dy, z + dz + c[2] * i - u[2] * j) === FACES[ch]))
            if (!ok) continue
            const out: Cell[] = []
            for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) out.push([x + dx - 3 + i, y + dy, z + dz - 3 + k, END_PORTAL])
            return out
          }
  return null
}

/** 到了末地站在哪（原版 ServerLevel.END_SPAWN_POINT）：玩家的脚在平台上，掉落物、生物高一格掉下来；脸朝西 */
export const END_SPAWN = { x: 100.5, y: 49, z: 0.5, yaw: 90 }

/** 出生平台：y = 48 一层黑曜石，上面三格清空；已经对的不动。返回要改的格子 */
export function platform(get: Get): Cell[] {
  const out: Cell[] = []
  for (let dz = -2; dz <= 2; dz++)
    for (let dx = -2; dx <= 2; dx++)
      for (let dy = -1; dy < 3; dy++) {
        const want = dy === -1 ? OBSIDIAN : BlockType.air
        const s = get(100 + dx, 49 + dy, dz)
        if (s !== null && BLOCK_OF[s] !== want) out.push([100 + dx, 49 + dy, dz, want])
      }
  return out
}

const BEDROCK = BLOCK_BY_NAME['minecraft:bedrock']
const END_STONE = BLOCK_BY_NAME['minecraft:end_stone']

/** 主岛中间那座回去的门，底下正中间一格在 (x, y, z)；active：开着没有 */
export function podium(x: number, y: number, z: number, active: boolean): Cell[] {
  const out: Cell[] = []
  for (let dz = -4; dz <= 4; dz++)
    for (let dy = -1; dy <= 32; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const d = dx * dx + dy * dy + dz * dz
        const inner = d < 2.5 * 2.5
        if (!inner && d >= 3.5 * 3.5) continue
        const s = dy < 0 ? (inner ? BEDROCK : END_STONE) : dy > 0 ? BlockType.air : !inner ? BEDROCK : active ? END_PORTAL : BlockType.air
        out.push([x + dx, y + dy, z + dz, s])
      }
  for (let i = 0; i < 4; i++) out.push([x, y + i, z, BEDROCK])
  for (const [name, dx, dz] of [['north', 0, -1], ['east', 1, 0], ['south', 0, 1], ['west', -1, 0]] as const) out.push([x + dx, y + 2, z + dz, parseState(`minecraft:wall_torch[facing=${name}]`)!])
  return out
}

/**
 * 这座门放在哪一层：(0, 0) 那一列最上面挡得住人的方块；底下是空的返回 null。
 * 已经有一座的话中间那根柱子是基岩，就还在原来的地方（上面可能又搭了别的，所以先从上往下找基岩）；open：它已经开着
 */
export function podiumSpot(get: Get, minY: number, maxY: number): { y: number; open: boolean } | null {
  const down = (ok: (s: number) => boolean): number | null => {
    for (let y = maxY; y > minY; y--) if (ok(get(0, y, 0) ?? BlockType.air)) return y
    return null
  }
  const pillar = down((s) => BLOCK_OF[s] === BEDROCK)
  if (pillar !== null) return { y: pillar - 3, open: BLOCK_OF[get(1, pillar - 3, 0) ?? BlockType.air] === END_PORTAL }
  const y = down(blocksMotion)
  return y === null ? null : { y, open: false }
}
