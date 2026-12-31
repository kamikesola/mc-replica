import type { Vec3 } from '../control/physics'
import { ignitable } from '../terrain/fire'
import { isRail, isSlope, shapeOf } from '../terrain/rails'
import { BlockType, FLUIDS, FluidKind, NAME_BY_STATE, parseState, propOf, withState } from '../terrain/blocks'
import { isBox } from './shulkerBox'
import { DIR_NAMES, DIR_VEC, Dir, opposite } from '../terrain/placement'
import { armorSlotOf } from './armor'
import { bucketLiquid, pour, scoop } from './bucket'
import type { BlockEntity } from './containers'
import { ItemEntity } from './entities'
import { damageOnAttack } from './tools'
import { addItem, type ContainerView } from './hopper'
import { isBoatKind } from '../entity/boat'
import { forOffhand, sameItem, withCount } from './inventory'
import { maxStack, type ItemStack } from './items'
import { potionOf, WATER } from './potions'

/**
 * 发射器和投掷器（v22，原版 DispenserBlock / DropperBlock 和 DispenseItemBehavior，1.21.4）。
 *
 * 收到红石信号的那一下（不是一直有信号就一直喷），过 4 tick 从有东西的格子里随便挑一格，用掉一个：
 *   投掷器：前面有容器就塞进去（塞不下就算了），没有就吐在地上
 *   发射器：看是什么东西——箭、雪球、鸡蛋、附魔之瓶、火焰弹射出去；TNT 点着；桶倒出来 / 舀起来；打火石点火；
 *           骨粉催熟；玻璃瓶装水；剪刀剪羊毛；盔甲给站在前面的人穿上；刷怪蛋放一只；其他的吐在地上
 *
 * 吐东西的速度、箭的散布、每种桶对着 18 种方块会怎样，都和原版服务端对照过（tests/fixtures/machines22.json 的 disp）。
 * v25：矿车放到前面（或者前面下方）的铁轨上
 * v26：喷溅药水、滞留药水、药箭射出去；水瓶把前面的泥土变成泥巴
 * v38：船放到前面的水上；盾牌给前面的人拿上
 * 还没做的：给蜂巢装蜜、造铁傀儡——这些现在都吐在地上。
 */

export interface DispenseRandom {
  nextInt(bound: number): number
  nextDouble(): number
}

export type Shot = 'arrow' | 'snowball' | 'egg' | 'experience_bottle' | 'small_fireball' | 'splash_potion' | 'lingering_potion'

export interface DispenseWorld {
  get(x: number, y: number, z: number): number | null
  set(x: number, y: number, z: number, s: number): void
  random: DispenseRandom
  /** mod 的 dispense 事件：返回 null 照常喷；拦下来了就返回用掉几个（0 = 不用掉） */
  before?(st: ItemStack): number | null
  /** 往地上放一个物品 */
  item(e: ItemEntity): void
  /** 射出去：从 pos 往 dir，力度、散布 */
  shoot(kind: Shot, st: ItemStack, pos: Vec3, dir: Vec3, power: number, uncertainty: number): void
  prime(x: number, y: number, z: number): void
  boneMeal(x: number, y: number, z: number, s: number): boolean
  /** 剪前面那一格里的羊 */
  shear(x: number, y: number, z: number): boolean
  /** 给站在那一格的人穿上（那个位置空着才行） */
  equip(x: number, y: number, z: number, st: ItemStack): boolean
  /** v51：这一格里的动物能装上它就装上：鞍、箱子、马铠、狼铠、地毯 */
  harness?(x: number, y: number, z: number, st: ItemStack): boolean
  /** 刷怪蛋；不认识的返回 false */
  spawnEgg(item: string, x: number, y: number, z: number): boolean
  /** 放一辆矿车（v25）、一条船（v38，yaw 是朝向） */
  vehicle(kind: string, x: number, y: number, z: number, yaw?: number): void
  /** 这一格的方块被水冲掉了，掉东西 */
  washed(x: number, y: number, z: number, s: number): void
  container(x: number, y: number, z: number): ContainerView | null
  /** v36：烟花火箭：从 pos 直着飞出去，不加速 */
  rocket?(st: ItemStack, pos: Vec3, velocity: Vec3): void
  /** v36：潜影盒放好了，把里面的东西倒进去 */
  filled?(x: number, y: number, z: number, st: ItemStack): void
  /** 下界：水倒不出来 */
  readonly evaporates: boolean
}

/** 从有东西的格子里随便挑一个（原版 getRandomSlot）；都空着返回 -1 */
export function pickSlot(items: readonly (ItemStack | null)[], random: DispenseRandom): number {
  let slot = -1
  let n = 1
  items.forEach((st, i) => {
    if (st && random.nextInt(n++) === 0) slot = i
  })
  return slot
}

/** 吐在地上（原版 DefaultDispenseItemBehavior.spawnItem） */
function spit(w: DispenseWorld, x: number, y: number, z: number, d: Dir, st: ItemStack): void {
  const [dx, dy, dz] = DIR_VEC[d]
  const r = w.random
  // 原版先造一个掉落物（随手抽两个随机数当初速度），再把速度改掉
  r.nextDouble()
  r.nextDouble()
  const speed = r.nextDouble() * 0.1 + 0.2
  const tri = (a: number) => a + 0.0172275 * 6 * (r.nextDouble() - r.nextDouble())
  const v = { x: tri(dx * speed), y: tri(0.2), z: tri(dz * speed) }
  w.item(new ItemEntity(st, { x: x + 0.5 + dx * 0.7, y: y + 0.5 + dy * 0.7 - (dy ? 0.125 : 0.15625), z: z + 0.5 + dz * 0.7 }, v, 0))
}

/** 把用剩下的（空桶、装了水的瓶子）放回发射器，放不下就吐出来（原版 consumeWithRemainder） */
function giveBack(w: DispenseWorld, be: BlockEntity, slot: number, st: ItemStack, x: number, y: number, z: number, d: Dir): void {
  const used = be.items[slot]
  if (!used) {
    be.items[slot] = st
    return
  }
  let left = st.count
  for (let i = 0; i < be.items.length && left > 0; i++) {
    const have = be.items[i]
    if (have && !sameItem(have, st)) continue
    const n = Math.min(left, maxStack(st.item) - (have?.count ?? 0))
    if (n <= 0) continue
    be.items[i] = withCount(st, (have?.count ?? 0) + n)
    left -= n
  }
  if (left > 0) spit(w, x, y, z, d, withCount(st, left))
}

const SHOTS: Record<string, { kind: Shot; power: number; uncertainty: number }> = {
  'minecraft:arrow': { kind: 'arrow', power: 1.1, uncertainty: 6 },
  'minecraft:tipped_arrow': { kind: 'arrow', power: 1.1, uncertainty: 6 },
  'minecraft:splash_potion': { kind: 'splash_potion', power: Math.fround(1.375), uncertainty: 3 },
  'minecraft:lingering_potion': { kind: 'lingering_potion', power: Math.fround(1.375), uncertainty: 3 },
  'minecraft:snowball': { kind: 'snowball', power: 1.1, uncertainty: 6 },
  'minecraft:egg': { kind: 'egg', power: 1.1, uncertainty: 6 },
  'minecraft:experience_bottle': { kind: 'experience_bottle', power: Math.fround(1.375), uncertainty: 3 },
  'minecraft:fire_charge': { kind: 'small_fireball', power: 1, uncertainty: Math.fround(6.6666665) }
}

/** 喷一次。返回用掉的是什么（空的、没反应返回 null） */
export function dispense(w: DispenseWorld, be: BlockEntity, x: number, y: number, z: number, state: number): ItemStack | null {
  const slot = pickSlot(be.items, w.random)
  if (slot < 0) return null
  const st = be.items[slot]!
  const d = facingDir(state)
  const [dx, dy, dz] = DIR_VEC[d]
  const taken = w.before?.(st) ?? null
  if (taken !== null) {
    be.items[slot] = st.count > taken ? withCount(st, st.count - taken) : null
    return null
  }
  const [fx, fy, fz] = [x + dx, y + dy, z + dz]
  const one = withCount(st, 1)
  const use = () => void (be.items[slot] = st.count > 1 ? withCount(st, st.count - 1) : null)
  const spitOut = () => {
    use()
    spit(w, x, y, z, d, one)
    return one
  }

  if (NAME_BY_STATE[state] === 'minecraft:dropper') {
    const to = w.container(fx, fy, fz)
    if (!to) return spitOut()
    if (addItem(null, to, one, opposite(d))) return null
    use()
    return one
  }

  const name = st.item.replace('minecraft:', '')
  const front = w.get(fx, fy, fz)
  if (front === null) return null
  const shot = SHOTS[st.item]
  if (shot) {
    // 火焰弹从前面那一格的边上出来，别的靠里一点、高一点
    const far = shot.kind === 'small_fireball' ? 1 : 0.7
    const up = shot.kind === 'small_fireball' ? 0 : 0.1
    use()
    w.shoot(shot.kind, one, { x: x + 0.5 + dx * far, y: y + 0.5 + dy * far + up, z: z + 0.5 + dz * far }, { x: dx, y: dy, z: dz }, shot.power, shot.uncertainty)
    return one
  }
  // v36
  if (name === 'firework_rocket' && w.rocket) {
    use()
    const far = 0.5000099999997474 - 0.125
    const tri = (a: number) => a + 0.0172275 * (w.random.nextDouble() - w.random.nextDouble())
    w.rocket(one, { x: x + 0.5 + dx * far, y: y + 0.5 + dy * far - 0.125, z: z + 0.5 + dz * far }, { x: tri(dx) * 0.5, y: tri(dy) * 0.5, z: tri(dz) * 0.5 })
    return one
  }
  if (isBox(st.item)) {
    if (front !== BlockType.air) return spitOut()
    w.set(fx, fy, fz, parseState(`${st.item}[facing=${DIR_NAMES[w.get(fx, fy - 1, fz) === BlockType.air ? d : Dir.up]}]`)!)
    w.filled?.(fx, fy, fz, st)
    use()
    return one
  }
  if (name === 'tnt') {
    use()
    w.prime(fx, fy, fz)
    return one
  }
  const liquid = bucketLiquid(st.item)
  if (liquid) {
    const r = pour(front, liquid)
    if (!r) return spitOut()
    if (!(liquid === 'water' && w.evaporates)) {
      if (r.broken) w.washed(fx, fy, fz, front)
      if (r.state !== front) w.set(fx, fy, fz, r.state)
    }
    use()
    giveBack(w, be, slot, { item: 'minecraft:bucket', count: 1 }, x, y, z, d)
    return one
  }
  if (name === 'powder_snow_bucket') {
    if (front !== BlockType.air) return spitOut()
    w.set(fx, fy, fz, parseState('minecraft:powder_snow')!)
    use()
    giveBack(w, be, slot, { item: 'minecraft:bucket', count: 1 }, x, y, z, d)
    return one
  }
  if (name === 'bucket') {
    const r = scoop(front)
    if (!r) return spitOut()
    w.set(fx, fy, fz, r.state)
    use()
    giveBack(w, be, slot, { item: r.item, count: 1 }, x, y, z, d)
    return one
  }
  if (name === 'glass_bottle') {
    // 含水的方块、流动的水也行
    if (!/^minecraft:(water|bubble_column|kelp|kelp_plant|seagrass|tall_seagrass)$/.test(NAME_BY_STATE[front]) && propOf(front, 'waterlogged') !== 'true') return spitOut()
    use()
    giveBack(w, be, slot, { item: 'minecraft:potion', count: 1 }, x, y, z, d)
    return one
  }
  if (st.item === 'minecraft:potion' && potionOf(st) === WATER && toMud(front)) {
    // v26：原版 PotionItem 的发射器行为
    w.set(fx, fy, fz, parseState('minecraft:mud')!)
    use()
    giveBack(w, be, slot, { item: 'minecraft:glass_bottle', count: 1 }, x, y, z, d)
    return one
  }
  const wear = () => {
    const worn = { ...st }
    be.items[slot] = damageOnAttack(worn, 1) ? worn : null
    return one
  }
  if (name === 'flint_and_steel') {
    // v28：门框里也点得着；朝上朝下的随便挑一边（原版 BaseFireBlock.isPortal）
    const fire = ignitable(w, fx, fy, fz, dx ? 'x' : dz ? 'z' : w.random.nextInt(2) ? 'z' : 'x')
    if (fire !== null) w.set(fx, fy, fz, fire)
    else if (propOf(front, 'lit') === 'false' && propOf(front, 'waterlogged') !== 'true' && /(campfire|candle|candle_cake)$/.test(NAME_BY_STATE[front])) w.set(fx, fy, fz, withState(front, { lit: true }))
    else if (NAME_BY_STATE[front] === 'minecraft:tnt') {
      w.set(fx, fy, fz, BlockType.air)
      w.prime(fx, fy, fz)
    } else return null
    return wear()
  }
  if (name === 'bone_meal') {
    if (!w.boneMeal(fx, fy, fz, front)) return null
    use()
    return one
  }
  if (name === 'shears') return w.shear(fx, fy, fz) ? wear() : null
  // v51：给前面的动物装鞍、背箱子、铺地毯、穿马铠和狼铠
  if (w.harness?.(fx, fy, fz, one)) {
    use()
    return one
  }
  if (armorSlotOf(st.item) >= 0 || forOffhand(st.item)) {
    if (!w.equip(fx, fy, fz, one)) return spitOut()
    use()
    return one
  }
  if (/^(\w+_)?minecart$/.test(name) && name !== 'command_block_minecart') {
    // 前面就是铁轨，或者前面是空气、再下面是铁轨（原版 MinecartDispenseItemBehavior）
    const slope = (s: number) => isSlope(shapeOf(s))
    const under = w.get(fx, fy - 1, fz)
    let up: number
    if (isRail(front)) up = slope(front) ? 0.6 : 0.1
    else if (/^minecraft:(cave_|void_)?air$/.test(NAME_BY_STATE[front]) && isRail(under)) up = d === Dir.down || !slope(under) ? -0.9 : -0.4
    else return spitOut()
    use()
    w.vehicle(name, x + 0.5 + dx * 1.125, fy + up, z + 0.5 + dz * 1.125)
    return one
  }
  if (isBoatKind(name)) {
    // 前面是水：放在水面上；前面是空气、下面是水：放在这一层（原版 BoatDispenseItemBehavior）
    const wet = (s: number | null) => s !== null && FLUIDS[s].kind === FluidKind.water
    const up = wet(front) ? 1 : /^minecraft:(cave_|void_)?air$/.test(NAME_BY_STATE[front]) && wet(w.get(fx, fy - 1, fz)) ? 0 : null
    if (up === null) return spitOut()
    use()
    w.vehicle(name, x + 0.5 + dx * 1.25, y + 0.5 + dy * 1.125 + up, z + 0.5 + dz * 1.25, dx > 0 ? 270 : dx < 0 ? 90 : dz < 0 ? 180 : dz > 0 ? 0 : 270)
    return one
  }
  if (name.endsWith('_spawn_egg')) {
    if (!w.spawnEgg(st.item, fx, fy, fz)) return spitOut()
    use()
    return one
  }
  return spitOut()
}

/** 泼上水会变成泥巴的（v26，原版 #convertable_to_mud） */
export const toMud = (s: number): boolean => /^minecraft:(dirt|coarse_dirt|rooted_dirt)$/.test(NAME_BY_STATE[s])

/** 发射器朝哪 */
export const facingDir = (s: number): Dir => (DIR_NAMES as readonly string[]).indexOf(String(propOf(s, 'facing'))) as Dir
