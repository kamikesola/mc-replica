/** 把皮的颜色换成染的那一种（v40）：深浅留着，颜色换掉。原版是灰的贴图乘上颜色；这里的贴图已经是棕的，所以先看它多亮 */
export function tint(d: Uint8ClampedArray, rgb: number): void {
  const c = [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255]
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue
    const k = Math.min(Math.max(d[i], d[i + 1], d[i + 2]) / 176, 1.25)
    for (let j = 0; j < 3; j++) d[i + j] = Math.min(255, c[j] * k)
  }
}
export const dyeable = (item: string): boolean => /^minecraft:leather_(helmet|chestplate|leggings|boots|horse_armor)$/.test(item)
