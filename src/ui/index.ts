import { event } from '../sound/blocks'
import { soundAt, within, type Source } from '../sound/bus'
import type { SoundEngine } from '../sound/engine'
import type { Clouds } from '../sky/clouds'
import type { WeatherKind } from '../weather/cycle'
import type Control from '../control'
import type Core from '../core'
import type Terrain from '../terrain'
import type Sky from '../sky'
import { iconKey, itemIcon, portalImage, stackIcon } from './icons'
import { itemName, stackName, type ItemStack } from '../items/items'
import { CraftingGrid } from '../items/crafting'
import { countBookshelves, enchantName, ENCHANTMENTS, isEnchanted, sortedEnchants } from '../items/enchant'
import { armorSlotOf } from '../items/armor'
import { materialOf, patternOf, sameTrim, trimLines } from '../items/trims'
import { Doll } from '../entity/playerRender'
import type { MobRenderer } from '../entity/render'
import { wornAnvil } from '../items/anvil'
import { StationMenu, type StationKind } from '../items/station'
import type { AABB } from '../control/physics'
import { HorseMenu } from '../items/horseMenu'
import { TradeMenu } from '../items/tradeMenu'
import { BeaconMenu } from '../items/beaconMenu'
import { renderBeacon } from './beacon'
import { renderTrades, tradeTitle } from './trade'
import type { Horse } from '../entity/horse'
import { MOB_NAMES } from '../entity/types'
import { LegacyRandomSource } from '../terrain/worldgen/random/LegacyRandomSource'
import type { Vehicle } from '../entity/vehicle'
import { isBoatKind } from '../entity/boat'
import { DISABLED, SHIELD } from '../control/guard'
import { BREW_FUEL, BREW_TICKS, ContainerMenu, furnaceInputChanged, type BlockEntity, type BrewingEntity, type FurnaceEntity } from '../items/containers'
import { boxLines, isBox } from '../items/shulkerBox'
import { brew, isPotionItem, potionLines } from '../items/potions'
import { EFFECTS } from '../player/vitals'
import { BLOCK_OF, NAME_BY_BLOCK, parseState, propOf, withState } from '../terrain/blocks'
import { chestPartnerDir, DIR_VEC } from '../terrain/placement'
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
      if (this.inventoryOpen) this.closeInventory(false)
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
        if (this.inventoryOpen) this.closeInventory(false)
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
    if (this.inventoryOpen) this.closeInventory(true)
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

  // ---------------------------------------------------------------- 背包界面（v10，E 键）；v10.1 起带合成格子

  inventoryOpen = false
  private invEl = $('inventory')
  /** 背包里的 2×2 合成格子，和右键工作台打开的 3×3（v10.1） */
  private craft2 = new CraftingGrid(2)
  private craft3 = new CraftingGrid(3)
  private craft = this.craft2

  initInventory = () => {
    const grid = (n: number, from: number) => Array.from({ length: n }, (_, i) => `<div class="slot" data-i="${from + i}"><img alt=""><b></b></div>`).join('')
    $('invMain').innerHTML = grid(27, 9)
    $('invBar').innerHTML = grid(9, 0)
    this.invEl.addEventListener('mousedown', (e) => {
      const el = (e.target as HTMLElement).closest('.slot') as HTMLElement | null
      if (!el) return
      const c = this.control
      const inv = c.inventory
      const right = e.button === 2
      const drop = (stacks: ItemStack[]) => stacks.forEach((st) => c.throwStack(st))
      // v10.3：箱子 / 熔炉打开着：容器的格子（data-m）和背包的格子都走 ContainerMenu（Shift + 点的规则按容器来）
      if (this.container) {
        const m = el.dataset.m !== undefined ? Number(el.dataset.m) : el.dataset.i !== undefined ? this.container.menuIndexOfInventory(Number(el.dataset.i)) : -1
        if (m < 0) return
        if (e.shiftKey) this.container.quickMove(m)
        else c.cursor = this.container.click(m, c.cursor, right)
        if (this.container instanceof ContainerMenu) for (const p of this.containerAt) this.terrain.blockEntityChanged(...p)
        else if (this.container instanceof StationMenu) this.syncAnvilName()
        this.renderInventory()
        return
      }
      if (el.dataset.r !== undefined) {
        // 结果格：Shift 一直做到做不了，否则拿一份到手上
        if (e.shiftKey) drop(this.craft.quickCraft(inv)[1])
        else {
          const [cursor, dropped] = this.craft.clickResult(c.cursor, inv)
          c.cursor = cursor
          drop(dropped)
        }
      } else if (el.dataset.a !== undefined) {
        // v12：盔甲格
        const a = Number(el.dataset.a)
        if (e.shiftKey) inv.quickMoveArmor(a)
        else c.cursor = inv.clickArmor(a, c.cursor)
      } else if (el.dataset.c !== undefined) {
        const i = Number(el.dataset.c)
        if (e.shiftKey) {
          // 合成格子里的 Shift + 点：挪回背包（原版先放背包三排，再放物品栏）
          const st = this.craft.slots[i]
          if (st) {
            this.craft.slots[i] = null
            const left = inv.addStack(st, 0, 36)
            if (left) this.craft.slots[i] = { ...st, count: left }
          }
        } else c.cursor = this.craft.click(i, c.cursor, right)
      } else {
        const i = Number(el.dataset.i)
        if (e.shiftKey) inv.quickMove(i)
        else c.cursor = inv.click(i, c.cursor, right)
      }
      this.renderInventory()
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
      if (e.code === 'KeyE' && this.control.control.isLocked && !e.repeat && !this.inventoryOpen) this.control.vehicles.openOwn() || this.openInventory()
      else if (e.target === $('anvilName') && e.code !== 'Escape') return // v19：正在打字
      else if (e.code === 'KeyF' && this.inventoryOpen && !this.container && !e.repeat) {
        // v38：指着背包里的一格按 F：和副手换
        const i = Number(this.invEl.querySelector<HTMLElement>('.slot:hover')?.dataset.i ?? 36)
        if (i === 36) return
        this.control.inventory.swapHands(i)
        this.renderInventory()
      } else if ((e.code === 'KeyE' || e.code === 'Escape') && this.inventoryOpen) this.closeInventory(e.code === 'KeyE')
    })
    // v10.1：右键工作台；v10.3：箱子、木桶、熔炉
    this.control.vehicles.onOpen = (c) => this.openCart(c)
    this.control.vehicles.onOpenHorse = (h) => this.openHorse(h)
    this.control.village.onOpen = (m) => this.openTrade(m)
    // v41
    this.control.beacons.onOpen = (m, x, y, z) => this.openBeacon(m, x, y, z)
    $('beaconPick').addEventListener('mousedown', (e) => {
      const b = (e.target as HTMLElement).closest('button')
      if (!b || !(this.container instanceof BeaconMenu)) return
      this.container.pick(b.dataset.e!, !!b.dataset.s)
      this.renderInventory()
    })
    $('beaconOk').addEventListener('click', () => {
      if (this.container instanceof BeaconMenu && this.container.confirm()) this.closeInventory(true)
    })
    $('tradeList').addEventListener('mousedown', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('.offer')
      if (!row || !(this.container instanceof TradeMenu)) return
      this.container.pick(Number(row.dataset.t))
      this.renderInventory()
    })
    this.control.onOpenScreen = (screen) => (screen.kind === 'crafting_table' ? this.openInventory(3) : screen.kind === 'container' ? this.openContainer(screen.x, screen.y, screen.z) : this.openStation(screen.kind, screen.x, screen.y, screen.z))
    // v19：附魔台的三个选项、铁砧的名字
    $('enchantOptions').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button')
      if (b && this.container instanceof StationMenu && this.container.choose(Number(b.dataset.o))) this.renderInventory()
    })
    $<HTMLInputElement>('anvilName').addEventListener('input', (e) => {
      if (!(this.container instanceof StationMenu)) return
      this.container.rename((e.target as HTMLInputElement).value)
      this.renderInventory()
    })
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
    const m = this.container
    if (m instanceof StationMenu && m.kind === 'smithing_table') {
      const st = m.items[3] ?? m.items[1]
      const slot = armorSlotOf(st?.item)
      this.doll.draw({ hand: slot < 0 ? st : null, armor: [0, 1, 2, 3].map((i) => (i === slot ? st : null)) }, dt)
    } else this.doll.draw({ hand: this.control.held, off: this.control.inventory.offhand, armor: this.control.inventory.armor }, dt)
  }

  // ---------------------------------------------------------------- 箱子、熔炉（v10.3）

  // ---------------------------------------------------------------- 附魔台、铁砧、砂轮（v19）

  /** 打开附魔台 / 铁砧 / 砂轮 */
  openStation(kind: StationKind, x: number, y: number, z: number) {
    const c = this.control
    const t = this.terrain
    const at = (bx: number, by: number, bz: number) => {
      const s = t.getBlock(bx, by, bz)
      return s === null ? 'minecraft:air' : NAME_BY_BLOCK[BLOCK_OF[s]]
    }
    this.containerParts = []
    this.containerAt = [[x, y, z]]
    this.container = new StationMenu(
      kind,
      c.inventory.slots,
      {
        creative: () => c.mode === 'creative',
        level: () => c.xp.level,
        spendLevels: (n) => c.xp.addLevels(-n),
        seed: () => c.enchantSeed,
        newSeed: () => {
          c.enchantSeed = (Math.random() * 4294967296) | 0
          soundAt('block.enchantment_table.use', x, y, z, 1, within(0.9, 0.1)) // v37
        },
        bookshelves: () => countBookshelves(at, x, y, z),
        anvilUsed: () => {
          if (c.mode === 'creative' || Math.random() >= 0.12) return event('anvil.use', x, y, z)
          const s = t.getBlock(x, y, z)
          if (s === null) return
          const next = wornAnvil(NAME_BY_BLOCK[BLOCK_OF[s]])
          const to = next && parseState(next)
          event(to ? 'anvil.use' : 'anvil.destroy', x, y, z)
          t.updateBlock(x, y, z, to ? withState(to, { facing: String(propOf(s, 'facing')) }) : 0)
        },
        dropXp: (n) => c.entities.dropXp(x + 0.5, y + 0.5, z + 0.5, n),
        ground: () => event('grind', x, y, z),
        smithed: (used, result) => c.smithed(x, y, z, used, result)
      },
      new LegacyRandomSource(0n)
    )
    this.openInventory(2, { enchanting_table: '附魔', anvil: '铁砧：修理和命名', grindstone: '砂轮：修理和去除附魔', smithing_table: '锻造台：升级和纹饰' }[kind])
    this.syncAnvilName()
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

  /** 左边换了东西：名字框里填它现在的名字 */
  private syncAnvilName() {
    const m = this.container
    if (!(m instanceof StationMenu) || m.kind !== 'anvil') return
    const input = $<HTMLInputElement>('anvilName')
    const left = m.items[0]
    input.disabled = !left
    if (!left) input.value = ''
    else if (m.name === null) input.value = stackName(left)
  }

  private renderStation(m: StationMenu) {
    if (m.kind === 'enchanting_table') {
      $('enchantOptions').innerHTML = [0, 1, 2]
        .map((i) => {
          const o = m.options[i]
          if (!o?.cost) return `<button disabled data-o="${i}"><span class="lapis">${i + 1}</span><span></span></button>`
          return `<button ${m.canChoose(i) ? '' : 'disabled'} data-o="${i}" title="花 ${i + 1} 级、${i + 1} 个青金石"><span class="lapis">${i + 1}</span><span>${o.clue ? `${enchantName(...o.clue)} ……？` : '……？'}</span><span class="level">${o.cost} 级</span></button>`
        })
        .join('')
      return
    }
    if (m.kind === 'smithing_table') {
      $('smithHint').textContent = smithHint(m.items)
      return
    }
    const p = $('anvilCost')
    const creative = this.control.mode === 'creative'
    p.textContent = m.kind === 'grindstone' ? '' : m.tooExpensive ? '过于昂贵！' : m.cost > 0 && m.items[2] ? `花费：${m.cost} 级` : ''
    p.className = m.tooExpensive || (!creative && m.cost > this.control.xp.level) ? 'bad' : ''
  }

  /** 打开着的容器界面；null = 没打开（背包 / 工作台用合成格子） */
  private container: ContainerMenu | StationMenu | HorseMenu | TradeMenu | BeaconMenu | null = null
  private containerTick = -1
  /** 容器的方块实体和位置（检查还在不在、标记要存档） */
  private containerParts: BlockEntity[] = []
  private containerAt: [number, number, number][] = []

  /**
   * 右键箱子 / 木桶 / 熔炉：打开它的界面。大箱子两半拼在一起：上面 27 格是 type=right 的那一半（原版 ChestBlock.combine 的 FIRST）
   */
  openContainer(x: number, y: number, z: number) {
    const t = this.terrain
    const s = t.getBlock(x, y, z)
    if (s === null) return
    const name = NAME_BY_BLOCK[BLOCK_OF[s]]
    const at: [number, number, number][] = [[x, y, z]]
    if ((name === 'minecraft:chest' || name === 'minecraft:trapped_chest') && propOf(s, 'type') !== 'single') {
      const [dx, , dz] = DIR_VEC[chestPartnerDir(s)]
      const p = t.getBlock(x + dx, y, z + dz)
      if (p !== null && BLOCK_OF[p] === BLOCK_OF[s] && propOf(p, 'type') !== 'single') {
        if (propOf(s, 'type') === 'right') at.push([x + dx, y, z + dz])
        else at.unshift([x + dx, y, z + dz])
      }
    }
    // v36：末影箱：东西跟着人，不在方块里
    const parts = name === 'minecraft:ender_chest' ? [this.control.enderChest] : at.map(([px, py, pz]) => t.blockEntities.getOrCreate(px, py, pz, name))
    if (parts.some((p) => !p)) return
    this.containerParts = parts as BlockEntity[]
    this.containerAt = at
    t.setOpened(at)
    const kind = parts[0]!.kind
    this.container = new ContainerMenu(kind === 'furnace' || kind === 'brewing' ? kind : 'chest', this.containerParts, this.control.inventory.slots, (before) => furnaceInputChanged(parts[0] as FurnaceEntity, before), () => {
      // v18：拿走烧好的东西：经验掉在玩家脚下
      const p = this.control.player.pos
      this.control.dropFurnaceXp(parts[0] as FurnaceEntity, p.x, p.y, p.z)
    })
    const titles: Record<string, string> = {
      'minecraft:chest': at.length > 1 ? '大型箱子' : '箱子',
      'minecraft:trapped_chest': at.length > 1 ? '大型箱子' : '箱子',
      'minecraft:barrel': '木桶',
      'minecraft:furnace': '熔炉',
      'minecraft:blast_furnace': '高炉',
      'minecraft:smoker': '烟熏炉',
      'minecraft:dispenser': '发射器',
      'minecraft:dropper': '投掷器',
      'minecraft:hopper': '漏斗',
      'minecraft:brewing_stand': '酿造台',
      'minecraft:ender_chest': '末影箱'
    }
    // 木桶打开时盖子是开着的（原版 BarrelBlock 的 open 状态）
    if (name === 'minecraft:barrel') t.updateBlock(x, y, z, withState(s, { open: true }))
    this.openInventory(2, titles[name] ?? (isBox(name) ? '潜影盒' : '容器'))
  }

  /** 打开箱子矿车、漏斗矿车（v25）、带箱子的船（v38）：和箱子一样，只是箱子会自己走 */
  private cart: { removed: boolean; box: AABB } | null = null
  openCart(c: Vehicle) {
    this.containerParts = [{ kind: 'chest', items: c.items }]
    this.containerAt = []
    this.cart = c
    this.container = new ContainerMenu('chest', this.containerParts, this.control.inventory.slots, () => {}, () => {})
    this.openInventory(2, { chest_minecart: '箱子矿车', hopper_minecart: '漏斗矿车' }[c.kind] ?? (isBoatKind(c.kind) ? '箱子船' : '矿车'))
  }

  /** 马背上的东西（v39）：鞍、马铠、驴骡背的箱子 */
  openHorse(h: Horse) {
    this.containerAt = []
    this.cart = h
    const menu = new HorseMenu(h, this.control.inventory.slots)
    this.container = menu
    const slot = (i: number, name = '') => `<div class="slot" data-m="${i}"><img alt=""><b></b>${name ? `<span>${name}</span>` : ''}</div>`
    $('horseGear').innerHTML = slot(0, '鞍') + (menu.wears ? slot(1, '马铠') : '')
    $('horseBags').innerHTML = Array.from({ length: menu.size - 2 }, (_, i) => slot(i + 2)).join('')
    this.openInventory(2, MOB_NAMES[h.kind])
  }

  /** 和村民做买卖（v40） */
  openTrade(m: TradeMenu) {
    if (this.inventoryOpen) this.closeInventory(false)
    this.containerAt = []
    this.cart = m.villager
    this.container = m
    this.openInventory(2, tradeTitle(m))
  }

  /** 信标（v41） */
  openBeacon(m: BeaconMenu, x: number, y: number, z: number) {
    this.containerParts = [m.be]
    this.containerAt = [[x, y, z]]
    this.container = m
    this.openInventory(2, '信标')
  }

  /** 容器还能不能用（原版 Container.stillValid：方块实体还在、离得不太远：方块到眼睛 8.5 格以内） */
  private containerValid(): boolean {
    const eye = this.control.eyePosition
    // 矿车开走了、碎了就关上（原版 canInteractWithEntity：碰得到的距离再加 4 格）
    if (this.cart) {
      if (this.container instanceof TradeMenu && !this.container.valid) return false
      const { box: b } = this.cart
      const d = (v: number, lo: number, hi: number) => Math.max(lo - v, 0, v - hi)
      return !this.cart.removed && Math.hypot(d(eye.x, b.minX, b.maxX), d(eye.y, b.minY, b.maxY), d(eye.z, b.minZ, b.maxZ)) <= 7
    }
    return this.containerAt.every(([x, y, z], i) => {
      if (this.container instanceof StationMenu) {
        const s = this.terrain.getBlock(x, y, z)
        const name = s === null ? '' : NAME_BY_BLOCK[BLOCK_OF[s]]
        if (!name.endsWith(this.container.kind)) return false
      } else if (this.containerParts[i] === this.control.enderChest) {
        const s = this.terrain.getBlock(x, y, z)
        if (s === null || NAME_BY_BLOCK[BLOCK_OF[s]] !== 'minecraft:ender_chest') return false
      } else if (this.terrain.blockEntities.get(x, y, z) !== this.containerParts[i]) return false
      const d = (v: number, lo: number) => Math.max(lo - v, 0, v - (lo + 1))
      return Math.hypot(d(eye.x, x), d(eye.y, y), d(eye.z, z)) <= 8.5
    })
  }

  private closeContainer() {
    const t = this.terrain
    const c = this.control
    if (this.container instanceof StationMenu)
      for (const st of this.container.leftovers()) {
        const left = c.inventory.addStack(st)
        if (left) c.throwStack({ ...st, count: left })
      }
    if (this.container instanceof TradeMenu || this.container instanceof BeaconMenu) for (const st of this.container.close()) c.throwStack(st)
    for (const [x, y, z] of this.containerAt) {
      const s = t.getBlock(x, y, z)
      if (s !== null && NAME_BY_BLOCK[BLOCK_OF[s]] === 'minecraft:barrel') t.updateBlock(x, y, z, withState(s, { open: false }))
    }
    this.container = null
    this.containerParts = []
    this.containerAt = []
    this.cart = null
    t.setOpened([])
  }

  /** 打开背包（2×2 合成）或工作台（3×3 合成） */
  openInventory(width: 2 | 3 = 2, containerTitle?: string) {
    if (this.visiting) return this.actionBar('做客的时候还打不开背包') // v43
    this.inventoryOpen = true
    this.craft = width === 3 ? this.craft3 : this.craft2
    $('invTitle').textContent = containerTitle ?? (width === 3 ? '工作台' : '背包')
    // v10.3：容器界面不显示合成格子
    const menu = containerTitle ? this.container : null
    if (!containerTitle) this.container = null
    document.querySelector('#inventory .craft')!.classList.toggle('hidden', !!menu)
    // v12：盔甲格只在背包里有（工作台、箱子界面没有，和原版一样）
    $('armorGrid').classList.toggle('hidden', width === 3 || !!menu)
    $('containerGrid').classList.toggle('hidden', menu?.kind !== 'chest')
    $('furnaceArea').classList.toggle('hidden', menu?.kind !== 'furnace')
    $('brewingArea').classList.toggle('hidden', menu?.kind !== 'brewing')
    $('enchantArea').classList.toggle('hidden', menu?.kind !== 'enchanting_table')
    $('combineArea').classList.toggle('hidden', menu?.kind !== 'anvil' && menu?.kind !== 'grindstone')
    $('smithArea').classList.toggle('hidden', menu?.kind !== 'smithing_table')
    $('horseArea').classList.toggle('hidden', menu?.kind !== 'horse')
    $('tradeArea').classList.toggle('hidden', menu?.kind !== 'trade')
    $('beaconArea').classList.toggle('hidden', menu?.kind !== 'beacon')
    this.placeDoll(menu?.kind === 'smithing_table' ? 'smithDoll' : width === 2 && !menu ? 'dollBox' : null)
    $('anvilName').classList.toggle('hidden', menu?.kind !== 'anvil')
    // v22：发射器 3×3，漏斗一排 5 个
    if (menu?.kind === 'chest') $('containerGrid').style.gridTemplateColumns = `repeat(${{ 5: 5, 9: 3 }[menu.size] ?? 9}, 44px)`
    if (menu?.kind === 'chest')
      $('containerGrid').innerHTML = Array.from({ length: menu.size }, (_, i) => `<div class="slot" data-m="${i}"><img alt=""><b></b></div>`).join('')
    const g = $('craftGrid')
    g.style.gridTemplateColumns = `repeat(${width}, 44px)`
    g.innerHTML = Array.from({ length: width * width }, (_, i) => `<div class="slot" data-c="${i}"><img alt=""><b></b></div>`).join('')
    this.invEl.classList.remove('hidden')
    this.renderInventory()
    this.control.control.unlock()
  }

  /** 关掉背包；手上拿着的、合成格子里的东西放回背包（放不下就扔掉） */
  closeInventory(relock: boolean) {
    this.inventoryOpen = false
    this.invEl.classList.add('hidden')
    $('tooltip').classList.add('hidden')
    const c = this.control
    if (c.cursor) {
      const left = c.inventory.addStack(c.cursor)
      if (left) c.throwStack({ ...c.cursor, count: left })
      c.cursor = null
    }
    for (const st of this.craft.clear(c.inventory)) c.throwStack(st)
    if (this.container) this.closeContainer()
    if (relock) c.control.lock()
    else this.menu.classList.remove('hidden')
  }

  private renderInventory() {
    const inv = this.control.inventory.slots
    this.fillSlots(document.querySelectorAll('#invMain .slot'), inv.slice(9, 36))
    this.fillSlots(document.querySelectorAll('#invBar .slot'), inv.slice(0, 9))
    this.fillSlots(document.querySelectorAll('#craftGrid .slot'), this.craft.slots)
    this.fillSlots(document.querySelectorAll('#armorGrid .slot'), [...[...this.control.inventory.armor].reverse(), this.control.inventory.offhand])
    this.fillSlots([$('craftResult')], [this.craft.result()])
    this.fillSlots([$('invCursor')], [this.control.cursor])
    const menu = this.container
    if (menu) {
      const items = menu.slots.slice(0, menu.size).map((s) => s.items[s.index])
      // 按格子的编号排（酿造台的燃料画在最左边，却是第 4 格）
      const els = [...document.querySelectorAll<HTMLElement>({ chest: '#containerGrid .slot', furnace: '#furnaceArea .slot', brewing: '#brewingArea .slot', enchanting_table: '#enchantArea .slot', anvil: '#combineArea .slot', grindstone: '#combineArea .slot', smithing_table: '#smithArea .slot', horse: '#horseArea .slot', trade: '#tradeArea .deal .slot', beacon: '#beaconArea .slot' }[menu.kind])].sort((a, b) => Number(a.dataset.m) - Number(b.dataset.m))
      this.fillSlots(els, els.map((e) => items[Number(e.dataset.m)]))
      if (menu instanceof StationMenu) this.renderStation(menu)
      if (menu instanceof TradeMenu) {
        $('invTitle').textContent = tradeTitle(menu)
        renderTrades(menu, (els, stacks) => this.fillSlots(els, stacks))
      }
      if (menu instanceof BeaconMenu) renderBeacon(menu)
      if (menu.kind === 'brewing') {
        const b = this.containerParts[0] as BrewingEntity
        $('brewFuel').style.width = `${Math.round((b.fuel / BREW_FUEL) * 100)}%`
        $('brewProgress').style.height = b.brewTime > 0 ? `${Math.round((1 - b.brewTime / BREW_TICKS) * 100)}%` : '0'
        $('brewHint').textContent = brewHint(b)
      }
      if (menu.kind === 'furnace') {
        // 原版 AbstractFurnaceMenu.getLitProgress / getBurnProgress
        const f = this.containerParts[0] as FurnaceEntity
        const lit = f.litTimeRemaining > 0 ? Math.min(1, f.litTimeRemaining / (f.litTotalTime || 200)) : 0
        const cook = f.cookingTotalTime && f.cookingTimeSpent ? Math.min(1, f.cookingTimeSpent / f.cookingTotalTime) : 0
        $('furnaceFlame').style.height = `${Math.round(lit * 100)}%`
        $('furnaceArrow').style.width = `${Math.round(cook * 100)}%`
      }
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
    if (this.inventoryOpen) this.closeInventory(true)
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
      if (this.inventoryOpen) this.renderInventory()
    }
    // v27：扔完末影珍珠、吃完紫颂果要等一秒：格子上盖一层白的，慢慢降下去（原版的物品冷却）
    const cd = this.control.cooldowns
    if (cd.size || this.cooling) {
      this.cooling = cd.size > 0
      const share = (item = '') => `${((cd.get(item) ?? 0) / (item === SHIELD ? DISABLED : 20)) * 100}%`
      this.hotbar.querySelectorAll<HTMLElement>('.slot').forEach((el, i) => el.style.setProperty('--cd', share(inv[i]?.item)))
      $('offhandSlot').style.setProperty('--cd', share(this.control.inventory.offhand?.item))
    }
    // v10.3：容器界面：方块没了 / 走远了就关掉；熔炉每帧刷新（进度条、烧出来的东西）
    if (this.inventoryOpen && this.container) {
      if (!this.containerValid()) this.closeInventory(true)
      // v22：开着的箱子、漏斗里的东西也会自己动（漏斗在搬）
      else if ((this.container instanceof ContainerMenu || this.container instanceof BeaconMenu) && this.containerTick !== this.terrain.gameTick) {
        this.containerTick = this.terrain.gameTick
        this.renderInventory()
      }
    }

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
function brewHint(b: BrewingEntity): string {
  const ing = b.items[3]?.item
  const out = ing ? [0, 1, 2].map((i) => brew(b.items[i], ing)).filter((st): st is ItemStack => !!st) : []
  if (!out.length) return ing && b.items.slice(0, 3).some(Boolean) ? '这些瓶子和这个材料酿不出东西' : ''
  if (!b.brewTime && !b.fuel) return '还差烈焰粉（一个能酿 20 次）'
  return `会变成 ${[...new Set(out.map(stackName))].join('、')}${b.brewTime ? `，还要 ${Math.ceil(b.brewTime / 20)} 秒` : ''}`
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
