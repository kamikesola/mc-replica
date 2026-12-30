// 保镖（v42 的示例）：世界里可以有别的人了，这里教他跟着你、替你打怪。
// 他和你一样是个玩家：会挨打、会饿、会死，所以要给他剑、盔甲和吃的。这里只管“按哪个键”，别的都是游戏自己的规则。
const NAME = '保镖'
const REACH = 2.8 // 剑够得着多远
const SIGHT = 10 // 多近的怪物才管
const CALM = ['enderman', 'zombified_piglin', 'piglin'].map((k) => 'minecraft:' + k) // 不惹就没事的
const FOES = /^minecraft:(zombie|husk|drowned|skeleton|stray|bogged|creeper|spider|cave_spider|witch|slime|silverfish|zombie_villager|wither_skeleton|blaze|magma_cube|hoglin|piglin_brute)$/

let cooldown = 0
let boss = '' // 跟着谁；空着是守在原地
const buddy = () => mc.players.find((p) => p.name === NAME)

mc.command(
  'buddy',
  () => {
    const old = buddy()
    if (old) {
      old.leave()
      return `${NAME}走了`
    }
    const p = mc.addPlayer(NAME, { x: mc.player.x, y: mc.player.y, z: mc.player.z, mode: 'survival' })
    p.give('minecraft:iron_sword')
    p.give('minecraft:bread', 16)
    boss = mc.player.name
    p.say('跟着你走。拿着钟按右键，告诉我做什么')
    return `叫来了${NAME}，再输入一次 /buddy 让他走`
  },
  { description: '叫来、送走一个保镖' }
)

mc.on('tick', () => {
  const p = buddy()
  if (!p || p.health <= 0) return
  if (cooldown > 0) cooldown--
  const far = (m) => Math.hypot(m.x - p.x, m.y - p.y, m.z - p.z)
  const foe = mc.world.getMobs(p.x, p.y, p.z, SIGHT).find((m) => FOES.test(m.type) || (CALM.includes(m.type) && m.hunting))
  // 没有怪物、血也不多了：吃面包
  const eating = !foe && p.health < p.maxHealth - 4 && p.food < 20
  p.select(eating ? 1 : 0)
  p.press({ use: eating })
  if (!foe) {
    p.press({ forward: 0, sprint: false })
    return p.follow(mc.players.some((o) => o.name === boss) ? boss : null)
  }
  p.follow(null)
  p.lookAt(foe.x, foe.y + 0.8, foe.z)
  p.press({ forward: far(foe) > REACH - 0.4 ? 1 : 0, sprint: far(foe) > 5 })
  if (far(foe) < REACH && cooldown === 0) {
    p.click('left')
    cooldown = 13 // 剑挥一下要歇 12.5 tick
  }
})

// 自己的界面（v45）：拿着钟按右键，翻开一排按钮。来做客的朋友也能用，保镖就跟着他走
mc.on('useItem', (e) => {
  if (e.item?.id !== 'minecraft:clock' || !buddy()) return
  e.cancel()
  mc.openMenu(e.player, {
    title: `${NAME}，${boss ? `跟着${boss}` : '守在这里'}`,
    items: { 0: { item: 'lead', name: '跟着我' }, 1: { item: 'shield', name: '守在这里' }, 2: { item: 'bread', name: '给他 16 个面包' }, 8: { item: 'oak_door', name: '走吧' } },
    onClick: ({ slot, menu }) => {
      const p = buddy()
      if (!p) return menu.close()
      if (slot === 0) boss = e.player.name
      if (slot === 1) boss = ''
      if (slot === 2) p.give('minecraft:bread', 16)
      if (slot === 8) p.leave()
      if (slot <= 2 || slot === 8) menu.close()
    }
  })
})

// 他打死了、被打死了，说一声
mc.on('death', (e) => {
  if (e.name === NAME) mc.message(`${NAME}倒下了，一会儿自己回来`)
})
