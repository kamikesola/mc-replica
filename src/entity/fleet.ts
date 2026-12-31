import { AABB, collides, type ShapeFn, type Vec3 } from '../control/physics'
import { FLUIDS, FluidKind } from '../terrain/blocks'
import { cos, sin } from '../terrain/worldgen/math/Mth'
import type { MoverWorld } from './move'
import { Boat, BOAT_SIZE, isBoatKind, type BoatSave, type BoatWorld } from './boat'
import { dismountSpot, floorHeight, isCartKind, Minecart, type CartBody, type CartSave, type CartWorld } from './cart'
import { loadMob } from './bestiary'
import { rayBox } from './clip'
import { Ridden } from './ridden'
import { Mob } from './mob'
import { isMount, type Steed } from './mount'
import { Strider } from './strider'
import type { TridentSave } from './trident'
import { sitting, type Vehicle } from './vehicle'

/** 跟着区块存的：矿车、船，和插在地里的三叉戟（v38） */
export type RideSave = CartSave | BoatSave | TridentSave

/** 矿车、船看到的世界；玩家也在 bodies 里，生物这里自己加 */
export interface RideWorld extends Omit<CartWorld, 'carts' | 'bodies' | 'eject' | 'changed'> {
  /** 会挤到车船的人（v42：可能好几个） */
  people(): CartBody[]
  /** 把坐在 v 上的 who 这个人请下去 */
  ejectPlayer(v: Vehicle, who: object): void
  /** 碎了：掉东西 */
  broken(v: Vehicle, item: boolean): void
  /** 船压碎了睡莲 */
  crush?(x: number, y: number, z: number): void
  /** 船要捎上这只生物；返回 false 就不捎（mod 拦下了） */
  mayBoard?(b: Boat, m: Mob): boolean
}

interface Host {
  world(): RideWorld | undefined
  ready(cx: number, cz: number): boolean
  /** v48：有人开着的听他的 */
  helm(b: Boat, tick: () => void): void
  loaded(cx: number, cz: number): boolean
  readonly mobs: Mob[]
  add(m: Mob): void
  remove(m: Mob): void
  touch(key: string): void
  /** 存着的三叉戟放回来 */
  trident(s: TridentSave): void
}

const chunkKey = (p: Vec3) => `${Math.floor(p.x / 16)},${Math.floor(p.z / 16)}`
const keyXZ = (k: string) => k.split(',').map(Number) as [number, number]
/** 船里不收的（原版 AbstractBoat.tick：水里的动物、嘎枝） */
const SWIMMER = /^(squid|glow_squid|cod|salmon|pufferfish|tropical_fish|dolphin|tadpole|creaking)$/

/**
 * 所有能坐的东西（v38 从 EntityManager 里搬出来，那时只有矿车）：每 tick、谁坐在哪、按区块存取、打坏、准星对着哪一个。
 * 坐着的生物跟着车船存，不单独存
 */
export class Fleet {
  carts: Minecart[] = []
  boats: Boat[] = []
  private stored = new Map<string, RideSave[]>()

  constructor(private readonly host: Host) {}

  get all(): (Minecart | Boat)[] {
    return [...this.carts, ...this.boats]
  }

  load(saved?: Map<string, RideSave[]>): void {
    this.carts = []
    this.boats = []
    this.stored = new Map(saved)
  }

  // ---------------------------------------------------------------- 存取

  /** 区块回来了：把车船（和坐在上面的）放回去 */
  restore(): void {
    for (const [key, list] of this.stored) {
      const [cx, cz] = keyXZ(key)
      if (!this.host.ready(cx, cz)) continue
      this.stored.delete(key)
      for (const s of list) this.revive(s)
    }
  }
  private revive(s: RideSave): void {
    if (s.kind === 'trident') return this.host.trident(s as TridentSave)
    const seat = (m: ReturnType<typeof loadMob>, v: Minecart | Boat) => {
      this.host.add(m)
      m.riding = v
      return m
    }
    if (isCartKind(s.kind)) {
      const c = Minecart.load(s as CartSave)
      this.carts.push(c)
      const r = (s as CartSave).rider
      if (r) c.rider = seat(loadMob(r), c)
    } else if (isBoatKind(s.kind)) {
      const b = Boat.load(s as BoatSave)
      this.boats.push(b)
      for (const r of (s as BoatSave).riders ?? []) b.riders.push(seat(loadMob(r), b))
    }
  }
  private json(v: Minecart | Boat): RideSave {
    const on = this.mobsOn(v).filter((m) => !m.dead).map((m) => m.toJSON())
    if (!on.length) return v.toJSON()
    return v instanceof Boat ? { ...v.toJSON(), riders: on } : { ...v.toJSON(), rider: on[0] }
  }
  /** 一个区块里的 */
  save(key: string): RideSave[] {
    return [...(this.stored.get(key) ?? []), ...this.all.filter((v) => !v.removed && chunkKey(v.pos) === key).map((v) => this.json(v))]
  }

  /** 坐在上面的生物（不算玩家） */
  mobsOn(v: Vehicle): Mob[] {
    return v.riders.filter((r): r is Mob => r instanceof Mob)
  }

  // ---------------------------------------------------------------- 每 tick

  tick(): void {
    const env = this.host.world()
    if (!env) return
    if (!(this.carts.length || this.boats.length)) return this.seat(env)
    const w = this.cartWorld(env)
    const bw = this.boatWorld(env, w)
    // 生物、玩家挤到车船（原版 LivingEntity.pushEntities）；谁动谁推，所以在车船走之前
    for (const v of this.all) {
      const box = v.box
      for (const b of [...env.people(), ...this.mobBodies(box)]) {
        if (!b.box.intersects(box) || v.riders.includes(b.key)) continue
        if (v instanceof Boat) v.pushBy(b)
        else v.pushAway(b)
      }
    }
    this.carts = this.advance(this.carts, (c) => c.tick(w), () => this.carts)
    this.boats = this.advance(this.boats, (b) => this.host.helm(b, () => b.tick({ ...bw, boats: this.boats })), () => this.boats)
    this.seat(env)
  }
  private boatWorld(env: RideWorld, w: CartWorld) {
    return {
      ...env,
      bodies: w.bodies,
      others: (r: AABB) => this.carts.filter((c) => !c.removed && c.box.intersects(r)).map((c) => c.box),
      eject: (b: Boat) => {
        for (const who of [...b.riders]) this.eject(b, who, env)
      },
      board: (b: Boat, who: object) => who instanceof Mob && !who.aloof && !SWIMMER.test(who.kind) && (env.mayBoard?.(b, who) ?? true)
    }
  }
  /** v48：只有这条船动一下；view：它看到的世界换一换（net/drive.ts） */
  stroke(b: Boat, view = (w: BoatWorld): BoatWorld => w): void {
    const env = this.host.world()
    const [cx, cz] = keyXZ(chunkKey(b.pos))
    if (env && !b.removed && this.host.ready(cx, cz)) b.tick(view({ ...this.boatWorld(env, this.cartWorld(env)), boats: this.boats }))
  }

  private advance<T extends Minecart | Boat>(list: T[], tick: (v: T) => void, now: () => T[]): T[] {
    const alive: T[] = []
    for (const v of [...list]) {
      const key = chunkKey(v.pos)
      const [cx, cz] = keyXZ(key)
      const mobs = this.mobsOn(v)
      if (!this.host.loaded(cx, cz) && mobs.length === v.riders.length) {
        // 区块卸载了：连坐着的一起存起来（玩家坐着的不会走到没加载的地方）
        this.stored.set(key, [...(this.stored.get(key) ?? []), this.json(v)])
        this.host.touch(key)
        for (const m of mobs) this.host.remove(m)
        v.removed = true
        continue
      }
      if (this.host.ready(cx, cz) && !v.removed) tick(v)
      this.host.touch(key)
      this.host.touch(chunkKey(v.pos))
      if (!v.removed) alive.push(v)
    }
    // 走的时候可能又放了新的（发射器、mod）
    return [...alive, ...now().filter((v) => !v.removed && !alive.includes(v))]
  }

  /** 坐着的跟着走；车船没了、人没了就分开 */
  private seat(env: RideWorld): void {
    for (const v of [...this.all, ...this.host.mobs.filter(isMount)])
      for (const m of this.mobsOn(v)) {
        if (m.dead || m.removed || (m.riding && m.riding !== v)) v.drop(m)
        else if (m.riding !== v) {
          m.riding = v
          if (v instanceof Boat) m.yaw = v.yaw
        }
      }
    for (const m of [...this.host.mobs]) {
      const v = m.riding
      if (!v) continue
      if (v.removed || !v.riders.includes(m)) {
        this.leave(m, v, env)
        continue
      }
      const sink = sitting(m.kind, m.scale)
      m.body.pos = v instanceof Boat ? v.seat(sink, m, m.loves) : v.seat(sink, m)
      m.body.velocity = { x: 0, y: 0, z: 0 }
      m.vitals.fallDistance = 0
      m.body.afloat = v instanceof Boat && !v.under
      if (v instanceof Mob) m.yaw = v.yaw // v49：身子跟着底下那只
      if (v instanceof Boat) {
        // 船转弯带着人转（原版 positionRider、clampRotation）；两只动物坐满了是侧着坐的
        const turn = v.spin
        const side = m.loves && v.riders.length === v.seats && v.seats > 1 ? (v.riders.indexOf(m) % 2 ? 270 : 90) : 0
        m.yaw = side ? v.yaw + side : clampTurn(m.yaw + turn, v.yaw)
        m.headYaw += turn
      }
    }
  }

  /** 被人牵走了：从坐着的东西上下来（v51） */
  unseat(m: Mob): void {
    const env = this.host.world()
    if (m.riding && env) this.leave(m, m.riding, env)
  }
  private eject(v: Vehicle, who: object, env: RideWorld): void {
    if (who instanceof Mob) this.leave(who, v, env)
    else env.ejectPlayer(v, who)
  }
  private leave(m: Mob, v: Vehicle, w: MoverWorld): void {
    v.drop(m)
    m.riding = null
    m.body.afloat = false
    m.boardingCooldown = 60
    const b = m.body.body
    if (!m.dead) m.body.pos = v.removed ? { ...m.pos, y: Math.max(m.pos.y, v.pos.y) } : leaveSpot(w, v, b.width, [b.height], m.yaw).at
  }

  private *mobBodies(region: AABB): Iterable<CartBody> {
    for (const m of this.host.mobs) {
      if (m.dead) continue
      const box = AABB.body(m.pos, m.body.body.width, m.body.body.height)
      if (box.intersects(region)) yield { key: m, box, pos: m.pos, velocity: m.body.velocity, rides: !m.aloof, riding: !!m.riding, tired: m.boardingCooldown > 0 }
    }
  }
  private cartWorld(env: RideWorld): CartWorld {
    return {
      ...env,
      carts: this.carts,
      bodies: (region) => {
        return [...env.people().filter((p) => p.box.intersects(region)), ...this.mobBodies(region)]
      },
      eject: (c, who) => this.eject(c, who, env)
    }
  }

  // ---------------------------------------------------------------- 打、对着

  /** 打、炸、射 */
  hurt(v: Minecart | Boat, amount: number, by: { creative?: boolean; ignites?: boolean; blast?: number } = {}): void {
    const env = this.host.world()
    if (!env) return
    if (v instanceof Boat) v.hurt(env, amount, by)
    else if (by.blast !== undefined && v.kind === 'tnt_minecart') v.detonate(this.cartWorld(env), by.blast)
    else v.hurt(this.cartWorld(env), amount, by)
    if (!v.removed) return
    if (v instanceof Boat) this.boats = this.boats.filter((o) => o !== v)
    else this.carts = this.carts.filter((o) => o !== v)
    this.host.touch(chunkKey(v.pos))
    this.seat(env)
  }

  /** 准星对着的；except 坐着的那一个点不到 */
  pick(eye: Vec3, dir: Vec3, maxDist: number, except: object | null = null): { what: Minecart | Boat; dist: number } | null {
    let best: { what: Minecart | Boat; dist: number } | null = null
    for (const v of this.all) {
      if (v.removed || (except && v.riders.includes(except))) continue
      const t = rayBox(eye, dir, v.box)
      if (t !== null && t <= maxDist && (!best || t < best.dist)) best = { what: v, dist: t }
    }
    return best
  }

  /** 船是硬的：人、生物、掉落物都会被它挡住，也能站在上面（原版 canBeCollidedWith） */
  solids(region: AABB): AABB[] {
    return this.boats.filter((b) => !b.removed && b.box.intersects(region)).map((b) => b.box)
  }
}

const f32 = Math.fround
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180
/** 坐在船里，脸最多偏到船头的 105° */
export const clampTurn = (yaw: number, boat: number): number => {
  const off = wrap(yaw - boat)
  return yaw + Math.min(Math.max(off, -105), 105) - off
}

/** 下来站哪：矿车看铁轨两边，船看脸朝着哪边。height：站着、蹲着，哪一种放得下 */
export function leaveSpot(w: MoverWorld, v: Vehicle, width: number, heights: number[], yaw: number): { at: Vec3; height: number } {
  if (v instanceof Boat) return boatExit(w, v, width, heights, yaw)
  if (v instanceof Ridden) return horseExit(w, v, width, heights)
  if (v instanceof Strider) return striderExit(w, v, width, heights, yaw)
  if (isMount(v)) return pigExit(w, v, width, heights)
  return { at: dismountSpot(w, v as Minecart, width, heights), height: heights[0] }
}

/** 下猪（v49，原版 Pig.getDismountLocationForPassenger）：右手边、左手边，再斜着，最后前后，只看同一层；不行就站在它背上 */
function pigExit(w: MoverWorld, m: Steed, width: number, heights: number[]): { at: Vec3; height: number } {
  const [x, y, z] = [Math.floor(m.pos.x), Math.floor(m.pos.y), Math.floor(m.pos.z)]
  for (const height of [...heights, 0.6])
    for (const [dx, dz] of around(m.yaw)) {
      const at = foothold(w, x + dx, y, z + dz)
      if (at && !collides(at, height === 0.6 ? 0.6 : width, height, bareOf(w))) return { at, height }
    }
  return { at: { x: m.pos.x, y: m.box.maxY, z: m.pos.z }, height: heights[0] }
}
/** 下炽足兽（v49）：脸朝着的那一边、左右偏一点、再偏一点，从它头顶那一层往下找；不站到岩浆里 */
function striderExit(w: MoverWorld, m: Strider, width: number, heights: number[], yaw: number): { at: Vec3; height: number } {
  const { minY, maxY } = m.box
  const reach = (m.body.body.width + width + 1e-5) / 2
  const cells = new Map<string, [number, number, number]>()
  for (const turn of [0, -22.5, 22.5, -45, 45]) {
    const a = f32(f32(yaw + turn) * f32(Math.PI / 180))
    const [f, g] = [-sin(a), cos(a)]
    const k = Math.max(Math.abs(f), Math.abs(g))
    let y = Math.floor(maxY)
    for (let d = maxY; d > minY - 0.5; d--, y--) {
      const c: [number, number, number] = [Math.floor(m.pos.x + (f * reach) / k), y, Math.floor(m.pos.z + (g * reach) / k)]
      if (!cells.has(c.join())) cells.set(c.join(), c)
    }
  }
  for (const c of cells.values()) {
    if (FLUIDS[w.block(...c)].kind === FluidKind.lava) continue
    const at = foothold(w, ...c)
    if (at) for (const height of [...heights, 0.6]) if (!collides(at, height === 0.6 ? 0.6 : width, height, bareOf(w))) return { at, height }
  }
  return { at: { x: m.pos.x, y: maxY, z: m.pos.z }, height: heights[0] }
}
const bareOf = (w: MoverWorld): ShapeFn => (x, y, z) => w.shape(x, y, z)
/** 这一格里站得住的话，脚在哪 */
function foothold(w: MoverWorld, x: number, y: number, z: number): Vec3 | null {
  const h = floorHeight(w, x, y, z)
  return h === -Infinity || h >= 1 ? null : { x: x + 0.5, y: y + h, z: z + 0.5 }
}
/** 朝着 yaw 的时候身边的八格，先试哪边（原版 DismountHelper.offsetsForDirection） */
function around(yaw: number): [number, number][] {
  const flat: [number, number][] = [[0, 1], [-1, 0], [0, -1], [1, 0]]
  const d = Math.floor(yaw / 90 + 0.5) & 3
  const [ahead, right, back, left] = [0, 1, 2, 3].map((i) => flat[(d + i) & 3])
  const add = (a: [number, number], b: [number, number]): [number, number] => [a[0] + b[0], a[1] + b[1]]
  return [right, left, add(back, right), add(back, left), add(ahead, right), add(ahead, left), back, ahead]
}

/**
 * 下马（v39，原版 AbstractHorse.getDismountLocationForPassenger）：先试马的右边，再试左边；从马脚那一层往上找站得住的，
 * 最多高过马背 0.75 格。站着、蹲着、趴着有一种放得下就行；都不行就站在马的位置上
 */
function horseExit(w: MoverWorld, h: Ridden, width: number, heights: number[]): { at: Vec3; height: number } {
  const bare: ShapeFn = (x, y, z) => w.shape(x, y, z)
  const reach = (h.body.body.width + width + 1e-5) / 2
  for (const side of [90, -90]) {
    const a = f32(f32(h.yaw + side) * f32(Math.PI / 180))
    const [f, g] = [-sin(a), cos(a)]
    const m = Math.max(Math.abs(f), Math.abs(g))
    const [x, z] = [h.pos.x + (f * reach) / m, h.pos.z + (g * reach) / m]
    const top = h.box.maxY + 0.75
    for (const height of [...heights, 0.6])
      for (let j = Math.floor(h.pos.y); j < top; j++) {
        const y = j + floorHeight(w, Math.floor(x), j, Math.floor(z))
        if (y > top) break
        if (y === -Infinity || y - j >= 1) continue
        const at = { x, y, z }
        if (!collides(at, height === 0.6 ? 0.6 : width, height, bare)) return { at, height }
      }
  }
  return { at: { ...h.pos }, height: heights[0] }
}

/**
 * 下船（原版 AbstractBoat.getDismountLocationForPassenger）：脸朝着的那一边、刚好出了船的地方；
 * 船面那一层、再低一层，站得住、身体放得下就行。下面是水，或者都不行，就站在船上
 */
function boatExit(w: MoverWorld, b: Boat, width: number, heights: number[], yaw: number): { at: Vec3; height: number } {
  const a = Math.fround(yaw * Math.fround(Math.PI / 180))
  const d = (BOAT_SIZE.width * Math.SQRT2 + width + 1e-5) / 2
  const [f, g] = [-sin(a), cos(a)]
  const m = Math.max(Math.abs(f), Math.abs(g))
  const [x, z] = [b.pos.x + (f * d) / m, b.pos.z + (g * d) / m]
  const [i, j, k] = [Math.floor(x), Math.floor(b.box.maxY), Math.floor(z)]
  if (FLUIDS[w.block(i, j - 1, k)].kind !== FluidKind.water) {
    const bare: ShapeFn = (x, y, z) => w.shape(x, y, z) // 只看方块
    const spots: Vec3[] = []
    for (const y of [j, j - 1]) {
      const h = floorHeight(w, i, y, k)
      if (h < 1 && h !== -Infinity) spots.push({ x, y: y + h, z })
    }
    for (const height of heights) for (const at of spots) if (!collides(at, width, height, bare)) return { at, height }
  }
  return { at: { x: b.pos.x, y: b.box.maxY, z: b.pos.z }, height: heights[0] }
}
