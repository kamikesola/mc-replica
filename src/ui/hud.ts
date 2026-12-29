import { Horse } from '../entity/horse'
import type Control from '../control'
import { effectName, effectTime } from '../player/effects'
import { EFFECTS } from '../player/vitals'

/**
 * 物品栏上面的心、饥饿值、氧气泡（v10.4，对应原版 Gui.renderPlayerHealth）。
 *
 * 画在一张 182 × 76 像素的 canvas 上（和原版物品栏一样宽），CSS 放大成像素风。图标是自己画的 9 × 9 像素图，
 * 不用资源包（公开版 demo 没有资源包）。规则按原版：
 *   心        10 颗，每颗 2 点；伤害吸收的金心接在后面，满 10 颗换一行往上
 *             中毒变绿、凋零变黑；刚受伤闪白边；生命值 ≤ 4 时每颗心随机抖一下；生命恢复时一颗颗往上跳
 *   饥饿值    10 个鸡腿，从右往左；饥饿效果变绿；饱和度没了时偶尔抖一下
 *   氧气泡    眼睛在水里或者氧气没满时显示，在饥饿值上面一行；快用完的那个是破泡泡
 * v18：最下面一条经验条（原版 Gui.renderExperienceBar：182 × 5，填 进度 × 183 像素），等级数字在它上面正中间、绿色带黑边，0 级不写。
 * 创造模式不显示（原版也是）。
 */

const W = 182
/** 心、饥饿值的部分有多高；下面 6 像素是经验条（v18）。v26：生命提升、伤害吸收叠起来能有好几排，留 7 排 */
const H = 70
const FULL_H = 76

// 9 × 9 的像素图：. 透明，o 描边，其余字母按调色板上色
const HEART = [
  '.oo...oo.',
  'oxxo.oxxo',
  'oxwxoxxxo',
  'oxxxxxxxo',
  'oxxxxxxxo',
  '.oxxxxxo.',
  '..oxxxo..',
  '...oxo...',
  '....o....'
]
const DRUMSTICK = [
  '....ooo..',
  '...oxxxo.',
  '..oxwxxxo',
  '..oxxxxxo',
  '..oxxxxo.',
  '.obooxo..',
  'obbo.o...',
  '.oo......',
  '.........'
]
// v12：护甲（原版 hud/armor_full / armor_half / armor_empty，一件胸甲的样子）
const CHESTPLATE = [
  'oo.....oo',
  'oxoo.ooxo',
  'oxwxoxxxo',
  '.oxxxxxo.',
  '.oxwxxxo.',
  '.oxxxxxo.',
  '.oxwxxxo.',
  '.oxxxxxo.',
  '..ooooo..'
]
const BUBBLE = [
  '..ooooo..',
  '.oxxxxxo.',
  'oxwxxxxxo',
  'oxwxxxxxo',
  'oxxxxxxxo',
  'oxxxxxxxo',
  'oxxxxxxxo',
  '.oxxxxxo.',
  '..ooooo..'
]
const POP = [
  '.........',
  '.........',
  '..o...o..',
  '...oxo...',
  '...x.x...',
  '...oxo...',
  '..o...o..',
  '.........',
  '.........'
]

// v18：等级数字（5 × 7 像素，和原版默认字体的样子一样粗）
const DIGITS = [
  '.xxx.x...xx..xxx.x.xxx..xx...x.xxx.',
  '..x...xx....x....x....x....x..xxxxx',
  '.xxx.x...x....x..xx..x...x...xxxxxx',
  '.xxx.x...x....x..xx.....xx...x.xxx.',
  '...xx..x.x.x..xxxxxx....x....x....x',
  'xxxxxx....xxxx.....x....xx...x.xxx.',
  '..xx..x...x....xxxx.x...xx...x.xxx.',
  'xxxxxx...x....x...x...x....x....x..',
  '.xxx.x...xx...x.xxx.x...xx...x.xxx.',
  '.xxx.x...xx...x.xxxx....x...x..xx..'
]

/** 写一串数字，(x, y) 是左上角 */
function digits(g: CanvasRenderingContext2D, text: string, x: number, y: number, color: string): void {
  g.fillStyle = color
  for (const [i, ch] of [...text].entries()) for (let k = 0; k < 35; k++) if (DIGITS[Number(ch)]?.[k] === 'x') g.fillRect(x + i * 6 + (k % 5), y + Math.floor(k / 5), 1, 1)
}

type Palette = Record<string, string>
const CONTAINER: Palette = { o: '#1a0a0a', x: '#3a3030', w: '#3a3030', b: '#3a3030' }
const HEART_COLORS: Record<string, Palette> = {
  normal: { o: '#1a0a0a', x: '#d81818', w: '#ff9c9c' },
  poison: { o: '#1a0a0a', x: '#8c9a24', w: '#d2df7a' },
  wither: { o: '#0a0a0a', x: '#2a2a2a', w: '#6a6a6a' },
  absorb: { o: '#3a2a00', x: '#e8b820', w: '#fff0a0' }
}
/** 马的心：橙一点 */
const STEED: Palette = { o: '#1a0a0a', x: '#d86a28', w: '#ffc89c' }
const FOOD_COLORS: Record<string, Palette> = {
  normal: { o: '#2a1206', x: '#b8642a', w: '#e8a060', b: '#efe6d2' },
  hunger: { o: '#152006', x: '#6f8a2e', w: '#a8c060', b: '#c8d8a0' }
}
const BUBBLE_COLORS: Palette = { o: '#183870', x: '#3a7ad8', w: '#d8ecff' }
const ARMOR_COLORS: Palette = { o: '#1e1e1e', x: '#c6c6c6', w: '#ffffff' }

/** 画一个 9 × 9 图标；half = 只画左半边（半颗心、半个鸡腿） */
function sprite(g: CanvasRenderingContext2D, art: string[], pal: Palette, x: number, y: number, half = false): void {
  for (let r = 0; r < 9; r++)
    for (let c = 0; c < (half ? 5 : 9); c++) {
      const ch = art[r][c]
      if (ch === '.') continue
      g.fillStyle = pal[ch] ?? pal.x
      g.fillRect(x + c, y + r, 1, 1)
    }
}

export default class Hud {
  private g: CanvasRenderingContext2D
  private last = ''
  private useBar = document.getElementById('useBar')!
  private fire = document.getElementById('fireOverlay')!
  private attackBar = document.getElementById('attackBar')!
  private boss = document.getElementById('bossBar')!
  private bossShown = -1

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly control: Control
  ) {
    this.g = canvas.getContext('2d')!
    this.g.imageSmoothingEnabled = false
  }

  /** 末影龙的血条（v35，原版 BossHealthOverlay）：182 × 5，粉红的，长度跟着血走，每帧追一点 */
  private bossBar(k: number | null): void {
    this.boss.classList.toggle('hidden', k === null)
    if (k === null) return void (this.bossShown = -1)
    const was = this.bossShown
    this.bossShown = was < 0 ? k : Math.abs(k - was) < 0.002 ? k : was + (k - was) * 0.2
    if (this.bossShown === was) return
    this.boss.firstElementChild!.textContent = '末影龙'
    const g = (this.boss.lastElementChild as HTMLCanvasElement).getContext('2d')!
    const bar = (w: number, edge: string, mid: string, light: string) => {
      if (w <= 0) return
      for (const [y, h, c] of [[0, 5, edge], [1, 3, mid], [1, 1, light]] as [number, number, string][]) {
        g.fillStyle = c
        g.fillRect(0, y, w, h)
      }
    }
    g.clearRect(0, 0, W, 5)
    bar(W, '#2c0a24', '#5a1748', '#6b2057')
    bar(Math.ceil(this.bossShown * W), '#a01c7c', '#ec3fbc', '#ff8ade')
  }

  /** 马的跳跃条（v39）：攒到 0.8 以上算满，松手的时候越靠右跳得越高 */
  private jumpBar(k: number): void {
    const g = this.g
    const y = H + 1
    g.fillStyle = '#12141c'
    g.fillRect(0, y, W, 5)
    g.fillStyle = '#39415c'
    g.fillRect(1, y + 1, W - 2, 3)
    const w = Math.trunc(k * (W + 1))
    if (w <= 0) return
    g.fillStyle = '#4a74d8'
    g.fillRect(0, y, Math.min(w, W), 5)
    g.fillStyle = '#a9c8ff'
    g.fillRect(0, y + 1, Math.min(w, W), 2)
  }

  update(): void {
    const c = this.control
    this.bossBar(c.dragons.bar)
    const v = c.vitals
    const survival = c.mode === 'survival'
    // v39：骑着马：经验条换成跳跃条，创造模式也看得见；饥饿值换成马的血
    const steed = c.vehicles.riding instanceof Horse ? c.vehicles.riding : null
    const jumper = c.vehicles.jumper
    this.canvas.classList.toggle('hidden', (!survival && !jumper) || !c.spawned)
    // 吃东西的进度、身上着火（屏幕下面一层火光）
    const u = c.using
    this.useBar.classList.toggle('hidden', !u || u.kind === 'block' || c.perspective > 0)
    if (u) (this.useBar.firstElementChild as HTMLElement).style.width = `${((u.total - u.remaining) / u.total) * 100}%`
    this.fire.classList.toggle('hidden', !v.onFire || c.mode === 'creative' || v.effects.has('fire_resistance'))
    // v11：攻击冷却没好时，准星下面一条小进度（原版 attackIndicator：对着生物、或者冷却没满时显示）
    const s = c.attackStrength
    this.attackBar.classList.toggle('hidden', !!u || s >= 1 || c.perspective > 0)
    if (s < 1) (this.attackBar.firstElementChild as HTMLElement).style.width = `${s * 100}%`
    if (!survival) {
      const key = jumper ? `jump${c.vehicles.charge}` : ''
      if (key === this.last || !jumper) return
      this.last = key
      this.g.clearRect(0, 0, W, FULL_H)
      return this.jumpBar(c.vehicles.charge)
    }

    const p = c.player
    const t = v.tickCount
    const low = v.health + v.absorption <= 4
    const regen = v.effects.has('regeneration')
    const showAir = p.eyeInWater || v.air < v.maxAir
    // 只有会变的东西变了才重画（抖动、跳动每 tick 都变，这时候每 tick 画一次）
    const key = [jumper ? c.vehicles.charge : -1, steed ? `${Math.ceil(steed.vitals.health)}/${steed.vitals.maxHealth}` : '', c.xp.level, c.xp.progress, v.armor, Math.ceil(v.health), Math.ceil(v.absorption), v.maxHealth, v.food.foodLevel, v.air, showAir, [...v.effects.keys()].join(), v.invulnerableTime > 10 ? Math.floor(v.invulnerableTime / 3) % 2 : -1, low || regen || v.food.saturation <= 0 ? t : 0].join('|')
    if (key === this.last) return
    this.last = key
    const g = this.g
    g.clearRect(0, 0, W, FULL_H)

    // ---- 心
    const kind = v.effects.has('wither') ? 'wither' : v.effects.has('poison') ? 'poison' : 'normal'
    const blink = v.invulnerableTime > 10 && Math.floor(v.invulnerableTime / 3) % 2 === 1
    const hp = Math.ceil(v.health)
    const abs = Math.ceil(v.absorption)
    const containers = Math.ceil(v.maxHealth / 2)
    const total = containers + Math.ceil(abs / 2)
    const bounce = regen ? t % Math.ceil(v.maxHealth + 5) : -1
    for (let i = total - 1; i >= 0; i--) {
      const x = (i % 10) * 8
      let y = H - 9 - Math.floor(i / 10) * 10
      if (low) y += Math.floor(Math.random() * 2)
      if (i === bounce) y -= 2
      const box = blink ? { ...CONTAINER, o: '#ffffff' } : CONTAINER
      sprite(g, HEART, box, x, y)
      if (i < containers) {
        if (i * 2 + 1 < hp) sprite(g, HEART, HEART_COLORS[kind], x, y)
        else if (i * 2 + 1 === hp) sprite(g, HEART, HEART_COLORS[kind], x, y, true)
      } else {
        const j = i - containers
        if (j * 2 + 1 < abs) sprite(g, HEART, HEART_COLORS.absorb, x, y)
        else if (j * 2 + 1 === abs) sprite(g, HEART, HEART_COLORS.absorb, x, y, true)
      }
    }

    // ---- 饥饿值（从右往左）
    const fk = v.effects.has('hunger') ? 'hunger' : 'normal'
    const food = v.food.foodLevel
    // v39：马的心（原版 renderVehicleHealth）：从右往左，10 颗一排往上摞，最多 30 颗
    const horse = steed ? Math.ceil(steed.vitals.health) : 0
    const row = steed ? Math.min(30, Math.trunc((steed.vitals.maxHealth + 0.5) / 2)) : 0
    for (let i = 0; i < row; i++) {
      const [x, y] = [W - 9 - (i % 10) * 8, H - 9 - Math.floor(i / 10) * 10]
      sprite(g, HEART, CONTAINER, x, y)
      if (i * 2 + 1 <= horse) sprite(g, HEART, STEED, x, y, i * 2 + 1 === horse)
    }
    for (let i = 0; i < (steed ? 0 : 10); i++) {
      const x = W - 9 - i * 8
      let y = H - 9
      if (v.food.saturation <= 0 && t % (food * 3 + 1) === 0) y += Math.floor(Math.random() * 3) - 1
      sprite(g, DRUMSTICK, CONTAINER, x, y)
      if (i * 2 + 1 < food) sprite(g, DRUMSTICK, FOOD_COLORS[fk], x, y)
      else if (i * 2 + 1 === food) sprite(g, DRUMSTICK, FOOD_COLORS[fk], x, y, true)
    }

    // ---- 氧气（原版：完整的泡 ceil((氧气 - 2) × 10 / 300) 个，后面再跟着正在破的）
    if (showAir) {
      const full = Math.ceil(((v.air - 2) * 10) / v.maxAir)
      const popping = Math.ceil((v.air * 10) / v.maxAir) - full
      for (let i = 0; i < full + popping; i++) sprite(g, i < full ? BUBBLE : POP, BUBBLE_COLORS, W - 9 - i * 8, H - 19 - Math.max(0, Math.ceil(row / 10) - 1) * 10)
    }

    // ---- 护甲（v12，原版 Gui.renderArmor：心的上面一排，有护甲才画；每 2 点一件，单数是半件）
    const armor = v.armor
    if (armor > 0) {
      const y = H - 9 - Math.ceil(total / 10) * 10
      for (let i = 0; i < 10; i++) {
        const x = i * 8
        sprite(g, CHESTPLATE, CONTAINER, x, y)
        if (i * 2 + 1 < armor) sprite(g, CHESTPLATE, ARMOR_COLORS, x, y)
        else if (i * 2 + 1 === armor) sprite(g, CHESTPLATE, ARMOR_COLORS, x, y, true)
      }
    }

    if (jumper) return this.jumpBar(c.vehicles.charge)
    // ---- 经验条、等级（v18）
    const bar = H + 1
    g.fillStyle = '#0a0f05'
    g.fillRect(0, bar, W, 5)
    g.fillStyle = '#2b3a1c'
    g.fillRect(1, bar + 1, W - 2, 3)
    const fill = Math.min(Math.trunc(c.xp.progress * (W + 1)), W)
    if (fill > 0) {
      g.fillStyle = '#5c9a12'
      g.fillRect(0, bar, fill, 5)
      g.fillStyle = '#80ff20'
      g.fillRect(0, bar + 1, fill, 2)
    }
    // 每 1/18 一道刻度
    g.fillStyle = 'rgba(0, 0, 0, 0.45)'
    for (let i = 1; i < 18; i++) g.fillRect(Math.round((i * W) / 18), bar + 1, 1, 3)
    if (c.xp.level > 0) {
      const text = String(c.xp.level)
      const x = Math.floor((W - text.length * 6) / 2)
      const y = bar - 6
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) digits(g, text, x + dx, y + dy, '#000')
      digits(g, text, x, y, '#80ff20')
    }
  }
}

/** 药水效果的小图标：右上角一排色块，显示剩余时间（原版右上角的效果图标） */
export function effectList(control: Control): string {
  const out: string[] = []
  for (const [id, e] of control.vitals.effects) {
    const info = EFFECTS[id]
    const time = effectTime(e.duration)
    out.push(`<div class="effect ${info?.kind ?? ''}"><i style="background:${info?.color ?? '#888'}"></i>${effectName(id, e.amplifier)}<span>${time}</span></div>`)
  }
  return out.join('')
}
