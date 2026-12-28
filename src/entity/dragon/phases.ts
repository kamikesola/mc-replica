import type { Vec3 } from '../../control/physics'
import * as Mth from '../../terrain/worldgen/math/Mth'
import type { MobPlayer } from '../mob'
import type { Dragon, DragonWorld } from './dragon'
import type { DragonNode, DragonPath } from './graph'

/**
 * 末影龙的 11 个阶段（v35，原版 net.minecraft…enderdragon.phases，1.21.4）。同一时间只在一个阶段里，每个阶段说现在往哪飞、
 * 飞多快、什么时候换下一个。编号就是原版存档里的 DragonPhase。
 *
 *   绕圈 holding    沿着路口飞；每走完一条路抽签：1/(水晶数+3) 去落地，离门越近、水晶越少越可能去吐火球
 *   吐火球 strafing 追着玩家，64 格以内看得见 5 tick、又差不多对着他（10° 以内）就吐一颗，回去绕圈
 *   要落地 approach → 正在落 landing → 坐下 scanning
 *   坐着看 scanning 20 格以内有人：看他 25 tick 就吼；没人等 100 tick 就走，150 格内有人直接冲过去
 *   吼 attacking    40 tick，然后喷
 *   喷龙息 flaming  第 10 tick 地上出一团，喷到第 200 tick；喷过 4 次就起飞
 *   起飞 takeoff    离门 10 格以上了就绕圈
 *   冲过去 charging 到了（或者太远）再过 10 tick 绕圈
 *   死 dying        飞回门上面才真的死
 *   悬停 hover      刚造出来、还没有战斗管它的时候
 *
 * 和原版逐 tick 对过（tests/fixtures/dragon35.json 的 fly）。
 */

const f32 = Math.fround
const DEG = f32(0.017453292)
/** 原版 float 57.295776 */
const RAD = f32(57.295776)

export type PhaseName = 'holding' | 'strafing' | 'approach' | 'landing' | 'takeoff' | 'flaming' | 'scanning' | 'attacking' | 'charging' | 'dying' | 'hover'
export const PHASES: readonly PhaseName[] = ['holding', 'strafing', 'approach', 'landing', 'takeoff', 'flaming', 'scanning', 'attacking', 'charging', 'dying', 'hover']

const dist2 = (a: Vec3, b: Vec3) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2
/** 到了、或者离得太远（原版 10 格、150 格）：该换下一个点了 */
const passed = (to: Vec3 | null, p: Vec3) => {
  const d = to ? dist2(to, p) : 0
  return d < 100 || d > 22500
}

export abstract class Phase {
  /** 往哪飞；null 是不动 */
  target: Vec3 | null = null
  constructor(protected readonly d: Dragon) {}
  abstract readonly name: PhaseName
  /** 坐在门上的几个阶段（原版 isSitting）：翅膀扇得慢，箭射不进，挨够 50 点就飞走 */
  readonly sitting: boolean = false
  begin(): void {}
  end(): void {}
  tick(_w: DragonWorld): void {}
  crystalGone(_player: MobPlayer | null): void {}
  /** 上下每 tick 最多加多少劲（原版 getFlySpeed） */
  get flySpeed(): number {
    return f32(0.6)
  }
  /** 转弯的劲 */
  get turnSpeed(): number {
    const v = f32(f32(this.d.horizontalSpeed) + 1)
    return f32(f32(f32(0.7) / Math.min(v, 40)) / v)
  }
}

/** 沿着路口飞的几个阶段都要的：下一个点，高度再随便加 0..20 格 */
abstract class Flying extends Phase {
  protected path: DragonPath | null = null
  protected follow(): void {
    if (!this.path || this.path.done) return
    this.head(this.path.to)
    this.path.advance()
  }
  private head(n: DragonNode): void {
    this.target = { x: n.x, y: f32(n.y + f32(this.d.random.nextFloat() * 20)), z: n.z }
  }
  override begin(): void {
    this.path = null
    this.target = null
  }
  /** 绕圈的下一站：只在一圈里挑（外圈 12 个；或者中圈 8 个） */
  protected ring(n: number, inner: boolean): number {
    if (inner) return ((n - 12) & 7) + 12
    return ((n % 12) + 12) % 12
  }
}

/** 绕圈和吐火球共用：路走完了往前（或者往后）挑一个路口，1/8 的机会掉头飞对面 */
abstract class Circling extends Flying {
  private clockwise = false
  protected circle(inner: boolean): void {
    if (!this.path || this.path.done) {
      const from = this.d.nearestNode()
      let to = from
      if (this.d.random.nextInt(8) === 0) {
        this.clockwise = !this.clockwise
        to += 6
      }
      to += this.clockwise ? 1 : -1
      this.path = this.d.findPath(from, this.ring(to, inner))
      this.path?.advance()
    }
    this.follow()
  }
}

class Holding extends Circling {
  readonly name = 'holding'
  override tick(w: DragonWorld): void {
    if (passed(this.target, this.d.pos)) this.next(w)
  }
  private next(w: DragonWorld): void {
    const r = this.d.random
    if (this.path?.done) {
      const n = w.crystals()
      if (r.nextInt(n + 3) === 0) return this.d.setPhase('approach')
      const door = w.podium()
      const p = this.d.prey(w)
      const near = p ? dist2({ x: door.x + 0.5, y: door.y + 0.5, z: door.z + 0.5 }, p) / 512 : 64
      if (p && (r.nextInt(Math.trunc(near + 2)) === 0 || r.nextInt(n + 2) === 0)) return this.d.strafe(w, p)
    }
    this.circle(!w.fighting())
  }
  override crystalGone(p: MobPlayer | null): void {
    if (p?.targetable) this.d.strafe(null, p)
  }
}

export class Strafing extends Circling {
  readonly name = 'strafing'
  private charge = 0
  private prey: MobPlayer | null = null

  override begin(): void {
    super.begin()
    this.charge = 0
    this.prey = null
  }

  /** 飞到离他最近的路口，再飞到他头顶 */
  aim(p: MobPlayer): void {
    this.prey = p
    const d = this.d
    const from = d.nearestNode()
    const to = d.nearestNode(p)
    const [x, z] = [Math.floor(p.x), Math.floor(p.z)]
    const y = Math.floor(p.y + this.above(Math.hypot(x - d.pos.x, z - d.pos.z)))
    this.path = d.findPath(from, to, { x, y, z })
    if (this.path) {
      this.path.advance()
      this.follow()
    }
  }
  private above(flat: number): number {
    return Math.min(f32(0.4) + flat / 80 - 1, 10)
  }

  override tick(w: DragonWorld): void {
    const d = this.d
    const p = this.prey && (w.player ?? this.prey)
    if (!p) return d.setPhase('holding')
    if (this.path?.done) {
      const flat = Math.sqrt((p.x - d.pos.x) ** 2 + (p.z - d.pos.z) ** 2)
      this.target = { x: p.x, y: p.y + this.above(flat), z: p.z }
    }
    if (passed(this.target, d.pos)) this.circle(w.crystals() <= 0)
    if (dist2(p, d.pos) < 4096 && w.sees({ x: d.pos.x, y: d.eyeY, z: d.pos.z }, { x: p.x, y: p.eyeY, z: p.z })) {
      this.charge++
      const a = d.angleTo(p.x - d.pos.x, p.z - d.pos.z)
      if (this.charge >= 5 && a >= 0 && a < 10) {
        this.shoot(w, p)
        this.charge = 0
        while (this.path && !this.path.done) this.path.advance()
        d.setPhase('holding')
      }
    } else if (this.charge > 0) this.charge--
  }

  /** 从头后面一点吐出来，对着他身体中间 */
  private shoot(w: DragonWorld, p: MobPlayer): void {
    const { parts } = this.d
    const look = this.d.look(0)
    const h = parts.head
    const at = { x: h.x - look.x, y: h.y + 0.5 + 0.5, z: h.z - look.z }
    const to = { x: p.x - at.x, y: p.y + (p.height ?? 1.8) * 0.5 - at.y, z: p.z - at.z }
    const l = Math.sqrt(to.x ** 2 + to.y ** 2 + to.z ** 2)
    w.shoot(at, l < 1e-5 ? { x: 0, y: 0, z: 0 } : { x: to.x / l, y: to.y / l, z: to.z / l })
  }
}

class Approach extends Flying {
  readonly name = 'approach'
  override tick(w: DragonWorld): void {
    const d = this.d
    if (!passed(this.target, d.pos)) return
    if (!this.path || this.path.done) {
      const from = d.nearestNode()
      const door = w.podium()
      const p = d.prey(w)
      let to: number
      if (p) {
        // 从玩家的对面落下来
        const l = Math.sqrt(p.x * p.x + p.z * p.z)
        const [x, z] = l < 1e-5 ? [0, 0] : [p.x / l, p.z / l]
        to = d.nearestNode({ x: -x * 40, y: 105, z: -z * 40 })
      } else to = d.nearestNode({ x: 40, y: door.y, z: 0 })
      this.path = d.findPath(from, to, door)
      this.path?.advance()
    }
    this.follow()
    if (this.path?.done) d.setPhase('landing')
  }
}

class Landing extends Phase {
  readonly name = 'landing'
  override begin(): void {
    this.target = null
  }
  override tick(w: DragonWorld): void {
    if (!this.target) {
      const p = w.podium()
      this.target = { x: p.x + 0.5, y: p.y, z: p.z + 0.5 }
    }
    if (dist2(this.target, this.d.pos) < 1) {
      this.d.phaseOf<Flaming>('flaming').rounds = 0
      this.d.setPhase('scanning')
    }
  }
  override get flySpeed(): number {
    return 1.5
  }
  override get turnSpeed(): number {
    const v = f32(f32(this.d.horizontalSpeed) + 1)
    return f32(Math.min(v, 40) / v)
  }
}

class Takeoff extends Flying {
  readonly name = 'takeoff'
  private fresh = false
  override begin(): void {
    super.begin()
    this.fresh = true
  }
  override tick(w: DragonWorld): void {
    const d = this.d
    const door = w.podium()
    if (this.fresh || !this.path) {
      this.fresh = false
      const from = d.nearestNode()
      const v = d.look(d.headPitch(w))
      const to = d.nearestNode({ x: -v.x * 40, y: 105, z: -v.z * 40 })
      this.path = d.findPath(from, this.ring(to, w.crystals() <= 0))
      this.path?.advance()
      this.follow()
    } else if (dist2({ x: door.x + 0.5, y: door.y + 0.5, z: door.z + 0.5 }, d.pos) >= 100) d.setPhase('holding')
  }
}

abstract class Sitting extends Phase {
  override readonly sitting: boolean = true
}

export class Flaming extends Sitting {
  readonly name = 'flaming'
  /** 喷了多久、这次落下来喷第几轮 */
  time = 0
  rounds = 0
  private stop: (() => void) | null = null
  override begin(): void {
    this.time = 0
    this.rounds++
  }
  override end(): void {
    this.stop?.()
    this.stop = null
  }
  override tick(w: DragonWorld): void {
    if (++this.time >= 200) return this.d.setPhase(this.rounds >= 4 ? 'takeoff' : 'scanning')
    if (this.time !== 10) return
    const { pos, parts } = this.d
    const h = parts.head
    const l = Math.sqrt((h.x - pos.x) ** 2 + (h.z - pos.z) ** 2)
    const [dx, dz] = l < 1e-5 ? [0, 0] : [(h.x - pos.x) / l, (h.z - pos.z) / l]
    const x = h.x + (dx * 5) / 2
    const z = h.z + (dz * 5) / 2
    // 从嘴往下找到地面；一直是空的就在嘴这么高
    const mouth = h.y + 0.5
    let y = mouth
    while (w.isAir(Math.floor(x), Math.floor(y), Math.floor(z)))
      if (--y < 0) {
        y = mouth
        break
      }
    this.stop = w.breathe({ x, y: Math.floor(y) + 1, z })
  }
}

class Scanning extends Sitting {
  readonly name = 'scanning'
  private time = 0
  override begin(): void {
    this.time = 0
  }
  override tick(w: DragonWorld): void {
    const d = this.d
    this.time++
    const p = d.prey(w, 20, 10)
    if (p) {
      if (this.time > 25) return d.setPhase('attacking')
      const a = d.angleTo(p.x - d.pos.x, p.z - d.pos.z)
      if (a >= 0 && a <= 10) return
      // 转过去看他
      const h = d.parts.head
      const [x, z] = [p.x - h.x, p.z - h.z]
      const turn = Mth.clamp(wrap(180 - Mth.atan2(x, z) * RAD_D - d.yaw), -100, 100)
      d.turn = f32(d.turn * f32(0.8))
      const v = f32(f32(Math.sqrt(x * x + z * z)) + 1)
      d.turn = f32(d.turn + f32(f32(turn) * f32(f32(f32(0.7) / Math.min(v, 40)) / v)))
      d.yaw = f32(d.yaw + d.turn)
    } else if (this.time >= 100) {
      const far = d.prey(w, 150)
      d.setPhase('takeoff')
      if (far) {
        d.setPhase('charging')
        d.phaseOf('charging').target = { x: far.x, y: far.y, z: far.z }
      }
    }
  }
}
const RAD_D = 57.2957763671875
/** 原版 double 版的 wrapDegrees */
const wrap = (v: number): number => {
  v %= 360
  if (v >= 180) v -= 360
  if (v < -180) v += 360
  return v
}

class Attacking extends Sitting {
  readonly name = 'attacking'
  private time = 0
  override begin(): void {
    this.time = 0
  }
  override tick(): void {
    if (this.time++ >= 40) this.d.setPhase('flaming')
  }
}

class Charging extends Phase {
  readonly name = 'charging'
  private after = 0
  override begin(): void {
    this.target = null
    this.after = 0
  }
  override tick(): void {
    if (!this.target || (this.after > 0 && this.after++ >= 10)) return this.d.setPhase('holding')
    if (passed(this.target, this.d.pos)) this.after++
  }
  override get flySpeed(): number {
    return 3
  }
}

class Dying extends Phase {
  readonly name = 'dying'
  override begin(): void {
    this.target = null
  }
  override tick(w: DragonWorld): void {
    if (!this.target) {
      const p = w.podium()
      this.target = { x: p.x + 0.5, y: p.y, z: p.z + 0.5 }
    }
    this.d.vitals.health = passed(this.target, this.d.pos) ? 0 : 1
  }
  override get flySpeed(): number {
    return 3
  }
}

class Hover extends Phase {
  readonly name = 'hover'
  override readonly sitting = true
  override begin(): void {
    this.target = null
  }
  override tick(): void {
    this.target ??= { ...this.d.pos }
  }
  override get flySpeed(): number {
    return 1
  }
}

const MAKE: Record<PhaseName, new (d: Dragon) => Phase> = {
  holding: Holding,
  strafing: Strafing,
  approach: Approach,
  landing: Landing,
  takeoff: Takeoff,
  flaming: Flaming,
  scanning: Scanning,
  attacking: Attacking,
  charging: Charging,
  dying: Dying,
  hover: Hover
}
export const makePhase = (name: PhaseName, d: Dragon): Phase => new MAKE[name](d)
export { DEG, RAD }
