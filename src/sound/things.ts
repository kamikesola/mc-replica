import { sound, soundAt, within, wobble } from './bus'

/**
 * 东西的声音（v37）：捡起来、吃、穿、坏了。数都是原版服务端里读的。
 */

type At = { x: number; y: number; z: number }

/** 捡到东西的“啵”（原版 take：高高低低的） */
export const picked = (at: At): void => sound('entity.item.pickup', at, 0.2, (Math.random() - Math.random()) * 1.4 + 2, 'players')
/** 吃到经验球 */
export const gotXp = (at: At): void => sound('entity.experience_orb.pickup', at, 0.1, (Math.random() - Math.random()) * 0.35 + 0.9, 'players')
/** 工具、盔甲用坏了 */
export const snapped = (at: At): void => sound('entity.item.break', at, 0.8, 0.8 + Math.random() * 0.4, 'players')

const EQUIP: [RegExp, string][] = [
  [/elytra$/, 'elytra'],
  [/_head$|_skull$|carved_pumpkin$|shield$/, 'generic'],
  [/^minecraft:(leather|chainmail|iron|golden|diamond|netherite|turtle)_/, '$']
]
/** 穿上 */
export function wore(item: string, at: At): void {
  for (const [re, name] of EQUIP) {
    const m = re.exec(item)
    if (!m) continue
    const kind = name === '$' ? ({ chainmail: 'chain', golden: 'gold' }[m[1]] ?? m[1]) : name
    return sound(`item.armor.equip_${kind}`, at, 1, 1, 'players')
  }
}

/**
 * 吃、喝（原版 Consumable.shouldEmitParticlesAndSounds、emitParticlesAndSounds）：过了两成多以后每 4 tick 一声；吃完打个嗝
 * done：已经吃了多少 tick
 */
export function munch(item: string, done: number, total: number, at: At): void {
  if (done <= Math.trunc(total * Math.fround(0.21875)) || (total - done) % 4 !== 0) return
  chew(item, at)
}
const drinks = (item: string) => /potion$|milk_bucket$|honey_bottle$/.test(item)
function chew(item: string, at: At): void {
  if (item === 'minecraft:honey_bottle') return sound('item.honey_bottle.drink', at, 0.5, 0.9 + Math.random() * 0.1, 'players')
  if (drinks(item)) return sound('entity.generic.drink', at, 0.5, 0.9 + Math.random() * 0.1, 'players')
  sound('entity.generic.eat', at, 0.5 + 0.5 * Math.floor(Math.random() * 2), wobble(0.2), 'players')
}
export function swallowed(item: string, at: At): void {
  chew(item, at)
  if (/potion$|milk_bucket$/.test(item)) return
  sound(drinks(item) ? 'item.honey_bottle.drink' : 'entity.generic.eat', at, 1, wobble(0.4), 'neutral')
  sound('entity.player.burp', at, 0.5, 0.9 + Math.random() * 0.1, 'players')
}

/** 桶、瓶子舀起来、倒下去：看手上的从什么变成什么 */
export function ladled(from: string, to: string, x: number, y: number, z: number): void {
  const name = (s: string) => s.replace(/^minecraft:/, '')
  const [a, b] = [name(from), name(to)]
  const inside = (s: string) => ({ lava_bucket: '_lava', powder_snow_bucket: '_powder_snow' })[s] ?? ''
  if (a === 'bucket') soundAt(`item.bucket.fill${inside(b)}`, x, y, z)
  else if (a.endsWith('_bucket')) soundAt(`item.bucket.empty${inside(a)}`, x, y, z)
  else if (a === 'glass_bottle') soundAt('item.bottle.fill', x, y, z)
  else if (b === 'glass_bottle') soundAt('item.bottle.empty', x, y, z)
}

/** 炸了：64 格外都听得见 */
export const boom = (at: At): void => sound('entity.generic.explode', at, 4, wobble(0.2) * 0.7)

/** 打雷：雷声多远都听得见，劈下来的那一声只有附近 */
export function thunder(at: At): void {
  sound('entity.lightning_bolt.thunder', at, 10000, within(0.8, 0.2), 'weather')
  sound('entity.lightning_bolt.impact', at, 2, within(0.5, 0.2), 'weather')
}

/** 箭扎进去、射中 */
export const struck = (at: At, crossbow = false): void => sound(crossbow ? 'item.crossbow.hit' : 'entity.arrow.hit', at, 1, 1.2 / within(0.9, 0.2), 'neutral')
