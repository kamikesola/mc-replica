/**
 * 床（v13）：右键睡觉、跳过夜晚、设重生点、起床站在哪。这里只放和画面无关的规则，control/sleep.ts 把它们接到游戏里。
 *
 * 全部对着原版 1.21.4 的字节码核对过（BedBlock、ServerPlayer.startSleepInBed、Player.tick、ServerLevel.tick、
 * LivingEntity.stopSleeping、DismountHelper），起床位置还有原版服务端生成的 tests/fixtures/bed13.json 对照。
 *
 *   右键床（BedBlock.useWithoutItem）：点的是床脚就换成床头；下界、末地里床会爆炸（威力 5，带火）；
 *     床被占了 → “这张床已被占用”；否则 startSleepInBed，失败就在快捷栏上方显示原因。
 *   startSleepInBed 的检查顺序：维度能不能睡 → 离得够不够近 → 床上面有没有被挡住 → **设重生点** →
 *     是不是白天 → （非创造模式）附近有没有怪物。所以白天右键床也能设重生点。
 *   睡着：躺在床头那一格（y + 0.6875，然后会落到床面上 y + 0.5625），sleepCounter 每 tick 加 1，最多 100。
 *     天亮了（skyDarken < 4）自己醒；所有玩家都睡满 100 tick → 跳到第二天早上（dayTime 取下一个 24000 的整数倍）再叫醒。
 *   醒来：在床周围按固定顺序找能站的地方（findStandUpPosition），脸朝床。
 *   重生：重生点是床而且还能站 → 在床边重生；床没了或被挡住 → “你的床或已充能的重生锚不存在或已被阻挡”，回世界出生点。
 */
import { BLOCK_OF, NAME_BY_BLOCK, propOf } from '../terrain/blocks'
import { inTag } from '../terrain/worldgen/feature/tags'
import { atan2, cos as mthCos, sin as mthSin, wrapDegrees } from '../terrain/worldgen/math/Mth'
import { AABB, collectColliders, type ShapeFn, type Vec3 } from '../control/physics'
import { isSuffocating } from './living'

export type Facing = 'north' | 'south' | 'west' | 'east'
const STEP: Record<Facing, [number, number]> = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] }
const CLOCKWISE: Record<Facing, Facing> = { north: 'east', east: 'south', south: 'west', west: 'north' }
const OPPOSITE: Record<Facing, Facing> = { north: 'south', south: 'north', west: 'east', east: 'west' }

export interface BedWorld {
  block(x: number, y: number, z: number): number
  shape: ShapeFn
}

/** 起床的是谁：身体大小；玩家还要多看一条 #invalid_spawn_inside（不会站进末地传送门里） */
export interface Body {
  width: number
  height: number
  player: boolean
}
export const PLAYER_BODY: Body = { width: 0.6, height: 1.8, player: true }

/** 原版 Pose.SLEEPING 的身体：0.2 × 0.2，眼睛高 0.2 */
export const SLEEPING_BODY = { width: 0.2, height: 0.2, eye: 0.2 }

// ---------------------------------------------------------------- 床方块

const nameOf = (s: number) => NAME_BY_BLOCK[BLOCK_OF[s]] ?? ''
export const isBed = (s: number) => nameOf(s).endsWith('_bed')

export interface BedState {
  head: [number, number, number]
  facing: Facing
  occupied: boolean
}

/** 点到床的哪一半都行：返回床头的位置和朝向（facing 从床脚指向床头）。床脚那边对应的不是同一张床的床头 → null */
export function bedAt(world: BedWorld, x: number, y: number, z: number): BedState | null {
  const s = world.block(x, y, z)
  if (!isBed(s)) return null
  const facing = String(propOf(s, 'facing')) as Facing
  if (String(propOf(s, 'part')) === 'head') return { head: [x, y, z], facing, occupied: String(propOf(s, 'occupied')) === 'true' }
  const [dx, dz] = STEP[facing]
  const h = world.block(x + dx, y, z + dz)
  // 原版：床脚换成床头以后，那里得是同一种床（同一个 Block），否则什么都不做
  if (BLOCK_OF[h] !== BLOCK_OF[s]) return null
  return { head: [x + dx, y, z + dz], facing, occupied: String(propOf(h, 'occupied')) === 'true' }
}

/** 床脚的位置（床头往反方向一格） */
export function footOf(b: { head: [number, number, number]; facing: Facing }): [number, number, number] {
  const [dx, dz] = STEP[b.facing]
  return [b.head[0] - dx, b.head[1], b.head[2] - dz]
}

/** 原版 BedBlock.canSetSpawn = dimensionType.bed_works：只有主世界（和主世界类型的世界）能睡，下界、末地会炸 */
export const bedWorks = (settings: string) => !/nether|end/.test(settings)

// ---------------------------------------------------------------- 能不能睡

export type SleepProblem = 'not_possible_here' | 'too_far_away' | 'obstructed' | 'not_possible_now' | 'not_safe' | 'occupied'

/** 原版语言文件 zh_cn 里的提示（快捷栏上方显示） */
export const SLEEP_MESSAGES: Record<SleepProblem, string> = {
  not_possible_here: '', // 原版这条没有提示（下界、末地的床在这之前就炸了）
  too_far_away: '你现在不能休息，床太远了',
  obstructed: '这张床已被阻挡',
  not_possible_now: '你只能在夜间或雷暴中入睡',
  not_safe: '你现在不能休息，周围有怪物在游荡',
  occupied: '这张床已被占用'
}
export const SET_SPAWN_MESSAGE = '已设置重生点'
export const SPAWN_NOT_VALID_MESSAGE = '你的床或已充能的重生锚不存在或已被阻挡'

/** 原版 Player.isReachableBedBlock：和床那一格底面中心的距离，水平都不超过 3，竖直不超过 2 */
function reachable(p: Vec3, x: number, y: number, z: number): boolean {
  return Math.abs(p.x - (x + 0.5)) <= 3 && Math.abs(p.y - y) <= 2 && Math.abs(p.z - (z + 0.5)) <= 3
}

/** 原版 ServerPlayer.bedInRange：床头或床脚够得着就行 */
export function bedInRange(p: Vec3, b: BedState): boolean {
  const [fx, fy, fz] = footOf(b)
  return reachable(p, ...b.head) || reachable(p, fx, fy, fz)
}

/** 原版 ServerPlayer.bedBlocked：床头、床脚上面那一格是会让人窒息的方块（完整的石头之类；玻璃、台阶不算） */
export function bedObstructed(world: BedWorld, b: BedState): boolean {
  const [fx, fy, fz] = footOf(b)
  return isSuffocating(world.block(b.head[0], b.head[1] + 1, b.head[2])) || isSuffocating(world.block(fx, fy + 1, fz))
}

/** 原版检查怪物的范围：床头那一格底面中心，水平 ±8、竖直 ±5 的盒子 */
export function monsterBox(head: [number, number, number]): AABB {
  const [x, y, z] = head
  return new AABB(x + 0.5 - 8, y - 5, z + 0.5 - 8, x + 0.5 + 8, y + 5, z + 0.5 + 8)
}

export interface SleepCheck {
  /** 这个维度能不能睡（主世界能；下界、末地在 useBed 里就炸了，到不了这里） */
  natural: boolean
  /** 原版 Level.isDay：时间不固定而且 skyDarken < 4 */
  isDay: boolean
  creative: boolean
  /** 玩家脚底中心 */
  pos: Vec3
  /** 附近活着的怪物的碰撞箱（原版 Monster.isPreventingPlayerRest：普通怪物总是 true） */
  monsters: readonly AABB[]
}

/**
 * 原版 ServerPlayer.startSleepInBed 的检查。返回 { problem, setSpawn }：
 * 只要过了“离得够近、没被挡住”这两关就会设重生点（setSpawn = true），哪怕接下来因为是白天、有怪物而睡不了
 */
export function checkSleep(world: BedWorld, b: BedState, c: SleepCheck): { problem: SleepProblem | null; setSpawn: boolean } {
  if (!c.natural) return { problem: 'not_possible_here', setSpawn: false }
  if (!bedInRange(c.pos, b)) return { problem: 'too_far_away', setSpawn: false }
  if (bedObstructed(world, b)) return { problem: 'obstructed', setSpawn: false }
  if (c.isDay) return { problem: 'not_possible_now', setSpawn: true }
  if (!c.creative) {
    const box = monsterBox(b.head)
    if (c.monsters.some((m) => m.intersects(box))) return { problem: 'not_safe', setSpawn: true }
  }
  return { problem: null, setSpawn: true }
}

/** 躺下的位置（原版 LivingEntity.setPosToBed）：床头那一格的中心，高 0.6875 */
export const sleepPos = (head: [number, number, number]): Vec3 => ({ x: head[0] + 0.5, y: head[1] + 0.6875, z: head[2] + 0.5 })

// ---------------------------------------------------------------- 时间

/** 原版 ServerLevel.tick：一觉睡到第二天早上，(t + 24000) - (t + 24000) % 24000 */
export function nextMorning(t: number): number {
  const l = t + 24000
  return l - (l % 24000)
}

/** 原版：睡满 100 tick 才算“睡熟”，所有人都睡熟了才跳过夜晚 */
export const DEEP_SLEEP = 100

/**
 * 原版 Player.tick 里的 sleepCounter：睡着时每 tick +1、最多 100；醒着时如果 > 0 继续 +1，到 110 归零（醒来时的淡出）。
 * 起床时：被叫醒（天亮、跳过夜晚、点“离开床”）设成 100，从全黑开始淡出；受伤醒来不动它
 */
export function tickSleepCounter(counter: number, sleeping: boolean): number {
  if (sleeping) return Math.min(counter + 1, 100)
  if (counter > 0) return counter + 1 >= 110 ? 0 : counter + 1
  return 0
}

/**
 * 睡觉时屏幕变暗（原版 Gui.renderSleepOverlay）：颜色 #101020，透明度 220 × f / 255，
 * f = 计数 / 100，超过 100 以后变成 1 - (计数 - 100) / 10。计数用的是客户端插值前的值，这里也不插值
 */
export function sleepOverlayAlpha(counter: number): number {
  if (counter <= 0) return 0
  let f = counter / 100
  if (f > 1) f = 1 - (counter - 100) / 10
  return Math.trunc(220 * f) / 255
}

// ---------------------------------------------------------------- 起床站在哪

/** 原版 Direction.isFacingAngle：这个方向和 yRot 朝向的夹角小于 90°（float 计算，用查表的 sin、cos） */
function facingAngle(d: Facing, yRot: number): boolean {
  const f = Math.fround(Math.fround(yRot) * Math.fround(0.017453292))
  const g = Math.fround(-mthSin(f))
  const h = mthCos(f)
  const [x, z] = STEP[d]
  return Math.fround(Math.fround(x * g) + Math.fround(z * h)) > 0
}

/** 原版 BedBlock.bedSurroundStandUpOffsets：从床头身边那一侧开始，绕床一圈 10 个位置（相对床头） */
export function surroundOffsets(facing: Facing, side: Facing): [number, number][] {
  const [dx, dz] = STEP[facing]
  const [sx, sz] = STEP[side]
  return [
    [sx, sz],
    [sx - dx, sz - dz],
    [sx - dx * 2, sz - dz * 2],
    [-dx * 2, -dz * 2],
    [-sx - dx * 2, -sz - dz * 2],
    [-sx - dx, -sz - dz],
    [-sx, -sz],
    [-sx + dx, -sz + dz],
    [dx, dz],
    [sx + dx, sz + dz]
  ]
}

/** 原版 bedAboveStandUpOffsets：床头、床脚上面 */
export function aboveOffsets(facing: Facing): [number, number][] {
  const [dx, dz] = STEP[facing]
  return [
    [0, 0],
    [-dx, -dz]
  ]
}

/** 原版 DismountHelper.nonClimbableShape：梯子、藤蔓、打开的活板门不能当地面踩 */
function nonClimbableShape(world: BedWorld, x: number, y: number, z: number) {
  const s = world.block(x, y, z)
  const name = nameOf(s)
  if (inTag(name, 'climbable')) return []
  if (name.endsWith('_trapdoor') && String(propOf(s, 'open')) === 'true') return []
  return world.shape(x, y, z)
}

const maxY = (boxes: readonly AABB[]) => (boxes.length ? Math.max(...boxes.map((b) => b.maxY)) : -Infinity)

/** 原版 EntityType.isBlockDangerous（不防火的生物）：着火的方块、岩浆、岩浆块、点着的营火、岩浆炼药锅、凋零玫瑰、甜浆果丛、仙人掌、细雪 */
export function isDangerous(s: number): boolean {
  const name = nameOf(s)
  if (inTag(name, 'fire')) return true
  if (name.endsWith('campfire') && String(propOf(s, 'lit')) === 'true') return true
  return ['minecraft:lava', 'minecraft:magma_block', 'minecraft:lava_cauldron', 'minecraft:wither_rose', 'minecraft:sweet_berry_bush', 'minecraft:cactus', 'minecraft:powder_snow'].includes(name)
}

/**
 * 原版 DismountHelper.findSafeDismountLocation：能不能站在 (x, y, z) 这一格里。
 *   地面高度：这一格的形状（不算梯子）最高处；这一格是空的就看下面一格，下面那格得高出 1（像栅栏）才算，否则没地方踩。
 *   onlySafe：这一格（或者踩着的下面那一格）是危险方块就不行。
 *   站上去以后身体（宽 × 高）不能碰到任何方块；玩家还不能站在 #invalid_spawn_inside 里。
 */
export function safeDismount(world: BedWorld, body: Body, x: number, y: number, z: number, onlySafe: boolean): Vec3 | null {
  if (onlySafe && isDangerous(world.block(x, y, z))) return null
  const here = nonClimbableShape(world, x, y, z)
  let floor: number
  if (here.length) floor = maxY(here)
  else {
    const below = maxY(nonClimbableShape(world, x, y - 1, z))
    floor = below >= 1 ? below - 1 : -Infinity
  }
  if (!Number.isFinite(floor) || floor >= 1) return null
  if (onlySafe && floor <= 0 && isDangerous(world.block(x, y - 1, z))) return null
  const v = { x: x + 0.5, y: y + floor, z: z + 0.5 }
  const box = AABB.body(v, body.width, body.height)
  if (collectColliders(box, world.shape).length) return null
  if (body.player && (inTag(nameOf(world.block(x, y, z)), 'invalid_spawn_inside') || inTag(nameOf(world.block(x, y + 1, z)), 'invalid_spawn_inside'))) return null
  return v
}

function tryOffsets(world: BedWorld, body: Body, pos: [number, number, number], offsets: [number, number][], onlySafe: boolean): Vec3 | null {
  for (const [ox, oz] of offsets) {
    const v = safeDismount(world, body, pos[0] + ox, pos[1], pos[2] + oz, onlySafe)
    if (v) return v
  }
  return null
}

/**
 * 原版 BedBlock.findStandUpPosition：起床（和在床边重生）站在哪。
 * 先看床头身边哪一侧：顺时针转 90° 的那一侧，如果它和人脸的朝向夹角小于 90° 就换到另一侧（站到背后）。
 * 普通的床：绕床 10 格 + 床上 2 格，先只要安全的位置，找不到再放宽。
 * 上下铺（下面一格也是床）：先在这一层绕一圈，再到下面一层绕一圈，再到床上，然后放宽条件把这三步再来一遍。
 */
export function findStandUpPosition(world: BedWorld, body: Body, head: [number, number, number], facing: Facing, yRot: number): Vec3 | null {
  const cw = CLOCKWISE[facing]
  const side = facingAngle(cw, yRot) ? OPPOSITE[cw] : cw
  const surround = surroundOffsets(facing, side)
  if (isBed(world.block(head[0], head[1] - 1, head[2]))) {
    const below: [number, number, number] = [head[0], head[1] - 1, head[2]]
    const above = aboveOffsets(facing)
    for (const onlySafe of [true, false]) {
      const v = tryOffsets(world, body, head, surround, onlySafe) ?? tryOffsets(world, body, below, surround, onlySafe) ?? tryOffsets(world, body, head, above, onlySafe)
      if (v) return v
    }
    return null
  }
  const all = [...surround, ...aboveOffsets(facing)]
  return tryOffsets(world, body, head, all, true) ?? tryOffsets(world, body, head, all, false)
}

/** 原版：站起来以后脸朝床（床那一格底面中心），wrapDegrees(atan2(dz, dx) × 57.2957763671875 − 90)，存成 float */
export function lookAtYaw(from: Vec3, head: [number, number, number]): number {
  let dx = head[0] + 0.5 - from.x
  const dy = head[1] - from.y
  let dz = head[2] + 0.5 - from.z
  // Vec3.normalize：长度小于 1e-5 时变成 0 向量
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
  if (len < 1e-5) dx = dz = 0
  else {
    dx /= len
    dz /= len
  }
  return Math.fround(wrapDegrees(atan2(dz, dx) * 57.2957763671875 - 90))
}

/** 起床时找不到地方站：站到床头上面那一格（原版 orElseGet 里的 y + 0.1） */
export const fallbackStandUp = (head: [number, number, number]): Vec3 => ({ x: head[0] + 0.5, y: head[1] + 1.1, z: head[2] + 0.5 })
