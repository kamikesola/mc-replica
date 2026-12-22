import type { RandomSource } from '../terrain/worldgen/random/RandomSource'

/**
 * 天气的状态和循环（v20，移植自原版 1.21.4 ServerLevel.advanceWeatherCycle）。
 *
 * 原版没有“天气”这个东西，只有两个开关和三个倒计时：
 *
 *   raining / rainTime         在不在下雨；倒数到 0 就反过来，再抽一个新的时间
 *                              不下雨 12000~180000 tick（10 分钟~2.5 小时），下雨 12000~24000 tick（10~20 分钟）
 *   thundering / thunderTime   打雷也一样，自己数自己的：不打雷 12000~180000，打雷 3600~15600
 *   clearWeatherTime           /weather clear 设的：这么久以内强制晴天
 *
 * 两个开关互相不管，所以“在打雷但没下雨”是有的——看不出来，要等下雨了才有雷暴。平均算下来雷暴比下雨少得多。
 *
 * 画面和规则看的不是开关，而是两个慢慢变的“程度”rainLevel / thunderLevel：每 tick ±0.01，5 秒从晴天变成大雨。
 *   isRaining     rainLevel > 0.2
 *   isThundering  thunderLevel × rainLevel > 0.9
 *
 * tests/weather.test.ts 用原版服务端同一个种子跑几十万 tick 的结果对照。
 */
const f32 = Math.fround

export interface WeatherSave {
  clearTime: number
  rainTime: number
  thunderTime: number
  raining: boolean
  thundering: boolean
}

export type WeatherKind = 'clear' | 'rain' | 'thunder'

/** 原版 UniformInt.sample */
const between = (r: RandomSource, a: number, b: number) => a + r.nextInt(b - a + 1)

/** 原版 ServerLevel 里的四个常量 */
export const RAIN_DELAY = [12000, 180000] as const
export const RAIN_DURATION = [12000, 24000] as const
export const THUNDER_DELAY = [12000, 180000] as const
export const THUNDER_DURATION = [3600, 15600] as const

export class Weather {
  clearTime = 0
  rainTime = 0
  thunderTime = 0
  raining = false
  thundering = false
  /** 雨、雷的程度 0..1（float），和上一 tick 的（画面插值用） */
  rainLevel = 0
  prevRainLevel = 0
  thunderLevel = 0
  prevThunderLevel = 0

  /**
   * 一个游戏 tick。cycle = 原版 gamerule doWeatherCycle：关掉以后开关不再变，但程度照样往开关的方向走
   */
  tick(random: RandomSource, cycle = true): void {
    if (cycle) {
      if (this.clearTime > 0) {
        this.clearTime--
        this.thunderTime = this.thundering ? 0 : 1
        this.rainTime = this.raining ? 0 : 1
        this.thundering = false
        this.raining = false
      } else {
        if (this.thunderTime > 0) {
          if (--this.thunderTime === 0) this.thundering = !this.thundering
        } else this.thunderTime = this.thundering ? between(random, ...THUNDER_DURATION) : between(random, ...THUNDER_DELAY)
        if (this.rainTime > 0) {
          if (--this.rainTime === 0) this.raining = !this.raining
        } else this.rainTime = this.raining ? between(random, ...RAIN_DURATION) : between(random, ...RAIN_DELAY)
      }
    }
    this.prevThunderLevel = this.thunderLevel
    this.thunderLevel = step(this.thunderLevel, this.thundering)
    this.prevRainLevel = this.rainLevel
    this.rainLevel = step(this.rainLevel, this.raining)
  }

  /** 原版 Level.getThunderLevel：雷的程度还要乘上雨的程度 */
  thunder(partial = 1): number {
    return f32(lerp(this.prevThunderLevel, this.thunderLevel, partial) * this.rain(partial))
  }

  rain(partial = 1): number {
    return lerp(this.prevRainLevel, this.rainLevel, partial)
  }

  /** 原版 Level.isRaining */
  get isRaining(): boolean {
    return this.rainLevel > f32(0.2)
  }

  /** 原版 Level.isThundering（有天空的维度才算，由调用的地方保证） */
  get isThundering(): boolean {
    return this.thunder() > f32(0.9)
  }

  /** 菜单、命令里说现在是什么天气（看开关） */
  get kind(): WeatherKind {
    return !this.raining ? 'clear' : this.thundering ? 'thunder' : 'rain'
  }

  /** 原版 WeatherCommand：duration 不给就按平时的范围随机（晴天用“不下雨”的范围） */
  set(kind: WeatherKind, random: RandomSource, duration?: number): void {
    const range: readonly [number, number] = kind === 'clear' ? RAIN_DELAY : kind === 'rain' ? RAIN_DURATION : THUNDER_DURATION
    const t = duration ?? between(random, ...range)
    this.clearTime = kind === 'clear' ? t : 0
    this.rainTime = this.thunderTime = kind === 'clear' ? 0 : t
    this.raining = kind !== 'clear'
    this.thundering = kind === 'thunder'
  }

  /** 睡醒了天就晴（原版 resetWeatherCycle）：倒计时归零，下一 tick 重新抽 */
  reset(): void {
    this.rainTime = this.thunderTime = 0
    this.raining = this.thundering = false
  }

  toJSON(): WeatherSave {
    const { clearTime, rainTime, thunderTime, raining, thundering } = this
    return { clearTime, rainTime, thunderTime, raining, thundering }
  }

  /** 读存档（原版 Level.prepareWeather）：正在下的话直接是最大的程度，不用再等 5 秒 */
  load(s: Partial<WeatherSave> | undefined): void {
    this.clearTime = s?.clearTime ?? 0
    this.rainTime = s?.rainTime ?? 0
    this.thunderTime = s?.thunderTime ?? 0
    this.raining = !!s?.raining
    this.thundering = !!s?.thundering
    this.rainLevel = this.prevRainLevel = this.raining ? 1 : 0
    this.thunderLevel = this.prevThunderLevel = this.raining && this.thundering ? 1 : 0
  }
}

const lerp = (a: number, b: number, t: number) => f32(a + f32(f32(b - a) * f32(t)))

/** ±0.01，float 运算，夹在 0..1 */
function step(level: number, up: boolean): number {
  const v = f32(level + (up ? f32(0.01) : -f32(0.01)))
  return v < 0 ? 0 : v > 1 ? 1 : v
}
