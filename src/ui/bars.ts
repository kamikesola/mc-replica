import type { BarColor, BossBar } from '../control/bars'

/** 每种颜色：边、中间、上面那道亮的；空着的那一截暗下去 */
const PAINT: Record<BarColor, [string, string, string]> = {
  pink: ['#a01c7c', '#ec3fbc', '#ff8ade'],
  blue: ['#0b5a86', '#1fa8e8', '#7fd6ff'],
  red: ['#8a1c10', '#e8432c', '#ff9684'],
  green: ['#12700c', '#36c42a', '#90f084'],
  yellow: ['#8c7a0c', '#e6d02a', '#fff48a'],
  purple: ['#4a1488', '#8a35dc', '#c290ff'],
  white: ['#8e8e8e', '#e6e6e6', '#ffffff']
}
const W = 182
const dim = (c: string) => `#${[1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * 0.32).toString(16).padStart(2, '0')).join('')}`

/** 血条（v35 只有末影龙的，v41 变成一串，原版 BossHealthOverlay）：182 × 5，长度跟着血走，每帧追一点 */
export class BossBars {
  private readonly rows = new Map<string, { el: HTMLElement; shown: number; key: string }>()

  constructor(private readonly root: HTMLElement) {}

  update(bars: readonly BossBar[]): void {
    const now = new Set(bars.map((b) => b.id))
    for (const [id, r] of this.rows)
      if (!now.has(id)) {
        r.el.remove()
        this.rows.delete(id)
      }
    for (const b of bars) {
      let r = this.rows.get(b.id)
      if (!r) {
        const el = document.createElement('div')
        el.innerHTML = `<span></span><canvas width="${W}" height="5"></canvas>`
        this.root.append(el)
        this.rows.set(b.id, (r = { el, shown: b.progress, key: '' }))
      }
      r.shown = Math.abs(b.progress - r.shown) < 0.002 ? b.progress : r.shown + (b.progress - r.shown) * 0.2
      const key = `${b.text}|${b.color}|${Math.ceil(r.shown * W)}`
      if (key === r.key) continue
      r.key = key
      this.draw(r.el, b, r.shown)
    }
  }
  private draw(el: HTMLElement, b: BossBar, shown: number): void {
    const colors = PAINT[b.color]
    const name = el.firstElementChild as HTMLElement
    name.textContent = b.text
    const g = (el.lastElementChild as HTMLCanvasElement).getContext('2d')!
    g.clearRect(0, 0, W, 5)
    const bar = (w: number, [edge, mid, light]: string[]) => {
      if (w <= 0) return
      for (const [y, h, c] of [[0, 5, edge], [1, 3, mid], [1, 1, light]] as [number, number, string][]) {
        g.fillStyle = c
        g.fillRect(0, y, w, h)
      }
    }
    bar(W, colors.map(dim))
    bar(Math.ceil(shown * W), colors)
  }
}
