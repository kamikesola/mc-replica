import type { Tape } from './dsp'

/**
 * 方块的声音（v37）：按材料分。一种材料一个“碰一下”的做法，挖、放、踩、敲、摔都是它，轻重长短不一样。
 */

/** force：多用力（踩 0.5，放 0.8，挖掉 1）；long：拖多长（挖掉的时候碎渣还在掉） */
export type Material = (t: Tape, force: number, long: number) => void

const stone = (f: number, hi = 3600): Material => (t, k, l) => {
  t.ring({ f: t.near(f, 0.12), partials: [1, 2.32, 4.25, 6.63], decay: 0.05 + 0.03 * l, gain: 0.5 })
  t.hiss({ dur: 0.045 + 0.04 * l, lo: 300, hi: hi * (0.7 + 0.3 * k), fall: 3, gain: 0.8 })
  t.grains({ t: 0.008, dur: 0.05 + 0.16 * l, n: 4 + 16 * l, lo: 900, hi: hi, each: 0.005, gain: 0.55 * k })
}
const wood = (f: number, dull = 0.6, hi = 1900): Material => (t, k, l) => {
  t.ring({ f: t.near(f, 0.1), partials: [1, 1.61, 2.74, 4.1], decay: 0.09 + 0.05 * l, damp: dull, gain: 1 })
  t.hiss({ dur: 0.03 + 0.05 * l, lo: 150, hi, fall: 3, gain: 0.6 })
  if (l > 0.3) t.grains({ t: 0.015, dur: 0.16 * l, n: 9 * l, lo: 400, hi: 1800, each: 0.012, q: 3, gain: 0.8 * k })
}
const metal = (f: number, decay = 0.5): Material => (t, k, l) => {
  t.ring({ f: t.near(f, 0.04), partials: [1, 1.51, 2.76, 3.9, 5.4, 7.1], decay: decay * (0.5 + 0.7 * l), damp: 0.35, gain: 0.7 })
  t.hiss({ dur: 0.02, lo: 1200, hi: 8000, fall: 3, gain: 0.5 * k })
}
const leafy = (lo: number, hi: number, n = 34, wet = 0): Material => (t, k, l) => {
  t.grains({ dur: 0.07 + 0.13 * l, n: n * (0.6 + l), lo, hi, each: 0.006, gain: 0.5 })
  t.hiss({ dur: 0.08 + 0.12 * l, lo, hi, attack: 0.012, fall: 2, gain: 0.35 * (0.5 + k) })
  if (wet) t.ring({ f: t.near(190, 0.2), partials: [1, 1.9], decay: 0.06, gain: wet, bend: [[0, 1.5], [1, 0.7]] })
}
const loose = (lo: number, hi: number, n: number, each = 0.005): Material => (t, k, l) => {
  t.grains({ dur: 0.09 + 0.12 * l, n: n * (0.7 + l), lo, hi, each, gain: 0.7 })
  t.hiss({ dur: 0.07 + 0.09 * l, lo: lo * 0.5, hi: hi * 0.8, attack: 0.006, fall: 2.2, gain: 0.45 * (0.6 + 0.4 * k) })
}
const soft = (hi: number): Material => (t, _k, l) => {
  t.hiss({ dur: 0.09 + 0.06 * l, lo: 90, hi, attack: 0.006, fall: 2.5, gain: 1 })
  t.hiss({ t: 0.01, dur: 0.07 + 0.05 * l, lo: 1500, hi: 4500, attack: 0.01, fall: 2, gain: 0.12 })
}
const squish = (f: number, hi = 1400): Material => (t, k, l) => {
  t.hiss({ dur: 0.1 + 0.08 * l, lo: 120, hi: [[0, hi * 0.4], [0.35, hi], [1, hi * 0.3]], attack: 0.015, fall: 1.6, gain: 1 })
  t.ring({ f: t.near(f, 0.15), partials: [1, 1.7], decay: 0.12, bend: [[0, 0.7], [0.4, 1.4], [1, 0.8]], gain: 0.5 * k })
  t.grains({ dur: 0.1 + 0.08 * l, n: 7 + 6 * l, lo: 500, hi: 2200, each: 0.01, q: 5, gain: 0.8 })
}
const glassy = (lo: number, hi: number): Material => (t, k, l) => {
  t.hiss({ dur: 0.02, lo: 2500, fall: 2, gain: 0.6 * k })
  const n = 2 + Math.round(9 * l)
  for (let i = 0; i < n; i++) t.ring({ t: i === 0 ? 0 : t.any(0, 0.16) * (0.3 + l), f: t.any(lo, hi), partials: [1, 2.6, 4.2], decay: t.any(0.08, 0.3), gain: i === 0 ? 0.8 : 0.4 })
}
const bone: Material = (t, k, l) => {
  for (let i = 0; i < 1 + Math.round(3 * l); i++) t.ring({ t: i * t.any(0.02, 0.05), f: t.any(620, 1000), partials: [1, 2.8, 4.9], decay: 0.05, gain: 0.8 })
  t.hiss({ dur: 0.02, lo: 700, hi: 4000, fall: 3, gain: 0.4 * k })
}
const chain: Material = (t, _k, l) => {
  for (let i = 0; i < 3 + 4 * l; i++) t.ring({ t: t.any(0, 0.1 + 0.08 * l), f: t.any(1700, 3600), partials: [1, 1.7, 2.9], decay: t.any(0.05, 0.16), gain: 0.5 })
}

export const MATERIALS: Record<string, Material> = {
  stone: stone(330),
  deep: stone(205, 2500),
  crumbly: stone(270, 2700),
  brick: stone(420, 4200),
  ore: (t, k, l) => {
    stone(360)(t, k, l)
    t.ring({ f: t.near(1500, 0.1), partials: [1, 2.4], decay: 0.1, gain: 0.25 })
  },
  rubble: (t, k, l) => {
    stone(150, 2200)(t, k, l)
    wood(110, 0.6, 900)(t, k, l * 0.4)
  },
  wood: wood(175),
  lightwood: wood(300, 0.5, 2600),
  hollow: wood(410, 0.35, 3000),
  netherwood: wood(140, 0.7, 1400),
  grass: leafy(1500, 6000),
  crisp: leafy(2400, 9000, 46),
  damp: leafy(700, 3200, 24, 0.35),
  petals: leafy(3200, 9500, 18),
  gravel: loose(500, 3400, 34, 0.007),
  sand: loose(1800, 7500, 70, 0.0025),
  soul: (t, k, l) => {
    loose(300, 1700, 26, 0.012)(t, k, l)
    t.throat({ dur: 0.18 + 0.08 * l, f0: t.any(150, 190), mouth: [[420, 120, 1], [900, 150, 0.6]], breath: 0.8, gain: 0.12 })
  },
  snow: (t, _k, l) => {
    // 雪是“咯吱”：很密的小颗粒，一压一压的
    t.grains({ dur: 0.12 + 0.06 * l, n: 90, lo: 500, hi: 2600, each: 0.003, q: 2.5, gain: 0.8, fall: 0.6 })
    t.hiss({ dur: 0.13 + 0.05 * l, lo: 400, hi: 2200, attack: 0.03, fall: 1.5, gain: 0.35 })
  },
  wool: soft(900),
  moss: (t, k, l) => {
    soft(1300)(t, k, l)
    leafy(1200, 3800, 14)(t, k * 0.5, l)
  },
  mud: squish(150),
  slime: squish(230, 1100),
  honey: squish(120, 800),
  glass: glassy(2400, 5600),
  crystal: (t, _k, l) => {
    // 紫水晶：几个音叠在一起，像风铃
    for (let i = 0; i < 2 + 3 * l; i++) t.ring({ t: i * t.any(0.01, 0.05), f: 1046.5 * [1, 1.189, 1.335, 1.498, 1.782][Math.floor(t.r() * 5)], partials: [1, 2.76, 5.4], decay: t.any(0.4, 0.9), damp: 0.7, gain: 0.5 })
  },
  metal: metal(520),
  copper: metal(690, 0.32),
  anvil: metal(610, 1.3),
  lantern: (t, k, l) => {
    metal(980, 0.35)(t, k, l)
    chain(t, k, l * 0.3)
  },
  chain,
  bone,
  coral: (t, k, l) => {
    bone(t, k * 0.7, l)
    leafy(900, 3000, 12, 0.3)(t, k, l)
  },
  candle: soft(1500),
  web: leafy(900, 3600, 18),
  sculk: (t, k, l) => {
    squish(95, 700)(t, k, l)
    t.grains({ dur: 0.14, n: 14, lo: 1600, hi: 4200, each: 0.004, q: 6, gain: 0.35 })
  }
}

/** 原版的哪种声音（block.xxx.step 里的 xxx）用哪种材料；没写到的看名字里有什么 */
const EXACT: Record<string, string> = {
  bamboo_wood: 'hollow', bamboo: 'hollow', bamboo_sapling: 'hollow', scaffolding: 'hollow', ladder: 'lightwood', chiseled_bookshelf: 'wood', cherry_wood: 'lightwood',
  hanging_sign: 'wood', nether_wood: 'netherwood', stem: 'netherwood', creaking_heart: 'wood', decorated_pot: 'brick',
  wet_grass: 'damp', crop: 'crisp', sweet_berry_bush: 'crisp', azalea_leaves: 'crisp', azalea: 'crisp', flowering_azalea: 'crisp', cherry_leaves: 'petals', cherry_sapling: 'petals', pink_petals: 'petals',
  big_dripleaf: 'damp', small_dripleaf: 'damp', cave_vines: 'damp', vine: 'grass', spore_blossom: 'damp', hanging_roots: 'crisp', roots: 'damp', nether_sprouts: 'damp', fungus: 'damp', weeping_vines: 'damp', wart_block: 'damp', nether_wart: 'damp', nylium: 'damp',
  moss: 'moss', moss_carpet: 'moss', sponge: 'wool', wet_sponge: 'mud', cobweb: 'web', wool: 'wool',
  gravel: 'gravel', suspicious_gravel: 'gravel', rooted_dirt: 'gravel', soul_soil: 'soul', soul_sand: 'soul', sand: 'sand', suspicious_sand: 'sand', snow: 'snow', powder_snow: 'snow',
  mud: 'mud', muddy_mangrove_roots: 'mud', mangrove_roots: 'lightwood', packed_mud: 'crumbly', mud_bricks: 'crumbly', frogspawn: 'slime', slime_block: 'slime', honey_block: 'honey', froglight: 'slime', shroomlight: 'damp', resin: 'honey', resin_bricks: 'crumbly',
  deepslate: 'deep', polished_deepslate: 'deep', deepslate_tiles: 'deep', deepslate_bricks: 'deep', basalt: 'deep', netherrack: 'crumbly', nether_ore: 'ore', nether_gold_ore: 'ore', gilded_blackstone: 'ore', nether_bricks: 'brick', tuff: 'crumbly', polished_tuff: 'stone', tuff_bricks: 'stone', calcite: 'brick', dripstone_block: 'brick', pointed_dripstone: 'brick',
  glass: 'glass', amethyst_block: 'crystal', amethyst_cluster: 'crystal', small_amethyst_bud: 'crystal', medium_amethyst_bud: 'crystal', large_amethyst_bud: 'crystal',
  metal: 'metal', copper: 'copper', copper_grate: 'copper', copper_bulb: 'copper', netherite_block: 'anvil', ancient_debris: 'rubble', lodestone: 'stone', anvil: 'anvil', lantern: 'lantern', chain: 'chain', spawner: 'metal', trial_spawner: 'metal', vault: 'metal', heavy_core: 'anvil',
  bone_block: 'bone', coral_block: 'coral', candle: 'candle', sculk: 'sculk', sculk_vein: 'sculk', sculk_sensor: 'sculk', sculk_catalyst: 'sculk', sculk_shrieker: 'sculk'
}
export function materialOf(name: string): string {
  if (EXACT[name]) return EXACT[name]
  if (MATERIALS[name]) return name
  const has = Object.keys(EXACT).find((k) => name.includes(k)) // cherry_wood_hanging_sign 之类
  return has ? EXACT[has] : /wood|sign|shelf/.test(name) ? 'wood' : /grass|leaves|plant|flower/.test(name) ? 'grass' : 'stone'
}

/** 挖掉、放下、踩、敲、摔：多用力、拖多长 */
export const TOUCH: Record<string, [force: number, long: number]> = { shatter: [1, 1], step: [0.5, 0], hit: [0.55, 0.1], fall: [0.7, 0.25], place: [0.8, 0.3], break: [1, 1] }
