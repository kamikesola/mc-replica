// 魔法花园：v16 的示例脚本 mod。
// 方块、物品、纹理、配方、战利品表在 mod.json 和 data/ 里（和 v14 一样），这个文件只管“行为”。
// mc 对象的说明见 mods/README.md。

const SPROUT = 'garden:bean_sprout'
const PLANT = 'garden:bean_plant'
const BUSH = 'garden:bean_bush'
/** 每一级长成什么 */
const NEXT = { [SPROUT]: PLANT, [PLANT]: BUSH }
/** 能种魔豆的方块 */
const SOIL = ['minecraft:grass_block', 'minecraft:dirt', 'minecraft:farmland', 'minecraft:podzol', 'minecraft:rooted_dirt', 'minecraft:moss_block']

// ---------------------------------------------------------------- 方块事件

mc.on('useBlock', (e) => {
  const item = e.item?.id
  // 拿着魔豆右键泥土、草方块的顶面：上面是空气就种一棵豆芽
  if (item === 'garden:magic_bean' && e.face === 'up' && SOIL.includes(e.block.id)) {
    if (mc.world.getBlock(e.x, e.y + 1, e.z)?.id === 'minecraft:air') {
      mc.world.setBlock(e.x, e.y + 1, e.z, SPROUT)
      mc.player.consumeHeld(1)
    }
    e.cancel()
    return
  }
  // 拿着魔杖右键豆芽、豆苗：马上长一级
  if (item === 'garden:wand' && NEXT[e.block.id]) {
    mc.world.setBlock(e.x, e.y, e.z, NEXT[e.block.id])
    e.cancel()
  }
})

// 随机刻：豆芽 → 豆苗 → 豆丛。每次被挑中有 1/3 的机会长一级
// （默认随机刻速度下，一格平均 68 秒被挑中一次，长满大约 7 分钟；/gamerule randomTickSpeed 100 可以快很多）
// 淋着雨的话每次都长（v20）
for (const [from, to] of Object.entries(NEXT)) {
  mc.onRandomTick(from, (e) => {
    if (mc.world.isRainingAt(e.x, e.y, e.z) || Math.random() < 1 / 3) mc.world.setBlock(e.x, e.y, e.z, to)
  })
}

// 挖豆丛：自动补种——掉 2~4 颗魔豆，原地留一棵豆芽。按住 Shift 挖就是普通地挖掉（走战利品表）
mc.on('breakBlock', (e) => {
  if (e.block.id !== BUSH || mc.player.sneaking) return
  e.cancel()
  if (mc.player.mode === 'survival') mc.world.dropItem(e.x, e.y, e.z, 'garden:magic_bean', 2 + Math.floor(Math.random() * 3))
  mc.world.setBlock(e.x, e.y, e.z, SPROUT)
})

// 豆丛周围 8 格（上下 2 格）不刷怪：不用插火把（v27）
mc.on('spawn', (e) => {
  const [x, y, z] = [e.x, e.y, e.z].map(Math.floor)
  for (let a = x - 8; a <= x + 8; a++)
    for (let b = y - 2; b <= y + 2; b++) for (let c = z - 8; c <= z + 8; c++) if (mc.world.getBlock(a, b, c)?.id === BUSH) return e.cancel()
})

// 治疗药水（喷溅的、滞留的都行）砸在豆芽旁边：周围 2 格的豆芽、豆苗长一级（v26）
mc.on('splash', (e) => {
  if (!/^minecraft:(strong_)?healing$/.test(e.item.potion)) return
  const [x, y, z] = [e.x, e.y, e.z].map(Math.floor)
  for (let a = x - 2; a <= x + 2; a++)
    for (let b = y - 1; b <= y + 1; b++)
      for (let c = z - 2; c <= z + 2; c++) {
        const next = NEXT[mc.world.getBlock(a, b, c)?.id]
        if (next) mc.world.setBlock(a, b, c, next)
      }
})

// ---------------------------------------------------------------- 物品事件

// 魔杖对着空气右键：回 2 颗心，冷却 2 秒
let cooldown = 0
mc.on('useItem', (e) => {
  if (e.item?.id !== 'garden:wand') return
  e.cancel()
  if (cooldown > 0) {
    mc.player.actionBar(`魔杖还要 ${Math.ceil(cooldown / 20)} 秒才能再用`)
    return
  }
  mc.player.heal(4)
  // 自己的声音：assets/garden/sounds.json（v37）
  mc.world.playSound('garden:wand.heal', mc.player.x, mc.player.y, mc.player.z, { source: 'players' })
  cooldown = 40
  mc.player.actionBar('魔杖：回了 2 颗心')
})

// 魔杖打生物：不管冷却，伤害都是 6
mc.on('attack', (e) => {
  if (e.item?.id === 'garden:wand') e.damage = 6
})

// 吃面包有 1/5 的机会吃出一颗魔豆
mc.on('eat', (e) => {
  if (e.item.id === 'minecraft:bread' && Math.random() < 0.2) {
    mc.player.give('garden:magic_bean')
    mc.player.message('面包里吃出了一颗魔豆！')
  }
})

// ---------------------------------------------------------------- 每 tick、命令

mc.on('tick', () => {
  if (cooldown > 0) cooldown--
})

// 雷暴来了提醒一声（v20）
mc.on('weather', (e) => {
  if (e.weather === 'thunder') mc.player.actionBar('打雷了，魔豆长得正欢，人还是先进屋吧')
})

mc.command(
  'garden',
  () => {
    mc.player.give('garden:magic_bean', 16)
    mc.player.give('garden:wand')
    return '给了 16 颗魔豆和一根魔杖'
  },
  { description: '领一套种魔豆的东西' }
)

// 要塞里的地狱疣种在灵魂沙上，魔豆不挑：/fort 问问最近的要塞在哪（v29，要算一会儿，所以是 async）
mc.command(
  'fort',
  async () => {
    const r = await mc.world.findStructure('fortress', mc.player.x, mc.player.z)
    return r ? `最近的下界要塞在 x ${r.x}、z ${r.z}` : '这个维度没有要塞，去下界找'
  },
  { description: '最近的下界要塞在哪' }
)

// 不小心惹了一群僵尸猪灵：/sorry 让 40 格以内的都消气（v30）
mc.command(
  'sorry',
  () => {
    const mad = mc.world.getMobs(mc.player.x, mc.player.y, mc.player.z, 40).filter((m) => m.type === 'minecraft:zombified_piglin' && m.hunting)
    mad.forEach((m) => m.calm())
    return mad.length ? `${mad.length} 只僵尸猪灵消气了` : '附近没有在生气的'
  },
  { description: '让附近的僵尸猪灵消气' }
)

mc.command(
  'grow',
  (args) => {
    const r = args[0] === undefined ? 8 : Number(args[0])
    if (!(r >= 1 && r <= 32)) return '用法：/grow [半径 1~32]'
    const px = Math.floor(mc.player.x)
    const py = Math.floor(mc.player.y)
    const pz = Math.floor(mc.player.z)
    let n = 0
    for (let x = px - r; x <= px + r; x++)
      for (let y = py - 4; y <= py + 4; y++)
        for (let z = pz - r; z <= pz + r; z++) {
          const b = mc.world.getBlock(x, y, z)
          if (b && NEXT[b.id]) {
            mc.world.setBlock(x, y, z, BUSH)
            n++
          }
        }
    return `周围 ${r} 格里长大了 ${n} 棵魔豆`
  },
  { usage: '[半径]', description: '周围的魔豆一下子长成豆丛' }
)
