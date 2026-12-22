import { AABB, type ShapeFn, type Vec3 } from '../control/physics'
import { BLOCK_OF, BlockType, FLUIDS, FluidKind, NAME_BY_BLOCK } from '../terrain/blocks'
import { fluidHeight } from '../control/movement'
import { cos, sin } from '../terrain/worldgen/math/Mth'
import { boxContains, clipBlocks, segmentBox } from './clip'
import { fluidPush, moveEntity } from './move'

/**
 * 鱼竿甩出去的浮标（v21，原版 FishingHook，1.21.4）。三个状态：
 *
 *   flying   飞着：碰到水就变 bobbing，碰到生物、掉落物就钩住它；撞到方块停在那里，20 分之 1 秒一次数到 1200（1 分钟）就没了
 *   hooked   钩住了东西：跟着它走，收线把它往自己这边拽
 *   bobbing  漂在水上：浮力把它拉到水面，同时三个倒计时一个接一个
 *
 * 三个倒计时（原版 catchingFish）：
 *   lured    等鱼来：100..600 tick，饵钓每级少 100。快到的时候水面溅水花
 *   hooking  鱼游过来：20..80 tick，水面上一条气泡线朝浮标过来
 *   nibble   咬钩：20..40 tick，浮标往下一沉，这时收线就钓到了；错过了从头再来
 * 下雨、看得到天时平均更快（雨 25% 多走一格）；头顶被挡住时一半的时间不走。
 *
 * 开阔水面（浮标四周 5×5、水下 2 层到水上 2 层都干干净净）才钓得到宝藏；鱼游过来和咬钩时一直在查。
 *
 * 物理和倒计时用原版服务端跑同一个种子逐 tick 对照过，连随机数用掉几个都一样（tests/fixtures/fishing21.json）。
 */

const f32 = Math.fround
const SIZE = { width: 0.25, height: 0.25 }
const DEG = f32(0.017453292)

export interface HookRandom {
  nextInt(bound: number): number
  nextFloat(): number
  nextDouble(): number
}

/** 用 Math.random 当随机数（游戏里） */
export const mathRandom: HookRandom = { nextInt: (n) => Math.floor(Math.random() * n), nextFloat: () => Math.random(), nextDouble: () => Math.random() }

/** 能被钩住的：生物、掉落物 */
export interface HookTarget {
  pos: Vec3
  velocity: Vec3
  width: number
  height: number
  /** 没了（死了、被捡走了） */
  gone(): boolean
  /** 掉落物：收线只掉 3 点耐久 */
  item?: boolean
}

export type HookFx = 'bubble' | 'trail' | 'splash' | 'bite' | 'enter'

export interface HookWorld {
  shape: ShapeFn
  block(x: number, y: number, z: number): number
  rainingAt(x: number, y: number, z: number): boolean
  /** 这一格看得到天（天空光 15） */
  seesSky(x: number, y: number, z: number): boolean
  targets(): HookTarget[]
  random: HookRandom
  /** 浮标自己抖的那份随机数（原版的 syncronizedRandom：客户端、服务端用同一个种子，每 tick 重来） */
  sync?(): () => number
  /** 水花、气泡（a：角度，算好的位置） */
  fx?(kind: HookFx, x: number, y: number, z: number, count: number): void
}

const triangle = (r: HookRandom, mid: number, spread: number) => mid + spread * (r.nextDouble() - r.nextDouble())
/** 原版 Mth.nextFloat、Mth.nextInt（两头都算） */
const floatIn = (r: HookRandom, a: number, b: number) => f32(f32(r.nextFloat() * f32(b - a)) + a)
const intIn = (r: HookRandom, a: number, b: number) => r.nextInt(b - a + 1) + a

const waterAt = (w: Pick<HookWorld, 'block'>, x: number, y: number, z: number) => NAME_BY_BLOCK[BLOCK_OF[w.block(x, y, z)]] === 'minecraft:water'

/**
 * 甩出去：从哪里、多快（原版 FishingHook 的构造函数）。yaw、pitch 是原版的角度（度）。
 * 竖直方向是 tan(仰角)、最多 ±5，再把整个方向缩到长度大约 0.6，所以往天上甩和往前甩一样远不了多少
 */
export function castHook(eye: Vec3, yaw: number, pitch: number, r: HookRandom = mathRandom): { pos: Vec3; velocity: Vec3 } {
  const c = cos(f32(f32(-yaw * DEG) - f32(Math.PI)))
  const s = sin(f32(f32(-yaw * DEG) - f32(Math.PI)))
  const h = f32(-cos(f32(-pitch * DEG)))
  const u = sin(f32(-pitch * DEG))
  const d = { x: -s, y: Math.min(Math.max(f32(-f32(u / h)), -5), 5), z: -c }
  const l = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z)
  const k = () => 0.6 / l + triangle(r, 0.5, 0.0103365)
  return { pos: { x: eye.x - s * 0.3, y: eye.y, z: eye.z - c * 0.3 }, velocity: { x: d.x * k(), y: d.y * k(), z: d.z * k() } }
}

/** 开阔水面（原版 calculateOpenWater）：浮标那格往下 1 层到往上 2 层，每层 5×5 要么全是水源，要么全是空气 / 睡莲，而且水上面不能再有水 */
export function openWater(w: Pick<HookWorld, 'block' | 'shape'>, x: number, y: number, z: number): boolean {
  const kind = (bx: number, by: number, bz: number): 'above' | 'inside' | 'bad' => {
    const s = w.block(bx, by, bz)
    const n = NAME_BY_BLOCK[BLOCK_OF[s]]
    if (s === BlockType.air || /^minecraft:(cave_air|void_air|lily_pad)$/.test(n)) return 'above'
    const f = FLUIDS[s]
    return f.kind === FluidKind.water && f.source && !w.shape(bx, by, bz).length ? 'inside' : 'bad'
  }
  let last: string = 'bad'
  for (let dy = -1; dy <= 2; dy++) {
    let layer: string | null = null
    for (let dx = -2; dx <= 2; dx++)
      for (let dz = -2; dz <= 2; dz++) {
        const k = kind(x + dx, y + dy, z + dz)
        if (layer !== null && layer !== k) return false
        layer = k
      }
    if (layer === 'bad' || (layer === 'above' && last === 'bad') || (layer === 'inside' && last === 'above')) return false
    last = layer!
  }
  return true
}

export class FishingHook {
  pos: Vec3
  prevPos: Vec3
  velocity: Vec3
  onGround = false
  removed = false
  state: 'flying' | 'hooked' | 'bobbing' = 'flying'
  hooked: HookTarget | null = null
  /** 还要多久没鱼咬 / 鱼游过来还要多久 / 鱼什么时候来 */
  nibble = 0
  hooking = 0
  lured = 0
  open = true
  biting = false
  /** 离开水面多少 tick（0..10） */
  dry = 0
  life = 0
  private angle = 0
  private wet = false
  private first = true

  constructor(
    pos: Vec3,
    velocity: Vec3,
    /** 海之眷顾几级、饵钓少等多少 tick */
    readonly luck = 0,
    readonly speed = 0
  ) {
    this.pos = { ...pos }
    this.prevPos = { ...pos }
    this.velocity = { ...velocity }
  }

  /** 该没了吗：离得太远（32 格）、手上不是鱼竿了 */
  tooFar(p: Vec3): boolean {
    return (p.x - this.pos.x) ** 2 + (p.y - this.pos.y) ** 2 + (p.z - this.pos.z) ** 2 > 1024
  }

  tick(w: HookWorld): void {
    this.prevPos = { ...this.pos }
    const sync = w.sync?.() ?? Math.random
    const v = this.velocity
    // 水流推着走；刚进水溅一下
    const { water } = fluidPush(this, SIZE, w)
    const wet = water > 0
    if (wet && !this.wet && !this.first) w.fx?.('enter', this.pos.x, this.pos.y, this.pos.z, 0)
    this.wet = wet
    this.first = false

    if (this.onGround) {
      if (++this.life >= 1200) {
        this.removed = true
        return
      }
    } else this.life = 0
    const p = this.pos
    const [bx, by, bz] = [Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)]
    const h = fluidHeight(w, bx, by, bz, FluidKind.water)
    const inWater = h > 0
    if (this.state === 'flying') {
      if (this.hooked) {
        v.x = v.y = v.z = 0
        this.state = 'hooked'
        return
      }
      if (inWater) {
        v.x *= 0.3
        v.y *= 0.2
        v.z *= 0.3
        this.state = 'bobbing'
        return
      }
      this.collide(w)
    } else if (this.state === 'hooked') {
      const t = this.hooked
      if (!t || t.gone()) {
        this.hooked = null
        this.state = 'flying'
      } else this.pos = { x: t.pos.x, y: t.pos.y + t.height * 0.8, z: t.pos.z }
      return
    } else {
      let d = p.y + v.y - by - h
      if (Math.abs(d) < 0.01) d += Math.sign(d) * 0.1
      v.x *= 0.9
      v.y -= d * w.random.nextFloat() * 0.2
      v.z *= 0.9
      this.open = this.nibble <= 0 && this.hooking <= 0 ? true : this.open && this.dry < 10 && openWater(w, bx, by, bz)
      if (inWater) {
        this.dry = Math.max(0, this.dry - 1)
        if (this.biting) v.y += -0.1 * sync() * sync()
        this.fish(w, bx, by, bz, sync)
      } else this.dry = Math.min(10, this.dry + 1)
    }
    if (FLUIDS[w.block(bx, by, bz)].kind !== FluidKind.water) v.y -= 0.03
    const hit = moveEntity(this, SIZE, w)
    if (this.state === 'flying' && (this.onGround || hit)) v.x = v.y = v.z = 0
    v.x *= 0.92
    v.y *= 0.92
    v.z *= 0.92
  }

  /** 飞的时候碰到什么（原版 checkCollision）：方块 → 速度缩成到那一点的距离（的平方，原版就是这样）；生物、掉落物 → 钩住 */
  private collide(w: HookWorld): void {
    const p = this.pos
    const v = this.velocity
    const to = { x: p.x + v.x, y: p.y + v.y, z: p.z + v.z }
    const block = clipBlocks(w.shape, p, to)
    const end = block ?? to
    const d = { x: end.x - p.x, y: end.y - p.y, z: end.z - p.z }
    let best: HookTarget | null = null
    let bestT = Infinity
    for (const t of w.targets()) {
      if (t.gone()) continue
      const r = t.width / 2 + 0.3
      const box = new AABB(t.pos.x - r, t.pos.y - 0.3, t.pos.z - r, t.pos.x + r, t.pos.y + t.height + 0.3, t.pos.z + r)
      const k = boxContains(box, p) ? 0 : segmentBox(p, d.x, d.y, d.z, box)
      if (k !== null && k < bestT) {
        bestT = k
        best = t
      }
    }
    if (best) this.hooked = best
    else if (block) {
      const l = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z)
      const k = l < 1e-5 ? 0 : (d.x * d.x + d.y * d.y + d.z * d.z) / l
      v.x *= k
      v.y *= k
      v.z *= k
    }
  }

  private bite(on: boolean, sync: () => number): void {
    if (this.biting === on) return
    this.biting = on
    if (on) this.velocity.y = f32(f32(-0.4) * f32(f32(sync() * f32(1 - f32(0.6))) + f32(0.6)))
  }

  /** 原版 catchingFish */
  private fish(w: HookWorld, bx: number, by: number, bz: number, sync: () => number): void {
    const r = w.random
    const p = this.pos
    let n = 1
    if (r.nextFloat() < 0.25 && w.rainingAt(bx, by + 1, bz)) n++
    if (r.nextFloat() < 0.5 && !w.seesSky(bx, by + 1, bz)) n--
    if (this.nibble > 0) {
      if (--this.nibble <= 0) {
        this.lured = this.hooking = 0
        this.bite(false, sync)
      }
    } else if (this.hooking > 0) {
      this.hooking -= n
      if (this.hooking > 0) {
        this.angle = f32(this.angle + f32(triangle(r, 0, 9.188)))
        const a = f32(this.angle * DEG)
        const s = sin(a)
        const c = cos(a)
        const x = p.x + f32(f32(s * this.hooking) * f32(0.1))
        const y = Math.floor(p.y) + 1
        const z = p.z + f32(f32(c * this.hooking) * f32(0.1))
        if (waterAt(w, Math.floor(x), y - 1, Math.floor(z))) {
          if (r.nextFloat() < f32(0.15)) w.fx?.('bubble', x, y - 0.1, z, 1)
          w.fx?.('trail', x, y, z, 1)
        }
      } else {
        // 咬了
        r.nextFloat()
        r.nextFloat()
        w.fx?.('bite', p.x, p.y + 0.5, p.z, 6)
        this.nibble = intIn(r, 20, 40)
        this.bite(true, sync)
      }
    } else if (this.lured > 0) {
      this.lured -= n
      let chance = f32(0.15)
      if (this.lured < 20) chance = f32(chance + f32((20 - this.lured) * f32(0.05)))
      else if (this.lured < 40) chance = f32(chance + f32((40 - this.lured) * f32(0.02)))
      else if (this.lured < 60) chance = f32(chance + f32((60 - this.lured) * f32(0.01)))
      if (r.nextFloat() < chance) {
        const a = f32(floatIn(r, 0, 360) * DEG)
        const l = floatIn(r, 25, 60)
        const x = p.x + f32(sin(a) * l) * 0.1
        const y = Math.floor(p.y) + 1
        const z = p.z + f32(cos(a) * l) * 0.1
        if (waterAt(w, Math.floor(x), y - 1, Math.floor(z))) w.fx?.('splash', x, y, z, 2 + r.nextInt(2))
      }
      if (this.lured <= 0) {
        this.angle = floatIn(r, 0, 360)
        this.hooking = intIn(r, 20, 80)
      }
    } else this.lured = intIn(r, 100, 600) - this.speed
  }
}

/** 钓到的东西往人这边飞的速度（原版 retrieve）：越远抛得越高 */
export function reelVelocity(from: Vec3, to: Vec3): Vec3 {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const dz = to.z - from.z
  return { x: dx * 0.1, y: dy * 0.1 + Math.sqrt(Math.sqrt(dx * dx + dy * dy + dz * dz)) * 0.08, z: dz * 0.1 }
}

/** 收线拽钩住的东西：速度加上 (人 − 浮标) × 0.1 */
export function pullHooked(h: FishingHook, owner: Vec3): void {
  const t = h.hooked
  if (!t) return
  t.velocity.x += (owner.x - h.pos.x) * 0.1
  t.velocity.y += (owner.y - h.pos.y) * 0.1
  t.velocity.z += (owner.z - h.pos.z) * 0.1
}
