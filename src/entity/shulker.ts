import { wobble } from '../sound/bus'
import type { MoveInput } from '../control/movement'
import { AABB, noCollision, type ShapeFn, type Vec3 } from '../control/physics'
import { BlockType } from '../terrain/blocks'
import { isMovingState } from '../terrain/piston'
import { sin } from '../terrain/worldgen/math/Mth'
import { DIR_VEC, opposite, type Dir } from '../terrain/placement'
import { boxContains, clipBlocks, segmentBox } from './clip'
import type { HurtBy, Mob, MobPlayer, MobSave, MobWorld } from './mob'
import { approachDeg } from './mob'
import { mobTarget, Monster, type HostileWorld } from './monster'
import { ThrownItem, type ThrownTarget, type ThrownWorld } from './thrown'
import type { MonsterKind } from './types'

/**
 * 潜影贝和它的导弹（v36，原版 Shulker、ShulkerBullet，1.21.4）。
 *
 * 潜影贝：一直贴着一面墙（地板、天花板、四面都行），不会走。贴不住了就在 ±8 格里试 5 次，找一格能贴的传送过去，找不到就待在原地。
 *   壳开多大（peek 0..100）：没事的时候偶尔开一条缝（30），看见人全开（100），壳每 tick 只动 5%，
 *   开着的时候碰撞箱跟着长，会把挡在前面的东西推开。它自己像方块一样挡路，能站在上面。
 *   关着的时候：护甲 +20，箭直接弹开。
 *   血不到一半，挨一下有 1/4 的概率传送走；被导弹打中（自己人打的也算）、壳开着、传送成功了，原地会多出一只——附近越多越难。
 *   开火：20 格以内，开始瞄准后 20 tick 第一颗，以后每 20..110 tick 一颗（10 的倍数）。
 *
 * 导弹：只沿着六个方向走，每走 10..50 步、前面有挡着的、和目标对齐了，就重新挑一个方向。所以能绕过墙，看上去是一拐一拐的。
 *   打中 4 点伤害 + 飘浮 10 秒。打它一下、射它一箭就碎。
 *
 * 和原版对过：tests/fixtures/city36.json 的 stick、lid、fire、bullet。
 */

const f32 = Math.fround
/** 壳抬起来多高（0..1），open 是开了多少（0..1） */
export const lidHeight = (open: number): number => f32(0.5 - f32(sin(f32(f32(0.5 + open) * f32(Math.PI))) * 0.5))

/** 贴着 face 那面、壳从 b 抬到 a 高占的地方（原版 getProgressDeltaAabb）；at 是脚下的中心 */
export function shellBox(face: Dir, a: number, b: number, at: Vec3): AABB {
  const [dx, dy, dz] = DIR_VEC[opposite(face)]
  const hi = Math.max(a, b)
  const lo = 1 + Math.min(a, b)
  const grown = new AABB(-0.5, 0, -0.5, 0.5, 1, 0.5).expandTowards(dx * hi, dy * hi, dz * hi)
  const cut = (min: number, max: number, d: number): [number, number] => (d > 0 ? [min + d * lo, max] : d < 0 ? [min, max + d * lo] : [min, max])
  // 原版 contract(-d × lo)：从朝墙那头切掉
  const [x0, x1] = cut(grown.minX, grown.maxX, dx)
  const [y0, y1] = cut(grown.minY, grown.maxY, dy)
  const [z0, z1] = cut(grown.minZ, grown.maxZ, dz)
  return new AABB(x0 + at.x, y0 + at.y, z0 + at.z, x1 + at.x, y1 + at.y, z1 + at.z)
}

/** 这些碰撞箱把朝 d 的那一面盖满了吗（原版 Block.isFaceFull；拼起来盖满也算） */
export function faceFull(boxes: readonly AABB[], d: Dir): boolean {
  const axis = d < 2 ? 1 : d < 4 ? 2 : 0
  const far = d % 2 === 1
  const [u, v] = axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1]
  const on = boxes.filter((b) => (far ? b.max(axis) >= 1 - 1e-7 : b.min(axis) <= 1e-7))
  if (on.some((b) => b.min(u as 0) <= 0 && b.max(u as 0) >= 1 && b.min(v as 0) <= 0 && b.max(v as 0) >= 1)) return true
  if (on.length < 2) return false
  // 按边切成格子，每一格都要有人盖着
  const cuts = (k: number) => [...new Set([0, 1, ...on.flatMap((b) => [b.min(k as 0), b.max(k as 0)])].filter((c) => c >= 0 && c <= 1))].sort((p, q) => p - q)
  const [us, vs] = [cuts(u), cuts(v)]
  for (let i = 0; i + 1 < us.length; i++)
    for (let j = 0; j + 1 < vs.length; j++) {
      const [a, b] = [(us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2]
      if (!on.some((q) => q.min(u as 0) <= a && q.max(u as 0) >= a && q.min(v as 0) <= b && q.max(v as 0) >= b)) return false
    }
  return true
}

export class Shulker extends Monster {
  /** 贴着哪一面 */
  face: Dir = 0
  /** 想开多大：0..100 */
  peek = 0
  /** 真的开了多大：0..1 */
  open = 0
  prevOpen = 0
  /** 16 是没染色 */
  override color = 16
  /** 传送的时候从哪来：画的时候 6 tick 滑过去 */
  slide: { from: Vec3; left: number } | null = null
  /** 还要多少 tick 开火；null：没在瞄准 */
  private nextShot: number | null = null
  private peeking = 0
  private staring = 0
  private spot: Vec3

  constructor(kind: MonsterKind, x: number, y: number, z: number, yaw = 0) {
    super(kind, x, y, z, yaw)
    this.body.drifting = true
    this.body.fixedBody!.eye = 0.5
    this.spot = this.snap(x, y, z)
  }

  override get persistent(): boolean {
    return true
  }
  override get peaceable(): boolean {
    return true
  }
  /** v37：关着的时候不出声 */
  override get mood(): string | null {
    return this.closed ? null : 'shulker.ambient'
  }
  get closed(): boolean {
    return this.peek === 0
  }
  /** 占的地方：跟着壳长 */
  get box(): AABB {
    return shellBox(this.face, -1, lidHeight(this.open), this.pos)
  }

  private snap(x: number, y: number, z: number): Vec3 {
    const at = { x: Math.floor(x) + 0.5, y: Math.floor(y + 0.5), z: Math.floor(z) + 0.5 }
    this.body.pos = { ...at }
    this.body.prevPos = { ...at }
    return at
  }

  setPeek(n: number): void {
    if (this.peek !== n) this.noise.at(n === 0 ? 'shulker.close' : 'shulker.open', 1) // v37
    this.peek = n
    this.vitals.armor = this.closed ? 20 : 0 // 关着的时候（原版 setRawPeekAmount 的 COVERED_ARMOR_MODIFIER）
  }

  // ---------------------------------------------------------------- 贴墙、传送

  /** 这一格贴得住哪一面（原版 findAttachableSurface），都不行是 null */
  surface(w: Pick<MobWorld, 'shape' | 'block'>, x: number, y: number, z: number): Dir | null {
    for (let d = 0 as Dir; d < 6; d++) if (this.canStay(w, x, y, z, d as Dir)) return d as Dir
    return null
  }
  canStay(w: Pick<MobWorld, 'shape' | 'block'>, x: number, y: number, z: number, d: Dir): boolean {
    const own = this.spot
    const s = w.block(x, y, z)
    // 自己这一格正被活塞推着的方块占着：先等等
    if (s !== BlockType.air && !(isMovingState(s) && Math.floor(own.x) === x && own.y === y && Math.floor(own.z) === z)) return false
    const [dx, dy, dz] = DIR_VEC[d]
    if (!faceFull(w.shape(x + dx, y + dy, z + dz), opposite(d))) return false
    // 全开也要放得下
    return this.free(w.shape, shellBox(d, -1, 1, { x: x + 0.5, y, z: z + 0.5 }))
  }
  /** 没有方块、没有别的潜影贝 */
  private free(shape: ShapeFn, box: AABB): boolean {
    const b = box.deflate(1e-6)
    const others = shape.solids
    if (!others) return noCollision(b, shape)
    const mine = this.box
    const blocks: ShapeFn = Object.assign((x: number, y: number, z: number) => shape(x, y, z), { reach: shape.reach })
    return noCollision(b, blocks) && !others(b).some((o) => o.intersects(b) && !same(o, mine))
  }

  /** 传送到附近（原版 teleportSomewhere）：5 次都不行返回 false */
  teleportAway(w: MobWorld, random: (n: number) => number = (n) => Math.floor(w.random() * n)): boolean {
    if (this.dead || this.riding) return false
    const [ox, oy, oz] = [Math.floor(this.spot.x), this.spot.y, Math.floor(this.spot.z)]
    for (let i = 0; i < 5; i++) {
      const [x, y, z] = [ox + random(17) - 8, oy + random(17) - 8, oz + random(17) - 8]
      if (y <= w.minY || w.block(x, y, z) !== BlockType.air || !this.free(w.shape, new AABB(x, y, z, x + 1, y + 1, z + 1))) continue
      const d = this.surface(w, x, y, z)
      if (d === null) continue
      const to = { x: x + 0.5, y, z: z + 0.5 }
      if (w.hostile?.teleport?.(this, { ...this.pos }, to) === false) return false
      this.noise.at('shulker.teleport', 1)
      this.slide = { from: this.spot, left: 6 }
      this.face = d
      this.peek = 0
      this.hasTarget = false
      this.foe = null
      this.spot = this.snap(x + 0.5, y, z + 0.5)
      return true
    }
    return false
  }

  // ---------------------------------------------------------------- 每 tick

  override tick(world: MobWorld): void {
    this.world = world
    if (this.slide && --this.slide.left <= 0) this.slide = null
    super.tick(world)
    // 不会动：水冲、活塞推都一样；被推走了就找个新地方
    if (!this.riding) {
      const { x, y, z } = this.pos
      const moved = Math.abs(x - this.spot.x) + Math.abs(y - this.spot.y) + Math.abs(z - this.spot.z) > 0.4
      this.spot = this.snap(moved ? x : this.spot.x, moved ? y : this.spot.y, moved ? z : this.spot.z)
      if (!this.dead && !this.canStay(world, Math.floor(this.spot.x), this.spot.y, Math.floor(this.spot.z), this.face)) {
        const d = this.surface(world, Math.floor(this.spot.x), this.spot.y, Math.floor(this.spot.z))
        if (d !== null) this.face = d
        else this.teleportAway(world)
      }
    }
    this.body.velocity = { x: 0, y: 0, z: 0 }
    this.vitals.fallDistance = 0
    this.vitals.armor = this.closed ? 20 : 0
    this.moveLid(world.hostile)
  }
  private world: MobWorld | null = null

  /** 壳每 tick 动 5%；往外开的时候推开前面的 */
  moveLid(h?: Pick<HostileWorld, 'shove'> | null): void {
    this.prevOpen = this.open
    const want = f32(this.peek * f32(0.01))
    if (this.open === want) return
    const step = f32(0.05)
    this.open = this.open > want ? Math.min(Math.max(f32(this.open - step), want), 1) : Math.min(Math.max(f32(this.open + step), 0), want)
    const [now, was] = [lidHeight(this.open), lidHeight(this.prevOpen)]
    const by = f32(now - was)
    if (by <= 0) return
    const [dx, dy, dz] = DIR_VEC[opposite(this.face)]
    h?.shove?.(this, shellBox(this.face, was, now, this.pos), { x: dx * by, y: dy * by, z: dz * by })
  }

  protected override notices(p: MobPlayer): boolean {
    // 沿着贴墙的那个轴只看 4 格，另外两个轴 16 格
    const r = this.followRange()
    const b = this.box
    const [ax, ay, az] = DIR_VEC[this.face]
    const w = (p.width ?? 0.6) / 2
    return b.inflate(ax ? 4 : r, ay ? 4 : r, az ? 4 : r).intersects(new AABB(p.x - w, p.y, p.z - w, p.x + w, p.y + (p.height ?? 1.8), p.z + w))
  }

  protected override ai(world: MobWorld, _input: MoveInput): void {
    const h = world.hostile
    if (!h) return
    const p = world.player
    this.updateTarget(world, h, this.quarry(world))
    const target = this.hasTarget ? this.quarry(world) : null
    const r = world.random
    const dist = (q: MobPlayer) => (q.x - this.pos.x) ** 2 + (q.y - this.pos.y) ** 2 + (q.z - this.pos.z) ** 2
    // 看着人（优先级比开火高：离得近的时候偶尔会停下来盯着看，壳也合上）
    if (this.staring > 0) {
      if (!p || !p.alive || dist(p) > 64) this.staring = 0
      else {
        this.staring--
        this.lookAt(p.x, this.pos.y + 0.5, p.z, 180, 180)
      }
    } else if (this.ticks % 2 === 0 && p?.alive && dist(p) < 64 && f32(r()) < f32(0.02)) this.staring = 40 + Math.floor(r() * 40)
    if (target && h.difficulty !== 'peaceful' && !this.staring) {
      this.peeking = 0
      if (this.nextShot === null) this.takeAim()
      this.lookAt(target.x, target.eyeY, target.z, 180, 180)
      const foe = this.foe
      // 骷髅的箭射偏了打到它，也还手（原版 HurtByTargetGoal；自己人不算）
      this.aim(world.random, foe ? { throwItem: (b) => h.throwItem?.(b), prey: () => preyOf(foe) } : h, dist(target))
      return
    }
    if (this.nextShot !== null) {
      this.nextShot = null
      this.setPeek(0)
    }
    if (this.hasTarget) return
    // 偶尔开一条缝
    if (this.peeking > 0) {
      if (--this.peeking === 0) this.setPeek(0)
    } else if (this.ticks % 2 === 0 && Math.floor(r() * 20) === 0) {
      this.peeking = 20 * (1 + Math.floor(r() * 3))
      this.setPeek(30)
    }
    if (!this.staring) this.lookAround(world, null)
  }

  /** 开始瞄准：全开，20 tick 以后第一颗 */
  takeAim(): void {
    this.nextShot = 20
    this.setPeek(100)
  }
  /** 每 tick 一次；d2 是离目标多远的平方。远了就不打了 */
  aim(random: () => number, h: Pick<HostileWorld, 'throwItem' | 'prey'>, d2: number): boolean {
    this.nextShot!--
    if (d2 >= 400) {
      this.hasTarget = false
      return false
    }
    if (this.nextShot! > 0) return false
    this.nextShot = 20 + Math.floor((Math.floor(random() * 10) * 20) / 2)
    const prey = h.prey?.()
    if (prey) this.noise.at('shulker.shoot', 2, wobble(0.2))
    if (prey) h.throwItem?.(new ShulkerBullet(this, prey, this.face < 2 ? 'y' : this.face < 4 ? 'z' : 'x', (n) => Math.floor(random() * n)))
    return true
  }

  // 头能转满一圈：身体不跟着转
  protected override lookAt(x: number, y: number, z: number, maxYaw = 10, maxPitch = 40): void {
    const [dx, dy, dz] = [x - this.pos.x, y - (this.pos.y + 0.5), z - this.pos.z]
    // 贴在墙上的时候，“转头”是绕着墙的那个轴转（原版 ShulkerLookControl）
    const [nx, ny, nz] = DIR_VEC[opposite(this.face)]
    const [fx, fy, fz] = FORWARD[this.face]
    const [rx, ry, rz] = [ny * fz - nz * fy, nz * fx - nx * fz, nx * fy - ny * fx]
    const [a, b] = [rx * dx + ry * dy + rz * dz, fx * dx + fy * dy + fz * dz]
    if (Math.abs(a) > 1e-5 || Math.abs(b) > 1e-5) this.headYaw = approachDeg(this.headYaw, (Math.atan2(-a, b) * 180) / Math.PI, maxYaw)
    void maxPitch
  }

  // ---------------------------------------------------------------- 挨打

  override hurtBy(type: string, amount: number, opts: HurtBy = {}): boolean {
    if (this.closed && (type === 'arrow' || type === 'trident')) return false
    if (!super.hurtBy(type, amount, { ...opts, from: undefined })) return false
    const w = this.world
    if (!w || this.dead) return true
    if (this.vitals.health < this.vitals.maxHealth * 0.5 && Math.floor(w.random() * 4) === 0) this.teleportAway(w)
    else if (opts.bullet) this.split(w)
    return true
  }

  /** 被导弹打中：传送走，原地多一只。附近有 n 只，成功的机会是 1 − (n − 1) / 5 */
  private split(w: MobWorld): void {
    const at = this.spot
    const near = this.box.inflate(8, 8, 8)
    if (this.closed || !this.teleportAway(w)) return
    const n = (w.nearMobs?.(near) ?? []).filter((m) => m.kind === 'shulker').length
    if (f32(w.random()) < f32((n - 1) / 5)) return
    const o = new Shulker('shulker', at.x, at.y, at.z)
    o.color = this.color
    w.hostile?.adopt?.(o)
  }

  protected override onHurt(byPlayer: boolean, byMob: boolean, who?: Mob): void {
    if (who instanceof Shulker) return
    super.onHurt(byPlayer, byMob, who)
    if (byPlayer && this.world?.hostile) for (const o of this.world.hostile.friends?.(this, this.followRange()) ?? []) o.join()
  }
  override knockback(): void {}

  // ---------------------------------------------------------------- 存档

  override toJSON(): MobSave {
    return { ...super.toJSON(), x: this.spot.x, y: this.spot.y, z: this.spot.z, face: this.face, ...(this.peek ? { peek: this.peek } : {}), ...(this.color < 16 ? { color: this.color } : {}) }
  }
  static override load<T extends typeof Mob>(this: T, s: MobSave): InstanceType<T> {
    const m = Monster.load.call(this as never, s) as unknown as Shulker
    m.face = (s.face ?? 0) as Dir
    m.peek = s.peek ?? 0
    m.color = s.color ?? 16
    return m as unknown as InstanceType<T>
  }
}

const preyOf = (m: Mob): Prey => ({ at: () => (m.dead || m.removed ? null : m.pos), height: () => m.body.body.height })
const same = (a: AABB, b: AABB) => a.minX === b.minX && a.minY === b.minY && a.minZ === b.minZ
/** 贴在每一面上的时候，哪边算“前面”（原版 Direction.getRotation 转南面） */
const FORWARD: readonly (readonly [number, number, number])[] = [[0, 0, 1], [0, 0, -1], [0, -1, 0], [0, -1, 0], [0, -1, 0], [0, -1, 0]]

// ---------------------------------------------------------------- 导弹

/** 追着谁 */
export interface Prey {
  /** 脚下的中心；死了、没了是 null */
  at(): Vec3 | null
  height(): number
}
type Axis = 'x' | 'y' | 'z'
const axisOf = (d: Dir): Axis => (d < 2 ? 'y' : d < 4 ? 'z' : 'x')

export class ShulkerBullet extends ThrownItem {
  /** 现在往哪边走 */
  dir: Dir | null = 1
  /** 再走几步重新挑 */
  steps = 0
  private want: Vec3 = { x: 0, y: 0, z: 0 }
  private started = false

  constructor(
    from: { box: AABB; owner?: ThrownTarget } | Shulker,
    readonly prey: Prey,
    private readonly axis: Axis,
    private readonly nextInt: (n: number) => number
  ) {
    const b = from.box
    super('shulker_bullet', (b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2, from instanceof Shulker ? mobTarget(from) : (from.owner ?? null))
  }

  /** 挑下一个方向（原版 selectNextMoveDirection）：朝目标的方向里随机一个，刚走过的那个轴不算；离得很近就直着飞过去 */
  choose(axis: Axis | null, w: Pick<ThrownWorld, 'block'>): void {
    const { x, y, z } = this.pos
    const [bx, by, bz] = [Math.floor(x), Math.floor(y), Math.floor(z)]
    const t = this.prey.at()
    const half = t ? this.prey.height() * 0.5 : 0.5
    const [tx, ty, tz] = t ? [Math.floor(t.x), Math.floor(t.y + half), Math.floor(t.z)] : [bx, by - 1, bz]
    let [gx, gy, gz] = [tx + 0.5, ty + half, tz + 0.5]
    let dir: Dir | null = null
    if ((tx + 0.5 - x) ** 2 + (ty + 0.5 - y) ** 2 + (tz + 0.5 - z) ** 2 >= 4) {
      const empty = (d: Dir) => (w.block?.(bx + DIR_VEC[d][0], by + DIR_VEC[d][1], bz + DIR_VEC[d][2]) ?? 0) === BlockType.air
      const list: Dir[] = []
      if (axis !== 'x') if (bx < tx && empty(5)) list.push(5)
        else if (bx > tx && empty(4)) list.push(4)
      if (axis !== 'y') if (by < ty && empty(1)) list.push(1)
        else if (by > ty && empty(0)) list.push(0)
      if (axis !== 'z') if (bz < tz && empty(3)) list.push(3)
        else if (bz > tz && empty(2)) list.push(2)
      dir = this.nextInt(6) as Dir
      if (!list.length) for (let i = 5; !empty(dir) && i > 0; i--) dir = this.nextInt(6) as Dir
      else dir = list[this.nextInt(list.length)]
      ;[gx, gy, gz] = [x + DIR_VEC[dir][0], y + DIR_VEC[dir][1], z + DIR_VEC[dir][2]]
    }
    this.dir = dir
    const [dx, dy, dz] = [gx - x, gy - y, gz - z]
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz)
    this.want = l === 0 ? { x: 0, y: 0, z: 0 } : { x: (dx / l) * 0.15, y: (dy / l) * 0.15, z: (dz / l) * 0.15 }
    this.steps = 10 + this.nextInt(5) * 10
  }

  override tick(w: ThrownWorld): void {
    if (!this.started) {
      this.started = true
      this.choose(this.axis, w)
    }
    this.prevPos = { ...this.pos }
    const v = this.velocity
    this.leaveOwner()
    const goal = this.prey.at()
    if (goal) {
      const q = this.want
      for (const k of ['x', 'y', 'z'] as const) {
        q[k] = Math.min(Math.max(q[k] * 1.025, -1), 1)
        v[k] += (q[k] - v[k]) * 0.2
      }
    } else v.y -= 0.04
    const from = this.pos
    const to = { x: from.x + v.x, y: from.y + v.y, z: from.z + v.z }
    const block = clipBlocks(w.shape, from, to)
    const end = block ?? to
    let hit: ThrownTarget | null = null
    let best = Infinity
    for (const t of w.targets(this)) {
      if (t === this.owner && !this.free) continue
      const h = t.width / 2 + 0.3
      const box = t.box ? t.box.inflate(0.3, 0.3, 0.3) : new AABB(t.pos.x - h, t.pos.y - 0.3, t.pos.z - h, t.pos.x + h, t.pos.y + t.height + 0.3, t.pos.z + h)
      const k = boxContains(box, from) ? 0 : segmentBox(from, end.x - from.x, end.y - from.y, end.z - from.z, box)
      if (k !== null && k < best) {
        best = k
        hit = t
      }
    }
    this.pos = to
    if (hit || block) {
      hit?.hurtByThrown?.(this)
      w.onHit(this, hit ? { target: hit } : { x: block!.bx, y: block!.by, z: block!.bz, nx: 0, ny: 1, nz: 0 })
      this.removed = true
      return
    }
    if (!goal) return
    if (this.steps > 0 && --this.steps === 0) this.choose(this.dir === null ? null : axisOf(this.dir), w)
    if (this.dir === null) return
    const axis = axisOf(this.dir)
    const { x, y, z } = this.pos
    const [bx, by, bz] = [Math.floor(x), Math.floor(y), Math.floor(z)]
    const [dx, dy, dz] = DIR_VEC[this.dir]
    // 前面那格能站人：绕开；和目标对齐了：换个方向
    if (faceFull(w.shape(bx + dx, by + dy, bz + dz), 1)) this.choose(axis, w)
    else if (axis === 'x' ? bx === Math.floor(goal.x) : axis === 'y' ? by === Math.floor(goal.y) : bz === Math.floor(goal.z)) this.choose(axis, w)
  }

  private free = false
  private leaveOwner(): void {
    const o = this.owner
    if (this.free || !o) return
    const v = this.velocity
    const a = AABB.body(this.pos, 0.3125, 0.3125).expandTowards(v.x, v.y, v.z).inflate(1, 1, 1)
    if (!a.intersects(o.box ?? AABB.body(o.pos, o.width, o.height))) this.free = true
  }
}
