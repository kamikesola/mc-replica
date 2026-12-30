/**
 * 同一段操作，换个版本再来一遍，看结果是不是一模一样（v42，拆主控类的时候用的）。
 *
 * 用法：打开游戏，等世界加载好，把整个文件粘贴到浏览器控制台里，然后
 *   copy(replay.run(1, 2000).join('\n'))
 * 在另一个版本里做同样的事，比两份文字。每一行是 20 个 tick 以后的样子：人在哪、多少血、背包里有什么、每只生物在哪，
 * 还有随机数用到第几个了——哪怕只多抽了一次随机数，后面就全都对不上。
 *
 * 随机数、时钟、攒着的零头时间、生物编号的奇偶都换成固定的，只留中间一圈区块，不再加载，世界一步一步走。跑完要刷新页面。
 */
window.replay = {
  /** 几组生物：打架的、动物、杂的 */
  scenes: {
    1: { night: true, mobs: [['zombie', 5, 5], ['skeleton', -6, 3], ['creeper', 9, -8], ['spider', -3, -9]] },
    2: { night: false, mobs: [['cow', 3, 3], ['sheep', -3, 2], ['wolf', 5, -2], ['iron_golem', 8, 8], ['pig', 2, -6]] },
    3: { night: true, mobs: [['witch', 7, 2], ['enderman', -7, -7], ['blaze', 4, 9], ['villager', -4, 4], ['zombie', -8, 4], ['horse', 3, -4]] },
    4: { night: true, mobs: [['wither', 10, 10], ['slime', -5, -5]] },
    5: { night: true, mobs: [['piglin', 5, 5], ['hoglin', -6, 3], ['zombified_piglin', 9, -8], ['wither_skeleton', -3, -9], ['ghast', 12, 12]] }
  },
  Y: 150,
  /** 在空中搭一块场地，围上墙；只搭一次 */
  build() {
    if (this.update) return
    // 会飞的怪物能飞到场地外面，那边加载了多少区块每次都不同：只留中间一圈，这一圈没加载完就先不开始
    const near = ([x, z]) => Math.hypot(x, z) <= 3.2
    const all = [...game.terrain.chunks]
    if (all.filter(([, k]) => near([k.cx, k.cz]) && k.light).length < 37) throw new Error('世界还没加载完，再等几秒')
    for (const [key, k] of all) if (!near([k.cx, k.cz])) game.terrain.chunks.delete(key)
    const { terrain: t, control: c, scripts, parseState } = game
    for (const s of ['doMobSpawning false', 'randomTickSpeed 0', 'doWeatherCycle false', 'mobGriefing false']) scripts.input('/gamerule ' + s)
    const stone = parseState('minecraft:stone')
    for (let x = -20; x <= 20; x++)
      for (let z = -20; z <= 20; z++) {
        t.setBlock(x, this.Y - 1, z, stone)
        if (Math.abs(x) === 20 || Math.abs(z) === 20) for (let y = 0; y < 3; y++) t.setBlock(x, this.Y + y, z, stone)
      }
    this.update = c.update.bind(c)
    c.update = () => {}
    t.update = () => {}
  },
  run(scene, ticks, seed = 11) {
    this.build()
    const { control: c, terrain: t } = game
    const e = c.entities
    const Y = this.Y
    // 动物每隔一个 tick 才想一次事情，是哪一个 tick 看编号的奇偶；让这一场的第一只总是双数
    while (e.summon('pig', 0, Y, 0, 0).id % 2 === 0);
    let s = (seed + scene) >>> 0
    Math.random = () => {
      s = (s + 0x6d2b79f5) >>> 0
      let x = Math.imul(s ^ (s >>> 15), 1 | s)
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296
    }
    let now = 1e6 * seed
    performance.now = () => now
    // 攒着的零头时间：放在半个 tick 上，免得浮点误差让某一次多走或者少走一个 tick
    c.acc = 0.025
    Object.defineProperty(c.control, 'isLocked', { configurable: true, get: () => true, set: () => {} })
    const it = (item, count = 1) => ({ item: 'minecraft:' + item, count })
    const again = () => {
      c.vitals.respawn()
      c.teleport(0.5, Y, 0.5)
      ;(c.me ?? c).deathHandled = false
    }
    Object.assign(e, { mobs: [], orbs: [], arrows: [], thrown: [] })
    c.drops = []
    c.setMode('survival')
    c.difficulty = 'normal'
    again()
    c.head.rotation.set(0, 0, 0)
    const { slots, armor } = c.inventory
    slots.fill(null)
    armor.fill(null)
    ;['diamond_sword', 'bow', 'arrow', 'cobblestone', 'bread', 'snowball', 'iron_pickaxe'].forEach((n, i) => (slots[i] = it(n, [1, 1, 64, 64, 20, 16, 1][i])))
    armor[2] = it('iron_chestplate')
    c.slot = 0
    const { night, mobs } = this.scenes[scene]
    t.dayTime = night ? 14000 : 6000
    for (const [k, x, z] of mobs) e.summon(k, x, Y, z, 0)
    const key = (type, code) => document.dispatchEvent(new KeyboardEvent(type, { code }))
    const down = (button) => document.dispatchEvent(new MouseEvent('mousedown', { button }))
    const up = (button) => document.dispatchEvent(new MouseEvent('mouseup', { button }))
    /** 每 200 tick 一轮：走、横着走、跳、打、射箭、放方块、挖、吃、扔雪球 */
    const at = {
      5: () => key('keydown', 'KeyW'), 40: () => key('keyup', 'KeyW'),
      45: () => key('keydown', 'KeyD'), 60: () => key('keyup', 'KeyD'),
      62: () => key('keydown', 'Space'), 64: () => key('keyup', 'Space'),
      100: () => ((c.slot = 1), down(2)), 130: () => up(2),
      132: () => ((c.slot = 3), (c.head.rotation.x = -1.2)), 134: () => (down(2), up(2)),
      136: () => ((c.slot = 6), down(0)), 170: () => up(0),
      171: () => ((c.head.rotation.x = 0), (c.slot = 4), down(2)), 196: () => (up(2), (c.slot = 0)),
      198: () => ((c.slot = 5), down(2), up(2), (c.slot = 0))
    }
    const out = []
    for (let i = 0; i < ticks; i++) {
      const k = i % 200
      at[k]?.()
      c.head.rotation.y += 0.03
      if (k < 100 && k % 12 === 0) down(0), up(0)
      now += 50
      this.update(0.05)
      if (i % 20 === 19) {
        const p = c.player.pos
        const list = e.mobs.map((m) => [m.kind, m.pos.x.toFixed(9), m.pos.z.toFixed(9), m.vitals.health])
        const bag = slots.map((x) => (x ? x.item + x.count + (x.damage || '') : '')).join('|')
        out.push([i, p.x, p.y, p.z, c.vitals.health, c.vitals.food.foodLevel, c.xp.total, s, list, e.arrows.length, c.drops.length, bag].join(';'))
      }
      if (c.vitals.dead) again()
    }
    return out
  }
}
