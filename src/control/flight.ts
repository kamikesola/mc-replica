import { sound } from '../sound/bus'
import type { ThrownTarget } from '../entity/thrown'
import { boost, flightOf, lifetime, Rocket } from '../entity/rocket'
import type { ItemStack } from '../items/items'
import { maxDamage, wear } from '../items/tools'
import type { ScriptHost } from '../mod/script'
import type Player from '../player'
import { viewVector } from '../player/glide'
import type { Vitals } from '../player/vitals'
import type { ShapeFn, Vec3 } from './physics'

/**
 * 鞘翅和烟花（v36）。怎么滑在 player/glide.ts 和 control/movement.ts，烟花怎么飞在 entity/rocket.ts；这里管：
 * 能不能张开、每秒掉 1 点耐久、撞墙疼多少、手上的烟花放出去还是推自己一把。
 */

export const ELYTRA = 'minecraft:elytra'
export const ROCKET = 'minecraft:firework_rocket'

/** 每个会飞的人一份：谁在飞、身上穿着什么、往哪看 */
export interface Flyer {
  body: Player
  vitals: Vitals
  /** 胸口那一格 */
  chest(): ItemStack | null
  /** 往哪看（原版的角度） */
  look(): { xRot: number; yRot: number }
  /** 会不会用掉东西、掉耐久（生存模式） */
  spends(): boolean
}
export interface FlightHost {
  shape: ShapeFn
  /** 这一列的区块在不在 */
  loaded(x: number, z: number): boolean
  scripts(): ScriptHost | null
  targets(): ThrownTarget[]
}

/** 还能滑（原版 canGlideUsing）：剩最后 1 点耐久就不行了，所以鞘翅不会碎 */
export const glides = (st: ItemStack | null): boolean => st?.item === ELYTRA && (st.damage ?? 0) < maxDamage(ELYTRA) - 1

export class Flight {
  /** 天上的烟花：自己飞的 */
  rockets: Rocket[] = []
  /** 推着人飞的：还能推多久 */
  private boosts: { flyer: Flyer; left: number; age: number }[] = []
  /** 烟花冒的火星（game.ts 画） */
  onTrail: ((x: number, y: number, z: number, vx: number, vy: number, vz: number) => void) | null = null
  private readonly was = new WeakMap<Player, boolean>()

  constructor(private readonly h: FlightHost) {}

  clear(): void {
    this.rockets = []
    this.boosts = []
  }

  /**
   * 飞得比区块生成得快：前面还没有地形，就在原地等着，速度留着（原版 LocalPlayer.tick 也是脚下的区块不在就不动）。
   * 没加载的区块碰撞上当作实心，不等的话会一头撞上去，被“墙”撞死
   */
  waits(p: Player): boolean {
    if (!p.gliding) return false
    const [x, z] = [p.pos.x + p.velocity.x, p.pos.z + p.velocity.z]
    return [-0.4, 0.4].some((dx) => [-0.4, 0.4].some((dz) => !this.h.loaded(Math.floor(x + dx), Math.floor(z + dz))))
  }

  /** 移动之后，每 tick 一次 */
  fly(f: Flyer): void {
    const p = f.body
    const before = this.was.get(p) ?? false
    if (p.gliding && !before) {
      const sc = this.h.scripts()
      if (sc?.listens('glide') && sc.emit('glide', { ...p.pos, player: true }).cancelled) p.gliding = false
    }
    this.was.set(p, p.gliding)
    if (!p.gliding) {
      p.glideTicks = 0
      return
    }
    // 飞得平、往上飞都不算摔；一头扎下来才算（原版 checkFallDistanceAccumulation）
    if (p.velocity.y > -0.5 && f.vitals.fallDistance > 1) f.vitals.fallDistance = 1
    const n = p.glideTicks + 1
    const st = f.chest()
    if (n % 20 === 0 && st && f.spends()) wear(st, 1)
    p.glideTicks++
    if (p.wallHit > 0) f.vitals.hurt('fly_into_wall', p.wallHit)
  }

  /** 用手上的烟花：正在滑翔就推自己一把；用掉了返回 true */
  ride(f: Flyer, st: ItemStack, random: () => number = Math.random): boolean {
    if (!f.body.gliding) return false
    sound('entity.firework_rocket.launch', f.body.pos, 3, 1, 'ambient')
    this.boosts.push({ flyer: f, left: lifetime(flightOf(st), (n) => Math.floor(random() * n)), age: 0 })
    return true
  }

  /** 放一个在这里 */
  launch(at: Vec3, st: ItemStack, random: () => number = Math.random, aimed: Vec3 | null = null): Rocket {
    const r = new Rocket({ ...at }, lifetime(flightOf(st), (n) => Math.floor(random() * n)), aimed, random)
    this.rockets.push(r)
    sound('entity.firework_rocket.launch', at, 3, 1, 'ambient') // v37
    return r
  }

  tick(): void {
    for (const b of this.boosts) {
      const p = b.flyer.body
      if (p.gliding) {
        const { xRot, yRot } = b.flyer.look()
        const look = viewVector(xRot, yRot)
        Object.assign(p.velocity, boost(p.velocity, look))
        this.onTrail?.(p.pos.x + look.x * -0.3, p.pos.y + 0.2, p.pos.z + look.z * -0.3, -p.velocity.x * 0.3, -p.velocity.y * 0.3, -p.velocity.z * 0.3)
      }
      b.age++
    }
    this.boosts = this.boosts.filter((b) => b.age <= b.left)
    if (!this.rockets.length) return
    const w = { shape: this.h.shape, targets: () => this.h.targets() }
    for (const r of this.rockets) {
      r.tick(w)
      this.onTrail?.(r.pos.x, r.pos.y, r.pos.z, 0, -r.velocity.y * 0.5, 0)
    }
    this.rockets = this.rockets.filter((r) => !r.removed)
  }
}
