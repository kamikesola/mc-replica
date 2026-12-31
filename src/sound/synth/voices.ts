import type { Curve, Tape, Throat } from './dsp'

/**
 * 生物的嗓子（v37）。叫声、疼、死是同一副嗓子：疼的时候短、尖，死的时候往下掉。
 */

type Mouth = Throat['mouth']
/** how：1 是平常叫，疼的时候 0.45，死 1.2；up：音高乘多少 */
export type Voice = (t: Tape, how: { long: number; up: number; fall: number }) => void

const bend = (f: number, up: number, fall: number, rise = 1.12): Curve => [
  [0, f * up * 0.94],
  [0.25, f * up * rise],
  [1, f * up * (1 - 0.35 * fall)]
]
/** 一口气叫出来的 */
const call = (o: { f: number; dur: number; mouth: Mouth; breath?: number; rough?: number; shake?: [number, number, number]; shape?: Curve; rise?: number }): Voice => (t, h) => {
  t.throat({ dur: o.dur * h.long, f0: bend(t.near(o.f, 0.07), h.up, h.fall, o.rise), mouth: o.mouth, breath: o.breath, rough: o.rough, shake: o.shake, shape: o.shape })
}
/** 一串短的（鸡、女巫笑、猪灵哼哼） */
const bursts = (o: { f: number; each: number; gap: number; n: number; mouth: Mouth; breath?: number; rough?: number; drop?: number }): Voice => (t, h) => {
  const n = Math.max(1, Math.round(o.n * h.long * t.any(0.8, 1.2)))
  for (let i = 0; i < n; i++) {
    const f = t.near(o.f * h.up, 0.1) * (1 - (i / n) * (o.drop ?? 0.15) - h.fall * 0.25 * (i / n))
    t.throat({ t: i * (o.each + o.gap) * t.any(0.9, 1.15), dur: o.each * t.any(0.85, 1.2), f0: [[0, f * 0.9], [0.3, f * 1.15], [1, f * 0.8]], mouth: o.mouth, breath: o.breath, rough: o.rough, gain: 1 - 0.4 * (i / n) })
  }
}
/** 骨头碰骨头 */
const rattle = (f: number, n: number): Voice => (t, h) => {
  const k = Math.round(n * Math.max(0.5, h.long))
  for (let i = 0; i < k; i++) t.ring({ t: (i / k) * 0.42 * h.long + t.any(0, 0.03), f: t.any(f, f * 1.9) * h.up, partials: [1, 2.7, 4.6], decay: t.any(0.03, 0.08), gain: t.any(0.4, 1) })
  t.hiss({ dur: 0.45 * h.long, lo: 900, hi: 3500, attack: 0.05, fall: 1.4, gain: 0.08 })
}
const hiss = (lo: number, hi: number, dur: number, buzz: number): Voice => (t, h) => {
  const d = dur * h.long
  const shape: [number, number][] = [[0, 0]]
  const n = Math.max(3, Math.round(d * buzz))
  for (let i = 0; i < n; i++) {
    shape.push([(i + 0.4) / n, t.any(0.6, 1) * (1 - 0.5 * (i / n))])
    shape.push([(i + 0.9) / n, 0.25])
  }
  shape.push([1, 0])
  t.hiss({ dur: d, lo: lo * h.up, hi: hi * h.up, shape })
}

const MOO: Mouth = [[[[0, 260], [0.3, 430], [1, 330]], 110, 1], [[[0, 700], [0.35, 980], [1, 760]], 160, 0.9], [2300, 300, 0.35]]
const GROAN: Mouth = [[[[0, 420], [0.5, 620], [1, 440]], 130, 1], [[[0, 880], [0.5, 1080], [1, 900]], 170, 0.6], [2500, 350, 0.18]]
const PIG: Mouth = [[560, 170, 1], [1250, 240, 0.9], [2700, 380, 0.4]]

/** 驴叫：吸一口高的、呼一口低的 */
const bray = (t: Tape, h: { long: number; up: number; fall: number }, hee: number, haw: number): void => {
  const n = Math.max(1, Math.round(2 * h.long))
  for (let i = 0; i < n; i++) {
    const at = i * 0.62
    const k = h.up * (1 - 0.12 * i)
    t.throat({ t: at, dur: 0.26, f0: [[0, hee * k * 0.8], [0.5, hee * k * 1.15], [1, hee * k]], mouth: [[900, 200, 1], [2400, 350, 0.7]], breath: 0.6, rough: 0.5, gain: 0.7 })
    t.throat({ t: at + 0.27, dur: 0.34, f0: [[0, haw * k * 1.2], [1, haw * k * (0.8 - 0.1 * h.fall)]], mouth: [[[[0, 820], [1, 560]], 170, 1], [1300, 220, 0.8], [2500, 350, 0.3]], breath: 0.3, rough: 0.85 })
  }
}

export const VOICES: Record<string, Voice> = {
  cow: call({ f: 118, dur: 1.25, mouth: MOO, rough: 0.16, breath: 0.1, rise: 1.18 }),
  pig: bursts({ f: 165, each: 0.15, gap: 0.07, n: 2, mouth: PIG, rough: 0.75, breath: 0.35 }),
  sheep: call({ f: 285, dur: 0.85, mouth: [[720, 150, 1], [1680, 220, 0.8], [2700, 320, 0.35]], shake: [9.5, 0.035, 0.5], breath: 0.14, rough: 0.12 }),
  chicken: bursts({ f: 620, each: 0.07, gap: 0.09, n: 3, mouth: [[950, 220, 1], [2100, 320, 0.8], [3600, 500, 0.4]], breath: 0.12, rough: 0.2 }),
  zombie: call({ f: 84, dur: 1.15, mouth: GROAN, rough: 0.72, breath: 0.28 }),
  skeleton: rattle(780, 9),
  wither_skeleton: rattle(430, 9),
  spider: hiss(1700, 6500, 0.55, 26),
  silverfish: hiss(3200, 9500, 0.32, 44),
  creeper: hiss(900, 5200, 0.4, 14),
  witch: bursts({ f: 330, each: 0.1, gap: 0.05, n: 5, mouth: [[620, 130, 1], [1900, 220, 0.9], [2900, 300, 0.5]], breath: 0.2, rough: 0.3, drop: 0.3 }),
  enderman: (t, h) => {
    // 倒着放似的：先轻后响，一下收住
    const shape: Curve = [[0, 0], [0.75, 1], [0.92, 0.7], [1, 0]]
    const f = t.near(122, 0.12) * h.up
    t.throat({ dur: 0.85 * h.long, f0: [[0, f * 1.25], [0.6, f * 0.8], [1, f * 1.5]], mouth: [[[[0, 900], [0.6, 380], [1, 760]], 120, 1], [[[0, 1900], [0.6, 1050], [1, 1700]], 200, 0.8]], shape, rough: 0.35, breath: 0.25, shake: [23, 0.05, 0.4] })
    t.echo(0.35, 1.2)
  },
  blaze: (t, h) => {
    // 铁皮炉子里的气
    t.hiss({ dur: 0.95 * h.long, lo: 280, hi: [[0, 900], [0.4, 2600], [1, 700]], shape: [[0, 0], [0.35, 1], [1, 0]], gain: 0.8 })
    t.ring({ f: t.near(310, 0.1) * h.up, partials: [1, 1.48, 2.6, 3.7], decay: 0.8 * h.long, gain: 0.35, bend: [[0, 0.9], [0.4, 1.1], [1, 0.85]] })
    t.throat({ dur: 0.8 * h.long, f0: bend(105, h.up, h.fall), mouth: [[700, 160, 0.8], [1500, 260, 0.6]], rough: 0.8, breath: 0.6, gain: 0.6 })
  },
  ghast: (t, h) => {
    const f = t.near(430, 0.12) * h.up
    t.throat({ dur: 1.15 * h.long, f0: [[0, f * 0.85], [0.3, f * 1.25], [0.7, f * 1.05], [1, f * (0.8 - 0.2 * h.fall)]], mouth: [[[[0, 520], [0.35, 980], [1, 560]], 190, 1], [[[0, 1500], [0.35, 2200], [1, 1400]], 300, 0.6]], shake: [5.5, 0.03, 0.15], breath: 0.16, rough: 0.12 })
    t.echo(0.6, 2.2, 0.72)
  },
  shulker: (t, h) => {
    t.throat({ dur: 0.7 * h.long, f0: bend(68, h.up, h.fall), mouth: [[340, 80, 1], [810, 130, 0.5], [1700, 260, 0.25]], rough: 0.95, breath: 0.3 })
    t.echo(0.3, 0.8)
  },
  piglin: bursts({ f: 128, each: 0.17, gap: 0.06, n: 3, mouth: [[480, 140, 1], [1120, 220, 0.8], [2400, 350, 0.4]], rough: 0.7, breath: 0.35 }),
  piglin_brute: bursts({ f: 92, each: 0.24, gap: 0.06, n: 2, mouth: [[410, 130, 1], [950, 200, 0.8], [2200, 350, 0.35]], rough: 0.8, breath: 0.3 }),
  zombified_piglin: (t, h) => {
    bursts({ f: 105, each: 0.22, gap: 0.05, n: 3, mouth: PIG, rough: 0.9, breath: 0.5 })(t, h)
    t.echo(0.2, 0.7)
  },
  // v39：马嘶（高高地起来，一路抖着掉下去）；驴叫是一吸一呼；骡子在中间
  horse: (t, h) => {
    const f = t.near(760, 0.08) * h.up
    t.throat({ dur: 1.3 * h.long, f0: [[0, f * 0.7], [0.12, f * 1.2], [0.45, f], [1, f * (0.45 - 0.1 * h.fall)]], mouth: [[[[0, 900], [0.2, 1500], [1, 700]], 260, 1], [[[0, 2400], [0.2, 3000], [1, 2000]], 420, 0.6]], shake: [13, 0.07, 0.6], breath: 0.25, rough: 0.35, shape: [[0, 0], [0.1, 1], [0.6, 0.7], [1, 0]] })
    if (h.long > 0.8) t.hiss({ t: 1.2 * h.long, dur: 0.3, lo: 200, hi: 1600, shape: [[0, 0], [0.2, 0.7], [0.4, 0.3], [0.55, 0.6], [0.7, 0.25], [1, 0]], gain: 0.5 })
  },
  // v50：骆驼：又低又长，喉咙里咕噜咕噜的，尾巴往下掉
  camel: call({ f: 96, dur: 1.45, mouth: [[[[0, 330], [0.35, 620], [1, 380]], 120, 1], [[[0, 820], [0.4, 1180], [1, 760]], 200, 0.7], [2300, 380, 0.25]], shake: [17, 0.09, 0.35], breath: 0.24, rough: 0.6, rise: 1.12 }),
  // v51：羊驼：闭着嘴、鼻子里拖长的一声哼，中间抖一下；流浪商人：比村民低，慢一点；雪傀儡：不出声，只有雪挤在一起
  llama: call({ f: 215, dur: 1.1, mouth: [[[[0, 380], [0.4, 560], [1, 400]], 110, 1], [[[0, 1250], [0.5, 1500], [1, 1150]], 190, 0.6], [2600, 360, 0.2]], shake: [5.5, 0.07, 0.4], breath: 0.16, rough: 0.2, rise: 1.16 }),
  wandering_trader: (t, h) => VOICES.villager(t, { ...h, up: h.up * 0.86, long: h.long * 1.15 }),
  snow_golem: (t, h) => {
    for (let i = 0; i < (h.long > 0.7 ? 3 : 1); i++) t.hiss({ t: i * 0.09, dur: 0.12, lo: 500 * h.up, hi: 3600 * h.up, shape: [[0, 0], [0.3, 1], [1, 0]], gain: 0.8 })
  },
  // v49：炽足兽：细细的、发颤的哼
  strider: call({ f: 410, dur: 0.95, mouth: [[[[0, 520], [0.4, 860], [1, 560]], 140, 1], [[[0, 1500], [1, 1180]], 240, 0.6], [2900, 380, 0.25]], shake: [7, 0.06, 0.45], breath: 0.2, rough: 0.25, rise: 1.22 }),
  donkey: (t, h) => bray(t, h, 420, 170),
  mule: (t, h) => bray(t, h, 560, 210),
  wolf: bursts({ f: 260, each: 0.11, gap: 0.16, n: 2, mouth: [[[[0, 480], [0.4, 900], [1, 520]], 170, 1], [1650, 260, 0.7], [2800, 380, 0.3]], rough: 0.55, breath: 0.3, drop: 0.05 }),
  // 喵：嘴先张开再合上
  cat: call({ f: 520, dur: 0.75, mouth: [[[[0, 420], [0.4, 1050], [1, 520]], 160, 1], [[[0, 2300], [0.4, 1700], [1, 1100]], 260, 0.8], [3400, 420, 0.3]], breath: 0.1, rough: 0.06, rise: 1.3 }),
  ocelot: call({ f: 330, dur: 0.6, mouth: [[[[0, 500], [0.35, 980], [1, 600]], 190, 1], [[[0, 1900], [1, 1300]], 300, 0.7], [3000, 420, 0.3]], breath: 0.25, rough: 0.6, rise: 1.2 }),
  hoglin: call({ f: 74, dur: 0.9, mouth: [[390, 120, 1], [860, 180, 0.8], [2000, 350, 0.3]], rough: 0.85, breath: 0.35 }),
  zoglin: call({ f: 66, dur: 1.05, mouth: [[430, 130, 1], [980, 200, 0.7], [2300, 380, 0.4]], rough: 1, breath: 0.5 }),
  ender_dragon: (t, h) => {
    const f = t.near(52, 0.08) * h.up
    const shape: Curve = [[0, 0], [0.12, 1], [0.6, 0.8], [1, 0]]
    t.throat({ dur: 2.3 * h.long, f0: [[0, f * 0.8], [0.2, f * 1.6], [1, f * 0.7]], mouth: [[[[0, 260], [0.2, 620], [1, 300]], 150, 1], [[[0, 700], [0.2, 1300], [1, 760]], 260, 0.8], [2600, 500, 0.35]], rough: 0.9, breath: 0.45, shape })
    t.hiss({ dur: 2.2 * h.long, lo: 120, hi: [[0, 700], [0.2, 2600], [1, 500]], shape, gain: 0.35 })
    t.echo(0.5, 2.6, 0.7)
  },
  // v41：凋灵：三个嗓子一起，各差一点点，空空的，底下有风
  wither: (t, h) => {
    const f = t.near(82, 0.08) * h.up
    const shape: Curve = [[0, 0], [0.18, 1], [0.6, 0.7], [1, 0]]
    ;[1, 1.19, 0.75].forEach((k, i) => t.throat({ t: i * 0.05, dur: 1.5 * h.long, f0: [[0, f * k * 0.9], [0.25, f * k * 1.25], [1, f * k * (0.85 - 0.25 * h.fall)]], mouth: [[[[0, 380], [0.3, 640], [1, 400]], 90, 1], [1450 + i * 180, 160, 0.5]], rough: 0.65, breath: 0.35, shape, gain: 0.7 }))
    t.hiss({ dur: 1.5 * h.long, lo: 300, hi: [[0, 900], [0.3, 2300], [1, 600]], shape, gain: 0.25 })
    t.echo(0.5, 2, 0.7)
  },
  // v40：村民闭着嘴用鼻子哼：一两声，往上挑还是往下掉看意思；铁傀儡疼了是铁皮响
  villager: (t, h) => {
    const n = h.long > 0.7 ? (t.r() < 0.5 ? 2 : 1) : 1
    let at = 0
    for (let i = 0; i < n; i++) {
      const dur = t.any(0.26, 0.4) * h.long * (i ? 0.75 : 1)
      const f = t.near(150 * h.up, 0.1) * (i ? 1.12 : 1)
      t.throat({ t: at, dur, f0: [[0, f * 0.86], [0.35, f * 1.12], [1, f * (1 - 0.35 * h.fall)]], mouth: [[270, 70, 1], [[[0, 880], [0.4, 1180], [1, 940]], 140, 0.7], [2250, 260, 0.35]], rough: 0.12, breath: 0.06, shape: [[0, 0], [0.15, 1], [0.7, 0.75], [1, 0]] })
      at += dur + 0.07
    }
  },
  iron_golem: (t, h) => {
    t.ring({ f: t.near(190 * h.up, 0.12), partials: [1, 1.47, 2.31, 3.9, 5.3], decay: 0.35 * h.long + 0.15, damp: 0.7, gain: 1 })
    t.hiss({ dur: 0.12, lo: 300, hi: 3800, fall: 2, gain: 0.5 })
    if (h.fall > 0.8) for (let i = 1; i < 6; i++) t.ring({ t: i * t.any(0.09, 0.14), f: t.any(160, 420), partials: [1, 1.52, 2.7], decay: 0.3, gain: 0.8 - i * 0.1 })
  },
  player: call({ f: 175, dur: 0.24, mouth: [[640, 140, 1], [1180, 180, 0.7], [2600, 300, 0.25]], breath: 0.22, rough: 0.25, rise: 1.25 })
}
/** 没做过的生物：按原名挑个像的（以后加了新生物，先有声音，再细调） */
export const LIKE: [RegExp, string][] = [
  [/wither|warden|ravager/, 'ender_dragon'],
  [/husk|drowned|zombie_villager|illager|vindicator|evoker|pillager/, 'zombie'],
  [/stray|bogged|skeleton/, 'skeleton'],
  [/goat|mooshroom/, 'cow'],
  [/horse/, 'horse'],
  [/parrot|allay|bat|bee|vex/, 'chicken'],
  [/fox/, 'wolf'],
  [/panda|bear/, 'pig'],
  [/endermite/, 'silverfish']
]
/** 每种叫法：多长、多高、往下掉多少 */
export const MOODS: Record<string, [long: number, up: number, fall: number]> = {
  yes: [0.9, 1.15, -0.5], happy: [0.8, 1.35, -0.4], no: [0.9, 0.95, 1], trade: [0.75, 1.05, -0.1], ambient: [1, 1, 0.3], hurt: [0.45, 1.3, 0.5], hurt_closed: [0.3, 1.5, 0.3], death: [1.25, 0.95, 1], angry: [0.9, 1.2, 0.1], attack: [0.6, 1.25, 0.2], retreat: [0.8, 1.35, 0.3],
  admiring_item: [0.8, 1.45, -0.2], jealous: [0.7, 1.3, -0.3], celebrate: [1.4, 1.4, -0.2], converted_to_zombified: [1.6, 0.8, 0.8], scream: [1, 1.7, 0], stare: [2.6, 1.25, -0.4], warn: [0.8, 1.25, 0], growl: [1.25, 1, 0.3], stray_ambient: [0.9, 1.05, 0.5], beg_for_food: [0.7, 1.4, -0.4], milk: [0, 0, 0]
}
