import type Player from '../player'
import type { Vec3 } from '../control/physics'
import { BLOCK_OF, BlockType, NAME_BY_BLOCK } from '../terrain/blocks'
import TAGS from '../terrain/worldgen/feature/blockTags.json'
import { sound, wobble, type Source } from './bus'
import { soundOf, type BlockSound } from './tables'

/**
 * 身子动起来的声音（v37）：脚步、游泳、落水、摔到地上（原版 Entity.applyMovementEmissionAndPlaySound、
 * doWaterSplashEffect、LivingEntity.causeFallDamage）。玩家和生物都有一个，挂在 Player.noise 上。
 *
 * 不是隔多久响一次，是走多远响一次：走过的路 × 0.6 攒着，每过一个整数响一声。
 * 所以跑得越快脚步越密，走在灵魂沙上就稀。
 */

const f32 = Math.fround
const tag = (n: 'climbable' | 'inside_step_sound_blocks' | 'combination_step_sound_blocks') => new Set((TAGS as Record<string, string[]>)[n].map((b) => `minecraft:${b}`))
const CLIMB = tag('climbable').add('minecraft:powder_snow')
/** 薄薄一层、踩在里面的：听的是它，不是底下那块 */
const INSIDE = tag('inside_step_sound_blocks')
/** 地毯、雪：它响一声，底下那块再闷闷地响一声 */
const BOTH = tag('combination_step_sound_blocks')
const name = (s: number) => NAME_BY_BLOCK[BLOCK_OF[s]]

type Cell = [number, number, number]
/** 这一步走了多远；撞到东西之前、之后的速度 */
export interface Stride {
  moved: Vec3
  before: Vec3
  after: Vec3
}
interface Ground {
  block(x: number, y: number, z: number): number
  /** 被哪一格撑着、脚底往下一点是哪一格（control/movement.ts 的 supportOf、onPos） */
  support(back?: Vec3): Cell | null
  under(below: number, support: Cell | null): Cell
}
export interface Voice {
  swim: string
  splash: string
  /** 冲进水里 */
  plunge: string
  fall: [small: string, big: string]
  /** 脚步声固定的（猪、僵尸……） */
  step?: string
  /** 走路多大声（v40：铁傀儡 1，别的 0.15） */
  stepAt?: number
  source: Source
  player?: boolean
}

export const PLAYER_VOICE: Voice = { swim: 'entity.player.swim', splash: 'entity.player.splash', plunge: 'entity.player.splash.high_speed', fall: ['entity.player.small_fall', 'entity.player.big_fall'], source: 'players', player: true }

/** 水里的动静有多大：竖直方向的速度算得多（原版两处用的同一个式子，只是乘的数不一样） */
const splashiness = (v: Vec3, k: number) => Math.min(1, f32(f32(Math.sqrt(v.x * v.x * f32(0.2) + v.y * v.y + v.z * v.z * f32(0.2))) * f32(k)))

export class BodyNoise {
  private dist = 0
  private next = 1
  private wet: boolean | null = null
  /** 踩着地，可是脚下找不到东西撑着 */
  private adrift = false

  constructor(readonly voice: Voice) {}

  private say(p: Player, id: string, volume: number, pitch = 1): void {
    sound(id, p.pos, volume, pitch, this.voice.source)
  }

  /**
   * 泡进水里的那一下。生物走完那一步马上看一次，玩家等到下一 tick（原版玩家的位置由客户端定，不在 move 里看）。
   * 刚出现的时候就在水里的不算
   */
  water(p: Player, v: Vec3): void {
    const was = this.wet
    this.wet = p.inWater
    if (was !== false || !p.inWater) return
    const k = splashiness(v, 0.2)
    this.say(p, k < 0.25 ? this.voice.splash : this.voice.plunge, k, wobble(0.4))
  }

  /** 走了一步以后。潜行着走没有声音，飞着也没有（生物不管） */
  walk(p: Player, s: Stride, sneaking: boolean, w: Ground): void {
    if (this.voice.player && (p.flying || (p.onGround && sneaking))) return
    const { x, y, z } = s.moved
    const held = w.support() ?? (this.adrift ? null : w.support(s.moved))
    this.adrift = p.onGround && !held
    const main = w.under(0.2, held)
    const at = w.under(1e-5, held)
    const on = w.block(...at)
    this.dist = f32(this.dist + f32(Math.sqrt(CLIMB.has(name(on)) ? x * x + y * y + z * z : x * x + z * z) * 0.6000000238418579))
    if (this.dist <= this.next || on === BlockType.air) return
    const same = main.every((c, i) => c === at[i])
    const crouched = p.pose === 'crouching' && y === 0
    const tread = (state: number, aloud: boolean): boolean => {
      if (state === BlockType.air || !(p.onGround || CLIMB.has(name(state)) || crouched)) return false
      if (aloud) this.step(p, s, main, state, w)
      return true
    }
    let hit = tread(w.block(...main), true)
    if (!same) hit = tread(on, false) || hit
    if (!hit && !this.wet) return
    this.next = this.tread(on)?.brisk ? f32(this.dist + f32(0.6)) : Math.trunc(this.dist) + 1
    if (!hit) this.swim(p, s)
  }

  private step(p: Player, s: Stride, at: Cell, state: number, w: Ground): void {
    const loud = (b: number, k: number, pitch = 1) => {
      const t = soundOf(b)
      this.say(p, t.step, f32(t.volume * f32(k)), f32(t.pitch * f32(pitch)))
    }
    const own0 = this.tread(state)
    if (own0) return this.say(p, own0.id, own0.volume)
    if (this.voice.step) return this.say(p, this.voice.step, this.voice.stepAt ?? 0.15)
    // v39：马蹄声：踩着什么有关系，声音是自己的
    const above0 = w.block(at[0], at[1] + 1, at[2])
    const t = soundOf(name(above0) === 'minecraft:snow' ? above0 : state)
    const own = this.hoof(t)
    if (own !== undefined) return own.forEach(([id, k]) => this.say(p, id, f32(t.volume * f32(k)), t.pitch))
    if (!this.voice.player) return loud(state, 0.15)
    if (this.wet) {
      this.swim(p, s)
      return loud(state, 0.05, 0.8)
    }
    const above = w.block(at[0], at[1] + 1, at[2])
    if (BOTH.has(name(above))) {
      loud(above, 0.15)
      loud(state, 0.05, 0.8)
    } else loud(INSIDE.has(name(above)) ? above : state, 0.15)
  }

  /** v49：踩什么都是自己的声音，还要看踩在哪（炽足兽、骆驼）；brisk：步子迈得碎一点 */
  protected tread(_under: number): { id: string; volume: number; brisk?: boolean } | null {
    return null
  }
  /** 蹄子：响哪几声、多大声；不是有蹄子的返回 undefined */
  protected hoof(_t: BlockSound): [id: string, volume: number][] | undefined {
    return undefined
  }

  private swim(p: Player, s: Stride): void {
    this.say(p, this.voice.swim, splashiness(s.after, 0.35), wobble(0.4))
  }

  /** 岩浆烫的 */
  scorched(p: Player): void {
    this.say(p, 'entity.generic.burn', 0.4, 2 + Math.random() * 0.4)
  }
  /** 这一步走之前身上着着火（原版 wasOnFire） */
  lit = false
  /** 身上的火被水浇灭了：在水里的话火早就没了，所以看走之前 */
  doused(p: Player): void {
    if (!this.lit) return
    this.lit = false
    this.say(p, 'entity.generic.extinguish_fire', 0.7, wobble(0.4, 1.6))
  }

  /** 摔疼了：一声是自己的，一声是地的 */
  fall(p: Player, damage: number, w: Pick<Ground, 'block'>): void {
    this.say(p, this.voice.fall[damage > 4 ? 1 : 0], 1)
    const s = w.block(Math.floor(p.pos.x), Math.floor(p.pos.y - f32(0.2)), Math.floor(p.pos.z))
    if (s === BlockType.air) return
    const t = soundOf(s)
    this.say(p, t.fall, t.volume * 0.5, t.pitch * 0.75)
  }
}
