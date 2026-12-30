import { AABB, noCollision, type Vec3 } from '../control/physics'
import { fluidPush, frictionUnder, moveEntity, type MoverWorld, pushOut, slide, stuckIn } from '../entity/move'
import { sameItem, withCount } from './inventory'
import { maxStack, type ItemStack } from './items'

/**
 * 掉在地上的物品（v10，原版 ItemEntity）：一个 0.25 × 0.25 的小盒子，有重力、会被方块挡住、落地会弹一下、在地上滑一段停下来。
 * 玩家碰到就捡起来（见 control/person.ts 的 pickUp）。这里只管物理，画在 items/render.ts。
 */
export class ItemEntity {
  static readonly SIZE = 0.25
  pos: Vec3
  prev: Vec3
  vel: Vec3
  onGround = false
  /** 存在了多少 tick（原版 6000 tick = 5 分钟后消失） */
  age = 0
  /** 还要多少 tick 才能被捡起来：方块掉的 10，玩家扔的 40 */
  pickupDelay: number
  /** 画的时候上下浮动的相位（原版 bobOffs） */
  readonly bob = Math.random() * Math.PI * 2
  removed = false
  /** 原版物品实体只有 5 点生命值：火每 tick 1 点、岩浆 4 点、闪电 5 点（v20） */
  health = 5
  private stuck: Vec3 | null = null

  constructor(
    public stack: ItemStack,
    pos: Vec3,
    vel: Vec3,
    pickupDelay = 10
  ) {
    this.pos = { ...pos }
    this.prev = { ...pos }
    this.vel = { ...vel }
    this.pickupDelay = pickupDelay
  }

  get box(): AABB {
    return AABB.body(this.pos, ItemEntity.SIZE, ItemEntity.SIZE)
  }

  /** 给 entity/move.ts 用（经验球、TNT 那边叫 velocity） */
  get velocity(): Vec3 {
    return this.vel
  }

  /**
   * 原版 ItemEntity.tick（v21 起和原版逐 tick 对照过）：
   *   水流推着走 → 在水里慢慢往上浮（岩浆里也是，更黏），否则重力 0.04 → 卡在方块里就往外挤
   *   移动并碰撞；摩擦：空中 0.98，地上再乘方块的滑度；落地弹一下 → 水流再推一次
   */
  tick(w: MoverWorld): void {
    this.prev = { ...this.pos }
    if (this.pickupDelay > 0) this.pickupDelay--
    const v = this.vel
    const { water, lava } = fluidPush(this, BOX, w)
    if (water > f32(0.1) || lava > f32(0.1)) {
      const k = f32(water > f32(0.1) ? 0.99 : 0.95)
      v.x *= k
      v.y += v.y < f32(0.06) ? f32(5e-4) : 0
      v.z *= k
    } else v.y -= 0.04
    const inside = !noCollision(this.box.deflate(1e-7), w.shape)
    if (inside) pushOut(this.pos, v, this.box, { shape: w.shape, random: Math.random })
    if (!this.onGround || v.x * v.x + v.z * v.z > f32(1e-5) || this.age % 4 === 0) {
      if (inside) {
        this.pos.x += v.x
        this.pos.y += v.y
        this.pos.z += v.z
      } else moveEntity(this, BOX, w, this.stuck)
      this.stuck = stuckIn(this.pos, BOX, w)
      slide(this, BOX, w)
      const f = this.onGround ? f32(f32(frictionUnder(w, this.pos, BOX.below)) * f32(0.98)) : f32(0.98)
      v.x *= f
      v.y *= 0.98
      v.z *= f
      if (this.onGround && v.y < 0) v.y *= -0.5
    }
    fluidPush(this, BOX, w)
    if (++this.age >= 6000) this.removed = true
  }

  /** 这一 tick 要不要找旁边的合并（原版：动了格子的每 2 tick，没动的每 40 tick） */
  get mergeTick(): boolean {
    const a = this.prev
    const b = this.pos
    const moved = Math.floor(a.x) !== Math.floor(b.x) || Math.floor(a.y) !== Math.floor(b.y) || Math.floor(a.z) !== Math.floor(b.z)
    return this.age % (moved ? 2 : 40) === 0
  }

  /** 和旁边（水平 0.5 格）同样的东西合成一堆；少的并进多的（原版 mergeWithNeighbours） */
  mergeWith(all: readonly ItemEntity[]): void {
    const ok = (e: ItemEntity) => !e.removed && e.stack.count < maxStack(e.stack.item)
    if (!ok(this)) return
    const b = this.box
    const near = new AABB(b.minX - 0.5, b.minY, b.minZ - 0.5, b.maxX + 0.5, b.maxY, b.maxZ + 0.5)
    for (const o of all) {
      if (o === this || !ok(o) || !sameItem(o.stack, this.stack) || o.stack.count + this.stack.count > maxStack(o.stack.item) || !near.intersects(o.box)) continue
      const [to, from] = o.stack.count < this.stack.count ? [this, o] : [o, this]
      to.stack = withCount(to.stack, to.stack.count + from.stack.count)
      to.pickupDelay = Math.max(to.pickupDelay, from.pickupDelay)
      to.age = Math.min(to.age, from.age)
      from.removed = true
      if (from === this) return
    }
  }
}

const f32 = Math.fround
const BOX = { width: ItemEntity.SIZE, height: ItemEntity.SIZE, below: f32(0.999999) }

/**
 * 方块掉东西（原版 Block.popResource）：方块中心附近 ±0.25 的随机位置，往上 0.2、水平随机 ±0.1 的速度
 */
export function popResource(x: number, y: number, z: number, stack: ItemStack, random = Math.random): ItemEntity {
  const r = (a: number, b: number) => a + random() * (b - a)
  const half = ItemEntity.SIZE / 2
  return new ItemEntity(stack, { x: x + 0.5 + r(-0.25, 0.25), y: y + 0.5 + r(-0.25, 0.25) - half, z: z + 0.5 + r(-0.25, 0.25) }, { x: r(-0.1, 0.1), y: 0.2, z: r(-0.1, 0.1) })
}

/**
 * 玩家扔东西（原版 Player.drop）：从眼睛下面 0.3 格扔出去，沿视线 0.3 的速度，再加一点随机偏移；40 tick 内捡不起来
 */
export function throwItem(eye: Vec3, yaw: number, pitch: number, stack: ItemStack, random = Math.random): ItemEntity {
  const dir = { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) }
  const a = random() * Math.PI * 2
  const s = 0.02 * random()
  const vel = { x: dir.x * 0.3 + Math.cos(a) * s, y: dir.y * 0.3 + 0.1 + (random() - random()) * 0.1, z: dir.z * 0.3 + Math.sin(a) * s }
  return new ItemEntity(stack, { x: eye.x, y: eye.y - 0.3, z: eye.z }, vel, 40)
}

/**
 * 挖掉箱子、熔炉时里面的东西撒出来（v10.3，原版 Containers.dropItemStack）：方块里一个随机位置，
 * 一组拆成每份 10..30 个（不超过剩下的），每份一个物品实体，速度是以 0 / 0.2 / 0 为中心的三角分布（±0.115）
 */
export function dropContents(x: number, y: number, z: number, stack: ItemStack, random = Math.random): ItemEntity[] {
  const d = ItemEntity.SIZE
  const e = 1 - d
  const f = d / 2
  const px = Math.floor(x) + random() * e + f
  const py = Math.floor(y) + random() * e
  const pz = Math.floor(z) + random() * e + f
  const triangle = (a: number, b: number) => a + b * (random() - random())
  const out: ItemEntity[] = []
  let left = stack.count
  while (left > 0) {
    const n = Math.min(left, Math.floor(random() * 21) + 10)
    left -= n
    const part = withCount(stack, n)
    out.push(new ItemEntity(part, { x: px, y: py, z: pz }, { x: triangle(0, 0.11485000171139836), y: triangle(0.2, 0.11485000171139836), z: triangle(0, 0.11485000171139836) }))
  }
  return out
}

/**
 * 死的时候背包里的东西撒一地（v10.4，原版 Player.drop(stack, throwRandomly = true)）：从眼睛下面 0.3 格，
 * 随机一个方向、水平速度 0..0.5、向上 0.2；40 tick 内捡不起来
 */
export function scatterItem(eye: Vec3, stack: ItemStack, random = Math.random): ItemEntity {
  const f = random() * 0.5
  const g = random() * Math.PI * 2
  return new ItemEntity(stack, { x: eye.x, y: eye.y - 0.3, z: eye.z }, { x: -Math.sin(g) * f, y: 0.2, z: Math.cos(g) * f }, 40)
}
