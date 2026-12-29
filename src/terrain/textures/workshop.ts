/**
 * 村子里干活的那些方块的纹理（v40），全是自己画的：堆肥桶、讲台、砂轮、切石机、织布机、制箭台、制图台、高炉、烟熏炉、木桶、炼药锅、钟。
 * 每张都是“这一点是什么颜色”的一个函数，painters.ts 拿去画（再加一点点深浅不一）。
 */
type At = (x: number, y: number) => number

/** 木板：4 条一排，接缝暗一点 */
const wood = (light: number, dark: number): At => (x, y) => (y % 4 === 3 || (x + (y >> 2) * 5) % 11 === 0 ? dark : light)
const OAK = wood(0xb08a54, 0x8a6a3c)
const DARK = wood(0x6b4b2a, 0x4e3419)
const rim = (x: number, y: number) => Math.min(x, y, 15 - x, 15 - y)
const inside = (x: number, y: number, a: number, b: number, c: number, d: number) => x >= a && x <= c && y >= b && y <= d
/** 一行一行写的小图，点是露出底下 */
const over = (base: At, rows: string[], ox: number, oy: number, key: Record<string, number>): At => (x, y) => key[rows[y - oy]?.[x - ox] ?? '.'] ?? base(x, y)
const stone: At = (x, y) => ((x * 7 + y * 13) % 5 ? 0x7e7e80 : 0x6c6c70)
const brickRow: At = (x, y) => (y % 4 === 3 || (x + (y >> 2) * 4) % 8 === 7 ? 0x4c4a4e : 0x6a686e)

export const WORKSHOP = {
  // 堆肥桶：竖着的木条，两道箍；里面是堆肥
  composter_side: (x, y) => (y === 2 || y === 13 ? 0x5a3f20 : x % 4 === 3 ? 0x6f5128 : 0x9c763f),
  composter_top: (x, y) => (rim(x, y) < 2 ? (rim(x, y) === 0 ? 0x5a3f20 : 0x9c763f) : 0x3f2c17),
  compost: (x, y) => ((x * 5 + y * 3) % 7 === 0 ? 0x7c9a3a : (x * 3 + y * 11) % 5 === 0 ? 0x4a3218 : 0x5f4322),
  // 讲台：摊开一本书
  lectern_top: over(OAK, ['ccccccccccc', 'cpppptppppc', 'cplllttlllpc'.slice(0, 11), 'cpppptppppc', 'cpllltlllpc', 'cpppptppppc', 'cpllltllppc', 'cpppptppppc', 'ccccccccccc'], 2, 3, { c: 0x8c2f2a, p: 0xf0e8d0, t: 0xcfc4a4, l: 0x8f8a78 }),
  lectern_side: (x, y) => (y < 2 || y > 13 ? 0x7a5a32 : x % 5 === 0 ? 0x6f5128 : OAK(x, y)),
  // 砂轮
  grindstone_wheel: (x, y) => { const d = Math.hypot(x - 7.5, y - 7.5); return d < 1.6 ? 0x5a3f20 : Math.floor(d) % 3 === 0 ? 0x86868a : 0x9a9a9e },
  // 切石机
  stonecutter_top: over(stone, ['ssssssssssss', '............', '............', 'wwwwwwwwwwww', '............', '............', 'ssssssssssss'], 2, 4, { s: 0x57575c, w: 0x2c2c30 }),
  stonecutter_side: (x, y) => (y < 9 ? 0x57575c : rim(x, y) === 0 ? 0x5a5a60 : stone(x, y)),
  saw: (x, y) => ((x + y) % 4 < 2 && Math.hypot(x - 7.5, y - 7.5) > 5.4 ? 0x9ea2a8 : Math.hypot(x - 7.5, y - 7.5) < 2 ? 0x6a6e74 : 0xd6dade),
  // 织布机：正面绷着线，织了半截布
  loom_front: over(OAK, ['bbbbbbbbbbbb', 'bwtwtwtwtwtb', 'bwtwtwtwtwtb', 'bwtwtwtwtwtb', 'bwtwtwtwtwtb', 'bbbbbbbbbbbb', 'brrwwrrwwrrb', 'bwwrrwwrrwwb', 'brrwwrrwwrrb', 'bwwrrwwrrwwb', 'bbbbbbbbbbbb'], 2, 2, { b: 0x5e4526, w: 0xe8e2d2, t: 0xb9b09a, r: 0xb0504a }),
  loom_side: over(OAK, ['bbbbbbbbbbbb', 'b..........b', 'b..........b', 'b..........b', 'b..........b', 'b..........b', 'bbbbbbbbbbbb'], 2, 4, { b: 0x6f5128 }),
  loom_top: (x, y) => (rim(x, y) === 0 ? 0x5e4526 : y > 4 && y < 11 ? (x % 2 ? 0xe8e2d2 : 0xb9b09a) : OAK(x, y)),
  // 制箭台：靶子和羽毛
  fletching_top: over((x, y) => (rim(x, y) === 0 ? 0x7d6a44 : 0xdcc794), ['..rrrr..', '.rwwwwr.', 'rwwrrwwr', 'rwrwwrwr', 'rwrwwrwr', 'rwwrrwwr', '.rwwwwr.', '..rrrr..'], 4, 4, { r: 0xb8483c, w: 0xf2ead4 }),
  fletching_side: over((x, y) => (y < 3 ? 0xdcc794 : wood(0xc9b27c, 0xa08a58)(x, y)), ['.......f', '......fw', 'h....fw.', '.h..s...', '..hs....', '..sh....', '.s..h...', 's....h..'], 4, 5, { f: 0xf4f4f4, w: 0xd0d0d0, s: 0x6b4b2a, h: 0x8a8d92 }),
  // 制图台：铺着一张地图
  cartography_top: over(DARK, ['pppppppppppp', 'pppggpppbbpp', 'ppgggggppbbp', 'ppggggggppbp', 'pppgggggpppp', 'pppppggppprp', 'pbbppppppppp', 'pbbbbppggppp', 'ppbbppggggpp', 'pppppppggppp', 'pppppppppppp'], 2, 2, { p: 0xe6d6a8, g: 0x8aa860, b: 0x7aa0c0, r: 0xb0403a }),
  cartography_side: over(DARK, ['bbbbbbbbbbbb', 'bpppppbssssb', 'bpgppbbssssb', 'bpppppbsspsb', 'bbbbbbbbbbbb'], 2, 5, { b: 0x3c2712, p: 0xe6d6a8, g: 0xb0403a, s: 0x7a5530 }),
  // 高炉：深色的砖，前面一个炉口；烟熏炉：木头包角
  blast_side: (x, y) => (y < 2 || y > 13 ? 0x4a484c : brickRow(x, y)),
  blast_top: (x, y) => (rim(x, y) < 2 ? 0x4a484c : inside(x, y, 5, 5, 10, 10) ? 0x2a282c : 0x78767c),
  blast_front: over((x, y) => (y < 2 || y > 13 ? 0x4a484c : brickRow(x, y)), ['mmmmmmmmmm', 'mddddddddm', 'mdmdmdmdmm', 'mddddddddm', 'mmmmmmmmmm', '..........', '.mmmmmmmm.', '.mddddddm.', '.mddddddm.'], 3, 3, { m: 0x9a98a0, d: 0x1c1a1e }),
  blast_front_on: over((x, y) => (y < 2 || y > 13 ? 0x4a484c : brickRow(x, y)), ['mmmmmmmmmm', 'mffffffffm', 'mfmfmfmfmm', 'moooooooom', 'mmmmmmmmmm', '..........', '.mmmmmmmm.', '.moffffom.', '.mooffoom.'], 3, 3, { m: 0x9a98a0, f: 0xffd060, o: 0xf08020 }),
  smoker_side: (x, y) => (x < 2 || x > 13 ? 0x5e4526 : y < 2 || y > 13 ? 0x5e4526 : brickRow(x, y)),
  smoker_top: (x, y) => (rim(x, y) < 2 ? 0x5e4526 : (x + y) % 4 === 0 ? 0x3a3436 : 0x6a686e),
  smoker_front: over((x, y) => (x < 2 || x > 13 || y < 2 ? 0x5e4526 : brickRow(x, y)), ['mmmmmmmmmm', 'mddddddddm', 'mddddddddm', 'mddddddddm', 'mmmmmmmmmm', '..........', '.gggggggg.', '.gdgdgdgg.', '.gggggggg.'], 3, 3, { m: 0x4a3218, d: 0x1c1a1e, g: 0x8a8d92 }),
  smoker_front_on: over((x, y) => (x < 2 || x > 13 || y < 2 ? 0x5e4526 : brickRow(x, y)), ['mmmmmmmmmm', 'mddffffddm', 'mdfoooofdm', 'mfooooooom', 'mmmmmmmmmm', '..........', '.gggggggg.', '.gogogogg.', '.gggggggg.'], 3, 3, { m: 0x4a3218, d: 0x3a1c14, g: 0x8a8d92, f: 0xffd060, o: 0xf08020 }),
  // 木桶
  barrel_side: (x, y) => (y === 3 || y === 12 ? 0x4a4c52 : x % 5 === 4 ? 0x5e4526 : 0x92703c),
  barrel_top: (x, y) => (rim(x, y) === 0 ? 0x5e4526 : rim(x, y) === 1 ? 0x4a4c52 : x % 5 === 4 ? 0x6f5128 : inside(x, y, 9, 9, 11, 11) ? 0x4e3419 : 0x9c763f),
  barrel_open: (x, y) => (rim(x, y) === 0 ? 0x5e4526 : rim(x, y) === 1 ? 0x4a4c52 : 0x24170a),
  // 炼药锅
  cauldron_side: (x, y) => (y < 2 ? 0x5a5c62 : (x * 3 + y * 5) % 11 === 0 ? 0x33353a : 0x44464c),
  cauldron_inner: (x, y) => ((x * 5 + y * 7) % 9 === 0 ? 0x2a2c30 : 0x35373c),
  // v41：信标中间那颗：四边亮，往里一圈深一圈浅
  beacon_core: (x, y) => [0xffffff, 0xc8fbff, 0x7fe6ee, 0x4cc4d6, 0x7fe6ee, 0xc8fbff, 0xeafeff, 0xffffff][rim(x, y)],
  // 钟
  bell: (x, y) => (y % 7 === 0 ? 0xffe98a : (x + y) % 9 === 0 ? 0xc99a28 : 0xeec23e)
} satisfies Record<string, At>
export type WorkshopTexture = keyof typeof WORKSHOP
