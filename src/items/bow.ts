/**
 * 弓（v12，原版 BowItem）。
 *
 * 按住右键拉弓，松开射出去。拉了 t tick 的力度（getPowerForTime）：
 *   f = t / 20；力度 = (f² + 2f) / 3，最多 1
 * 力度 < 0.1（拉不到 3 tick）不射。箭的速度 = 力度 × 3，散布 1；力度正好是 1（拉满 20 tick）是暴击箭。
 * 拉满时箭速 3，伤害 ceil(3 × 2) = 6，暴击再加 0..4（nextInt(6 / 2 + 2)）。
 * 拉弓时视野变窄：× (1 - min(t / 20, 1)² × 0.15)。
 * 箭从背包里找（先看手上，再从第 0 格往后）；创造模式不用箭。每射一箭弓掉 1 点耐久（384 点）。
 */

const f32 = Math.fround

export function bowPower(ticks: number): number {
  const f = f32(ticks / 20)
  return Math.min(f32(f32(f32(f * f) + f32(f * 2)) / 3), 1)
}

/** 拉弓时的视野倍数 */
export const bowFov = (ticks: number) => 1 - Math.min(ticks / 20, 1) ** 2 * 0.15
