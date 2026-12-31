import { BOAT_KINDS } from '../entity/boat'
import { woodColor } from '../entity/gearArt'
import { DYE } from '../entity/mob'
import { DYE_RGB } from '../entity/models'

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
  crossbow: ['................', '...kkkkkkk......', '..kiillmmmkk....', '..kikkkkkmmk....', '..kik...kwks....', '..klk..kwkst....', '..klkkkwkstk....', '..kmkkwkstk.....', '..kmmkwstkk.....', '...kmmksttk.....', '...kkkstkkst....', '.....sst.kkst...', '....sst....tk...', '...sst..........', '...tt...........', '................'],
  crossbow_arrow: ['................', '...kkkkkkk......', '..iiillmmmkk....', '..kikkkkkmmk....', '..kiw...k.ks....', '..klkw.k.kst....', '..klkkw.kstk....', '..kmkk.wstk.....', '..kmmk.swkk.....', '...kmmkstwk.....', '...kkkstkkst....', '.....sst.kkst...', '....sst....tk...', '...sst..........', '...tt...........', '................'],
  bow: ['................', '....kkkkk.......', '...ksssstk......', '....kkkksstk....', '....w...kksk....', '.....w....kstk..', '......w....ksk..', '.......w...kstk.', '........w...ksk.', '.........w..ksk.', '..........w.ksk.', '...........wksk.', '............kk..', '................', '................', '................'],
  book: ['................', '................', '...kkkkkkkkk....', '..kmmmmmmmmlk...', '..kmlllllllmk...', '..kmmmmmmmmmk...', '..kmmmmmmmmmk...', '..kmmmmmmmmmk...', '..kmmmmmmmmmk...', '..kmmmmmmmmmk...', '..kdddddddddk...', '..kppppppppk....', '..kpppppppppk...', '...kkkkkkkkkk...', '................', '................'],
  ingot: ['................', '................', '................', '................', '.....kkkkkkkk...', '....kllllllmmk..', '...kllllllmmdk..', '..kllllllmmddk..', '..kkkkkkkkkddk..', '..kmmmmmmmkdk...', '..kmmmmmmmkk....', '..kkkkkkkkk.....', '................', '................', '................', '................'],
  gem: ['................', '................', '.....kkkkkk.....', '....klllmmmk....', '...kllllmmmdk...', '..klllllmmmmdk..', '..kkkkkkkkkkkk..', '..kllmmmmmmddk..', '...kllmmmmddk...', '....kllmmddk....', '.....klmmdk.....', '......kmdk......', '.......kk.......', '................', '................', '................'],
  // v27
  pearl: ['................', '................', '.....kkkkkk.....', '....kmmmmmmk....', '...kmllmmmmmk...', '..kmlllmmmmddk..', '..kmllmmmmmddk..', '..kmmmmmmmmddk..', '..kmmmmmmmdddk..', '..kmmmmmmddddk..', '..kmmmmddddddk..', '...kmdddddddk...', '....kddddddk....', '.....kkkkkk.....', '................', '................'],
  ender_eye: ['................', '................', '.....kkkkkk.....', '...kkllmmmmkk...', '..kllllppmmmdk..', '..kllmmppmmmdk..', '.klllmyppymmmdk.', '.kllmmyppymmmdk.', '.kllmmyppymmmdk.', '.klmmmyppymmddk.', '..kmmmmppmmddk..', '..kmmmmppmdddk..', '...kkmmdddddk...', '.....kkkkkk.....', '................', '................'],
  // v36：鞘翅、烟花火箭、展示框、潜影壳
  elytra: ['................', '..kk........kk..', '.kllk......kllk.', '.kllmk....kmllk.', '.kllmmk..kmmllk.', '.klmmmmkkmmmmlk.', '.klmdmmkkmmdmlk.', '.klmdmmkkmmdmlk.', '.klmdmdkkdmdmlk.', '.kmmdmdkkdmdmmk.', '.kmddmk..kmddmk.', '..kmddk..kddmk..', '..kmddk..kddmk..', '...kdk....kdk...', '....k......k....', '................'],
  rocket: ['...........kkk..', '..........krrrk.', '.........krrwrk.', '........krrwwrk.', '.......kwwrrrk..', '......kwwwwrk...', '......krwwwk....', '.....krrrwk.....', '....kwrrrk......', '....kkwrk.......', '....s.kk........', '...s............', '..s.............', '.s..............', 's...............', '................'],
  frame: ['................', '.kkkkkkkkkkkkkk.', '.klllllllllllmk.', '.klkkkkkkkkkkmk.', '.klkcccccccckmk.', '.klkcccccccckmk.', '.klkcccccccckmk.', '.klkcccccccckmk.', '.klkcccccccckmk.', '.klkcccccccckmk.', '.klkcccccccckmk.', '.klkcccccccckmk.', '.klkkkkkkkkkkmk.', '.kmmmmmmmmmmmdk.', '.kkkkkkkkkkkkkk.', '................'],
  shulker_shell: ['................', '................', '....kkkkkkkk....', '..kkllllllmmkk..', '.kllllllllmmmmk.', '.klllmmmmmmmmdk.', '.kllmmmmmmmmmdk.', '.kllmmmmmmmmddk.', '.klmmmmmmmmmddk.', '.kmmkkkkkkkkddk.', '.kmk..kddk..kdk.', '.kk...kddk...kk.', '.......kk.......', '................', '................', '................'],
  // v38：三叉戟、盾牌（i、j 是铁边）、船、带箱子的船、木筏（c、e、h 同装东西的矿车）
  trident: ['................', '..........kk..k.', '.........klk.klk', '..........kllklk', '.......kk..kmlk.', '......klk.kmmk..', '.......kllmmkk..', '........kkmkllk.', '.......kldkkklk.', '......kldk...k..', '.....kldk.......', '....kldk........', '...kldk.........', '..kldk..........', '.kldk...........', '.kkk............'],
  shield: ['................', '..kkkkkkkkkkkk..', '..kiiiiiiiiijk..', '..kilmmdlmmdjk..', '..kilmmdlmmdjk..', '..kilmmdlmmdjk..', '..kilmmiimmdjk..', '..kilmmijmmdjk..', '..kilmmdlmmdjk..', '..kilmmdlmmdjk..', '..kilmmdlmmdjk..', '..kjlmmdlmmdjk..', '...kjmmdlmmjk...', '....kjmdlmjk....', '.....kkjjkk.....', '.......kk.......'],
  boat: ['................', '................', '...........k....', '..........kstk..', '.........kstk...', '.kk.....kstk.kk.', 'kllk...kstk.klmk', 'klllkkkstkkkllmk', 'kmlllllsllllmmdk', '.kmmmmstmmmmmdk.', '.kkmmstmmmmmdkk.', '..kdstddddddk...', '...ktkkkkkkk....', '..kstk..........', '..kkk...........', '................'],
  chest_boat: ['................', '......eeeeee....', '.....ecccccce...', '.....ecchhcce...', '.....eeehheee...', '.kk..ecccccce.kk', 'kllk.eccccccekmk', 'klllkkkkkkkkkllk', 'kmllllllllllmmdk', '.kmmmmmmmmmmmdk.', '.kkmmmmmmmmmdkk.', '..kddddddddddk..', '...kkkkkkkkkk...', '................', '................', '................'],
  raft: ['................', '................', '...........k....', '..........kstk..', '.........kstk...', '........kstk....', '.kkkkkkkstkkkkk.', 'kllmkllstlkllmk.', 'kllmklstmklllmk.', 'kmmdkstmdkmmmdk.', 'kddkkddddkkdddk.', '.kk..kkkk..kkk..', '....kk..........', '................', '................', '................'],
  chest_raft: ['................', '.....eeeeee.....', '....ecccccce....', '....ecchhcce....', '....eeehheee....', '....ecccccce....', '.kkkeccccccekkk.', 'kllmkeeeeeekllmk', 'kllmkllmmkllllmk', 'kmmdkmmmdkmmmmdk', 'kddkkddddkkddddk', '.kk..kkkk..kkkk.', '................', '................', '................', '................'],
  // v35：末影水晶：玻璃框里一块亮的芯，下面是石头底座
  star: ['................', '.......kk.......', '.......kk.......', '......kllk......', '......kllk......', '.....kklmkk.....', '.kkkkkllmmkkkkk.', 'kllllllccmmmmmdk', 'kllllmmccmmmdddk', '.kkkkkmmmdkkkkk.', '.....kkmdkk.....', '......kmdk......', '......kmdk......', '.......kk.......', '.......kk.......', '................'],
  beacon: ['kkkkkkkkkkkkkkkk', 'kg............gk', 'k.g..........g.k', 'k..llllllllll..k', 'k..lmmmmmmmml..k', 'k..lmddddddml..k', 'k..lmdllllmml..k', 'k..lmdllllmml..k', 'k..lmdllllmml..k', 'k..lmmmmmmmml..k', 'k..llllllllll..k', 'k.oooooooooooo.k', 'k.opoopoopoopo.k', 'k.oooooooooooo.k', 'kg............gk', 'kkkkkkkkkkkkkkkk'],
  crystal: ['.......kk.......', '.....kkllkk.....', '...kkllllmmkk...', '..kllkkkkkkmdk..', '..kllkccwckmdk..', '..klkkcwwckkdk..', '..klkcwwcckmdk..', '..klkcwcccrmdk..', '..klkkccrrkkdk..', '..kmmkkkkkkddk..', '...kkmmmmddkk...', '.....kkmdkk.....', '....s..kk..t....', '...kssssttttk...', '...kstttttttk...', '....kkkkkkkk....'],
  lump: ['................', '................', '................', '......kkkk......', '....kkllmmkk....', '...kllllmmmmk...', '..klllmmmmmddk..', '..kllmmmkmmmdk..', '..klmmmmmmmddk..', '...kmmkmmmddk...', '...kmmmmmdddk...', '....kkddddkk....', '......kkkk......', '................', '................', '................'],
  stick: ['................', '................', '.............ss.', '............sst.', '...........sst..', '..........sst...', '.........sst....', '........sst.....', '.......sst......', '......sst.......', '.....sst........', '....sst.........', '...sst..........', '..sst...........', '..tt............', '................'],
  flint_and_steel: ['................', '................', '...kkkkk........', '..klmmmmk.......', '.klmkkkmmk......', '.kmk...kmdk.....', '.kmk....kk......', '.kmk............', '.kmmk....yyy....', '..kmdk..yffgy...', '...kk..yfffggy..', '.......yffgggy..', '........yfggy...', '.........yyy....', '................', '................'],
  arrow: ['................', '............kkk.', '...........kllk.', '..........kllk..', '.........sskk...', '........sst.....', '.......sst......', '......sst.......', '.....sst........', '....sst.........', '..wwst..........', '.wwwtw..........', '.ww.ww..........', '..www...........', '................', '................'],
  // v21
  fish_bucket: ['................', '.....fff........', '....fffffg.gg...', '..kkfkgffffgkk..', '.kllcffffgcggmk.', '.kmkccccccccckk.', '.klmkkkkkkkkmmk.', '..klllmmmmmmdk..', '..klllmmmmmmdk..', '..klllmmmmmmdk..', '...kllmmmmmdk...', '...kllmmmmmdk...', '...kllmmmmmdk...', '....kkkkkkkk....', '................', '................'],
  shears: ['................', '............kk..', '...........klmk.', '..........klmk..', '.........klmk...', '..kkkkkkklmk....', '.klllllllmk.....', '..kkkkkmmdk.....', '......kmkddk....', '.....kmk.kddk...', '....kaak..kbbk..', '...kak.k.kbkbk..', '...kakk..kb.bk..', '...kaak..kbbbk..', '....kk....kkk...', '................'],
  carpet: ['................', '................', '................', '................', '................', '.......ll.......', '.....llllll.....', '...llllmlllll...', '.lllmlllllmllll.', '.mlllllmlllllld.', '.mmmlllllllmddd.', '...mmmllllddd...', '.....mmmddd.....', '.......md.......', '................', '................'],
  bucket: ['................', '................', '................', '..kkkkkkkkkkkk..', '.kllcccccccclmk.', '.kmkccccccccckk.', '.klmkkkkkkkkmmk.', '..klllmmmmmmdk..', '..klllmmmmmmdk..', '..klllmmmmmmdk..', '...kllmmmmmdk...', '...kllmmmmmdk...', '...kllmmmmmdk...', '....kkkkkkkk....', '................', '................'],
  rod: ['.............ss.', '............ssw.', '...........sst.w', '..........sst..w', '.........sst...w', '........sst....w', '.......sst.....w', '......sst......w', '.....sst......w.', '....sst......w..', '...sst......w...', '..gst......kk...', '.ggg.......kk...', '.gg.............', '................', '................'],
  fish: ['................', '................', '...........kkkk.', '.........kkmmmk.', '.kk....kkllmmdk.', '.kmk..kllllmkdk.', '.kmmkkllllmmmdk.', '..kmmlllllmmddk.', '..kmmmllmmmmdk..', '.kmmkkmmmmmdk...', '.kmk..kddddk....', '.kk....kkkk.....', '................', '................', '................', '................'],
  puffer: ['................', '.....k..k..k....', '...k.kkkkkk..k..', '....kllllmmk....', '..kkllllmmmmkk..', '...klkllmmkmk...', '.k.kllllmmmmk.k.', '..kkmmwwwwmmkk..', '...kmwwwwwwmk...', '..k.kwwwwwwk.k..', '.....kkwwkk.....', '....k..kk..k....', '................', '................', '................', '................'],
  // v26：喷溅、滞留的瓶子（肚子更圆；滞留的口上冒着气），酿造要用的东西
  splash_bottle: ['................', '.....kk.........', '....ksssk.......', '....kttkk.......', '.....klmk.......', '.....klmkkk.....', '....kllccmmk....', '...klcceccccmk..', '...kleeccccccdk.', '..klceccccccchk.', '..klcccccccchhk.', '..kmccccccchhdk.', '...kmcccchhhdk..', '....kmmhhhddk...', '.....kkkkkkk....', '................'],
  lingering_bottle: ['.....w...w......', '....w.w.w.......', '......kkkk......', '......kttk......', '.......kk.......', '......klmk......', '.....klccmk.....', '....kleccccmk...', '...klceccccchk..', '...klcccccccck..', '...klccccccchk..', '...kmccccccchk..', '....kmcccchhk...', '.....kmmhhdk....', '......kkkkk.....', '................'],
  tipped: ['................', '............hhh.', '...........heeh.', '..........heech.', '.........sshhh..', '........sst.....', '.......sst......', '......sst.......', '.....sst........', '....sst.........', '..wwst..........', '.wwwtw..........', '.ww.ww..........', '..www...........', '................', '................'],
  rod_piece: ['................', '.............kk.', '............klmk', '...........klmk.', '..........klmk..', '.........klmk...', '........klmk....', '.......klmk.....', '......klmk......', '.....klmk.......', '....klmk........', '...klmk.........', '..klmk..........', '.klmk...........', '.kkk............', '................'],
  wart: ['................', '................', '......kkk.......', '.....klllkk.....', '....kllmmmmk....', '..kkklmmmmdk....', '.kllmkmmmddkkk..', '.klmmmkkkkkllmk.', '.kmmmdkllmklmmk.', '..kddkklmmmkmdk.', '...kkk.kmmdkkk..', '........kkk.....', '................', '................', '................', '................'],
  eye: ['................', '................', '................', '....kkkkkkk.....', '..kkllllllmkk...', '.kllwwwwwwmmmk..', '.klwwkkkkwwmmk..', 'klwwkrrrrkwwmdk.', 'klwwkrkkrkwwmdk.', 'klwwkrrrrkwwmdk.', '.kmwwkkkkwwmdk..', '.kmmwwwwwwmddk..', '..kkmmmmmddkk...', '....kkkkkkk.....', '................', '................'],
  tear: ['................', '.......kk.......', '.......klk......', '......kllk......', '......klmk......', '.....klllmk.....', '.....kllmmk.....', '....klllmmmk....', '....kllwmmmk....', '...kllwwmmmdk...', '...kllwmmmmdk...', '...klllmmmmdk...', '...kmlmmmmddk...', '....kmmmmddk....', '.....kkkkkk.....', '................'],
  melon: ['................', '................', '...kk...........', '..kmdk..........', '..kmrdkk........', '..kmrrrdk.......', '..kmrrkrdkk.....', '...kmrrrrrdk....', '...kmrrrkrrdk...', '....kmrrrrrrdk..', '....kmmrrrrrrdk.', '.....kkmmmrrrrk.', '.......kkkmmmmk.', '..........kkkk..', '................', '................'],
  foot: ['................', '..........kkk...', '.........klllk..', '........kllmmk..', '........klmmdk..', '.......kllmdk...', '.......klmmk....', '......kllmdk....', '.....kllmmk.....', '....kllmmdk.....', '..kkllmmdk......', '.kllllmmk.......', '.klmlmmdk.......', '.kwkwkddk.......', '..kkkkkk........', '................'],
  bottle: ['................', '......kkkk......', '......kssk......', '......kttk......', '.......kk.......', '......klmk......', '......klmk......', '.....kl..mk.....', '....klccccmk....', '...klccccccmk...', '...klccccccmk...', '...klccccccmk...', '...kmccccccdk...', '....kmccccdk....', '.....kkkkkk.....', '................'],
  bone: ['................', '...........kk...', '..........kllk..', '..........kllkk.', '..........kllllk', '.........kllllk.', '........kllmkk..', '.......kllmk....', '......kllmk.....', '.....kllmk......', '..kkkllmk.......', '.kllllmk........', 'kllllmk.........', '.kkllk..........', '..kllk..........', '...kk...........'],
  // v51：一卷拴绳，头上留着一个圈
  rope: ['................', '..........kkkk..', '.........klllmk.', '........klk..kmk', '........kmk..kmk', '....kkkkkmmkkmk.', '...kllllmkmmmk..', '..kllmmmmmkkkk..', '..klmkkkkmmk....', '.klmkllllkmmk...', '.klmklmmmkmmk...', '.kmmkkkkkmmdk...', '..kmmmmmmmdk....', '...kdddddkk.....', '....kkkkk.......', '................'],
  string: ['................', '................', '..........ll....', '........ll..l...', '.......l....l...', '......l....l....', '.....l...ll.....', '....l..ll.......', '...l.ll....l....', '...ll....ll.....', '.......ll..l....', '.....ll...l.....', '...ll...ll......', '..l..lll........', '...ll...........', '................'],
  hide: ['................', '...k......kk....', '..kmkkkkkkmmk...', '..kllllmmmmmdk..', '...klllmmmmdk...', '...kllmmmmmdk...', '...klmmmmmmdk...', '...klmmmmmmdk...', '...klmmmmmmmdk..', '..kllmmmmmmmdk..', '..kmmmmmmmmddk..', '..kmmkkkkkddk...', '...kk.....kk....', '................', '................', '................'],
  tag: ['................', '..........kk....', '.........kllk...', '........kl..lk..', '.......kll..mk..', '......kllllmmk..', '.....klllmmmdk..', '....klllmmmdk...', '...klllmmmdk....', '..klllmmmdk.....', '.klllmmmdk......', '.kmmmmmdk.......', '..kmmmdk........', '...kddk.........', '....kk..........', '................'],
  saddle: ['................', '................', '................', '...kk......kkk..', '..kllkkkkkkllmk.', '..kllllmmmmmmdk.', '..klmmmmmmmmddk.', '...kmmmmmmmddk..', '...kmmmkkkkkk...', '...kmmdk.k......', '....kmdk.k......', '....kddk.k......', '.....kk.fff.....', '........f.f.....', '........fff.....', '................'],
  shell: ['................', '................', '.....kkkkk......', '...kkllmmmkk....', '..kllwwwmmmdk...', '..klwwllwwmmdk..', '.kllwllllwmmdk..', '.kmwwlkklwmmdk..', '.kmwwllklwwmdk..', '.kmmwwwwwwmmdkk.', '..kmmmwwmmmddmk.', '..kkmmmmmmddmmk.', '....kkkkkkkkkk..', '................', '................', '................'],
  carrot: ['................', '...........w.w..', '..........www...', '.......kk.wwww..', '......klmkkww...', '.....kllmmmk....', '.....klmmmmk....', '....kllmmmdk....', '....klmmmdk.....', '...kllmmdk......', '...klmmdk.......', '..kllmdk........', '..klmdk.........', '.kmmdk..........', '.kkkk...........', '................'],
  stand: ['................', '.......yy.......', '.......yy.......', '.......yg.......', '.......yg.......', '..k....yg....k..', '..kk...yg...kk..', '...kkkkygkkkk...', '..klk..yg..klk..', '..kmk..yg..kmk..', '..kkk..yg..kkk..', '.......yg.......', '...kkkkkkkkkk...', '..kllmmkkllmmk..', '..kmmddkkmmddk..', '...kkkkkkkkkk...'],
  // v25：矿车；c 是装的东西，e 是它的边，h 是中间那一小块
  cart: ['................', '................', '................', '................', '................', 'kk............kk', 'klkkkkkkkkkkkklk', 'klllllllllllllmk', 'kmmmmmmmmmmmmmdk', '.kmmmmmmmmmmmdk.', '.kmmmmmmmmmmmdk.', '..kddddddddddk..', '...kkkkkkkkkk...', '...kdk....kdk...', '....k......k....', '................'],
  loaded_cart: ['................', '...eeeeeeeeee...', '...ecccccccce...', '...eccchhccce...', '...ecccccccce...', 'kk.ecccccccce.kk', 'klkkkkkkkkkkkklk', 'klllllllllllllmk', 'kmmmmmmmmmmmmmdk', '.kmmmmmmmmmmmdk.', '.kmmmmmmmmmmmdk.', '..kddddddddddk..', '...kkkkkkkkkk...', '...kdk....kdk...', '....k......k....', '................'],
  // v39
  wolf_armor: ['................', '................', '...kk......kkk..', '..kllkkkkkkllmk.', '..kllllllllllmk.', '..kmmmmmmmmmmdk.', '..kddddddddddk..', '..kllllllllmk...', '..kmmmmmmmmdk...', '..kddddddddk....', '..kllkkkkllk....', '..kmdk..kmdk....', '..kmdk..kmdk....', '..kkkk..kkkk....', '................', '................'],
  stew: ['................', '................', '................', '.....kkkkkk.....', '...kkccwcccckk..', '..kccccccwccccc.', '..kcwccccccccck.', '.kdkkcccccckkdk.', '.kldddkkkkddddk.', '.kllmmmmmmmmmdk.', '..kllmmmmmmmdk..', '...kllmmmmmdk...', '....kkmmmmkk....', '......kkkk......', '................', '................'],
  feather: ['................', '............kk..', '..........kklk..', '.........kllmk..', '........kllmmk..', '.......kllmmk...', '......kllmmk....', '.....kllmkmk....', '....kllmkmk.....', '....klmkmdk.....', '....kmkmdk......', '....kkmdk.......', '...kdkkk........', '..kdk...........', '..kk............', '................'],
  // v29：要塞、地牢的箱子里会有的
  horse_armor: ['................', '.....kk.........', '....kllk........', '...kllmmk.......', '..kllmmmmk......', '..klmmkmmmkkkk..', '..kmmk.kmmmmmmk.', '...kk..klmmmmmdk', '.......klmmmmmdk', '......kllmmmmmdk', '......klmmmmmddk', '......klmmkkmmdk', '......kmmdk.kmdk', '......kmdk..kkk.', '.......kk.......', '................'],
  disc: ['................', '................', '....kkkkkkkk....', '..kkmmmmmmmmkk..', '.kmmmdddddmlmmk.', '.kmmdmmmmmmdlmk.', 'kmmdmmcccmmmdmmk', 'kmmdmccwccmmdmmk', 'kmmdmccwccmmdmmk', 'kmmdmmcccmmmdmmk', '.kmldmmmmmmdmmk.', '.kmmldddddmmmmk.', '..kkmmmmmmmmkk..', '....kkkkkkkk....', '................', '................'],
  // v32：肉，左下角露一截骨头
  meat: ['................', '................', '......kkkkk.....', '....kkllllmkk...', '...kllwwllmmmk..', '..kllwwlllmmmdk.', '..klllllllmmmdk.', '..kllllllmmmmdk.', '..kmllllmmmmddk.', '...kmmmmmmmddk..', '...kkmmmmdddk...', '..ksskkddddk....', '.kssk..kkkk.....', '.ksk............', '..k.............', '................'],
  apple: ['................', '.........gg.....', '........gk......', '.......sk.......', '....kkkskkkk....', '...kllmkmmmmk...', '..kllmmmmmmmdk..', '..klmmmmmmmmdk..', '..klmmmmmmmmdk..', '..klmmmmmmmmdk..', '..kmmmmmmmmddk..', '...kmmmmmmddk...', '...kmmmmmdddk...', '....kkmkkddk....', '......k..kk.....', '................'],
  template: ['................', '..kkkkkkkkkkkk..', '..kllllllllllk..', '..klmmmmmmmmdk..', '..klmckkkkcmdk..', '..klmkccccmmdk..', '..klmkmmmmkmdk..', '..klmkcccckmdk..', '..klmkmmmmkmdk..', '..klmkcccckmdk..', '..klmkmmmmkmdk..', '..klmckkkkcmdk..', '..klmmmmmmmmdk..', '..kddddddddddk..', '..kkkkkkkkkkkk..', '................'],
  loaf: ['................', '................', '................', '..........kkkk..', '........kkllllk.', '......kkllmcmmk.', '....kkllmcmmmdk.', '...kllmcmmmmdk..', '..kllcmmmmmdk...', '.kllmmmmmddk....', '.klmmmmmddk.....', '.kmmmmddkk......', '.kdddddk........', '..kkkkk.........', '................', '................'],
  sheaf: ['................', '...........k.k..', '.........kklkmk.', '........kllmkmk.', '.......kllmkmdk.', '......kklmkmmk..', '.....klkkmmdk...', '....kllmmkdk....', '.....kkmmdk.....', '....ksskkk......', '....kssk........', '...kssk.........', '..kssk..........', '.ksk............', '.kk.............', '................'],
  seeds: ['................', '................', '................', '.....kk.........', '....klmk...kk...', '....kmdk..klmk..', '.....kk...kmdk..', '..kk.......kk...', '.klmk...kk......', '.kmdk..klmk.....', '..kk...kmdk.kk..', '........kk.klmk.', '....kk.....kmdk.', '...klmk.....kk..', '...kmdk.........', '....kk..........'],
  // v30
  nugget: ['................', '................', '................', '................', '......kkk.......', '.....kllmk......', '....kllmmmk.....', '....klmmmmdk....', '...klmmmmmdk....', '...kmmmmmddk....', '...kmmmmddk.....', '....kmdddk......', '.....kkkk.......', '................', '................', '................'],
  skull: ['................', '................', '...kkkkkkkkkk...', '...kllllllllk...', '...klmmmmmmdk...', '...klmmmmmmdk...', '...klmmmmmmdk...', '...kwwmmmmwwk...', '...kwwmmmmwwk...', '...kmmmyymmdk...', '...kmmmmmmmdk...', '...kyyyyyyyyk...', '...kmdmdmdmdk...', '...kkkkkkkkkk...', '................', '................'],
  // v22
  hopper: ['................', '................', '.kkkkkkkkkkkkkk.', '.klllllllllllmk.', '.klyyyyyyyyyymk.', '.klyyyyyyyyyymk.', '.klmmmmmmmmmmdk.', '.kmmmmmmmmmmddk.', '..kkkkmmmmkkkk..', '.....kmmmdk.....', '.....kmmmdk.....', '.....kkmdkk.....', '......kmdk......', '......kmdk......', '......kkkk......', '................'],
  anvil: ['................', '................', '.kkkkkkkkkkkkkk.', 'kllllllllllllmmk', 'klmmmmmmmmmmmmdk', 'kmmmmmmmmmmmmddk', '.kkkmmmmmmddkkk.', '....kkmmmdkk....', '.....kmmmdk.....', '.....kmmmdk.....', '....kklmmdkk....', '...kllmmmmddk...', '..kllmmmmmmddk..', '..kmmmmmmmmddk..', '..kkkkkkkkkkkk..', '................'],
  egg: ['................', '................', '......kkkk......', '.....kllmmk.....', '....kllmcmmk....', '....klccmmmk....', '...kllccmmmdk...', '...klmmmmccdk...', '...klmmmmccdk...', '...kmcmmmmmdk...', '...kmccmmmddk...', '....kmmmcddk....', '.....kkddkk.....', '.......kk.......', '................', '................'],
  bowl: ['................', '................', '................', '................', '................', '..kkkkkkkkkkkk..', '.kddddddddddddk.', '.kldddddddddddk.', '.kllmmmmmmmmmdk.', '..kllmmmmmmmdk..', '...kllmmmmmdk...', '....kkmmmmkk....', '......kkkk......', '................', '................', '................']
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
/** 刷怪蛋：底色 + 斑点的颜色 */
const egg = (base: string, spot: string): [string, [string, string, string, string], Record<string, string>] => ['egg', [base, base, base, '#2a2a2a'], { c: spot }]
/** 形状、颜色，还有个别字母换别的颜色（桶里装的东西 c） */
const SINGLE: Record<string, [string, [string, string, string, string], Record<string, string>?]> = {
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
  arrow: ['arrow', MATERIAL.stone],
  // v21
  bucket: ['bucket', MATERIAL.iron, { c: '#6b6b6b' }],
  // v51：装着鱼的
  cod_bucket: ['fish_bucket', MATERIAL.iron, { c: '#3f63e0', f: '#b89a6c', g: '#8a7048' }],
  salmon_bucket: ['fish_bucket', MATERIAL.iron, { c: '#3f63e0', f: '#c4473a', g: '#5d6f52' }],
  tropical_fish_bucket: ['fish_bucket', MATERIAL.iron, { c: '#3f63e0', f: '#f0852a', g: '#ffffff' }],
  pufferfish_bucket: ['fish_bucket', MATERIAL.iron, { c: '#3f63e0', f: '#e8b02e', g: '#fff2b8' }],
  axolotl_bucket: ['fish_bucket', MATERIAL.iron, { c: '#3f63e0', f: '#f7b6cf', g: '#c8508a' }],
  water_bucket: ['bucket', MATERIAL.iron, { c: '#3f63e0' }],
  lava_bucket: ['bucket', MATERIAL.iron, { c: '#f07a18' }],
  milk_bucket: ['bucket', MATERIAL.iron, { c: '#ffffff' }],
  powder_snow_bucket: ['bucket', MATERIAL.iron, { c: '#dceef8' }],
  shears: ['shears', MATERIAL.iron, { a: '#a8743a', b: '#8a5c2c' }], // v51
  fishing_rod: ['rod', MATERIAL.wooden, { k: '#c03028' }],
  carrot_on_a_stick: ['rod', MATERIAL.wooden, { k: '#ee8a1c' }],
  warped_fungus_on_a_stick: ['rod', MATERIAL.wooden, { k: '#1fae9e' }],
  cod: ['fish', ['#dcc59a', '#b89563', '#8c6d44', '#4a3820']],
  cooked_cod: ['fish', ['#f2e2c0', '#d8bb84', '#a88850', '#5c4726']],
  salmon: ['fish', ['#d8584e', '#a83a38', '#5f6b4e', '#33241f']],
  cooked_salmon: ['fish', ['#f0a070', '#d0744a', '#9c5030', '#4e2414']],
  tropical_fish: ['fish', ['#ffb04a', '#f0781e', '#ffffff', '#5a2a0c']],
  pufferfish: ['puffer', ['#ffe37a', '#eab52a', '#b8841a', '#5c420c']],
  glass_bottle: ['bottle', ['#ffffff', '#cfe4ea', '#a4c2cc', '#5c7680'], { c: '#00000000' }],
  potion: ['bottle', ['#ffffff', '#cfe4ea', '#a4c2cc', '#5c7680'], { c: '#3f63e0' }],
  // v26
  splash_potion: ['splash_bottle', ['#ffffff', '#cfe4ea', '#a4c2cc', '#5c7680'], { w: '#dfeef2' }],
  lingering_potion: ['lingering_bottle', ['#ffffff', '#cfe4ea', '#a4c2cc', '#5c7680'], { w: '#dfeef2' }],
  tipped_arrow: ['tipped', MATERIAL.stone],
  dragon_breath: ['bottle', ['#ffffff', '#cfe4ea', '#a4c2cc', '#5c7680'], { c: '#d060d8' }],
  brewing_stand: ['stand', ['#9a9a9a', '#727272', '#505050', '#262626'], { y: '#f0b02e', g: '#b86a0c' }],
  blaze_rod: ['rod_piece', ['#ffe06a', '#f0a81e', '#b86a0c', '#6a3204']],
  breeze_rod: ['rod_piece', ['#e6f4ff', '#a9c4e8', '#7a92c4', '#434f7c']],
  blaze_powder: ['lump', ['#ffe37a', '#f6a51e', '#c8620c', '#7a3006']],
  sugar: ['lump', ['#ffffff', '#f0f0f4', '#d4d4de', '#8c8c9a']],
  glowstone_dust: ['lump', ['#fff2a0', '#eac04a', '#b98420', '#6a460c']],
  nether_wart: ['wart', ['#e0483c', '#a81e1e', '#741414', '#3a0808']],
  spider_eye: ['eye', ['#d8606a', '#a83444', '#741c2c', '#380a14'], { w: '#f0a0a8', r: '#5a0c1a' }],
  fermented_spider_eye: ['eye', ['#c08a6a', '#94583c', '#663420', '#2e140a'], { w: '#d8b088', r: '#4a1c10' }],
  ghast_tear: ['tear', ['#ffffff', '#d8e8ec', '#a8c0c8', '#5e747c'], { w: '#ffffff' }],
  magma_cream: ['lump', ['#ffc04a', '#d8782a', '#7a9a2c', '#3c3410']],
  glistering_melon_slice: ['melon', ['#ffe37a', '#f0c030', '#c89018', '#5a4a10'], { r: '#e8503c' }],
  golden_carrot: ['carrot', ['#fff08a', '#eab838', '#b8801c', '#5f3c08'], { w: '#4aa02c' }],
  rabbit_foot: ['foot', ['#ecc890', '#c89a5c', '#94683a', '#4c3018'], { w: '#f4e4c8' }],
  phantom_membrane: ['hide', ['#e0dcc8', '#b0ae98', '#7e8072', '#42463e']],
  slime_ball: ['lump', ['#b8f0a0', '#78c860', '#4c9040', '#234c20']],
  // v29
  iron_horse_armor: ['horse_armor', MATERIAL.iron],
  golden_horse_armor: ['horse_armor', MATERIAL.golden],
  diamond_horse_armor: ['horse_armor', MATERIAL.diamond],
  leather_horse_armor: ['horse_armor', MATERIAL.leather],
  music_disc_13: ['disc', ['#5a5a5a', '#2c2c2c', '#444444', '#101010'], { c: '#e0c050' }],
  music_disc_cat: ['disc', ['#5a5a5a', '#2c2c2c', '#444444', '#101010'], { c: '#4fae44' }],
  music_disc_otherside: ['disc', ['#5a5a5a', '#2c2c2c', '#444444', '#101010'], { c: '#3fb0c8' }],
  apple: ['apple', ['#ff8a7a', '#e0302a', '#a81a1c', '#4a0a0c'], { g: '#4fae44' }],
  golden_apple: ['apple', MATERIAL.golden, { g: '#4fae44' }],
  enchanted_golden_apple: ['apple', ['#fff6c8', '#f6d44a', '#c890e0', '#6a2c94'], { g: '#4fae44' }],
  rib_armor_trim_smithing_template: ['template', ['#8a8f98', '#5e636c', '#42464e', '#1e2026'], { c: '#c8543c' }],
  // v32：堡垒遗迹的箱子里的
  porkchop: ['meat', ['#ffb8b0', '#ee8f8a', '#c0625f', '#6a2a2a'], { w: '#ffe4dc', s: '#f0e8d8' }],
  cooked_porkchop: ['meat', ['#e8b880', '#c08a50', '#8c5a2c', '#472a10'], { w: '#f4d8a8', s: '#f0e8d8' }],
  beef: ['meat', ['#f0625a', '#d03a36', '#982424', '#4a0e10'], { w: '#ffd8d0', s: '#f0e8d8' }],
  cooked_beef: ['meat', ['#a8704a', '#7c4a2c', '#56301a', '#2a1408'], { w: '#c89870', s: '#f0e8d8' }],
  mutton: ['meat', ['#f08078', '#d85850', '#a03a36', '#541a1a'], { w: '#ffe8e0', s: '#f0e8d8' }],
  cooked_mutton: ['meat', ['#c08a58', '#946238', '#684222', '#341e0c'], { w: '#dcb080', s: '#f0e8d8' }],
  netherite_scrap: ['lump', ['#9a7a6a', '#6a4a40', '#48302a', '#1e1210']],
  netherite_upgrade_smithing_template: ['template', ['#8a8f98', '#5e636c', '#42464e', '#1e2026'], { c: '#d8a83c' }],
  snout_armor_trim_smithing_template: ['template', ['#8a8f98', '#5e636c', '#42464e', '#1e2026'], { c: '#e89a9a' }],
  music_disc_pigstep: ['disc', ['#5a5a5a', '#2c2c2c', '#444444', '#101010'], { c: '#d84a3c' }],
  piglin_banner_pattern: ['template', ['#fff8e4', '#e8dcbc', '#c0b088', '#6a5c3c'], { c: '#c07a5a' }],
  bread: ['loaf', ['#e8b868', '#c08a3c', '#8e5f22', '#4c300e'], { c: '#f0cf90' }],
  wheat: ['sheaf', ['#f0dc80', '#d8b84a', '#a88428', '#5c4612'], { s: '#a8a040' }],
  wheat_seeds: ['seeds', ['#a8d060', '#6f9a30', '#4c701c', '#26380c']],
  pumpkin_seeds: ['seeds', ['#fff4d0', '#e8d49c', '#b8a068', '#5c4e2c']],
  melon_seeds: ['seeds', ['#7a6a5a', '#4a3c30', '#30261e', '#14100c']],
  beetroot_seeds: ['seeds', ['#e0c890', '#b0905c', '#806438', '#3e3018']],
  // v22
  minecart: ['cart', MATERIAL.iron],
  chest_minecart: ['loaded_cart', MATERIAL.iron, { c: '#a8743a', e: '#4a2f14', h: '#d8d8d8' }],
  hopper_minecart: ['loaded_cart', MATERIAL.iron, { c: '#48484d', e: '#232326', h: '#2c2c30' }],
  furnace_minecart: ['loaded_cart', MATERIAL.iron, { c: '#7c7c7c', e: '#3a3a3a', h: '#f08a28' }],
  tnt_minecart: ['loaded_cart', MATERIAL.iron, { c: '#c8321e', e: '#6a150c', h: '#f0f0f0' }],
  hopper: ['hopper', ['#7c7c82', '#56565b', '#414146', '#232326']],
  anvil: ['anvil', ['#7a7a80', '#55555a', '#404045', '#222225']],
  chipped_anvil: ['anvil', ['#7a7a80', '#4e4e53', '#38383c', '#222225']],
  damaged_anvil: ['anvil', ['#6a6a70', '#434347', '#2c2c30', '#1a1a1c']],
  camel_spawn_egg: egg('#fcc369', '#cb9337'),
  llama_spawn_egg: egg('#c09e7d', '#995f40'),
  trader_llama_spawn_egg: egg('#eaa430', '#456296'),
  wandering_trader_spawn_egg: egg('#456296', '#eaa430'),
  snow_golem_spawn_egg: egg('#d9f2f2', '#81a4a4'),
  strider_spawn_egg: egg('#9c3436', '#4d494d'),
  pig_spawn_egg: egg('#f0a5a2', '#db635f'),
  cow_spawn_egg: egg('#443626', '#a1a1a1'),
  sheep_spawn_egg: egg('#e7e7e7', '#ffb5b5'),
  chicken_spawn_egg: egg('#a1a1a1', '#ff0000'),
  zombie_spawn_egg: egg('#00afaf', '#799c65'),
  skeleton_spawn_egg: egg('#c1c1c1', '#494949'),
  creeper_spawn_egg: egg('#0da70b', '#1a1a1a'),
  spider_spawn_egg: egg('#342d27', '#a80e0e'),
  // v27（末影人的蛋原版是黑底黑斑，这里的斑点用它眼睛的紫色，不然看不出来）
  slime_spawn_egg: egg('#51a03e', '#7ebf6e'),
  witch_spawn_egg: egg('#340000', '#51a03e'),
  enderman_spawn_egg: egg('#161616', '#cc4ff0'),
  blaze_spawn_egg: egg('#f6b201', '#fff87e'),
  // v30
  zombified_piglin_spawn_egg: egg('#ea9393', '#4c7129'),
  wither_skeleton_spawn_egg: egg('#141414', '#474d4d'),
  magma_cube_spawn_egg: egg('#340000', '#fcfc00'),
  ghast_spawn_egg: egg('#f9f9f9', '#bcbcbc'),
  // v31
  nether_brick: ['ingot', ['#6e3a40', '#452026', '#2e1418', '#160709']],
  brick: ['ingot', ['#d88a70', '#b05a44', '#86402e', '#44190e']],
  spectral_arrow: ['arrow', ['#fff6a8', '#f0cc3a', '#b88a18', '#5a400a']],
  piglin_spawn_egg: egg('#995f40', '#f9f3a4'),
  piglin_brute_spawn_egg: egg('#592a10', '#f9f3a4'),
  hoglin_spawn_egg: egg('#c66e55', '#5f6464'),
  silverfish_spawn_egg: egg('#6e6e6e', '#303030'),
  zoglin_spawn_egg: egg('#c66e55', '#e6e6e6'),
  crossbow: ['crossbow', MATERIAL.wooden, { i: '#8d8d8d' }],
  crossbow_arrow: ['crossbow_arrow', MATERIAL.wooden, { i: '#d8d8d8', w: '#b08850' }],
  gold_nugget: ['nugget', MATERIAL.golden],
  iron_nugget: ['nugget', MATERIAL.iron],
  wither_skeleton_skull: ['skull', ['#5a5a5c', '#3c3c3e', '#262628', '#0e0e10'], { w: '#0a0a0a', y: '#0a0a0a' }],
  skeleton_skull: ['skull', ['#e4e4e4', '#c4c4c4', '#969696', '#3e3e3e'], { w: '#2a2a2a', y: '#4a4a4a' }],
  zombie_head: ['skull', ['#78a85c', '#5c8c48', '#446a34', '#1e3416'], { w: '#101010', y: '#33502a' }],
  creeper_head: ['skull', ['#86d070', '#58a848', '#3c7c30', '#183c12'], { w: '#101010', y: '#101010' }],
  end_crystal: ['crystal', ['#f4ecff', '#d2bdf2', '#a58ccc', '#4e3a72'], { c: '#ee6fd0', w: '#ffffff', r: '#b83a9c', s: '#6a6870', t: '#46444c' }], // v35
  // v41
  nether_star: ['star', ['#ffffff', '#e6f2ee', '#a9c8c4', '#4f6f70'], { c: '#fff6b8' }],
  wither_spawn_egg: egg('#141414', '#4d72a0'),
  beacon: ['beacon', ['#e8ffff', '#8feaf0', '#46b8c8', '#5a7c84'], { g: '#c8e4ea', o: '#1c1430', p: '#38265c' }],
  // v39
  ...dyes(),
  wolf_armor: ['wolf_armor', ['#c89484', '#a06a60', '#744842', '#3a2220']],
  armadillo_scute: ['tag', ['#d8a090', '#b07468', '#80504a', '#3f2422']],
  chicken: ['meat', ['#fbe0cc', '#eebfa4', '#c48e74', '#6e4636'], { w: '#fff2e8', s: '#f0e8d8' }],
  cooked_chicken: ['meat', ['#e0a860', '#b87c38', '#86561e', '#42280c'], { w: '#f4cc90', s: '#f0e8d8' }],
  rabbit: ['meat', ['#f6c0b0', '#e09a88', '#b06c5e', '#5c322a'], { w: '#ffe6dc', s: '#f0e8d8' }],
  cooked_rabbit: ['meat', ['#d89c60', '#ac743c', '#7c4e22', '#3c240e'], { w: '#ecc48c', s: '#f0e8d8' }],
  rabbit_stew: ['stew', MATERIAL.wooden, { c: '#c8783c', w: '#f0c088' }],
  rabbit_hide: ['hide', ['#e0c49c', '#c4a274', '#96784e', '#4c3a24']],
  feather: ['feather', ['#ffffff', '#e4e4e4', '#b8b8b8', '#6c6c6c']],
  horse_spawn_egg: egg('#c09e7d', '#eee500'),
  donkey_spawn_egg: egg('#534539', '#867566'),
  mule_spawn_egg: egg('#1b0200', '#51331d'),
  wolf_spawn_egg: egg('#d7d3d3', '#ceaf96'),
  cat_spawn_egg: egg('#efc88e', '#957256'),
  ocelot_spawn_egg: egg('#efde7d', '#564434'),
  // v38
  trident: ['trident', ['#9fe6d2', '#4fa89a', '#2c6f6a', '#0d2b2c']],
  shield: ['shield', ['#b08a58', '#8a6538', '#5f4424', '#2a2018'], { i: '#d0d0d4', j: '#8a8a90' }],
  ...boats(),
  ...carpets(),
  // v36
  elytra: ['elytra', ['#c4c0dc', '#9a96b6', '#6e6a8c', '#35324a']],
  firework_rocket: ['rocket', MATERIAL.iron, { k: '#4a1414', r: '#d0342c', w: '#f0ead8', s: '#b89a68' }],
  item_frame: ['frame', MATERIAL.wooden, { c: '#a8805a' }],
  glow_item_frame: ['frame', MATERIAL.wooden, { c: '#d8c878' }],
  shulker_shell: ['shulker_shell', ['#c89ac8', '#986898', '#6e4a70', '#3a2440']],
  shulker_spawn_egg: egg('#946794', '#4d3852'),
  popped_chorus_fruit: ['lump', ['#d8b0d8', '#a878a8', '#7a5080', '#3c2444']],
  paper: ['tag', ['#ffffff', '#ececec', '#cfcfcf', '#8a8a8a']],
  spire_armor_trim_smithing_template: ['template', ['#8a8f98', '#5e636c', '#42464e', '#1e2026'], { c: '#b06ab8' }],
  dragon_head: ['skull', ['#3a3840', '#242228', '#161418', '#050507'], { w: '#d05ae0', y: '#0a0a0c' }],
  ender_pearl: ['pearl', ['#9ff0dc', '#2f8a7c', '#14504a', '#062522']],
  ender_eye: ['ender_eye', ['#b9e8a0', '#6fb07a', '#2f7a5c', '#0b2f28'], { p: '#0c1614', y: '#e4f58a' }],
  bone: ['bone', ['#f4f1e2', '#d2ccb4', '#a8a288', '#5e5a48']],
  lead: ['rope', ['#b08a5c', '#8a6640', '#664828', '#3a2814']],
  string: ['string', ['#e8e8e8', '#c8c8c8', '#a0a0a0', '#606060']],
  leather: ['hide', MATERIAL.leather],
  name_tag: ['tag', ['#e8d9b0', '#c8b080', '#9a8458', '#52432a']],
  saddle: ['saddle', ['#c87a3a', '#9c5424', '#6e3814', '#331806']],
  nautilus_shell: ['shell', ['#f6d9cc', '#dba894', '#b07a68', '#5e3a30']],
  bowl: ['bowl', MATERIAL.wooden],
  ink_sac: ['lump', ['#4c4c58', '#2a2a34', '#1a1a20', '#08080c']],
  gunpowder: ['lump', ['#8c8c8c', '#646464', '#484848', '#242424']],
  rotten_flesh: ['lump', ['#c07a50', '#98502e', '#5f6a34', '#3a2012']]
}

/** 十六种染料（v39）：一小撮粉 */
function dyes(): typeof SINGLE {
  return Object.fromEntries(
    DYE.map((name, i) => {
      const rgb = [16, 8, 0].map((n) => (DYE_RGB[i] >> n) & 255)
      const css = (k: number) => `rgb(${rgb.map((v) => Math.min(255, Math.round(v * k + (k > 1 ? 24 : 0)))).join()})`
      return [`${name}_dye`, ['lump', [css(1.2), css(1), css(0.7), css(0.35)]]]
    })
  )
}

/** 船和木筏（v38）：每种木头一个颜色，和船身的贴图一样（entity/gearArt.ts） */
/** 十六种颜色的地毯（v51）：没有资源包的时候羊毛都是一个颜色，图标上得分得清 */
function carpets(): typeof SINGLE {
  const css = (rgb: number, k: number) => `rgb(${[16, 8, 0].map((n) => Math.round(((rgb >> n) & 255) * k)).join()})`
  return Object.fromEntries(DYE.map((d, i) => [`${d}_carpet`, ['carpet', [css(DYE_RGB[i], 1), css(DYE_RGB[i], 0.85), css(DYE_RGB[i], 0.66), css(DYE_RGB[i], 0.4)]]]))
}

function boats(): typeof SINGLE {
  const out: typeof SINGLE = {}
  for (const kind of BOAT_KINDS) {
    const rgb = woodColor(kind.replace(/_(chest_)?(boat|raft)$/, ''))
    const css = (k: number) => `rgb(${rgb.map((v) => Math.min(255, Math.round(v * k))).join()})`
    const shape = `${kind.includes('_chest_') ? 'chest_' : ''}${kind.endsWith('raft') ? 'raft' : 'boat'}`
    out[kind] = [shape, [css(1.15), css(0.95), css(0.72), css(0.3)], { s: css(1.05), t: css(0.6), c: '#a8743a', e: '#4a2f14', h: '#d8d8d8' }]
  }
  return out
}

/** 画得出来就返回图片地址，画不出来返回 null。liquid：药水、药箭头的颜色（v26） */
export function itemArt(short: string, liquid?: number): string | null {
  let shape: string | undefined
  let colors: [string, string, string, string] | undefined
  let extra: Record<string, string> | undefined
  if (SINGLE[short]) [shape, colors, extra] = SINGLE[short]
  else {
    const m = /^([a-z]+)_(sword|pickaxe|axe|shovel|hoe|helmet|chestplate|leggings|boots)$/.exec(short)
    if (m) [shape, colors] = [m[2], MATERIAL[m[1]]]
  }
  if (!shape || !colors) return null
  const palette: Record<string, string> = { ...COMMON, l: colors[0], m: colors[1], d: colors[2], k: colors[3], ...extra }
  if (liquid !== undefined) {
    const rgb = [16, 8, 0].map((n) => (liquid >> n) & 255)
    const css = (k: number) => `rgb(${rgb.map((v) => Math.min(255, Math.round(v * k))).join()})`
    Object.assign(palette, { c: css(1), e: css(1.35), h: css(0.62) })
  }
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
