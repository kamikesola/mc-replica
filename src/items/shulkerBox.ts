import type { BlockEntity } from './containers'
import type { ItemStack } from './items'

/**
 * 潜影盒（v36，原版 ShulkerBoxBlock）：挖下来，里面的东西跟着走；放下去，还在里面。盒子里不能再放盒子。
 */
export const isBox = (name: string): boolean => /^(minecraft:)?(\w+_)?shulker_box$/.test(name)

/** 挖下来的那一个：里面有东西就带着 */
export function packBox(name: string, be: BlockEntity | undefined): ItemStack {
  const items = be?.items ?? []
  return items.some(Boolean) ? { item: name, count: 1, contents: [...items] } : { item: name, count: 1 }
}

/** 放下去：东西倒进刚建好的方块实体里 */
export function unpackBox(st: ItemStack, be: BlockEntity | null): void {
  st.contents?.forEach((s, i) => be && i < be.items.length && (be.items[i] = s && { ...s }))
}

/** 鼠标停在上面写什么（原版 ItemContainerContents.addToTooltip）：头五样，再加还有几样 */
export function boxLines(st: ItemStack, nameOf: (s: ItemStack) => string): string[] {
  const all = (st.contents ?? []).filter((s): s is ItemStack => !!s)
  const out = all.slice(0, 5).map((s) => `${nameOf(s)} x${s.count}`)
  if (all.length > 5) out.push(`还有 ${all.length - 5} 样……`)
  return out
}
