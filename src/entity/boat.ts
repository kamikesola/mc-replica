import { AABB, collectColliders, type ShapeFn, type Vec3 } from '../control/physics'
import { fluidHeight } from '../control/movement'
import { frictionOf } from '../control/ground'
import { view, type ContainerView } from '../items/hopper'
import type { ItemStack } from '../items/items'
import { fullnessOf } from '../terrain/redstone'
import { maxStack } from '../items/items'
import { BLOCK_OF, FLUIDS, FluidKind, NAME_BY_BLOCK } from '../terrain/blocks'
import { isFire } from '../terrain/fire'
import { cos, sin } from '../terrain/worldgen/math/Mth'
import { soundAt } from '../sound/bus'
import type { CartBody } from './cart'
import { nudge } from './crowd'
import type { MobSave } from './mob'
import { bodyBox, fluidPush, moveBy, slide, sticky, type Mover, type MoverSize, type MoverWorld } from './move'
import type { Vehicle } from './vehicle'

/**
 * 船（v38）：移植自原版 1.21.4 的 AbstractBoat。
 *
 * 每 tick 先看自己在哪（水面上、水下、流水下、地上、空中），不同的地方浮力、阻力不一样；
 * 水面上像弹簧：吃水越深往上推得越狠，所以掉下去会晃几下才稳住。
 * 划船：往前每 tick 加 0.04，左右是给转速加 1 度，转速和速度用同一个阻力慢慢停下来。
 * 地上的阻力是脚下方块的滑度：普通方块 0.6，几乎划不动；蓝冰 0.989，能开到每秒七十格。
 */
const f32 = Math.fround
const DEG = f32(0.017453292)

export const WOODS = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'cherry', 'dark_oak', 'pale_oak', 'mangrove', 'bamboo'] as const
export const BOAT_KINDS: readonly string[] = WOODS.flatMap((w) => (w === 'bamboo' ? ['bamboo_raft', 'bamboo_chest_raft'] : [`${w}_boat`, `${w}_chest_boat`]))
export const isBoatKind = (s: string): boolean => BOAT_KINDS.includes(s)
export const isRaft = (kind: string): boolean => kind.endsWith('_raft')
export const hasChest = (kind: string): boolean => kind.includes('_chest_')
export const BOAT_SIZE: MoverSize = { width: f32(1.375), height: f32(0.5625) }

/** 在哪 */
export type BoatStatus = 'in_water' | 'under_water' | 'under_flowing_water' | 'on_land' | 'in_air'

/** 按着什么 */
export interface Oars {
  left: boolean
  right: boolean
  forward: boolean
  back: boolean
}

export interface BoatWorld extends MoverWorld {
  minY: number
  /** 附近的生物、玩家 */
  bodies(region: AABB): CartBody[]
  boats: readonly Boat[]
  /** 别的也挡路的（矿车） */
  others?(region: AABB): AABB[]
  /** 碰到了睡莲：碎掉 */
  crush?(x: number, y: number, z: number): void
  /** 沉了：上面的都下来 */
  eject?(b: Boat): void
  broken?(b: Boat, item: boolean): void
  /** 能不能让这个生物坐上来（mod 能拦）；坐上来以后要做的事也在这里 */
  board?(b: Boat, who: object): boolean
  random?(): number
}

export interface BoatSave {
  kind: string
  x: number
  y: number
  z: number
  yaw: number
  vx?: number
  vy?: number
  vz?: number
  items?: (ItemStack | null)[]
  /** 坐在上面的生物，跟着船存 */
  riders?: MobSave[]
}

const PADDLE = f32(Math.PI / 8)

export class Boat implements Mover, Vehicle {
  pos: Vec3
  prevPos: Vec3
  velocity: Vec3 = { x: 0, y: 0, z: 0 }
  onGround = false
  yaw = 0
  prevYaw = 0
  /** 每 tick 转多少度 */
  spin = 0
  status: BoatStatus | null = null
  removed = false
  readonly riders: object[] = []
  /** 第一个是玩家：按着什么（control 每 tick 写）；不是玩家在开是 null */
  oars: Oars | null = null
  /** 左桨、右桨动着没有，转到哪了 */
  readonly rowing: [boolean, boolean] = [false, false]
  readonly paddles: [number, number] = [0, 0]
  hurtTime = 0
  hurtDir = 1
  damage = 0
  readonly items: (ItemStack | null)[]
  /** 在水下待了多久：60 tick 就把人赶下来 */
  sunk = 0
  private lastYd = 0
  private level = 0

  constructor(
    readonly kind: string,
    x: number,
    y: number,
    z: number
  ) {
    this.pos = { x, y, z }
    this.prevPos = { x, y, z }
    this.items = Array.from({ length: hasChest(kind) ? 27 : 0 }, () => null)
  }

  static load(s: BoatSave): Boat {
    const b = new Boat(s.kind, s.x, s.y, s.z)
    b.yaw = b.prevYaw = s.yaw
    b.velocity = { x: s.vx ?? 0, y: s.vy ?? 0, z: s.vz ?? 0 }
    s.items?.forEach((st, i) => i < b.items.length && (b.items[i] = st))
    return b
  }
  toJSON(): BoatSave {
    const { x, y, z } = this.velocity
    return { kind: this.kind, ...this.pos, yaw: this.yaw, ...(x || y || z ? { vx: x, vy: y, vz: z } : {}), ...(this.items.length ? { items: this.items.map((i) => i && { ...i }) } : {}) }
  }

  get box(): AABB {
    return bodyBox(this.pos, BOAT_SIZE)
  }
  get seats(): number {
    return hasChest(this.kind) ? 1 : 2
  }
  get room(): boolean {
    return this.riders.length < this.seats && !this.under
  }
  /** 整个在水下 */
  get under(): boolean {
    return this.status === 'under_water' || this.status === 'under_flowing_water'
  }
  get fullness(): number {
    return this.items.length ? fullnessOf(this.items, (i) => maxStack(this.items[i]!.item)) : 0
  }

  view(changed: () => void): ContainerView {
    return view([{ kind: 'chest', items: this.items }], changed)
  }

  drop(who: object): void {
    const i = this.riders.indexOf(who)
    if (i >= 0) this.riders.splice(i, 1)
  }

  /**
   * 坐哪（原版 getPassengerAttachmentPoint）：一个人坐中间（带箱子的靠前 0.15），两个人一前一后；动物再往前 0.2。
   * 木筏坐得高一些
   */
  seat(attach: number, who?: object, animal = false): Vec3 {
    let z = hasChest(this.kind) ? f32(0.15) : 0
    if (this.riders.length > 1) {
      z = this.riders[0] === who ? f32(0.2) : f32(-0.6)
      if (animal) z = f32(z + f32(0.2))
    }
    const h = isRaft(this.kind) ? f32(BOAT_SIZE.height * f32(0.8888889)) : f32(BOAT_SIZE.height / 3)
    const a = f32(-this.yaw * DEG)
    return { x: this.pos.x + z * sin(a), y: this.pos.y + h - attach, z: this.pos.z + z * cos(a) }
  }

  // ---------------------------------------------------------------- 每 tick

  /** v48：这一刻不动：停在这儿，画面不往前猜 */
  hold(): void {
    this.prevPos = { ...this.pos }
    this.prevYaw = this.yaw
  }

  tick(w: BoatWorld): void {
    this.prevPos = { ...this.pos }
    this.prevYaw = this.yaw
    const before = this.status
    this.status = this.where(w)
    this.sunk = this.under ? this.sunk + 1 : 0
    if (this.sunk >= 60 && this.riders.length) w.eject?.(this)
    if (this.hurtTime > 0) this.hurtTime--
    if (this.damage > 0) this.damage--
    if (this.pos.y < w.minY - 64) {
      this.removed = true
      return
    }
    const { lava } = fluidPush(this, BOAT_SIZE, w)
    if (lava > 0) this.hurt(w, 4)
    if (this.removed) return

    this.float(w, before)
    if (this.oars && this.riders.length) this.row(this.oars)
    else this.rowing[0] = this.rowing[1] = false
    this.move(w)
    // 原版的船每 tick 算两遍碰到的方块，所以粘液块粘两下、火烧两下
    sticky(this, w)
    for (let i = 0; i < 2 && !this.removed; i++) this.touch(w)
    if (this.removed) return
    this.paddle(w)
    this.meet(w)
  }

  private cells(b: AABB, y0: number, y1: number, f: (x: number, y: number, z: number) => boolean | void): void {
    for (let x = Math.floor(b.minX); x < Math.ceil(b.maxX); x++) for (let y = y0; y < y1; y++) for (let z = Math.floor(b.minZ); z < Math.ceil(b.maxZ); z++) if (f(x, y, z)) return
  }
  private readonly water = (w: BoatWorld, x: number, y: number, z: number): number => f32(y + fluidHeight(w, x, y, z, FluidKind.water))
  private friction = 0

  /** 在哪（原版 getStatus） */
  private where(w: BoatWorld): BoatStatus {
    const b = this.box
    const wet = (x: number, y: number, z: number) => FLUIDS[w.block(x, y, z)].kind === FluidKind.water
    // 顶上也是水：沉在水下
    const top = b.maxY + 0.001
    let under: BoatStatus | null = null
    this.cells(b, Math.floor(b.maxY), Math.ceil(top), (x, y, z) => {
      if (!wet(x, y, z) || top >= this.water(w, x, y, z)) return
      under = FLUIDS[w.block(x, y, z)].source ? 'under_water' : 'under_flowing_water'
      return under === 'under_flowing_water'
    })
    if (under) {
      this.level = b.maxY
      return under
    }
    // 底下碰着水
    let afloat = false
    this.level = -Infinity
    this.cells(b, Math.floor(b.minY), Math.ceil(b.minY + 0.001), (x, y, z) => {
      if (!wet(x, y, z)) return
      const h = this.water(w, x, y, z)
      this.level = Math.max(h, this.level)
      if (b.minY < h) afloat = true
    })
    if (afloat) return 'in_water'
    const f = this.ground(w, b)
    if (f > 0) {
      this.friction = f
      return 'on_land'
    }
    return 'in_air'
  }

  /** 底下踩着的方块平均有多滑（原版 getGroundFriction）；没踩着是 0 */
  private ground(w: BoatWorld, b: AABB): number {
    const foot = new AABB(b.minX, b.minY - 0.001, b.minZ, b.maxX, b.minY, b.maxZ)
    const [x0, x1, y0, y1, z0, z1] = [Math.floor(foot.minX) - 1, Math.ceil(foot.maxX), Math.floor(foot.minY) - 1, Math.ceil(foot.maxY), Math.floor(foot.minZ) - 1, Math.ceil(foot.maxZ)]
    let sum = 0
    let n = 0
    for (let x = x0; x <= x1; x++)
      for (let z = z0; z <= z1; z++) {
        const edge = (x === x0 || x === x1 ? 1 : 0) + (z === z0 || z === z1 ? 1 : 0)
        if (edge === 2) continue
        for (let y = y0; y <= y1; y++) {
          if (edge > 0 && (y === y0 || y === y1)) continue
          const s = w.block(x, y, z)
          if (NAME_BY_BLOCK[BLOCK_OF[s]] === 'minecraft:lily_pad') continue
          const hit = w.shape(x, y, z).some((o) => {
            const q = o.move(x, y, z)
            return q.minX < foot.maxX - 1e-7 && q.maxX > foot.minX + 1e-7 && q.minY < foot.maxY - 1e-7 && q.maxY > foot.minY + 1e-7 && q.minZ < foot.maxZ - 1e-7 && q.maxZ > foot.minZ + 1e-7
          })
          if (!hit) continue
          sum = f32(sum + f32(frictionOf(s)))
          n++
        }
      }
    return n ? f32(sum / n) : 0
  }

  /** 上面的水面有多高（原版 getWaterLevelAbove） */
  private surface(w: BoatWorld): number {
    const b = this.box
    const y0 = Math.floor(b.maxY)
    const y1 = Math.ceil(b.maxY - this.lastYd)
    for (let y = y0; y < y1; y++) {
      let h = 0
      this.cells(b, y, y + 1, (x, _, z) => {
        h = Math.max(h, fluidHeight(w, x, y, z, FluidKind.water))
        return h >= 1
      })
      if (h < 1) return f32(y + h)
    }
    return y1 + 1
  }

  private solids(w: BoatWorld, region: AABB): AABB[] {
    const out = w.others?.(region) ?? []
    for (const b of w.boats) if (b !== this && !b.removed && b.box.intersects(region)) out.push(b.box)
    for (const b of w.bodies(region)) if (!this.riders.includes(b.key) && b.box.intersects(region)) out.push(b.box)
    return out
  }
  private readonly bare = (w: BoatWorld): ShapeFn => Object.assign((x: number, y: number, z: number) => w.shape(x, y, z), { reach: w.shape.reach })

  /** 浮力、重力、阻力（原版 floatBoat） */
  private float(w: BoatWorld, before: BoatStatus | null): void {
    const v = this.velocity
    let g = -0.04
    let lift = 0
    let f = f32(0.05)
    if (before === 'in_air' && this.status !== 'in_air' && this.status !== 'on_land') {
      // 从空中掉进水里：直接放到水面上，不会扎下去
      this.level = this.pos.y + BOAT_SIZE.height
      const y = f32(this.surface(w) - BOAT_SIZE.height) + 0.101
      const to = this.box.move(0, y - this.pos.y, 0).deflate(1e-7)
      if (!collectColliders(to, this.bare(w)).length && !this.solids(w, to).length) {
        this.pos.y = y
        v.y = 0
        this.lastYd = 0
      }
      this.status = 'in_water'
      return
    }
    if (this.status === 'in_water') {
      lift = (this.level - this.pos.y) / BOAT_SIZE.height
      f = f32(0.9)
    } else if (this.status === 'under_flowing_water') {
      g = -7e-4
      f = f32(0.9)
    } else if (this.status === 'under_water') {
      lift = f32(0.01)
      f = f32(0.45)
    } else if (this.status === 'in_air') f = f32(0.9)
    else if (this.status === 'on_land') f = this.friction
    v.x *= f
    v.y += g
    v.z *= f
    this.spin = f32(this.spin * f)
    if (lift > 0) v.y = (v.y + lift * (0.04 / 0.65)) * 0.75
  }

  /** 划（原版 controlBoat） */
  private row(o: Oars): void {
    let f = 0
    if (o.left) this.spin = f32(this.spin - 1)
    if (o.right) this.spin = f32(this.spin + 1)
    if (o.right !== o.left && !o.forward && !o.back) f = f32(f + f32(0.005))
    this.yaw = f32(this.yaw + this.spin)
    if (o.forward) f = f32(f + f32(0.04))
    if (o.back) f = f32(f - f32(0.005))
    this.velocity.x += f32(sin(f32(-this.yaw * DEG)) * f)
    this.velocity.z += f32(cos(f32(this.yaw * DEG)) * f)
    this.rowing[0] = (o.right && !o.left) || o.forward
    this.rowing[1] = (o.left && !o.right) || o.forward
  }

  private move(w: BoatWorld): void {
    const v = this.velocity
    const reach = this.box.expandTowards(v.x, v.y, v.z).inflate(1e-7, 1e-7, 1e-7)
    const world = { shape: this.bare(w), block: w.block }
    this.lastYd = v.y
    moveBy(this, BOAT_SIZE, world, { ...v }, 0, this.solids(w, reach))
    slide(this, BOAT_SIZE, world)
  }

  /** 碰到的方块：睡莲压碎，火、仙人掌扎坏 */
  private touch(w: BoatWorld): void {
    const b = this.box.deflate(1e-5)
    for (let y = Math.floor(b.minY); y <= Math.floor(b.maxY); y++)
      for (let z = Math.floor(b.minZ); z <= Math.floor(b.maxZ); z++)
        for (let x = Math.floor(b.minX); x <= Math.floor(b.maxX); x++) {
          const s = w.block(x, y, z)
          const n = NAME_BY_BLOCK[BLOCK_OF[s]]
          if (n === 'minecraft:lily_pad') w.crush?.(x, y, z)
          else if (n === 'minecraft:cactus' || isFire(s)) this.hurt(w, 1)
          if (this.removed) return
        }
  }

  /** 桨转一下；转到入水的那一刻响一声 */
  private paddle(w: BoatWorld): void {
    const TAU = f32(Math.PI * 2)
    for (const i of [0, 1] as const) {
      if (!this.rowing[i] || !this.riders.length) {
        this.paddles[i] = 0
        continue
      }
      const a = this.paddles[i]
      if (f32(a % TAU) <= 0.7853981852531433 && f32(f32(a + PADDLE) % TAU) >= 0.7853981852531433) {
        const where = this.status
        const id = where === 'on_land' ? 'entity.boat.paddle_land' : where === 'in_air' ? null : 'entity.boat.paddle_water'
        const side = i === 1 ? -1 : 1
        const y = (this.yaw * Math.PI) / 180
        if (id) soundAt(id, this.pos.x + Math.cos(y) * side, this.pos.y, this.pos.z + Math.sin(y) * side, 1, 0.8 + 0.4 * (w.random ?? Math.random)())
      }
      this.paddles[i] = f32(a + PADDLE)
    }
  }

  /** 旁边的：没有玩家在开就把生物捎上，别的互相推开（原版 tick 的最后一段） */
  private meet(w: BoatWorld): void {
    const near = this.box.inflate(f32(0.2), -f32(0.01), f32(0.2))
    for (const o of w.boats) if (o !== this && !o.removed && o.box.intersects(near) && o.box.minY < this.box.maxY) shove(this, o)
    for (const b of w.bodies(near)) {
      if (this.riders.includes(b.key) || !b.box.intersects(near)) continue
      if (!this.oars && b.rides && !b.riding && this.room && b.box.maxX - b.box.minX < BOAT_SIZE.width - 1e-6) {
        if (!b.tired && (w.board?.(this, b.key) ?? true)) this.riders.push(b.key)
      } else if (b.box.minY <= this.box.minY) shove(this, b)
    }
  }

  /** 生物、玩家挤过来 */
  pushBy(b: CartBody): void {
    if (!this.riders.includes(b.key) && b.box.minY <= this.box.minY) shove(this, b)
  }

  /** 挨了一下（原版 VehicleEntity.hurtServer）：晃，伤害 × 10 攒起来，每 tick 退 1，超过 40 就碎；创造模式的玩家一下就没，不掉东西 */
  hurt(w: Pick<BoatWorld, 'broken'>, amount: number, by: { creative?: boolean } = {}): void {
    if (this.removed) return
    this.hurtDir = -this.hurtDir
    this.hurtTime = 10
    this.damage = f32(this.damage + f32(amount * 10))
    if (!by.creative && this.damage <= 40) return
    this.removed = true
    w.broken?.(this, !by.creative)
  }
}

/** 互相推开：上面坐着人的船推不动，坐在别的上面的也推不动 */
function shove(a: Boat, b: Boat | CartBody): void {
  nudge({ pos: a.pos, velocity: a.velocity, fixed: a.riders.length > 0 }, { pos: b.pos, velocity: b.velocity, fixed: b instanceof Boat ? b.riders.length > 0 : b.riding })
}
