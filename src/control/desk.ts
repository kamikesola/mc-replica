import { wornAnvil } from '../items/anvil'
import { BeaconMenu } from '../items/beaconMenu'
import { BREW_FUEL, BREW_TICKS, type BlockEntity, type BrewingEntity, ContainerMenu, furnaceInputChanged, type FurnaceEntity, type MenuSlot } from '../items/containers'
import { CraftingGrid } from '../items/crafting'
import type { CookingKind } from '../items/smelting'
import { countBookshelves } from '../items/enchant'
import { HorseMenu } from '../items/horseMenu'
import { OFFHAND } from '../items/inventory'
import type { ItemStack } from '../items/items'
import { isBox } from '../items/shulkerBox'
import { StationMenu, type StationKind } from '../items/station'
import { TradeMenu } from '../items/tradeMenu'
import { isBoatKind } from '../entity/boat'
import type { Ridden } from '../entity/ridden'
import { MOB_NAMES } from '../entity/types'
import type { Vehicle } from '../entity/vehicle'
import { event } from '../sound/blocks'
import { soundAt, within } from '../sound/bus'
import { BLOCK_OF, NAME_BY_BLOCK, parseState, propOf, withState } from '../terrain/blocks'
import { chestPartnerDir, DIR_VEC } from '../terrain/placement'
import { LegacyRandomSource } from '../terrain/worldgen/random/LegacyRandomSource'
import { LEVEL_NAMES, professionOf } from '../village/professions'
import type { Offer } from '../village/trades'
import type { Person } from './person'
import type { AABB } from './physics'

/** 翻开的是哪一种 */
export type PageKind = 'inventory' | 'crafting_table' | 'chest' | 'furnace' | 'brewing' | StationKind | 'horse' | 'trade' | 'beacon' | 'menu'

/**
 * 翻开的这一页写着什么：普通的数据，照着就能画出来（ui/index.ts），也能原样发给别的电脑（net/looks.ts）。
 * 格子里有什么在 cells，每刻都在走的进度在 dials，别的都在这里
 */
export interface Page {
  /** 第几次翻开（大家合着数，换了人操作也不会重）：点的时候要说是哪一次的，免得箱子刚被人拆了、点到下一个界面上 */
  id: number
  kind: PageKind
  title: string
  /** 附魔台的三个选项。真正会得到什么不写在这里，原版也不告诉你 */
  options?: ({ cost: number; clue: [string, number] | null; can: boolean } | null)[]
  /** 铁砧：花几级；过于昂贵；等级不够 */
  anvil?: { cost: number; dear: boolean; short: boolean }
  /** 潜影盒：不能再放潜影盒；哪种熔炉（v46，客人先自己挪一下的时候要知道） */
  box?: true
  cooking?: CookingKind
  /** 马：能穿马铠 */
  wears?: 'armor' | 'carpet' | null
  trade?: { offers: Offer[]; chosen: number; active: number; level: number | null; xp: number }
  beacon?: { levels: number; primary: string | null; secondary: string | null; ready: boolean }
}

/** 点的是哪一片：容器自己的格子、背包（36 是副手）、身上穿的、合成格子、做出来的那格 */
export const PLACES = ['menu', 'bag', 'armor', 'craft', 'made'] as const
export type Place = (typeof PLACES)[number]

/** 在界面上做的一件事 */
export type Press =
  | { do: 'open' }
  | { do: 'close' }
  | { do: 'click'; at: Place; i: number; right?: boolean; shift?: boolean }
  /** 指着背包里的一格按 F */
  | { do: 'swap'; i: number }
  /** 附魔台的第几个 */
  | { do: 'choose'; i: number }
  | { do: 'rename'; name: string }
  /** 村民的第几条 */
  | { do: 'offer'; i: number }
  | { do: 'effect'; effect: string; second: boolean }
  /** 信标的“确定” */
  | { do: 'confirm' }

/** mod 自己的界面（v45）：一排一排的格子，点了哪格告诉它，东西拿不走 */
export interface ModMenu {
  title: string
  items: (ItemStack | null)[]
  click(i: number, how: { right: boolean; shift: boolean }): void
  close?(): void
}

/** 做客的时候主人说的：翻开着什么 */
export interface Shown {
  page: Page | null
  cells: (ItemStack | null)[]
  dials: number[]
}

/** 一共翻开过几次 */
let pages = 0

type Menu = ContainerMenu | StationMenu | HorseMenu | TradeMenu | BeaconMenu
type Cell = [x: number, y: number, z: number]

const TITLES: Record<string, string> = {
  barrel: '木桶', furnace: '熔炉', blast_furnace: '高炉', smoker: '烟熏炉', dispenser: '发射器', dropper: '投掷器', hopper: '漏斗', brewing_stand: '酿造台', ender_chest: '末影箱',
  crafting_table: '工作台', enchanting_table: '附魔', anvil: '铁砧：修理和命名', grindstone: '砂轮：修理和去除附魔', smithing_table: '锻造台：升级和纹饰',
  chest_minecart: '箱子矿车', hopper_minecart: '漏斗矿车'
}
/** 铁砧上的名字最多多长（原版 AnvilMenu.MAX_NAME_LENGTH） */
const LONGEST_NAME = 50

/**
 * 一个人面前翻开的界面（v45，从 ui/index.ts 里搬出来）：背包、工作台、箱子、熔炉、附魔台、村民的摊子……
 *
 * 以前这些都在 UI 里，所以只有坐在这台电脑前的人能用。现在每个人身上有一个：东西在这里挪、规则在这里算，
 * 界面只做两件事：照着 page、cells、dials 画出来，点了一下就 press。客人的界面画的是主人那边发来的这三样，press 也发到主人那边去。
 */
export class Desk {
  /** 有人看着吗：坐在键盘前的、来做客的。没有人看就不用翻开（v42 的 /player） */
  watched = false
  /** 做客的时候（net/mirror.ts）：主人说翻开着什么就是什么，自己不算 */
  shown: Shown | null = null

  private kind: PageKind | null = null
  private id = 0
  private title = ''
  private menu: Menu | null = null
  private craft: CraftingGrid | null = null
  private made: ItemStack | null = null
  private mod: ModMenu | null = null
  /** 容器的方块实体和位置：看还在不在、告诉地形要存档 */
  private parts: BlockEntity[] = []
  private at: Cell[] = []
  /** 会自己走的容器：矿车、船、马、村民 */
  private body: { removed: boolean; box: AABB } | null = null

  constructor(private readonly me: Person) {}

  // ---------------------------------------------------------------- 给界面看的

  get page(): Page | null {
    if (this.shown) return this.shown.page
    const { menu, kind, me } = this
    if (!kind) return null
    const p: Page = { id: this.id, kind, title: this.mod?.title ?? this.title }
    if (menu instanceof StationMenu) {
      if (menu.kind === 'enchanting_table') p.options = [0, 1, 2].map((i) => (menu.options[i]?.cost ? { cost: menu.options[i].cost, clue: menu.options[i].clue, can: menu.canChoose(i) } : null))
      if (menu.kind === 'anvil') p.anvil = { cost: menu.cost, dear: menu.tooExpensive, short: me.mode !== 'creative' && menu.cost > me.xp.level }
    } else if (menu instanceof ContainerMenu) {
      if (menu.cooking) p.cooking = menu.cooking
      if (this.parts.some((b) => b.kind === 'chest' && b.box)) p.box = true
    } else if (menu instanceof HorseMenu) p.wears = menu.wears
    else if (menu instanceof TradeMenu) {
      const { job, level, shop } = menu.villager
      p.title = level === null ? MOB_NAMES[menu.villager.kind] : `${professionOf(job).name} - ${LEVEL_NAMES[level - 1] ?? ''}` // 图书管理员 - 学徒
      p.trade = { offers: menu.offers, chosen: menu.chosen, active: menu.active ? menu.offers.indexOf(menu.active) : -1, level, xp: shop.xp }
    } else if (menu instanceof BeaconMenu) p.beacon = { levels: menu.be.levels, primary: menu.primary, secondary: menu.secondary, ready: menu.ready }
    return p
  }
  /** 上面的格子：容器有几格就几格；合成的是格子，最后一个是做出来的 */
  get cells(): (ItemStack | null)[] {
    if (this.shown) return this.shown.cells
    if (this.mod) return this.mod.items
    if (this.craft) return [...this.craft.slots, this.made]
    return this.menu ? this.menu.slots.slice(0, this.menu.size).map((s) => s.items[s.index]) : []
  }
  /** 0 到 1 的进度。熔炉：火苗、箭头；酿造台：烈焰粉、酿了多少、还要几秒 */
  get dials(): number[] {
    if (this.shown) return this.shown.dials
    const be = this.parts[0]
    if (this.kind === 'furnace') {
      // 原版 AbstractFurnaceMenu.getLitProgress / getBurnProgress
      const f = be as FurnaceEntity
      return [f.litTimeRemaining > 0 ? Math.min(1, f.litTimeRemaining / (f.litTotalTime || 200)) : 0, f.cookingTotalTime && f.cookingTimeSpent ? Math.min(1, f.cookingTimeSpent / f.cookingTotalTime) : 0].map(Math.fround)
    }
    if (this.kind === 'brewing') {
      const b = be as BrewingEntity
      return [Math.fround(b.fuel / BREW_FUEL), b.brewTime > 0 ? Math.fround(1 - b.brewTime / BREW_TICKS) : 0, Math.ceil(b.brewTime / 20)]
    }
    return []
  }
  /** 手上、合成格子里、铁砧上……这会儿不在背包里的东西：存档的时候也得算上 */
  get loose(): ItemStack[] {
    const { menu } = this
    const inside = menu instanceof StationMenu ? menu.items.slice(0, menu.result < 0 ? menu.size : menu.result) : menu instanceof TradeMenu ? this.cells.slice(0, 2) : menu instanceof BeaconMenu ? this.cells : (this.craft?.slots ?? [])
    return [this.me.cursor, ...inside].filter((st) => st !== null)
  }

  // ---------------------------------------------------------------- 有没有人看

  /** 有人坐到屏幕前了：右键箱子、村民、马……就翻开给他看 */
  attach(): void {
    const { vehicles, village } = this.me
    this.watched = true
    vehicles.onOpen = (v) => this.openVehicle(v)
    vehicles.onOpenHorse = (h) => this.openHorse(h)
    village.onOpen = (m) => this.openTrade(m)
  }
  detach(): void {
    this.close()
    this.watched = false
    this.me.vehicles.onOpen = this.me.vehicles.onOpenHorse = this.me.village.onOpen = null
  }

  // ---------------------------------------------------------------- 翻开

  /** 翻开一页；mod 不让就返回 false */
  private turn(kind: PageKind, title: string, o: { menu?: Menu; craft?: 2 | 3; mod?: ModMenu; parts?: BlockEntity[]; at?: Cell[]; body?: Desk['body'] } = {}): boolean {
    if (this.kind) this.close()
    const { scripts, player } = this.me
    if (scripts?.listens('openScreen')) {
      const [x, y, z] = o.at?.[0] ?? [player.pos.x, player.pos.y, player.pos.z]
      if (scripts.emit('openScreen', { screen: kind, x, y, z }).cancelled) return false
    }
    this.id = ++pages
    this.kind = kind
    this.title = title
    this.menu = o.menu ?? null
    this.mod = o.mod ?? null
    this.craft = o.craft ? new CraftingGrid(o.craft) : null
    this.made = null
    this.parts = o.parts ?? []
    this.at = o.at ?? []
    this.body = o.body ?? null
    return true
  }

  /** E：背包；坐在带箱子的船里、骑着马开的是它们的 */
  openOwn(): void {
    if (!this.watched || this.me.vitals.dead || this.me.bed.sleeping) return
    if (!this.me.vehicles.openOwn()) this.turn('inventory', '背包', { craft: 2 })
  }
  openCrafting(x: number, y: number, z: number): boolean {
    return this.watched && this.turn('crafting_table', TITLES.crafting_table, { craft: 3, at: [[x, y, z]] })
  }

  /** 附魔台、铁砧、砂轮（v19）、锻造台（v33） */
  openStation(kind: StationKind, x: number, y: number, z: number): boolean {
    if (!this.watched) return false
    const { me } = this
    const t = me.terrain
    const at = (bx: number, by: number, bz: number) => {
      const s = t.getBlock(bx, by, bz)
      return s === null ? 'minecraft:air' : NAME_BY_BLOCK[BLOCK_OF[s]]
    }
    const menu = new StationMenu(
      kind,
      me.inventory.slots,
      {
        creative: () => me.mode === 'creative',
        level: () => me.xp.level,
        spendLevels: (n) => me.xp.addLevels(-n),
        seed: () => me.enchantSeed,
        newSeed: () => {
          me.enchantSeed = (Math.random() * 4294967296) | 0
          soundAt('block.enchantment_table.use', x, y, z, 1, within(0.9, 0.1)) // v37
        },
        bookshelves: () => countBookshelves(at, x, y, z),
        anvilUsed: () => {
          if (me.mode === 'creative' || Math.random() >= 0.12) return event('anvil.use', x, y, z)
          const s = t.getBlock(x, y, z)
          if (s === null) return
          const next = wornAnvil(NAME_BY_BLOCK[BLOCK_OF[s]])
          const to = next && parseState(next)
          event(to ? 'anvil.use' : 'anvil.destroy', x, y, z)
          t.updateBlock(x, y, z, to ? withState(to, { facing: String(propOf(s, 'facing')) }) : 0)
        },
        dropXp: (n) => me.entities.dropXp(x + 0.5, y + 0.5, z + 0.5, n),
        ground: () => event('grind', x, y, z),
        smithed: (used, result) => me.smithed(x, y, z, used, result)
      },
      new LegacyRandomSource(0n)
    )
    return this.turn(kind, TITLES[kind], { menu, at: [[x, y, z]] })
  }

  /** 箱子、木桶、熔炉……。大箱子两半拼在一起：上面 27 格是 type=right 的那一半（原版 ChestBlock.combine 的 FIRST） */
  openContainer(x: number, y: number, z: number): boolean {
    const { me } = this
    const t = me.terrain
    const s = t.getBlock(x, y, z)
    if (s === null || !this.watched) return false
    const name = NAME_BY_BLOCK[BLOCK_OF[s]]
    const at: Cell[] = [[x, y, z]]
    const chest = name === 'minecraft:chest' || name === 'minecraft:trapped_chest'
    if (chest && propOf(s, 'type') !== 'single') {
      const [dx, , dz] = DIR_VEC[chestPartnerDir(s)]
      const p = t.getBlock(x + dx, y, z + dz)
      if (p !== null && BLOCK_OF[p] === BLOCK_OF[s] && propOf(p, 'type') !== 'single') {
        if (propOf(s, 'type') === 'right') at.push([x + dx, y, z + dz])
        else at.unshift([x + dx, y, z + dz])
      }
    }
    // v36：末影箱：东西跟着人，不在方块里
    const parts = name === 'minecraft:ender_chest' ? [me.enderChest] : at.map(([px, py, pz]) => t.blockEntities.getOrCreate(px, py, pz, name)).filter((p) => p !== null)
    if (parts.length < (name === 'minecraft:ender_chest' ? 1 : at.length)) return false
    const kind = parts[0].kind === 'furnace' || parts[0].kind === 'brewing' ? parts[0].kind : 'chest'
    const menu = new ContainerMenu(kind, parts, me.inventory.slots, (before) => furnaceInputChanged(parts[0] as FurnaceEntity, before), () => {
      // v18：拿走烧好的东西：经验掉在玩家脚下
      const p = me.player.pos
      me.realm.dropFurnaceXp(parts[0] as FurnaceEntity, p.x, p.y, p.z)
    })
    const title = chest ? (at.length > 1 ? '大型箱子' : '箱子') : (TITLES[name.slice(10)] ?? (isBox(name) ? '潜影盒' : '容器'))
    if (!this.turn(kind, title, { menu, parts, at })) return false
    t.setOpened(this, at)
    // 木桶打开时盖子是开着的（原版 BarrelBlock 的 open 状态）
    if (name === 'minecraft:barrel') t.updateBlock(x, y, z, withState(s, { open: true }))
    return true
  }

  /** 箱子矿车、漏斗矿车（v25）、带箱子的船（v38）：和箱子一样，只是箱子会自己走 */
  private openVehicle(c: Vehicle): void {
    const parts: BlockEntity[] = [{ kind: 'chest', items: c.items }]
    this.turn('chest', TITLES[c.kind] ?? (isBoatKind(c.kind) ? '箱子船' : '矿车'), { menu: new ContainerMenu('chest', parts, this.me.inventory.slots), parts, body: c })
  }
  /** 马背上的东西（v39）：鞍、马铠、驴骡背的箱子 */
  private openHorse(h: Ridden): void {
    this.turn('horse', MOB_NAMES[h.kind], { menu: new HorseMenu(h, this.me.inventory.slots), body: h })
  }
  /** 和村民做买卖（v40） */
  private openTrade(menu: TradeMenu): void {
    if (!this.turn('trade', '', { menu, body: menu.villager })) menu.close()
  }
  /** 信标（v41） */
  readonly openBeacon = (menu: BeaconMenu, x: number, y: number, z: number): void => {
    this.turn('beacon', '信标', { menu, parts: [menu.be], at: [[x, y, z]] })
  }
  /** mod 自己的界面 */
  openMod(mod: ModMenu): boolean {
    return this.watched && !this.me.vitals.dead && !this.me.bed.sleeping && this.turn('menu', mod.title, { mod })
  }

  // ---------------------------------------------------------------- 还能不能用

  /** 每 tick 看一眼：方块没了、走远了就合上 */
  tick(): void {
    if (this.kind && !this.valid()) this.close()
  }
  /** 原版 Container.stillValid：方块实体还在、离得不太远（方块到眼睛 8.5 格以内） */
  private valid(): boolean {
    const { me, menu } = this
    const eye = me.eyePosition
    const far = (v: number, lo: number, hi: number) => Math.max(lo - v, 0, v - hi)
    if (menu instanceof TradeMenu && !menu.valid) return false
    // 矿车开走了、碎了就关上（原版 canInteractWithEntity：碰得到的距离再加 4 格）
    if (this.body) {
      const { box: b, removed } = this.body
      return !removed && Math.hypot(far(eye.x, b.minX, b.maxX), far(eye.y, b.minY, b.maxY), far(eye.z, b.minZ, b.maxZ)) <= 7
    }
    return this.at.every(([x, y, z], i) => {
      const s = me.terrain.getBlock(x, y, z)
      const name = s === null ? '' : NAME_BY_BLOCK[BLOCK_OF[s]]
      if (this.parts[i] === me.enderChest) {
        if (name !== 'minecraft:ender_chest') return false
      } else if (this.parts[i]) {
        if (me.terrain.blockEntities.get(x, y, z) !== this.parts[i]) return false
      } else if (!name.endsWith(this.kind!)) return false // 三种铁砧都以 anvil 结尾
      return Math.hypot(far(eye.x, x, x + 1), far(eye.y, y, y + 1), far(eye.z, z, z + 1)) <= 8.5
    })
  }

  /** 合上：手上拿着的、格子里放着的回背包，放不下的扔出去 */
  close(): void {
    if (!this.kind) return
    const { me, menu, mod } = this
    const t = me.terrain
    const kind = this.kind
    // 先清掉再还：还的时候出了什么事也不会还两遍
    this.kind = null
    const back = (st: ItemStack) => {
      const left = me.inventory.addStack(st)
      if (left) me.throwStack({ ...st, count: left })
    }
    if (me.cursor) {
      const st = me.cursor
      me.cursor = null
      back(st)
    }
    for (const st of this.craft?.clear(me.inventory) ?? []) me.throwStack(st)
    if (menu instanceof StationMenu) menu.leftovers().forEach(back)
    if (menu instanceof TradeMenu || menu instanceof BeaconMenu) for (const st of menu.close()) me.throwStack(st)
    if (menu instanceof ContainerMenu && this.at.length) {
      t.setOpened(this, [])
      for (const [x, y, z] of this.at) {
        const s = t.getBlock(x, y, z)
        // 别人还开着就不盖
        if (s !== null && NAME_BY_BLOCK[BLOCK_OF[s]] === 'minecraft:barrel' && !t.isOpened(x, y, z)) t.updateBlock(x, y, z, withState(s, { open: false }))
      }
    }
    this.menu = this.craft = this.made = this.mod = this.body = null
    this.parts = []
    this.at = []
    mod?.close?.()
    if (me.scripts?.listens('closeScreen')) me.scripts.emit('closeScreen', { screen: kind })
  }

  // ---------------------------------------------------------------- 点

  /** 做一件事。id：是对着哪一次翻开的做的，对不上就不算 */
  press(p: Press, id = this.id): void {
    if (p.do === 'open') return this.kind ? undefined : this.openOwn()
    if (!this.kind || id !== this.id || this.me.vitals.dead) return
    if (p.do === 'close') return this.close()
    const { menu, me } = this
    if (p.do === 'click') this.click(p.at, p.i, !!p.right, !!p.shift)
    else if (p.do === 'swap') {
      if (this.craft && p.i >= 0 && p.i < OFFHAND) me.inventory.swapHands(p.i)
    } else if (p.do === 'choose') menu instanceof StationMenu && menu.kind === 'enchanting_table' && menu.choose(p.i)
    else if (p.do === 'rename') menu instanceof StationMenu && menu.kind === 'anvil' && menu.items[0] && menu.rename(p.name.slice(0, LONGEST_NAME))
    else if (p.do === 'offer') menu instanceof TradeMenu && menu.offers[p.i] && menu.pick(p.i)
    else if (menu instanceof BeaconMenu) {
      if (p.do === 'effect') menu.pick(p.effect, p.second)
      else if (menu.confirm()) this.close()
    }
  }

  /**
   * 客人先在自己这份上点一下（v46），主人的回音来了再对。东西直接改在 shown 和 me 的背包里。
   * 看得见的东西就够算的才点：背包、合成、箱子、熔炉、酿造台；铁砧、村民这些等主人
   */
  static rehearse(me: Person, shown: Shown, press: Press, id: number): void {
    const { page, cells } = shown
    if (!page || page.id !== id || press.do === 'open') return
    const d = new Desk(me)
    d.id = page.id
    const inv = me.inventory.slots
    if (page.kind === 'inventory' || page.kind === 'crafting_table') {
      d.craft = new CraftingGrid(page.kind === 'inventory' ? 2 : 3)
      cells.slice(0, -1).forEach((st, i) => (d.craft!.slots[i] = st))
      d.made = cells[cells.length - 1]
    } else if (page.kind === 'chest') d.menu = new ContainerMenu('chest', [{ kind: 'chest', items: cells, ...(page.box && { box: true }) }], inv)
    else if (page.kind === 'furnace') d.menu = new ContainerMenu('furnace', [{ kind: 'furnace', cooking: page.cooking ?? 'smelting', items: cells, litTimeRemaining: 0, litTotalTime: 0, cookingTimeSpent: 0, cookingTotalTime: 0 }], inv)
    else if (page.kind === 'brewing') d.menu = new ContainerMenu('brewing', [{ kind: 'brewing', items: cells, brewTime: 0, fuel: 0, ingredient: null }], inv)
    // 别的只会合上，手上拿着的回背包
    else if (press.do !== 'close') return
    d.kind = page.kind
    d.press(press)
    shown.cells = d.kind ? d.cells : []
    if (!d.kind) shown.page = null
  }

  private click(place: Place, i: number, right: boolean, shift: boolean): void {
    const { me, menu, craft, mod } = this
    const inv = me.inventory
    const drop = (list: ItemStack[]) => list.forEach((st) => me.throwStack(st))
    if (mod && place === 'menu') return i >= 0 && i < mod.items.length ? mod.click(i, { right, shift }) : undefined
    // v10.3：容器的格子和背包的格子都走它的菜单（Shift + 点的规则按容器来）
    if (menu) {
      const m = place === 'menu' && i < menu.size ? i : place === 'bag' && i < OFFHAND ? menu.menuIndexOfInventory(i) : -1
      if (!(menu.slots as (MenuSlot | undefined)[])[m]) return
      if (shift) menu.quickMove(m)
      else me.cursor = menu.click(m, me.cursor, right)
      if (menu instanceof ContainerMenu) for (const at of this.at) me.terrain.blockEntityChanged(...at)
      return
    }
    if (place === 'bag' && i >= 0 && i < inv.slots.length) {
      if (shift) inv.quickMove(i)
      else me.cursor = inv.click(i, me.cursor, right)
    } else if (place === 'armor' && this.kind === 'inventory' && i >= 0 && i < inv.armor.length) {
      if (shift) inv.quickMoveArmor(i)
      else me.cursor = inv.clickArmor(i, me.cursor)
    } else if (craft && place === 'made') {
      // 结果格：Shift 一直做到做不了，否则拿一份到手上
      if (shift) drop(craft.quickCraft(inv)[1])
      else {
        const [cursor, dropped] = craft.clickResult(me.cursor, inv)
        me.cursor = cursor
        drop(dropped)
      }
    } else if (craft && place === 'craft' && i >= 0 && i < craft.slots.length) {
      if (!shift) me.cursor = craft.click(i, me.cursor, right)
      else if (craft.slots[i]) {
        // 挪回背包（原版先放背包三排，再放物品栏）
        const st = craft.slots[i]!
        const left = inv.addStack(st, 0, 36)
        craft.slots[i] = left ? { ...st, count: left } : null
      }
    }
    if (craft) this.made = craft.result()
  }
}
