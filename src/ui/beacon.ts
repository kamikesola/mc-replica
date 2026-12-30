import { beaconRange, TIERS } from '../beacon/beacon'
import type { Page } from '../control/desk'
import { allows } from '../items/beaconMenu'
import { effectName } from '../player/effects'

type Shown = NonNullable<Page['beacon']>
const $ = (id: string) => document.getElementById(id)!
const button = (m: Shown, effect: string, second: boolean, text: string): string => {
  const on = second ? m.secondary === effect : m.primary === effect
  return `<button data-e="${effect}" data-s="${second ? 1 : ''}" class="${on ? 'on' : ''}" ${allows(m.levels, m.primary, effect, second) ? '' : 'disabled'}>${text}</button>`
}

/**
 * 信标的界面（v41，原版 BeaconScreen）：左边按层数一排一排挑第一个效果，右边是 4 层才有的第二个（生命恢复，或者把第一个升到 II）。
 * 放上一个锭、宝石，点“确定”才算数。每次刷新都重画按钮，界面开着的时候底座被拆了也看得出来
 */
export function renderBeacon(m: Shown): void {
  const { levels } = m
  const rows = TIERS.slice(0, 3).map((t, i) => `<div class="row"><span class="${levels > i ? '' : 'far'}">${i + 1} 层</span>${t.map((e) => button(m, e, false, effectName(e, 0))).join('')}</div>`)
  const more = [...TIERS[3].map((e) => button(m, e, true, effectName(e, 0))), ...(m.primary ? [button(m, m.primary, true, effectName(m.primary, 1))] : [])]
  const html = `<div>${rows.join('')}</div><div class="more"><span class="${levels >= 4 ? '' : 'far'}">4 层再加一个</span>${more.join('')}</div>`
  const box = $('beaconPick')
  if (box.dataset.now !== html) {
    box.dataset.now = html
    box.innerHTML = html
  }
  ;($('beaconOk') as HTMLButtonElement).disabled = !m.ready
  $('beaconHint').textContent = levels ? `底座 ${levels} 层，管 ${beaconRange(levels)} 格远` : '底座还没有搭好，或者头顶被挡住了'
}
