/**
 * 玩家的经验（v18，原版 Player 的 experienceLevel / experienceProgress / totalExperience，1.21.4）。
 *
 * 升下一级要多少点（getXpNeededForNextLevel）：
 *   0–14 级：7 + 2 × 等级     15–29 级：37 + 5 × (等级 − 15)     30 级以上：112 + 9 × (等级 − 30)
 * 进度存的是 0..1 的小数（float，所以这里每一步都 fround，加几千次以后和原版一样）。
 * 数用原版对照过（tests/fixtures/xp18.json 的 give）。
 */
const f32 = Math.fround

export function xpNeeded(level: number): number {
  if (level >= 30) return 112 + (level - 30) * 9
  if (level >= 15) return 37 + (level - 15) * 5
  return 7 + level * 2
}

export interface XpSave {
  level: number
  progress: number
  total: number
  score?: number
}

export class Experience {
  level = 0
  /** 这一级走了多少（0..1） */
  progress = 0
  /** 一共得过多少（花掉、扣掉会减少） */
  total = 0
  /** 分数（死亡界面上的数字）：拿到的经验都算进去 */
  score = 0
  /** 刚碰到一个经验球，2 tick 内碰不到下一个（原版 takeXpDelay） */
  takeDelay = 0

  /** 加（或者扣）经验点（原版 giveExperiencePoints） */
  add(points: number): void {
    this.score += points
    this.progress = f32(this.progress + f32(points / xpNeeded(this.level)))
    this.total = Math.min(Math.max(this.total + points, 0), 2147483647)
    while (this.progress < 0) {
      const f = f32(this.progress * xpNeeded(this.level))
      if (this.level > 0) {
        this.addLevels(-1)
        this.progress = f32(1 + f32(f / xpNeeded(this.level)))
      } else {
        this.addLevels(-1)
        this.progress = 0
      }
    }
    while (this.progress >= 1) {
      this.progress = f32(f32(this.progress - 1) * xpNeeded(this.level))
      this.addLevels(1)
      this.progress = f32(this.progress / xpNeeded(this.level))
    }
  }

  /** 加（或者扣）等级，进度不变；扣到 0 级以下就全清零（原版 giveExperienceLevels） */
  addLevels(n: number): void {
    this.level += n
    if (this.level < 0) {
      this.level = 0
      this.progress = 0
      this.total = 0
    }
  }

  /** 死的时候掉多少（原版 getBaseExperienceReward）：等级 × 7，最多 100 */
  get deathReward(): number {
    return Math.min(this.level * 7, 100)
  }

  reset(): void {
    this.level = this.progress = this.total = this.score = this.takeDelay = 0
  }

  toJSON(): XpSave {
    return { level: this.level, progress: this.progress, total: this.total, score: this.score }
  }

  load(s: XpSave | undefined): void {
    this.reset()
    if (!s) return
    this.level = s.level
    this.progress = f32(s.progress)
    this.total = s.total
    this.score = s.score ?? 0
  }
}
