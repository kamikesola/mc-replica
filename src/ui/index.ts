import type { Source } from '../sound/bus'
import type { SoundEngine } from '../sound/engine'
import type { Clouds } from '../sky/clouds'
import type { WeatherKind } from '../weather/cycle'
import type Control from '../control'
import type { Page, PageKind, Place, Press } from '../control/desk'
import type Core from '../core'
import type Terrain from '../terrain'
import type Sky from '../sky'
import { iconKey, itemIcon, portalImage, stackIcon } from './icons'
import { itemName, stackName, type ItemStack } from '../items/items'
import { enchantName, ENCHANTMENTS, isEnchanted, sortedEnchants } from '../items/enchant'
import { armorSlotOf } from '../items/armor'
import { materialOf, patternOf, sameTrim, trimLines } from '../items/trims'
import { Doll } from '../entity/playerRender'
import type { MobRenderer } from '../entity/render'
import { renderBeacon } from './beacon'
import { renderTrades } from './trade'
import { DISABLED, SHIELD } from '../control/guard'
import { boxLines } from '../items/shulkerBox'
import { brew, isPotionItem, potionLines } from '../items/potions'
import { EFFECTS } from '../player/vitals'
import { maxDamage } from '../items/tools'
import type { WorldInfo } from '../terrain/worker/protocol'
import { $, isMobile } from '../utils'
import Hud, { effectList } from './hud'
import F3 from './debug/f3'
import NoiseMap from './debug/noiseMap'
import SavesPanel from './saves'
import { sleepOverlayAlpha } from '../player/bed'
import { DIMENSION_NAMES, dimensionOf } from '../save/dimension'
import { modBlocks, modCatalog, modData, modItems, setModCatalog } from '../mod/content'
import { installMod, setModEnabled, uninstallMod } from '../mod/storage'
import { packageFromFiles } from '../mod/package'
import { readZip } from '../mod/zip'
import type { SaveStore } from '../save/store'

/**
 * UI：所有 HTML 界面（对应原项目的 UI 类）。
 *
 *   菜单     开始 / 继续 / 换种子、换 noise_settings、调视距
 *   准星     屏幕中间的 +
 *   物品栏   底部 9 格，数字键 / 滚轮切换
 *   F3       调试信息（ui/debug/f3.ts）
 *   M        噪声图面板（ui/debug/noiseMap.ts）
 *
 * 界面元素都写在 index.html 里，这里只负责取出来、绑定事件、每帧刷新。
 */
export default class UI {
  f3: F3
  noiseMap: NoiseMap
  /** 存档（v8） */
  saves: SavesPanel
  menu = $('menu')
  playButton = $<HTMLButtonElement>('play')
  status = $('loadingStatus')
  hotbar = $('hotbar')
  private cooling = false

  /** 心、饥饿值、氧气（v10.4） */
  hud: Hud
  private effectsEl = $('effects')
  private lastEffects = ''
  private frames = 0
  private fps = 0
  private fpsTime = performance.now()
  private lastHotbar = ''
  private timeInput: HTMLInputElement | null = null

  constructor(
    private readonly core: Core,
    private readonly terrain: Terrain,
    private readonly control: Control,
    private readonly sky: Sky,
    store: SaveStore
  ) {
    this.f3 = new F3(core, terrain, control)
    this.hud = new Hud($<HTMLCanvasElement>('vitalsHud'), control)
    this.saves = new SavesPanel(store, terrain)
    this.renderMods()
    this.bindModInstall()
    this.initChat()
    this.noiseMap = new NoiseMap(terrain, control)
    this.initMenu()
    this.initHotbar()
    this.initInventory()
    // v10：游戏模式
    const mode = $<HTMLSelectElement>('modeSelect')
    mode.addEventListener('change', () => this.control.setMode(mode.value as 'creative' | 'survival'))
    // v10.4：难度、死亡界面
    const difficulty = $<HTMLSelectElement>('difficultySelect')
    difficulty.addEventListener('change', () => (this.control.difficulty = difficulty.value as typeof this.control.difficulty))
    this.control.onDeath = (message) => {
      this.hideScreen()
      this.menu.classList.add('hidden')
      $('deathMessage').textContent = message
      $('deathScore').textContent = String(this.control.xp.score) // v18：分数 = 得过的经验
      $('deathScreen').classList.remove('hidden')
      this.control.control.unlock()
    }
    $('respawn').addEventListener('click', () => {
      $('deathScreen').classList.add('hidden')
      this.control.respawn()
      this.control.control.lock()
    })
    // v13：提示文字、睡觉
    this.control.onMessage = (text, where) => (where === 'actionbar' ? this.actionBar(text) : this.chat(text))
    this.control.onSleep = (sleeping) => {
      $('sleepScreen').classList.toggle('hidden', !sleeping)
      if (sleeping) {
        this.hideScreen()
        this.control.control.unlock() // 原版躺下时打开 InBedChatScreen，鼠标松开
      } else if (!this.control.vitals.dead) this.control.control.lock() // 点“离开床”是用户操作，能直接锁鼠标；被叫醒锁不上就显示菜单（见 unlock）
    }
    $('leaveBed').addEventListener('click', () => this.control.me.bed.wakeUp())
    // 被叫醒时（天亮、跳过夜晚、受伤）不是用户操作，浏览器不让锁鼠标 → 显示菜单，点“继续游戏”
    document.addEventListener('pointerlockerror', () => {
      if (!this.control.vitals.dead && !this.inventoryOpen) {
        this.menu.classList.remove('hidden')
        this.playButton.textContent = '继续游戏'
      }
    })
    // 躺着时按 Esc 也是离开床（原版 InBedChatScreen.onClose）
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.control.me.bed.sleeping) this.control.me.bed.wakeUp()
    })
  }

  // ---------------------------------------------------------------- 菜单

  initMenu = () => {
    const seed = $<HTMLInputElement>('seedInput')
    const distance = $<HTMLSelectElement>('distance')
    const q = new URLSearchParams(location.search)
    seed.value = q.get('seed') ?? '42'
    distance.value = String(this.terrain.distance)

    // 开始 / 继续：锁定鼠标，进入游戏
    this.playButton.addEventListener('click', () => {
      if (isMobile) return alert('暂不支持手机，请用电脑浏览器打开')
      this.control.control.lock()
    })
    this.control.control.addEventListener('lock', () => this.menu.classList.add('hidden'))
    this.control.control.addEventListener('unlock', () => {
      if (this.inventoryOpen) return // v10：打开背包时也会松开鼠标，但不显示菜单
      if (this.chatOpen) return // v16：聊天栏打开时也是
      if (this.control.vitals.dead) return // v10.4：死了显示死亡界面，不显示菜单
      if (this.control.me.bed.sleeping) return // v13：躺在床上显示“离开床”按钮，不显示菜单
      this.menu.classList.remove('hidden')
      this.playButton.textContent = '继续游戏'
    })

    // 换种子 / noise_settings：改地址栏参数后刷新页面，最简单也最不容易出错
    $('regenerate').addEventListener('click', () => {
      const params = new URLSearchParams({
        seed: seed.value.trim() || '42',
        settings: $<HTMLSelectElement>('settingsSelect').value,
        distance: distance.value
      })
      location.search = params.toString()
    })

    distance.addEventListener('change', () => this.setDistance(Number(distance.value)))
    const bobbing = $<HTMLInputElement>('bobbing')
    bobbing.addEventListener('change', () => (this.control.bobbing = bobbing.checked))

    // 时间和亮度（v6）：原版的 /time set、doDaylightCycle 游戏规则、“亮度”选项
    const time = $<HTMLInputElement>('timeInput')
    const cycle = $<HTMLInputElement>('daylightCycle')
    const gamma = $<HTMLSelectElement>('gamma')
    time.addEventListener('input', () => (this.terrain.dayTime = Number(time.value)))
    cycle.addEventListener('change', () => (this.terrain.daylightCycle = cycle.checked))
    gamma.addEventListener('change', () => (this.sky.gamma = Number(gamma.value)))
    // v20：天气（原版 /weather、doWeatherCycle）、云
    const weather = $<HTMLSelectElement>('weatherSelect')
    const weatherCycle = $<HTMLInputElement>('weatherCycle')
    const clouds = $<HTMLInputElement>('cloudsOn')
    weather.addEventListener('change', () => this.control.setWeather(weather.value as WeatherKind))
    weatherCycle.addEventListener('change', () => (this.terrain.weather.cycle = weatherCycle.checked))
    clouds.addEventListener('change', () => this.clouds && (this.clouds.enabled = clouds.checked))
    if (q.get('time')) this.terrain.dayTime = Number(q.get('time'))
    this.timeInput = time
    if (q.get('distance')) {
      distance.value = q.get('distance')!
      this.setDistance(Number(distance.value))
    }
  }

  /** 云（game.ts 设） */
  clouds: Clouds | null = null

  /** 菜单开着时，天气那两项跟着游戏走（天气自己变了、用命令改了） */
  private syncWeather(): void {
    if (this.menu.classList.contains('hidden')) return
    const w = this.terrain.weather
    const s = $<HTMLSelectElement>('weatherSelect')
    if (document.activeElement !== s && s.value !== w.state.kind) s.value = w.state.kind
    const c = $<HTMLInputElement>('weatherCycle')
    if (c.checked !== w.cycle) c.checked = w.cycle
  }

  setDistance(chunks: number) {
    this.terrain.distance = chunks
    this.core.setFogDistance(chunks * 16)
  }

  /** 传送门的图：第一次用到的时候才画 */
  private portalPainted = false
  private paintPortal() {
    if (this.portalPainted || !(this.lastVeil > 0 || this.lastHeading)) return
    this.portalPainted = true
    void portalImage(this.terrain.pack).then((url) => ['portalOverlay', 'travelScreen'].forEach((id) => $(id).style.setProperty('--portal', `url(${url})`)))
  }
  private lastVeil = -1
  private lastHeading: string | null = null
  /** 传送门的紫色、换维度时的等待画面（v28） */
  private updatePortal() {
    const veil = this.control.spawned ? Math.round(this.control.portalVeil * 100) / 100 : 0
    if (veil !== this.lastVeil) {
      $('portalOverlay').style.opacity = String((this.lastVeil = veil))
      this.paintPortal()
    }
    const to = this.control.crossing.heading
    if (to === this.lastHeading) return
    this.lastHeading = to
    this.paintPortal()
    $('travelScreen').classList.toggle('hidden', !to)
    if (to) $('travelText').textContent = `正在前往${DIMENSION_NAMES[to]}…`
  }

  /** 要去另一个维度了（v28）：开着的界面都关掉 */
  leaveWorld() {
    this.closeScreen(true)
  }

  /** 到了另一个维度（v28）：和维度有关的信息换掉 */
  onDimension(info: WorldInfo) {
    this.noiseMap.setFields(info.routerFields)
    this.worldInfo(info)
  }

  /** Worker 准备好之后调用：填菜单里的信息 */
  onWorldReady(info: WorldInfo) {
    // v28：上次在下界退出的，“世界设置”里还是显示存档自己的那一种
    const w0 = this.terrain.world
    const away = w0 && w0.dimension !== dimensionOf(w0.meta.settings)
    const own = away ? [w0.meta.settings, `minecraft:${dimensionOf(w0.meta.settings)}`].find((id) => info.allSettings.includes(id)) ?? info.allSettings.find((id) => dimensionOf(id) === dimensionOf(w0.meta.settings)) : info.settings
    $<HTMLSelectElement>('settingsSelect').innerHTML = info.allSettings
      .map((id) => `<option${id === own ? ' selected' : ''}>${id}</option>`)
      .join('')
    this.worldInfo(info)
    this.noiseMap.setFields(info.routerFields)
    this.setDistance(this.terrain.distance)
    this.saves.refresh()
    $<HTMLSelectElement>('modeSelect').value = this.control.mode
    $<HTMLSelectElement>('difficultySelect').value = this.control.difficulty
    const w = this.terrain.world
    if (w) $('saveStatus').textContent = `当前存档：${w.meta.name}`
  }

  private worldInfo(info: WorldInfo) {
    const vanilla = info.packs.some((p) => p.name !== 'builtin')
    // 公开部署的 demo（npm run build:public）不带原版数据和资源包：说清楚看到的是什么、怎么看到原版效果
    const missing = import.meta.env.MODE === 'public'
      ? ' · 这是公开版 demo：地形是自己写的简化版，纹理是程序画的。原版地形和外观需要克隆仓库、放入你自己的 1.21.4 数据后本地运行（见 README）'
      : ' · 没有检测到原版数据包，正在使用 demo 简化地形（见 datapacks/README.md）'
    $('worldInfo').textContent = `种子 ${info.seed} · ${info.settings}` + (vanilla ? '' : missing)
  }

  // ---------------------------------------------------------------- 物品栏

  initHotbar = () => {
    // v10：物品栏是背包的前 9 格，每格一个物品图标（ui/icons.ts）和数量
    this.hotbar.innerHTML = Array.from({ length: 9 }, (_, i) => `<div class="slot"><img alt=""><b></b><span>${i + 1}</span></div>`).join('')
  }

  /** 每个格子现在是什么（鼠标移上去显示说明，v19） */
  private stackOf = new WeakMap<HTMLElement, ItemStack | null>()

  /** 物品的说明（v19）：名字、附魔（诅咒是红的）、耐久 */
  private tooltip(st: ItemStack): string {
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
    const out = [`<div class="${isEnchanted(st) ? 'rare' : ''} ${st.name ? 'named' : ''}">${esc(stackName(st))}</div>`]
    for (const [id, l] of sortedEnchants(st)) out.push(`<div class="${ENCHANTMENTS.get(id)?.curse ? 'curse' : 'ench'}">${esc(enchantName(id, l))}</div>`)
    // v26：药水里有什么效果
    const fx = potionLines(st)
    for (const l of fx) out.push(`<div class="fx ${EFFECTS[l.id]?.kind === 'bad' ? 'bad' : ''}">${esc(l.text)}</div>`)
    if (isPotionItem(st.item) && !fx.length) out.push('<div class="dim">没有效果</div>')
    if (st.trim) out.push('<div class="dim">升级：</div>', ...trimLines(st.trim).map((l) => `<div style="color:${l.color}">&nbsp;${esc(l.text)}</div>`)) // v33
    if (st.charged) out.push(`<div class="dim">上好弦了：${esc(stackName({ ...st.charged, count: 1 }))}</div>`) // v31
    for (const l of boxLines(st, stackName)) out.push(`<div class="dim">${esc(l)}</div>`) // v36
    if (st.item === 'minecraft:firework_rocket') out.push(`<div class="dim">飞行时间：${st.flight ?? 1}</div>`)
    const max = maxDamage(st.item)
    if (max && st.damage) out.push(`<div>耐久度 ${max - st.damage} / ${max}</div>`)
    return out.join('')
  }

  /** 把一组格子画成背包里的物品（图标是异步的，读好了再填进去） */
  private fillSlots(els: ArrayLike<Element>, stacks: (ItemStack | null)[]) {
    for (let i = 0; i < els.length; i++) {
      const el = els[i] as HTMLElement
      const st = stacks[i]
      const img = el.querySelector('img')!
      const count = el.querySelector('b')!
      // v19：说明是自己画的（#tooltip）；附魔的东西发光
      el.classList.toggle('glint', !!st && (isEnchanted(st) || st.item === 'minecraft:experience_bottle'))
      this.stackOf.set(el, st)
      count.textContent = st && st.count > 1 ? String(st.count) : ''
      // v10.1：耐久条（原版 ItemStack.getBarWidth / getBarColor：13 像素宽，颜色从绿到红）
      const max = st ? maxDamage(st.item) : 0
      let bar = el.querySelector('i')
      if (st && max && st.damage) {
        if (!bar) bar = el.appendChild(document.createElement('i'))
        const f = Math.max(0, (max - st.damage) / max)
        bar.style.width = `${Math.round(13 - (st.damage * 13) / max) * 2}px`
        bar.style.background = `hsl(${Math.round(f * 120)}, 100%, 50%)`
      } else bar?.remove()
      if (!st) {
        img.removeAttribute('src')
        img.dataset.item = ''
        continue
      }
      const key = iconKey(st)
      if (img.dataset.item === key) continue
      img.dataset.item = key
      stackIcon(st, this.terrain.pack).then((url) => {
        if (img.dataset.item !== key) return
        img.src = url
        el.style.setProperty('--icon', `url("${url}")`)
      })
    }
  }

  // ---------------------------------------------------------------- 翻开的界面（v10 背包，v10.1 合成，v10.3 箱子……）
  // v45：东西在哪、点了怎么算都在 control/desk.ts；这里照着它的 page、cells、dials 画，点了就 press。
  // 做客的时候那三样是主人发来的，press 也发到主人那边，画的办法一样

  /** 界面开着；关掉的是哪一次：做客的时候说了“合上”，主人那边过一会儿才合上，这期间不再翻开 */
  inventoryOpen = false
  private invEl = $('inventory')
  private pageShown = 0
  private pageClosed = 0
  private drawnTick = -1
  private get desk() {
    return this.control.me.desk
  }
  /** 做一件事，马上重画 */
  private press(p: Press): void {
    this.desk.press(p)
    this.drawnTick = -1
    this.syncScreen()
  }

  initInventory = () => {
    const grid = (n: number, from: number) => Array.from({ length: n }, (_, i) => `<div class="slot" data-i="${from + i}"><img alt=""><b></b></div>`).join('')
    $('invMain').innerHTML = grid(27, 9)
    $('invBar').innerHTML = grid(9, 0)
    this.invEl.addEventListener('mousedown', (e) => {
      const el = (e.target as HTMLElement).closest('.slot') as HTMLElement | null
      if (!el) return
      const d = el.dataset
      const [at, i] = ((): [Place, string] | [null, null] => {
        if (d.m !== undefined) return ['menu', d.m]
        if (d.i !== undefined) return ['bag', d.i]
        if (d.a !== undefined) return ['armor', d.a]
        if (d.c !== undefined) return ['craft', d.c]
        return d.r !== undefined ? ['made', '0'] : [null, null]
      })()
      if (at) this.press({ do: 'click', at, i: Number(i), right: e.button === 2, shift: e.shiftKey })
    })
    this.invEl.addEventListener('mousemove', (e) => {
      if (this.doll) this.doll.mouse = { x: e.clientX, y: e.clientY }
      const c = $('invCursor')
      c.style.left = `${e.clientX - 24}px`
      c.style.top = `${e.clientY - 24}px`
      // v19：说明跟着鼠标
      const el = (e.target as HTMLElement).closest('.slot') as HTMLElement | null
      const st = el && this.stackOf.get(el)
      const tip = $('tooltip')
      tip.classList.toggle('hidden', !st || !!this.control.cursor)
      if (!st) return
      tip.innerHTML = this.tooltip(st)
      tip.style.left = `${Math.min(e.clientX + 16, innerWidth - tip.offsetWidth - 8)}px`
      tip.style.top = `${Math.max(8, Math.min(e.clientY - 12, innerHeight - tip.offsetHeight - 8))}px`
    })
    document.addEventListener('keydown', (e) => {
      if (e.code === 'KeyE' && this.control.control.isLocked && !e.repeat && !this.inventoryOpen) this.press({ do: 'open' })
      else if (e.target === $('anvilName') && e.code !== 'Escape') return // v19：正在打字
      else if (e.code === 'KeyF' && this.inventoryOpen && !e.repeat) {
        // v38：指着背包里的一格按 F：和副手换
        const i = Number(this.invEl.querySelector<HTMLElement>('.slot:hover')?.dataset.i ?? 36)
        if (i !== 36) this.press({ do: 'swap', i })
      } else if ((e.code === 'KeyE' || e.code === 'Escape') && this.inventoryOpen) this.closeScreen(e.code === 'KeyE')
    })
    // v41
    $('beaconPick').addEventListener('mousedown', (e) => {
      const b = (e.target as HTMLElement).closest('button')
      if (b) this.press({ do: 'effect', effect: b.dataset.e!, second: !!b.dataset.s })
    })
    $('beaconOk').addEventListener('click', () => this.press({ do: 'confirm' }))
    $('tradeList').addEventListener('mousedown', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('.offer')
      if (row) this.press({ do: 'offer', i: Number(row.dataset.t) })
    })
    // v19：附魔台的三个选项、铁砧的名字
    $('enchantOptions').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button')
      if (b) this.press({ do: 'choose', i: Number(b.dataset.o) })
    })
    $<HTMLInputElement>('anvilName').addEventListener('input', (e) => this.press({ do: 'rename', name: (e.target as HTMLInputElement).value }))
  }

  // ---------------------------------------------------------------- 人像（v33）

  /** 画生物的（game.ts 给的）：人像用它的模型和贴图 */
  mobs: MobRenderer | null = null
  private doll: Doll | null = null
  private dollFailed = false

  /** 人像放在哪个框里；null = 这个界面没有 */
  private placeDoll(id: 'dollBox' | 'smithDoll' | null) {
    for (const b of ['dollBox', 'smithDoll']) $(b).classList.toggle('hidden', b !== id)
    if (!id || !this.mobs || this.dollFailed) return void this.doll?.canvas.remove()
    try {
      this.doll ??= new Doll(this.mobs)
    } catch (e) {
      console.warn('画不了人像', e)
      this.dollFailed = true
      return
    }
    $(id).append(this.doll.canvas)
  }

  /** 背包里是自己；锻造台里试穿做出来的那件（原版是一个盔甲架） */
  private drawDoll(dt: number) {
    if (!this.doll?.canvas.isConnected) return
    if (this.desk.page?.kind === 'smithing_table') {
      const { cells } = this.desk
      const st = cells[3] ?? cells[1]
      const slot = armorSlotOf(st?.item)
      this.doll.draw({ hand: slot < 0 ? st : null, armor: [0, 1, 2, 3].map((i) => (i === slot ? st : null)) }, dt)
    } else this.doll.draw({ hand: this.control.held, off: this.control.inventory.offhand, armor: this.control.inventory.armor }, dt)
  }

  /** v37：音量的滑块、字幕 */
  sounds(e: SoundEngine): void {
    this.engine = e
    for (const el of document.querySelectorAll<HTMLInputElement>('[data-volume]')) {
      const k = el.dataset.volume as Source | 'master'
      el.value = String(Math.round((k === 'master' ? e.volumes.master : e.volumes.by[k]) * 100))
      el.addEventListener('input', () => e.setVolume(k, Number(el.value) / 100))
    }
    const subs = $<HTMLInputElement>('subtitlesOn')
    subs.checked = e.subtitles
    subs.addEventListener('change', () => e.setSubtitles(subs.checked))
  }
  engine: SoundEngine | null = null

  // ---------------------------------------------------------------- 每一种界面

  /** 铁砧左边换了东西：名字框里填它现在的名字 */
  private anvilLeft = ''
  private syncAnvilName(left: ItemStack | null) {
    const input = $<HTMLInputElement>('anvilName')
    input.disabled = !left
    const now = left ? JSON.stringify(left) : ''
    if (now === this.anvilLeft) return
    this.anvilLeft = now
    input.value = left ? stackName(left) : ''
  }

  private enchantDrawn = ''
  private renderStation(p: Page, cells: (ItemStack | null)[]) {
    if (p.options) {
      const html = p.options
        .map((o, i) => {
          if (!o) return `<button disabled data-o="${i}"><span class="lapis">${i + 1}</span><span></span></button>`
          return `<button ${o.can ? '' : 'disabled'} data-o="${i}" title="花 ${i + 1} 级、${i + 1} 个青金石"><span class="lapis">${i + 1}</span><span>${o.clue ? `${enchantName(...o.clue)} ……？` : '……？'}</span><span class="level">${o.cost} 级</span></button>`
        })
        .join('')
      // 每刻都来画：没变就别动，不然按钮在手指底下换掉，这一下就点空了
      if (html !== this.enchantDrawn) $('enchantOptions').innerHTML = this.enchantDrawn = html
      return
    }
    if (p.kind === 'smithing_table') return void ($('smithHint').textContent = smithHint(cells))
    if (p.kind === 'anvil') this.syncAnvilName(cells[0])
    const el = $('anvilCost')
    const a = p.anvil
    el.textContent = !a ? '' : a.dear ? '过于昂贵！' : a.cost > 0 && cells[2] ? `花费：${a.cost} 级` : ''
    el.className = a?.dear || a?.short ? 'bad' : ''
  }

  /** 翻开着的和画着的对不上：翻开、合上、换一页 */
  private syncScreen(): void {
    const p = this.desk.page
    if (!p || p.id === this.pageClosed) {
      // 方块没了、走远了：自己合上的
      if (this.inventoryOpen) this.hideScreen(), this.control.vitals.dead || this.control.control.lock()
      return
    }
    if (!this.inventoryOpen || this.pageShown !== p.id) this.showScreen(p)
    // 熔炉的进度、漏斗在搬的东西：一刻画一次
    if (this.drawnTick === this.terrain.gameTick) return
    this.drawnTick = this.terrain.gameTick
    this.renderInventory(p)
  }

  private showScreen(p: Page): void {
    this.inventoryOpen = true
    this.pageShown = p.id
    this.anvilLeft = ''
    const craft = p.kind === 'inventory' ? 2 : p.kind === 'crafting_table' ? 3 : 0
    const is = (...kinds: PageKind[]) => kinds.includes(p.kind)
    document.querySelector('#inventory .craft')!.classList.toggle('hidden', !craft)
    // v12：盔甲格只在背包里有（工作台、箱子界面没有，和原版一样）
    $('armorGrid').classList.toggle('hidden', craft !== 2)
    $('containerGrid').classList.toggle('hidden', !is('chest', 'menu'))
    $('furnaceArea').classList.toggle('hidden', !is('furnace'))
    $('brewingArea').classList.toggle('hidden', !is('brewing'))
    $('enchantArea').classList.toggle('hidden', !is('enchanting_table'))
    $('combineArea').classList.toggle('hidden', !is('anvil', 'grindstone'))
    $('smithArea').classList.toggle('hidden', !is('smithing_table'))
    $('horseArea').classList.toggle('hidden', !is('horse'))
    $('tradeArea').classList.toggle('hidden', !is('trade'))
    $('beaconArea').classList.toggle('hidden', !is('beacon'))
    $('anvilName').classList.toggle('hidden', !is('anvil'))
    this.placeDoll(is('smithing_table') ? 'smithDoll' : craft === 2 ? 'dollBox' : null)
    const { cells } = this.desk
    const slot = (attr: string, name = '') => `<div class="slot" ${attr}><img alt=""><b></b>${name && `<span>${name}</span>`}</div>`
    const slots = (from: number, to: number, a: string) => Array.from({ length: Math.max(0, to - from) }, (_, i) => slot(`data-${a}="${from + i}"`)).join('')
    if (is('chest', 'menu')) {
      // v22：发射器 3×3，漏斗一排 5 个；mod 的界面总是一排 9 个
      $('containerGrid').style.gridTemplateColumns = `repeat(${(is('chest') && { 5: 5, 9: 3 }[cells.length]) || 9}, 44px)`
      $('containerGrid').innerHTML = slots(0, cells.length, 'm')
    }
    if (is('horse')) {
      $('horseGear').innerHTML = (p.wears === 'carpet' ? '' : slot('data-m="0"', '鞍')) + (p.wears ? slot('data-m="1"', p.wears === 'carpet' ? '地毯' : '马铠') : '')
      $('horseBags').innerHTML = slots(2, cells.length, 'm')
      // v51：羊驼一点力气一列，都是三行
      $('horseBags').style.gridTemplateColumns = `repeat(${p.wears === 'carpet' ? (cells.length - 2) / 3 : 5}, 44px)`
    }
    $('craftGrid').style.gridTemplateColumns = `repeat(${craft}, 44px)`
    $('craftGrid').innerHTML = slots(0, craft * craft, 'c')
    this.invEl.classList.remove('hidden')
    this.drawnTick = -1
    this.control.control.unlock()
  }

  /** 关掉；relock：接着玩（锁鼠标），不然显示菜单 */
  closeScreen(relock: boolean): void {
    if (!this.inventoryOpen) return
    this.desk.press({ do: 'close' })
    this.hideScreen()
    if (relock) this.control.control.lock()
    else this.menu.classList.remove('hidden')
  }
  private hideScreen(): void {
    if (!this.inventoryOpen) return
    this.inventoryOpen = false
    this.pageClosed = this.pageShown
    this.invEl.classList.add('hidden')
    $('tooltip').classList.add('hidden')
  }

  private renderInventory(p: Page) {
    const { cells, dials } = this.desk
    const { slots, armor, offhand } = this.control.inventory
    $('invTitle').textContent = p.title
    this.fillSlots(document.querySelectorAll('#invMain .slot'), slots.slice(9, 36))
    this.fillSlots(document.querySelectorAll('#invBar .slot'), slots.slice(0, 9))
    this.fillSlots([$('invCursor')], [this.control.cursor])
    if (p.kind === 'inventory' || p.kind === 'crafting_table') {
      this.fillSlots(document.querySelectorAll('#craftGrid .slot'), cells)
      this.fillSlots([$('craftResult')], [cells[cells.length - 1]])
      this.fillSlots(document.querySelectorAll('#armorGrid .slot'), [...[...armor].reverse(), offhand])
      return
    }
    // 按格子的编号填（酿造台的燃料画在最左边，却是第 4 格）
    const els = [...document.querySelectorAll<HTMLElement>(`${AREAS[p.kind]} .slot[data-m]`)]
    this.fillSlots(els, els.map((e) => cells[Number(e.dataset.m)] ?? null))
    if (p.options || p.kind === 'smithing_table' || p.kind === 'anvil' || p.kind === 'grindstone') this.renderStation(p, cells)
    if (p.trade) renderTrades(p.trade, (els, stacks) => this.fillSlots(els, stacks))
    if (p.beacon) renderBeacon(p.beacon)
    if (p.kind === 'brewing') {
      const [fuel, progress, seconds] = dials
      $('brewFuel').style.width = `${Math.round(fuel * 100)}%`
      $('brewProgress').style.height = `${Math.round(progress * 100)}%`
      $('brewHint').textContent = brewHint(cells, fuel > 0, seconds)
    }
    if (p.kind === 'furnace') {
      $('furnaceFlame').style.height = `${Math.round(dials[0] * 100)}%`
      $('furnaceArrow').style.width = `${Math.round(dials[1] * 100)}%`
    }
  }

  // ---------------------------------------------------------------- 每帧

  /**
   * 菜单里的“Mod”（v14；v15 起能装、删、开关）：自带的和装的 mod，各注册了什么；创造模式下点物品，拿一组放进背包。
   * 装、删、开关只改浏览器里存的东西，要重新加载页面才生效（方块表、物品表在启动时建好）
   */
  renderMods(): void {
    const catalog = modCatalog()
    const loaded = catalog.filter((c) => c.loaded).length
    $('modsSummary').textContent = `Mod（加载了 ${loaded} 个${catalog.length > loaded ? `，共 ${catalog.length} 个` : ''}）`
    const box = $('modList')
    if (!catalog.length) box.innerHTML = '<p class="hint">还没有 mod。</p>'
    else {
      const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
      const recipes = modData('recipe').map(([id]) => id)
      box.innerHTML = catalog
        .map((c) => {
          const ns = `${c.id}:`
          const items = c.loaded ? modItems().filter((i) => i.id.startsWith(ns)) : []
          const blocks = c.loaded ? modBlocks().filter((b) => b.id.startsWith(ns)).length : 0
          const from = (c.source === 'bundled' ? '自带' : `装的（${esc(c.file ?? '')}${c.overrides ? '，替换了自带的' : ''}）`) + (c.script ? ' · 带脚本' : '')
          const state =
            (c.error ? `<p class="modError">没有加载：${esc(c.error)}</p>` : c.loaded ? `<p class="hint">${blocks} 个方块、${items.length} 个物品、${recipes.filter((id) => id.startsWith(ns)).length} 个配方</p>` : '') +
            (c.scriptError ? `<p class="modError">脚本出错：${esc(c.scriptError)}</p>` : '')
          return `<div class="mod" data-id="${esc(c.id)}">
            <label class="check"><input type="checkbox" ${c.enabled ? 'checked' : ''}> <b>${esc(c.name)}</b></label> <span class="hint">${esc(c.id)} · ${esc(c.version)} · ${from}</span>
            ${c.source === 'installed' ? '<button class="modDelete">删除</button>' : ''}
            <p class="hint">${esc(c.description)}</p>${state}
            <div class="modItems">${items.map((i) => `<button class="slot" data-item="${esc(i.id)}" title="${esc(i.name)}"><img alt=""></button>`).join('')}</div></div>`
        })
        .join('')
    }
    box.querySelectorAll<HTMLElement>('.mod').forEach((el) => {
      const id = el.dataset.id!
      el.querySelector<HTMLInputElement>('input[type=checkbox]')!.addEventListener('change', (e) => {
        setModEnabled(id, (e.target as HTMLInputElement).checked)
        const c = modCatalog().find((x) => x.id === id)
        if (c) c.enabled = (e.target as HTMLInputElement).checked
        this.modsChanged()
      })
      el.querySelector('.modDelete')?.addEventListener('click', async () => {
        await uninstallMod(id)
        setModCatalog(modCatalog().filter((x) => x.id !== id || x.source !== 'installed'))
        $('modStatus').textContent = `删掉了 ${id}`
        this.modsChanged()
      })
    })
    box.querySelectorAll<HTMLButtonElement>('button[data-item]').forEach((el) => {
      const item = el.dataset.item!
      itemIcon(item, this.terrain.pack).then((url) => (el.querySelector('img')!.src = url))
      el.addEventListener('click', () => {
        if (this.control.mode !== 'creative') {
          this.actionBar('只有创造模式能直接拿 mod 的物品')
          return
        }
        const max = modItems().find((i) => i.id === item)?.maxStack ?? 64
        this.control.inventory.add(item, max)
        this.actionBar(`拿了一组${itemName(item)}`)
      })
    })
  }

  /** 装、删、开关以后：提示重新加载，重画列表 */
  private modsChanged(): void {
    $('modReload').classList.remove('hidden')
    this.renderMods()
  }

  /** 装 mod（v15）：每个是一个 zip 或者一个文件夹的文件 */
  private async installMods(packs: { name: string; files: () => Promise<Map<string, Uint8Array>> }[]): Promise<void> {
    const status = $('modStatus')
    const lines: string[] = []
    for (const p of packs) {
      status.textContent = `正在读 ${p.name}…`
      try {
        const { pkg, warnings } = await packageFromFiles(await p.files(), p.name)
        const id = pkg.manifest.id
        // v16：带脚本的 mod 能完全控制游戏，装之前问一句
        if (pkg.script !== undefined && !confirm(scriptWarning(pkg.manifest.name, p.name))) {
          lines.push(`没有装 ${pkg.manifest.name}（${id}）：它带脚本，你选了不装`)
          continue
        }
        await installMod({ id, file: p.name, installedAt: Date.now(), pkg })
        setModEnabled(id, true)
        const others = modCatalog().filter((c) => c.id !== id || c.source !== 'installed')
        const bundled = others.find((c) => c.id === id)
        setModCatalog([
          ...others.filter((c) => c.id !== id),
          {
            id,
            name: pkg.manifest.name,
            version: pkg.manifest.version,
            description: pkg.manifest.description ?? '',
            source: 'installed',
            file: p.name,
            enabled: true,
            loaded: false,
            ...(bundled ? { overrides: true } : {}),
            ...(pkg.script !== undefined ? { script: true } : {})
          }
        ])
        lines.push(`装好了 ${pkg.manifest.name}（${id}）${warnings.length ? '；' + warnings.join('；') : ''}`)
      } catch (e) {
        lines.push(`${p.name}：${(e as Error).message}`)
      }
    }
    status.textContent = lines.join('\n')
    this.modsChanged()
  }

  /** 菜单里装 mod 的两个按钮（v15） */
  private bindModInstall(): void {
    const wanted = (n: string) => /\.(json|png|mcmeta|js)$/i.test(n)
    $<HTMLInputElement>('modZip').addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement
      const list = [...(input.files ?? [])].map((f) => ({ name: f.name, files: async () => readZip(await f.arrayBuffer(), wanted) }))
      input.value = ''
      void this.installMods(list)
    })
    $<HTMLInputElement>('modDir').addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement
      const all = [...(input.files ?? [])]
      input.value = ''
      if (!all.length) return
      const name = (all[0].webkitRelativePath || all[0].name).split('/')[0]
      void this.installMods([
        {
          name,
          files: async () => {
            const m = new Map<string, Uint8Array>()
            for (const f of all) if (wanted(f.name)) m.set(f.webkitRelativePath || f.name, new Uint8Array(await f.arrayBuffer()))
            return m
          }
        }
      ])
    })
    $('modReloadBtn').addEventListener('click', () => location.reload())
  }

  // ---------------------------------------------------------------- 两个窗口（v43）

  /** 在别人家做客：存档、mod、难度这些都是主人的，菜单里不显示 */
  visiting = false
  visit(name: string): void {
    this.visiting = true
    document.body.classList.add('visiting')
    document.title = `${name} · mc-replica`
    $('loadingStatus').textContent = '正在敲门…'
  }
  /** 不让进，或者断了 */
  visitEnded(why: string, again = false): void {
    this.hideScreen()
    this.control.control.unlock()
    $('visitAsk').classList.add('hidden')
    const box = $('visitEnd')
    box.classList.remove('hidden')
    box.querySelector('p')!.textContent = why
    $('visitAgain').classList.toggle('hidden', !again)
    $('visitAgain').onclick = () => location.reload()
    $('visitHome').onclick = () => {
      const q = new URLSearchParams(location.search)
      for (const k of ['join', 'name', 'server']) q.delete(k)
      location.assign(`${location.pathname}?${q}`)
    }
  }
  /** v44：去朋友的世界：问好名字，做 go；抛出来的错写在下面，可以改了再试 */
  askVisit(o: { key: boolean }, go: (name: string, key: string) => Promise<void>): void {
    const name = $<HTMLInputElement>('visitName')
    const btn = $<HTMLButtonElement>('visitGo')
    this.menu.classList.add('hidden')
    $('visitAsk').classList.remove('hidden')
    $('visitKeyRow').classList.toggle('hidden', !o.key)
    try {
      name.value = localStorage.getItem('mc-replica:name') ?? ''
    } catch {
      // 不让存就每次自己打
    }
    const start = async () => {
      if (!name.value.trim()) return void ($('visitHint').textContent = '先起个名字')
      btn.disabled = true
      $('visitHint').textContent = '稍等…'
      try {
        try {
          localStorage.setItem('mc-replica:name', name.value.trim())
        } catch {
          // 同上
        }
        await go(name.value.trim(), $<HTMLInputElement>('visitKey').value)
      } catch (e) {
        $('visitHint').textContent = (e as Error).message
        btn.disabled = false
      }
    }
    btn.onclick = start
    for (const id of ['visitName', 'visitKey']) $(id).addEventListener('keydown', (e) => e.key === 'Enter' && !btn.disabled && start())
  }
  /** 回信写好了，等朋友填 */
  showReply(code: string, outside: boolean): void {
    $('visitGo').classList.add('hidden')
    $('visitReply').classList.remove('hidden')
    $<HTMLTextAreaElement>('visitReplyText').value = code
    $('visitHint').textContent = `等朋友填上回信……${outside ? '' : NO_OUTSIDE}`
    copier('copyReply', 'visitReplyText')
  }
  /** 连上了：回到平常的菜单 */
  visitReady(): void {
    $('visitAsk').classList.add('hidden')
    this.menu.classList.remove('hidden')
  }
  /** 菜单里“和朋友一起玩” */
  initDoor(open: (name: string) => void, invite: () => Promise<{ link: string; outside: boolean; accept(reply: string): Promise<void> }>): void {
    $('openDoor').addEventListener('click', () => {
      const name = $<HTMLInputElement>('guestName').value.trim()
      if (name) open(name)
    })
    const hint = (t: string) => void ($('inviteHint').textContent = t)
    const make = $<HTMLButtonElement>('makeInvite')
    let now: Awaited<ReturnType<typeof invite>> | null = null
    make.addEventListener('click', async () => {
      make.disabled = true
      $('inviteBox').classList.remove('hidden')
      hint('正在写…')
      try {
        now = await invite()
        $<HTMLTextAreaElement>('inviteLink').value = now.link
        $<HTMLTextAreaElement>('replyBox').value = ''
        make.textContent = '再写一个（请下一个人）'
        hint(`链接写好了。连上之前这个页面别关。${now.outside ? '' : NO_OUTSIDE}`)
      } catch (e) {
        hint(`写不了：${(e as Error).message}`)
      }
      make.disabled = false
    })
    copier('copyInvite', 'inviteLink')
    $('takeReply').addEventListener('click', async () => {
      try {
        if (!now) return
        await now.accept($<HTMLTextAreaElement>('replyBox').value)
        hint('正在连…')
      } catch (e) {
        hint((e as Error).message)
      }
    })
  }
  doorStatus(names: readonly string[]): void {
    $('doorStatus').textContent = names.length ? `在里面的：${names.join('、')}` : '现在没有别人。'
    if (names.length) $('inviteHint').textContent = ''
  }

  // ---------------------------------------------------------------- 聊天栏和命令（v16）

  /** mod 脚本和命令（game.ts 设） */
  scripts: { input(text: string): string[] } | null = null
  chatOpen = false
  private chatHistory: string[] = []
  private historyAt = 0

  /** T 打开聊天栏，/ 打开时先填好一个 /（原版 KeyMapping chat、command） */
  private initChat(): void {
    const input = $<HTMLInputElement>('chatInput')
    document.addEventListener('keydown', (e) => {
      if (this.chatOpen || !this.control.control.isLocked || e.repeat) return
      if (e.code !== 'KeyT' && e.code !== 'Slash') return
      e.preventDefault() // 不然这个 T 会被打进输入框
      this.openChat(e.code === 'Slash' ? '/' : '')
    })
    input.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Enter') {
        const text = input.value
        if (text.trim()) {
          this.chatHistory.push(text)
          for (const line of this.scripts?.input(text) ?? []) this.chat(line)
        }
        this.closeChat()
      } else if (e.key === 'Escape') this.closeChat()
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        // 上下键翻以前输入过的
        e.preventDefault()
        const h = this.chatHistory
        if (!h.length) return
        this.historyAt = Math.max(0, Math.min(h.length, this.historyAt + (e.key === 'ArrowUp' ? -1 : 1)))
        input.value = h[this.historyAt] ?? ''
      }
    })
  }

  openChat(prefix = ''): void {
    const input = $<HTMLInputElement>('chatInput')
    this.chatOpen = true
    this.historyAt = this.chatHistory.length
    $('chat').classList.add('open')
    input.classList.remove('hidden')
    input.value = prefix
    this.control.control.unlock()
    input.focus()
  }

  closeChat(): void {
    const input = $<HTMLInputElement>('chatInput')
    this.chatOpen = false
    $('chat').classList.remove('open')
    input.classList.add('hidden')
    input.blur()
    if (!this.control.vitals.dead && !this.control.me.bed.sleeping) this.control.control.lock()
  }

  private lastSleepAlpha = 0
  private actionTimer = 0

  /** 快捷栏上方的提示（v13，原版 Gui.setOverlayMessage）：显示 3 秒，最后 1 秒淡出 */
  actionBar(text: string): void {
    const el = $('actionBar')
    el.textContent = text
    el.classList.remove('fade')
    clearTimeout(this.actionTimer)
    this.actionTimer = window.setTimeout(() => el.classList.add('fade'), 2000)
  }

  /** 左下角的系统消息（v13，原版聊天栏）：10 秒后 1 秒淡出，最多留 10 条（v16 起有命令的回复，从 5 条加到 10 条） */
  chat(text: string): void {
    const box = $('chat')
    const line = document.createElement('div')
    line.textContent = text
    box.append(line)
    while (box.children.length > 10) box.firstElementChild!.remove()
    setTimeout(() => line.classList.add('fade'), 9000)
    setTimeout(() => line.remove(), 10000)
  }

  /** dt：上一帧到现在几秒 */
  update = (dt: number) => {
    // 帧率：每秒统计一次
    this.frames++
    const now = performance.now()
    if (now - this.fpsTime >= 1000) {
      this.fps = Math.round((this.frames * 1000) / (now - this.fpsTime))
      this.frames = 0
      this.fpsTime = now
    }

    // v10：物品栏（背包的前 9 格）有变化时重画
    const inv = this.control.inventory.slots
    const key = [...inv, ...this.control.inventory.armor].map((st) => (st ? `${st.item}*${st.count}*${st.damage ?? 0}*${st.name ?? ''}*${st.potion ?? ''}*${st.charged?.item ?? ''}*${st.trim ? `${st.trim.pattern}/${st.trim.material}` : ''}*${Object.entries(st.ench ?? {})}` : '')).join() + `|${this.control.cursor?.item}*${this.control.cursor?.count}|${this.control.slot}`
    if (key !== this.lastHotbar) {
      this.lastHotbar = key
      this.fillSlots(this.hotbar.querySelectorAll('.slot'), inv.slice(0, 9))
      const off = this.control.inventory.offhand
      $('offhandSlot').classList.toggle('hidden', !off)
      this.fillSlots([$('offhandSlot')], [off])
      this.hotbar.querySelectorAll('.slot').forEach((el, i) => el.classList.toggle('on', i === this.control.slot))
      const held = inv[this.control.slot]
      $('slotName').textContent = held ? stackName(held) : ''
      this.drawnTick = -1
    }
    // v27：扔完末影珍珠、吃完紫颂果要等一秒：格子上盖一层白的，慢慢降下去（原版的物品冷却）
    const cd = this.control.cooldowns
    if (cd.size || this.cooling) {
      this.cooling = cd.size > 0
      const share = (item = '') => `${((cd.get(item) ?? 0) / (item === SHIELD ? DISABLED : 20)) * 100}%`
      this.hotbar.querySelectorAll<HTMLElement>('.slot').forEach((el, i) => el.style.setProperty('--cd', share(inv[i]?.item)))
      $('offhandSlot').style.setProperty('--cd', share(this.control.inventory.offhand?.item))
    }
    this.syncScreen()

    // 加载进度：出生前显示在菜单里
    if (!this.control.spawned) {
      const { loaded } = this.terrain.stats
      this.status.textContent = this.terrain.info ? `正在生成出生点附近的区块…（已完成 ${loaded} 个）` : '正在读取数据包…'
      this.playButton.disabled = true
    } else if (this.playButton.disabled) {
      this.status.textContent = '准备好了'
      this.playButton.disabled = false
    }

    if (this.inventoryOpen) this.drawDoll(dt) // v33
    $('crosshair').style.display = this.control.perspective ? 'none' : ''
    this.updatePortal()
    this.core.setMedium(this.control.medium)
    // 菜单里的时间滑块跟着走（菜单打开时才看得见）
    if (this.timeInput && !this.menu.classList.contains('hidden') && document.activeElement !== this.timeInput)
      this.timeInput.value = String(((this.terrain.dayTime % 24000) + 24000) % 24000)
    this.syncWeather()
    // v13：睡觉时屏幕变暗
    const sleepAlpha = sleepOverlayAlpha(this.control.me.bed.sleepCounter)
    if (sleepAlpha !== this.lastSleepAlpha) $('sleepOverlay').style.opacity = String((this.lastSleepAlpha = sleepAlpha))
    // v10.4：心、饥饿值、氧气；右上角的药水效果（每秒变一次，按秒比较）
    this.hud.update()
    const fx = effectList(this.control)
    if (fx !== this.lastEffects) this.effectsEl.innerHTML = this.lastEffects = fx
    this.f3.update(this.fps)
    this.noiseMap.update()
  }
}

/** 锻造台下面的提示（v33）：做出来是什么、还差什么。原版没有，图标上看不出是哪种纹饰 */
function smithHint([template, base, addition, result]: (ItemStack | null)[]): string {
  if (result) return result.trim && !sameTrim(result.trim, base?.trim) ? `镶上${trimLines(result.trim).map((l) => l.text).join('，')}` : `升级成 ${stackName({ ...result, name: undefined })}，附魔和纹饰都留着`
  if (!template) return base || addition ? '还差锻造模板' : '放上锻造模板、装备和材料'
  if (!base) return '还差要改的装备'
  if (!addition) return patternOf(template.item) ? '还差材料：金属锭、宝石、红石这些' : '还差材料'
  return base.trim && sameTrim(base.trim, { pattern: patternOf(template.item) ?? '', material: materialOf(addition.item) ?? '' }) ? '已经是这种纹饰了' : '这几样配不出东西'
}

/** 酿造台界面右边的提示（v26）：会酿出什么、还差什么。原版没有，配方得自己记 */
function brewHint(items: (ItemStack | null)[], fuel: boolean, seconds: number): string {
  const ing = items[3]?.item
  const out = ing ? [0, 1, 2].map((i) => brew(items[i], ing)).filter((st): st is ItemStack => !!st) : []
  if (!out.length) return ing && items.slice(0, 3).some(Boolean) ? '这些瓶子和这个材料酿不出东西' : ''
  if (!seconds && !fuel) return '还差烈焰粉（一个能酿 20 次）'
  return `会变成 ${[...new Set(out.map(stackName))].join('、')}${seconds ? `，还要 ${seconds} 秒` : ''}`
}

/** 每一种界面的格子画在哪 */
const AREAS: Record<Exclude<PageKind, 'inventory' | 'crafting_table'>, string> = {
  chest: '#containerGrid', menu: '#containerGrid', furnace: '#furnaceArea', brewing: '#brewingArea', enchanting_table: '#enchantArea', anvil: '#combineArea', grindstone: '#combineArea',
  smithing_table: '#smithArea', horse: '#horseArea', trade: '#tradeArea .deal', beacon: '#beaconArea'
}

/** 装带脚本的 mod 前的提示（v16） */
export function scriptWarning(name: string, file: string): string {
  return `「${name}」（${file}）带脚本。\n\n脚本和游戏本身一样运行：能改世界、背包、存档，也能联网。只装你信任的人做的 mod。\n\n要装吗？`
}

/** v44：没问到自己在外面的地址 */
const NO_OUTSIDE = '（没问到你在外面的网络地址，多半只能连同一个 Wi-Fi 里的人。）'

/** 按一下就把那个框里的字复制走；浏览器不让（不是 https 的网页）就选中，自己按 Ctrl+C */
function copier(button: string, from: string): void {
  const b = $<HTMLButtonElement>(button)
  const label = b.textContent
  b.onclick = async () => {
    const box = $<HTMLTextAreaElement>(from)
    box.select()
    let ok = false
    try {
      await navigator.clipboard.writeText(box.value)
      ok = true
    } catch {
      ok = document.execCommand('copy')
    }
    b.textContent = ok ? '复制好了' : '已经选中，按 Ctrl+C'
    setTimeout(() => (b.textContent = label), 1500)
  }
}
