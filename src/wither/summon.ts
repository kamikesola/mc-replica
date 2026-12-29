import type { Vec3 } from '../control/physics'

/**
 * 用头颅和灵魂沙叫出凋灵（v41，原版 WitherSkullBlock.checkSpawn + BlockPattern）。
 *
 *   头 头 头        三个头随便用哪种凋灵骷髅头（放在地上的、挂在墙上的）
 *   沙 沙 沙        四块灵魂沙、灵魂土，混着用也行
 *   空 沙 空        下面两个角得是空气
 *
 * 不一定要竖着：原版六个方向都认，平躺着、倒过来也叫得出来。最后放的必须是头。
 */
export type Look = (x: number, y: number, z: number) => string
type P = [number, number, number]

const DIRS: P[] = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]] // 原版 Direction 的顺序
const cross = (a: P, b: P): P => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

export interface PatternMatch {
  /** 图案里第 (横, 竖) 格在世界的哪里 */
  at(column: number, row: number): P
  forwards: P
  up: P
}
/**
 * 找一个摊平的图案（原版 BlockPattern.find）：从 (x, y, z) 往三个方向各看几格当左上角，六个面朝哪、哪边是上面都试一遍，
 * 先对上哪个算哪个
 */
export function findPattern(look: Look, rows: string[], key: Record<string, (name: string) => boolean>, x: number, y: number, z: number): PatternMatch | null {
  const [w, h] = [rows[0].length, rows.length]
  const n = Math.max(w, h)
  for (let c = 0; c < n; c++)
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++)
        for (const forwards of DIRS)
          for (const up of DIRS) {
            if (forwards.every((v, i) => Math.abs(v) === Math.abs(up[i]))) continue
            const right = cross(forwards, up)
            const at = (i: number, j: number): P => [x + a + right[0] * i - up[0] * j, y + b + right[1] * i - up[1] * j, z + c + right[2] * i - up[2] * j]
            if (rows.every((row, j) => [...row].every((k, i) => key[k](look(...at(i, j)))))) return { at, forwards, up }
          }
  return null
}

const air = (n: string) => /^minecraft:(cave_|void_)?air$/.test(n)
const WITHER = ['^^^', '###', '~#~']

export interface Summoning {
  /** 要清掉的 9 格 */
  cells: P[]
  pos: Vec3
  yaw: number
}
/** 刚在 (x, y, z) 放了一个头：搭好了吗？base：哪些方块能当身子（#minecraft:wither_summon_base_blocks） */
export function witherAt(look: Look, x: number, y: number, z: number, base: (name: string) => boolean): Summoning | null {
  if (!/^minecraft:wither_skeleton_(wall_)?skull$/.test(look(x, y, z))) return null
  const key = { '^': (n: string) => /^minecraft:wither_skeleton_(wall_)?skull$/.test(n), '#': base, '~': air }
  const m = findPattern(look, WITHER, key, x, y, z)
  if (!m) return null
  const [a, b, c] = m.at(1, 2)
  return { cells: WITHER.flatMap((_, j) => [0, 1, 2].map((i) => m.at(i, j))), pos: { x: a + 0.5, y: b + 0.55, z: c + 0.5 }, yaw: m.forwards[0] !== 0 ? 0 : 90 }
}
