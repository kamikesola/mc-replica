import { AABB, type Vec3 } from '../../control/physics'
import { damageHas, Vitals } from '../../player/vitals'
import { modBlock } from '../../mod/content'
import { BLOCK_OF, BlockType, NAME_BY_BLOCK } from '../../terrain/blocks'
import * as Mth from '../../terrain/worldgen/math/Mth'
import { LegacyRandomSource } from '../../terrain/worldgen/random/LegacyRandomSource'
import type { RandomSource } from '../../terrain/worldgen/random/RandomSource'
import type { HurtBy, MobPlayer } from '../mob'
import { closestNode, dragonNodes, findDragonPath, type DragonNode, type DragonPath } from './graph'
import { DEG, makePhase, PHASES, RAD, type Phase, type PhaseName, Strafing } from './phases'

/**
 * 末影龙（v35，原版 EnderDragon，1.21.4）。200 点血，穿墙飞，由 8 块拼成，打哪一块都算打它。
 *
 * 它和别的生物没什么共同的地方，所以不是 Mob：没有重力、不会被推、不沾药水效果，走路寻路都不用。每 tick：
 *   1. 旁边 32 格里有水晶的话，每 10 tick 回 1 点血
 *   2. 现在的阶段（phases.ts）说往哪飞，朝那边转、加速
 *   3. 8 块跟着身体摆好：脖子、尾巴看的是它几 tick 以前在多高、朝哪（History），所以会甩
 *   4. 翅膀碰到的推开、掉 5 点；头和脖子碰到的掉 10 点
 *   5. 头、脖子、身体碰到的方块撞碎；黑曜石、末地石、铁栏杆这些撞不碎，卡住了飞得慢一点
 *
 * 受伤：打头是全部，打别处是 1/4 再加最多 1 点。只有玩家和爆炸伤得到它。
 * 血没了先进 dying：飞回门上面才真的死，再过 200 tick 消失，边升边掉经验。
 * 坐着的时候：箭没用；挨够 50 点（血的 1/4）就飞走；血直接打没了就当场死。
 *
 * 和原版逐 tick 对过（tests/fixtures/dragon35.json）。
 */

const f32 = Math.fround

export type PartName = 'head' | 'neck' | 'body' | 'tail1' | 'tail2' | 'tail3' | 'wing1' | 'wing2'
export const PARTS: readonly PartName[] = ['head', 'neck', 'body', 'tail1', 'tail2', 'tail3', 'wing1', 'wing2']
const SIZE: Record<PartName, [width: number, height: number]> = { head: [1, 1], neck: [3, 3], body: [5, 3], tail1: [2, 2], tail2: [2, 2], tail3: [2, 2], wing1: [4, 2], wing2: [4, 2] }
export const DRAGON_SIZE = { width: 16, height: 8 }
export const DRAGON_HEALTH = 200

/** 身体的一块 */
export class DragonPart {
  x = 0
  y = 0
  z = 0
  px = 0
  py = 0
  pz = 0
  readonly width: number
  readonly height: number
  constructor(readonly dragon: Dragon, readonly name: PartName) {
    ;[this.width, this.height] = SIZE[name]
  }
  get pos(): Vec3 {
    return { x: this.x, y: this.y, z: this.z }
  }
  get box(): AABB {
    return AABB.body(this, this.width, this.height)
  }
  hurt(type: string, amount: number, by: HurtBy = {}): boolean {
    return this.dragon.hurt(this.name, type, amount, by)
  }
}

/** 龙看到的世界 */
export interface DragonWorld {
  player: MobPlayer | null
  /** 有没有一场战斗在管它（/summon 出来的没有） */
  fighting(): boolean
  /** 柱子上还剩几个水晶；没有战斗是 0 */
  crystals(): number
  /** 最上面挡路的方块再往上一格（原版 MOTION_BLOCKING_NO_LEAVES 高度图） */
  top(x: number, z: number): number
  /** 回去的门：正中间那根柱子上面（原版：(0, 0) 那一列的高度图） */
  podium(): DragonNode
  sees(from: Vec3, to: Vec3): boolean
  isAir(x: number, y: number, z: number): boolean
  block(x: number, y: number, z: number): number | null
  /** 撞碎；返回真的没了没有 */
  smash(x: number, y: number, z: number): boolean
  /** 看得出他多少（潜行、隐身打折，见 mob.ts 的 visibility） */
  visibility(p: MobPlayer): number
  /** 游戏规则 mobGriefing */
  griefing: boolean
  /** 吐火球；喷龙息，返回怎么收掉 */
  shoot(from: Vec3, dir: Vec3): void
  breathe(at: Vec3): () => void
  /** 翅膀、头碰到的：这个范围里活着的（创造模式的玩家不算） */
  touch(box: AABB): Touched[]
  /** 掉经验 */
  xp(at: Vec3, amount: number): void
  /** 最近的水晶（在这个范围里） */
  crystalNear(box: AABB, to: Vec3): { removed: boolean } | null
}

export interface Touched {
  pos: Vec3
  push(v: Vec3): void
  /** 挨打（mob_attack） */
  hurt(amount: number, from: Vec3): void
}

export interface DragonSave {
  x: number
  y: number
  z: number
  yaw: number
  vx: number
  vy: number
  vz: number
  health: number
  phase: number
  deathTime?: number
}

/** 过去 64 tick 每 tick 在多高、朝哪（原版 DragonFlightHistory） */
class History {
  private list: { y: number; yaw: number }[] = []
  private head = -1
  record(y: number, yaw: number): void {
    const e = { y, yaw }
    if (this.head < 0) this.list = new Array(64).fill(e)
    this.head = (this.head + 1) & 63
    this.list[this.head] = e
  }
  at(ago: number): { y: number; yaw: number } {
    return this.list[(this.head - ago) & 63] ?? { y: 0, yaw: 0 }
  }
}

const IMMUNE = /^minecraft:(barrier|bedrock|end_portal|end_portal_frame|end_gateway|(repeating_|chain_)?command_block|structure_block|jigsaw|moving_piston|obsidian|crying_obsidian|end_stone|iron_bars|respawn_anchor|reinforced_deepslate)$/
const THROUGH = /^minecraft:(light|fire|soul_fire)$/
/** 这些方块龙撞不碎（原版标签 dragon_immune；mod 里挖不动的方块也算）/ 当没有（dragon_transparent） */
const KIND = new Uint8Array(NAME_BY_BLOCK.length).map((_, i) => (IMMUNE.test(NAME_BY_BLOCK[i]) || (modBlock(NAME_BY_BLOCK[i])?.hardness ?? 0) < 0 ? 1 : THROUGH.test(NAME_BY_BLOCK[i]) ? 2 : 0))

const wrapF = (v: number): number => {
  v = v % 360
  if (v >= 180) v = f32(v - 360)
  if (v < -180) v = f32(v + 360)
  return v
}
const length = (v: Vec3) => Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z)
const unit = (v: Vec3): Vec3 => {
  const l = length(v)
  return l < 1e-5 ? { x: 0, y: 0, z: 0 } : { x: v.x / l, y: v.y / l, z: v.z / l }
}
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z

let nextSeed = 1n

export class Dragon {
  pos: Vec3
  prevPos: Vec3
  velocity: Vec3 = { x: 0, y: 0, z: 0 }
  prevYaw = 0
  /** 头朝哪（原版 yHeadRot）：造出来是 0 到 6.28° 里随便一个，以后再也不动。吐火球、起飞看的是它 */
  headYaw = f32(Math.random() * 6.2831854820251465)
  readonly vitals = new Vitals()
  readonly history = new History()
  readonly parts = Object.fromEntries(PARTS.map((n) => [n, new DragonPart(this, n)])) as Record<PartName, DragonPart>
  readonly partList: readonly DragonPart[] = PARTS.map((n) => this.parts[n])
  /** 翅膀扇到哪了，一圈是 1 */
  flap = 0
  prevFlap = 0
  /** 卡在墙里 */
  inWall = false
  /** 转弯的劲（原版 yRotA） */
  turn = 0
  /** 死了多久；200 消失 */
  deathTime = 0
  removed = false
  age = 0
  /** 坐着挨了多少（原版 sittingDamageReceived） */
  private sat = 0
  /** 正在给它回血的水晶 */
  healer: { removed: boolean } | null = null
  /** 第一次看见没看见玩家，以后都按那一次算（原版 Sensing 每 tick 要清一次，龙没跑那一段） */
  private seen: boolean | null = null
  private nodes: DragonNode[] | null = null
  phase: Phase
  private readonly phases = new Map<PhaseName, Phase>()
  random: RandomSource = new LegacyRandomSource(nextSeed++ * 7919n + BigInt(Math.floor(Math.random() * 2 ** 48)))
  /** 换阶段的时候叫一声；返回 false 就不换（mod） */
  onPhase: ((from: PhaseName, to: PhaseName) => boolean) | null = null
  /** 以前没打死过龙：这次多给经验 */
  firstKill = false
  /** 看世界用；测试里直接给 */
  private world: DragonWorld | null = null

  constructor(x: number, y: number, z: number, public yaw = 0) {
    this.pos = { x, y, z }
    this.prevPos = { x, y, z }
    this.prevYaw = yaw
    const v = this.vitals
    v.isPlayer = false
    v.maxHealth = v.health = DRAGON_HEALTH
    v.fallDamageImmune = v.fireImmune = true
    v.addEffect = () => false // 药水效果加不上去
    this.phase = this.phaseOf('hover')
    for (const p of this.partList) Object.assign(p, { x, y, z, px: x, py: y, pz: z })
  }

  get dead(): boolean {
    return this.vitals.health <= 0
  }
  get eyeY(): number {
    return this.pos.y + f32(DRAGON_SIZE.height * f32(0.85))
  }
  get horizontalSpeed(): number {
    return Math.sqrt(this.velocity.x ** 2 + this.velocity.z ** 2)
  }
  get box(): AABB {
    return AABB.body(this.pos, DRAGON_SIZE.width, DRAGON_SIZE.height)
  }

  // ---------------------------------------------------------------- 阶段

  phaseOf<T extends Phase = Phase>(name: PhaseName): T {
    let p = this.phases.get(name)
    if (!p) this.phases.set(name, (p = makePhase(name, this)))
    return p as T
  }

  setPhase(name: PhaseName): void {
    if (this.phase.name === name) return
    if (this.onPhase && !this.onPhase(this.phase.name, name) && name !== 'dying') return
    this.phase.end()
    this.phase = this.phaseOf(name)
    this.phase.begin()
  }

  strafe(_w: DragonWorld | null, p: MobPlayer): void {
    this.setPhase('strafing')
    if (this.phase instanceof Strafing) this.phase.aim(p)
  }

  /** 找玩家：range 以内（不写就多远都行），dy 是高低最多差多少。写了 range 的还要看得见 */
  prey(w: DragonWorld, range?: number, dy = Infinity): MobPlayer | null {
    const p = w.player
    if (!p?.targetable || Math.abs(p.y - this.pos.y) > dy) return null
    if (range === undefined) return p
    if ((p.x - this.pos.x) ** 2 + (p.y - this.pos.y) ** 2 + (p.z - this.pos.z) ** 2 > Math.max(range * w.visibility(p), 2) ** 2) return null
    this.seen ??= w.sees({ x: this.pos.x, y: this.eyeY, z: this.pos.z }, { x: p.x, y: p.eyeY, z: p.z })
    return this.seen ? p : null
  }

  // ---------------------------------------------------------------- 路口

  private graph(): DragonNode[] {
    return (this.nodes ??= dragonNodes((x, z) => this.world!.top(x, z)))
  }
  private get inner(): boolean {
    return !this.world!.fighting() || this.world!.crystals() === 0
  }
  nearestNode(p: Vec3 = this.pos): number {
    return closestNode(this.graph(), p.x, p.y, p.z, this.inner)
  }
  findPath(from: number, to: number, extra: DragonNode | null = null): DragonPath | null {
    return findDragonPath(this.graph(), from, to, this.inner, extra)
  }

  // ---------------------------------------------------------------- 朝向

  /** 头看的方向（原版 getViewVector）：pitch 是低头多少度 */
  look(pitch: number): Vec3 {
    const f = f32(pitch * DEG)
    const g = f32(-this.headYaw * DEG)
    const [cy, sy, cp, sp] = [Mth.cos(g), Mth.sin(g), Mth.cos(f), Mth.sin(f)]
    return { x: f32(sy * cp), y: -sp, z: f32(cy * cp) }
  }
  /** 头低多少（原版 getHeadLookVector 里的）：落下、起飞时离门越近越低，坐着是 -45° */
  headPitch(w: DragonWorld): number {
    const n = this.phase.name
    if (n === 'landing' || n === 'takeoff') {
      const p = w.podium()
      const d = Math.sqrt((p.x + 0.5 - this.pos.x) ** 2 + (p.y + 0.5 - this.pos.y) ** 2 + (p.z + 0.5 - this.pos.z) ** 2)
      const v = f32(6 / Math.max(f32(f32(d) / 4), 1))
      return Mth.clamp(f32(f32(-v * 1.5) * 5) % 360, -90, 90)
    }
    return this.phase.sitting ? -45 : 0
  }
  /** 身体正对的方向和 (dx, dz) 差多少度，再加半度（原版就这么写的） */
  angleTo(dx: number, dz: number): number {
    const to = unit({ x: dx, y: 0, z: dz })
    const a = f32(this.yaw * DEG)
    const f = unit({ x: Mth.sin(a), y: 0, z: -Mth.cos(a) })
    return f32(f32(Math.acos(f32(dot(f, to))) * 57.2957763671875) + 0.5)
  }

  // ---------------------------------------------------------------- 每 tick

  tick(w: DragonWorld): void {
    this.world = w
    this.prevPos = { ...this.pos }
    this.prevYaw = this.yaw
    this.age++
    const v = this.vitals
    if (v.hurtTime > 0) v.hurtTime--
    if (v.invulnerableTime > 0) v.invulnerableTime--
    if (this.dead) this.tickDeath(w)
    if (!this.removed) this.live(w)
  }

  live(w: DragonWorld): void {
    this.world = w
    this.prevFlap = this.flap
    if (this.dead) return
    this.heal(w)
    const v = this.velocity
    const f = f32(f32(f32(0.2) / f32(f32(f32(this.horizontalSpeed) * 10) + 1)) * f32(2 ** v.y))
    this.flap = f32(this.flap + (this.phase.sitting ? f32(0.1) : this.inWall ? f32(f * 0.5) : f))
    this.yaw = wrapF(this.yaw)
    this.history.record(this.pos.y, this.yaw)
    // 换了阶段的话，新的那个马上也跑一次
    let phase = this.phase
    phase.tick(w)
    if (this.phase !== phase) {
      phase = this.phase
      phase.tick(w)
    }
    if (phase.target) this.fly(phase, phase.target)
    this.arrange(w)
  }

  /** 离水晶 32 格以内回血；每 tick 1/10 的机会重新找最近的 */
  private heal(w: DragonWorld): void {
    if (this.healer?.removed) this.healer = null
    else if (this.healer && this.age % 10 === 0 && this.vitals.health < this.vitals.maxHealth) this.vitals.health = f32(Math.min(this.vitals.health + 1, this.vitals.maxHealth))
    if (this.random.nextInt(10) === 0) {
      const b = this.box
      this.healer = w.crystalNear(new AABB(b.minX - 32, b.minY - 32, b.minZ - 32, b.maxX + 32, b.maxY + 32, b.maxZ + 32), this.pos)
    }
  }

  private fly(phase: Phase, to: Vec3): void {
    const p = this.pos
    const v = this.velocity
    const dx = to.x - p.x
    let dy = to.y - p.y
    const dz = to.z - p.z
    const d2 = dx * dx + dy * dy + dz * dz
    const max = phase.flySpeed
    const flat = Math.sqrt(dx * dx + dz * dz)
    if (flat > 0) dy = Mth.clamp(dy / flat, -max, max)
    v.y += dy * 0.01
    this.yaw = wrapF(this.yaw)
    const aim = unit({ x: to.x - p.x, y: to.y - p.y, z: to.z - p.z })
    let a = f32(this.yaw * DEG)
    const ahead = unit({ x: Mth.sin(a), y: v.y, z: -Mth.cos(a) })
    const good = Math.max(f32(f32(f32(dot(ahead, aim)) + 0.5) / 1.5), 0)
    if (Math.abs(dx) > f32(1e-5) || Math.abs(dz) > f32(1e-5)) {
      const t = Mth.clamp(wrapF(f32(f32(180 - f32(f32(Mth.atan2(dx, dz)) * RAD)) - this.yaw)), -50, 50)
      this.turn = f32(this.turn * f32(0.8))
      this.turn = f32(this.turn + f32(t * phase.turnSpeed))
      this.yaw = f32(this.yaw + f32(this.turn * f32(0.1)))
    }
    // 对得越准、离得越远，推得越用力
    const close = f32(2 / (d2 + 1))
    const push = f32(f32(0.06) * f32(f32(good * close) + f32(1 - close)))
    a = f32(this.yaw * DEG)
    v.x += push * Mth.sin(a)
    v.z += -push * Mth.cos(a)
    const k = this.inWall ? 0.800000011920929 : 1
    p.x += v.x * k
    p.y += v.y * k
    p.z += v.z * k
    const drag = 0.8 + (0.15 * (dot(unit(v), ahead) + 1)) / 2
    v.x *= drag
    v.y *= 0.9100000262260437
    v.z *= drag
  }

  private place(n: PartName, dx: number, dy: number, dz: number): void {
    const p = this.parts[n]
    p.x = this.pos.x + dx
    p.y = this.pos.y + dy
    p.z = this.pos.z + dz
  }

  private arrange(w: DragonWorld): void {
    for (const p of this.partList) [p.px, p.py, p.pz] = [p.x, p.y, p.z]
    const h = this.history
    const tilt = f32(f32(f32(h.at(5).y - h.at(10).y) * 10) * DEG)
    const [ct, st] = [Mth.cos(tilt), Mth.sin(tilt)]
    const yaw = f32(this.yaw * DEG)
    const [sy, cy] = [Mth.sin(yaw), Mth.cos(yaw)]
    this.place('body', f32(sy * 0.5), 0, f32(-cy * 0.5))
    this.place('wing1', f32(cy * 4.5), 2, f32(sy * 4.5))
    this.place('wing2', f32(cy * -4.5), 2, f32(sy * -4.5))
    if (this.vitals.hurtTime === 0) {
      this.sweep(w, w.touch(grow(this.parts.wing1.box, 4, 2, 4, -2)))
      this.sweep(w, w.touch(grow(this.parts.wing2.box, 4, 2, 4, -2)))
      for (const n of ['head', 'neck'] as const) for (const e of w.touch(grow(this.parts[n].box, 1, 1, 1, 0))) e.hurt(10, this.pos)
    }
    const a = f32(yaw - f32(this.turn * f32(0.01)))
    const [sa, ca] = [Mth.sin(a), Mth.cos(a)]
    const droop = this.phase.sitting ? -1 : f32(h.at(5).y - h.at(0).y)
    for (const [n, r] of [['head', 6.5], ['neck', 5.5]] as const) this.place(n, f32(f32(sa * r) * ct), f32(droop + f32(st * r)), f32(f32(-ca * r) * ct))
    const base = h.at(5)
    for (let i = 0; i < 3; i++) {
      const e = h.at(12 + i * 2)
      const b = f32(yaw + f32(f32(wrapD(f32(e.yaw - base.yaw))) * DEG))
      const [sb, cb] = [Mth.sin(b), Mth.cos(b)]
      const r = f32((i + 1) * 2)
      this.place(PARTS[3 + i], f32(-f32(f32(sy * 1.5) + f32(sb * r)) * ct), e.y - base.y - f32(f32(r + 1.5) * st) + 1.5, f32(f32(f32(cy * 1.5) + f32(cb * r)) * ct))
    }
    // 三块都要撞，不能碰到一块就停
    const hits = (['head', 'neck', 'body'] as const).map((n) => this.crash(w, this.parts[n].box))
    this.inWall = hits.some(Boolean)
  }

  /** 翅膀扇到的：往外推；飞着的时候还疼 */
  sweep(_w: DragonWorld, list: Touched[]): void {
    const b = this.parts.body.box
    const [cx, cz] = [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2]
    for (const e of list) {
      const [x, z] = [e.pos.x - cx, e.pos.z - cz]
      const d = Math.max(x * x + z * z, 0.1)
      e.push({ x: (x / d) * 4, y: f32(0.2), z: (z / d) * 4 })
      if (!this.phase.sitting) e.hurt(5, this.pos)
    }
  }

  /** 撞这个范围里的方块；返回碰没碰到撞不碎的 */
  crash(w: DragonWorld, b: AABB): boolean {
    const [x0, y0, z0, x1, y1, z1] = [b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ].map(Math.floor)
    let stuck = false
    let broke = false
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        for (let z = z0; z <= z1; z++) {
          const s = w.block(x, y, z)
          if (s === null || s === BlockType.air) continue
          const k = KIND[BLOCK_OF[s]]
          if (k === 2 || /air$/.test(NAME_BY_BLOCK[BLOCK_OF[s]])) continue
          if (k === 1 || !w.griefing) stuck = true
          else broke = w.smash(x, y, z) || broke
        }
    // 原版在里面随便一格冒个爆炸的烟，抽三次
    if (broke) for (const n of [x1 - x0, y1 - y0, z1 - z0]) this.random.nextInt(n + 1)
    return stuck
  }

  // ---------------------------------------------------------------- 受伤、死

  hurt(part: PartName, type: string, amount: number, by: HurtBy = {}): boolean {
    if (this.phase.name === 'dying') return false
    if (this.phase.sitting && this.phase.name !== 'hover' && /^(arrow|trident|wind_charge)$/.test(type)) amount = 0
    if (part !== 'head') amount = f32(f32(amount / 4) + Math.min(amount, 1))
    if (amount < f32(0.01)) return false
    if (!by.byPlayer && !damageHas(type, 'is_explosion')) return true
    const v = this.vitals
    const before = v.health
    v.hurt(type, amount)
    if (this.dead && !this.phase.sitting) {
      v.health = 1
      this.setPhase('dying')
    }
    if (this.phase.sitting) {
      this.sat = f32(f32(this.sat + before) - v.health)
      if (this.sat > f32(0.25 * v.maxHealth)) {
        this.sat = 0
        this.setPhase('takeoff')
      }
    }
    return true
  }

  /** 一个水晶没了：正在给它回血的那个的话头上疼 10 点；player：谁打掉的（不知道就是最近的那个） */
  crystalGone(c: { removed: boolean }, player: MobPlayer | null): void {
    if (c === this.healer) this.hurt('head', 'explosion', 10, { byPlayer: true })
    this.phase.crystalGone(player)
  }

  private tickDeath(w: DragonWorld): void {
    const t = ++this.deathTime
    const xp = this.firstKill ? 12000 : 500
    if (t > 150 && t % 5 === 0) w.xp(this.pos, Math.floor(f32(xp * f32(0.08))))
    this.pos.y += 0.10000000149011612
    for (const p of this.partList) {
      ;[p.px, p.py, p.pz] = [p.x, p.y, p.z]
      p.y += 0.10000000149011612
    }
    if (t < 200) return
    w.xp(this.pos, Math.floor(f32(xp * f32(0.2))))
    this.removed = true
  }

  // ---------------------------------------------------------------- 存档

  toJSON(): DragonSave {
    const { pos: p, velocity: v } = this
    return { x: p.x, y: p.y, z: p.z, yaw: this.yaw, vx: v.x, vy: v.y, vz: v.z, health: this.vitals.health, phase: PHASES.indexOf(this.phase.name), ...(this.deathTime ? { deathTime: this.deathTime } : {}) }
  }
  static load(s: DragonSave): Dragon {
    const d = new Dragon(s.x, s.y, s.z, s.yaw)
    d.velocity = { x: s.vx || 0, y: s.vy || 0, z: s.vz || 0 }
    d.headYaw = s.yaw // 原版读回来时头跟着身体
    d.vitals.health = Math.min(s.health, DRAGON_HEALTH)
    d.deathTime = s.deathTime ?? 0
    d.setPhase(PHASES[s.phase] ?? 'holding')
    return d
  }
}

const wrapD = (v: number): number => {
  v %= 360
  if (v >= 180) v -= 360
  if (v < -180) v += 360
  return v
}
const grow = (b: AABB, x: number, y: number, z: number, dy: number) => new AABB(b.minX - x, b.minY - y + dy, b.minZ - z, b.maxX + x, b.maxY + y + dy, b.maxZ + z)
