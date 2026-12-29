import type { TradeMenu } from '../items/tradeMenu'
import type { ItemStack } from '../items/items'
import { levelCeil, levelFloor, LEVEL_NAMES, professionOf } from '../village/professions'
import { price, soldOut } from '../village/trades'

type Fill = (els: ArrayLike<Element>, stacks: (ItemStack | null)[]) => void
const $ = (id: string) => document.getElementById(id)!

/** 标题：图书管理员 - 学徒 */
export const tradeTitle = (m: TradeMenu): string => `${professionOf(m.villager.job).name} - ${LEVEL_NAMES[m.villager.level - 1] ?? ''}`

/** 左边一条一条挂着的（v40，原版 MerchantScreen）：涨了、降了价的把原价划掉；卖光的打叉。升级的时候会多出来，所以每次看看条数对不对 */
export function renderTrades(m: TradeMenu, fill: Fill): void {
  const list = $('tradeList')
  const { offers } = m
  if (list.children.length !== offers.length) {
    const slot = '<div class="slot"><img alt=""><b></b></div>'
    list.innerHTML = offers.map((_, i) => `<div class="offer" data-t="${i}">${slot}<span class="was"></span>${slot}<span class="arrow">→</span>${slot}</div>`).join('')
  }
  offers.forEach((o, i) => {
    const el = list.children[i]
    const now = price(o)
    fill(el.querySelectorAll('.slot'), [{ ...o.a, count: now }, o.b, o.sell])
    el.querySelector('.was')!.textContent = now !== o.a.count ? String(o.a.count) : ''
    el.classList.toggle('on', m.chosen === i)
    el.classList.toggle('out', soldOut(o))
    el.querySelector('.arrow')!.textContent = soldOut(o) ? '✕' : '→'
  })
  const out = !!m.active && soldOut(m.active)
  $('tradeArrow').classList.toggle('no', out)
  $('tradeHint').textContent = out ? '这一条卖完了，等他在工作的地方补货' : m.villager.level >= 5 ? '已经是大师了' : ''
  const { level, shop } = m.villager
  const [lo, hi] = [levelFloor(level), levelCeil(level)]
  const at = (x: number) => (hi > lo ? Math.min(Math.max((x - lo) / (hi - lo), 0), 1) * 100 : 100)
  $('tradeXp').style.width = `${at(shop.xp)}%`
  $('tradeNext').style.left = `${at(shop.xp)}%`
  $('tradeNext').style.width = `${m.active && !out ? at(shop.xp + m.active.xp) - at(shop.xp) : 0}%`
}
