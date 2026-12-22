import { BOOK, compatible, ENCHANTED_BOOK, ENCHANTMENTS, enchantsOf, isEnchanted, repairsWith, setEnchants } from './enchant'
import { stackName, maxStack, type ItemStack } from './items'
import { maxDamage } from './tools'
import { sameItem } from './inventory'

/**
 * 铁砧和砂轮（v19，原版 AnvilMenu.createResult / GrindstoneMenu，1.21.4）。纯计算，界面在 ui/index.ts。
 *
 * 铁砧：左边是要加工的，右边是材料 / 同样的一件 / 附魔书，还能改名字。要花的等级 =
 *   两边以前加工过的代价（repairCost：每加工一次 × 2 + 1，所以越修越贵）
 *   + 每用一个材料 1 级（修 1/4 耐久）；拿同样的一件来合：2 级（两件的耐久加起来再多 12%）
 *   + 每种合过来的附魔 单价 × 等级（附魔书半价）；合不上的（锋利和亡灵杀手）每种 1 级
 *   + 改名字 1 级
 * 生存模式 40 级以上做不了（“过于昂贵”）；只改名字的话最多 39。
 * 300 组东西和原版服务端的铁砧对照过（tests/fixtures/ench19.json）。
 */

export interface AnvilResult {
  result: ItemStack | null
  /** 要多少级；40 以上而 result 是 null：过于昂贵 */
  cost: number
  /** 右边用掉几个（0 = 整组都用掉） */
  materials: number
}

const nextCost = (c: number) => Math.min(c * 2 + 1, 2147483647)

export function anvilResult(left: ItemStack | null, right: ItemStack | null, name: string | null, creative = false): AnvilResult {
  const nothing = { result: null, cost: 0, materials: 0 }
  if (!left) return nothing
  let work = 0
  let materials = 0
  const out: ItemStack = { ...left }
  const max = maxDamage(left.item)
  const ench = { ...enchantsOf(left) }
  if (right) {
    const book = right.item === ENCHANTED_BOOK
    if (max && repairsWith(left.item, right.item)) {
      let fix = Math.min(out.damage ?? 0, max >> 2)
      if (fix <= 0) return nothing
      while (fix > 0 && materials < right.count) {
        out.damage = out.damage! - fix
        work++
        materials++
        fix = Math.min(out.damage, max >> 2)
      }
    } else {
      if (!book && (left.item !== right.item || !max)) return nothing
      if (max && !book) {
        const sum = max - (left.damage ?? 0) + (max - (right.damage ?? 0) + Math.trunc((max * 12) / 100))
        const damage = Math.max(0, max - sum)
        if (damage < (out.damage ?? 0)) {
          out.damage = damage
          work += 2
        }
      }
      let did = false
      let refused = false
      for (const [id, l] of Object.entries(enchantsOf(right))) {
        const e = ENCHANTMENTS.get(id)
        if (!e) continue
        const have = ench[id] ?? 0
        const level = Math.min(have === l ? l + 1 : Math.max(l, have), e.maxLevel)
        let ok = creative || left.item === ENCHANTED_BOOK || e.supported.has(left.item)
        for (const other of Object.keys(ench)) {
          const o = ENCHANTMENTS.get(other)
          if (other === id || !o || compatible(e, o)) continue
          ok = false
          work++
        }
        if (!ok) {
          refused = true
          continue
        }
        did = true
        ench[id] = level
        work += (book ? Math.max(1, e.anvilCost >> 1) : e.anvilCost) * level
        if (left.count > 1) work = 40
      }
      if (refused && !did) return nothing
    }
  }
  let rename = 0
  if (name !== null && name.trim() !== '') {
    if (name !== stackName(left)) {
      rename = 1
      out.name = name
    }
  } else if (left.name !== undefined) {
    rename = 1
    delete out.name
  }
  work += rename
  if (work <= 0) return nothing
  let cost = Math.min((left.repairCost ?? 0) + (right?.repairCost ?? 0) + work, 2147483647)
  if (rename === work && cost >= 40) cost = 39
  if (cost >= 40 && !creative) return { result: null, cost, materials }
  let rc = Math.max(out.repairCost ?? 0, right?.repairCost ?? 0)
  if (rename !== work) rc = nextCost(rc)
  if (rc) out.repairCost = rc
  if (!out.damage) delete out.damage
  return { result: setEnchants(out, ench), cost, materials }
}

/** 用一次铁砧有 12% 的机会变旧：铁砧 → 开裂 → 损坏 → 没了（原版 AnvilBlock.damage）。返回新的方块名，null = 没了 */
export function wornAnvil(name: string): string | null {
  const steps = ['minecraft:anvil', 'minecraft:chipped_anvil', 'minecraft:damaged_anvil']
  return steps[steps.indexOf(name) + 1] ?? null
}

// ---------------------------------------------------------------- 砂轮

/** 能放进砂轮的：有耐久的，或者有附魔的 */
export const canGrind = (st: ItemStack): boolean => maxDamage(st.item) > 0 || isEnchanted(st)

const curses = (st: ItemStack) => Object.fromEntries(Object.entries(enchantsOf(st)).filter(([id]) => ENCHANTMENTS.get(id)?.curse))

/** 去掉附魔（诅咒去不掉），修理费按剩下几个附魔重新算；附魔书去光了变回书 */
function strip(st: ItemStack): ItemStack {
  const left = curses(st)
  const out = setEnchants(st, left)
  if (out.item === ENCHANTED_BOOK && !Object.keys(left).length) out.item = BOOK
  delete out.repairCost
  const rc = Object.keys(left).reduce(nextCost, 0)
  if (rc) out.repairCost = rc
  if (!out.damage) delete out.damage
  return out
}

/** 砂轮的结果：一件 → 去掉附魔；两件同样的 → 耐久加起来再多 5%，附魔也去掉 */
export function grindResult(a: ItemStack | null, b: ItemStack | null): ItemStack | null {
  if ((a?.count ?? 0) > 1 || (b?.count ?? 0) > 1) return null
  const one = a && b ? null : (a ?? b)
  if (!a || !b) return one && isEnchanted(one) ? strip(one) : null
  if (a.item !== b.item) return null
  const max = maxDamage(a.item)
  let count = 1
  if (!max) {
    if (maxStack(a.item) < 2 || !sameItem(a, b)) return null
    count = 2
  }
  const out: ItemStack = { ...a, count }
  if (max) out.damage = Math.max(0, max - (max - (a.damage ?? 0) + (max - (b.damage ?? 0)) + Math.trunc((max * 5) / 100)))
  // 第二件上的诅咒也跟过来
  return strip(setEnchants(out, { ...curses(b), ...enchantsOf(a) }))
}

/** 去掉的附魔还一点经验：各附魔的最低要求加起来的一半，再加上一个比它小的随机数 */
export function grindXp(stacks: (ItemStack | null)[], random: () => number = Math.random): number {
  let n = 0
  for (const st of stacks)
    for (const [id, l] of Object.entries(enchantsOf(st))) {
      const e = ENCHANTMENTS.get(id)
      if (e && !e.curse) n += e.minCost(l)
    }
  if (n <= 0) return 0
  const j = Math.ceil(n / 2)
  return j + Math.floor(random() * j)
}
