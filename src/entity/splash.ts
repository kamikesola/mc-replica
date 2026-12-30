import { AABB, type Vec3 } from '../control/physics'
import { isInstant, type EffectSpec } from '../player/effects'
import type { Vitals } from '../player/vitals'
import type { ItemStack } from '../items/items'
import { potionEffects } from '../items/potions'

/**
 * 喷溅药水和滞留药水砸碎以后（v26，原版 ThrownPotion / AreaEffectCloud，1.21.4）。
 *
 * 喷溅：砸的地方左右 4 格、上下 2 格里的活物，离得不到 4 格的都沾上。离得越远越弱：1 − 距离 / 4；正好砸中的那个按 1 算。
 *       有时长的效果按这个缩短，短到 1 秒以内就不加了；瞬间治疗、伤害按这个打折
 * 滞留：地上留一团药水云，半径 3 格、高半格，30 秒里慢慢缩没。每 5 tick 看一次谁站在里面，沾上一次就缩 0.5 格；
 *       同一个 1 秒内不会沾两次。时长是瓶子上写的 1/4，瞬间的打对折
 * 水瓶砸碎：给沾到的灭火，也浇灭砸到的火（见 control/projectiles.ts 的 dowse）
 *
 * 都和原版对照过（tests/fixtures/brewing26.json 的 splash、cloud）。
 */

const f32 = Math.fround

/** 会沾上药水的活物 */
export interface Drenched {
  key: object
  pos: Vec3
  width: number
  height: number
  vitals: Vitals
  /** 魔法伤害扣血（生物要往后退、玩家看是不是创造模式） */
  hurt(amount: number, from: Vec3): void
  /** v27：怕水的（末影人）：水瓶砸到了掉 1 点 */
  sensitive?(from: Vec3): void
}

/** 一样一样加上去；scale：瞬间的打几折 */
function drench(e: Drenched, effects: readonly EffectSpec[], scale: number, from: Vec3, duration: (ticks: number) => number): void {
  for (const [id, amp, ticks] of effects) {
    if (isInstant(id)) e.vitals.applyInstant(id, amp, scale, (n) => e.hurt(n, from))
    else {
      const d = ticks === -1 ? -1 : duration(ticks)
      if (d === -1 || d > 20) e.vitals.addEffect(id, amp, d)
    }
  }
}

const near = (at: Vec3, w: number, h: number, v: number) => new AABB(at.x - w - 0.125, at.y - h, at.z - w - 0.125, at.x + w + 0.125, at.y + v + h, at.z + w + 0.125)

/** 砸在 at 旁边 4 格以内的，离多远（平方） */
function around(at: Vec3, living: Iterable<Drenched>): { e: Drenched; d2: number }[] {
  const box = near(at, 4, 2, 0.25)
  const out: { e: Drenched; d2: number }[] = []
  for (const e of living) {
    if (!box.intersects(AABB.body(e.pos, e.width, e.height))) continue
    const d2 = (e.pos.x - at.x) ** 2 + (e.pos.y - at.y) ** 2 + (e.pos.z - at.z) ** 2
    if (d2 < 16) out.push({ e, d2 })
  }
  return out
}

/** 喷溅药水砸碎了；hit：正好砸中的那个 */
export function splash(at: Vec3, effects: readonly EffectSpec[], living: Iterable<Drenched>, hit: object | null): void {
  for (const { e, d2 } of around(at, living)) {
    const k = e.key === hit ? 1 : 1 - Math.sqrt(d2) / 4
    drench(e, effects, k, at, (t) => Math.trunc(k * t + 0.5))
  }
}

/** 水瓶砸碎了：旁边着火的灭掉，怕水的疼一下（v27） */
export function splashWater(at: Vec3, living: Iterable<Drenched>): void {
  for (const { e } of around(at, living)) {
    e.sensitive?.(at)
    e.vitals.clearFire()
  }
}

/** 药箭射中了（原版 Arrow.doPostHurtEffects）：时长 1/8；瞬间的下一 tick 起作用 */
export function tipHit(v: Vitals, arrow: ItemStack | null): void {
  for (const [id, amp, ticks] of potionEffects(arrow)) v.addEffect(id, amp, ticks === -1 ? -1 : Math.max(Math.trunc(ticks / 8), 1))
}

/** 药水云 */
export class EffectCloud {
  radius = 3
  prevRadius = 3
  age = 0
  removed = false
  /** v35：龙息：玻璃瓶能装走 */
  breath = false
  /** 刚沾上的：到第几 tick 才会再沾 */
  private victims = new Map<object, number>()

  constructor(
    readonly pos: Vec3,
    readonly effects: readonly EffectSpec[],
    readonly color: number,
    readonly wait = 10,
    readonly duration = 600,
    readonly shrink = f32(-3 / 600),
    readonly shrinkOnUse = -0.5
  ) {}

  /** 还没开始起作用（刚砸碎的半秒：只在中间冒几个泡） */
  get waiting(): boolean {
    return this.age < this.wait
  }

  tick(living: Iterable<Drenched>): void {
    this.age++
    this.prevRadius = this.radius
    if (this.age >= this.wait + this.duration) {
      this.removed = true
      return
    }
    if (this.waiting) return
    if (this.resize(this.shrink)) return
    if (this.age % 5 !== 0) return
    for (const [k, until] of this.victims) if (this.age >= until) this.victims.delete(k)
    if (!this.effects.length) return void this.victims.clear()
    const r = this.radius
    const box = new AABB(this.pos.x - r, this.pos.y, this.pos.z - r, this.pos.x + r, this.pos.y + 0.5, this.pos.z + r)
    for (const e of living) {
      if (this.victims.has(e.key) || !box.intersects(AABB.body(e.pos, e.width, e.height))) continue
      if (!this.effects.some(([id]) => e.vitals.canHave(id))) continue
      if ((e.pos.x - this.pos.x) ** 2 + (e.pos.z - this.pos.z) ** 2 > this.radius * this.radius) continue
      this.victims.set(e.key, this.age + 20)
      for (const [id, amp, ticks] of this.effects) {
        if (isInstant(id)) e.vitals.applyInstant(id, amp, 0.5, (n) => e.hurt(n, this.pos))
        else e.vitals.addEffect(id, amp, ticks === -1 ? -1 : Math.max(Math.trunc(ticks / 4), 1))
      }
      if (this.resize(this.shrinkOnUse)) return
    }
  }

  /** 缩一点；小于半格就没了 */
  private resize(by: number): boolean {
    const r = f32(this.radius + f32(by))
    if (r < 0.5) return (this.removed = true)
    this.radius = r
    return false
  }
}
