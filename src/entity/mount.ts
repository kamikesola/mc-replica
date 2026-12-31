import type { MoveInput } from '../control/movement'
import type { Vec3 } from '../control/physics'
import type { ItemStack } from '../items/items'
import { wear } from '../items/tools'
import { sin } from '../terrain/worldgen/math/Mth'
import type { Used, Hand } from './critter'
import { Mob, type MobWorld } from './mob'
import type { Vehicle } from './vehicle'

/**
 * 能骑的生物（v49 从 horse.ts 里分出来）：马驴骡、猪、炽足兽。坐上去、下来、镜头、联机先走一步，都只认这一份，不管是哪一种。
 * 再加一种：写一个实现它的类，到 bestiary.ts 登记；别处不用改。
 */
export interface Mount extends Vehicle {
  /** 坐在上面的，第一个说了算 */
  readonly riders: object[]
  /** 能坐几个（v50：骆驼两个） */
  readonly seats: number
  /** 骑着它的人按着什么；没人管它是 null */
  reins: Reins | null
  saddle: ItemStack | null
  /** 手上拿着这两样的人，它听不听他的 */
  heeds(held: string | null, off: string | null): boolean
  /** 正听着人的 */
  readonly driven: boolean
  /** 右键它就骑上去，而且马上听话 */
  ready(hand: Pick<Hand, 'item' | 'sneaking'> & { off?: string | null }): boolean
  /** 右键它 */
  use(world: MobWorld, hand: Hand): Used | null
  /** 摔着了，背上的每个人也疼：谁怎么疼（背上的生物见 thud） */
  readonly thuds: Map<object, Thud>
}
export type Steed = Mob & Mount
/** 它疼多少、从多高、脚下的东西几折 */
export type Thud = (damage: number, far: number, soft: number) => void

/** 人在上面按着什么 */
export interface Reins {
  left: number
  forward: number
  /** 原版的 yRot、xRot */
  yaw: number
  pitch: number
  /** 他在跑（v50：骆驼跟着快一点） */
  sprint?: boolean
}

export const SADDLE = 'minecraft:saddle'
const f32 = Math.fround

/** 摔着了，背上的先疼（原版 Entity.causeFallDamage）：马是疼一样多，别的是自己从那么高掉下来算 */
export function thud(m: Mount, damage: number, far: number, soft: number, shared = false): void {
  if (!m.riders.length) return
  for (const r of [...m.riders]) if (r instanceof Mob) shared ? damage > 0 && r.vitals.hurt('fall', damage) : r.vitals.causeFallDamage(far, soft)
  if (!shared || damage > 0) for (const f of m.thuds.values()) f(damage, far, soft)
}

export const isMount = (o: unknown): o is Steed => o instanceof Mob && 'reins' in o

// ---------------------------------------------------------------- 拿着杆子骑的

/**
 * 猪、炽足兽（v49，原版 ItemSteerable + ItemBasedSteering）：装了鞍，手上拿着挂了吃的的杆子才听话，只会一直往前走，看哪走哪。
 * 甩一下杆子跑快一阵：时间是随机的，先越来越快，再慢下来
 */
export interface Lured extends Mount {
  /** 哪种杆子 */
  readonly lure: string
  boosting: boolean
  boostTime: number
  boostTotal: number
  /** 不甩杆子的时候多快 */
  readonly pace0: number
}
export const isLured = (o: unknown): o is Mob & Lured => isMount(o) && 'lure' in o

/** 哪种杆子甩一下掉多少耐久（用坏了剩一根钓鱼竿） */
export const LURES: Record<string, number> = { 'minecraft:carrot_on_a_stick': 7, 'minecraft:warped_fungus_on_a_stick': 1 }

/** 甩一下；已经在快跑就没用 */
export function boost(m: Lured, nextInt: (n: number) => number): boolean {
  if (m.boosting) return false
  m.boosting = true
  m.boostTime = 0
  m.boostTotal = nextInt(841) + 140
  return true
}

/** 听人的走一步（原版 tickRidden、getRiddenSpeed） */
export function trot(m: Mob & Lured, input: MoveInput): void {
  const { yaw, pitch } = m.reins!
  input.deg = yaw
  m.yaw = m.headYaw = yaw
  m.pitch = pitch * 0.5
  if (m.boosting && m.boostTime++ > m.boostTotal) m.boosting = false
  const k = m.boosting ? f32(1 + f32(f32(1.15) * sin(f32(f32(m.boostTime / m.boostTotal) * f32(Math.PI))))) : 1
  const speed = f32(m.pace0 * k)
  const b = m.body
  b.mobSpeed = speed
  b.airSpeed = f32(speed * f32(0.1))
  b.stepHeight = 1
  input.forward = 1
  input.left = 0
  input.jump = false
}
/** 不听人的了：台阶又得跳 */
export function untrot(m: Mob): void {
  m.body.airSpeed = null
  m.body.stepHeight = m.type.attributes!.step_height
}

/** 右键：装鞍、骑上去；别的返回 null（喂它归它自己）。顺序是原版的：先看是不是吃的 */
export function saddleUp(m: Mob & Lured, hand: Pick<Hand, 'item' | 'sneaking'>): Used | null {
  if (hand.item && m.likes(hand.item)) return null
  if (m.saddle && !m.riders.length && !hand.sneaking) return { ride: true }
  if (hand.item !== SADDLE || m.saddle || m.isBaby || m.dead) return null
  m.saddle = { item: SADDLE, count: 1 }
  m.noise.at(`${m.kind}.saddle`, 0.5)
  return { take: 1 }
}
export const heedsLure = (m: Lured & { dead: boolean }, held: string | null, off: string | null): boolean => !!m.saddle && !m.dead && (held === m.lure || off === m.lure)

/** 坐在背上哪：up 是大的有多高 */
export const seatOn = (p: Vec3, up: number, attach: number): Vec3 => ({ x: p.x, y: p.y + up - attach, z: p.z })

/**
 * 骑着它甩一下手上的杆子（原版 FoodOnAStickItem）：甩动了返回用过的杆子，掉耐久；剩得不够了就只剩一根钓鱼竿。
 * 没甩动（不是这种杆子、已经在快跑）返回 null
 */
export function flick(m: unknown, st: ItemStack, nextInt: (n: number) => number, wears = true): ItemStack | null {
  if (!isLured(m) || st.item !== m.lure || !m.saddle || !boost(m, nextInt)) return null
  const left = { ...st }
  if (!wears || wear(left, LURES[st.item])) return left
  // 附魔、名字还在
  delete left.damage
  return { ...left, item: 'minecraft:fishing_rod' }
}
