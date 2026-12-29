import { AABB, collide, collides, type Vec3 } from '../control/physics'
import { speedFactor } from '../control/ground'
import { fullnessOf } from '../terrain/redstone'
import { ACTIVATOR_RAIL, DETECTOR_RAIL, EXITS, isRail, isSlope, POWERED_RAIL, shapeOf } from '../terrain/rails'
import { BLOCK_OF, NAME_BY_STATE, propOf } from '../terrain/blocks'
import { inTag } from '../terrain/placement'
import { isFire } from '../terrain/fire'
import { addItem, takeFrom, view, type ContainerView, type HopperWorld } from '../items/hopper'
import { maxStack, type ItemStack } from '../items/items'
import type { HopperEntity } from '../items/containers'
import { nudge } from './crowd'
import type { MobSave } from './mob'
import type { Vehicle } from './vehicle'
import { bodyBox, fluidPush, type Mover, type MoverSize, type MoverWorld } from './move'

/**
 * 矿车（v25）：移植自原版 1.21.4 的 AbstractMinecart + OldMinecartBehavior（没开“矿车改进”实验时的走法）。
 *
 * 在铁轨上不是“撞着铁轨走”：每 tick 先把速度压到铁轨的方向上，把位置拉回铁轨中线，再往前走一步。
 * 坡每 tick 加一点速度，动力铁轨通电加速、没电刹车；弯道就是一条斜线，从这一边的中点到另一边的中点。
 */
const f32 = Math.fround

export type CartKind = 'minecart' | 'chest_minecart' | 'hopper_minecart' | 'furnace_minecart' | 'tnt_minecart'
export const CART_KINDS: readonly CartKind[] = ['minecart', 'chest_minecart', 'hopper_minecart', 'furnace_minecart', 'tnt_minecart']
export const isCartKind = (s: string): s is CartKind => (CART_KINDS as readonly string[]).includes(s)
export const CART_SIZE: MoverSize = { width: f32(0.98), height: f32(0.7) }
const SLOTS: Partial<Record<CartKind, number>> = { chest_minecart: 27, hopper_minecart: 5 }

/** 矿车会撞上、会推开、会捎上的（control 把玩家、生物包成这样） */
export interface CartBody {
  key: object
  box: AABB
  pos: Vec3
  velocity: Vec3
  /** 能不能捎上：生物能，玩家要自己上 */
  rides: boolean
  /** 已经坐在车上了 */
  riding: boolean
  /** 刚下车（60 tick 内）：不会马上又被捎上（原版 boardingCooldown） */
  tired?: boolean
}

export interface CartWorld extends MoverWorld {
  /** 最低到哪；再往下 64 格就没了 */
  minY: number
  /** 完整的实心方块：动力铁轨旁边有它，停着的车就从它那边开出去 */
  conductor(x: number, y: number, z: number): boolean
  /** 碰到了 (x, y, z) 的铁轨（探测铁轨） */
  touched(x: number, y: number, z: number, s: number): void
  /** 附近能推的生物、玩家；所有矿车 */
  bodies(region: AABB): CartBody[]
  carts: Minecart[]
  /** 漏斗矿车用 */
  hopper?: HopperWorld
  /** 里面的东西变了（比较器、存档） */
  changed?(c: Minecart): void
  explode(c: Minecart, power: number): void
  /** 激活铁轨把坐着的抖下去了：放到 dismountSpot 说的地方 */
  eject?(c: Minecart, rider: object): void
  /** 碎了；item 是 false 就不掉矿车自己（里面的东西总是要掉的） */
  broken?(c: Minecart, item: boolean): void
}

export interface CartSave {
  kind: CartKind
  x: number
  y: number
  z: number
  yaw: number
  vx?: number
  vy?: number
  vz?: number
  items?: (ItemStack | null)[]
  /** 漏斗：没被激活铁轨关掉 */
  enabled?: boolean
  fuel?: number
  push?: [number, number]
  fuse?: number
  /** 坐在上面的生物，跟着车存 */
  rider?: MobSave
}

const len = (x: number, z: number) => Math.sqrt(x * x + z * z)
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b)
const wrap = (d: number) => {
  d = f32(d % 360)
  return d >= 180 ? f32(d - 360) : d < -180 ? f32(d + 360) : d
}

export class Minecart implements Mover, Vehicle {
  pos: Vec3
  prevPos: Vec3
  velocity: Vec3 = { x: 0, y: 0, z: 0 }
  onGround = false
  yaw = 0
  prevYaw = 0
  /** 车头车尾反过来了（往回走的时候不用掉头） */
  flipped = false
  removed = false
  onRails = false
  inWater = false
  hitSide = false
  /** 挨打：还要晃几 tick、往哪边晃、攒了多少伤害（超过 40 就碎） */
  hurtTime = 0
  hurtDir = 1
  damage = 0
  /** 谁坐在上面（生物，或者玩家） */
  rider: object | null = null
  readonly items: (ItemStack | null)[]
  enabled = true
  fuel = 0
  push = { x: 0, z: 0 }
  /** TNT：-1 没点着 */
  fuse = -1
  private fallDistance = 0

  constructor(
    readonly kind: CartKind,
    x: number,
    y: number,
    z: number
  ) {
    this.pos = { x, y, z }
    this.prevPos = { x, y, z }
    this.items = Array.from({ length: SLOTS[kind] ?? 0 }, () => null)
  }

  static load(s: CartSave): Minecart {
    const c = new Minecart(s.kind, s.x, s.y, s.z)
    c.yaw = c.prevYaw = s.yaw
    c.velocity = { x: s.vx ?? 0, y: s.vy ?? 0, z: s.vz ?? 0 }
    s.items?.forEach((st, i) => i < c.items.length && (c.items[i] = st))
    c.enabled = s.enabled ?? true
    c.fuel = s.fuel ?? 0
    if (s.push) c.push = { x: s.push[0], z: s.push[1] }
    c.fuse = s.fuse ?? -1
    return c
  }
  toJSON(): CartSave {
    const s: CartSave = { kind: this.kind, x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw }
    const v = this.velocity
    if (v.x || v.y || v.z) Object.assign(s, { vx: v.x, vy: v.y, vz: v.z })
    if (this.items.length) s.items = this.items.map((i) => i && { ...i })
    if (!this.enabled) s.enabled = false
    if (this.fuel) Object.assign(s, { fuel: this.fuel, push: [this.push.x, this.push.z] })
    if (this.fuse >= 0) s.fuse = this.fuse
    return s
  }

  get box(): AABB {
    return bodyBox(this.pos, CART_SIZE)
  }
  get riders(): readonly object[] {
    return this.rider ? [this.rider] : []
  }
  drop(who: object): void {
    if (this.rider === who) this.rider = null
  }
  /** 比较器读到的 */
  get fullness(): number {
    return this.items.length ? fullnessOf(this.items, (i) => maxStack(this.items[i]!.item)) : 0
  }
  view(changed: () => void): ContainerView {
    // 漏斗矿车不用歇，所以不当成漏斗（冷却只是方块漏斗的事）
    return view([{ kind: 'chest', items: this.items }], changed)
  }

  /** 矿车算在哪一格：脚下一格是铁轨就算那一格 */
  cell(w: MoverWorld): [number, number, number] {
    const [x, y, z] = [Math.floor(this.pos.x), Math.floor(this.pos.y), Math.floor(this.pos.z)]
    return [x, isRail(w.block(x, y - 1, z)) ? y - 1 : y, z]
  }

  private get speed(): number {
    return len(this.velocity.x, this.velocity.z)
  }
  private maxSpeed(): number {
    const base = this.inWater ? 0.4 / 2 : 0.4
    return this.kind === 'furnace_minecart' ? base * (this.inWater ? 0.75 : 0.5) : base
  }

  tick(w: CartWorld): void {
    this.prevPos = { ...this.pos }
    this.prevYaw = this.yaw
    if (this.hurtTime > 0) this.hurtTime--
    if (this.damage > 0) this.damage--
    if (this.pos.y < w.minY - 64) {
      this.removed = true
      return
    }
    const v = this.velocity
    v.y -= this.inWater ? 0.005 : 0.04
    const [x, y, z] = this.cell(w)
    const s = w.block(x, y, z)
    this.onRails = isRail(s)
    if (this.onRails) {
      this.fallDistance = 0
      this.along(w, x, y, z, s)
      if (BLOCK_OF[s] === ACTIVATOR_RAIL) this.activate(w, propOf(s, 'powered') === 'true')
    } else this.offTrack(w)
    this.touch(w)
    this.turn()
    this.meet(w)

    const { water, lava } = fluidPush(this, CART_SIZE, w)
    this.inWater = water > 0
    if (this.inWater) this.fallDistance = 0
    if (lava > 0) {
      this.fallDistance *= 0.5
      this.hurt(w, 4, { ignites: true })
      if (this.removed) return
    }

    if (this.kind === 'furnace_minecart') {
      if (this.fuel > 0) this.fuel--
      if (this.fuel <= 0) this.push = { x: 0, z: 0 }
    } else if (this.kind === 'tnt_minecart') {
      if (this.fuse > 0) this.fuse--
      else if (this.fuse === 0) this.blow(w, this.speed ** 2)
      if (!this.removed && this.hitSide && this.speed ** 2 >= f32(0.01)) this.blow(w, this.speed ** 2)
    } else if (this.kind === 'hopper_minecart' && this.enabled && w.hopper) this.suck(w)
  }

  /** 沿着铁轨走一步（原版 OldMinecartBehavior.moveAlongTrack） */
  private along(w: CartWorld, x: number, y: number, z: number, s: number): void {
    const p = this.pos
    let v = this.velocity
    const before = trackPos(w, p.x, p.y, p.z)
    p.y = y
    const rail = BLOCK_OF[s] === POWERED_RAIL
    const powered = rail && propOf(s, 'powered') === 'true'
    let brake = rail && !powered
    const shape = shapeOf(s)
    // 坡往下拽
    const g = 0.0078125 * (this.inWater ? 0.2 : 1)
    if (shape === 'ascending_east') v.x -= g
    else if (shape === 'ascending_west') v.x += g
    else if (shape === 'ascending_north') v.z += g
    else if (shape === 'ascending_south') v.z -= g
    if (isSlope(shape)) p.y = y + 1
    // 速度压到铁轨的方向上
    const [a, b] = EXITS[shape]
    let dx = b[0] - a[0]
    let dz = b[2] - a[2]
    const l = Math.sqrt(dx * dx + dz * dz)
    if (v.x * dx + v.z * dz < 0) {
      dx = -dx
      dz = -dz
    }
    const sp = Math.min(2, len(v.x, v.z))
    v = this.velocity = { x: (sp * dx) / l, y: v.y, z: (sp * dz) / l }
    // 坐着的人按着方向键：停着的车慢慢推起来
    const want = this.steer
    if (want && (want.x || want.z) && this.speed ** 2 < 0.01) {
      v.x += want.x * 0.001
      v.z += want.z * 0.001
      brake = false
    }
    if (brake) {
      if (this.speed < 0.03) v.x = v.y = v.z = 0
      else {
        v.x *= 0.5
        v.y = 0
        v.z *= 0.5
      }
    }
    // 位置拉回铁轨中线
    const ax = x + 0.5 + a[0] * 0.5
    const az = z + 0.5 + a[2] * 0.5
    const ex = x + 0.5 + b[0] * 0.5 - ax
    const ez = z + 0.5 + b[2] * 0.5 - az
    const t = ex === 0 ? p.z - z : ez === 0 ? p.x - x : ((p.x - ax) * ex + (p.z - az) * ez) * 2
    p.x = ax + ex * t
    p.z = az + ez * t
    const k = this.rider ? 0.75 : 1
    const max = this.maxSpeed()
    this.move(w, { x: clamp(k * v.x, -max, max), y: 0, z: clamp(k * v.z, -max, max) })
    // 走到坡的低的那一头：下来一格
    for (const o of [a, b])
      if (o[1] !== 0 && Math.floor(p.x) - x === o[0] && Math.floor(p.z) - z === o[2]) {
        p.y += o[1]
        break
      }
    this.slow()
    v = this.velocity
    const now = trackPos(w, p.x, p.y, p.z)
    if (now && before) {
      // 高低差换成快慢
      const d = (before.y - now.y) * 0.05
      const h = this.speed
      if (h > 0) {
        v.x *= (h + d) / h
        v.z *= (h + d) / h
      }
      p.y = now.y
    }
    const [i, j] = [Math.floor(p.x), Math.floor(p.z)]
    if (i !== x || j !== z) {
      const h = this.speed
      v.x = h * (i - x)
      v.z = h * (j - z)
    }
    if (!powered) return
    const h = this.speed
    if (h > 0.01) {
      v.x += (v.x / h) * 0.06
      v.z += (v.z / h) * 0.06
    } else if (shape === 'east_west') {
      if (w.conductor(x - 1, y, z)) v.x = 0.02
      else if (w.conductor(x + 1, y, z)) v.x = -0.02
    } else if (shape === 'north_south') {
      if (w.conductor(x, y, z - 1)) v.z = 0.02
      else if (w.conductor(x, y, z + 1)) v.z = -0.02
    }
  }
  /** 坐着的玩家想往哪走（世界坐标，长度不管）；没人、没按是 null */
  steer: { x: number; z: number } | null = null

  /** 出轨了（原版 comeOffTrack） */
  private offTrack(w: CartWorld): void {
    const v = this.velocity
    const max = this.maxSpeed()
    v.x = clamp(v.x, -max, max)
    v.z = clamp(v.z, -max, max)
    if (this.onGround) for (const k of ['x', 'y', 'z'] as const) v[k] *= 0.5
    this.move(w, { ...v })
    if (!this.onGround) for (const k of ['x', 'y', 'z'] as const) this.velocity[k] *= 0.95
  }

  /** 自己慢慢停下来（原版 applyNaturalSlowdown）：空车 0.96，有人坐 0.997；箱子越满停得越慢 */
  private slow(): void {
    const v = this.velocity
    let k: number
    if (this.items.length) {
      k = f32(f32(0.98) + f32(f32(15 - this.fullness) * f32(0.001)))
      if (this.inWater) k = f32(k * f32(0.95))
    } else {
      if (this.kind === 'furnace_minecart') {
        const q = this.push
        if (q.x * q.x + q.z * q.z > 1e-7) {
          this.push = this.steerPush()
          v.x = v.x * 0.8 + this.push.x
          v.z = v.z * 0.8 + this.push.z
          if (this.inWater) {
            v.x *= 0.1
            v.z *= 0.1
          }
        } else {
          v.x *= 0.98
          v.z *= 0.98
        }
      }
      k = this.rider ? 0.997 : 0.96
      if (this.inWater) k *= f32(0.95)
    }
    v.x *= k
    v.y = 0
    v.z *= k
  }
  /** 熔炉矿车的推力跟着铁轨拐弯 */
  private steerPush(): { x: number; z: number } {
    const [q, v] = [this.push, this.velocity]
    const vv = v.x * v.x + v.z * v.z
    if (q.x * q.x + q.z * q.z <= 1e-4 || vv <= 0.001) return q
    // 投影到速度上，再放回原来那么长
    const all = vv + v.y * v.y
    const k = (q.x * v.x + q.z * v.z) / all
    const [px, py, pz] = [v.x * k, v.y * k, v.z * k]
    const l = Math.sqrt(px * px + py * py + pz * pz)
    const long = len(q.x, q.z)
    return l < 1e-4 ? { x: 0, z: 0 } : { x: (px / l) * long, z: (pz / l) * long }
  }

  private step(w: CartWorld, d: Vec3): void {
    const { pos: p, velocity: v } = this
    const own = this.box
    const reach = own.expandTowards(d.x, d.y, d.z).inflate(1e-7, 1e-7, 1e-7)
    // 别的矿车、生物也挡路（坐在自己身上的不算）
    const solid: AABB[] = []
    if (d.x * d.x + d.y * d.y + d.z * d.z > 0) {
      for (const c of w.carts) if (c !== this && !c.removed && c.box.intersects(reach)) solid.push(c.box)
      for (const b of w.bodies(reach)) if (b.key !== this.rider && b.box.intersects(reach)) solid.push(b.box)
    }
    const m = collide(own, d, w.shape, 0, this.onGround, solid)
    const moved = m.x * m.x + m.y * m.y + m.z * m.z
    if (moved > 1e-7 || d.x * d.x + d.y * d.y + d.z * d.z - moved < 1e-7) {
      p.x += m.x
      p.y += m.y
      p.z += m.z
    }
    const hitX = Math.abs(m.x - d.x) > 1e-5
    const hitZ = Math.abs(m.z - d.z) > 1e-5
    this.hitSide = hitX || hitZ
    this.onGround = m.y !== d.y && d.y < 0
    if (m.y < 0) this.fallDistance -= m.y
    if (this.onGround) {
      // TNT 矿车从 3 格以上掉下来就炸
      if (this.kind === 'tnt_minecart' && this.fallDistance >= 3) this.blow(w, (this.fallDistance / 10) ** 2)
      this.fallDistance = 0
    }
    if (hitX) v.x = 0
    if (hitZ) v.z = 0
    if (m.y !== d.y) v.y = 0
    const at = (dy: number) => w.block(Math.floor(p.x), Math.floor(p.y - dy), Math.floor(p.z))
    if (isRail(at(0))) return
    const k = speedFactor(at(0), at(f32(0.500001)))
    v.x *= k
    v.z *= k
  }
  /** 走一步，马上算碰到了什么：探测铁轨一响，脚下的铁轨可能当场就换了形状（原版 AbstractMinecart.move） */
  private move(w: CartWorld, d: Vec3): void {
    this.step(w, d)
    if (!this.removed) this.touch(w)
  }

  /** 碰到的铁轨：只有探测铁轨在乎 */
  private touch(w: CartWorld): void {
    const b = this.box.deflate(1e-5)
    for (let y = Math.floor(b.minY); y <= Math.floor(b.maxY); y++)
      for (let z = Math.floor(b.minZ); z <= Math.floor(b.maxZ); z++)
        for (let x = Math.floor(b.minX); x <= Math.floor(b.maxX); x++) {
          const s = w.block(x, y, z)
          if (BLOCK_OF[s] === DETECTOR_RAIL) w.touched(x, y, z, s)
          else if (isFire(s)) this.hurt(w, 1, { ignites: true })
        }
  }

  /** 车头朝哪：往哪走就朝哪；一下转了快 180 度，就当是倒着开 */
  private turn(): void {
    const dx = this.prevPos.x - this.pos.x
    const dz = this.prevPos.z - this.pos.z
    if (dx * dx + dz * dz > 0.001) {
      this.yaw = f32((Math.atan2(dz, dx) * 180) / Math.PI)
      if (this.flipped) this.yaw = f32(this.yaw + 180)
    }
    const d = wrap(f32(this.yaw - this.prevYaw))
    if (d < -170 || d >= 170) {
      this.yaw = f32(this.yaw + 180)
      this.flipped = !this.flipped
    }
    this.yaw = f32(this.yaw % 360)
  }

  /** 碰到旁边的（原版 pushAndPickupEntities）：空车把生物捎上，别的互相推开 */
  private meet(w: CartWorld): void {
    const near = this.box.inflate(f32(0.2), 0, f32(0.2))
    const pickUp = this.kind === 'minecart' && this.speed ** 2 >= 0.01
    if (pickUp)
      for (const b of w.bodies(near)) {
        if (!b.box.intersects(near) || b.key === this.rider) continue
        if (b.rides && !this.rider && !b.riding) {
          if (!b.tired) this.rider = b.key // 刚下车的上不去，也不推它
        }
        else pushBodies(b, this)
      }
    for (const c of w.carts) if (c !== this && !c.removed && c.box.intersects(near)) c.pushAway(this)
  }

  /** 别的东西挤过来（原版 AbstractMinecart.push(Entity)）；o 是生物、玩家或者另一辆矿车 */
  pushAway(o: Minecart | CartBody): void {
    if (!(o instanceof Minecart) && o.key === this.rider) return
    let x = o.pos.x - this.pos.x
    let z = o.pos.z - this.pos.z
    let d = x * x + z * z
    if (d < f32(1e-4)) return
    d = Math.sqrt(d)
    const k = Math.min(1 / d, 1)
    x = (x / d) * k * f32(0.1) * 0.5
    z = (z / d) * k * f32(0.1) * 0.5
    const v = this.velocity
    if (!(o instanceof Minecart)) {
      v.x -= x
      v.z -= z
      o.velocity.x += x / 4
      o.velocity.z += z / 4
      return
    }
    // 不在一条线上的（旁边那条铁轨）不管
    const [ox, oz] = [o.pos.x - this.pos.x, o.pos.z - this.pos.z]
    const a = f32(this.yaw * f32(0.017453292))
    if (Math.abs((ox * f32(Math.cos(a)) + oz * f32(Math.sin(a))) / len(ox, oz)) < f32(0.8)) return
    const u = o.velocity
    const scale = (q: Vec3, m: number) => {
      q.x *= m
      q.z *= m
    }
    const [mine, theirs] = [this.kind === 'furnace_minecart', o.kind === 'furnace_minecart']
    if (theirs && !mine) {
      const [ux, uz] = [u.x, u.z]
      scale(v, 0.2)
      v.x += ux - x
      v.z += uz - z
      scale(u, 0.95)
    } else if (mine && !theirs) {
      const [vx, vz] = [v.x, v.z]
      scale(u, 0.2)
      u.x += vx + x
      u.z += vz + z
      scale(v, 0.95)
    } else {
      const mx = (u.x + v.x) / 2
      const mz = (u.z + v.z) / 2
      scale(v, 0.2)
      v.x += mx - x
      v.z += mz - z
      scale(u, 0.2)
      u.x += mx + x
      u.z += mz + z
    }
  }

  /** 走在激活铁轨上：关漏斗、点 TNT、把人抖下去 */
  private activate(w: CartWorld, powered: boolean): void {
    if (this.kind === 'hopper_minecart') this.enabled = !powered
    else if (this.kind === 'tnt_minecart' && powered && this.fuse < 0) this.fuse = 80
    else if (this.kind === 'minecart' && powered) {
      const who = this.rider
      this.rider = null
      if (who) w.eject?.(this, who)
      if (this.hurtTime === 0) {
        this.hurtDir = -this.hurtDir
        this.hurtTime = 10
        this.damage = 50
      }
    }
  }

  /**
   * 挨了一下（原版 VehicleEntity.hurtServer）：晃，伤害 × 10 攒起来，每 tick 退 1，超过 40 就碎，掉矿车和里面的东西；
   * 创造模式的玩家一下就没，不掉矿车。TNT 矿车碰到火、爆炸，或者跑着的时候被打碎：不掉东西，点着，很快就炸
   */
  hurt(w: CartWorld, amount: number, by: { creative?: boolean; ignites?: boolean } = {}): void {
    if (this.removed) return
    this.hurtDir = -this.hurtDir
    this.hurtTime = 10
    this.damage += amount * 10
    const tnt = this.kind === 'tnt_minecart'
    if (!(tnt && by.ignites)) {
      if (by.creative) return this.smash(w, false)
      if (this.damage <= 40) return
      if (!tnt || this.speed ** 2 < f32(0.01)) return this.smash(w, true)
    }
    if (this.fuse < 0) this.fuse = Math.floor(Math.random() * 20) + Math.floor(Math.random() * 20)
  }
  private smash(w: CartWorld, item: boolean): void {
    this.removed = true
    w.broken?.(this, item)
  }

  /** 着火的箭射中了 TNT 矿车：当场炸，箭越快炸得越大 */
  detonate(w: CartWorld, speed2: number): void {
    this.blow(w, speed2)
  }

  /** 坐着的东西的脚在哪。attach：它自己往下坐多少（玩家 0.6，别的 0） */
  seat(attach: number): Vec3 {
    return { x: this.pos.x, y: this.pos.y + f32(0.1875) - attach, z: this.pos.z }
  }

  private blow(w: CartWorld, speed2: number): void {
    if (this.removed) return
    this.removed = true
    w.explode(this, f32(4 + Math.random() * 1.5 * Math.min(Math.sqrt(speed2), 5)))
  }

  private suck(w: CartWorld): void {
    const to = this.view(() => w.changed?.(this))
    if (this.items.every((i) => i && i.count >= maxStack(i.item))) return
    const p = this.pos
    if (takeFrom(w.hopper!, p.x, p.y + 0.5, p.z, to, false)) return
    const b = this.box.inflate(0.25, 0, 0.25)
    for (const e of w.hopper!.items(b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ)) {
      if (e.removed) continue
      const left = addItem(null as HopperEntity | null, to, e.stack, null)
      if (left && left.count === e.stack.count) continue
      if (left) e.stack = left
      else {
        e.removed = true
        return
      }
    }
  }
}

/** 生物、玩家挤到矿车（b 是被挤的那个） */
function pushBodies(b: CartBody, c: Minecart): void {
  nudge({ pos: b.pos, velocity: b.velocity, fixed: b.riding }, { pos: c.pos, velocity: c.velocity, fixed: !!c.rider })
}

/** 车头朝着的那一边（原版 OldMinecartBehavior.getMotionDirection）：南 西 北 东 = 0..3 */
const heading = (c: Minecart) => (Math.floor(c.yaw / 90 + 0.5) + (c.flipped ? 3 : 1)) & 3
const FLAT: [number, number][] = [[0, 1], [-1, 0], [0, -1], [1, 0]]

/** 这一格里能站在多高（原版 getBlockFloorHeight）：里面的方块顶多高，空的就看下面那格有没有伸上来；没地方站是 −Infinity */
export function floorHeight(w: MoverWorld, x: number, y: number, z: number): number {
  // 梯子、藤蔓、开着的活板门不算能站的
  const top = (yy: number) => {
    const s = w.block(x, yy, z)
    if (inTag('climbable', s) || (/_trapdoor$/.test(NAME_BY_STATE[s]) && propOf(s, 'open') === 'true')) return -Infinity
    return w.shape(x, yy, z).reduce((m, b) => Math.max(m, b.maxY), -Infinity)
  }
  const own = top(y)
  if (own !== -Infinity) return own
  const under = top(y - 1)
  return under >= 1 ? under - 1 : -Infinity
}

/**
 * 下车站哪（原版 AbstractMinecart.getDismountLocationForPassenger + DismountHelper）：先右手边、左手边，再斜着，最后前后；
 * 每一处试同一层、高一层、低一层，站得住、身体放得下就行。都不行就站在车顶上。heights：站着多高、蹲着多高
 */
export function dismountSpot(w: MoverWorld, c: Minecart, width: number, heights: number[]): Vec3 {
  const d = heading(c)
  const [cw, ccw, back, ahead] = [FLAT[(d + 1) & 3], FLAT[(d + 3) & 3], FLAT[(d + 2) & 3], FLAT[d]]
  const add = (a: [number, number], b: [number, number]): [number, number] => [a[0] + b[0], a[1] + b[1]]
  const spots = [cw, ccw, add(back, cw), add(back, ccw), add(ahead, cw), add(ahead, ccw), back, ahead]
  const [bx, by, bz] = [Math.floor(c.pos.x), Math.floor(c.pos.y), Math.floor(c.pos.z)]
  const size = Math.min(f32(width), 1)
  for (const height of heights)
    for (const dy of [0, 1, -1])
      for (const [dx, dz] of spots) {
        const [x, y, z] = [bx + dx, by + dy, bz + dz]
        const floor = floorHeight(w, x, y, z)
        if (floor === -Infinity || floor >= 1) continue
        const p = { x: x + 0.5, y: y + floor, z: z + 0.5 }
        if (!collides(p, size, height, w.shape)) return p
      }
  return { x: c.pos.x, y: c.box.maxY, z: c.pos.z }
}

/** 从 (x, y, z) 沿着铁轨往前 dist 格是哪（原版 getPosOffs，画车身斜度用） */
export function trackAhead(w: Pick<MoverWorld, 'block'>, x: number, y: number, z: number, dist: number): Vec3 | null {
  const i = Math.floor(x)
  let j = Math.floor(y)
  const k = Math.floor(z)
  if (isRail(w.block(i, j - 1, k))) j--
  const s = w.block(i, j, k)
  if (!isRail(s)) return null
  const shape = shapeOf(s)
  y = isSlope(shape) ? j + 1 : j
  const [a, b] = EXITS[shape]
  const [dx, dz] = [b[0] - a[0], b[2] - a[2]]
  const l = Math.hypot(dx, dz)
  x += (dx / l) * dist
  z += (dz / l) * dist
  for (const o of [a, b])
    if (o[1] !== 0 && Math.floor(x) - i === o[0] && Math.floor(z) - k === o[2]) {
      y += o[1]
      break
    }
  return trackPos(w, x, y, z)
}

/** 手上的矿车放在这一格铁轨上（原版 MinecartItem.useOn） */
export function cartOnRail(kind: CartKind, x: number, y: number, z: number, s: number): Minecart {
  return new Minecart(kind, x + 0.5, y + 0.0625 + (isSlope(shapeOf(s)) ? 0.5 : 0), z + 0.5)
}

/** 铁轨上 (x, y, z) 这个位置，车应该在多高（原版 getPos）；不在铁轨上是 null */
export function trackPos(w: Pick<MoverWorld, 'block'>, x: number, y: number, z: number): Vec3 | null {
  const i = Math.floor(x)
  let j = Math.floor(y)
  const k = Math.floor(z)
  if (isRail(w.block(i, j - 1, k))) j--
  const s = w.block(i, j, k)
  if (!isRail(s)) return null
  const [a, b] = EXITS[shapeOf(s)]
  const [ax, ay, az] = [i + 0.5 + a[0] * 0.5, j + 0.0625 + a[1] * 0.5, k + 0.5 + a[2] * 0.5]
  const [bx, by, bz] = [i + 0.5 + b[0] * 0.5, j + 0.0625 + b[1] * 0.5, k + 0.5 + b[2] * 0.5]
  const [dx, dy, dz] = [bx - ax, (by - ay) * 2, bz - az]
  const t = dx === 0 ? z - k : dz === 0 ? x - i : ((x - ax) * dx + (z - az) * dz) * 2
  let r = ay + dy * t
  if (dy < 0) r++
  else if (dy > 0) r += 0.5
  return { x: ax + dx * t, y: r, z: az + dz * t }
}
