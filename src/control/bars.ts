/** 屏幕上面的血条（v41）：末影龙粉的，凋灵紫的，mod 随便挑（mc.bossBar） */
export const BAR_COLORS = ['pink', 'blue', 'red', 'green', 'yellow', 'purple', 'white'] as const
export type BarColor = (typeof BAR_COLORS)[number]
export interface BossBar {
  id: string
  text: string
  /** 0..1 */
  progress: number
  color: BarColor
}
