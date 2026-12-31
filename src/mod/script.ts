/**
 * 脚本 mod（v16）：mod.json 的 script 指向一个 .js 文件，游戏加载好以后在主线程里运行一次。
 *
 * v36：每个事件都有 e.player：是谁做的（和 mc.player 一样用），不是玩家做的是 null。以后能联机了，mc.player 就说不清是谁，所以现在就用 e.player。
 *
 * 脚本拿到一个 mc 对象（每个 mod 一个），用它登记事件、随机刻、命令，读写世界和玩家：
 *
 *   mc.on('useBlock', (e) => { ... e.cancel() })     右键方块（在原版的“用方块”之前，cancel 就不开门、不放方块）
 *   mc.on('placeBlock' | 'breakBlock', ...)          放方块之前、挖掉方块之前（都能 cancel）
 *   mc.on('useItem', ...)                            右键用手上的东西（没对着方块、或者方块什么都没做；cancel 就不吃、不拉弓）
 *   mc.on('eat', ...)                                吃完一个东西
 *   mc.on('attack', ...)                             打生物之前（能改 e.damage，能 cancel）
 *   mc.on('tick', ...)                               每个游戏 tick（一秒 20 次）
 *   mc.on('chat', ...)                               在聊天栏里说话（不是命令；cancel 就不显示）
 *   mc.on('weather', ...)                            天气变了：e.weather 是 'clear' | 'rain' | 'thunder'（v20）
 *   mc.on('fish', ...)                               钓上来了：e.items 能改（换成别的、清空），cancel 就什么都没有（v21）
 *   mc.on('dispense', ...)                           发射器、投掷器要喷了：cancel 就不喷，e.consume 写用掉几个（v22）
 *   mc.on('piston', ...)                             活塞要推、要拉方块了：e.blocks 是一起动的那些，cancel 就不动（v24）
 *   mc.on('brew', ...)                               酿造台酿好了：e.bottles 是三个瓶子（v26）
 *   mc.on('smith', ...)                              锻造台做好了一件：e.result 是做出来的，e.items 是用掉的三样（v33）
 *   mc.on('enderEye', ...)、mc.on('endPortal', ...)   扔末影之眼（能改往哪飞）；末地传送门要开了（v34）
 *   mc.on('dragonPhase' | 'dragonDeath' | 'dragonRespawn' | 'crystal' | 'gateway', ...)   末影龙换阶段、死了、要复活；水晶挨打；走折跃门（v35）
 *   mc.on('glide', ...)、mc.on('itemFrame', ...)      鞘翅要张开；展示框挂、放、转、打：e.action（v36）
 *   mc.on('sound', ...)                              要响一声了：e.id、e.volume、e.pitch 能改，cancel 就不响（v37）
 *   mc.on('splash', ...)                             喷溅药水、滞留药水砸碎：e.item.potion 是哪种，cancel 就什么都没有（v26）
 *   mc.on('useCart', ...)                            右键矿车、船（v38），坐上去、打开箱子之前：cancel 就不做（v25）
 *   mc.on('board', ...)、mc.on('shield', ...)、mc.on('trident', ...)   船要捎上一只生物；盾牌要挡住一下；三叉戟要扔出去（e.riptide：是激流）；cancel 就不做（v38）
 *   mc.on('tame', ...)、mc.on('mount', ...)           马、狼、猫要认主了；要骑上马了，e.tame 是驯服了没有：cancel 就不认、不上去（v39）
 *   mc.on('dismount', ...)                           按了潜行要从船、车、马上下来了：e.vehicle，cancel 就下不来（v48）
 *   mc.on('leash', ...)                              拴绳要牵起来、松开、拴到栅栏上了：e.entity、e.action，cancel 就不做（v51）
 *   mc.on('tradeOpen', ...)、mc.on('trade', ...)、mc.on('hire', ...)   要和村民做买卖了（cancel 就不开张）；做成一笔：e.paid、e.got；村民找到了工作：e.profession（v40）
 *   mc.on('witherSummon', ...)、mc.on('beacon', ...)   要叫出凋灵了；信标要给玩家效果了：e.levels、e.effects（能改）；cancel 就不做（v41）
 *   mc.on('openScreen', ...)、mc.on('closeScreen', ...)   要翻开一个界面了：e.screen，cancel 就不开；合上了（v45）
 *   mc.openMenu(e.player, { title, rows, items, onClick })   翻开一个自己的界面，来做客的人也看得见（v45）
 *   mc.bossBar('mymod:raid', { text, progress, color })   屏幕上面加一条血条，写 null 拿掉（v41）
 *   mc.on('spawn', ...)                              要自己刷一只怪物了：e.entity、e.x / y / z，cancel 就不刷（v27）；刷怪笼刷的 e.spawner 是笼子的位置（v29）
 *   mc.on('convert', ...)                            一种生物要变成另一种（猪被雷劈成僵尸猪灵）：e.from、e.to、e.x / y / z，cancel 就不变（v30）
 *   mc.on('barter', ...)                             猪灵看完金锭，要扔东西回来了：e.x / y / z、e.items（能改），cancel 就什么都没有（v31）
 *   mc.on('deflect', ...)                            恶魂的大火球要被打回去了：e.x / y / z、e.by，cancel 就打不回去（v30）
 *   mc.on('teleport', ...)                           末影人、紫颂果、末影珍珠要传送了：e.entity、e.from、e.to，cancel 就不去（v27）
 *   mc.on('portal', ...)                             门框里点着了火、要开传送门：e.x / y / z / axis / width / height，cancel 就不开（v28）
 *   mc.on('dimension', ...)                          玩家、生物、掉落物要去另一个维度：e.entity、e.from、e.to，cancel 就不去（v28）
 *   mc.on('lightning', ...)                          要落雷了：e.x / y / z，cancel 就不落（v20）
 *   mc.onRandomTick('mymod:sprout', (e) => ...)      这种方块的随机刻（terrain/randomTick.ts）
 *   mc.onSignal('mymod:lamp', (e) => ...)            这种方块收到的红石信号变了：e.power 是 0..15（v23）
 *   mc.command('grow', (args, ctx) => '回复', { usage, description })   v29 起也能返回 Promise（等 Worker 的结果）
 *   mc.world.getBlock / setBlock / dropItem / dropXp / time / randomTickSpeed / weather / setWeather / isRainingAt / strikeLightning / playSound（v37）/ summon（v21 起能放 'tnt'；v27 能写史莱姆多大、末影人拿着什么）/ explode / fall / getItems / setItem / insertItem（v22）/ getSignal（v23）/ getCarts（v25）/ getBoats（v38）/ splashPotion（v26）/ dimension（v28）/ getSpawner / setSpawner / findStructure（v29）/ getMobs / shootFireball（v30） / callTrader（v51）
 *   mc.player.x / y / z / health / food / level / heldItem / offhandItem（v38）/ give / giveXp / giveLevels / enchantHeld / effects / addEffect / removeEffect / clearEffects（v26）/ heal / consumeHeld / teleport / changeDimension（v28）/ message ...
 *
 * 和 Java 版的 Forge、Fabric 一样，脚本和游戏本身一样运行，能做游戏能做的任何事（所以装的时候会提示）。
 * 这里不防恶意脚本，只防写错：事件里抛错不会让游戏停下，在聊天栏报一次、记在 mod 列表里，别的照常。
 * 死循环防不了（主线程卡住）——打不开的时候用地址栏 ?mods= 不加载任何 mod，再到菜单里关掉它。
 *
 * 游戏这边只通过 GameBridge 和脚本打交道（control/bridge.ts 实现），测试里用一个假的世界。
 */
import type { ModMenu } from '../control/desk'
import { BAR_COLORS, type BarColor } from '../control/bars'
import { SOURCES, type Source } from '../sound/bus'
import { ITEM_TAGS } from '../items/recipes'
import { parseTrim, trimLines } from '../items/trims'
import type Chunk from '../terrain/chunk/Chunk'
import { BLOCK_BY_NAME, BLOCK_OF, fullStateName, NAME_BY_BLOCK, parseState, STATE_COUNT } from '../terrain/blocks'
import { compatible, ENCHANTED_BOOK, enchantName, ENCHANTMENTS, enchantsOf, setEnchants } from '../items/enchant'
import { isItem, maxStack, type ItemStack } from '../items/items'
import { isPotionItem, POTIONS, potionStack } from '../items/potions'
import { PLAYER_USAGE, playerCommand } from './playerCommand'
import { effectName, effectTime, isEffect, isInstant } from '../player/effects'
import type { ContainerView } from '../items/hopper'
import { RandomTicker } from '../terrain/randomTick'
import { type Dimension, DIMENSION_NAMES, parseDimension } from '../save/dimension'
import type { WeatherKind } from '../weather/cycle'
import type { ModPackage } from './content'
import type { Rot } from '../terrain/turnState'

// ---------------------------------------------------------------- 游戏这边要提供的

export interface PlayerHandle {
  readonly x: number
  readonly y: number
  readonly z: number
  readonly health: number
  readonly maxHealth: number
  readonly food: number
  readonly mode: 'creative' | 'survival'
  readonly sneaking: boolean
  /** v36 */
  readonly gliding: boolean
  readonly velocity: { x: number; y: number; z: number }
  setVelocity(x: number, y: number, z: number): void
  /** 手上的东西（快捷栏选中的那一格），没有就是 null */
  readonly held: ItemStack | null
  /** v38：副手 */
  readonly offhand?: ItemStack | null
  setHealth(h: number): void
  /** 生存模式：手上的东西少 n 个（创造模式不少，和原版一样） */
  consumeHeld(n: number): void
  /** v18：经验等级、一共多少点；加（负数是扣） */
  readonly level: number
  readonly totalXp: number
  giveXp(points: number): void
  giveLevels(levels: number): void
  /** v19：换掉手上的东西（附魔以后） */
  setHeld(stack: ItemStack | null): void
  teleport(x: number, y: number, z: number): void
  /** v26：身上的药水效果；加（id 不带命名空间，瞬间的马上起作用），返回有没有变；去掉（null 是全部） */
  effects(): EffectHandle[]
  addEffect(id: string, amplifier: number, ticks: number): boolean
  removeEffect(id: string | null): boolean
  /** v42：叫什么；是不是叫来的（没有人坐在键盘前） */
  readonly name?: string
  readonly bot?: boolean
  give?(stack: ItemStack): void
  message?(text: string, where: 'chat' | 'actionbar'): void
  /** 在聊天栏里说话 */
  say?(text: string): void
  setMode?(mode: 'creative' | 'survival'): void
  /** 走了；坐在键盘前的走不了，返回 false */
  leave?(): boolean
  /** 坐到他的位子上，用键盘操作他 */
  take?(): boolean
  /** v45：在别的电脑上来做客的 */
  readonly guest?: boolean
  /** v48：坐着的船、车、马；没坐着是 null。请他下来，没坐着返回 false */
  readonly vehicle?: RideHandle | null
  dismount?(): boolean
  /** v46：他的消息一个来回多少毫秒；就在这台电脑上的是 0 */
  readonly ping?: number
  /** v47：在哪个维度；去另一个（at 不写就在对应的坐标附近找地方站），去不了返回 false */
  readonly dimension?: Dimension
  changeDimension?(to: Dimension, at?: { x: number; y: number; z: number }): boolean
  /** v45：面前翻开着哪种界面；翻开 mod 自己的（没有人看着他的屏幕返回 false）；合上 */
  readonly screen?: string | null
  openMenu?(m: ModMenu): boolean
  closeScreen?(): void
  /** 替他按键；坐在键盘前的人是 null */
  puppet?(): PuppetHandle | null
}

/** 一直按着哪些键（v42） */
export interface Pressed {
  /** 1 往前、-1 往后；1 往左、-1 往右 */
  forward: number
  left: number
  jump: boolean
  sneak: boolean
  sprint: boolean
  /** 左键、右键 */
  dig: boolean
  use: boolean
}
/** 叫来的人的键盘鼠标（v42，control/puppet.ts） */
export interface PuppetHandle {
  readonly keys: Pressed
  click(button: 'left' | 'right'): void
  jump(): void
  look(at: { x: number; y: number; z: number }): void
  select(slot: number): void
  /** 跟着叫这个名字的人走，没有这个人就报错；null 不跟了 */
  trail(name: string | null): void
  stop(): void
}

export interface EffectHandle {
  id: string
  /** 0 是 I 级 */
  amplifier: number
  /** 还剩多少 tick，-1 是永远 */
  duration: number
}

/** 一只生物（v30）：读到的都是现在的；死了、不在了以后 removed 是 true */
export interface MobHandle {
  readonly type: string
  readonly x: number
  readonly y: number
  readonly z: number
  readonly health: number
  readonly maxHealth: number
  readonly baby: boolean
  /** 史莱姆、岩浆怪多大；别的是 null */
  readonly size: number | null
  /** 右手拿着什么（v31）；空手是 null */
  readonly holding: string | null
  /** 正在追玩家 */
  readonly hunting: boolean
  readonly removed: boolean
  /** v39：认主了、驯服了；主人让它坐着；狼猫是哪种花色（别的是 null）；马跑多快跳多高多少血（别的是 null） */
  readonly tame: boolean
  readonly sitting: boolean
  readonly variant: string | null
  readonly stats: { speed: number; jump: number; health: number } | null
  /** v39：让它认玩家当主人；让认了主的坐下 / 站起来；改马的本事。做不到返回 false */
  setTame(): boolean
  sit(on?: boolean): boolean
  setStats(s: { speed?: number; jump?: number; health?: number }): boolean
  /** v49：装着鞍（马驴骡、猪、炽足兽）；给它装上 / 卸下，不能装的（小的、没驯服的马）返回 false */
  readonly saddled: boolean
  setSaddled(on?: boolean): boolean
  /** v40：村民、僵尸村民是干什么的、几级；村民挂着的买卖；别的是 null */
  readonly profession: string | null
  readonly level: number | null
  readonly trades: TradeInfo[] | null
  /** v40：换个职业（原来挂着的都没了）；不是村民、没有这种职业返回 false */
  setProfession(id: string): boolean
  /** v40：玩家在这个村民心里的名声；不是村民是 null */
  reputation(): number | null
  /** v51：绳子牵在谁手里（名字）、拴在哪根栅栏上（[x, y, z]）、跟着另一只生物（'mob'）；没牵着是 null */
  readonly leashedTo: string | [number, number, number] | null
  /** v51：牵到触发事件的这个玩家手里（true）、拴到这根栅栏上、解开（null，不掉绳子）；牵不了的、那里不是栅栏返回 false */
  setLeash(to: true | [number, number, number] | null): boolean
  /** 惹它：盯上玩家（僵尸猪灵还会喊同伴）。不会打人的动物、创造模式返回 false */
  provoke(): boolean
  /** 让它算了 */
  calm(): void
  /** 掉几点血；无敌时间里伤不到，返回 false */
  hurt(amount: number): boolean
  setVelocity(x: number, y: number, z: number): void
  /** 拿走，不掉东西 */
  remove(): void
}

/** v40：一条买卖：要什么、还要什么、给什么 */
export interface TradeInfo {
  want: ItemInfo
  and: ItemInfo | null
  give: ItemInfo
  uses: number
  maxUses: number
}
/** 不是宠物、不是村民的生物（v39、v40） */
export const NOT_PET = { leashedTo: null, setLeash: () => false, saddled: false, setSaddled: () => false, profession: null, level: null, trades: null, setProfession: () => false, reputation: () => null, tame: false, sitting: false, variant: null, stats: null, setTame: () => false, sit: () => false, setStats: () => false }

/** 一辆矿车（v25）、一条船（v38）：读到的都是现在的；车没了以后 removed 是 true，再推也没用 */
export interface CartHandle {
  readonly type: string
  readonly x: number
  readonly y: number
  readonly z: number
  readonly vx: number
  readonly vy: number
  readonly vz: number
  /** 谁坐在上面：'minecraft:player'、'minecraft:cow'……，空着是 null */
  readonly rider: string | null
  /** v38：上面坐着的所有人，第一个说了算 */
  readonly riders: string[]
  readonly removed: boolean
  /** 速度，格 / tick；铁轨上走不过 0.4 */
  setVelocity(x: number, y: number, z: number): void
  /** 把坐着的请下来 */
  eject(): void
}

/** v48：玩家坐着的 */
export interface RideHandle extends CartHandle {
  /** 坐在第几个位子上，0 是最前面 */
  readonly seat: number
  /** 是不是他在开：坐在船的后面、骑着没装鞍的马、坐矿车都不是 */
  readonly driving: boolean
}

export interface GameBridge {
  /** v28：玩家在哪个维度；去另一个（at 不写就在对应的坐标附近找地方站），去不了返回 false。这一 tick 跑完才走 */
  dimension(): Dimension
  changeDimension(to: Dimension, at?: { x: number; y: number; z: number }): boolean
  /** v47：开着哪几个维度；做 f 的时候世界是那一个，没开着返回 false */
  dimensions?(): Dimension[]
  within?(d: Dimension, f: () => void): boolean
  /** 状态编号；区块没加载是 null */
  getBlock(x: number, y: number, z: number): number | null
  /** 写一格并通知邻居（和玩家放方块一样）；区块没加载返回 false */
  setBlock(x: number, y: number, z: number, state: number): boolean
  /** 在方块中间掉一个物品（和挖方块掉东西一样） */
  dropItem(x: number, y: number, z: number, stack: ItemStack): void
  /** v18：在方块中间掉经验球 */
  dropXp(x: number, y: number, z: number, amount: number): void
  /** 放进背包，放不下的扔在玩家脚下 */
  give(stack: ItemStack): void
  message(text: string, where: 'chat' | 'actionbar'): void
  /** 坐在键盘前的人 */
  player(): PlayerHandle
  /** v42：每一个人，第一个是坐在键盘前的；叫一个来（名字不行、用过了就报错） */
  players?(): PlayerHandle[]
  addPlayer?(name: string, at: { x: number; y: number; z: number }, mode: 'creative' | 'survival'): PlayerHandle
  /** 加载着的区块（随机刻用） */
  chunks(): Iterable<Chunk>
  /** v47：人都在哪：随机刻只在他们周围。不写就是坐在键盘前的人 */
  around?(): readonly { x: number; z: number }[]
  getTime(): number
  setTime(t: number): void
  /** v17：游戏自己的随机刻（作物、草……，terrain/growth.ts）：哪些状态会、挑中了做什么。mod 登记的在它之后调 */
  vanillaTicking?: Uint8Array
  vanillaRandomTick?(x: number, y: number, z: number, state: number): void
  /** v20：天气；ticks 不给就按原版的范围随机 */
  getWeather(): WeatherKind
  setWeather(kind: WeatherKind, ticks?: number): void
  isRainingAt(x: number, y: number, z: number): boolean
  /** 劈一道闪电；被 mod 拦下来返回 false。visualOnly：只有样子，不伤人不点火 */
  strikeLightning(x: number, y: number, z: number, visualOnly: boolean): boolean
  /** 放一只生物；没有这种返回 false */
  summon(kind: string, x: number, y: number, z: number, opts?: { size?: number; carrying?: number }): boolean
  /** v51：马上来一个流浪商人，牵着两只羊驼；没地方站、不在主世界、被 mod 拦住返回 false */
  callTrader?(): boolean
  /** v37：响一声 */
  sound(id: string, x: number, y: number, z: number, volume: number, pitch: number, source: Source): void
  /** v26：在这里砸碎一瓶药水 */
  splash(x: number, y: number, z: number, potion: string, lingering: boolean): void
  /** v29：离 (x, z) 最近的结构（要算，所以是异步的）；这个维度没有返回 null */
  locate(x: number, z: number, id?: string): Promise<{ id: string; x: number; z: number } | null>
  /** v32：在这里造一座结构、放一块模板（要算，所以是异步的）；没有这个名字返回 null */
  place(kind: 'structure' | 'template', id: string, x: number, y: number, z: number, rot: Rot): Promise<{ blocks: number; skipped: number; mobs: number } | null>
  /** v29：这一格的刷怪笼；不是刷怪笼返回 null。setSpawner：改成刷这种，不行返回 false */
  spawner(x: number, y: number, z: number): { mob: string; delay: number } | null
  setSpawner(x: number, y: number, z: number, kind: string): boolean
  /** v41：这一格的信标（几层、选了什么）；不是信标返回 null。setBeacon：不用付钱直接换，不是信标返回 false */
  beacon?(x: number, y: number, z: number): { levels: number; primary: string | null; secondary: string | null } | null
  setBeacon?(x: number, y: number, z: number, primary: string | null, secondary: string | null): boolean
  /** v41：屏幕上面的血条；null 是拿掉 */
  bossBar?(id: string, bar: { text: string; progress: number; color: BarColor } | null): void
  /** v30：这一点周围的生物，近的在前；吐一颗火球（power 是 null 就是小的） */
  mobs(x: number, y: number, z: number, radius: number): MobHandle[]
  fireball(x: number, y: number, z: number, dir: { x: number; y: number; z: number }, power: number | null): void
  /** v21：炸一下；fire：炸完点火 */
  explode(x: number, y: number, z: number, power: number, fire: boolean): void
  /** v22：让这一格的方块往下掉；是空的、流体、没加载返回 false */
  fall(x: number, y: number, z: number): boolean
  /** v22：这一格的容器（大箱子是两半合起来的）；不是容器返回 null */
  container(x: number, y: number, z: number): Pick<ContainerView, 'size' | 'get' | 'set' | 'changed'> | null
  /** v23：这一格从周围收到多强的红石信号 */
  signalAt(x: number, y: number, z: number): number
  /** v23：这种方块的信号变了要告诉 ScriptHost.signal */
  listenSignal(block: number): void
  /** v25：这一点周围的矿车，近的在前；boats（v38）：要的是船 */
  carts(x: number, y: number, z: number, radius: number, boats?: boolean): CartHandle[]
  /** v22：往容器里塞，返回塞不下几个 */
  insert(x: number, y: number, z: number, stack: ItemStack): number
  /** 游戏规则（randomTickSpeed 以外的） */
  rules: Record<string, { type: 'boolean' | 'number'; get(): boolean | number; set(v: boolean | number): void }>
}

// ---------------------------------------------------------------- 脚本看到的

/** 一格方块：id 不带属性，state 是完整名字（原版存档的写法） */
export interface BlockInfo {
  id: string
  props: Record<string, string>
  state: string
}

export interface ItemInfo {
  id: string
  count: number
  /** v19：附魔（id → 等级）、铁砧改的名字，没有就没有这两项 */
  enchantments?: Record<string, number>
  name?: string
  /** v26：药水、药箭是哪种（"minecraft:swiftness"；水瓶是 "minecraft:water"） */
  potion?: string
  /** v33：盔甲上的纹饰 */
  trim?: { pattern: string; material: string }
  /** v36：潜影盒里的东西；烟花火箭几级 */
  contents?: (ItemInfo | null)[]
  flight?: number
}

interface Cancellable {
  readonly cancelled: boolean
  cancel(): void
}

export type Face = 'down' | 'up' | 'north' | 'south' | 'west' | 'east'

interface EventFields {
  useBlock: Cancellable & { x: number; y: number; z: number; face: Face; block: BlockInfo; item: ItemInfo | null }
  placeBlock: Cancellable & { x: number; y: number; z: number; block: BlockInfo; item: ItemInfo | null }
  breakBlock: Cancellable & { x: number; y: number; z: number; block: BlockInfo; item: ItemInfo | null }
  useItem: Cancellable & { item: ItemInfo | null }
  eat: { item: ItemInfo }
  attack: Cancellable & { target: { type: string; x: number; y: number; z: number; health: number }; item: ItemInfo | null; damage: number }
  tick: { tick: number }
  chat: Cancellable & { text: string }
  weather: { weather: WeatherKind }
  brew: { x: number; y: number; z: number; bottles: (ItemInfo | null)[] }
  /** v37：要响一声了。id（原版的省掉 minecraft:）、volume、pitch 能改；cancel 就不响。在这里面放的声音不会再触发它 */
  sound: Cancellable & { id: string; x: number; y: number; z: number; volume: number; pitch: number; source: Source }
  splash: Cancellable & { x: number; y: number; z: number; item: ItemInfo }
  /** v33：锻造台做好了一件；items 是用掉的模板、装备、材料（各一个） */
  smith: { x: number; y: number; z: number; items: (ItemInfo | null)[]; result: ItemInfo }
  /** v34：扔末影之眼：x、y、z 是它要往哪飞（能改），structure 是找到了哪种结构；cancel 就不扔 */
  enderEye: Cancellable & { x: number; y: number; z: number; structure: string }
  /** v34：十二只眼睛齐了，要开末地传送门：x、y、z 是正中间；cancel 就不开（眼睛还是放上去了） */
  endPortal: Cancellable & { x: number; y: number; z: number }
  /** v35：末影龙要换阶段了（holding、strafing、approach、landing、takeoff、flaming、scanning、attacking、charging、dying、hover）；cancel 就不换（dying 拦不住） */
  dragonPhase: Cancellable & { from: string; to: string; x: number; y: number; z: number; health: number }
  /** v35：战斗里的那条龙没了，要开门了：first 是不是第一次；egg、gateway 能改，cancel 就都不给（回去的门照开） */
  dragonDeath: Cancellable & { first: boolean; egg: boolean; gateway: boolean }
  /** v35：四个水晶摆好了，要复活末影龙；cancel 就不复活 */
  dragonRespawn: Cancellable & Record<never, never>
  /** v35：末影水晶挨了一下：blast 是被别的爆炸炸到的（只会没了，不再炸）；cancel 就没事 */
  crystal: Cancellable & { x: number; y: number; z: number; byPlayer: boolean; blast: boolean }
  /** v35：有东西走进折跃门：to 是那边的门，第一次走还不知道，是 null；cancel 就不走 */
  gateway: Cancellable & { x: number; y: number; z: number; to: { x: number; y: number; z: number } | null }
  /** v36：鞘翅要张开了；cancel 就张不开 */
  glide: Cancellable & { x: number; y: number; z: number }
  /** v51：拴绳：牵起来、松开、拴到栅栏上；(x, y, z) 是它在哪；cancel 就不做 */
  leash: Cancellable & { entity: string; action: 'tie' | 'untie' | 'knot'; x: number; y: number; z: number }
  /** v36：展示框：挂上去、放东西、转、打；item 是要放的、里面的；cancel 就不做 */
  itemFrame: Cancellable & { x: number; y: number; z: number; face: Face; action: 'place' | 'insert' | 'rotate' | 'hit'; item: ItemInfo | null }
  /** v27：自然刷出来的怪物（刷怪蛋、/summon 不算）；v29：刷怪笼刷的也算，spawner 是笼子的位置，不是笼子刷的就是 null */
  spawn: Cancellable & { entity: string; x: number; y: number; z: number; spawner: { x: number; y: number; z: number } | null }
  /** v30：(x, y, z) 是它在哪；by 是谁打的（'minecraft:player'……），发射器射的箭是 null */
  barter: Cancellable & { x: number; y: number; z: number; items: ItemInfo[] }
  convert: Cancellable & { from: string; to: string; x: number; y: number; z: number }
  deflect: Cancellable & { x: number; y: number; z: number; by: string | null }
  teleport: Cancellable & { entity: string; from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number } }
  /** v28：(x, y, z) 是最小的角；axis 是门朝哪个方向摆 */
  portal: Cancellable & { x: number; y: number; z: number; axis: 'x' | 'z'; width: number; height: number }
  dimension: Cancellable & { entity: string; from: Dimension; to: Dimension }
  useCart: Cancellable & { cart: { type: string; x: number; y: number; z: number }; item: ItemInfo | null }
  /** v38：船要捎上一只生物 */
  board: Cancellable & { vehicle: { type: string; x: number; y: number; z: number }; entity: string }
  /** v39：马、狼、猫要认主了（喂了骨头、骑到它服）；cancel 就不认 */
  tame: Cancellable & { entity: string; x: number; y: number; z: number }
  /** v39：要骑上马了；tame：驯服了没有 */
  mount: Cancellable & { entity: string; x: number; y: number; z: number; tame: boolean }
  /** v48：按了潜行，要从船、车、马上下来了；cancel 就下不来 */
  dismount: Cancellable & { vehicle: { type: string; x: number; y: number; z: number } }
  /** v40：要和村民做买卖了；cancel 就不开张 */
  tradeOpen: Cancellable & { entity: string; profession: string; level: number | null; x: number; y: number; z: number }
  /** v40：做成了一笔：付了什么、得了什么 */
  trade: { entity: string; profession: string; level: number | null; x: number; y: number; z: number; paid: ItemInfo[]; got: ItemInfo }
  /** v40：一个村民找到了工作 */
  /** v41：要叫出凋灵了；信标要给效果了（一次一个玩家），effects 能改、能清空 */
  witherSummon: Cancellable & { x: number; y: number; z: number }
  beacon: Cancellable & { x: number; y: number; z: number; levels: number; effects: { id: string; amplifier: number; seconds: number }[] }
  /** v42：有人来了、走了；死了（message 是死亡信息）。e.player 是他 */
  join: { name: string }
  leave: { name: string }
  death: { name: string; message: string; x: number; y: number; z: number }
  /** v45：要翻开一个界面了：screen 是哪种（inventory、chest、trade……），x、y、z 是那个方块，没有方块的是玩家自己；cancel 就不开。合上了 */
  openScreen: Cancellable & { screen: string; x: number; y: number; z: number }
  closeScreen: { screen: string }
  hire: { entity: string; profession: string; x: number; y: number; z: number }
  /** v38：举着的盾要挡住一下：damage 是多少伤害、type 是哪种、attacker 是谁；cancel 就是没挡住 */
  shield: Cancellable & { damage: number; type: string; attacker: string | null }
  /** v38：三叉戟要扔出去、或者要把人推出去（riptide）了 */
  trident: Cancellable & { item: ItemInfo | null; riptide: boolean }
  lightning: Cancellable & { x: number; y: number; z: number }
  dispense: Cancellable & { x: number; y: number; z: number; face: Face; block: BlockInfo; item: ItemInfo; consume: number }
  piston: Cancellable & { x: number; y: number; z: number; face: Face; extending: boolean; blocks: (BlockInfo & { x: number; y: number; z: number })[] }
  fish: Cancellable & { x: number; y: number; z: number; items: ItemInfo[]; rod: ItemInfo; openWater: boolean }
}
export type EventName = keyof EventFields
/** v36：每个事件都带着 player：是谁做的；不是玩家做的是 null */
export type ScriptEvents = { [K in EventName]: EventFields[K] & { player: ScriptPlayer | null } }
/** 事件里除了 cancel 以外的字段（游戏这边传进来的） */
type Payload<K extends EventName> = Omit<EventFields[K], 'cancelled' | 'cancel'> & { player?: boolean }

/** 只有玩家会做的 */
const BY_PLAYER = new Set<EventName>(['join', 'leave', 'death', 'openScreen', 'closeScreen', 'useBlock', 'placeBlock', 'breakBlock', 'useItem', 'eat', 'attack', 'chat', 'fish', 'useCart', 'smith', 'enderEye', 'endPortal', 'shield', 'trident', 'tame', 'mount', 'dismount', 'leash', 'tradeOpen', 'trade', 'witherSummon', 'beacon'])
/** 是不是玩家做的：游戏这边说了算；没说的看是哪种事件、写的是谁 */
function byPlayer(name: EventName, p: { player?: boolean; entity?: string; by?: string | null; byPlayer?: boolean }): boolean {
  return p.player ?? (BY_PLAYER.has(name) || p.byPlayer === true || p.entity === 'minecraft:player' || p.by === 'minecraft:player')
}

export interface CommandContext {
  reply(text: string): void
}
type CommandFn = (args: string[], ctx: CommandContext) => string | void | Promise<string | void>
interface Command {
  name: string
  mod: string | null
  usage: string
  description: string
  fn: CommandFn
}

const EVENTS: EventName[] = ['join', 'leave', 'death', 'openScreen', 'closeScreen', 'witherSummon', 'beacon', 'sound', 'useBlock', 'placeBlock', 'breakBlock', 'useItem', 'eat', 'attack', 'tick', 'chat', 'weather', 'lightning', 'fish', 'dispense', 'piston', 'useCart', 'board', 'shield', 'trident', 'tame', 'mount', 'dismount', 'leash', 'tradeOpen', 'trade', 'hire', 'brew', 'splash', 'smith', 'enderEye', 'endPortal', 'spawn', 'teleport', 'portal', 'dimension', 'convert', 'deflect', 'barter', 'dragonPhase', 'dragonDeath', 'dragonRespawn', 'crystal', 'gateway', 'glide', 'itemFrame']

// ---------------------------------------------------------------- 工具

export function blockInfo(s: number): BlockInfo {
  const state = fullStateName(s)
  const i = state.indexOf('[')
  const props: Record<string, string> = {}
  if (i >= 0)
    for (const kv of state.slice(i + 1, -1).split(',')) {
      const [k, v] = kv.split('=')
      props[k] = v
    }
  return { id: NAME_BY_BLOCK[BLOCK_OF[s]], props, state }
}

/** 脚本改过 items 就按改过的；没动过的保留磨损、附魔（v21 钓鱼，v31 和猪灵换东西） */
export function stacksFromScript(items: ItemInfo[], was: ItemStack[]): ItemStack[] {
  return items
    .filter((i) => isItem(i.id))
    .map((i) => was.find((st) => st.item === i.id && st.count === i.count) ?? { item: i.id, count: Math.max(1, Math.min(Math.floor(i.count), maxStack(i.id))), ...(i.potion && { potion: i.potion }) })
}

export function itemInfo(st: ItemStack | null): ItemInfo | null {
  if (!st) return null
  const out: ItemInfo = { id: st.item, count: st.count }
  if (st.ench) out.enchantments = { ...st.ench }
  if (st.name) out.name = st.name
  if (isPotionItem(st.item)) out.potion = st.potion ?? (st.item === 'minecraft:tipped_arrow' ? undefined : 'minecraft:water')
  if (st.trim) out.trim = { ...st.trim }
  if (st.contents) out.contents = st.contents.map(itemInfo)
  if (st.item === 'minecraft:firework_rocket') out.flight = st.flight ?? 1
  return out
}

/** 给手上的东西附魔（v19，原版 EnchantCommand 的规则）：能附、不冲突、不超过最高等级；做不到就抛错。返回附魔的名字 */
function enchantHeld(p: PlayerHandle, id: string, level: number): string {
  const e = ENCHANTMENTS.get(withNs(id))
  if (!e) throw new Error(`没有这种附魔：${withNs(id)}`)
  const st = p.held
  if (!st) throw new Error('手上没有东西')
  if (level < 1 || level > e.maxLevel) throw new Error(`${e.name}最高 ${e.maxLevel} 级`)
  if (st.item !== ENCHANTED_BOOK && !e.supported.has(st.item)) throw new Error(`${e.name}不能附在这个上面`)
  const have = enchantsOf(st)
  const clash = Object.keys(have).map((k) => ENCHANTMENTS.get(k)).find((o) => o && o !== e && !compatible(e, o))
  if (clash) throw new Error(`${e.name}和${clash.name}不能一起`)
  p.setHeld(setEnchants(st, { ...have, [e.id]: level }))
  return enchantName(e.id, level)
}
/** 不写命名空间就是 minecraft: */
/** v32：原版 /place template 的四种写法，或者 0–3（顺时针转几个 90°）、角度 */
const ROTATIONS: Record<string, Rot> = { none: 0, clockwise_90: 1, 180: 2, counterclockwise_90: 3, 0: 0, 1: 1, 2: 2, 3: 3, 90: 1, 270: 3 }
const rotation = (v: string | number): Rot => {
  const r = ROTATIONS[String(v)]
  if (r === undefined) throw new Error(`旋转只能是 none、clockwise_90、180、counterclockwise_90：${v}`)
  return r
}
const withNs = (id: string) => (id.includes(':') ? id : `minecraft:${id}`)

/** 方块名（可以带属性）+ 额外的属性 → 状态；不认识就抛错 */
function stateFrom(block: string, props?: Record<string, string | number | boolean>): number {
  const name = withNs(String(block))
  let full = name
  if (props && Object.keys(props).length) {
    const i = name.indexOf('[')
    const base = i < 0 ? name : name.slice(0, i)
    const merged: Record<string, string> = i < 0 ? {} : Object.fromEntries(name.slice(i + 1, -1).split(',').map((kv) => kv.split('=') as [string, string]))
    for (const [k, v] of Object.entries(props)) merged[k] = String(v)
    full = `${base}[${Object.entries(merged).map(([k, v]) => `${k}=${v}`).join(',')}]`
  }
  const s = parseState(full)
  if (s === undefined) throw new Error(`不认识的方块：${name}`)
  return s
}

/**
 * 物品的写法 → 一个（v26）。药水照原版的写法带上种类：
 *   potion[potion_contents=swiftness]、potion[potion_contents="minecraft:swiftness"]、potion[potion_contents={potion:"swiftness"}]
 * v33：盔甲带上纹饰：diamond_chestplate[trim={pattern:rib,material:gold}]
 */
export function parseItem(text: string): ItemStack {
  const m = /^([^[\]]+)(?:\[(.*)\])?$/.exec(String(text))
  const id = withNs(m?.[1] ?? String(text))
  if (!isItem(id)) throw new Error(`没有这个物品：${id}`)
  if (m?.[2] === undefined) return { item: id, count: 1 }
  // v33：镶了纹饰的盔甲
  const t = /^(?:minecraft:)?trim=\{(.*)\}$/.exec(m[2])
  if (t) {
    const part = (k: string) => new RegExp(`(?:^|,)\\s*"?${k}"?\\s*:\\s*["']?([a-z0-9_.:/-]+)["']?\\s*(?=,|$)`).exec(t[1])?.[1]
    const [pattern, material] = [part('pattern'), part('material')]
    const trim = pattern && material ? parseTrim(pattern, material) : null
    if (!trim) throw new Error(`看不懂 [${m[2]}]：写成 [trim={pattern:rib,material:gold}]，样式和材料都要有`)
    if (!ITEM_TAGS['minecraft:trimmable_armor'].includes(id)) throw new Error(`${id} 镶不了纹饰`)
    return { item: id, count: 1, trim }
  }
  const p = /^(?:minecraft:)?potion_contents=(?:\{potion:)?["']?([a-z0-9_.:/-]+)["']?\}?$/.exec(m[2])
  if (!p || !isPotionItem(id)) throw new Error(`看不懂 [${m[2]}]：现在只认药水、药箭的 [potion_contents=swiftness]，盔甲的 [trim={pattern:rib,material:gold}]`)
  return potionStack(id, potionId(p[1]))
}

function potionId(name: string): string {
  const id = withNs(String(name))
  if (!POTIONS.has(id)) throw new Error(`没有这种药水：${id}`)
  return id
}

/** 史莱姆多大：1..127，自然的是 1、2、4 */
function slimeSize(v: unknown): number {
  const n = Math.floor(num(v, '大小'))
  if (n < 1 || n > 127) throw new Error(`史莱姆的大小是 1 到 127：${n}`)
  return n
}

/** 效果的 id：speed、minecraft:speed 都行 */
function effectId(name: unknown): string {
  const id = String(name).replace(/^minecraft:/, '')
  if (!isEffect(id)) throw new Error(`没有这种效果：${String(name)}`)
  return id
}

/** 物品名 + 个数 → 一组（不超过一组的上限） */
function stackFrom(item: string, count: unknown): ItemStack {
  const st = parseItem(item)
  const id = st.item
  const n = Math.floor(num(count, '数量'))
  if (n < 1 || n > maxStack(id)) throw new Error(`${id} 一格能放 1 到 ${maxStack(id)} 个：${n}`)
  return { ...st, count: n }
}

const num = (v: unknown, what: string): number => {
  const n = Number(v)
  if (!Number.isFinite(n)) throw new Error(`${what}要是数字：${String(v)}`)
  return n
}

/** 检查过再响：名字省掉 minecraft:，音量不超过 10000（打雷那么远），音高 0.5 到 2 */
function noise(g: GameBridge, id: string, x: number, y: number, z: number, volume: unknown, pitch: unknown, source: unknown): void {
  if (!/^([a-z0-9_.-]+:)?[a-z0-9_./-]+$/.test(id)) throw new Error(`声音的名字不对：${id}`)
  if (!SOURCES.includes(source as Source)) throw new Error(`声音的类别只有 ${SOURCES.join('、')}：${String(source)}`)
  const [v, p] = [num(volume, '音量'), num(pitch, '音高')]
  g.sound(id.replace(/^minecraft:/, ''), x, y, z, Math.min(Math.max(v, 0), 10000), Math.min(Math.max(p, 0.5), 2), source as Source)
}

// ---------------------------------------------------------------- 脚本宿主

interface Handler {
  mod: string
  fn: (e: never) => void
}

export class ScriptHost {
  readonly ticker = new RandomTicker()
  private handlers = new Map<EventName, Handler[]>(EVENTS.map((e) => [e, []]))
  /** 方块编号 → 随机刻处理 */
  private random = new Map<number, Handler[]>()
  /** 方块编号 → 信号变了做什么（v23） */
  private signals = new Map<number, Handler[]>()
  /** 状态 → 会不会随机刻（给 RandomTicker） */
  private ticking = new Uint8Array(STATE_COUNT)
  private commands = new Map<string, Command>()
  /** 每个 mod 每个地方只在聊天栏报一次错 */
  private reported = new Set<string>()
  private ticks = 0
  /** 脚本出错时（mod id、出错的地方、信息）：game.ts 记到 mod 列表里 */
  onError: ((mod: string, where: string, message: string) => void) | null = null

  /** 脚本看到的玩家 */
  private readonly player: ScriptPlayer
  /** v42：从这里发出去的事件是谁做的；null 是坐在键盘前的 */
  private readonly actor: ScriptPlayer | null = null

  constructor(private game: GameBridge) {
    this.player = playerApi(game, () => game.player())
    this.builtins()
    this.rebuildTicking()
  }

  /** 有没有登记任何东西（没有 mod 脚本时游戏这边可以跳过） */
  get active(): boolean {
    return this.random.size > 0 || this.signals.size > 0 || EVENTS.some((e) => this.handlers.get(e)!.length > 0) || [...this.commands.values()].some((c) => c.mod)
  }

  // ---------------------------------------------------------------- 好几个人（v42）

  private readonly apis = new WeakMap<PlayerHandle, ScriptPlayer>()
  private readonly acting = new WeakMap<PlayerHandle, ScriptHost>()
  /** 脚本看到的这个人；坐在键盘前的就是 mc.player */
  private apiOf(p: PlayerHandle): ScriptPlayer {
    if (p === this.game.player()) return this.player
    let a = this.apis.get(p)
    if (!a) this.apis.set(p, (a = playerApi(this.game, () => p)))
    return a
  }
  /** 脚本手里的这个人是谁 */
  private handleOf(a: ScriptPlayer): PlayerHandle | null {
    if (a === this.player) return this.game.player()
    return this.game.players?.().find((p) => this.apis.get(p) === a) ?? null
  }
  /** 这个人做的事从这里发：和自己是同一份登记，只是事件里的 e.player 是他 */
  as(p: PlayerHandle): ScriptHost {
    if (p === this.game.player()) return this
    let h = this.acting.get(p)
    if (!h) this.acting.set(p, (h = Object.create(this, { actor: { value: this.apiOf(p) } }) as ScriptHost))
    return h
  }

  // ---------------------------------------------------------------- 加载

  /** 按顺序运行每个 mod 的脚本（mods() 的顺序 = 按 id 排序）。返回运行成功的 mod id */
  load(mods: readonly ModPackage[]): string[] {
    const ok: string[] = []
    for (const m of mods) {
      if (m.script === undefined) continue
      const id = m.manifest.id
      try {
        // "use strict" 放在同一行，报错的行号和文件对得上；sourceURL 让浏览器的报错和调试器里显示 mods/<id>/main.js
        const fn = new Function('mc', `"use strict";${m.script}\n//# sourceURL=mods/${id}/${m.manifest.script}`)
        fn(this.api(m))
        ok.push(id)
      } catch (e) {
        this.unregister(id) // 跑到一半出错：已经登记的都去掉，免得只生效一半
        this.report(id, '加载', e)
      }
    }
    return ok
  }

  private unregister(mod: string): void {
    for (const list of this.handlers.values()) list.splice(0, list.length, ...list.filter((h) => h.mod !== mod))
    for (const [b, list] of this.signals) this.signals.set(b, list.filter((h) => h.mod !== mod))
    for (const [b, list] of this.random) {
      const rest = list.filter((h) => h.mod !== mod)
      if (rest.length) this.random.set(b, rest)
      else this.random.delete(b)
    }
    this.rebuildTicking()
    for (const [k, c] of this.commands) if (c.mod === mod) this.commands.delete(k)
  }

  private rebuildTicking(): void {
    this.ticking.fill(0)
    const vanilla = this.game.vanillaTicking
    if (vanilla) this.ticking.set(vanilla)
    for (let s = 0; s < STATE_COUNT; s++) if (this.random.has(BLOCK_OF[s])) this.ticking[s] = 1
  }

  private report(mod: string, where: string, e: unknown): void {
    const message = e instanceof Error ? e.message : String(e)
    console.error(`[${mod}] 脚本出错（${where}）`, e)
    const key = `${mod}|${where}`
    if (this.reported.has(key)) return
    this.reported.add(key)
    this.game.message(`[${mod}] 脚本出错（${where}）：${message}`, 'chat')
    this.onError?.(mod, where, message)
  }

  // ---------------------------------------------------------------- 事件（游戏这边调）

  /**
   * 发一个事件，按 mod 的加载顺序调每个处理函数。返回事件对象：看 cancelled、或者被改过的字段（attack 的 damage）。
   * 一个处理函数 cancel 以后，后面的照样会被调，它们能看到 cancelled（Forge 默认不再通知后面的，要 receiveCanceled；我们图简单都调）
   */
  emit<K extends EventName>(name: K, payload: Payload<K>): ScriptEvents[K] {
    let cancelled = false
    // 不能用 Object.assign：它会把 getter 读一次、存成固定的 false
    const e = Object.defineProperties(Object.assign(payload, { player: byPlayer(name, payload) ? (this.actor ?? this.player) : null }), {
      cancelled: { get: () => cancelled, enumerable: true },
      cancel: { value: () => void (cancelled = true) }
    }) as unknown as ScriptEvents[K]
    for (const h of this.handlers.get(name)!) {
      try {
        ;(h.fn as (e: ScriptEvents[K]) => void)(e)
      } catch (err) {
        this.report(h.mod, name, err)
      }
    }
    return e
  }

  /** 有没有人听这个事件（没有的话游戏这边不用准备事件对象） */
  listens(name: EventName): boolean {
    return this.handlers.get(name)!.length > 0
  }

  /** 每个游戏 tick：tick 事件，然后随机刻 */
  /** 每个开着的世界每 tick 一次；first：这一轮的第一个（tick 事件只发一次） */
  tick(first = true): void {
    if (first) this.ticks++
    if (first && this.listens('tick')) this.emit('tick', { tick: this.ticks })
    if (this.random.size === 0 && !this.game.vanillaRandomTick) return
    this.ticker.tick(this.game.chunks(), this.game.around?.() ?? [this.game.player()], this.ticking, (x, y, z, s) => {
      if (this.game.vanillaTicking?.[s]) this.game.vanillaRandomTick?.(x, y, z, s)
      for (const h of this.random.get(BLOCK_OF[s]) ?? []) {
        try {
          ;(h.fn as (e: { x: number; y: number; z: number; block: BlockInfo }) => void)({ x, y, z, block: blockInfo(s) })
        } catch (err) {
          this.report(h.mod, `随机刻 ${NAME_BY_BLOCK[BLOCK_OF[s]]}`, err)
        }
      }
    })
  }

  /** 登记过 onSignal 的方块收到的信号变了（v23） */
  signal(x: number, y: number, z: number, s: number, power: number): void {
    for (const h of this.signals.get(BLOCK_OF[s]) ?? []) {
      try {
        ;(h.fn as (e: { x: number; y: number; z: number; block: BlockInfo; power: number }) => void)({ x, y, z, block: blockInfo(s), power })
      } catch (err) {
        this.report(h.mod, `信号 ${NAME_BY_BLOCK[BLOCK_OF[s]]}`, err)
      }
    }
  }

  // ---------------------------------------------------------------- 聊天栏、命令

  /** 聊天栏里按回车：/ 开头是命令，别的是说话。返回要显示在聊天栏里的行 */
  input(text: string): string[] {
    const t = text.trim()
    if (!t) return []
    if (!t.startsWith('/')) {
      const e = this.emit('chat', { text: t })
      return e.cancelled ? [] : [`<${this.game.player().name ?? '玩家'}> ${t}`]
    }
    return this.runCommand(t.slice(1))
  }

  runCommand(line: string): string[] {
    const [name, ...args] = line.trim().split(/\s+/)
    const c = this.commands.get(name)
    if (!c) return [`未知的命令：/${name}（输入 /help 看有哪些）`]
    const out: string[] = []
    try {
      const r = c.fn(args, { reply: (t) => out.push(String(t)) })
      if (r instanceof Promise)
        r.then(
          (t) => t !== undefined && t !== null && this.game.message(String(t), 'chat'),
          (e) => (c.mod ? this.report(c.mod, `/${c.name}`, e) : this.game.message((e as Error).message, 'chat'))
        )
      else if (r !== undefined && r !== null) out.push(String(r))
    } catch (e) {
      // 内置命令的错（参数不对）直接显示；mod 命令的错也报一次到 mod 列表
      if (c.mod) this.report(c.mod, `/${c.name}`, e)
      else out.push((e as Error).message)
    }
    return out
  }

  /** 命令名（补全、帮助用）：有短名字的用短名字 */
  commandList(): Command[] {
    const seen = new Set<Command>()
    const list: Command[] = []
    for (const c of this.commands.values()) if (!seen.has(c)) seen.add(c), list.push(c)
    return list
  }

  private addCommand(mod: string | null, name: string, fn: CommandFn, opts: { usage?: string; description?: string } = {}): void {
    if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`命令名只能用小写字母、数字、下划线：${name}`)
    const c: Command = { name, mod, usage: opts.usage ?? '', description: opts.description ?? '', fn }
    // mod 的命令总能用 /<mod>:<名字>；短名字 /<名字> 先到先得（内置的最先）
    if (mod) this.commands.set(`${mod}:${name}`, c)
    if (!this.commands.has(name)) this.commands.set(name, c)
  }

  private builtins(): void {
    const g = this.game
    this.addCommand(null, 'help', () => this.commandList().map((c) => `/${this.commands.get(c.name) === c ? c.name : `${c.mod}:${c.name}`}${c.usage ? ' ' + c.usage : ''}${c.description ? ' —— ' + c.description : ''}`).join('\n'), { description: '列出命令' })
    this.addCommand(
      null,
      'give',
      (args) => {
        if (!args[0]) throw new Error('用法：/give <物品> [数量]，药水写成 /give potion[potion_contents=swiftness]，纹饰写成 /give iron_helmet[trim={pattern:rib,material:gold}]')
        const st = parseItem(args[0])
        const count = args[1] === undefined ? 1 : Math.floor(num(args[1], '数量'))
        if (count < 1) throw new Error('数量要大于 0')
        giveMany(g, st, count)
        return `给了 ${count} 个 ${st.item}${st.potion ? `（${st.potion}）` : st.trim ? `（${trimLines(st.trim).map((l) => l.text).join('，')}）` : ''}`
      },
      { usage: '<物品> [数量]', description: '给自己物品' }
    )
    this.addCommand(
      null,
      'tp',
      (args) => {
        if (args.length !== 3) throw new Error('用法：/tp <x> <y> <z>（~ 是现在的位置，~5 是往正方向 5 格）')
        const p = g.player()
        const [x, y, z] = coords(args, p)
        p.teleport(x, y, z)
        return `传送到 ${x.toFixed(1)} ${y.toFixed(1)} ${z.toFixed(1)}`
      },
      { usage: '<x> <y> <z>', description: '传送' }
    )
    this.addCommand(null, 'player', (args) => playerCommand(g, args, { coords, parseItem, giveMany }), { usage: PLAYER_USAGE, description: '叫别的人来、告诉他做什么' }) // v42
    // v28：原版要写成 /execute in minecraft:the_nether run tp @s …，这里直接给个短的
    this.addCommand(
      null,
      'dimension',
      (args) => {
        const p = g.player()
        if (!args.length) return `现在在${DIMENSION_NAMES[g.dimension()]}（${g.dimension()}）`
        const to = parseDimension(args[0])
        if (!to || (args.length !== 1 && args.length !== 4)) throw new Error('用法：/dimension <overworld|nether|end> [x y z]，不写坐标就去对应的地方')
        if (to === (p.dimension ?? g.dimension())) throw new Error(`已经在${DIMENSION_NAMES[to]}了`)
        const at = args.length === 4 ? coords(args.slice(1), p) : null
        if (!g.changeDimension(to, at ? { x: at[0], y: at[1], z: at[2] } : undefined)) throw new Error('现在去不了')
        return `去${DIMENSION_NAMES[to]}`
      },
      { usage: '[overworld|nether|end] [x y z]', description: '去另一个维度' }
    )
    // v37：原版 /playsound <声音> <类别> <玩家> [坐标] [音量] [音高]，省掉类别和玩家
    this.addCommand(
      null,
      'playsound',
      (args) => {
        if (!args[0] || ![1, 4, 5, 6].includes(args.length)) throw new Error('用法：/playsound <声音> [x y z] [音量] [音高]，比如 /playsound entity.cow.ambient')
        const p = g.player()
        const [x, y, z] = args.length > 1 ? coords(args.slice(1, 4), p) : [p.x, p.y, p.z]
        noise(g, args[0], x, y, z, args[4] ?? 1, args[5] ?? 1, 'blocks')
        return `放了 ${args[0]}`
      },
      { usage: '<声音> [x y z] [音量] [音高]', description: '放一个声音' }
    )
    // v19：原版 /enchant <玩家> <附魔> [等级]，省掉玩家
    this.addCommand(
      null,
      'enchant',
      (args) => {
        if (!args[0]) throw new Error('用法：/enchant <附魔> [等级]，比如 /enchant sharpness 5')
        return `附上了 ${enchantHeld(g.player(), args[0], args[1] === undefined ? 1 : Math.floor(num(args[1], '等级')))}`
      },
      { usage: '<附魔> [等级]', description: '给手上的东西附魔' }
    )
    // v26：原版 /effect give <玩家> <效果> [秒数|infinite] [等级]、/effect clear <玩家> [效果]，省掉玩家（写了 @s 也行）
    this.addCommand(
      null,
      'effect',
      (all) => {
        const args = all.filter((a) => !/^@[sp]$/.test(a))
        const p = g.player()
        if (args[0] === 'clear') {
          if (!p.removeEffect(args[1] === undefined ? null : effectId(args[1]))) throw new Error('身上没有这个效果')
          return args[1] === undefined ? '清掉了所有效果' : `清掉了${effectName(effectId(args[1]), 0)}`
        }
        if (args[0] !== 'give' || !args[1]) throw new Error('用法：/effect give <效果> [秒数|infinite] [等级，0 是 I 级]，/effect clear [效果]')
        const id = effectId(args[1])
        const ticks = args[2] === 'infinite' ? -1 : args[2] === undefined ? 600 : Math.floor(num(args[2], '秒数')) * 20
        const amp = args[3] === undefined ? 0 : Math.floor(num(args[3], '等级'))
        if (ticks !== -1 && (ticks < 20 || ticks > 2e7)) throw new Error('秒数要在 1 到 1000000 之间')
        if (amp < 0 || amp > 255) throw new Error('等级要在 0 到 255 之间')
        if (!p.addEffect(id, amp, ticks)) throw new Error('没加上：身上已经有更强的了')
        return isInstant(id) ? `用了${effectName(id, amp)}` : `加上了${effectName(id, amp)}（${effectTime(ticks)}）`
      },
      { usage: 'give <效果> [秒数|infinite] [等级] | clear [效果]', description: '加、去掉药水效果' }
    )
    // v18：原版 /experience add <玩家> <数量> [points|levels]，这里只有自己一个人，省掉玩家
    this.addCommand(
      null,
      'xp',
      (args) => {
        const p = g.player()
        if (args[0] === 'query') return `${p.level} 级，一共 ${p.totalXp} 点经验`
        const [n, unit = 'points'] = args[0] === 'add' ? args.slice(1) : args
        if (n === undefined || !/^(points|levels)$/.test(unit)) throw new Error('用法：/xp <数量> [points|levels]，/xp query')
        const k = Math.floor(num(n, '数量'))
        if (unit === 'levels') p.giveLevels(k)
        else p.giveXp(k)
        return `给了 ${k} ${unit === 'levels' ? '级' : '点经验'}`
      },
      { usage: '<数量> [points|levels] | query', description: '加经验' }
    )
    // 原版 TimeCommand：day 1000、noon 6000、night 13000、midnight 18000
    const NAMED: Record<string, number> = { day: 1000, noon: 6000, night: 13000, midnight: 18000 }
    this.addCommand(
      null,
      'time',
      (args) => {
        if (args[0] === 'query') return `现在是第 ${g.getTime()} tick（一天里的 ${g.getTime() % 24000}）`
        if (args[0] !== 'set' || !args[1]) throw new Error('用法：/time set <day|noon|night|midnight|数字>，/time query')
        const t = NAMED[args[1]] ?? Math.floor(num(args[1], '时间'))
        g.setTime(t)
        return `时间设成了 ${t}`
      },
      { usage: 'set <day|night|数字> | query', description: '改时间' }
    )
    this.addCommand(
      null,
      'gamerule',
      (args) => {
        if (args[0] !== 'randomTickSpeed') {
          // v20：别的规则由游戏那边给
          const r = Object.hasOwn(g.rules, args[0] ?? '') ? g.rules[args[0]] : undefined
          if (!r) throw new Error(`有这些规则：randomTickSpeed、${Object.keys(g.rules).join('、')}`)
          if (args[1] === undefined) return `${args[0]} = ${r.get()}`
          if (r.type === 'boolean' && !/^(true|false)$/.test(args[1])) throw new Error('要写 true 或 false')
          r.set(r.type === 'boolean' ? args[1] === 'true' : Math.floor(num(args[1], '规则的值')))
          return `${args[0]} 设成了 ${r.get()}`
        }
        if (args[1] === undefined) return `randomTickSpeed = ${this.ticker.speed}`
        const n = Math.floor(num(args[1], '随机刻速度'))
        if (n < 0) throw new Error('随机刻速度不能小于 0')
        this.ticker.speed = n
        return `randomTickSpeed 设成了 ${n}`
      },
      { usage: '<规则> [值]', description: '游戏规则' }
    )
    // v20：原版 /weather clear|rain|thunder [时长]。时长不写单位是 tick，也能写 30s、2d
    this.addCommand(
      null,
      'weather',
      (args) => {
        if (!isWeather(args[0])) throw new Error('用法：/weather <clear|rain|thunder> [时长]，比如 /weather rain 300s')
        g.setWeather(args[0], args[1] === undefined ? undefined : duration(args[1]))
        return { clear: '天气设成了晴天', rain: '天气设成了下雨', thunder: '天气设成了雷暴' }[args[0]]
      },
      { usage: '<clear|rain|thunder> [时长]', description: '改天气' }
    )
    // v29：原版 /locate structure <结构>
    this.addCommand(
      null,
      'locate',
      async (args) => {
        const name = args[0] === 'structure' ? args[1] : args[0]
        if (!name) throw new Error('用法：/locate structure <结构>，比如 #village、stronghold、end_city、fortress、bastion_remnant')
        const id = /^#?(minecraft:)?village$/.test(name) ? '#minecraft:village' : withNs(name)
        const p = g.player()
        const r = await g.locate(p.x, p.z, id)
        if (!r) return `这个维度附近没有 ${id}（主世界有村庄 #village、要塞 stronghold；末地外面的岛上有末地城 end_city；下界有下界要塞 fortress；堡垒遗迹 bastion_remnant 要有原版数据，公开版里是哨站 demo:outpost）`
        return `最近的 ${id.startsWith('#') ? r.id : id} 在 [${r.x}, ~, ${r.z}]，${Math.round(Math.hypot(r.x - p.x, r.z - p.z))} 格外`
      },
      { usage: 'structure <结构>', description: '找最近的结构' }
    )
    // v32：原版 /place structure|template
    this.addCommand(
      null,
      'place',
      async (args) => {
        const [kind, name] = args
        if ((kind !== 'structure' && kind !== 'template') || !name || ![2, 5, 6].includes(args.length)) throw new Error('用法：/place <structure|template> <名字> [x y z] [none|clockwise_90|180|counterclockwise_90]')
        const p = g.player()
        const [x, y, z] = (args.length > 2 ? coords(args.slice(2, 5), p) : [p.x, p.y, p.z]).map(Math.floor)
        const id = withNs(name)
        const r = await g.place(kind, id, x, y, z, rotation(args[5] ?? 'none'))
        if (!r) throw new Error(`没有这个${kind === 'template' ? '结构模板' : '结构，或者它的零件不全'}：${id}`)
        return `放好了 ${id}：${r.blocks} 格、${r.mobs} 只生物${r.skipped ? `（有 ${r.skipped} 格在没加载的区块里，没放）` : ''}`
      },
      { usage: '<structure|template> <名字> [x y z] [旋转]', description: '在这里造一座结构、放一块结构模板' }
    )
    // v20：原版 /summon，能放我们做了的生物，和闪电
    this.addCommand(
      null,
      'summon',
      (args) => {
        const kind = (args[0] ?? '').replace('minecraft:', '')
        if (!kind || ![1, 4, 5].includes(args.length)) throw new Error('用法：/summon <生物|矿车|tnt|end_crystal|lightning_bolt> [x y z] [史莱姆、岩浆怪多大|末影人拿着的方块]')
        const p = g.player()
        const more = args.length < 5 ? {} : kind === 'slime' || kind === 'magma_cube' ? { size: slimeSize(args[4]) } : kind === 'enderman' ? { carrying: stateFrom(args[4]) } : null
        if (!more) throw new Error(`${kind} 后面没有别的可写`)
        const [x, y, z] = args.length >= 4 ? coords(args.slice(1, 4), p) : [p.x, p.y, p.z]
        if (kind === 'lightning_bolt') return g.strikeLightning(x, y, z, false) ? '劈了一道闪电' : '闪电被拦住了'
        if (!g.summon(kind, x, y, z, more)) throw new Error(`没有这种生物：${args[0]}`)
        return kind === 'tnt' ? '放了一个点着的 TNT' : kind === 'end_crystal' ? '放了一个末影水晶' : kind === 'ender_dragon' ? '放了一条末影龙' : kind === 'firework_rocket' ? '放了一个烟花火箭' : `放了一只 ${kind}`
      },
      { usage: '<生物|tnt|end_crystal|lightning_bolt> [x y z] [史莱姆、岩浆怪多大|末影人拿着的方块]', description: '放生物、点着的 TNT，劈闪电' }
    )
  }

  // ---------------------------------------------------------------- 给脚本的 mc 对象

  private api(m: ModPackage) {
    const mod = m.manifest.id
    const g = this.game
    const host = this
    const world = {
      getBlock(x: number, y: number, z: number): BlockInfo | null {
        const s = g.getBlock(Math.floor(x), Math.floor(y), Math.floor(z))
        return s === null ? null : blockInfo(s)
      },
      setBlock(x: number, y: number, z: number, block: string, props?: Record<string, string | number | boolean>): boolean {
        return g.setBlock(Math.floor(x), Math.floor(y), Math.floor(z), stateFrom(block, props))
      },
      dropItem(x: number, y: number, z: number, item: string, count = 1) {
        const st = parseItem(item)
        let left = Math.floor(num(count, '数量'))
        while (left > 0) {
          const n = Math.min(left, maxStack(st.item))
          g.dropItem(Math.floor(x), Math.floor(y), Math.floor(z), { ...st, count: n })
          left -= n
        }
      },
      dropXp(x: number, y: number, z: number, amount: number) {
        g.dropXp(Math.floor(x), Math.floor(y), Math.floor(z), Math.floor(num(amount, '经验')))
      },
      get time() {
        return g.getTime()
      },
      set time(t: number) {
        g.setTime(Math.floor(num(t, '时间')))
      },
      // v28：在哪个维度；v47：事件里是出事的那个，别的时候是坐在键盘前的人在的那个
      get dimension(): Dimension {
        return g.dimension()
      },
      /** v47：开着哪几个维度（有人在的） */
      get open(): Dimension[] {
        return g.dimensions?.() ?? [g.dimension()]
      },
      /** v47：对着另一个维度做事：f 里面的 mc.world 就是那边。没开着返回 false，f 不会跑 */
      in(dimension: Dimension, f: () => void): boolean {
        const d = parseDimension(String(dimension))
        if (!d) throw new Error(`没有这个维度：${String(dimension)}`)
        if (d === g.dimension()) return f(), true
        return g.within?.(d, f) ?? false
      },
      // v20：天气
      get weather(): WeatherKind {
        return g.getWeather()
      },
      set weather(kind: WeatherKind) {
        world.setWeather(kind)
      },
      setWeather(kind: WeatherKind, ticks?: number) {
        if (!isWeather(kind)) throw new Error(`天气只有 clear、rain、thunder：${String(kind)}`)
        g.setWeather(kind, ticks === undefined ? undefined : Math.max(1, Math.floor(num(ticks, '时长'))))
      },
      isRainingAt(x: number, y: number, z: number): boolean {
        return g.isRainingAt(Math.floor(x), Math.floor(y), Math.floor(z))
      },
      strikeLightning(x: number, y: number, z: number, opts: { visualOnly?: boolean } = {}): boolean {
        return g.strikeLightning(num(x, 'x'), num(y, 'y'), num(z, 'z'), !!opts.visualOnly)
      },
      /** v37：响一声；自己的声音写在 assets/<id>/sounds.json 里 */
      playSound(id: string, x: number, y: number, z: number, opts: { volume?: number; pitch?: number; source?: Source } = {}) {
        noise(g, String(id), num(x, 'x'), num(y, 'y'), num(z, 'z'), opts.volume ?? 1, opts.pitch ?? 1, opts.source ?? 'blocks')
      },
      summon(kind: string, x: number, y: number, z: number, opts: { size?: number; carrying?: string } = {}) {
        const more = { size: opts.size === undefined ? undefined : slimeSize(opts.size), carrying: opts.carrying === undefined ? undefined : stateFrom(opts.carrying) }
        if (!g.summon(String(kind).replace('minecraft:', ''), num(x, 'x'), num(y, 'y'), num(z, 'z'), more)) throw new Error(`没有这种生物：${kind}`)
      },
      // v51
      callTrader(): boolean {
        return g.callTrader?.() ?? false
      },
      // v41
      getBeacon(x: number, y: number, z: number): { levels: number; primary: string | null; secondary: string | null } | null {
        const b = g.beacon?.(Math.floor(x), Math.floor(y), Math.floor(z)) ?? null
        const full = (e: string | null) => (e === null ? null : `minecraft:${e}`)
        return b && { levels: b.levels, primary: full(b.primary), secondary: full(b.secondary) }
      },
      setBeacon(x: number, y: number, z: number, primary: string | null, secondary: string | null = null) {
        const id = (e: string | null) => (e === null ? null : effectId(e))
        if (!g.setBeacon?.(Math.floor(x), Math.floor(y), Math.floor(z), id(primary), id(secondary))) throw new Error(`(${x}, ${y}, ${z}) 不是信标`)
      },
      // v29：刷怪笼、结构
      getSpawner(x: number, y: number, z: number): { entity: string; delay: number } | null {
        const s = g.spawner(Math.floor(x), Math.floor(y), Math.floor(z))
        return s && { entity: s.mob, delay: s.delay }
      },
      setSpawner(x: number, y: number, z: number, entity: string, opts: { delay?: number } = {}) {
        const [a, b, c] = [Math.floor(x), Math.floor(y), Math.floor(z)]
        if (!g.spawner(a, b, c)) throw new Error(`(${x}, ${y}, ${z}) 不是刷怪笼`)
        if (!g.setSpawner(a, b, c, String(entity).replace('minecraft:', ''))) throw new Error(`没有这种生物：${entity}`)
        if (opts.delay !== undefined) g.spawner(a, b, c)!.delay = Math.max(0, Math.floor(num(opts.delay, 'delay')))
      },
      findStructure(id: string, x: number, z: number): Promise<{ id: string; x: number; z: number } | null> {
        return g.locate(num(x, 'x'), num(z, 'z'), withNs(id))
      },
      // v32：放结构、放模板；返回放了几格、几只生物
      async placeStructure(id: string, x: number, y: number, z: number) {
        const r = await g.place('structure', withNs(id), Math.floor(num(x, 'x')), Math.floor(num(y, 'y')), Math.floor(num(z, 'z')), 0)
        if (!r) throw new Error(`没有这个结构，或者它的零件不全：${id}`)
        return r
      },
      async placeTemplate(id: string, x: number, y: number, z: number, opts: { rotation?: string | number } = {}) {
        const r = await g.place('template', withNs(id), Math.floor(num(x, 'x')), Math.floor(num(y, 'y')), Math.floor(num(z, 'z')), rotation(opts.rotation ?? 'none'))
        if (!r) throw new Error(`没有这个结构模板：${id}`)
        return r
      },
      explode(x: number, y: number, z: number, power = 4, opts: { fire?: boolean } = {}) {
        const r = num(power, '威力')
        if (r <= 0 || r > 32) throw new Error(`威力要在 0 到 32 之间：${r}`)
        g.explode(num(x, 'x'), num(y, 'y'), num(z, 'z'), r, !!opts.fire)
      },
      // v26
      splashPotion(x: number, y: number, z: number, potion: string, opts: { lingering?: boolean } = {}) {
        g.splash(num(x, 'x'), num(y, 'y'), num(z, 'z'), potionId(potion), !!opts.lingering)
      },
      // v22：往下掉、容器
      fall(x: number, y: number, z: number): boolean {
        return g.fall(Math.floor(x), Math.floor(y), Math.floor(z))
      },
      getItems(x: number, y: number, z: number): (ItemInfo | null)[] | null {
        const c = g.container(Math.floor(x), Math.floor(y), Math.floor(z))
        return c && Array.from({ length: c.size }, (_, i) => itemInfo(c.get(i)))
      },
      setItem(x: number, y: number, z: number, slot: number, item: string | null, count = 1) {
        const c = g.container(Math.floor(x), Math.floor(y), Math.floor(z))
        if (!c) throw new Error(`(${x}, ${y}, ${z}) 不是容器`)
        const i = num(slot, '第几格')
        if (!Number.isInteger(i) || i < 0 || i >= c.size) throw new Error(`这个容器只有 ${c.size} 格（从 0 数）：${slot}`)
        c.set(i, item === null ? null : stackFrom(item, count))
        c.changed()
      },
      insertItem(x: number, y: number, z: number, item: string, count = 1): number {
        return g.insert(Math.floor(x), Math.floor(y), Math.floor(z), stackFrom(item, count))
      },
      getSignal(x: number, y: number, z: number): number {
        return g.signalAt(Math.floor(x), Math.floor(y), Math.floor(z))
      },
      // v25
      getCarts(x: number, y: number, z: number, radius = 1): CartHandle[] {
        return g.carts(num(x, 'x'), num(y, 'y'), num(z, 'z'), Math.max(0, num(radius, '半径')))
      },
      // v38
      getBoats(x: number, y: number, z: number, radius = 1): CartHandle[] {
        return g.carts(num(x, 'x'), num(y, 'y'), num(z, 'z'), Math.max(0, num(radius, '半径')), true)
      },
      // v30
      getMobs(x: number, y: number, z: number, radius = 16): MobHandle[] {
        return g.mobs(num(x, 'x'), num(y, 'y'), num(z, 'z'), Math.max(0, num(radius, '半径')))
      },
      shootFireball(x: number, y: number, z: number, dir: { x: number; y: number; z: number }, opts: { power?: number; small?: boolean } = {}) {
        const d = { x: num(dir?.x, '方向'), y: num(dir?.y, '方向'), z: num(dir?.z, '方向') }
        if (!Math.hypot(d.x, d.y, d.z)) throw new Error('方向不能是 0')
        const power = num(opts.power ?? 1, '威力')
        if (power < 0 || power > 32) throw new Error(`威力要在 0 到 32 之间：${power}`)
        g.fireball(num(x, 'x'), num(y, 'y'), num(z, 'z'), d, opts.small ? null : power)
      },
      get randomTickSpeed() {
        return host.ticker.speed
      },
      set randomTickSpeed(n: number) {
        host.ticker.speed = Math.max(0, Math.floor(num(n, '随机刻速度')))
      }
    }
    return Object.freeze({
      mod: Object.freeze({ id: mod, name: m.manifest.name, version: m.manifest.version }),
      on(name: EventName, fn: (e: never) => void) {
        if (!EVENTS.includes(name)) throw new Error(`没有这个事件：${name}（有 ${EVENTS.join('、')}）`)
        if (typeof fn !== 'function') throw new Error(`mc.on('${name}', …) 的第二个参数要是函数`)
        host.handlers.get(name)!.push({ mod, fn })
      },
      onRandomTick(block: string, fn: (e: never) => void) {
        const id = withNs(block)
        const b = BLOCK_BY_NAME[id]
        if (b === undefined) throw new Error(`不认识的方块：${id}`)
        if (typeof fn !== 'function') throw new Error(`mc.onRandomTick('${id}', …) 的第二个参数要是函数`)
        host.random.set(b, [...(host.random.get(b) ?? []), { mod, fn }])
        host.rebuildTicking()
      },
      onSignal(block: string, fn: (e: never) => void) {
        const id = withNs(block)
        const b = BLOCK_BY_NAME[id]
        if (b === undefined) throw new Error(`不认识的方块：${id}`)
        if (id.startsWith('minecraft:')) throw new Error(`mc.onSignal 只能听 mod 自己的方块：${id}`)
        if (typeof fn !== 'function') throw new Error(`mc.onSignal('${id}', …) 的第二个参数要是函数`)
        host.signals.set(b, [...(host.signals.get(b) ?? []), { mod, fn }])
        g.listenSignal(b)
      },
      // v41
      bossBar(id: string, bar: { text?: string; progress?: number; color?: BarColor } | null) {
        const key = String(id).includes(':') ? String(id) : `${mod}:${id}`
        if (!bar) return g.bossBar?.(key, null)
        const color = bar.color ?? 'white'
        if (!BAR_COLORS.includes(color)) throw new Error(`血条没有这种颜色：${color}（有 ${BAR_COLORS.join('、')}）`)
        g.bossBar?.(key, { text: String(bar.text ?? ''), progress: Math.min(Math.max(num(bar.progress ?? 1, '血条多长'), 0), 1), color })
      },
      // v45
      openMenu(player: ScriptPlayer, opts: MenuOptions): MenuHandle | null {
        const p = host.handleOf(player)
        if (!p?.openMenu) throw new Error('mc.openMenu 的第一个参数要是一个玩家（mc.player、e.player……）')
        return openMenu(p, opts, (where, e) => host.report(mod, where, e))
      },
      command(name: string, fn: CommandFn, opts?: { usage?: string; description?: string }) {
        if (typeof fn !== 'function') throw new Error(`mc.command('${name}', …) 的第二个参数要是函数`)
        host.addCommand(mod, String(name), fn, opts)
      },
      exists(id: string): boolean {
        const full = withNs(id)
        return isItem(full) || BLOCK_BY_NAME[full] !== undefined
      },
      message(text: unknown) {
        g.message(String(text), 'chat')
      },
      log(...args: unknown[]) {
        console.log(`[${mod}]`, ...args)
      },
      player: this.player,
      // v42
      get players(): ScriptPlayer[] {
        return (g.players?.() ?? [g.player()]).map((p) => host.apiOf(p))
      },
      addPlayer(name: string, opts: { x?: number; y?: number; z?: number; mode?: 'creative' | 'survival' } = {}): ScriptPlayer {
        const me = g.player()
        const mode = opts.mode ?? me.mode
        if (mode !== 'creative' && mode !== 'survival') throw new Error(`模式只有 creative、survival：${String(mode)}`)
        if (!g.addPlayer) throw new Error('这里叫不来别的人')
        return host.apiOf(g.addPlayer(String(name), { x: num(opts.x ?? me.x, 'x'), y: num(opts.y ?? me.y, 'y'), z: num(opts.z ?? me.z, 'z') }, mode))
      },
      world: Object.freeze(world)
    })
  }
}

/** mc.player 和事件里的 e.player（v36）：同一个东西；v42 起别的人也是这个样子，who 是哪一个 */
function playerApi(g: GameBridge, who: () => PlayerHandle) {
  /** 他的按键；坐在键盘前的人按什么由他自己定 */
  const keys = () => {
    const k = who().puppet?.()
    if (!k) throw new Error('只能替 mc.addPlayer、/player 叫来的人按键')
    return k
  }
  return Object.freeze({
    // v42
    get name() {
      return who().name ?? '玩家'
    },
    /** 不是坐在键盘前的那个 */
    get bot() {
      return !!who().bot
    },
    /** v46：是不是从别的窗口、别的电脑来做客的；他的消息一个来回多少毫秒 */
    get guest() {
      return !!who().guest
    },
    get ping() {
      return who().ping ?? 0
    },
    /** v48：坐着什么；请他下来 */
    get vehicle(): RideHandle | null {
      return who().vehicle ?? null
    },
    dismount(): boolean {
      return who().dismount?.() ?? false
    },
    /** v47：在哪个维度 */
    get dimension(): Dimension {
      return who().dimension ?? g.dimension()
    },
    get x() {
      return who().x
    },
    get y() {
      return who().y
    },
    get z() {
      return who().z
    },
    get health() {
      return who().health
    },
    get maxHealth() {
      return who().maxHealth
    },
    get food() {
      return who().food
    },
    get mode() {
      return who().mode
    },
    get sneaking() {
      return who().sneaking
    },
    // v36：张着鞘翅在飞；速度（格 / tick）
    get gliding() {
      return who().gliding
    },
    get velocity(): { x: number; y: number; z: number } {
      return { ...who().velocity }
    },
    setVelocity(x: number, y: number, z: number) {
      who().setVelocity(num(x, 'x'), num(y, 'y'), num(z, 'z'))
    },
    get level() {
      return who().level
    },
    get totalXp() {
      return who().totalXp
    },
    giveXp(points: number) {
      who().giveXp(Math.floor(num(points, '经验')))
    },
    giveLevels(levels: number) {
      who().giveLevels(Math.floor(num(levels, '等级')))
    },
    enchantHeld(id: string, level = 1): string {
      return enchantHeld(who(), id, Math.floor(num(level, '等级')))
    },
    get heldItem(): ItemInfo | null {
      return itemInfo(who().held)
    },
    /** v38：副手拿着的 */
    get offhandItem() {
      return itemInfo(who().offhand ?? null)
    },
    give(item: string, count = 1) {
      const p = who()
      giveMany(p.give ? { give: p.give } : g, parseItem(item), Math.floor(num(count, '数量')))
    },
    // v26：药水效果
    get effects(): EffectHandle[] {
      return who().effects()
    },
    addEffect(id: string, ticks = 600, amplifier = 0): boolean {
      const t = Math.floor(num(ticks, '时长'))
      const a = Math.floor(num(amplifier, '等级'))
      if (t !== -1 && t < 1) throw new Error(`时长要大于 0（tick），-1 是永远：${t}`)
      if (a < 0 || a > 255) throw new Error(`等级要在 0 到 255 之间：${a}`)
      return who().addEffect(effectId(id), a, t)
    },
    removeEffect(id: string): boolean {
      return who().removeEffect(effectId(id))
    },
    clearEffects() {
      who().removeEffect(null)
    },
    heal(n: number) {
      const p = who()
      if (p.health > 0) p.setHealth(p.health + num(n, '回血量'))
    },
    setHealth(h: number) {
      who().setHealth(num(h, '生命值'))
    },
    consumeHeld(n = 1) {
      who().consumeHeld(Math.floor(num(n, '数量')))
    },
    // v28；v47：谁都能去，不只是坐在键盘前的（这一 tick 跑完才走），去不了返回 false
    changeDimension(to: string, at?: { x: number; y: number; z: number }): boolean {
      const d = parseDimension(String(to))
      if (!d) throw new Error(`没有这个维度：${to}（overworld、nether、end）`)
      const p = who()
      const xyz = at && { x: num(at.x, 'x'), y: num(at.y, 'y'), z: num(at.z, 'z') }
      return p.changeDimension ? p.changeDimension(d, xyz) : g.changeDimension(d, xyz)
    },
    teleport(x: number, y: number, z: number) {
      who().teleport(num(x, 'x'), num(y, 'y'), num(z, 'z'))
    },
    message(text: unknown) {
      const p = who()
      p.message ? p.message(String(text), 'chat') : g.message(String(text), 'chat') // v45：只说给他听
    },
    actionBar(text: unknown) {
      const p = who()
      p.message ? p.message(String(text), 'actionbar') : g.message(String(text), 'actionbar')
    },
    // v45
    get screen(): string | null {
      return who().screen ?? null
    },
    closeScreen() {
      who().closeScreen?.()
    },
    // v42：替叫来的人按键
    /** 一直按着哪些键；没写的不变，{} 什么都不改 */
    press(k: Partial<Pressed>) {
      const to = keys().keys
      for (const name of ['forward', 'left'] as const) if (k[name] !== undefined) to[name] = Math.max(-1, Math.min(1, num(k[name], name)))
      for (const name of ['jump', 'sneak', 'sprint', 'dig', 'use'] as const) if (k[name] !== undefined) to[name] = !!k[name]
    },
    /** 点一下鼠标 */
    click(button: 'left' | 'right' = 'left') {
      if (button !== 'left' && button !== 'right') throw new Error(`鼠标只有 left、right：${String(button)}`)
      keys().click(button)
    },
    jump() {
      keys().jump()
    },
    lookAt(x: number, y: number, z: number) {
      keys().look({ x: num(x, 'x'), y: num(y, 'y'), z: num(z, 'z') })
    },
    /** 换到第几格（0..8） */
    select(slot: number) {
      const i = num(slot, '第几格')
      if (!Number.isInteger(i) || i < 0 || i > 8) throw new Error(`快捷栏是 0 到 8：${slot}`)
      keys().select(i)
    },
    /** 跟着谁走；null 是不跟了 */
    follow(name: string | null) {
      keys().trail(name === null ? null : String(name))
    },
    /** 松开所有的键，不跟着谁了 */
    stop() {
      keys().stop()
    },
    say(text: unknown) {
      who().say?.(String(text))
    },
    /** 离开游戏；坐在键盘前的人走不了，返回 false */
    leave(): boolean {
      return who().leave?.() ?? false
    }
  })
}
export type ScriptPlayer = ReturnType<typeof playerApi>

// ---------------------------------------------------------------- mod 自己的界面（v45）

/** 格子里放什么：物品的写法，或者再加上个数、名字 */
type MenuItem = string | { item: string; count?: number; name?: string } | null
export interface MenuOptions {
  title?: string
  /** 几排，一排 9 格 */
  rows?: number
  /** 第几格 → 放什么 */
  items?: Record<number, MenuItem> | MenuItem[]
  /** 点了一格：e.slot 第几格、e.right、e.shift、e.item 那格里是什么、e.menu 就是这个界面 */
  onClick?: (e: { slot: number; right: boolean; shift: boolean; item: ItemInfo | null; menu: MenuHandle }) => void
  onClose?: () => void
}
export interface MenuHandle {
  title: string
  readonly open: boolean
  set(slot: number, item: MenuItem): void
  close(): void
}

function openMenu(p: PlayerHandle, o: MenuOptions, report: (where: string, e: unknown) => void): MenuHandle | null {
  const rows = num(o?.rows ?? 1, '几排')
  if (!Number.isInteger(rows) || rows < 1 || rows > 6) throw new Error(`界面是 1 到 6 排：${rows}`)
  const items: (ItemStack | null)[] = new Array(rows * 9).fill(null)
  let open = true
  const safely = (where: string, f: () => void) => {
    try {
      f()
    } catch (e) {
      report(where, e)
    }
  }
  const menu: ModMenu = {
    title: String(o.title ?? ''),
    items,
    click: (slot, how) => o.onClick && safely('界面 onClick', () => o.onClick!({ slot, ...how, item: itemInfo(items[slot]), menu: handle })),
    close: () => {
      open = false
      if (o.onClose) safely('界面 onClose', o.onClose)
    }
  }
  const handle: MenuHandle = Object.freeze({
    get title() {
      return menu.title
    },
    set title(t: string) {
      menu.title = String(t)
    },
    get open() {
      return open
    },
    set(slot: number, item: MenuItem) {
      if (!Number.isInteger(slot) || slot < 0 || slot >= items.length) throw new Error(`这个界面是 0 到 ${items.length - 1} 格：${slot}`)
      const from = typeof item === 'string' ? { item } : item
      if (!from) return void (items[slot] = null)
      const st = parseItem(from.item)
      items[slot] = { ...st, count: Math.max(1, Math.min(Math.floor(num(from.count ?? 1, '数量')), maxStack(st.item))), ...(from.name !== undefined && { name: String(from.name) }) }
    },
    close() {
      if (open) p.closeScreen!()
    }
  })
  for (const [i, item] of Object.entries(o.items ?? {})) handle.set(Number(i), item)
  return p.openMenu!(menu) ? handle : null
}

const isWeather = (k: unknown): k is WeatherKind => k === 'clear' || k === 'rain' || k === 'thunder'

/** 时长（原版 TimeArgument）：100 或 100t 是 tick，30s 是秒，2d 是天 */
function duration(text: string): number {
  const m = /^(\d+(?:\.\d+)?)([tsd]?)$/.exec(text)
  if (!m) throw new Error(`时长写成 600、30s 或 2d：${text}`)
  return Math.max(1, Math.round(Number(m[1]) * { '': 1, t: 1, s: 20, d: 24000 }[m[2] as '' | 't' | 's' | 'd']))
}

/** 坐标：~ 是玩家现在的位置，~5 是往正方向 5 格 */
function coords(args: string[], p: { x: number; y: number; z: number }): [number, number, number] {
  return args.map((a, i) => {
    const base = [p.x, p.y, p.z][i]
    return a.startsWith('~') ? base + (a.length > 1 ? num(a.slice(1), '坐标') : 0) : num(a, '坐标')
  }) as [number, number, number]
}

/** 给很多个：按最大堆叠数分成几组 */
function giveMany(g: { give(st: ItemStack): void }, st: ItemStack, count: number): void {
  while (count > 0) {
    const n = Math.min(count, maxStack(st.item))
    g.give({ ...st, count: n })
    count -= n
  }
}
