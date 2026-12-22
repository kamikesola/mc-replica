import { AABB, collide, noCollision, type ShapeFn, type Vec3 } from '../control/physics'
import { modBlocks } from '../mod/content'
import { BLOCK_OF, NAME_BY_BLOCK } from '../terrain/blocks'

/**
 * 经验球（v18，原版 ExperienceOrb，1.21.4）。
 *
 * 每 tick：
 *   1. 眼睛在水里：慢慢往上浮（最快 0.06）；否则重力 0.03。在岩浆里乱跳
 *   2. 卡在方块里：往最近的空的那边挤
 *   3. 每 20 tick 找一次 8 格内的玩家，顺便和旁边（0.5 格）同样大小的球合并
 *   4. 有玩家：朝着他（脚和眼睛的中间）加速，越近越快：(1 − 距离 / 8)² × 0.1
 *   5. 移动，阻力 0.98（地上再乘方块的摩擦）；在地上时竖直速度 = −(移动前的) × 0.4，所以会在地上小跳
 * 6000 tick（5 分钟）消失。
 * 运动和拆分用原版服务端对照过（tests/fixtures/xp18.json）。
 */

const f32 = Math.fround
const SIZE = 0.5
const EYE = f32(SIZE * f32(0.85))

/** 每个球能装的点数（原版 getExperienceValue 里的一串数） */
const VALUES = [2477, 1237, 617, 307, 149, 73, 37, 17, 7, 3, 1]

/** 一共 n 点经验，第一个球多大 */
export const orbValue = (n: number): number => VALUES.find((v) => n >= v) ?? 1

/** 球的大小 0..10（贴图上第几个，原版 getIcon） */
export const orbIcon = (value: number): number => {
  const i = VALUES.findIndex((v) => value >= v)
  return i < 0 ? 0 : 10 - i
}

/** 方块的摩擦（原版 Block.friction，不写的都是 0.6） */
const FRICTION: Record<string, number> = {
  'minecraft:ice': 0.98,
  'minecraft:packed_ice': 0.98,
  'minecraft:frosted_ice': 0.98,
  'minecraft:blue_ice': 0.989,
  'minecraft:slime_block': 0.8
}

/** 经验球眼里的玩家 */
export interface OrbPlayer {
  pos: Vec3
  eyeHeight: number
}

export interface OrbWorld {
  shape: ShapeFn
  block(x: number, y: number, z: number): number
  /** 这一点在水里 / 岩浆里吗（按液面的高度） */
  fluidAt(x: number, y: number, z: number): 'water' | 'lava' | null
  /** 能吸经验的玩家（活着的），没有就是 null */
  player: OrbPlayer | null
  orbs: readonly ExperienceOrb[]
  random(): number
}

let nextId = 1

export class ExperienceOrb {
  readonly id = nextId++
  pos: Vec3
  prevPos: Vec3
  velocity: Vec3
  onGround = false
  /** 这个球里有几份（合并过的，一份一份地给） */
  count = 1
  age = 0
  /** 原版 tickCount：每 20 tick 找一次玩家 */
  ticks = 0
  following = false
  removed = false

  constructor(
    x: number,
    y: number,
    z: number,
    public value: number,
    random: () => number = Math.random
  ) {
    this.pos = { x, y, z }
    this.prevPos = { x, y, z }
    this.velocity = { x: (random() * 0.20000000298023224 - 0.10000000149011612) * 2, y: random() * 0.2 * 2, z: (random() * 0.20000000298023224 - 0.10000000149011612) * 2 }
  }

  get box(): AABB {
    return AABB.body(this.pos, SIZE, SIZE)
  }

  tick(w: OrbWorld): void {
    this.prevPos = { ...this.pos }
    this.ticks++
    const p = this.pos
    const v = this.velocity
    if (w.fluidAt(p.x, p.y + EYE, p.z) === 'water') {
      v.x *= f32(0.99)
      v.y = Math.min(v.y + f32(5e-4), f32(0.06))
      v.z *= f32(0.99)
    } else v.y -= 0.03
    if (w.fluidAt(p.x, Math.floor(p.y), p.z) === 'lava') {
      const r = w.random
      v.x = (r() - r()) * 0.2
      v.y = f32(0.2)
      v.z = (r() - r()) * 0.2
    }
    if (!noCollision(this.box, w.shape)) this.pushOut(w)
    if (this.ticks % 20 === 1) this.scan(w)
    if (this.following && !w.player) this.following = false
    if (this.following) {
      const t = w.player!
      const dx = t.pos.x - p.x
      const dy = t.pos.y + t.eyeHeight / 2 - p.y
      const dz = t.pos.z - p.z
      const d2 = dx * dx + dy * dy + dz * dz
      if (d2 < 64) {
        const d = Math.sqrt(d2)
        const e = 1 - d / 8
        // 原版 normalize：太短的当 0
        const k = d < 1e-5 ? 0 : (e * e * 0.1) / d
        v.x += dx * k
        v.y += dy * k
        v.z += dz * k
      }
    }

    const before = v.y
    const m = collide(this.box, v, w.shape, 0, this.onGround)
    // 原版 Entity.move：被挡住、剩下的又太短（长度² ≤ 1e-7）就干脆不动，所以贴地滑到最后会一下停住
    const moved = m.x * m.x + m.y * m.y + m.z * m.z
    if (moved > 1e-7 || v.x * v.x + v.y * v.y + v.z * v.z - moved < 1e-7) {
      p.x += m.x
      p.y += m.y
      p.z += m.z
    }
    this.onGround = m.y !== v.y && v.y < 0
    if (Math.abs(m.x - v.x) > 1e-5) v.x = 0
    if (Math.abs(m.z - v.z) > 1e-5) v.z = 0
    const name = (dy: number) => NAME_BY_BLOCK[BLOCK_OF[w.block(Math.floor(p.x), Math.floor(p.y - dy), Math.floor(p.z))]]
    if (this.onGround && name(0.2) === 'minecraft:slime_block') {
      // 粘液块：先弹（不是生物的 × 0.8），弹得很低的时候粘一下（原版 SlimeBlock.stepOn）
      const bounce = Math.abs(v.y) * 0.8
      if (bounce < 0.1) {
        v.x *= 0.4 + bounce * 0.2
        v.z *= 0.4 + bounce * 0.2
      }
    }
    // 灵魂沙、蜂蜜块上走得慢（原版 getBlockSpeedFactor）
    const on = name(0)
    if (/:(soul_sand|honey_block)$/.test(on) || (!/:(water|bubble_column)$/.test(on) && /:(soul_sand|honey_block)$/.test(name(0.500001)))) {
      v.x *= f32(0.4)
      v.z *= f32(0.4)
    }
    let f = f32(0.98)
    if (this.onGround) f = f32(f32(FRICTION[name(0.500001)] ?? 0.6) * f32(0.98))
    v.x *= f
    v.y *= 0.98
    v.z *= f
    if (this.onGround) v.y = -before * 0.4
    if (++this.age >= 6000) this.removed = true
  }

  /** 找玩家、和旁边的合并（原版 scanForEntities） */
  private scan(w: OrbWorld): void {
    const p = this.pos
    const t = w.player
    this.following = !!t && (t.pos.x - p.x) ** 2 + (t.pos.y - p.y) ** 2 + (t.pos.z - p.z) ** 2 <= 64
    const b = this.box
    const near = new AABB(b.minX - 0.5, b.minY - 0.5, b.minZ - 0.5, b.maxX + 0.5, b.maxY + 0.5, b.maxZ + 0.5)
    for (const o of w.orbs) {
      if (o === this || !o.canMerge(this.id, this.value) || !near.intersects(o.box)) continue
      this.count += o.count
      this.age = Math.min(this.age, o.age)
      o.removed = true
    }
  }

  /** 能不能并进编号 id、大小 value 的球：编号差是 40 的倍数才行（原版这样让一大堆球最多剩 40 个，又不会一下全变成一个） */
  canMerge(id: number, value: number): boolean {
    return !this.removed && (this.id - id) % 40 === 0 && this.value === value
  }

  /** 原版 moveTowardsClosestSpace：四面和上面，挑最近的、没被整块堵住的那边 */
  private pushOut(w: OrbWorld): void {
    const p = this.pos
    const b = this.box
    const y = (b.minY + b.maxY) / 2
    const [bx, by, bz] = [Math.floor(p.x), Math.floor(y), Math.floor(p.z)]
    const [fx, fy, fz] = [p.x - bx, y - by, p.z - bz]
    const full = (x: number, yy: number, z: number) => w.shape(x, yy, z).some((s) => s.minX <= 0 && s.minY <= 0 && s.minZ <= 0 && s.maxX >= 1 && s.maxY >= 1 && s.maxZ >= 1)
    let best: [number, number, number] = [0, 1, 0]
    let bd = Infinity
    for (const [d, dir] of [
      [fz, [0, 0, -1]],
      [1 - fz, [0, 0, 1]],
      [fx, [-1, 0, 0]],
      [1 - fx, [1, 0, 0]],
      [1 - fy, [0, 1, 0]]
    ] as [number, [number, number, number]][]) {
      if (d < bd && !full(bx + dir[0], by + dir[1], bz + dir[2])) {
        bd = d
        best = dir
      }
    }
    const s = w.random() * 0.2 + 0.1
    const v = this.velocity
    v.x = best[0] ? best[0] * s : v.x * 0.75
    v.y = best[1] ? best[1] * s : v.y * 0.75
    v.z = best[2] ? best[2] * s : v.z * 0.75
  }
}

/**
 * 掉一份经验（原版 ExperienceOrb.award）：拆成几个球；1 格内有同样大小的球、运气好（编号对得上）就并进去
 */
export function awardXp(orbs: ExperienceOrb[], x: number, y: number, z: number, amount: number, random: () => number = Math.random): void {
  while (amount > 0) {
    const v = orbValue(amount)
    amount -= v
    const near = new AABB(x - 0.5, y - 0.5, z - 0.5, x + 0.5, y + 0.5, z + 0.5)
    const j = Math.floor(random() * 40)
    const o = orbs.find((o) => o.canMerge(j, v) && near.intersects(o.box))
    if (o) {
      o.count++
      o.age = 0
    } else orbs.push(new ExperienceOrb(x, y, z, v, random))
  }
}

/**
 * 挖掉这个方块给多少经验（原版各方块的 spawnAfterBreak）：[最少, 最多]，均匀随机。只有用对了工具才给。
 * 矿石的范围是从原版的 DropExperienceBlock 里导出来的；红石矿 1..5、刷怪笼 15 + 两次 0..14、幽匿那几种 5 写在各自的类里
 */
const BLOCK_XP: Record<string, [number, number]> = {
  coal_ore: [0, 2],
  nether_gold_ore: [0, 1],
  lapis_ore: [2, 5],
  diamond_ore: [3, 7],
  emerald_ore: [3, 7],
  redstone_ore: [1, 5],
  nether_quartz_ore: [2, 5],
  sculk: [1, 1],
  sculk_sensor: [5, 5],
  calibrated_sculk_sensor: [5, 5],
  sculk_shrieker: [5, 5],
  sculk_catalyst: [5, 5]
}

/** mod 方块（mod.json 里的 experience） */
const MOD_XP = new Map(modBlocks().map((b) => [b.id, b.experience]))

export const blockXpRange = (name: string): [number, number] | undefined => MOD_XP.get(name) ?? BLOCK_XP[name.replace(/^minecraft:(deepslate_)?/, '')]

export function blockXp(name: string, random: () => number = Math.random): number {
  if (name === 'minecraft:spawner') return 15 + Math.floor(random() * 15) + Math.floor(random() * 15)
  const r = blockXpRange(name)
  return r ? r[0] + Math.floor(random() * (r[1] - r[0] + 1)) : 0
}
