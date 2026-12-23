import { AABB, type ShapeFn, type Vec3 } from '../control/physics'
import { clipBlocks } from './clip'
import { moveEntity, slide, stuckIn } from './move'
import { FLUIDS, FluidKind, NAME_BY_STATE, propOf, withState } from '../terrain/blocks'
import { canLandIn, hardened, isAnvil, isFree, isPowder, touchesWater, wornAnvil } from '../terrain/falling'

/**
 * 正在往下掉的方块（v22，原版 FallingBlockEntity，1.21.4）。
 *
 * 和点着的 TNT 几乎一样的运动（0.98 见方，重力 0.04，空气阻力 0.98），差别在落地的那一刻：
 *   落到的那一格能替换（空气、草、一层雪、水……），脚下又托得住 → 变回方块
 *   不行（火把、台阶、箱子、灵魂沙……）→ 掉成物品。所以拿一根火把垫着就能拆掉整根沙柱
 *   混凝土粉末：掉进水里马上变硬；掉得太快，一步跨过了水面也算
 *   铁砧：砸到活的东西，每掉一格 2 点伤害（最多 40），砸的时候可能裂开
 * 掉了 600 tick 还没落地（卡在蜘蛛网里），或者掉出世界：变成物品。
 *
 * 位置、落地的结果和原版服务端逐 tick 对照过（tests/fixtures/machines22.json）。
 */

export const FALLING_SIZE = { width: 0.98, height: Math.fround(0.98) }
const f32 = Math.fround

export interface FallingLiving {
  pos: Vec3
  width: number
  height: number
  hurt(amount: number): void
}

export interface FallingBlockWorld {
  shape: ShapeFn
  block(x: number, y: number, z: number): number
  get(x: number, y: number, z: number): number | null
  readonly minY: number
  readonly maxY: number
  /** 放得住吗（原版 canSurvive） */
  survives(x: number, y: number, z: number, s: number): boolean
  /** 铁砧能砸到的 */
  living(): FallingLiving[]
  random(): number
  /** 变回方块 */
  place(x: number, y: number, z: number, s: number): void
  /** 碎了，掉成物品（在实体的位置） */
  drop(x: number, y: number, z: number, s: number): void
}

export class FallingBlock {
  pos: Vec3
  prevPos: Vec3
  velocity: Vec3 = { x: 0, y: 0, z: 0 }
  onGround = false
  removed = false
  time = 0
  private fallDistance = 0
  private stuck: Vec3 | null = null
  /** 铁砧砸碎了：什么都不剩 */
  private broken = false

  /** (x, y, z) 是原来那一格 */
  constructor(
    x: number,
    y: number,
    z: number,
    public state: number
  ) {
    this.pos = { x: x + 0.5, y, z: z + 0.5 }
    this.prevPos = { ...this.pos }
  }

  tick(w: FallingBlockWorld): void {
    this.prevPos = { ...this.pos }
    const p = this.pos
    const v = this.velocity
    this.time++
    v.y -= 0.04
    const y0 = p.y
    // 细雪：别的实体会陷进去，掉下来的方块却站得住（原版 PowderSnowBlock.getCollisionShape）；掉得高了，那一层只有 0.9 格厚
    const snow = this.fallDistance > 2.5 ? SNOW_THIN : FULL
    const shape: ShapeFn = (x, y, z) => (NAME_BY_STATE[w.block(x, y, z)] === 'minecraft:powder_snow' ? snow : w.shape(x, y, z))
    moveEntity(this, FALLING_SIZE, { shape, block: (x, y, z) => w.block(x, y, z) }, this.stuck)
    // 掉了多高（原版 checkFallDamage）：落地结算
    if (this.onGround) {
      if (this.fallDistance > 0) this.land(w)
      this.fallDistance = 0
    } else if (p.y < y0) this.fallDistance = f32(this.fallDistance - f32(p.y - y0))
    this.stuck = stuckIn(p, FALLING_SIZE, w)
    // 蜘蛛网接住就不疼了；水不行——原版的它根本不知道自己在水里：不会浮、不会被冲走，砸得一样疼
    if (this.stuck) this.fallDistance = 0
    if (slide(this, FALLING_SIZE, w)) this.fallDistance = 0

    let [x, y, z] = [Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)]
    const powder = isPowder(this.state)
    const waterAt = (bx: number, by: number, bz: number) => FLUIDS[w.block(bx, by, bz)].kind === FluidKind.water
    let wet = powder && waterAt(x, y, z)
    if (powder && v.x * v.x + v.y * v.y + v.z * v.z > 1) {
      // 掉得太快：这一步路上有没有碰到水源
      const hit = clipBlocks((bx, by, bz) => (waterAt(bx, by, bz) && FLUIDS[w.block(bx, by, bz)].source ? SOURCE : w.shape(bx, by, bz)), this.prevPos, p)
      if (hit && waterAt(hit.bx, hit.by, hit.bz)) {
        ;[x, y, z] = [hit.bx, hit.by, hit.bz]
        wet = true
      }
    }
    if (!this.onGround && !wet) {
      if ((this.time > 100 && (y <= w.minY || y > w.maxY)) || this.time > 600) {
        w.drop(p.x, p.y, p.z, this.state)
        this.removed = true
      }
    } else {
      v.x *= 0.7
      v.y *= -0.5
      v.z *= 0.7
      const here = w.block(x, y, z)
      this.removed = true
      if (!this.broken) {
        const below = w.get(x, y - 1, z)
        const falls = below !== null && isFree(below) && !(powder && wet)
        if (canLandIn(here) && !falls && w.survives(x, y, z, this.state)) {
          let s = this.state
          if (propOf(s, 'waterlogged') !== undefined && FLUIDS[here].kind === FluidKind.water && FLUIDS[here].source) s = withState(s, { waterlogged: 'true' })
          if (powder && (FLUIDS[here].kind === FluidKind.water || touchesWater(w, x, y, z, here))) s = hardened(s)
          w.place(x, y, z, s)
        } else w.drop(p.x, p.y, p.z, this.state)
      }
    }
    v.x *= 0.98
    v.y *= 0.98
    v.z *= 0.98
  }

  /** 铁砧落地：砸碰撞箱里的活物；砸到力度够了，自己可能裂开（原版 causeFallDamage） */
  private land(w: FallingBlockWorld): void {
    if (!isAnvil(this.state)) return
    const i = Math.ceil(f32(this.fallDistance - 1))
    if (i < 0) return
    const damage = Math.min(Math.floor(i * 2), 40)
    const box = AABB.body(this.pos, FALLING_SIZE.width, FALLING_SIZE.height)
    for (const e of w.living()) if (box.intersects(AABB.body(e.pos, e.width, e.height))) e.hurt(damage)
    if (damage > 0 && w.random() < f32(0.05) + i * f32(0.05)) {
      const next = wornAnvil(this.state)
      if (next === null) this.broken = true
      else this.state = next
    }
  }
}

/** 水源的“形状”（高 8/9） */
const SOURCE = [new AABB(0, 0, 0, 1, 8 / 9, 1)]
const FULL = [new AABB(0, 0, 0, 1, 1, 1)]
const SNOW_THIN = [new AABB(0, 0, 0, 1, Math.fround(0.9), 1)]
