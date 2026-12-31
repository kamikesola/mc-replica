import type { AABB, Vec3 } from '../control/physics'
import type { ItemStack } from '../items/items'

/**
 * 能坐的东西（v38）：矿车、船。坐着的人、生物只认这几样，不管坐的是哪一种
 */
export interface Vehicle {
  readonly kind: string
  pos: Vec3
  velocity: Vec3
  yaw: number
  removed: boolean
  readonly box: AABB
  /** 箱子里的东西；没有箱子是空的 */
  readonly items: (ItemStack | null)[]
  /** 坐在上面的，第一个说了算 */
  readonly riders: readonly object[]
  /** who 下去 */
  drop(who: object): void
  /** who 的脚在哪。attach：它自己往下坐多少（玩家 0.6，见 sitting） */
  seat(attach: number, who?: object): Vec3
}

/**
 * 自己正开着的（v48，在别人家做客的时候）：它和自己的眼睛走同一个钟（t），和主人说的差了一点也一起慢慢挪（shift）；
 * 别的东西走的是主人的钟。画它、画坐在它上面的，都得照这个来，不然船和人就错开了
 */
export interface Steering {
  readonly on: object
  readonly t: number
  readonly shift: Vec3
}
/** o 是它，或者坐在它上面 */
export const aboard = (s: Steering | null | undefined, o: object): s is Steering => !!s && (o === s.on || (o as { riding?: object | null }).riding === s.on)

const f32 = Math.fround
/**
 * 坐着的时候身子往下沉多少（原版 EntityType 的 vehicleAttachment、ridingOffset），没写的是 0：牛羊鸡这些是站在里面的。
 * 从原版里一种一种问出来的（tests/fixtures/boat38.json 的 attach）
 */
const SITTING: Record<string, number> = {
  player: 0.6,
  zombie: 0.7,
  skeleton: 0.7,
  zombified_piglin: 0.7,
  piglin: 0.7,
  piglin_brute: 0.7,
  wither_skeleton: 0.875,
  spider: 0.3125,
  ghast: -0.5
}
export const sitting = (kind: string, scale = 1): number => f32(f32(SITTING[kind] ?? 0) * scale)
