/**
 * 声音从哪来到哪去（v37）。
 *
 * 游戏规则那边只管说“这里响了一声”：sound('block.stone.break', { x, y, z }, 1, 0.8)。
 * 谁听、怎么放出来，规则不管：现在是 engine.ts 用 Web Audio 放给这一个玩家听；测试里是记下来；
 * 以后能联机了，服务器那边把它发给听得见的人（所以这里只有位置，没有“玩家”）。
 *
 * 没人听的时候什么也不做，所以规则的代码在 Worker 里、在 Node 的测试里照样能跑。
 */

/** 音量按类别调（原版 SoundSource） */
export const SOURCES = ['weather', 'blocks', 'hostile', 'neutral', 'players', 'ambient'] as const
export type Source = (typeof SOURCES)[number]

export interface Heard {
  /** 声音的名字，和原版的一样，minecraft: 省掉（block.stone.break）；mod 的带命名空间 */
  id: string
  x: number
  y: number
  z: number
  /** 1 以下是多响；1 以上不会更响，只是传得更远（每 1 是 16 格） */
  volume: number
  /** 放多快：2 是高八度，0.5 是低八度 */
  pitch: number
  source: Source
  /** 不管多远都一样响，也不分左右（龙死了、进传送门） */
  everywhere?: boolean
}

/** 没有声音的方块用的名字（原版 SoundEvents.EMPTY） */
export const SILENT = 'intentionally_empty'

export const ears: { hear: ((s: Heard) => void) | null } = { hear: null }

export function sound(id: string | null | undefined, at: { x: number; y: number; z: number }, volume = 1, pitch = 1, source: Source = 'blocks', everywhere = false): void {
  if (!ears.hear || !id || id === '-' || id === SILENT) return
  ears.hear({ id, x: at.x, y: at.y, z: at.z, volume, pitch, source, ...(everywhere ? { everywhere } : {}) })
}

/** 方块中间响一声 */
export const soundAt = (id: string | null | undefined, x: number, y: number, z: number, volume = 1, pitch = 1, source: Source = 'blocks'): void => sound(id, { x: x + 0.5, y: y + 0.5, z: z + 0.5 }, volume, pitch, source)

/** 音高随机一点：1 ± k（原版到处写的 (random - random) × k + 1）。不用世界的随机数，免得和原版对照的那些规则跟着变 */
export const wobble = (k: number, around = 1): number => (Math.random() - Math.random()) * k + around
/** a 到 a + k 之间（原版 random × k + a） */
export const within = (a: number, k: number): number => a + Math.random() * k
/** 扔东西的音高（原版 0.4 / (random × 0.4 + 0.8)） */
export const tossPitch = (): number => 0.4 / (Math.random() * 0.4 + 0.8)
