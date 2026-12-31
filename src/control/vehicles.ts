import * as THREE from 'three'
import type { Arrow, ArrowTarget } from '../entity/arrow'
import { Boat, isBoatKind } from '../entity/boat'
import { cartOnRail, isCartKind, Minecart, type CartBody } from '../entity/cart'
import { clampTurn, leaveSpot, type RideWorld } from '../entity/fleet'
import { explosionHit } from '../entity/explosion'
import { Camel } from '../entity/camel'
import { Horse } from '../entity/horse'
import { Ridden } from '../entity/ridden'
import { Mob } from '../entity/mob'
import { flick, isMount, type Steed } from '../entity/mount'
import { MOB_NAMES } from '../entity/types'
import type { ThrownItem } from '../entity/thrown'
import { sitting, type Vehicle } from '../entity/vehicle'
import { dropContents, ItemEntity } from '../items/entities'
import type { CartHandle } from '../mod/script'
import Player, { POSES } from '../player'
import type { LivingWorld } from '../player/living'
import { BlockType, FLUIDS, FluidKind, NAME_BY_STATE } from '../terrain/blocks'
import { isRail } from '../terrain/rails'
import { isConductor } from '../terrain/redstone'
import { fluidHeight, type MoveInput } from './movement'
import type { Me } from './me'
import { AABB, collides, noCollision, type ShapeFn, type Vec3 } from './physics'
import { raycast } from './raycast'

export interface VehiclesHost {
  world: LivingWorld
  readonly sneaking: boolean
  readonly sleeping: boolean
  /** v48：线那头的人：头朝哪边由他自己转 */
  readonly remote?: boolean
  input(): MoveInput
  reach(): number
  outline(s: number): boolean | number
  /** 炸（TNT 矿车） */
  explode(at: Vec3, power: number, spared?: (x: number, y: number, z: number) => boolean): void
  /** 开箱子被猪灵看见了 */
  annoy(): void
  /** 压碎睡莲：掉东西 */
  crush(x: number, y: number, z: number): void
  say(text: string): void
}

/**
 * 坐车坐船（v25 的矿车，v38 从 Control 里搬出来，加上船）：放下去、右键、坐着跟着走、按键怎么开、下来站哪。
 * 车船自己怎么动在 entity/cart.ts、boat.ts，谁坐着、存档在 entity/fleet.ts
 */
export class Vehicles {
  /** v39：马背上的东西（UI） */
  onOpenHorse: ((h: Ridden) => void) | null = null

  constructor(
    private readonly me: Me,
    private readonly h: VehiclesHost
  ) {}

  /** 坐在哪 */
  riding: Vehicle | null = null
  /** 准星对着的 */
  target: Minecart | Boat | null = null
  /** 打开箱子矿车、漏斗矿车、带箱子的船（UI） */
  onOpen: ((v: Vehicle) => void) | null = null

  /** 正在划船：两只手都占着，打不了也用不了东西（原版 LocalPlayer.isHandsBusy） */
  get rowing(): boolean {
    const b = this.riding
    const o = b instanceof Boat && b.riders[0] === this.me.player ? b.oars : null
    return !!o && (o.left || o.right || o.forward || o.back)
  }

  /** 听我的那一样（v48）：第一个上船的划船；装了鞍的马听骑它的；猪、炽足兽还要看手上拿着什么（v49）。坐在后面、骑着没驯服的马、坐矿车是 null */
  get driving(): Boat | Steed | null {
    const v = this.riding
    if (v?.riders[0] !== this.me.player) return null
    return v instanceof Boat || (isMount(v) && v.heeds(...this.hands)) ? v : null
  }
  /** 坐在开它的那个位子上，不管这会儿听不听我的（v49）：手上换成杆子，下一步它就听了 */
  get wheel(): Boat | Steed | null {
    const v = this.riding
    return v?.riders[0] === this.me.player && (v instanceof Boat || isMount(v)) ? v : null
  }
  /** 两只手上拿着什么（v49：猪要看见胡萝卜钓竿才听话） */
  private get hands(): [string | null, string | null] {
    const { held, inventory } = this.me
    return [held?.item ?? null, inventory.offhand?.item ?? null]
  }
  /** 坐在第几个位子上；没坐着是 -1（v48） */
  get place(): number {
    return this.riding?.riders.indexOf(this.me.player) ?? -1
  }

  // ---------------------------------------------------------------- 给 fleet.ts 的世界

  /** 会挤到车船的自己；死了、睡着了没有 */
  get body(): CartBody | null {
    const p = this.me.player
    return this.me.vitals.dead || this.h.sleeping ? null : { key: p, box: AABB.body(p.pos, p.body.width, p.body.height), pos: p.pos, velocity: p.velocity, rides: false, riding: !!this.riding }
  }

  readonly world = (): RideWorld => {
    const t = this.me.terrain
    return {
      ...this.h.world,
      minY: this.h.world.minY,
      conductor: (x, y, z) => isConductor(t.getBlock(x, y, z) ?? BlockType.air),
      touched: (x, y, z, s) => t.redstone.touched(x, y, z, s),
      hopper: t.hopperWorld,
      explode: (c, power) => {
        // 点着的 TNT 矿车不炸铁轨，也不炸铁轨下面的方块（撞上、摔下来炸的没点着，照炸）
        const track = (x: number, y: number, z: number) => isRail(t.getBlock(x, y, z))
        this.h.explode(c.pos, power, c.fuse >= 0 ? (x, y, z) => track(x, y, z) || track(x, y + 1, z) : undefined)
      },
      broken: (v, item) => {
        const at = { ...v.pos }
        if (item) this.me.drops.push(new ItemEntity({ item: `minecraft:${v.kind}`, count: 1 }, at, { x: Math.random() * 0.2 - 0.1, y: 0.2, z: Math.random() * 0.2 - 0.1 }, 10))
        for (const st of v.items) if (st) this.me.drops.push(...dropContents(at.x, at.y, at.z, st))
        v.items.fill(null)
      },
      crush: (x, y, z) => this.h.crush(x, y, z),
      mayBoard: (b, m) => {
        const s = this.me.scripts
        return !s?.listens('board') || !s.emit('board', { vehicle: { type: `minecraft:${b.kind}`, ...b.pos }, entity: `minecraft:${m.kind}` }).cancelled
      },
      people: (): CartBody[] => (this.body ? [this.body] : []),
      ejectPlayer: () => this.leave()
    }
  }

  // ---------------------------------------------------------------- 放下去

  /** 手上是矿车、对着铁轨：放上去（原版 MinecartItem.useOn） */
  placeCart(x: number, y: number, z: number): boolean {
    const me = this.me
    const kind = me.held?.item.replace('minecraft:', '')
    const s = me.terrain.getBlock(x, y, z)
    if (!kind || !isCartKind(kind) || !isRail(s)) return false
    me.entities.carts.push(cartOnRail(kind, x, y, z, s))
    if (me.mode === 'survival') me.inventory.take(me.slot, 1)
    return true
  }

  /** 手上是船：放在看着的地方，水面也算（原版 BoatItem.use） */
  placeBoat(): boolean {
    const me = this.me
    const kind = me.held?.item.replace('minecraft:', '') ?? ''
    if (!isBoatKind(kind) || me.useDelay > 0) return false
    const p = me.player.pos
    const eye = { x: p.x, y: p.y + me.eye, z: p.z }
    const d = new THREE.Vector3(0, 0, -1).applyQuaternion(me.head.quaternion)
    const t = raycast(eye.x, eye.y, eye.z, d.x, d.y, d.z, this.h.reach(), (x, y, z) => {
      const b = me.terrain.getBlock(x, y, z)
      if (b === null || b === BlockType.air) return false
      const wet = FLUIDS[b].kind === FluidKind.none ? 0 : fluidHeight(this.h.world, x, y, z, FLUIDS[b].kind)
      const solid = /^minecraft:(water|lava)$/.test(NAME_BY_STATE[b]) ? false : this.h.outline(b)
      return solid === true || Math.max(wet, Number(solid))
    })
    if (!t) return false
    // 眼睛就在谁身体里：放不了
    const inside = (b: AABB) => eye.x >= b.minX && eye.x <= b.maxX && eye.y >= b.minY && eye.y <= b.maxY && eye.z >= b.minZ && eye.z <= b.maxZ
    if (me.entities.mobs.some((m) => !m.dead && inside(m.box)) || me.entities.fleet.all.some((v) => v !== this.riding && inside(v.box))) return false
    const b = this.make(kind, eye.x + d.x * t.distance, eye.y + d.y * t.distance, eye.z + d.z * t.distance, 180 - (me.head.rotation.y * 180) / Math.PI)
    if (!noCollision(b.box.deflate(1e-7), this.h.world.shape)) return false
    me.entities.boats.push(b)
    me.useDelay = 4
    if (me.mode === 'survival') me.inventory.take(me.slot, 1)
    return true
  }
  private make(kind: string, x: number, y: number, z: number, yaw: number): Boat {
    const b = new Boat(kind, x, y, z)
    b.yaw = b.prevYaw = Math.fround(yaw)
    return b
  }

  /** /summon、发射器、mod 放一辆；不认识的返回 false */
  spawn(kind: string, x: number, y: number, z: number, yaw = 0): boolean {
    if (isCartKind(kind)) this.me.entities.carts.push(new Minecart(kind, x, y, z))
    else if (isBoatKind(kind)) this.me.entities.boats.push(this.make(kind, x, y, z, yaw))
    else return false
    return true
  }

  // ---------------------------------------------------------------- 右键

  /** 右键：坐上去；箱子、漏斗打开；熔炉矿车加煤、往前推 */
  interact(v: Minecart | Boat): boolean {
    const me = this.me
    const s = me.scripts
    if (s?.listens('useCart') && s.emit('useCart', { cart: { type: `minecraft:${v.kind}`, ...v.pos }, item: me.heldInfo() }).cancelled) return true
    const mount = v instanceof Boat ? v.room : v.kind === 'minecart' && !v.rider
    if (mount && !this.h.sneaking && !this.h.sleeping) {
      this.ride(v)
      return true
    }
    if (v.items.length) {
      this.open(v)
      return true
    }
    if (v instanceof Boat || v.kind !== 'furnace_minecart') return false
    if (/^minecraft:(char)?coal$/.test(me.held?.item ?? '') && v.fuel + 3600 <= 32000) {
      if (me.mode === 'survival') me.inventory.take(me.slot, 1)
      v.fuel += 3600
    }
    const p = me.player.pos
    if (v.fuel > 0) v.push = { x: v.pos.x - p.x, z: v.pos.z - p.z }
    return true
  }
  private open(v: Vehicle): void {
    this.onOpen?.(v)
    if (v.kind !== 'hopper_minecart') this.h.annoy()
  }
  /** 骑上去（v39）；mod 能拦 */
  mount(h: Steed): void {
    const s = this.me.scripts
    if (s?.listens('mount') && s.emit('mount', { entity: `minecraft:${h.kind}`, ...h.pos, tame: !(h instanceof Horse) || h.tamed }).cancelled) return
    this.ride(h)
  }
  /** 打开马背上的东西；没驯服的不给看 */
  openHorse(h: Ridden): boolean {
    if (!h.tamed) return false
    this.onOpenHorse?.(h)
    return true
  }
  /** 坐在带箱子的船里按 E：开的是船上的箱子（原版 HasCustomInventoryScreen）；骑着马开的是马背上的 */
  openOwn(): boolean {
    if (this.riding instanceof Ridden) return this.openHorse(this.riding)
    if (!(this.riding instanceof Boat) || !this.riding.items.length) return false
    this.open(this.riding)
    return true
  }

  // ---------------------------------------------------------------- 坐着

  /** quiet：客人那边自己先坐上去的（v48），说话、摔疼是主人的事 */
  ride(v: Minecart | Boat | Steed, quiet = false): void {
    this.leave()
    const p = this.me.player
    // 玩家坐在动物前面，由他来划；v42：两个人坐一条船，先上来的划
    if (v instanceof Boat) v.riders.splice(v.riders.filter((r) => r instanceof Player).length, 0, p)
    else if (isMount(v)) {
      v.riders.push(p)
      // 摔疼了马，人也疼；骑别的，人按自己从多高掉下来算
      if (!quiet) v.thuds.set(p, (n, far, soft) => void (v instanceof Ridden ? this.me.mode === 'survival' && n > 0 && this.me.vitals.hurt('fall', n) : this.me.vitals.causeFallDamage(far, soft)))
    } else v.rider = p
    this.riding = v
    p.riding = true
    p.flying = false
    p.sprinting = false
    p.pose = 'standing'
    this.turning = 0
    this.sit()
    this.charge = this.pressed = 0
    this.held = this.rushing = false
    if (!quiet) this.h.say(`按左 Shift 键下${v instanceof Boat ? '船' : isMount(v) ? (v instanceof Horse ? '马' : MOB_NAMES[v.kind]) : '车'}`)
  }

  /** 按了 Shift：下来；mod 能拦（v48） */
  getOff(): void {
    const v = this.riding
    const s = this.me.scripts
    if (v && s?.listens('dismount') && s.emit('dismount', { vehicle: { type: `minecraft:${v.kind}`, ...v.pos } }).cancelled) return
    this.leave()
  }

  /** 下来；place 是 false 就留在原地（传送走的） */
  leave(place = true): void {
    const v = this.riding
    if (!v) return
    const p = this.me.player
    this.riding = null
    this.turning = 0
    p.riding = p.afloat = false
    if (v instanceof Minecart) v.steer = null
    else if (v instanceof Boat) {
      v.oars = null
      v.rowing[0] = v.rowing[1] = false
    } else if (isMount(v)) v.thuds.delete(p)
    v.drop(p)
    p.velocity = { x: 0, y: 0, z: 0 }
    if (!place) return
    if (v.removed) p.pos = { ...p.pos, y: Math.max(p.pos.y, v.pos.y) }
    else p.pos = leaveSpot(this.h.world, v, p.body.width, [POSES.standing.height, POSES.crouching.height], this.facing).at
    const shape = this.h.world.shape
    const bare: ShapeFn = (x, y, z) => shape(x, y, z)
    if (collides(p.pos, POSES.standing.width, POSES.standing.height, bare)) p.pose = 'crouching'
  }

  /** 原版的 yRot：0 朝南，顺时针 */
  private get facing(): number {
    return 180 - (this.me.head.rotation.y * 180) / Math.PI
  }

  private get tilt(): number {
    return (-this.me.head.rotation.x * 180) / Math.PI
  }

  /** 甩一下手上的杆子（v49）：骑着的猪、炽足兽跑快一阵 */
  flick(): boolean {
    const { me } = this
    const got = me.held && flick(this.riding, me.held, (n) => Math.floor(Math.random() * n), me.mode === 'survival')
    if (!got) return false
    me.inventory.slots[me.slot] = got
    return true
  }

  /** 跟着走（车船动完以后） */
  sit(): void {
    const v = this.riding
    if (!v) return
    const p = this.me.player
    // 马在深水里驮不住人
    if (v.removed || !v.riders.includes(p) || this.me.vitals.dead || (isMount(v) && p.eyeInWater)) return this.leave()
    p.pos = v.seat(sitting('player'), p)
    p.velocity = { x: 0, y: 0, z: 0 }
    p.afloat = v instanceof Boat && !v.under
    if (v instanceof Boat && !this.h.remote) this.swing(v.spin)
  }
  /** 船转了这么多：下一刻里慢慢把头也转过去；上一刻没转完的这就转完 */
  swing(deg: number): void {
    this.look(this.turning)
    this.turning = deg
  }

  /** 船转了多少还没转给头：两个 tick 之间一点一点转，画面不会一顿一顿 */
  turning = 0
  frame(dt: number): void {
    const v = this.riding
    if (!(v instanceof Boat)) return
    const part = this.turning * Math.min(1, dt / 0.05)
    this.turning -= part
    this.look(part)
    this.me.head.rotation.y = ((180 - clampTurn(this.facing, v.yaw)) * Math.PI) / 180
  }
  private look(deg: number): void {
    if (deg) this.me.head.rotation.y -= (deg * Math.PI) / 180
  }

  /** 方向键：停着的矿车慢慢推起来；船按左右转、按前后划 */
  steer(keys: MoveInput = this.h.input()): void {
    const v = this.riding
    if (!v) return
    if (v instanceof Ridden) return v.riders[0] === this.me.player ? this.rein(v, keys) : void (this.charge = 0)
    if (isMount(v)) return void (v.reins = v.riders[0] === this.me.player && v.heeds(...this.hands) ? { left: 0, forward: 1, yaw: this.facing, pitch: this.tilt } : null)
    const { forward: f, left: l, yaw } = keys
    if (v instanceof Boat) {
      if (v.riders[0] === this.me.player) v.oars = { left: l > 0, right: l < 0, forward: f > 0, back: f < 0 }
    } else if (v instanceof Minecart) {
      const n = Math.max(1, Math.hypot(f, l))
      v.steer = f || l ? { x: (-Math.sin(yaw) * f - Math.cos(yaw) * l) / n, z: (-Math.cos(yaw) * f + Math.sin(yaw) * l) / n } : null
    }
  }

  /** 马的跳跃条：按了多少 tick（松开以后歇 10 tick）、攒了多少（0..1） */
  pressed = 0
  held = false
  charge = 0
  /** 骑着马、装了鞍：能跳 */
  get jumper(): Ridden | null {
    const h = this.driving
    return h instanceof Ridden && h.springy ? h : null
  }
  /** 按住空格攒力气，松开才跳（原版 LocalPlayer.aiStep）：攒到 10 tick 最满，再按下去反而少 */
  private rein(h: Ridden, keys: MoveInput): void {
    const { forward, left, jump } = keys
    h.reins = { left: Math.fround(left * Math.fround(0.98)), forward: Math.fround(forward * Math.fround(0.98)), yaw: this.facing, pitch: this.tilt, sprint: this.rush(h, keys) }
    if (!h.springy || h.cooling) {
      this.charge = 0
      this.held = jump
      return
    }
    if (this.pressed < 0 && ++this.pressed === 0) this.charge = 0
    if (this.held && !jump) {
      this.pressed = -10
      h.jump(Math.floor(this.charge * 100))
      h.jumped()
    } else if (!this.held && jump) this.pressed = this.charge = 0
    else if (this.held) {
      this.pressed++
      this.charge = this.pressed < 10 ? this.pressed * 0.1 : 0.8 + (2 / (this.pressed - 9)) * 0.1
    }
    this.held = jump
  }

  /** 正骑着它跑（v50）：骆驼能跟着疾跑快一点 */
  rushing = false
  private rush(h: Ridden, { forward, sprint, usingItem, canSprint = true }: MoveInput): boolean {
    this.rushing = h instanceof Camel && h.heeds() && canSprint && (this.rushing ? forward > 1e-5 : !!sprint && forward >= 0.8 && !usingItem)
    return (this.me.player.sprinting = this.rushing)
  }

  /** 读档：存的时候坐着，等车船加载好了坐回去 */
  rideBack = 0
  sitBack(): void {
    if (this.rideBack <= 0) return
    this.rideBack--
    if (this.riding) return
    const p = this.me.player.pos
    const d = (v: Vehicle) => (v.pos.x - p.x) ** 2 + (v.pos.y - p.y) ** 2 + (v.pos.z - p.z) ** 2
    const steeds = this.me.entities.mobs.filter((m): m is Steed => isMount(m) && (m instanceof Ridden ? m.tamed : !!m.saddle) && !m.dead && !m.isBaby && m.riders.length < m.seats)
    const near = [...this.me.entities.fleet.all, ...steeds]
      .filter((v) => (isMount(v) || (v instanceof Boat ? v.riders.length < v.seats : v.kind === 'minecart' && !v.rider)) && d(v) < 4)
      .sort((a, b) => d(a) - d(b))[0]
    if (!near) return
    this.rideBack = 0
    this.ride(near)
  }

  // ---------------------------------------------------------------- 打、射、炸

  /** 箭、雪球能砸到的 */
  targets(): ArrowTarget[] {
    const e = this.me.entities
    return e.fleet.all
      .filter((v) => !v.removed && !v.riders.some((r) => r instanceof Player)) // 有人坐着的射不中
      .map((v) => {
        const b = v.box
        return {
          pos: v.pos,
          width: b.maxX - b.minX,
          height: b.maxY - b.minY,
          kind: v.kind,
          hurtByArrow: (d: number, a: Arrow) => {
            const { x, y, z } = a.velocity
            e.hurtCart(v, d, a.burning ? { ignites: true, blast: x * x + y * y + z * z } : {})
            return true
          },
          // 火焰弹烧，大火球 6 点（v30），别的只是晃一下
          hurtByThrown: (t: ThrownItem) => e.hurtCart(v, t.kind === 'small_fireball' ? 5 : t.kind === 'fireball' ? 6 : 0, { ignites: t.isFire })
        }
      })
  }

  /** 炸到了：碎掉、推开；TNT 矿车会被引着 */
  blast(center: Vec3, r: number): void {
    const e = this.me.entities
    for (const v of e.fleet.all) {
      const b = v.box
      const height = b.maxY - b.minY
      const h = v.removed ? null : explosionHit(this.h.world.shape, center, r, v.pos, v.pos.y + height * 0.85, b.maxX - b.minX, height)
      if (!h) continue
      e.hurtCart(v, h.damage, { ignites: true })
      v.velocity.x += h.push.x
      v.velocity.y += h.push.y
      v.velocity.z += h.push.z
    }
  }
  /** 被雷劈 */
  struck(box: AABB): void {
    for (const v of this.me.entities.fleet.all) if (box.intersects(v.box)) this.me.entities.hurtCart(v, 5)
  }

  // ---------------------------------------------------------------- 给 mod 脚本的

  handle(v: Vehicle): CartHandle {
    const riders = () => v.riders.map((r) => (r instanceof Mob ? `minecraft:${r.kind}` : 'minecraft:player'))
    return Object.freeze({
      type: `minecraft:${v.kind}`,
      get x() {
        return v.pos.x
      },
      get y() {
        return v.pos.y
      },
      get z() {
        return v.pos.z
      },
      get vx() {
        return v.velocity.x
      },
      get vy() {
        return v.velocity.y
      },
      get vz() {
        return v.velocity.z
      },
      get rider() {
        return riders()[0] ?? null
      },
      get riders() {
        return riders()
      },
      get removed() {
        return v.removed
      },
      setVelocity: (x: number, y: number, z: number) => {
        if ([x, y, z].every(Number.isFinite)) Object.assign(v.velocity, { x, y, z }) // v48：马的速度在身子上，不能整个换掉
      },
      eject: () => {
        for (const who of [...v.riders]) if (who === this.me.player) this.leave()
          else v.drop(who)
      }
    })
  }
}
