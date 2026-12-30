import * as THREE from 'three'
import { Crystal } from '../entity/dragon/crystal'
import type { DragonPart } from '../entity/dragon/dragon'
import type { ItemFrame } from '../entity/itemFrame'
import { BlockType, NAME_BY_STATE } from '../terrain/blocks'
import type { Mob } from '../entity/mob'
import { isRail, isSlope, shapeOf } from '../terrain/rails'
import { ThrownItem } from '../entity/thrown'
import { raycast, type RayHit } from './raycast'
import type { Person } from './person'
import { lineOfSight, rayBox } from '../entity/clip'
import { Mob as MobClass } from '../entity/mob'
import { Minecart } from '../entity/cart'
import { Boat } from '../entity/boat'
import { ItemFrame as Frame } from '../entity/itemFrame'
import { Person as PersonClass } from './person'
import type { Claim } from '../net/messages'
import type { Vec3 } from './physics'

/** 一个人的准星对着什么（v42 从 Control 里搬出来）：方块、生物、别的人、车船、火球、龙、展示框，最近的算数 */
export class Aim {
  constructor(private readonly me: Person) {}

  /** 准星打在方块面上的那一点（世界坐标，v9） */
  hit: [number, number, number] = [0, 0, 0]
  /** 准星对着的动物（v11）：比方块近时它优先，左键打它、右键剪毛 / 挤奶 */
  mobTarget: Mob | null = null
  /** v30：准星对着的大火球（恶魂吐的）：左键打回去 */
  ballTarget: ThrownItem | null = null
  /** v35：准星对着的末影龙的一块、末影水晶 */
  dragonTarget: DragonPart | Crystal | null = null
  /** v36：准星对着的展示框 */
  frameTarget: ItemFrame | null = null
  /** 准星对准的方块 */
  target: RayHit | null = null

  /** 准星对着的另一个人（v42） */
  personTarget: Person | null = null

  /** 什么都没对着（睡着了、换地方的时候） */
  clear(): void {
    this.target = this.mobTarget = this.me.vehicles.target = this.ballTarget = this.dragonTarget = this.frameTarget = this.personTarget = null
  }

  /** 射线从眼睛出发（不带摇晃），方向是头的朝向；t：两个 tick 之间走到哪了（0..1） */
  update(t: number): void {
    if (this.me.bed.sleeping) {
      return this.clear()
    }
    const p = this.me.player
    let personAt = Infinity
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.me.head.quaternion)
    const ox = p.prevPos.x + (p.pos.x - p.prevPos.x) * t
    const oy = p.prevPos.y + (p.pos.y - p.prevPos.y) * t + this.me.prevEye + (this.me.eye - this.me.prevEye) * t
    const oz = p.prevPos.z + (p.pos.z - p.prevPos.z) * t
    this.target = raycast(ox, oy, oz, dir.x, dir.y, dir.z, this.me.reach, this.solid)
    // 射线打在面上的那一点（v9：放台阶、楼梯、门时要知道点在面上哪个位置）
    if (this.target) this.hit = [ox + dir.x * this.target.distance, oy + dir.y * this.target.distance, oz + dir.z * this.target.distance]
    // v11：动物比方块近就选动物（攻击距离 3，创造模式 5；原版 entity_interaction_range）
    const reach = Math.min(this.me.mode === 'creative' ? 5 : 3, this.target?.distance ?? Infinity)
    const mob = this.me.entities.pick({ x: ox, y: oy, z: oz }, dir, reach)
    // v25：矿车也一样；自己坐着的那辆点不到
    const cart = this.me.entities.fleet.pick({ x: ox, y: oy, z: oz }, dir, reach, this.me.player)
    // v38：和自己坐一条船的点不到；v39：自己骑着的马也点不到
    const mate = mob && ((this.me.vehicles.riding as object | null) === mob.mob || this.me.vehicles.riding?.riders.includes(mob.mob))
    this.mobTarget = mob && !mate && !(cart && cart.dist < mob.dist) ? mob.mob : null
    this.me.vehicles.target = this.mobTarget ? null : (cart?.what ?? null)
    // v42：别的人也一样点得着
    this.personTarget = null
    for (const p of this.me.realm.living) {
      const d = p === this.me || p.vehicles.riding === this.me.vehicles.riding && p.vehicles.riding ? null : rayBox({ x: ox, y: oy, z: oz }, dir, p.box)
      if (d === null || d > reach || d >= ((this.mobTarget ? mob?.dist : cart?.dist) ?? Infinity) || d >= personAt) continue
      personAt = d
      this.personTarget = p
    }
    if (this.personTarget) this.mobTarget = this.me.vehicles.target = null
    // v30：大火球
    const near = this.personTarget ? personAt : ((this.mobTarget ? mob?.dist : cart?.dist) ?? Infinity)
    const ball = this.me.realm.projectiles.pick({ x: ox, y: oy, z: oz }, dir, Math.min(reach, near))
    this.ballTarget = ball?.ball ?? null
    if (ball) this.mobTarget = this.me.vehicles.target = this.personTarget = null
    // v35：龙的一块、水晶
    const big = this.me.realm.dragons.pick({ x: ox, y: oy, z: oz }, dir, Math.min(reach, ball?.dist ?? near))
    this.dragonTarget = big?.what ?? null
    if (big) this.mobTarget = this.me.vehicles.target = this.ballTarget = this.personTarget = null
    // v36：展示框：贴在墙上，比墙近一点点
    const taken = this.mobTarget || this.personTarget || this.me.vehicles.target || this.ballTarget || this.dragonTarget
    this.frameTarget = taken ? null : (this.me.realm.frames.pick({ x: ox, y: oy, z: oz }, dir, reach)?.what ?? null)
    if (taken || this.frameTarget) this.target = null
  }

  /** 要告诉主人的：准星对着什么（v46）。idOf：这样东西的编号；说不清的（龙的一块）返回 null，让主人自己算 */
  claim(idOf: (o: object) => number): Claim | null {
    const o = this.mobTarget ?? this.personTarget ?? this.me.vehicles.target ?? this.ballTarget ?? this.frameTarget ?? (this.dragonTarget instanceof Crystal ? this.dragonTarget : null)
    if (o) return { id: idOf(o) }
    const t = this.target
    return t && { block: [t.x, t.y, t.z, t.nx, t.ny, t.nz, ...this.hit] }
  }

  /**
   * 客人说他点的是这个（v46）。他看见的生物比这边慢一个来回，照这边算就老打不着，所以听他的（原版也是）；
   * 但是得够得着、中间没隔着东西。不信就还用这边算好的
   */
  believe(c: Claim, thing: (id: number) => object | null): void {
    const { me } = this
    const eye = me.eyePosition
    const { shape } = me.realm.world
    if ('id' in c) {
      const o = Number.isInteger(c.id) ? thing(c.id) : null
      if (!o || o === me || o === me.vehicles.riding) return
      const box = o instanceof PersonClass || o instanceof MobClass || o instanceof Minecart || o instanceof Boat ? o.box : null
      const at = box ? { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, z: (box.minZ + box.maxZ) / 2 } : o instanceof Frame ? { x: o.x + 0.5, y: o.y + 0.5, z: o.z + 0.5 } : (o as { pos?: Vec3 }).pos
      if (!at) return
      const far = (v: number, lo: number, hi: number) => Math.max(lo - v, 0, v - hi)
      const d = box ? Math.hypot(far(eye.x, box.minX, box.maxX), far(eye.y, box.minY, box.maxY), far(eye.z, box.minZ, box.maxZ)) : Math.hypot(eye.x - at.x, eye.y - at.y, eye.z - at.z)
      if (d > (me.mode === 'creative' ? 5 : 3) + TRUST || (!(o instanceof Frame) && !lineOfSight(shape, eye, at))) return
      if (o instanceof MobClass ? o.dead || o.removed : o instanceof PersonClass && (o.vitals.dead || !o.spawned)) return
      this.clear()
      if (o instanceof MobClass) this.mobTarget = o
      else if (o instanceof PersonClass) this.personTarget = o
      else if (o instanceof Minecart || o instanceof Boat) me.vehicles.target = o
      else if (o instanceof ThrownItem) this.ballTarget = o
      else if (o instanceof Frame) this.frameTarget = o
      else if (o instanceof Crystal) this.dragonTarget = o
      return
    }
    const b = c.block
    if (!Array.isArray(b) || b.length !== 9 || !b.every((v) => Number.isFinite(v))) return
    const [x, y, z, nx, ny, nz, hx, hy, hz] = b
    const d = { x: hx - eye.x, y: hy - eye.y, z: hz - eye.z }
    const l = Math.hypot(d.x, d.y, d.z)
    if (l < 1e-6 || l > me.reach + 1) return
    // 往他说的那一点看过去：碰到的得是同一格、同一面
    const t = raycast(eye.x, eye.y, eye.z, d.x / l, d.y / l, d.z / l, l + 0.01, this.solid)
    if (!t || t.x !== x || t.y !== y || t.z !== z || t.nx !== nx || t.ny !== ny || t.nz !== nz) return
    this.clear()
    this.target = t
    this.hit = [hx, hy, hz]
  }

  /** 准星停在这一格上吗 */
  private readonly solid = (x: number, y: number, z: number): boolean | number => {
    const b = this.me.terrain.getBlock(x, y, z)
    return b !== null && b !== BlockType.air && !isPureFluid(b) && outline(b)
  }
}

/** 客人说的比这边算的远多少还信（格，和原版服务端一样）：他看见的是早一点的样子 */
const TRUST = 3

/** 只是水或岩浆（不是含水的方块）：准星穿过去（v9：含水的楼梯、海草也能选中了） */
export const isPureFluid = (s: number): boolean => NAME_BY_STATE[s] === 'minecraft:water' || NAME_BY_STATE[s] === 'minecraft:lava'

/** 准星认的形状有多高：铁轨很矮，上面的矿车才点得到（原版 BaseRailBlock.getShape）；别的方块还是按整格算 */
export const outline = (s: number): number => (!isRail(s) ? 1 : isSlope(shapeOf(s)) ? 0.5 : 0.125)
