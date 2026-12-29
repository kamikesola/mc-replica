import { BLOCK_OF, NAME_BY_BLOCK, propOf } from '../terrain/blocks'
import { isFire } from '../terrain/fire'
import { sound, soundAt, within, wobble, type Source } from './bus'
import { setOf, soundOf } from './tables'

/**
 * 方块的声音（v37）：挖、放、开关门、拉杆。
 *
 * 门、按钮这些不在“谁按的”那边写：玩家按、红石推、僵尸开、脚本改，都会让方块状态变，
 * 所以只看状态怎么变的（changed），一处就全了。
 */

type P = [x: number, y: number, z: number]

/** 挖掉了、待不住掉下来了（原版 levelEvent 2001） */
export function broke(x: number, y: number, z: number, s: number): void {
  if (isFire(s)) return event('fizz', x, y, z)
  const t = soundOf(s)
  soundAt(t.break, x, y, z, (t.volume + 1) / 2, t.pitch * 0.8)
}
/** 放下去了（原版 BlockItem.place） */
export function placed(x: number, y: number, z: number, s: number): void {
  const t = soundOf(s)
  soundAt(t.place, x, y, z, (t.volume + 1) / 2, t.pitch * 0.8)
}
/** 正在挖：每 4 tick 敲一声（原版 MultiPlayerGameMode.continueDestroyBlock） */
export function chipped(x: number, y: number, z: number, s: number): void {
  const t = soundOf(s)
  soundAt(t.hit, x, y, z, (t.volume + 1) / 8, t.pitch * 0.5)
}

const LID: Record<string, string> = { barrel: 'block.barrel', ender_chest: 'block.ender_chest', chest: 'block.chest', trapped_chest: 'block.chest' }
/** 箱子、木桶、潜影盒打开、关上（原版 ContainerOpenersCounter：第一个人打开、最后一个人关上才响） */
export function lid(x: number, y: number, z: number, s: number, open: boolean): void {
  const n = NAME_BY_BLOCK[BLOCK_OF[s]].slice(10)
  const id = n.endsWith('shulker_box') ? 'block.shulker_box' : LID[n]
  if (id) soundAt(`${id}.${open ? 'open' : 'close'}`, x, y, z, 0.5, within(0.9, 0.1))
}

/** 一格的方块还是那个方块，状态变了 */
export function changed(x: number, y: number, z: number, old: number, s: number): void {
  const b = BLOCK_OF[s]
  if (BLOCK_OF[old] !== b) return
  const name = NAME_BY_BLOCK[b]
  const on = (k: string): boolean | null => {
    const v = propOf(s, k)
    return v === undefined || v === propOf(old, k) ? null : v === 'true'
  }
  const set = setOf(name)
  if (set) {
    const open = on('open')
    // 门有两格，只响底下那一格的
    if (open !== null && propOf(s, 'half') !== 'upper') {
      const pair = name.endsWith('_trapdoor') ? set.trapdoor : name.endsWith('_door') ? set.door : name.endsWith('_fence_gate') ? set.gate : null
      if (pair) return soundAt(pair[open ? 0 : 1], x, y, z, 1, within(0.9, 0.1))
    }
    const powered = on('powered')
    if (powered !== null && name.endsWith('_button')) return soundAt(set.button[powered ? 0 : 1], x, y, z)
    if (powered !== null && name.endsWith('_pressure_plate')) return soundAt(set.plate[powered ? 0 : 1], x, y, z)
    if (name.endsWith('_weighted_pressure_plate')) {
      const [a, c] = [Number(propOf(old, 'power')), Number(propOf(s, 'power'))]
      if (a > 0 !== c > 0) return soundAt(set.plate[c > 0 ? 0 : 1], x, y, z)
    }
    return
  }
  switch (name) {
    case 'minecraft:lever': {
      const v = on('powered')
      if (v !== null) soundAt('block.lever.click', x, y, z, 0.3, v ? 0.6 : 0.5)
      return
    }
    case 'minecraft:comparator':
      if (propOf(old, 'mode') !== propOf(s, 'mode')) soundAt('block.comparator.click', x, y, z, 0.3, propOf(s, 'mode') === 'subtract' ? 0.55 : 0.5)
      return
    case 'minecraft:tripwire_hook': {
      const p = on('powered')
      const a = on('attached')
      if (p !== null) soundAt(`block.tripwire.click_${p ? 'on' : 'off'}`, x, y, z, 0.4, p ? 0.6 : 0.5)
      else if (a !== null) soundAt(`block.tripwire.${a ? 'attach' : 'detach'}`, x, y, z, 0.4, a ? 0.7 : 1.2 / within(0.9, 0.2))
      return
    }
    case 'minecraft:end_portal_frame':
      if (on('eye')) soundAt('block.end_portal_frame.fill', x, y, z)
      return
    case 'minecraft:campfire':
    case 'minecraft:soul_campfire':
      if (on('lit') === false) event('fizz', x, y, z)
  }
}

/**
 * 一件事一个声音（原版 levelEvent：服务端只发一个编号，声音是客户端放的，所以服务端的 jar 里没有音量音高，
 * 下面的数是照 1.21.4 客户端的行为写的，没有对照过）
 */
const EVENTS: Record<string, (at: P) => void> = {
  dispense: (p) => soundAt('block.dispenser.dispense', ...p),
  dry: (p) => soundAt('block.dispenser.dispense', ...p, 1, 1.2),
  launch: (p) => soundAt('block.dispenser.launch', ...p, 1, 1.2),
  /** 踩灭了火 */
  fizz: (p) => soundAt('block.fire.extinguish', ...p, 0.5, wobble(0.8, 2.6)),
  /** 岩浆碰到水、红石火把烧掉了 */
  lava: (p) => soundAt('block.lava.extinguish', ...p, 0.5, wobble(0.8, 2.6)),
  torch: (p) => soundAt('block.redstone_torch.burnout', ...p, 0.5, wobble(0.8, 2.6)),
  'anvil.destroy': (p) => soundAt('block.anvil.destroy', ...p, 1, within(0.9, 0.1)),
  'anvil.use': (p) => soundAt('block.anvil.use', ...p, 1, within(0.9, 0.1)),
  'anvil.land': (p) => soundAt('block.anvil.land', ...p, 0.3, within(0.9, 0.1)),
  /** 发射器喷火焰弹、烟花 */
  fireball: (p) => soundAt('entity.blaze.shoot', ...p, 2, wobble(0.2), 'hostile'),
  /** v41 */
  beaconOff: (p) => soundAt('block.beacon.deactivate', ...p),
  brew: (p) => soundAt('block.brewing_stand.brew', ...p),
  grind: (p) => soundAt('block.grindstone.use', ...p, 1, within(0.9, 0.1)),
  smith: (p) => soundAt('block.smithing_table.use', ...p, 1, within(0.9, 0.1)),
  splash: (p) => soundAt('entity.splash_potion.break', ...p, 1, within(0.9, 0.1), 'neutral'),
  gateway: (p) => soundAt('block.end_gateway.spawn', ...p, 10, (1 + (Math.random() - Math.random()) * 0.2) * 0.7)
}
export function event(name: string, x: number, y: number, z: number): void {
  EVENTS[name]?.([Math.floor(x), Math.floor(y), Math.floor(z)])
}
/** 生物的（原版 1015 到 1048 那些） */
export const mobEvent = (id: string, at: { x: number; y: number; z: number }, volume: number, source: Source = 'hostile', k = 0.2): void => sound(id, at, volume, wobble(k), source)
