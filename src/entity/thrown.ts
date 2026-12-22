import { AABB, type ShapeFn, type Vec3 } from '../control/physics'
import { boxContains, clipBlocks, segmentBox } from './clip'

/**
 * 扔出去的东西（v18，原版 ThrowableItemProjectile）：鸡蛋、雪球、附魔之瓶。
 *
 * 和箭不一样的地方：先算重力和阻力，再走（箭是走完才算）；碰到东西就没了，不会插在地里。
 * 每 tick：竖直速度 − 重力（鸡蛋、雪球 0.03，附魔之瓶 0.07）→ 速度 × 0.99（上一 tick 结束时在水里就 × 0.8）→
 * 沿着速度连一条线，先碰到方块还是生物（碰撞箱扩 0.3）就砸在那里。
 * 轨迹用原版服务端对照过（tests/fixtures/xp18.json 的 throw）。
 */

export type ThrownKind = 'egg' | 'snowball' | 'experience_bottle'

/** 扔的力度、往上抬多少度、重力（原版 EggItem / SnowballItem / ExperienceBottleItem 和各自的 getDefaultGravity） */
export const THROWN: Record<ThrownKind, { speed: number; lift: number; gravity: number }> = {
  egg: { speed: 1.5, lift: 0, gravity: 0.03 },
  snowball: { speed: 1.5, lift: 0, gravity: 0.03 },
  experience_bottle: { speed: 0.7, lift: 20, gravity: 0.07 }
}

export const thrownKind = (item: string | undefined): ThrownKind | null => {
  const n = item?.replace('minecraft:', '')
  return n && n in THROWN ? (n as ThrownKind) : null
}

export interface ThrownTarget {
  pos: Vec3
  width: number
  height: number
  /** 被砸中（鸡蛋、雪球伤害是 0：不掉血，但会往后退一下） */
  hurtByThrown?(t: ThrownItem): void
}

export interface ThrownWorld {
  shape: ShapeFn
  /** 这一点在水里吗 */
  inWater(x: number, y: number, z: number): boolean
  targets(): ThrownTarget[]
  /** 砸到东西了（在 t.pos） */
  onHit(t: ThrownItem): void
}

const SIZE = 0.25
const f32 = Math.fround

export class ThrownItem {
  pos: Vec3
  prevPos: Vec3
  velocity: Vec3 = { x: 0, y: 0, z: 0 }
  removed = false
  private leftOwner = false
  private wet = false

  constructor(
    readonly kind: ThrownKind,
    x: number,
    y: number,
    z: number,
    readonly owner: ThrownTarget | null
  ) {
    this.pos = { x, y, z }
    this.prevPos = { x, y, z }
  }

  get item(): string {
    return `minecraft:${this.kind}`
  }

  /** 原版 Projectile.shoot：和箭一样，方向归一化 + 一点散布，乘速度 */
  shoot(dx: number, dy: number, dz: number, speed: number, inaccuracy: number, random: () => number): void {
    const l = Math.hypot(dx, dy, dz)
    const tri = () => 0.0172275 * inaccuracy * (random() - random())
    this.velocity = { x: (dx / l + tri()) * speed, y: (dy / l + tri()) * speed, z: (dz / l + tri()) * speed }
  }

  private box(): AABB {
    return AABB.body(this.pos, SIZE, SIZE)
  }

  tick(w: ThrownWorld): void {
    this.prevPos = { ...this.pos }
    const v = this.velocity
    const drag = f32(this.wet ? 0.8 : 0.99)
    v.x *= drag
    v.y = (v.y - THROWN[this.kind].gravity) * drag
    v.z *= drag
    const from = this.prevPos
    const to = { x: from.x + v.x, y: from.y + v.y, z: from.z + v.z }
    const block = clipBlocks(w.shape, from, to)
    const end = block ? { x: block.x, y: block.y, z: block.z } : to
    const hit = this.findTarget(w, from, end)
    this.pos = hit ? hit.at : end
    this.wet = w.inWater(this.pos.x, this.pos.y, this.pos.z)
    if (!this.leftOwner && this.owner) {
      const o = this.owner
      const a = this.box().expandTowards(v.x, v.y, v.z)
      const grown = new AABB(a.minX - 1, a.minY - 1, a.minZ - 1, a.maxX + 1, a.maxY + 1, a.maxZ + 1)
      if (!grown.intersects(AABB.body(o.pos, o.width, o.height))) this.leftOwner = true
    }
    if (hit || block) {
      hit?.target.hurtByThrown?.(this)
      w.onHit(this)
      this.removed = true
    }
  }

  private findTarget(w: ThrownWorld, from: Vec3, to: Vec3): { target: ThrownTarget; at: Vec3 } | null {
    const dx = to.x - from.x
    const dy = to.y - from.y
    const dz = to.z - from.z
    let best: { target: ThrownTarget; at: Vec3 } | null = null
    let bestT = Infinity
    for (const t of w.targets()) {
      if (t === this.owner && !this.leftOwner) continue
      const h = t.width / 2 + 0.3
      const box = new AABB(t.pos.x - h, t.pos.y - 0.3, t.pos.z - h, t.pos.x + h, t.pos.y + t.height + 0.3, t.pos.z + h)
      const k = boxContains(box, from) ? 0 : segmentBox(from, dx, dy, dz, box)
      if (k !== null && k < bestT) {
        bestT = k
        best = { target: t, at: { x: from.x + dx * k, y: from.y + dy * k, z: from.z + dz * k } }
      }
    }
    return best
  }
}

/** 一个鸡蛋砸出几只小鸡（原版 ThrownEgg.onHit）：1/8 的概率有 1 只，其中 1/32 是 4 只 */
export function chicksFromEgg(random: () => number = Math.random): number {
  if (Math.floor(random() * 8) !== 0) return 0
  return Math.floor(random() * 32) === 0 ? 4 : 1
}

/** 附魔之瓶砸碎给多少经验：3 + 两次 0..4 */
export const bottleXp = (random: () => number = Math.random): number => 3 + Math.floor(random() * 5) + Math.floor(random() * 5)
