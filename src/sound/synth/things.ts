import type { Curve, Tape } from './dsp'
import { MATERIALS } from './materials'

/**
 * 其余的（v37）：门、箱子、活塞、水、火、爆炸、弓……。每个写一次，名字里带材料的（wooden_door）按材料选。
 */

type Make = (t: Tape) => void
const m = (name: string, force = 1, long = 0.5) => (t: Tape) => MATERIALS[name](t, force, long)

/** 合页“吱”一声：很慢的一下一下，过一个共鸣的木头或铁 */
const creak = (t: Tape, from: number, to: number, dur: number, metal: boolean, at = 0): void => {
  t.throat({ t: at, dur, f0: [[0, from], [0.5, (from + to) / 1.7], [1, to]], mouth: metal ? [[1300, 160, 1], [2700, 300, 0.7]] : [[620, 130, 1], [1350, 200, 0.6], [2400, 300, 0.25]], rough: 0.7, breath: 0.08, gain: 0.55, shape: [[0, 0], [0.2, 1], [0.8, 0.7], [1, 0]] })
}
const whoosh = (t: Tape, lo: number, hi: number, dur: number, at = 0, gain = 1): void => {
  t.hiss({ t: at, dur, lo: [[0, lo], [0.45, lo * 1.8], [1, lo]], hi: [[0, hi * 0.5], [0.45, hi], [1, hi * 0.4]], shape: [[0, 0], [0.4, 1], [1, 0]], gain })
}
const bubble = (t: Tape, at: number, f: number, dur = 0.05, gain = 1): void => void t.ring({ t: at, f, partials: [1], decay: dur, bend: [[0, 0.8], [1, 1.9]], gain })
const bubbles = (t: Tape, dur: number, n: number, lo: number, hi: number, gain = 0.5): void => {
  for (let i = 0; i < n; i++) bubble(t, t.any(0, dur), t.any(lo, hi), t.any(0.02, 0.07), gain * t.any(0.3, 1))
}
const splash = (t: Tape, big: number): void => {
  t.hiss({ dur: 0.35 + 0.5 * big, lo: 250, hi: [[0, 1600], [0.12, 6500], [1, 1300]], attack: 0.01, fall: 2.4, gain: 0.8 })
  t.hiss({ dur: 0.16, lo: 60, hi: 380, fall: 2, gain: big })
  bubbles(t, 0.3 + 0.4 * big, 12 + 16 * big, 350, 1600)
}
const bell = (t: Tape, at: number, f: number, decay = 0.7, gain = 1): void => void t.ring({ t: at, f, partials: [1, 2.01, 3.02, 5.1], decay, damp: 0.9, gain })
const click = (t: Tape, f: number, gain = 1): void => {
  t.ring({ f: t.near(f, 0.03), partials: [1, 2.3, 3.7], decay: 0.035, gain })
  t.hiss({ dur: 0.008, lo: 900, fall: 2, gain: gain * 0.5 })
}
const teleport = (t: Tape, dur = 0.7): void => {
  for (let i = 0; i < 5; i++) t.ring({ t: i * 0.03, f: t.any(260, 700), partials: [1, 1.5, 2.02], decay: dur, bend: [[0, 1.9], [0.5, 1], [1, 0.45]], gain: 0.5 })
  whoosh(t, 400, 3200, dur, 0, 0.5)
  t.echo(0.4, 1.1)
}
const explosion = (t: Tape, dur: number, hi: number): void => {
  t.hiss({ dur: 0.05, lo: 200, hi: 6000, fall: 1.5, gain: 1.2 })
  t.hiss({ dur, hi: [[0, hi], [0.15, hi * 0.5], [1, 130]], attack: 0.004, fall: 2.6, gain: 2.4 })
  t.ring({ f: 62, partials: [1, 1.6], decay: dur * 0.6, bend: [[0, 1.5], [0.3, 1], [1, 0.7]], gain: 2 })
  t.grains({ t: 0.08, dur: dur * 0.7, n: 60, lo: 200, hi: 1800, each: 0.012, gain: 0.8, fall: 2 })
  t.echo(0.3, 1.8)
}
const sizzle = (t: Tape, dur: number): void => {
  t.hiss({ dur, lo: 2600, hi: 9500, attack: 0.006, fall: 1.8, gain: 1 })
  t.grains({ dur: dur * 0.8, n: 30, lo: 1500, hi: 6000, each: 0.004, gain: 0.7 })
}
const swing = (t: Tape, lo: number, hi: number, dur: number, thump: number): void => {
  whoosh(t, lo, hi, dur, 0, 0.7)
  if (thump) t.hiss({ t: dur * 0.3, dur: 0.11, lo: 70, hi: 900, fall: 2.5, gain: thump })
}
const flap = (t: Tape, hi: number, dur: number): void => {
  t.hiss({ dur, lo: 60, hi: [[0, hi * 0.4], [0.3, hi], [1, hi * 0.3]], shape: [[0, 0], [0.25, 1], [0.5, 0.4], [0.65, 0.6], [1, 0]] })
  t.grains({ dur: dur * 0.6, n: 8, lo: 600, hi: 2400, each: 0.01, gain: 0.4 })
}

/** 从上往下找，第一个对得上的 */
export const THINGS: [RegExp, seconds: number, make: Make, variants?: number][] = [
  // v38：船、盾牌、三叉戟
  [/boat\.paddle_water/, 0.5, (t) => { t.hiss({ dur: 0.34, lo: 260, hi: [[0, 900], [0.3, 3400], [1, 700]], attack: 0.05, fall: 2, gain: 0.7 }); bubbles(t, 0.28, 9, 380, 1300, 0.45); m('wood', 0.4, 0.2)(t) }, 4],
  [/boat\.paddle_land/, 0.4, (t) => { m('wood', 0.8, 0.3)(t); t.grains({ t: 0.03, dur: 0.24, n: 34, lo: 500, hi: 3200, each: 0.012, gain: 0.7, fall: 1.6 }) }, 3],
  [/shield\.block/, 0.35, (t) => { m('wood', 1.2, 0.35)(t); t.hiss({ dur: 0.07, lo: 90, hi: 1100, fall: 2.5, gain: 1.4 }); t.ring({ t: 0.004, f: t.near(410, 0.04), partials: [1, 2.6, 4.1], decay: 0.09, gain: 0.5 }) }, 4],
  [/trident\.throw/, 0.4, (t) => { whoosh(t, 420, 3600, 0.3); t.ring({ t: 0.02, f: t.near(620, 0.03), partials: [1, 2.4, 3.9], decay: 0.16, gain: 0.35 }) }, 2],
  [/trident\.hit_ground/, 0.6, (t) => { m('metal', 0.9, 0.4)(t); t.hiss({ dur: 0.06, lo: 90, hi: 1500, fall: 2.4, gain: 1.2 }); t.ring({ f: t.near(300, 0.03), partials: [1, 2.7, 5.1], decay: 0.34, gain: 0.45 }) }, 3],
  [/trident\.hit$/, 0.4, (t) => { t.hiss({ dur: 0.1, lo: 70, hi: 1300, fall: 2.4, gain: 1.4 }); t.ring({ f: t.near(520, 0.04), partials: [1, 2.3, 3.8], decay: 0.14, gain: 0.5 }) }, 3],
  [/trident\.return/, 0.9, (t) => { for (let i = 0; i < 4; i++) bell(t, i * 0.09, 520 * [1, 1.19, 1.5, 1.78][i], 0.45, 0.4); whoosh(t, 700, 4200, 0.7, 0, 0.4) }, 2],
  [/trident\.riptide/, 1.2, (t) => { splash(t, 0.8); whoosh(t, 240, 2600, 1, 0, 1.1); bubbles(t, 0.9, 22, 300, 1500, 0.5) }, 2],
  [/trident\.thunder/, 2.4, (t) => { explosion(t, 1.8, 2600); t.ring({ f: 180, partials: [1, 2.7, 4.4], decay: 1.1, gain: 0.5 }) }],
  // 开关
  [/^block\.(iron|copper)_(door|trapdoor)\.(open|close)/, 0.7, (t) => { creak(t, 90, 140, 0.25, true); m('metal', 1, 0.4)(t); t.hiss({ t: 0.2, dur: 0.12, lo: 80, hi: 1400, gain: 1.2 }) }, 2],
  [/_(door|trapdoor)\.open/, 0.55, (t) => { creak(t, 48, 92, 0.3, false); t.hiss({ dur: 0.05, lo: 100, hi: 1200, gain: 0.7 }) }, 3],
  [/_(door|trapdoor)\.close/, 0.5, (t) => { creak(t, 92, 60, 0.16, false); t.ring({ t: 0.15, f: 120, partials: [1, 1.7, 2.9], decay: 0.16, gain: 1.3 }); t.hiss({ t: 0.15, dur: 0.08, lo: 80, hi: 1500, gain: 1.2 }) }, 3],
  [/fence_gate\.(open|close)/, 0.4, (t) => { creak(t, 70, 110, 0.13, false); t.ring({ t: 0.1, f: 210, partials: [1, 1.6, 2.7], decay: 0.12, gain: 1 }) }, 2],
  [/^block\.(chest|barrel)\.open/, 0.75, (t) => { creak(t, 38, 74, 0.5, false); t.ring({ f: 150, partials: [1, 1.6, 2.7], decay: 0.12, gain: 0.7 }) }, 2],
  [/^block\.(chest|barrel)\.close/, 0.55, (t) => { creak(t, 76, 50, 0.2, false); t.ring({ t: 0.18, f: 112, partials: [1, 1.6, 2.7, 4], decay: 0.18, gain: 1.4 }); t.hiss({ t: 0.18, dur: 0.07, lo: 70, hi: 900, gain: 1.2 }) }, 2],
  [/^block\.ender_chest\./, 1, (t) => { creak(t, 40, 66, 0.4, false); teleport(t, 0.5) }],
  [/shulker(_box)?\.(open|close)/, 0.5, (t) => { creak(t, 58, 86, 0.22, false); m('bone', 0.7, 0.3)(t) }],
  [/button\.click_on|lever\.click|comparator\.click|tripwire\.click_on/, 0.12, (t) => click(t, 1150)],
  [/button\.click_off|tripwire\.click_off/, 0.12, (t) => click(t, 860)],
  [/pressure_plate\.click_(on|off)/, 0.14, (t) => { click(t, 700); t.hiss({ dur: 0.03, lo: 100, hi: 900, gain: 0.8 }) }],
  [/tripwire\.(attach|detach)/, 0.12, (t) => click(t, 1500, 0.8)],
  [/dispenser\.(dispense|fail)/, 0.14, (t) => { click(t, 900); t.hiss({ dur: 0.05, lo: 200, hi: 1500, gain: 0.6 }) }],
  [/dispenser\.launch|snowball\.throw|egg\.throw|pearl\.throw|potion\.throw|experience_bottle\.throw|ender_eye\.launch|fishing_bobber\.throw|witch\.throw/, 0.3, (t) => swing(t, 350, 1900, 0.22, 0), 2],
  [/fishing_bobber\.retrieve/, 0.5, (t) => { for (let i = 0; i < 9; i++) t.ring({ t: i * 0.045, f: 1500 + i * 60, partials: [1, 2.2], decay: 0.03, gain: 0.7 }) }],
  [/piston\.(extend|contract)/, 0.45, (t) => { t.hiss({ dur: 0.32, lo: 300, hi: [[0, 1000], [0.5, 2600], [1, 700]], shape: [[0, 0], [0.1, 1], [0.7, 0.6], [1, 0]], gain: 0.7 }); t.ring({ t: 0.26, f: 95, partials: [1, 1.7, 3.1], decay: 0.12, gain: 1.4 }); t.hiss({ dur: 0.04, lo: 200, hi: 1800 }) }],
  // 工作台一类
  [/anvil\.(use|land|place|hit|fall)/, 1.6, (t) => { for (const at of [0, 0.34]) t.ring({ t: at, f: t.near(620, 0.02), partials: [1, 1.51, 2.76, 3.9, 5.4, 7.1], decay: 1, damp: 0.35, gain: 1 }) }, 2],
  [/anvil\.(destroy|break)/, 1.3, (t) => { m('anvil', 1, 1)(t); m('rubble', 1, 1)(t) }],
  [/grindstone\.use/, 1.1, (t) => { t.hiss({ dur: 1, lo: 1500, hi: 6500, shape: [[0, 0], [0.1, 1], [0.45, 0.6], [0.55, 1], [1, 0]] }); t.throat({ dur: 1, f0: [[0, 60], [0.5, 95], [1, 55]], mouth: [[500, 200, 1], [1800, 300, 0.6]], rough: 0.6, gain: 0.5 }) }],
  [/smithing_table\.use/, 1, (t) => { for (const at of [0, 0.19, 0.44]) { t.ring({ t: at, f: t.near(830, 0.05), partials: [1, 1.5, 2.7, 4], decay: 0.4, gain: 1 }); t.hiss({ t: at, dur: 0.02, lo: 500, hi: 5000 }) } }],
  [/enchantment_table\.use/, 2, (t) => { [523, 622, 784, 932, 1175, 1568].forEach((f, i) => bell(t, i * 0.09, f * t.near(1, 0.01), 1.1, 0.5)); whoosh(t, 500, 5000, 1.3, 0, 0.25); t.echo(0.5, 1.6) }],
  [/brewing_stand\.brew/, 1.2, (t) => { bubbles(t, 0.9, 40, 260, 900); t.hiss({ dur: 0.9, lo: 1800, hi: 6000, shape: [[0, 0], [0.3, 0.5], [1, 0]], gain: 0.4 }) }],
  [/composter|bone_meal/, 0.35, (t) => m('crisp', 1, 0.6)(t), 2],
  // v41：凋灵出来了（一口低钟，拖着长长的尾巴）；吐头颅；撞碎方块。信标：亮起来、嗡嗡、选好了、灭了
  [/wither\.spawn/, 5.5, (t) => { [55, 58.3, 82.5, 110].forEach((f, i) => t.ring({ t: i * 0.04, f, partials: [1, 2.01, 2.9, 4.2, 5.4], decay: 4.4, damp: 0.5, gain: 0.9 })); t.throat({ t: 0.3, dur: 3.2, f0: [[0, 60], [0.3, 104], [1, 48]], mouth: [[[[0, 320], [0.3, 760], [1, 300]], 120, 1], [1500, 260, 0.4]], rough: 0.8, breath: 0.4, shape: [[0, 0], [0.2, 1], [1, 0]], gain: 0.8 }); explosion(t, 1.6, 700); t.echo(0.6, 3.6, 0.75) }],
  [/wither\.shoot/, 0.9, (t) => { whoosh(t, 110, 1500, 0.7); m('bone', 0.8, 0.3)(t); t.throat({ dur: 0.45, f0: [[0, 190], [1, 90]], mouth: [[520, 130, 1], [1300, 220, 0.5]], rough: 0.7, breath: 0.4, gain: 0.6 }) }, 2],
  [/wither\.break_block/, 1, (t) => { m('brick', 1.2, 0.9)(t); m('gravel', 1.1, 0.9)(t); t.hiss({ dur: 0.3, lo: 50, hi: 600, fall: 2, gain: 1.2 }) }, 2],
  [/beacon\.activate/, 2.6, (t) => { [220, 330, 440, 660].forEach((f, i) => t.ring({ t: i * 0.16, f, partials: [1, 2, 3], decay: 1.8, bend: [[0, 0.8], [0.3, 1], [1, 1]], gain: 0.5 })); whoosh(t, 200, 3600, 1.4, 0, 0.35); t.echo(0.45, 1.8) }],
  [/beacon\.deactivate/, 2.2, (t) => { [440, 330, 220].forEach((f, i) => t.ring({ t: i * 0.16, f, partials: [1, 2, 3], decay: 1.3, bend: [[0, 1], [1, 0.6]], gain: 0.5 })); t.hiss({ dur: 1.4, lo: 150, hi: [[0, 2600], [1, 300]], shape: [[0, 0.8], [1, 0]], gain: 0.3 }); t.echo(0.4, 1.6) }],
  [/beacon\.power_select/, 1.8, (t) => { [659, 988, 1319].forEach((f, i) => bell(t, i * 0.07, f, 1.3, 0.7)); whoosh(t, 400, 4200, 0.9, 0, 0.25); t.echo(0.5, 1.6) }],
  [/beacon\.ambient/, 3, (t) => { for (const f of [110, 165.4, 220.6]) t.ring({ t: 0.2, f, partials: [1, 2], decay: 2.2, bend: [[0, 0.98], [0.5, 1.02], [1, 0.98]], gain: 0.5 }); t.hiss({ dur: 3, lo: 180, hi: 1100, shape: [[0, 0], [0.5, 1], [1, 0]], gain: 0.4 }) }],
  // v40：村子
  [/bell\.use/, 3.2, (t) => { t.ring({ f: t.near(612, 0.01), partials: [0.5, 1, 1.19, 1.5, 2, 2.74, 3.76], decay: 2.6, damp: 0.8, gain: 1 }); t.hiss({ dur: 0.02, lo: 900, hi: 7000, gain: 0.5 }); t.echo(0.25, 1.4) }, 2],
  [/iron_golem\.repair/, 0.7, (t) => { for (const at of [0, 0.13]) t.ring({ t: at, f: t.near(880, 0.08), partials: [1, 1.5, 2.6, 4.2], decay: 0.4, gain: 0.8 }); m('gravel', 0.4, 0.2)(t) }, 2],
  [/iron_golem\.damage/, 0.6, (t) => { m('metal', 1, 0.4)(t); m('gravel', 0.9, 0.7)(t); creak(t, 60, 120, 0.35, false) }, 2],
  [/iron_golem\.attack/, 0.5, (t) => { swing(t, 200, 1100, 0.18, 0.8); t.ring({ t: 0.1, f: t.near(150, 0.1), partials: [1, 1.6, 2.7], decay: 0.25, gain: 0.9 }) }, 2],
  [/zombie_villager\.cure/, 2.6, (t) => { bubbles(t, 1.6, 26, 220, 900, 0.7); t.hiss({ dur: 2.4, lo: 900, hi: 5200, shape: [[0, 0], [0.1, 1], [1, 0]], gain: 0.5 }) }],
  [/zombie_villager\.converted/, 2.2, (t) => { t.throat({ dur: 1.2, f0: [[0, 90], [0.5, 120], [1, 165]], mouth: [[[[0, 520], [1, 300]], 130, 1], [1100, 200, 0.6]], rough: 0.7, breath: 0.4 }); [523, 784].forEach((f, i) => bell(t, 1.1 + i * 0.12, f, 0.9, 0.5)) }],
  [/zombie\.infect/, 1.2, (t) => { t.throat({ dur: 0.9, f0: [[0, 170], [0.4, 120], [1, 70]], mouth: [[430, 140, 1], [950, 220, 0.7]], rough: 1, breath: 0.6 }); m('mud', 0.8, 0.5)(t) }, 2],
  // 村民干活：每样活的家伙不一样
  [/villager\.work_(armorer|toolsmith|weaponsmith)/, 0.9, (t) => { for (const at of [0, 0.24, 0.48]) t.ring({ t: at, f: t.near(980, 0.06), partials: [1, 1.52, 2.7, 4.3], decay: 0.3, gain: 0.8 }); if (t.r() < 0.4) t.hiss({ t: 0.5, dur: 0.35, lo: 1500, hi: 7000, gain: 0.5 }) }, 3],
  [/villager\.work_(butcher|fisherman)/, 0.8, (t) => { bubbles(t, 0.6, 12, 260, 800, 0.8); t.hiss({ dur: 0.6, lo: 1800, hi: 6500, gain: 0.35 }) }, 2],
  [/villager\.work_(cleric)/, 1, (t) => { bubbles(t, 0.8, 18, 380, 1300, 0.9); bell(t, 0.1, 1175, 0.5, 0.25) }, 2],
  [/villager\.work_(cartographer|librarian)/, 0.7, (t) => { for (const at of [0, 0.22]) t.hiss({ t: at, dur: 0.2, lo: 900, hi: 6500, shape: [[0, 0], [0.3, 1], [0.5, 0.4], [0.7, 0.8], [1, 0]], gain: 0.8 }) }, 3],
  [/villager\.work_(farmer)/, 0.6, (t) => { m('gravel', 0.8, 0.6)(t); m('crisp', 0.7, 0.6)(t) }, 3],
  [/villager\.work_(fletcher|shepherd|leatherworker)/, 0.7, (t) => { for (const at of [0, 0.25]) t.hiss({ t: at, dur: 0.18, lo: 400, hi: 3400, shape: [[0, 0], [0.4, 1], [1, 0]], gain: 0.8 }); click(t, 520, 0.8) }, 3],
  [/villager\.work_/, 0.9, (t) => { for (let i = 0; i < 5; i++) t.hiss({ t: i * 0.16, dur: 0.14, lo: 500, hi: 3800, shape: [[0, 0], [0.5, 1], [1, 0]], gain: 0.8 }) }, 3],
  [/hoe\.till|\.plant$|pick_berries|growing_plant/, 0.35, (t) => { m('gravel', 0.8, 0.5)(t); m('crisp', 0.5, 0.4)(t) }, 2],
  [/item_frame\.(place|add_item)/, 0.25, (t) => m('lightwood', 0.8, 0.3)(t), 2],
  [/item_frame\.(break|remove_item)/, 0.3, (t) => m('lightwood', 1, 0.8)(t), 2],
  [/item_frame\.rotate_item/, 0.12, (t) => click(t, 620)],
  // 水、岩浆、火
  [/water\.ambient/, 2.4, (t) => { t.hiss({ dur: 2.4, lo: 350, hi: 2200, shape: [[0, 0], [0.2, 0.5], [0.8, 0.5], [1, 0]], gain: 0.35 }); bubbles(t, 2.2, 70, 300, 1300, 0.35) }, 2],
  [/lava\.ambient/, 1.8, (t) => { t.hiss({ dur: 1.8, lo: 50, hi: 420, shape: [[0, 0], [0.4, 1], [1, 0]], gain: 1 }); bubbles(t, 1.5, 14, 90, 240, 1) }, 2],
  [/lava\.pop/, 0.25, (t) => { bubble(t, 0, t.any(150, 260), 0.12, 1); t.hiss({ dur: 0.06, lo: 200, hi: 1800, gain: 0.4 }) }, 3],
  [/lava\.extinguish|fire\.extinguish|extinguish_fire|generic\.burn|redstone_torch\.burnout/, 0.7, (t) => sizzle(t, 0.6)],
  [/fire\.ambient|campfire\.crackle|candle\.ambient|furnace\.fire_crackle|blastfurnace|smoker/, 1.6, (t) => { t.hiss({ dur: 1.6, lo: 120, hi: 900, shape: [[0, 0], [0.2, 0.7], [0.8, 0.6], [1, 0]], gain: 0.45 }); t.grains({ dur: 1.5, n: 26, lo: 900, hi: 5500, each: 0.006, gain: 1.3, fall: 0.2 }) }, 3],
  [/flintandsteel/, 0.25, (t) => { t.hiss({ dur: 0.05, lo: 2500, fall: 1.5 }); t.ring({ f: 2600, partials: [1, 1.6, 2.5], decay: 0.12, gain: 0.5 }); t.grains({ t: 0.03, dur: 0.12, n: 10, lo: 2000, hi: 7000, gain: 0.7 }) }, 2],
  [/firecharge|blaze\.shoot|dragon_fireball\.explode|ender_dragon\.shoot|ghast\.shoot/, 0.9, (t) => { whoosh(t, 140, 2600, 0.75); t.hiss({ dur: 0.2, lo: 80, hi: 700, gain: 1 }); t.grains({ dur: 0.6, n: 20, lo: 800, hi: 3500, gain: 0.5 }) }, 2],
  [/blaze\.burn/, 1.3, (t) => { t.hiss({ dur: 1.3, lo: 160, hi: 1100, shape: [[0, 0], [0.3, 1], [0.6, 0.6], [1, 0]] }); t.grains({ dur: 1.1, n: 12, lo: 900, hi: 3800, gain: 0.7 }) }, 2],
  [/bucket\.fill_lava|bucket\.empty_lava/, 0.8, (t) => { t.hiss({ dur: 0.6, lo: 60, hi: 700, attack: 0.03, fall: 1.4, gain: 1.4 }); bubbles(t, 0.6, 16, 120, 380, 0.9) }],
  [/bucket\..*powder_snow/, 0.4, (t) => m('snow', 1, 1)(t)],
  [/bucket\.fill|bottle\.fill/, 0.6, (t) => { for (let i = 0; i < 16; i++) bubble(t, i * 0.028, 380 + i * 42 + t.any(-40, 40), 0.05, 0.7); t.hiss({ dur: 0.45, lo: 500, hi: 3000, attack: 0.03, fall: 1.3, gain: 0.4 }) }, 2],
  [/bucket\.empty|bottle\.empty|cow\.milk/, 0.7, (t) => { for (let i = 0; i < 16; i++) bubble(t, i * 0.032, 980 - i * 36 + t.any(-50, 50), 0.05, 0.6); t.hiss({ dur: 0.55, lo: 400, hi: 3500, attack: 0.02, fall: 1.4, gain: 0.55 }) }, 2],
  [/splash\.high_speed/, 1.1, (t) => splash(t, 1), 2],
  [/fishing_bobber\.splash/, 0.6, (t) => splash(t, 0.3), 2],
  [/\.splash$/, 0.8, (t) => splash(t, 0.5), 2],
  [/\.swim$|step_water/, 0.6, (t) => { t.hiss({ dur: 0.5, lo: 250, hi: [[0, 700], [0.4, 2400], [1, 700]], shape: [[0, 0], [0.35, 1], [1, 0]], gain: 0.6 }); bubbles(t, 0.4, 10, 300, 1000) }, 4],
  [/underwater\.enter/, 1.2, (t) => { splash(t, 0.8); t.hiss({ t: 0.15, dur: 1, lo: 40, hi: 300, shape: [[0, 0], [0.3, 1], [1, 0]], gain: 1.4 }) }],
  [/underwater\.exit/, 0.8, (t) => { bubbles(t, 0.4, 20, 400, 1700); splash(t, 0.3) }],
  // 炸
  [/lightning_bolt\.thunder/, 5, (t) => { t.hiss({ dur: 5, hi: [[0, 1500], [0.08, 500], [1, 90]], shape: [[0, 0], [0.01, 1], [0.08, 0.5], [0.16, 0.95], [0.27, 0.5], [0.38, 0.75], [0.6, 0.3], [1, 0]], gain: 3 }); t.hiss({ dur: 0.5, lo: 400, hi: 4500, fall: 3, gain: 0.8 }); t.echo(0.5, 3.6, 0.75) }, 3],
  [/lightning_bolt\.impact/, 1.4, (t) => { t.hiss({ dur: 0.06, lo: 1200, fall: 1 }); explosion(t, 1.1, 3200) }],
  [/generic\.explode|firework_rocket\.(blast|large_blast)/, 2.2, (t) => explosion(t, 1.9, 1700), 4],
  [/wind_burst|wind_charge/, 0.9, (t) => whoosh(t, 200, 2400, 0.85)],
  [/tnt\.primed|creeper\.primed/, 1.5, (t) => { t.hiss({ dur: 1.5, lo: 1800, hi: 8000, shape: [[0, 0], [0.03, 1], [0.8, 0.8], [1, 0]] }); t.grains({ dur: 1.4, n: 50, lo: 2200, hi: 7000, gain: 0.5, fall: 0 }) }],
  [/firework_rocket\.launch/, 1.3, (t) => { t.hiss({ dur: 1.2, lo: [[0, 500], [1, 2600]], hi: [[0, 3000], [1, 9000]], attack: 0.01, fall: 1.4 }); t.hiss({ dur: 0.12, lo: 100, hi: 900, gain: 0.8 }) }],
  // 传送、门
  [/portal\.ambient/, 3, (t) => { for (let i = 0; i < 5; i++) t.throat({ t: i * 0.3, dur: 1.7, f0: [[0, t.any(70, 160)], [0.5, t.any(100, 230)], [1, t.any(60, 130)]], mouth: [[[[0, t.any(400, 900)], [1, t.any(700, 1600)]], 90, 1]], breath: 0.5, shape: [[0, 0], [0.5, 1], [1, 0]], shake: [3, 0.12, 0.3], gain: 0.7 }); t.echo(0.6, 2) }, 2],
  [/portal\.trigger|portal\.travel/, 4.2, (t) => { for (let i = 0; i < 7; i++) t.ring({ t: i * 0.22, f: t.any(140, 420), partials: [1, 1.51, 2.2], decay: 2.6, bend: [[0, 0.7], [0.5, 1.7], [1, 0.8]], gain: 0.5 }); t.hiss({ dur: 4, lo: 120, hi: [[0, 400], [0.6, 2600], [1, 500]], shape: [[0, 0], [0.6, 1], [1, 0]], gain: 0.5 }); t.echo(0.5, 2.4) }],
  [/end_portal\.spawn/, 5, (t) => { for (let i = 0; i < 6; i++) t.ring({ t: i * 0.12, f: 98 * [1, 1.5, 2, 2.4, 3, 4][i], partials: [1, 2, 3.01, 4.2], decay: 3.8, damp: 0.5, gain: 0.8 }); explosion(t, 1.4, 900); t.echo(0.6, 3.4, 0.75) }],
  [/end_portal_frame\.fill/, 1.2, (t) => { m('brick', 1, 0.4)(t); bell(t, 0.05, 740, 0.9, 0.7); bell(t, 0.12, 1108, 0.8, 0.5); t.echo(0.4, 1.4) }],
  [/end_gateway/, 3, (t) => { teleport(t, 1.6); explosion(t, 1.2, 1200) }],
  [/teleport/, 1.1, (t) => teleport(t), 2],
  // 打
  [/attack\.sweep/, 0.35, (t) => swing(t, 700, 4800, 0.28, 0), 3],
  [/attack\.(knockback|strong)/, 0.35, (t) => swing(t, 260, 1700, 0.14, 1.5), 3],
  [/attack\.crit/, 0.35, (t) => { swing(t, 400, 2600, 0.12, 1.3); t.grains({ t: 0.04, dur: 0.14, n: 12, lo: 1200, hi: 4500, gain: 0.8 }) }, 3],
  [/attack\.(weak|nodamage)/, 0.25, (t) => swing(t, 300, 1300, 0.16, 0.5), 3],
  [/thorns/, 0.35, (t) => { m('crisp', 1, 0.5)(t); t.ring({ f: 1900, partials: [1, 1.7], decay: 0.12, gain: 0.5 }) }, 2],
  [/arrow\.shoot|skeleton\.shoot|crossbow\.shoot/, 0.4, (t) => { t.ring({ f: t.near(155, 0.06), partials: [1, 2.02, 3.1, 4.2], decay: 0.2, bend: [[0, 1.5], [0.2, 1], [1, 0.95]], gain: 1 }); swing(t, 600, 4200, 0.25, 0) }, 2],
  [/arrow\.hit|crossbow\.hit/, 0.35, (t) => { m('wood', 1, 0.1)(t); t.ring({ t: 0.01, f: t.near(260, 0.1), partials: [1, 1.9], decay: 0.25, bend: [[0, 1.1], [1, 1]], gain: 0.5 }) }, 4],
  [/crossbow\.(loading_start|loading_middle|quick_charge)/, 0.5, (t) => creak(t, 45, 85, 0.42, false), 2],
  [/crossbow\.loading_end/, 0.2, (t) => { click(t, 760, 1.2); m('wood', 0.8, 0.1)(t) }],
  [/shulker\.shoot|shulker_bullet/, 0.45, (t) => { t.ring({ f: t.near(420, 0.1), partials: [1, 1.5, 2.1], decay: 0.35, bend: [[0, 1.7], [1, 0.6]], gain: 1 }); m('bone', 0.6, 0.2)(t) }, 2],
  [/item\.break|shield\.break/, 0.45, (t) => { m('metal', 1, 0.1)(t); m('gravel', 1, 0.6)(t); t.hiss({ dur: 0.05, lo: 800, hi: 6000 }) }],
  [/equip_(leather|generic|elytra|wolf|turtle)/, 0.35, (t) => { t.hiss({ dur: 0.28, lo: 200, hi: 2600, shape: [[0, 0], [0.2, 1], [0.45, 0.4], [0.65, 0.8], [1, 0]] }) }, 2],
  [/equip_(chain)/, 0.4, (t) => m('chain', 1, 1)(t), 2],
  [/equip_/, 0.5, (t) => { for (const at of [0, 0.09]) t.ring({ t: at, f: t.near(900, 0.12), partials: [1, 1.5, 2.8, 4.1], decay: 0.24, gain: 0.7 }); t.hiss({ dur: 0.2, lo: 600, hi: 4000, attack: 0.02, gain: 0.5 }) }, 3],
  // 人
  [/item\.pickup/, 0.1, (t) => bubble(t, 0, 420, 0.07, 1)],
  [/experience_orb\.pickup/, 0.9, (t) => { bell(t, 0, 1318, 0.7, 0.9); bell(t, 0.01, 1976, 0.5, 0.4) }],
  [/player\.levelup/, 2, (t) => { [392, 523, 659, 784, 1047].forEach((f, i) => bell(t, i * 0.085, f, 1.2, 0.8)); t.echo(0.4, 1.6) }],
  [/generic\.eat/, 0.2, (t) => { m('crisp', 1, 0.2)(t); m('mud', 0.6, 0)(t) }, 3],
  [/\.drink$/, 0.28, (t) => { bubble(t, 0, t.any(230, 300), 0.09, 1); bubble(t, 0.07, t.any(300, 380), 0.08, 0.8); t.hiss({ dur: 0.14, lo: 200, hi: 1200, attack: 0.02, gain: 0.5 }) }, 3],
  [/player\.burp/, 0.5, (t) => void t.throat({ dur: 0.42, f0: [[0, 95], [0.4, 78], [1, 60]], mouth: [[480, 110, 1], [940, 160, 0.6]], rough: 0.8, breath: 0.15 })],
  [/small_fall/, 0.25, (t) => { t.hiss({ dur: 0.12, lo: 60, hi: 800, fall: 2.4, gain: 1.4 }); m('gravel', 0.4, 0.1)(t) }, 2],
  [/big_fall/, 0.45, (t) => { t.hiss({ dur: 0.25, lo: 50, hi: 700, fall: 2.2, gain: 2 }); m('bone', 1, 0.6)(t) }, 2],
  [/sheep\.shear|\.shear$|shears/, 0.4, (t) => { for (const at of [0, 0.15]) { t.hiss({ t: at, dur: 0.09, lo: 2600, hi: 9000, shape: [[0, 0], [0.7, 1], [1, 0]] }); t.ring({ t: at + 0.08, f: 3100, partials: [1, 1.4], decay: 0.07, gain: 0.6 }) } }],
  [/chicken\.egg/, 0.12, (t) => bubble(t, 0, 330, 0.09, 1)],
  [/ender_eye\.death/, 0.8, (t) => { m('glass', 1, 0.8)(t); bell(t, 0, 660, 0.5, 0.4) }],
  [/splash_potion\.break|splash_potion|lingering/, 0.6, (t) => { m('glass', 1, 1)(t); bubbles(t, 0.3, 8, 500, 1500, 0.4) }, 2],
  // 生物身上发出来的
  // v39：马、狼、猫
  // v50：骆驼：冲出去喘一口粗气，歇好了轻轻哼一下；坐下、站起来是一身重东西挪动
  // v51：拴绳打结、松开；羊驼吐口水、铺地毯；雪傀儡扔雪球、剪南瓜；商人喝东西、隐身
  [/leash_knot\.place/, 0.35, (t) => { t.hiss({ dur: 0.2, lo: 300, hi: 2600, shape: [[0, 0], [0.3, 1], [0.6, 0.4], [1, 0]] }); click(t, 420, 0.6) }, 2],
  [/leash_knot\.break/, 0.3, (t) => { t.hiss({ dur: 0.12, lo: 400, hi: 3400, fall: 2, gain: 0.9 }); t.hiss({ t: 0.1, dur: 0.14, lo: 200, hi: 1500, fall: 1.6, gain: 0.5 }) }, 2],
  [/llama\.spit/, 0.4, (t) => { t.throat({ dur: 0.12, f0: [[0, 210], [1, 150]], mouth: [[420, 150, 1], [1300, 260, 0.6]], rough: 0.7, breath: 0.9, gain: 0.7 }); t.hiss({ t: 0.09, dur: 0.16, lo: 900, hi: 7200, fall: 2.4, gain: 1.3 }) }, 2],
  [/llama\.swag/, 0.45, (t) => { t.hiss({ dur: 0.3, lo: 250, hi: 1900, shape: [[0, 0], [0.25, 1], [0.6, 0.4], [1, 0]] }); m('sand', 0.3, 0)(t) }],
  [/llama\.step/, 0.18, (t) => t.hiss({ dur: 0.06, lo: 90, hi: 1300, fall: 2.4, gain: 1 }), 4],
  [/snow_golem\.shoot/, 0.3, (t) => { swing(t, 350, 1900, 0.2, 0); m('snow', 0.5, 0)(t) }, 2],
  [/snow_golem\.shear/, 0.4, (t) => { for (const at of [0, 0.14]) t.ring({ t: at, f: t.near(2300, 0.06), partials: [1, 1.7, 2.9], decay: 0.09, gain: 0.7 }); m('crisp', 0.5, 0.3)(t) }, 2],
  [/wandering_trader\.drink_(milk|potion)/, 0.28, (t) => { bubble(t, 0, t.any(230, 300), 0.09, 1); bubble(t, 0.07, t.any(300, 380), 0.08, 0.8) }, 3],
  [/wandering_trader\.(dis|re)appeared/, 1.1, (t) => { t.hiss({ dur: 0.9, lo: 700, hi: 5200, shape: [[0, 0], [0.4, 1], [1, 0]], gain: 0.5 }); [660, 990, 1320].forEach((f, i) => bell(t, i * 0.09, f, 0.5, 0.2)) }],
  [/camel\.dash_ready/, 0.4, (t) => t.hiss({ dur: 0.35, lo: 200, hi: 1500, shape: [[0, 0], [0.2, 0.8], [0.45, 0.3], [0.6, 0.7], [1, 0]] })],
  [/camel\.dash/, 0.8, (t) => { t.hiss({ dur: 0.1, lo: 50, hi: 900, fall: 2.2, gain: 1.4 }); t.throat({ t: 0.04, dur: 0.6, f0: [[0, 120], [0.3, 175], [1, 90]], mouth: [[520, 150, 1], [1150, 240, 0.6]], rough: 0.7, breath: 0.6 }); m('sand', 0.6, 0.2)(t) }],
  [/camel\.(sit|stand)/, 0.9, (t) => { for (const at of [0, 0.32]) t.hiss({ t: at, dur: 0.22, lo: 40, hi: 520, fall: 1.6, gain: 1.1 }); t.throat({ t: 0.1, dur: 0.6, f0: [[0, 88], [0.4, 104], [1, 76]], mouth: [[380, 120, 1], [900, 200, 0.5]], rough: 0.65, breath: 0.4 }) }],
  [/camel\.step_sand/, 0.25, (t) => { t.hiss({ dur: 0.07, lo: 60, hi: 600, fall: 2.2, gain: 0.8 }); m('sand', 0.5, 0)(t) }, 4],
  [/camel\.step/, 0.22, (t) => t.hiss({ dur: 0.08, lo: 55, hi: 780, fall: 2.2, gain: 1.1 }), 4],
  // v49
  [/strider\.step_lava/, 0.3, (t) => { t.hiss({ dur: 0.12, lo: 60, hi: 520, fall: 2, gain: 1.1 }); bubble(t, 0.03, 190, 0.09, 0.5) }, 4],
  [/strider\.step/, 0.2, (t) => { t.hiss({ dur: 0.05, lo: 90, hi: 900, fall: 2.4, gain: 1 }); m('gravel', 0.3, 0)(t) }, 4],
  [/horse\.gallop/, 0.3, (t) => { for (const at of [0, t.any(0.08, 0.11)]) { t.hiss({ t: at, dur: 0.05, lo: 70, hi: 900, fall: 2.4, gain: 1.4 }); m('gravel', 0.5, 0.1)(t) } }, 4],
  [/horse\.step_wood/, 0.25, (t) => { t.ring({ f: t.near(340, 0.1), partials: [1, 2.3, 3.9], decay: 0.07, gain: 1 }); t.hiss({ dur: 0.03, lo: 200, hi: 1800 }) }, 4],
  [/horse\.step/, 0.25, (t) => { t.hiss({ dur: 0.06, lo: 60, hi: 700, fall: 2.4, gain: 1.3 }); m('gravel', 0.4, 0)(t) }, 4],
  [/(horse|donkey|mule)\.jump/, 0.45, (t) => { t.hiss({ dur: 0.08, lo: 60, hi: 900, fall: 2.2, gain: 1.4 }); t.hiss({ t: 0.05, dur: 0.35, lo: 250, hi: 2200, shape: [[0, 0], [0.2, 0.8], [1, 0]], gain: 0.6 }) }],
  [/horse\.land/, 0.4, (t) => { for (const at of [0, 0.05, 0.12]) t.hiss({ t: at, dur: 0.08, lo: 50, hi: 700, fall: 2.2, gain: 1.5 }); m('gravel', 0.7, 0.3)(t) }],
  [/horse\.breathe/, 0.5, (t) => t.hiss({ dur: 0.42, lo: 220, hi: 1900, shape: [[0, 0], [0.15, 1], [0.3, 0.4], [0.45, 0.8], [0.6, 0.3], [0.75, 0.5], [1, 0]] }), 3],
  [/(horse|pig|strider|camel)\.saddle/, 0.45, (t) => { t.hiss({ dur: 0.25, lo: 180, hi: 2200, shape: [[0, 0], [0.2, 1], [0.5, 0.35], [0.7, 0.7], [1, 0]] }); creak(t, 70, 110, 0.3, false) }],
  [/horse\.armor|wolf_armor\.repair/, 0.5, (t) => { for (const at of [0, 0.11]) t.ring({ t: at, f: t.near(760, 0.1), partials: [1, 1.5, 2.8, 4.1], decay: 0.26, gain: 0.7 }); t.hiss({ dur: 0.2, lo: 400, hi: 3200, attack: 0.02, gain: 0.5 }) }],
  [/(donkey|mule|llama)\.chest/, 0.3, (t) => m('wood', 1, 0.3)(t)],
  [/(horse|donkey|mule|cat|strider|camel|llama)\.eat/, 0.5, (t) => { for (const at of [0, 0.16, 0.32]) { t.hiss({ t: at, dur: 0.06, lo: 700, hi: 4200, gain: 0.8 }); t.grains({ t: at, dur: 0.08, n: 7, lo: 900, hi: 3600, gain: 0.6 }) } }, 2],
  [/wolf\.growl/, 1.2, (t) => void t.throat({ dur: 1.05, f0: [[0, 78], [0.5, 92], [1, 74]], mouth: [[420, 130, 1], [1050, 220, 0.6], [2300, 380, 0.25]], rough: 1, breath: 0.45, shake: [26, 0.03, 0.55] }), 2],
  [/wolf\.whine/, 0.9, (t) => void t.throat({ dur: 0.75, f0: [[0, 780], [0.3, 1120], [0.7, 980], [1, 700]], mouth: [[1100, 260, 1], [2500, 400, 0.4]], breath: 0.15, shake: [7, 0.02, 0.2] }), 2],
  [/wolf\.pant/, 1.3, (t) => { for (let i = 0; i < 6; i++) t.hiss({ t: i * 0.2, dur: 0.15, lo: i % 2 ? 500 : 800, hi: i % 2 ? 2200 : 3400, shape: [[0, 0], [0.35, 1], [1, 0]], gain: 0.8 }) }, 2],
  [/wolf\.shake/, 1.1, (t) => { for (let i = 0; i < 9; i++) t.hiss({ t: i * 0.105, dur: 0.09, lo: 500, hi: 4600, shape: [[0, 0], [0.4, 1], [1, 0]], gain: 0.9 - i * 0.06 }); bubbles(t, 0.9, 10, 700, 1900, 0.3) }],
  [/wolf\.step/, 0.15, (t) => { t.hiss({ dur: 0.05, lo: 150, hi: 1300, fall: 2.2, gain: 0.7 }); t.grains({ dur: 0.05, n: 4, lo: 1500, hi: 4200, gain: 0.4 }) }, 4],
  [/wolf_armor\.(damage|crack)/, 0.35, (t) => { m('bone', 1, 0.3)(t); t.hiss({ dur: 0.05, lo: 700, hi: 4500 }) }, 3],
  [/wolf_armor\.break/, 0.5, (t) => { m('bone', 1, 1)(t); m('gravel', 1, 0.6)(t) }],
  [/cat\.purreow/, 1.2, (t) => { purr(t, 0.6); t.throat({ t: 0.5, dur: 0.5, f0: [[0, 420], [0.4, 610], [1, 450]], mouth: [[[[0, 420], [0.4, 980], [1, 500]], 160, 1], [1800, 260, 0.6]], breath: 0.15 }) }, 2],
  [/cat\.purr/, 1.6, (t) => purr(t, 1.5), 2],
  [/cat\.hiss/, 0.7, (t) => t.hiss({ dur: 0.6, lo: 1800, hi: 8000, shape: [[0, 0], [0.1, 1], [0.6, 0.7], [1, 0]] })],
  [/slime\.(squish|jump|attack|hurt|death)|magma_cube\.(squish|jump|hurt|death)/, 0.4, (t) => { m('slime', 1, 1)(t); bubble(t, 0.02, t.any(140, 230), 0.16, 0.7) }, 4],
  [/ender_dragon\.flap/, 0.8, (t) => flap(t, 900, 0.7), 4],
  [/elytra\.flying/, 6.5, (t) => void t.hiss({ dur: 6.5, lo: 160, hi: [[0, 1500], [0.2, 2300], [0.45, 1300], [0.7, 2600], [1, 1500]], shape: [[0, 0.8], [0.25, 1], [0.5, 0.75], [0.75, 1], [1, 0.8]] })],
  [/minecart/, 3.3, (t) => { t.hiss({ dur: 3.3, lo: 60, hi: 620, shape: 1, gain: 1.2 }); t.hiss({ dur: 3.3, lo: 1500, hi: 4200, shape: 0.12 }); for (let i = 0; i < 8; i++) for (const d of [0, 0.09]) { t.ring({ t: i * 0.38125 + 0.1 + d, f: t.near(410, 0.05), partials: [1, 2.3, 3.9], decay: 0.1, gain: 0.5 }) } }],
  [/weather\.rain/, 1.1, (t) => { t.hiss({ dur: 1.1, lo: 900, hi: 7000, shape: [[0, 0], [0.3, 1], [0.7, 1], [1, 0]], gain: 0.6 }); t.grains({ dur: 1, n: 90, lo: 1200, hi: 6000, each: 0.004, gain: 0.8, fall: 0 }) }, 4],
  [/underwater\.loop/, 6.5, (t) => { t.hiss({ dur: 6.5, lo: 30, hi: [[0, 240], [0.3, 380], [0.6, 220], [1, 240]], shape: 1, gain: 2 }); bubbles(t, 6, 14, 160, 420, 0.4) }],
  [/ambient\.(cave|.*\.mood)/, 5.5, cave, 8],
  [/ambient\..*\.loop/, 9, (t) => { t.hiss({ dur: 9, lo: 40, hi: [[0, 260], [0.35, 420], [0.7, 230], [1, 260]], shape: [[0, 0.8], [0.4, 1], [0.7, 0.7], [1, 0.8]], gain: 1.2 }); for (const f of [55, 82.4, 110.6]) t.throat({ dur: 9, f0: f, mouth: [[[[0, 240], [0.5, 420], [1, 240]], 80, 1]], shape: 1, breath: 0.3, shake: [0.22, 0.01, 0.4], gain: 0.25 }) }]
]

/** 铁傀儡的一步：地一沉，铁皮一震（v40） */
export function stomp(t: Tape): void {
  t.hiss({ dur: 0.18, lo: 40, hi: 420, fall: 2.2, gain: 1.6 })
  t.ring({ t: 0.01, f: t.near(128, 0.1), partials: [1, 1.62, 2.7, 4.1], decay: 0.28, damp: 0.7, gain: 0.7 })
}

/** 猫打呼噜：一秒二十几下的小振动，一呼一吸轻重不一样 */
function purr(t: Tape, dur: number): void {
  t.throat({ dur, f0: 27, mouth: [[180, 90, 1], [420, 140, 0.7], [900, 260, 0.25]], rough: 0.4, breath: 0.35, shape: [[0, 0], [0.12, 1], [0.45, 0.9], [0.52, 0.35], [0.6, 0.8], [0.9, 0.7], [1, 0]] })
}

/** 洞里的怪声：四种里抽一种，再拖很长的回声 */
function cave(t: Tape): void {
  const k = Math.floor(t.r() * 4)
  const swell: Curve = [[0, 0], [0.55, 1], [0.7, 0.8], [1, 0]]
  if (k === 0) for (const f of [t.any(60, 75), t.any(89, 96)]) t.throat({ dur: 4.5, f0: [[0, f], [1, f * 0.8]], mouth: [[[[0, 200], [0.5, 520], [1, 230]], 60, 1], [900, 100, 0.3]], shape: swell, breath: 0.4, rough: 0.2 })
  if (k === 1) for (let i = 0; i < 3; i++) t.ring({ t: i * t.any(0.3, 0.7), f: t.any(180, 420), partials: [1, 1.42, 2.13], decay: 2.6, bend: [[0, 1], [1, 0.82]], gain: 0.7 })
  if (k === 2) t.hiss({ dur: 4.4, lo: [[0, 200], [0.6, 700], [1, 250]], hi: [[0, 400], [0.6, 1100], [1, 420]], shape: swell, gain: 1.6 })
  if (k === 3) {
    t.throat({ dur: 3.6, f0: [[0, 210], [0.4, 260], [1, 150]], mouth: [[[[0, 700], [1, 420]], 80, 1], [1300, 120, 0.4]], breath: 0.75, shape: swell, shake: [4, 0.04, 0.2] })
    t.hiss({ t: 1.5, dur: 0.5, lo: 80, hi: 300, gain: 1.4 })
  }
  t.echo(0.9, 3.8, 0.8)
}
