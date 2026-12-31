import type { RandomSource } from '../terrain/worldgen/random/RandomSource'
import { LegacyRandomSource } from '../terrain/worldgen/random/LegacyRandomSource'
import { RandomTicker } from '../terrain/randomTick'
import { Weather, type WeatherKind } from './cycle'
import { LightningBolt, lightningTarget, type LightningWorld, type TargetWorld } from './lightning'
import { precipitationAt, rainingAt, tickPrecipitation, type Precipitation, type PrecipitationWorld } from './precipitation'

/**
 * 天气系统（v20）：把 cycle（什么时候下）、precipitation（落在哪、积雪结冰）、lightning（打雷）连起来，每个游戏 tick 跑一次。
 * 世界通过 WeatherWorld 接口给（Terrain 和 Realm 实现），所以测试里能用一个假的。
 *
 * 只有主世界有天气（原版 has_skylight 的维度）：下界、末地 active = false，下面的查询都当成晴天。
 */
export interface WeatherWorld extends PrecipitationWorld, LightningWorld, TargetWorld {
  /** 会“动”的区块：离玩家 128 格以内、点亮了的 */
  chunks(): Iterable<{ cx: number; cz: number }>
  /** 随机刻速度（原版 randomTickSpeed：每个区块每 tick 试几次降水） */
  randomTickSpeed(): number
  /** 要落雷了：mod 能拦下来（返回 false） */
  beforeStrike?(x: number, y: number, z: number): boolean
}

export class WeatherSystem {
  readonly state = new Weather()
  /** 原版游戏规则 doWeatherCycle */
  cycle = true
  /** 原版游戏规则 snowAccumulationHeight：下雪最多积几层（0 = 不积，默认 1） */
  snowLayers = 1
  /** 正在劈的闪电 */
  bolts: LightningBolt[] = []
  /** 天被闪电照亮还剩几 tick（原版 ClientLevel.skyFlashTime） */
  flash = 0
  /** v47：state 是和别的世界共用的，别人在往前走 */
  follows = false
  /** 这个维度有没有天气 */
  active = true
  /** 天气变了（晴 / 雨 / 雷暴）时调一次（mod 脚本的事件） */
  onChange: ((kind: WeatherKind) => void) | null = null
  private last: WeatherKind = 'clear'
  private readonly pos = new RandomTicker()

  constructor(
    private readonly w: WeatherWorld,
    readonly random: RandomSource = new LegacyRandomSource(BigInt(Math.floor(Math.random() * 2 ** 48)))
  ) {}

  /** 换世界：没有闪电 */
  clear(): void {
    this.bolts = []
    this.flash = 0
    this.last = this.state.kind
  }

  // ---------------------------------------------------------------- 查询

  get isRaining(): boolean {
    return this.active && this.state.isRaining
  }

  get isThundering(): boolean {
    return this.active && this.state.isThundering
  }

  /** 画面用的程度（两个 tick 之间插值） */
  levels(partial: number): { rain: number; thunder: number; flash: number } {
    if (!this.active) return { rain: 0, thunder: 0, flash: 0 }
    return { rain: this.state.rain(partial), thunder: this.state.thunder(partial), flash: Math.max(0, this.flash - partial) }
  }

  /** 原版 Level.isRainingAt：淋得到雨（雪不算） */
  rainingAt(x: number, y: number, z: number): boolean {
    return rainingAt(this.w, this.isRaining, x, y, z)
  }

  /** 这一格要是有降水，是雨还是雪（不管现在下不下）；还不知道群系是 null */
  precipitationAt(x: number, y: number, z: number): Precipitation | null {
    const c = this.w.climate(x, z)
    return c && precipitationAt(c, x, y, z)
  }

  // ---------------------------------------------------------------- 每 tick

  tick(): void {
    // v28：人在下界的时候，主世界的天气照样往前走（只是没有雨雪和闪电）
    if (!this.follows) this.state.tick(this.random, this.cycle)
    if (!this.active) return
    const kind = this.state.kind
    if (kind !== this.last) {
      this.last = kind
      this.onChange?.(kind)
    }
    const speed = this.w.randomTickSpeed()
    const raining = this.isRaining
    const thundering = this.isThundering
    for (const { cx, cz } of this.w.chunks()) {
      // 原版 ServerLevel.tickChunk：先看落不落雷，再试 randomTickSpeed 次降水
      if (thundering && this.random.nextInt(100000) === 0) this.lightningNear(cx, cz)
      for (let i = 0; i < speed; i++) {
        if (this.random.nextInt(48) !== 0) continue
        const [lx, , lz] = this.pos.nextPos()
        tickPrecipitation(this.w, cx * 16 + lx, cz * 16 + lz, raining, this.snowLayers, this.random)
      }
    }
    if (this.flash > 0) this.flash--
    for (const b of this.bolts) {
      b.tick(this.w, this.random)
      if (b.life >= 0) this.flash = 2
    }
    if (this.bolts.some((b) => b.removed)) this.bolts = this.bolts.filter((b) => !b.removed)
  }

  /** 雷落在这个区块里随机一列附近（避雷针、生物会把它引过去）；原版要那里真的淋着雨 */
  private lightningNear(cx: number, cz: number): void {
    const [lx, , lz] = this.pos.nextPos()
    const at = lightningTarget(this.w, cx * 16 + lx, cz * 16 + lz, this.random)
    if (at && this.rainingAt(...at)) this.strike(at[0] + 0.5, at[1], at[2] + 0.5)
  }

  /** 在 (x, y, z) 劈一道闪电；mod 拦下来了返回 null */
  strike(x: number, y: number, z: number, visualOnly = false): LightningBolt | null {
    if (this.w.beforeStrike && !this.w.beforeStrike(x, y, z)) return null
    const b = new LightningBolt(x, y, z, new LegacyRandomSource(this.random.nextLong()))
    b.visualOnly = visualOnly
    this.bolts.push(b)
    return b
  }

  /** 睡了一觉（原版 ServerLevel.tick：doWeatherCycle 开着而且在下雨才重置） */
  onWakeUp(): void {
    if (this.cycle && this.isRaining) this.state.reset()
  }
}
