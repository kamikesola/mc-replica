import { AABB, type ShapeFn, type Vec3 } from '../control/physics'
import type { ItemStack } from '../items/items'
import { boxContains, clipBlocks, type ClipHit, segmentBox } from './clip'

/**
 * 扔出去的东西（v18，原版 ThrowableItemProjectile）：鸡蛋、雪球、附魔之瓶。
 *
 * 和箭不一样的地方：先算重力和阻力，再走（箭是走完才算）；碰到东西就没了，不会插在地里。
 * 每 tick：竖直速度 − 重力（鸡蛋、雪球 0.03，附魔之瓶 0.07）→ 速度 × 0.99（上一 tick 结束时在水里就 × 0.8）→
 * 沿着速度连一条线，先碰到方块还是生物（碰撞箱扩 0.3）就砸在那里。
 * 轨迹用原版服务端对照过（tests/fixtures/xp18.json 的 throw）。
 *
 * v22：发射器喷的火焰弹也是它（原版 SmallFireball）：没有重力，反而每 tick 沿着飞的方向加速 0.1，所以越飞越快，最后停在 1.9 左右。
 * 对照在 tests/fixtures/machines22.json 的 ball。
 *
 * v30：恶魂的大火球（原版 LargeFireball）：和小的一样飞，1 格见方；能打回去（deflect），打中了炸一下。
 *
 * v35：末影龙的火球：飞法和大火球一样，打不回去；砸到东西留一团龙息（control/dragons.ts 的 fireball）。
 *
 * v36：潜影贝的导弹也算扔出来的，可是自己会拐弯：entity/shulker.ts 的 ShulkerBullet。
 *
 * v41：凋灵的头颅：飞法和火球一样，蓝的那种慢得多；砸到了怎样在 control/projectiles.ts 的 skull。
 *
 * v26：喷溅药水、滞留药水：砸碎以后的事在 entity/splash.ts。
 * v27：末影珍珠：和雪球一样飞，砸到哪人就到哪（control/person.ts 的 pearlHit）。
 */

export type ThrownKind = 'egg' | 'snowball' | 'experience_bottle' | 'small_fireball' | 'fireball' | 'splash_potion' | 'lingering_potion' | 'ender_pearl' | 'dragon_fireball' | 'shulker_bullet' | 'wither_skull' | 'llama_spit'

/** 扔的力度、往上抬多少度、重力（原版 EggItem / SnowballItem / ExperienceBottleItem 和各自的 getDefaultGravity） */
export const THROWN: Record<ThrownKind, { speed: number; lift: number; gravity: number; size?: number }> = {
  egg: { speed: 1.5, lift: 0, gravity: 0.03 },
  snowball: { speed: 1.5, lift: 0, gravity: 0.03 },
  experience_bottle: { speed: 0.7, lift: 20, gravity: 0.07 },
  small_fireball: { speed: 1, lift: 0, gravity: 0, size: 0.3125 },
  fireball: { speed: 1, lift: 0, gravity: 0, size: 1 },
  dragon_fireball: { speed: 1, lift: 0, gravity: 0, size: 1 },
  splash_potion: { speed: 0.5, lift: 20, gravity: 0.05 },
  lingering_potion: { speed: 0.5, lift: 20, gravity: 0.05 },
  ender_pearl: { speed: 1.5, lift: 0, gravity: 0.03 },
  shulker_bullet: { speed: 0, lift: 0, gravity: 0, size: 0.3125 },
  wither_skull: { speed: 1, lift: 0, gravity: 0, size: 0.3125 },
  /** v51 */
  llama_spit: { speed: 1.5, lift: 0, gravity: 0.06 }
}

export const thrownKind = (item: string | undefined): ThrownKind | null => {
  const n = item?.replace('minecraft:', '')
  return n && !/fireball$|bullet$|^wither_skull$|_spit$/.test(n) && n in THROWN ? (n as ThrownKind) : null
}

export interface ThrownTarget {
  pos: Vec3
  width: number
  height: number
  /** v36：占的地方不是“脚下中心 + 宽高”的（潜影贝）写在这里 */
  box?: AABB
  /** 被砸中（鸡蛋、雪球伤害是 0：不掉血，但会往后退一下） */
  hurtByThrown?(t: ThrownItem): void
}

export interface ThrownWorld {
  shape: ShapeFn
  /** 这一点在水里吗 */
  inWater(x: number, y: number, z: number): boolean
  /** v36：潜影贝的导弹挑方向的时候看旁边是不是空的 */
  block?(x: number, y: number, z: number): number
  /** t：哪一个在问（v30：火球不撞火球） */
  targets(t?: ThrownItem): ThrownTarget[]
  /** v42：砸中了，马上要扣血 */
  onHitTarget?(t: ThrownItem, target: ThrownTarget): void
  /** 砸到东西了（在 t.pos） */
  onHit(t: ThrownItem, hit: ThrownHit): void
}

/** 砸到了什么：生物，或者方块（点到的那一面的方向） */
export type ThrownHit = { target: ThrownTarget } | { x: number; y: number; z: number; nx: number; ny: number; nz: number }

const SIZE = 0.25
const f32 = Math.fround

export class ThrownItem {
  pos: Vec3
  prevPos: Vec3
  velocity: Vec3 = { x: 0, y: 0, z: 0 }
  removed = false
  private leftOwner = false
  private wet = false
  /** v30：大火球炸多大（原版 ExplosionPower） */
  power = 1
  /** v41：蓝色的凋灵头颅（原版 dangerous）：飞得慢，炸得开硬方块 */
  blue = false

  constructor(
    readonly kind: ThrownKind,
    x: number,
    y: number,
    z: number,
    public owner: ThrownTarget | null,
    /** v26：扔的是哪瓶药水 */
    readonly stack: ItemStack | null = null
  ) {
    this.pos = { x, y, z }
    this.prevPos = { x, y, z }
  }

  get item(): string {
    return this.kind === 'llama_spit' || this.kind === 'dragon_fireball' || this.kind === 'shulker_bullet' || this.kind === 'wither_skull' ? this.kind : this.isFire ? 'minecraft:fire_charge' : `minecraft:${this.kind}`
  }

  /** 火球：没有重力，越飞越快 */
  get isFire(): boolean {
    return this.kind === 'small_fireball' || this.kind === 'fireball' || this.kind === 'dragon_fireball' || this.kind === 'wither_skull'
  }

  /** v30：打回去（原版 ProjectileDeflection.AIM_DEFLECT）：朝着打它的人看的方向飞，从此算他的；速度从 1 重新加起 */
  deflect(look: Vec3 | null, by: ThrownTarget | null): void {
    if (look) {
      const l = Math.hypot(look.x, look.y, look.z) || 1
      this.velocity = { x: look.x / l, y: look.y / l, z: look.z / l }
    }
    this.owner = by
  }

  /** 原版 Projectile.shoot：和箭一样，方向归一化 + 一点散布，乘速度 */
  shoot(dx: number, dy: number, dz: number, speed: number, inaccuracy: number, random: () => number): void {
    const l = Math.hypot(dx, dy, dz)
    const tri = () => 0.0172275 * inaccuracy * (random() - random())
    this.velocity = { x: (dx / l + tri()) * speed, y: (dy / l + tri()) * speed, z: (dz / l + tri()) * speed }
  }

  private box(): AABB {
    const s = THROWN[this.kind].size ?? SIZE
    return AABB.body(this.pos, s, s)
  }

  /** 碰撞箱碰到水面以下就算（原版 updateFluidHeightAndDoFluidPushing）；v30 以前只看底面中间那一点，大火球差得多 */
  private touchesWater(w: ThrownWorld): boolean {
    const b = this.box().deflate(0.001)
    for (let x = Math.floor(b.minX); x < Math.ceil(b.maxX); x++)
      for (let y = Math.floor(b.minY); y < Math.ceil(b.maxY); y++) for (let z = Math.floor(b.minZ); z < Math.ceil(b.maxZ); z++) if (w.inWater(x + 0.5, Math.max(y, b.minY), z + 0.5)) return true
    return false
  }

  tick(w: ThrownWorld): void {
    this.prevPos = { ...this.pos }
    const v = this.velocity
    const ball = this.isFire
    const spit = this.kind === 'llama_spit'
    const drag = f32(this.wet ? 0.8 : this.blue ? 0.73 : ball ? 0.95 : 0.99)
    // 火焰弹：沿着飞的方向加速
    const push = ball ? 0.1 / (Math.hypot(v.x, v.y, v.z) || 1) : 0
    const slow = () => {
      v.x = (v.x + v.x * push) * drag
      v.y = (v.y + v.y * push - (spit ? 0 : THROWN[this.kind].gravity)) * drag
      v.z = (v.z + v.z * push) * drag
    }
    if (!spit) slow()
    const from = this.prevPos
    const to = { x: from.x + v.x, y: from.y + v.y, z: from.z + v.z }
    const block = clipBlocks(w.shape, from, to)
    const end = block ? { x: block.x, y: block.y, z: block.z } : to
    const hit = this.findTarget(w, from, end)
    this.pos = hit ? hit.at : end
    this.wet = this.touchesWater(w)
    if (!this.leftOwner && this.owner) {
      const o = this.owner
      const a = this.box().expandTowards(v.x, v.y, v.z)
      const grown = new AABB(a.minX - 1, a.minY - 1, a.minZ - 1, a.maxX + 1, a.maxY + 1, a.maxZ + 1)
      if (!grown.intersects(AABB.body(o.pos, o.width, o.height))) this.leftOwner = true
    }
    if (hit || block) {
      if (hit) w.onHitTarget?.(this, hit.target)
      if (!this.stack) hit?.target.hurtByThrown?.(this) // v26：药水瓶砸不疼人，看里面是什么
      w.onHit(this, hit ? { target: hit.target } : { x: block!.bx, y: block!.by, z: block!.bz, ...hitFace(w.shape, block!, v) })
      this.removed = true
    } else if (spit) {
      // v51：羊驼的口水先走再慢下来，进了水、陷在方块里就没了（原版 LlamaSpit.tick）
      slow()
      v.y -= THROWN.llama_spit.gravity
      if (this.wet || this.smothered(w)) this.removed = true
    }
  }
  /** 占着的格子里一格空气都没有 */
  private smothered(w: ThrownWorld): boolean {
    if (!w.block) return false
    const b = this.box()
    for (let x = Math.floor(b.minX); x <= Math.floor(b.maxX); x++)
      for (let y = Math.floor(b.minY); y <= Math.floor(b.maxY); y++) for (let z = Math.floor(b.minZ); z <= Math.floor(b.maxZ); z++) if (w.block(x, y, z) === 0) return false
    return true
  }

  private findTarget(w: ThrownWorld, from: Vec3, to: Vec3): { target: ThrownTarget; at: Vec3 } | null {
    const dx = to.x - from.x
    const dy = to.y - from.y
    const dz = to.z - from.z
    let best: { target: ThrownTarget; at: Vec3 } | null = null
    let bestT = Infinity
    for (const t of w.targets(this)) {
      if (t === this.owner && !this.leftOwner) continue
      const h = t.width / 2 + 0.3
      const box = t.box?.inflate(0.3, 0.3, 0.3) ?? new AABB(t.pos.x - h, t.pos.y - 0.3, t.pos.z - h, t.pos.x + h, t.pos.y + t.height + 0.3, t.pos.z + h)
      const k = boxContains(box, from) ? 0 : segmentBox(from, dx, dy, dz, box)
      if (k !== null && k < bestT) {
        bestT = k
        best = { target: t, at: { x: from.x + dx * k, y: from.y + dy * k, z: from.z + dz * k } }
      }
    }
    return best
  }
}

/** 撞到的是哪一面：撞上的点在哪个盒子的哪个面上，而且是迎着飞过来的 */
export function hitFace(shape: ShapeFn, h: Omit<ClipHit, 't'>, v: Vec3): { nx: number; ny: number; nz: number } {
  const [x, y, z] = [h.x - h.bx, h.y - h.by, h.z - h.bz]
  const on = (a: number, b: number) => Math.abs(a - b) < 1e-6
  for (const b of shape(h.bx, h.by, h.bz)) {
    if (x < b.minX - 1e-6 || x > b.maxX + 1e-6 || y < b.minY - 1e-6 || y > b.maxY + 1e-6 || z < b.minZ - 1e-6 || z > b.maxZ + 1e-6) continue
    if (v.x && on(x, v.x > 0 ? b.minX : b.maxX)) return { nx: -Math.sign(v.x), ny: 0, nz: 0 }
    if (v.y && on(y, v.y > 0 ? b.minY : b.maxY)) return { nx: 0, ny: -Math.sign(v.y), nz: 0 }
    if (v.z && on(z, v.z > 0 ? b.minZ : b.maxZ)) return { nx: 0, ny: 0, nz: -Math.sign(v.z) }
  }
  return { nx: 0, ny: 1, nz: 0 }
}

/** 一个鸡蛋砸出几只小鸡（原版 ThrownEgg.onHit）：1/8 的概率有 1 只，其中 1/32 是 4 只 */
export function chicksFromEgg(random: () => number = Math.random): number {
  if (Math.floor(random() * 8) !== 0) return 0
  return Math.floor(random() * 32) === 0 ? 4 : 1
}

/** 附魔之瓶砸碎给多少经验：3 + 两次 0..4 */
export const bottleXp = (random: () => number = Math.random): number => 3 + Math.floor(random() * 5) + Math.floor(random() * 5)
