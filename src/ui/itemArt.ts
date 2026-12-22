/**
 * 没有资源包时的物品图标（v19）：工具、武器、盔甲、书、锭和宝石，16 × 16 的像素画，自己画的。
 * 以前这些都是一个写着首字母的方块，附魔台、铁砧里全是字母，看不出是什么。
 *
 * 字母：m 材料的本色、l 亮面、d 暗面、k 描边（材料的最暗色）、s 木柄、t 木柄暗面、p 纸、r 红、其余见 COMMON；. 透明
 */
const SHAPES: Record<string, string[]> = {
  sword: ['.............kkk', '............klmk', '...........klmk.', '..........klmk..', '.........klmk...', '........klmk....', '.......klmk.....', '..k...klmk......', '..kk.klmk.......', '...kkdmk........', '...ktdk.........', '...stkkk........', '..st..kk........', 'kst.............', 'kk..............', '................'],
  pickaxe: ['................', '....kkkkkk......', '...klllmmmkk....', '....kkkkkmmdks..', '........kkddst..', '.........ksstk..', '........sstkmdk.', '.......sst.kmdk.', '......sst...kmk.', '.....sst....kmk.', '....sst.....kmk.', '...sst......kk..', '..sst...........', '.sst............', '.tt.............', '................'],
  axe: ['................', '......kkk.......', '.....klllk......', '....kllmmmks....', '....klmmmmst....', '....kmmmdsst....', '.....kkdsstk....', '......ksstk.....', '......sst.......', '.....sst........', '....sst.........', '...sst..........', '..sst...........', '.sst............', '.tt.............', '................'],
  shovel: ['................', '...........kkk..', '..........kllmk.', '.........kllmmk.', '.........klmmdk.', '..........mmdk..', '.........sskk...', '........sst.....', '.......sst......', '......sst.......', '.....sst........', '....sst.........', '...sst..........', '..sst...........', '..tt............', '................'],
  hoe: ['................', '......kkkkk.....', '.....klllmmks...', '......kkkkdst...', '.........ssk....', '.........sst....', '........sst.....', '.......sst......', '......sst.......', '.....sst........', '....sst.........', '...sst..........', '..sst...........', '.sst............', '.tt.............', '................'],
  helmet: ['................', '................', '................', '....kkkkkkkk....', '...kllllmmmmk...', '..kllmmmmmmmdk..', '..klmmmmmmmmdk..', '..klmmmmmmmmdk..', '..kmmmkkkkmmdk..', '..kmmk....kmdk..', '..kmmk....kmdk..', '..kkkk....kkkk..', '................', '................', '................', '................'],
  chestplate: ['................', '..kkk......kkk..', '.kllmk....kmmdk.', '.klmmmkkkkmmmdk.', '.kmmmmmmmmmmmdk.', '..kkmmmmmmmmkk..', '...klmmmmmmdk...', '...klmmmmmmdk...', '...klmmmmmmdk...', '...klmmmmmmdk...', '...klmmmmmmdk...', '...kmmmmmmddk...', '....kkkkkkkk....', '................', '................', '................'],
  leggings: ['................', '...kkkkkkkkkk...', '...kllmmmmmdk...', '...klmmmmmmdk...', '...klmmmmmmdk...', '...klmmkkmmdk...', '...klmk..kmdk...', '...klmk..kmdk...', '...klmk..kmdk...', '...klmk..kmdk...', '...klmk..kmdk...', '...kmdk..kmdk...', '...kkkk..kkkk...', '................', '................', '................'],
  boots: ['................', '................', '................', '................', '..kkkk....kkkk..', '..klmk....kmdk..', '..klmk....kmdk..', '..klmk....kmdk..', '..klmk....kmdk..', '.kllmk....kmmdk.', '.klmmk....kmmdk.', '.kmmdk....kmddk.', '.kkkkk....kkkkk.', '................', '................', '................'],
  bow: ['................', '....kkkkk.......', '...ksssstk......', '....kkkksstk....', '....w...kksk....', '.....w....kstk..', '......w....ksk..', '.......w...kstk.', '........w...ksk.', '.........w..ksk.', '..........w.ksk.', '...........wksk.', '............kk..', '................', '................', '................'],
  book: ['................', '................', '...kkkkkkkkk....', '..kmmmmmmmmlk...', '..kmlllllllmk...', '..kmmmmmmmmmk...', '..kmmmmmmmmmk...', '..kmmmmmmmmmk...', '..kmmmmmmmmmk...', '..kmmmmmmmmmk...', '..kdddddddddk...', '..kppppppppk....', '..kpppppppppk...', '...kkkkkkkkkk...', '................', '................'],
  ingot: ['................', '................', '................', '................', '.....kkkkkkkk...', '....kllllllmmk..', '...kllllllmmdk..', '..kllllllmmddk..', '..kkkkkkkkkddk..', '..kmmmmmmmkdk...', '..kmmmmmmmkk....', '..kkkkkkkkk.....', '................', '................', '................', '................'],
  gem: ['................', '................', '.....kkkkkk.....', '....klllmmmk....', '...kllllmmmdk...', '..klllllmmmmdk..', '..kkkkkkkkkkkk..', '..kllmmmmmmddk..', '...kllmmmmddk...', '....kllmmddk....', '.....klmmdk.....', '......kmdk......', '.......kk.......', '................', '................', '................'],
  lump: ['................', '................', '................', '......kkkk......', '....kkllmmkk....', '...kllllmmmmk...', '..klllmmmmmddk..', '..kllmmmkmmmdk..', '..klmmmmmmmddk..', '...kmmkmmmddk...', '...kmmmmmdddk...', '....kkddddkk....', '......kkkk......', '................', '................', '................'],
  stick: ['................', '................', '.............ss.', '............sst.', '...........sst..', '..........sst...', '.........sst....', '........sst.....', '.......sst......', '......sst.......', '.....sst........', '....sst.........', '...sst..........', '..sst...........', '..tt............', '................'],
  flint_and_steel: ['................', '................', '...kkkkk........', '..klmmmmk.......', '.klmkkkmmk......', '.kmk...kmdk.....', '.kmk....kk......', '.kmk............', '.kmmk....yyy....', '..kmdk..yffgy...', '...kk..yfffggy..', '.......yffgggy..', '........yfggy...', '.........yyy....', '................', '................'],
  arrow: ['................', '............kkk.', '...........kllk.', '..........kllk..', '.........sskk...', '........sst.....', '.......sst......', '......sst.......', '.....sst........', '....sst.........', '..wwst..........', '.wwwtw..........', '.ww.ww..........', '..www...........', '................', '................']
}
const COMMON: Record<string, string> = { s: '#8a6436', t: '#5c4122', w: '#e6e6e6', p: '#efe6cf', f: '#5b5b5b', g: '#3a3a3a', y: '#161616' }
/** 材料：[亮, 本色, 暗, 描边] */
const MATERIAL: Record<string, [string, string, string, string]> = {
  wooden: ['#b58a52', '#8f6a3a', '#6d4e28', '#3b2a14'],
  stone: ['#a9a9a9', '#868686', '#666666', '#343434'],
  iron: ['#ffffff', '#d4d4d4', '#a2a2a2', '#4b4b4b'],
  golden: ['#fff6a0', '#f2cc3b', '#c5901d', '#6a4508'],
  diamond: ['#c9fff6', '#53ddd0', '#2ba199', '#0f4a49'],
  netherite: ['#776f72', '#4d464a', '#352f33', '#17131a'],
  leather: ['#b5764a', '#935432', '#6f3c22', '#3b1d0f'],
  chainmail: ['#c4c4c4', '#8d8d8d', '#646464', '#2f2f2f'],
  turtle: ['#8be06f', '#4fae44', '#33762f', '#173a18']
}
const SINGLE: Record<string, [string, [string, string, string, string]]> = {
  book: ['book', ['#b78a56', '#8a5a2c', '#6a4220', '#3a2210']],
  enchanted_book: ['book', ['#d08cff', '#8a3fc4', '#642a94', '#31124c']],
  lapis_lazuli: ['lump', ['#7f9cff', '#2f55d4', '#1f3a9c', '#101d52']],
  coal: ['lump', ['#5a5a5a', '#343434', '#222222', '#0c0c0c']],
  charcoal: ['lump', ['#6b5d4d', '#40362c', '#2a231c', '#100d0a']],
  redstone: ['lump', ['#ff7a6b', '#d81e10', '#97110a', '#470503']],
  raw_iron: ['lump', ['#f0d2bd', '#d3a68a', '#a67a60', '#553829']],
  raw_gold: ['lump', ['#fff08a', '#eab838', '#b8801c', '#5f3c08']],
  raw_copper: ['lump', ['#f2a07f', '#c96a48', '#98482c', '#4c2113']],
  diamond: ['gem', MATERIAL.diamond],
  emerald: ['gem', ['#a4ffb8', '#2fcf5a', '#1a8f3b', '#0a4419']],
  quartz: ['gem', ['#ffffff', '#ece4dc', '#c4b8ad', '#6e635a']],
  iron_ingot: ['ingot', MATERIAL.iron],
  gold_ingot: ['ingot', MATERIAL.golden],
  copper_ingot: ['ingot', ['#ffb491', '#d9774f', '#a5502f', '#532313']],
  netherite_ingot: ['ingot', MATERIAL.netherite],
  stick: ['stick', MATERIAL.wooden],
  flint_and_steel: ['flint_and_steel', MATERIAL.iron],
  flint: ['lump', ['#6f6f6f', '#474747', '#333333', '#141414']],
  fire_charge: ['lump', ['#ffb04a', '#8a3a14', '#4a1d0c', '#1d0a04']],
  bow: ['bow', MATERIAL.wooden],
  arrow: ['arrow', MATERIAL.stone]
}

/** 画得出来就返回图片地址，画不出来返回 null */
export function itemArt(short: string): string | null {
  let shape: string | undefined
  let colors: [string, string, string, string] | undefined
  if (SINGLE[short]) [shape, colors] = SINGLE[short]
  else {
    const m = /^([a-z]+)_(sword|pickaxe|axe|shovel|hoe|helmet|chestplate|leggings|boots)$/.exec(short)
    if (m) [shape, colors] = [m[2], MATERIAL[m[1]]]
  }
  if (!shape || !colors) return null
  const palette: Record<string, string> = { ...COMMON, l: colors[0], m: colors[1], d: colors[2], k: colors[3] }
  const c = document.createElement('canvas')
  c.width = c.height = 16
  const g = c.getContext('2d')!
  SHAPES[shape].forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (!palette[ch]) return
      g.fillStyle = palette[ch]
      g.fillRect(x, y, 1, 1)
    })
  )
  return c.toDataURL()
}
