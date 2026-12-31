/**
 * v16：脚本 mod 和随机刻。
 *
 * 游戏本体（Control）要 three.js 和浏览器，这里不 new 它，而是给 ScriptHost 一个假的世界（GameBridge）：
 * 方块存在真的 Chunk 里（随机刻要遍历区块的 section），玩家、背包、聊天栏是几个简单的对象。
 * Control 里调事件的地方（右键、挖、放、吃、打、tick）在浏览器里检查。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setMods, validateMod, type ModPackage } from '../src/mod/content'
import { loadModFromDisk } from './loadMods'
import { makeZip } from './helpers/fileFormats'

const garden = loadModFromDisk('garden')
// 方块表在模块加载时建好，要先 setMods 再加载游戏模块
setMods([garden])
const { parseState, fullStateName } = await import('../src/terrain/blocks')
const { default: Chunk } = await import('../src/terrain/chunk/Chunk')
const { RandomTicker } = await import('../src/terrain/randomTick')
const { ScriptHost, blockInfo, itemInfo, NOT_PET } = await import('../src/mod/script')
const { Experience } = await import('../src/player/xp')
const { Vitals } = await import('../src/player/vitals')
type Bridge = import('../src/mod/script').GameBridge
type ItemStack = import('../src/items/items').ItemStack

const S = (name: string) => {
  const s = parseState(name)
  assert.ok(s !== undefined, name)
  return s
}

/** 假的世界：一个 3×3 区块的小岛（y 0..31），y=4 是草方块，下面是石头 */
function fakeWorld() {
  const chunks = new Map<string, InstanceType<typeof Chunk>>()
  for (let cx = -1; cx <= 1; cx++)
    for (let cz = -1; cz <= 1; cz++) {
      const c = new Chunk(cx, cz, 0, 32)
      for (let x = 0; x < 16; x++)
        for (let z = 0; z < 16; z++) {
          for (let y = 0; y < 4; y++) c.set(x, y, z, S('minecraft:stone'))
          c.set(x, 4, z, S('minecraft:grass_block[snowy=false]'))
        }
      chunks.set(`${cx},${cz}`, c)
    }
  const chunkAt = (x: number, z: number) => chunks.get(`${Math.floor(x / 16)},${Math.floor(z / 16)}`)
  const messages: [string, string][] = []
  const drops: [number, number, number, ItemStack][] = []
  const inventory: ItemStack[] = []
  const xp = new Experience()
  const xpDrops: [number, number, number, number][] = []
  const state = { x: 0.5, y: 5, z: 0.5, health: 10, mode: 'survival' as 'survival' | 'creative', sneaking: false, held: null as ItemStack | null, time: 0, consumed: 0, dimension: 'overworld' as string }
  const weather = { kind: 'clear' as 'clear' | 'rain' | 'thunder', ticks: undefined as number | undefined, booms: [] as [number, number, number, number, boolean][], bolts: [] as [number, number, number, boolean][], mobs: [] as [string, number, number, number][], cycle: true, snow: 1 }
  const fx = new Vitals() // v26：药水效果
  const player = {
    get x() {
      return state.x
    },
    get y() {
      return state.y
    },
    get z() {
      return state.z
    },
    get health() {
      return state.health
    },
    maxHealth: 20,
    food: 20,
    get mode() {
      return state.mode
    },
    get sneaking() {
      return state.sneaking
    },
    get held() {
      return state.held
    },
    gliding: false,
    velocity: { x: 0, y: 0, z: 0 },
    setVelocity: (x: number, y: number, z: number) => void Object.assign(player.velocity, { x, y, z }),
    setHealth: (h: number) => void (state.health = Math.min(Math.max(h, 0), 20)),
    consumeHeld: (n: number) => {
      if (state.mode === 'survival') state.consumed += n
    },
    get level() {
      return xp.level
    },
    get totalXp() {
      return xp.total
    },
    giveXp: (n: number) => xp.add(n),
    effects: () => [...fx.effects].map(([id, e]) => ({ id: `minecraft:${id}`, amplifier: e.amplifier, duration: e.duration })),
    addEffect: (id: string, a: number, t: number) => fx.addEffect(id, a, t),
    removeEffect: (id: string | null) => (id === null ? fx.effects.size > 0 && (fx.clearEffects(), true) : fx.removeEffect(id)),
    giveLevels: (n: number) => xp.addLevels(n),
    setHeld: (st: ItemStack | null) => void (state.held = st),
    teleport: (x: number, y: number, z: number) => Object.assign(state, { x, y, z })
  }
  const box: (ItemStack | null)[] = [{ item: 'minecraft:stone', count: 3 }, null]
  const falls: unknown[][] = []
  const cages = [{ mob: 'minecraft:zombie', delay: 20 }]
  const bridge: Bridge = {
    getBlock: (x, y, z) => {
      const c = chunkAt(x, z)
      return c ? c.get(((x % 16) + 16) % 16, y, ((z % 16) + 16) % 16) : null
    },
    setBlock: (x, y, z, s) => {
      const c = chunkAt(x, z)
      if (!c) return false
      c.set(((x % 16) + 16) % 16, y, ((z % 16) + 16) % 16, s)
      return true
    },
    dropItem: (x, y, z, st) => void drops.push([x, y, z, st]),
    dropXp: (x, y, z, n) => void xpDrops.push([x, y, z, n]),
    give: (st) => void inventory.push(st),
    message: (text, where) => void messages.push([where, text]),
    player: () => player,
    chunks: () => chunks.values(),
    getTime: () => state.time,
    setTime: (t) => void (state.time = t),
    getWeather: () => weather.kind,
    setWeather: (kind, ticks) => void Object.assign(weather, { kind, ticks }),
    sound: (id, x, y, z, volume, pitch, source) => void weather.booms.push([id, x, y, z, volume, pitch, source] as never),
    isRainingAt: (_x, y) => weather.kind !== 'clear' && y > 4,
    strikeLightning: (x, y, z, visualOnly) => {
      weather.bolts.push([x, y, z, visualOnly])
      return true
    },
    place: async (kind, id, x, y, z, rot) => (id === 'my:none' ? null : (falls.push(['放', kind, id, x, y, z, rot]), { blocks: 12, skipped: id === 'my:far' ? 3 : 0, mobs: 2 })),
    fall: (x, y, z) => y > 0 && !!falls.push([x, y, z]),
    container: (x, y, z) => (y === 3 ? { size: box.length, get: (i) => box[i], set: (i, st) => void (box[i] = st), changed: () => void falls.push(['存', x, z]) } : null),
    insert: (_x, _y, _z, st) => Math.max(0, st.count - 10),
    signalAt: (x) => x,
    carts: (x, y, z, r) => (r >= 1 ? [{ type: 'minecraft:minecart', x, y, z, vx: 0, vy: 0, vz: 0, rider: null, riders: [], removed: false, setVelocity: (a, b, c) => void falls.push(['推', a, b, c]), eject: () => {} }] : []),
    mobs: (x, y, z, r) => (r >= 5 ? [{ type: 'minecraft:zombified_piglin', x, y, z, health: 20, maxHealth: 20, baby: false, size: null, holding: null, hunting: true, removed: false, ...NOT_PET, provoke: () => !!falls.push(['惹']), calm: () => void falls.push(['消气']), hurt: (n) => !!falls.push(['打', n]), setVelocity: () => {}, remove: () => void falls.push(['拿走']) }] : []),
    fireball: (x, y, z, d, power) => void weather.booms.push([x, y, z, [d.x, d.y, d.z], power] as never),
    listenSignal: (b) => void falls.push(['听', b]),
    splash: (x, y, z, potion, lingering) => void weather.booms.push([x, y, z, potion, lingering] as never),
    explode: (x, y, z, power, fire) => void weather.booms.push([x, y, z, power, fire]),
    dimension: () => state.dimension as never,
    changeDimension: (to, at) => {
      if (to === 'end') return false
      state.dimension = to
      if (at) Object.assign(state, at)
      return true
    },
    locate: async (x, _z, id) => (id === 'minecraft:fortress' && x < 1000 ? { id, x: 160, z: -48 } : null),
    spawner: (x, y) => (y === 9 ? cages[x] : null),
    setSpawner: (x, _y, _z, kind) => /^(blaze|pig)$/.test(kind) && !!(cages[x].mob = `minecraft:${kind}`),
    summon: (kind, x, y, z, opts) => /^(pig|zombie|tnt|slime|enderman)$/.test(kind) && !!weather.mobs.push([kind, x, y, z, ...(opts?.size || opts?.carrying ? [opts.size ?? opts.carrying] : [])] as never),
    rules: { doWeatherCycle: { type: 'boolean', get: () => weather.cycle, set: (v) => void (weather.cycle = !!v) }, snowAccumulationHeight: { type: 'number', get: () => weather.snow, set: (v) => void (weather.snow = Number(v)) } }
  }
  return { bridge, box, falls, state, weather, messages, drops, inventory, chunks, xp, xpDrops }
}

/** 一个只有脚本的 mod */
const scriptMod = (id: string, script: string): ModPackage => ({ manifest: { id, name: id, version: '1', script: 'main.js' }, files: {}, script })

/** 临时换掉 Math.random */
function withRandom<T>(r: number, f: () => T): T {
  const old = Math.random
  Math.random = () => r
  try {
    return f()
  } finally {
    Math.random = old
  }
}

// ---------------------------------------------------------------- 随机刻

test('随机刻：挑格子的公式和原版 ServerLevel.getBlockRandomPos 一样', () => {
  // 原版（Java int 运算）：randValue = randValue * 3 + 1013904223; k = randValue >> 2
  const java = (seed: number, n: number) => {
    let r = BigInt(seed)
    const out: number[][] = []
    for (let i = 0; i < n; i++) {
      r = BigInt.asIntN(32, r * 3n + 1013904223n)
      const k = Number(r >> 2n)
      out.push([k & 15, (k >> 16) & 15, (k >> 8) & 15])
    }
    return out
  }
  for (const seed of [0, 1, -1, 123456789, -2147483648, 2147483647]) {
    const t = new RandomTicker(seed)
    assert.deepEqual(Array.from({ length: 50 }, () => t.nextPos()), java(seed, 50), String(seed))
  }
})

test('随机刻：每个 section 挑 randomTickSpeed 格；离玩家 128 格以外、没有会随机刻的方块的 section 跳过', () => {
  const stone = S('minecraft:stone')
  const ticking = new Uint8Array(stone + 1)
  ticking[stone] = 1
  // 整个 section 都是石头：每 tick 每个 section 正好 3 次
  const full = new Chunk(0, 0, 0, 32)
  for (let i = 0; i < 4096; i++) full.setRaw(i, stone)
  const t = new RandomTicker(42)
  const hits: number[][] = []
  assert.equal(t.tick([full], [{ x: 8, z: 8 }], ticking, (x, y, z) => void hits.push([x, y, z])), 3)
  assert.ok(hits.every(([x, y, z]) => x >= 0 && x < 16 && y >= 0 && y < 16 && z >= 0 && z < 16))
  // 第二个 section 是空气（调色板里没有石头）：跳过，所以 LCG 也没有多走
  const t2 = new RandomTicker(42)
  t2.nextPos(), t2.nextPos(), t2.nextPos()
  assert.deepEqual(t.nextPos(), t2.nextPos())
  // speed 改成 10、0
  t.speed = 10
  assert.equal(t.tick([full], [{ x: 8, z: 8 }], ticking, () => {}), 10)
  t.speed = 0
  assert.equal(t.tick([full], [{ x: 8, z: 8 }], ticking, () => {}), 0)
  // 区块中心 (8, 8) 离玩家正好 128 格：不算（原版 < 16384）
  t.speed = 3
  assert.equal(t.tick([full], [{ x: 8 + 128, z: 8 }], ticking, () => {}), 0)
  assert.equal(t.tick([full], [{ x: 8 + 127.9, z: 8 }], ticking, () => {}), 3)
})

test('随机刻：平均一格每 4096 / 3 tick 被挑中一次，每格都挑得到', () => {
  const stone = S('minecraft:stone')
  const ticking = new Uint8Array(stone + 1)
  ticking[stone] = 1
  const c = new Chunk(0, 0, 0, 16)
  for (let i = 0; i < 4096; i++) c.setRaw(i, stone)
  const count = new Uint32Array(4096)
  const t = new RandomTicker(7)
  const ticks = 4096 * 20
  for (let i = 0; i < ticks; i++) t.tick([c], [{ x: 8, z: 8 }], ticking, (x, y, z) => void count[(y * 16 + z) * 16 + x]++)
  // 每格期望 60 次。原版的 LCG 没有真随机那么匀：这个种子下最少 24 次、最多 111 次（真随机大约 33..90），
  // 但每格都会被挑到。这里只检查总数和“都挑到了”
  assert.equal(count.reduce((a, b) => a + b, 0), ticks * 3)
  assert.ok(Math.min(...count) > 0, `${Math.min(...count)}..${Math.max(...count)}`)
})

// ---------------------------------------------------------------- 示例 mod「魔法花园」

function gardenHost() {
  const w = fakeWorld()
  const host = new ScriptHost(w.bridge)
  assert.deepEqual(host.load([garden]), ['garden'])
  return { ...w, host }
}

test('魔法花园：加载、种魔豆（只能种在泥土、草的顶面）、魔杖催熟', () => {
  const { host, state, messages } = gardenHost()
  assert.ok(host.active)
  assert.deepEqual(messages, [])
  const grass = S('minecraft:grass_block[snowy=false]')
  const use = (x: number, y: number, z: number, face: 'up' | 'north', item: string | null) => {
    state.held = item ? { item, count: 5 } : null
    const s = w0(host, x, y, z)
    return host.emit('useBlock', { x, y, z, face, block: blockInfo(s), item: item ? { id: item, count: 5 } : null })
  }
  const w0 = (h: typeof host, x: number, y: number, z: number) => (h as unknown as { game: Bridge }).game.getBlock(x, y, z)!
  const get = (x: number, y: number, z: number) => fullStateName(w0(host, x, y, z))
  // 顶面：种下去，生存模式用掉一颗，事件被 cancel（不会再去放方块、吃东西）
  assert.equal(w0(host, 2, 4, 2), grass)
  assert.equal(use(2, 4, 2, 'up', 'garden:magic_bean').cancelled, true)
  assert.equal(get(2, 5, 2), 'garden:bean_sprout')
  assert.equal(state.consumed, 1)
  // 侧面、石头上：不管
  assert.equal(use(3, 4, 3, 'north', 'garden:magic_bean').cancelled, false)
  assert.equal(get(3, 5, 3), 'minecraft:air')
  assert.equal(use(3, 3, 3, 'up', 'garden:magic_bean').cancelled, false)
  // 上面不是空气：cancel 了但不种、不扣
  assert.equal(use(2, 4, 2, 'up', 'garden:magic_bean').cancelled, true)
  assert.equal(state.consumed, 1)
  // 创造模式不扣
  state.mode = 'creative'
  use(5, 4, 5, 'up', 'garden:magic_bean')
  assert.equal(state.consumed, 1)
  state.mode = 'survival'
  // 魔杖：豆芽 → 豆苗 → 豆丛，豆丛不再长
  assert.equal(use(2, 5, 2, 'up', 'garden:wand').cancelled, true)
  assert.equal(get(2, 5, 2), 'garden:bean_plant')
  use(2, 5, 2, 'up', 'garden:wand')
  assert.equal(get(2, 5, 2), 'garden:bean_bush')
  assert.equal(use(2, 5, 2, 'up', 'garden:wand').cancelled, false)
  // 空手右键草：不管
  assert.equal(use(6, 4, 6, 'up', null).cancelled, false)
})

test('魔法花园：随机刻让豆子一级级长大，只动豆子', () => {
  const { host, bridge } = gardenHost()
  const sprout = S('garden:bean_sprout')
  for (let i = 0; i < 6; i++) bridge.setBlock(i * 3, 5, 1, sprout)
  const stoneBefore = [...bridge.chunks()].map((c) => c.flat.filter((s) => s === S('minecraft:stone')).length)
  host.ticker.speed = 200
  // Math.random 固定 0.1 < 1/3：每次挑中都长
  withRandom(0.1, () => {
    for (let i = 0; i < 2000; i++) host.tick()
  })
  for (let i = 0; i < 6; i++) assert.equal(blockInfo(bridge.getBlock(i * 3, 5, 1)!).id, 'garden:bean_bush', `第 ${i} 棵`)
  assert.deepEqual([...bridge.chunks()].map((c) => c.flat.filter((s) => s === S('minecraft:stone')).length), stoneBefore)
  // Math.random 0.9 > 1/3：挑中了也不长
  bridge.setBlock(1, 5, 1, sprout)
  withRandom(0.9, () => {
    for (let i = 0; i < 2000; i++) host.tick()
  })
  assert.equal(blockInfo(bridge.getBlock(1, 5, 1)!).id, 'garden:bean_sprout')
})

test('魔法花园：挖豆丛自动补种（生存模式掉 2~4 颗），按住 Shift 照常挖', () => {
  const { host, bridge, state, drops } = gardenHost()
  const bush = S('garden:bean_bush')
  bridge.setBlock(1, 5, 1, bush)
  const dig = () => host.emit('breakBlock', { x: 1, y: 5, z: 1, block: blockInfo(bridge.getBlock(1, 5, 1)!), item: null })
  assert.equal(withRandom(0.99, dig).cancelled, true)
  assert.equal(blockInfo(bridge.getBlock(1, 5, 1)!).id, 'garden:bean_sprout')
  assert.deepEqual(drops, [[1, 5, 1, { item: 'garden:magic_bean', count: 4 }]])
  // 豆芽：不管（走战利品表）
  assert.equal(dig().cancelled, false)
  // 创造模式：补种但不掉
  bridge.setBlock(1, 5, 1, bush)
  state.mode = 'creative'
  assert.equal(dig().cancelled, true)
  assert.equal(drops.length, 1)
  // Shift
  bridge.setBlock(1, 5, 1, bush)
  state.sneaking = true
  assert.equal(dig().cancelled, false)
})

test('魔法花园：魔杖右键回血（冷却 2 秒）、打生物伤害 6；吃面包可能吃出魔豆', () => {
  const { host, state, messages, inventory } = gardenHost()
  const wand = { id: 'garden:wand', count: 1 }
  assert.equal(host.emit('useItem', { item: wand }).cancelled, true)
  assert.equal(state.health, 14)
  host.emit('useItem', { item: wand })
  assert.equal(state.health, 14)
  assert.deepEqual(messages.at(-1), ['actionbar', '魔杖还要 2 秒才能再用'])
  for (let i = 0; i < 40; i++) host.tick()
  host.emit('useItem', { item: wand })
  assert.equal(state.health, 18)
  // 别的东西不管（会照常去吃、拉弓）
  assert.equal(host.emit('useItem', { item: { id: 'minecraft:bread', count: 1 } }).cancelled, false)
  // 打生物
  const target = { type: 'minecraft:pig', x: 0, y: 0, z: 0, health: 10 }
  assert.equal(host.emit('attack', { target, item: wand, damage: 1 }).damage, 6)
  assert.equal(host.emit('attack', { target, item: { id: 'minecraft:stick', count: 1 }, damage: 1 }).damage, 1)
  // 面包
  withRandom(0.1, () => host.emit('eat', { item: { id: 'minecraft:bread', count: 1 } }))
  assert.deepEqual(inventory, [{ item: 'garden:magic_bean', count: 1 }])
  withRandom(0.5, () => host.emit('eat', { item: { id: 'minecraft:bread', count: 1 } }))
  withRandom(0.1, () => host.emit('eat', { item: { id: 'minecraft:apple', count: 1 } }))
  assert.equal(inventory.length, 1)
})

test('魔法花园：/garden、/grow；/help 里有它们', () => {
  const { host, bridge, inventory } = gardenHost()
  assert.deepEqual(host.input('/garden'), ['给了 16 颗魔豆和一根魔杖'])
  assert.deepEqual(inventory, [
    { item: 'garden:magic_bean', count: 16 },
    { item: 'garden:wand', count: 1 }
  ])
  bridge.setBlock(3, 5, 3, S('garden:bean_sprout'))
  bridge.setBlock(-4, 6, 2, S('garden:bean_plant'))
  bridge.setBlock(20, 5, 0, S('garden:bean_sprout')) // 半径 8 以外
  assert.deepEqual(host.input('/grow'), ['周围 8 格里长大了 2 棵魔豆'])
  assert.equal(blockInfo(bridge.getBlock(3, 5, 3)!).id, 'garden:bean_bush')
  assert.equal(blockInfo(bridge.getBlock(20, 5, 0)!).id, 'garden:bean_sprout')
  assert.deepEqual(host.input('/grow 100'), ['用法：/grow [半径 1~32]'])
  assert.deepEqual(host.input('/garden:grow 30'), ['周围 30 格里长大了 1 棵魔豆'])
  const help = host.input('/help')[0]
  assert.match(help, /\/garden —— 领一套种魔豆的东西/)
  assert.match(help, /\/grow \[半径\] —— /)
  assert.match(help, /\/give <物品> \[数量\]/)
})

// ---------------------------------------------------------------- 内置命令、聊天

test('天气的命令和接口（v20）：/weather、/summon、/gamerule、mc.world.weather、weather 和 lightning 事件', () => {
  const w = fakeWorld()
  const host = new ScriptHost(w.bridge)
  assert.deepEqual(host.input('/weather rain 30s'), ['天气设成了下雨'])
  assert.deepEqual([w.weather.kind, w.weather.ticks], ['rain', 600])
  host.input('/weather thunder')
  assert.deepEqual([w.weather.kind, w.weather.ticks], ['thunder', undefined])
  assert.match(host.input('/weather snow')[0], /用法/)
  assert.match(host.input('/weather rain soon')[0], /时长/)
  host.input('/summon lightning_bolt ~ ~ ~3')
  assert.deepEqual(w.weather.bolts, [[0.5, 5, 3.5, false]])
  host.input('/summon minecraft:pig')
  assert.deepEqual(w.weather.mobs, [['pig', 0.5, 5, 0.5]])
  assert.match(host.input('/summon dragon')[0], /没有这种生物/)
  assert.deepEqual(host.input('/gamerule doWeatherCycle'), ['doWeatherCycle = true'])
  assert.deepEqual(host.input('/gamerule doWeatherCycle false'), ['doWeatherCycle 设成了 false'])
  assert.match(host.input('/gamerule doWeatherCycle 1')[0], /true 或 false/)
  assert.deepEqual(host.input('/gamerule snowAccumulationHeight 8'), ['snowAccumulationHeight 设成了 8'])
  assert.match(host.input('/gamerule nope')[0], /有这些规则：randomTickSpeed、doWeatherCycle/)

  const seen: string[] = []
  ;(globalThis as Record<string, unknown>).seen = seen
  host.load([scriptMod('storm', `
    mc.on('weather', (e) => seen.push('变成 ' + e.weather))
    mc.on('lightning', (e) => { if (e.y > 100) e.cancel() })
    mc.command('storm', () => { mc.world.weather = 'rain'; mc.world.setWeather('thunder', 200); mc.world.strikeLightning(1, 2, 3, { visualOnly: true }); mc.world.summon('zombie', 1, 2, 3); return mc.world.weather + ' ' + mc.world.isRainingAt(0, 9, 0) })
  `)])
  assert.deepEqual(host.input('/storm'), ['thunder true'])
  assert.equal(w.weather.ticks, 200)
  assert.deepEqual(w.weather.bolts.at(-1), [1, 2, 3, true])
  assert.deepEqual(w.weather.mobs.at(-1), ['zombie', 1, 2, 3])
  host.emit('weather', { weather: 'rain' })
  assert.deepEqual(seen, ['变成 rain'])
  assert.equal(host.emit('lightning', { x: 0, y: 120, z: 0 }).cancelled, true)
  assert.equal(host.emit('lightning', { x: 0, y: 70, z: 0 }).cancelled, false)
  delete (globalThis as Record<string, unknown>).seen
})

test('事件带着是谁做的（v36）：e.player 就是 mc.player；不是玩家做的是 null；glide、itemFrame 能拦', () => {
  const w = fakeWorld()
  const host = new ScriptHost(w.bridge)
  const who: string[] = []
  Object.assign(globalThis, { who })
  host.load([scriptMod('who', `
    for (const n of ['useItem', 'deflect', 'teleport', 'crystal', 'weather']) mc.on(n, (e) => who.push(n + ':' + (e.player === mc.player ? '玩家' : e.player)))
    mc.on('glide', (e) => { e.player.setVelocity(0, 1, 0); if (e.y > 100) e.cancel() })
    mc.on('itemFrame', (e) => { if (e.action === 'hit' && !e.player) e.cancel() })
  `)])
  const at = { x: 0, y: 5, z: 0 }
  host.emit('useItem', { item: { id: 'minecraft:stick', count: 1 } } as never)
  host.emit('deflect', { ...at, by: 'minecraft:player' } as never)
  host.emit('deflect', { ...at, by: null } as never)
  host.emit('teleport', { ...at, entity: 'minecraft:enderman' } as never)
  host.emit('teleport', { ...at, entity: 'minecraft:player' } as never)
  host.emit('crystal', { ...at, byPlayer: true, blast: false })
  host.emit('weather', { weather: 'rain' })
  assert.deepEqual(who, ['useItem:玩家', 'deflect:玩家', 'deflect:null', 'teleport:null', 'teleport:玩家', 'crystal:玩家', 'weather:null'])
  assert.equal(host.emit('glide', { ...at, player: true }).cancelled, false)
  assert.equal(host.emit('glide', { x: 0, y: 120, z: 0, player: true }).cancelled, true)
  assert.deepEqual(w.bridge.player().velocity, { x: 0, y: 1, z: 0 })
  const frame = (player: boolean) => host.emit('itemFrame', { ...at, face: 'north', action: 'hit', item: null, player }).cancelled
  assert.deepEqual([frame(true), frame(false)], [false, true])
  delete (globalThis as Record<string, unknown>).who
})

test('钓鱼、爆炸的接口（v21）：fish 事件能改钓到的东西、能拦；mc.world.explode；/summon tnt', () => {
  const w = fakeWorld()
  const host = new ScriptHost(w.bridge)
  assert.deepEqual(host.input('/summon tnt ~ ~5 ~'), ['放了一个点着的 TNT'])
  assert.deepEqual(w.weather.mobs, [['tnt', 0.5, 10, 0.5]])
  host.load([scriptMod('lucky', `
    mc.on('fish', (e) => {
      if (!e.openWater) return e.cancel()
      if (e.items[0].id === 'minecraft:cod') e.items = [{ id: 'minecraft:diamond', count: 2 }]
    })
    mc.command('boom', (a) => { mc.world.explode(1, 2, 3, a[0], { fire: true }) })
  `)])
  const fish = (id: string, openWater: boolean) => host.emit('fish', { x: 0, y: 0, z: 0, items: [{ id, count: 1 }], rod: { id: 'minecraft:fishing_rod', count: 1 }, openWater })
  assert.deepEqual(fish('minecraft:cod', true).items, [{ id: 'minecraft:diamond', count: 2 }])
  assert.deepEqual(fish('minecraft:salmon', true).items, [{ id: 'minecraft:salmon', count: 1 }])
  assert.equal(fish('minecraft:cod', false).cancelled, true)
  host.input('/boom 6')
  assert.deepEqual(w.weather.booms, [[1, 2, 3, 6, true]])
  assert.match(host.input('/boom 99').join(), /^$/)
  assert.match(w.messages.at(-1)![1], /威力/)
})

test('沙子、发射器、容器的接口（v22）：dispense 事件能拦、能改用掉几个；fall、getItems、setItem、insertItem', () => {
  const w = fakeWorld()
  const host = new ScriptHost(w.bridge)
  host.load([scriptMod('machines', `
    mc.on('dispense', (e) => { if (e.item.id === 'minecraft:diamond') { e.cancel(); e.consume = 1 } })
    mc.command('t', (a) => String(JSON.stringify(a[0] === 'fall' ? mc.world.fall(1.5, 2, 3) : a[0] === 'get' ? [mc.world.getItems(0, 3, 0), mc.world.getItems(0, 9, 0)] : a[0] === 'put' ? mc.world.insertItem(0, 3, 0, 'stone', 12) : mc.world.setItem(0, 3, 0, Number(a[0]), a[1] ?? null, a[2]))))
  `)])
  const fire = (id: string) => host.emit('dispense', { x: 0, y: 0, z: 0, face: 'up', block: { id: 'minecraft:dispenser', props: {}, state: '' }, item: { id, count: 1 }, consume: 0 })
  assert.equal(fire('minecraft:arrow').cancelled, false)
  assert.deepEqual([fire('minecraft:diamond').cancelled, fire('minecraft:diamond').consume], [true, 1])
  assert.deepEqual(host.input('/t fall'), ['true'])
  assert.deepEqual(host.input('/t get'), ['[[{"id":"minecraft:stone","count":3},null],null]'])
  assert.deepEqual(host.input('/t put'), ['2'])
  host.input('/t 1 dirt 5')
  host.input('/t 0')
  assert.deepEqual(w.box, [null, { item: 'minecraft:dirt', count: 5 }])
  assert.deepEqual(w.falls, [[1, 2, 3], ['存', 0, 0], ['存', 0, 0]])
  host.input('/t 7 dirt')
  assert.match(w.messages.at(-1)![1], /只有 2 格/)
})

test('piston 事件（v24）：知道哪几个方块要一起动，能拦', () => {
  const w = fakeWorld()
  const host = new ScriptHost(w.bridge)
  host.load([scriptMod('pistons', `mc.on('piston', (e) => { if (e.blocks.some((b) => b.id === 'minecraft:gold_block')) e.cancel() })`)])
  const push = (id: string) => host.emit('piston', { x: 0, y: 5, z: 0, face: 'east', extending: true, blocks: [{ x: 1, y: 5, z: 0, id, props: {}, state: id }] }).cancelled
  assert.equal(host.listens('piston'), true)
  assert.deepEqual([push('minecraft:gold_block'), push('minecraft:stone')], [true, false])
})

test('内置命令：/give、/tp（~ 相对坐标）、/time、/gamerule randomTickSpeed；不认识的命令、聊天', () => {
  const { bridge, state, inventory } = fakeWorld()
  const host = new ScriptHost(bridge)
  assert.equal(host.active, false) // 没有 mod 脚本
  assert.deepEqual(host.input('/give diamond 70'), ['给了 70 个 minecraft:diamond'])
  assert.deepEqual(inventory, [
    { item: 'minecraft:diamond', count: 64 },
    { item: 'minecraft:diamond', count: 6 }
  ])
  assert.deepEqual(host.input('/give minecraft:nope'), ['没有这个物品：minecraft:nope'])
  assert.deepEqual(host.input('/give'), ['用法：/give <物品> [数量]，药水写成 /give potion[potion_contents=swiftness]，纹饰写成 /give iron_helmet[trim={pattern:rib,material:gold}]'])
  host.input('/tp ~ ~10 -3.5')
  assert.deepEqual([state.x, state.y, state.z], [0.5, 15, -3.5])
  host.input('/tp ~-0.5 ~ ~')
  assert.deepEqual([state.x, state.y, state.z], [0, 15, -3.5])
  assert.deepEqual(host.input('/tp 1 2'), ['用法：/tp <x> <y> <z>（~ 是现在的位置，~5 是往正方向 5 格）'])
  host.input('/time set night')
  assert.equal(state.time, 13000)
  host.input('/time set 500')
  assert.equal(state.time, 500)
  assert.deepEqual(host.input('/gamerule randomTickSpeed'), ['randomTickSpeed = 3'])
  host.input('/gamerule randomTickSpeed 50')
  assert.equal(host.ticker.speed, 50)
  assert.deepEqual(host.input('/gamerule randomTickSpeed -1'), ['随机刻速度不能小于 0'])
  assert.deepEqual(host.input('/fly'), ['未知的命令：/fly（输入 /help 看有哪些）'])
  assert.deepEqual(host.input('  你好  '), ['<玩家> 你好'])
  assert.deepEqual(host.input('   '), [])
})

// ---------------------------------------------------------------- 写错的脚本

test('脚本出错：事件里抛错只报一次、别的 mod 照常；加载时抛错，已经登记的都撤掉', () => {
  const { bridge, messages } = fakeWorld()
  const host = new ScriptHost(bridge)
  const errors: string[] = []
  host.onError = (mod, where, message) => void errors.push(`${mod}|${where}|${message}`)
  const ok = host.load([
    scriptMod('a_bad', `mc.on('tick', () => { throw new Error('坏了') }); mc.on('useItem', (e) => e.cancel())`),
    scriptMod('b_half', `mc.on('tick', () => {}); mc.command('half', () => 'x'); mc.onRandomTick('minecraft:stone', () => {}); undefinedFunction()`),
    scriptMod('c_good', `let n = 0; mc.on('tick', () => n++); mc.on('useItem', (e) => mc.message('cancelled=' + e.cancelled)); mc.command('count', () => String(n))`),
    scriptMod('d_wrong_event', `mc.on('jump', () => {})`)
  ])
  assert.deepEqual(ok, ['a_bad', 'c_good'])
  // b_half 加载到一半出错：命令、随机刻都撤掉了
  assert.deepEqual(host.input('/half'), ['未知的命令：/half（输入 /help 看有哪些）'])
  assert.match(errors[0], /^b_half\|加载\|undefinedFunction is not defined/)
  assert.match(errors[1], /^d_wrong_event\|加载\|没有这个事件：jump/)
  for (let i = 0; i < 5; i++) host.tick()
  // a_bad 的 tick 每次都抛错，聊天栏只报一次；c_good 每次都数到了
  assert.equal(messages.filter(([, t]) => t.startsWith('[a_bad]')).length, 1)
  assert.equal(errors.filter((e) => e.startsWith('a_bad|tick|坏了')).length, 1)
  assert.deepEqual(host.input('/count'), ['5'])
  // 前面的 mod cancel 了，后面的能看到
  assert.equal(host.emit('useItem', { item: null }).cancelled, true)
  assert.deepEqual(messages.at(-1), ['chat', 'cancelled=true'])
  // 用错 API：在聊天栏里看得懂
  host.load([scriptMod('e_api', `mc.command('boom', () => mc.world.setBlock(0, 5, 0, 'minecraft:nope'))`)])
  assert.deepEqual(host.input('/boom'), [])
  assert.match(errors.at(-1)!, /^e_api\|\/boom\|不认识的方块：minecraft:nope/)
})

test('生物、火球的接口（v30）：getMobs、shootFireball，convert、deflect 事件能拦', () => {
  const w = fakeWorld()
  const errors: string[] = []
  const host = new ScriptHost(w.bridge)
  host.onError = (_m, where, e) => void errors.push(`${where}|${e}`)
  host.load([scriptMod('mobby', `
    mc.on('convert', (e) => { if (e.y > 100) e.cancel() })
    mc.on('deflect', (e) => { if (e.by === null) e.cancel() })
    mc.command('mobs', (a) => { const l = mc.world.getMobs(1, 2, 3, Number(a[0])); l.forEach((m) => { m.provoke(); m.calm(); m.hurt(2); m.remove() }); return l.map((m) => m.type + m.hunting + m.size).join() || '没有' })
    mc.command('all', () => String(mc.world.getMobs(0, 0, 0).length))
    mc.command('ball', () => { mc.world.shootFireball(1, 2, 3, { x: 0, y: 1, z: 0 }); mc.world.shootFireball(1, 2, 3, { x: 0, y: 1, z: 0 }, { power: 3 }); mc.world.shootFireball(1, 2, 3, { x: 0, y: 0, z: 2 }, { small: true }) })
    mc.command('zero', () => mc.world.shootFireball(1, 2, 3, { x: 0, y: 0, z: 0 }))
    mc.command('huge', () => mc.world.shootFireball(1, 2, 3, { x: 0, y: 1, z: 0 }, { power: 99 }))
  `)])
  assert.equal(host.emit('convert', { from: 'minecraft:pig', to: 'minecraft:zombified_piglin', x: 0, y: 64, z: 0 }).cancelled, false)
  assert.equal(host.emit('convert', { from: 'minecraft:pig', to: 'minecraft:zombified_piglin', x: 0, y: 164, z: 0 }).cancelled, true)
  assert.equal(host.emit('deflect', { x: 0, y: 0, z: 0, by: 'minecraft:player' }).cancelled, false)
  assert.equal(host.emit('deflect', { x: 0, y: 0, z: 0, by: null }).cancelled, true)
  assert.deepEqual(host.input('/mobs 16'), ['minecraft:zombified_piglintruenull'])
  assert.deepEqual(w.falls.slice(-4), [['惹'], ['消气'], ['打', 2], ['拿走']])
  assert.deepEqual(host.input('/mobs 1'), ['没有'])
  assert.deepEqual(host.input('/all'), ['1']) // 不写半径是 16
  host.input('/ball')
  assert.deepEqual(w.weather.booms.map((b) => b.slice(3)), [[[0, 1, 0], 1], [[0, 1, 0], 3], [[0, 0, 2], null]])
  host.input('/zero')
  host.input('/huge')
  assert.match(errors.join('\n'), /方向不能是 0[^]*威力要在 0 到 32 之间：99/)
})

test('矿车的接口（v25）：useCart 事件能拦；getCarts 拿到附近的车、推一把', () => {
  const w = fakeWorld()
  const host = new ScriptHost(w.bridge)
  host.load([scriptMod('train', `
    mc.on('useCart', (e) => { if (e.cart.type === 'minecraft:chest_minecart') e.cancel() })
    mc.command('push', (a) => { const near = mc.world.getCarts(1, 2, 3, Number(a[0])); near.forEach((c) => c.setVelocity(0.4, 0, 0)); return near.map((c) => c.type + c.rider).join() || '没有' })
  `)])
  const use = (type: string) => host.emit('useCart', { cart: { type, x: 0, y: 0, z: 0 }, item: null }).cancelled
  assert.deepEqual([use('minecraft:chest_minecart'), use('minecraft:minecart')], [true, false])
  assert.deepEqual(host.input('/push 2'), ['minecraft:minecartnull'])
  assert.deepEqual(host.input('/push 0.5'), ['没有'])
  assert.deepEqual(w.falls.slice(-1), [['推', 0.4, 0, 0]])
})

test('命令重名：短名字先到先得（内置的最先），mod 的总能用 /<mod>:<名字>', () => {
  const { bridge } = fakeWorld()
  const host = new ScriptHost(bridge)
  host.load([scriptMod('alpha', `mc.command('hi', () => 'alpha'); mc.command('give', () => 'alpha give')`), scriptMod('beta', `mc.command('hi', () => 'beta')`)])
  assert.deepEqual(host.input('/hi'), ['alpha'])
  assert.deepEqual(host.input('/beta:hi'), ['beta'])
  assert.deepEqual(host.input('/alpha:give'), ['alpha give'])
  assert.match(host.input('/give')[0], /用法/)
  const help = host.input('/help')[0]
  assert.match(help, /^\/hi$/m)
  assert.match(help, /^\/beta:hi$/m)
  assert.match(help, /^\/alpha:give$/m)
})

test('mc.world：getBlock 带属性，setBlock 能写属性，dropItem 按堆叠分组；没加载的区块', () => {
  const { bridge, drops } = fakeWorld()
  const host = new ScriptHost(bridge)
  const out: unknown[] = []
  ;(globalThis as { __out?: unknown[] }).__out = out
  host.load([
    scriptMod(
      'w',
      `mc.command('t', () => {
        const out = globalThis.__out
        out.push(mc.world.getBlock(0, 4, 0))
        out.push(mc.world.setBlock(1, 5, 1, 'oak_stairs', { facing: 'east', half: 'top' }))
        out.push(mc.world.getBlock(1, 5, 1).state)
        out.push(mc.world.setBlock(1, 5, 2, 'minecraft:oak_log[axis=x]'))
        out.push(mc.world.getBlock(1, 5, 2).props.axis)
        out.push(mc.world.getBlock(500, 5, 0), mc.world.setBlock(500, 5, 0, 'stone'))
        mc.world.dropItem(1.7, 5.2, 1, 'ender_pearl', 20)
        out.push(mc.exists('garden:wand'), mc.exists('garden:bean_bush'), mc.exists('nope'))
      })`
    )
  ])
  host.input('/t')
  assert.deepEqual(out[0], { id: 'minecraft:grass_block', props: { snowy: 'false' }, state: 'minecraft:grass_block[snowy=false]' })
  assert.equal(out[1], true)
  assert.match(out[2] as string, /^minecraft:oak_stairs\[.*facing=east.*half=top/)
  assert.deepEqual(out.slice(3), [true, 'x', null, false, true, true, false])
  assert.deepEqual(drops, [
    [1, 5, 1, { item: 'minecraft:ender_pearl', count: 16 }],
    [1, 5, 1, { item: 'minecraft:ender_pearl', count: 4 }]
  ])
})

// ---------------------------------------------------------------- 打包

test('mod 包里的脚本：读进来；mod.json 写了但没有文件、路径不对都装不上', async () => {
  const { packageFromFiles } = await import('../src/mod/package')
  const { readZip } = await import('../src/mod/zip')
  const { chooseMods } = await import('../src/mod/boot')
  const enc = new TextEncoder()
  const manifest = { id: 'zz', name: 'ZZ', version: '1', script: 'main.js' }
  const zip = makeZip([
    { name: 'zz/mod.json', data: enc.encode(JSON.stringify(manifest)) },
    { name: 'zz/main.js', data: enc.encode(`mc.command('zz', () => '你好')`) }
  ])
  const { pkg } = await packageFromFiles(await readZip(zip, (n) => /\.(json|js)$/.test(n)), 'zz.zip')
  assert.equal(pkg.script, `mc.command('zz', () => '你好')`)
  const host = new ScriptHost(fakeWorld().bridge)
  host.load([pkg])
  assert.deepEqual(host.input('/zz'), ['你好'])
  assert.equal(chooseMods([], [{ id: 'zz', file: 'zz.zip', installedAt: 0, pkg }], new Set(), null).catalog[0].script, true)
  const files = (o: Record<string, string>) => new Map(Object.entries(o).map(([k, v]) => [k, enc.encode(v)]))
  await assert.rejects(packageFromFiles(files({ 'mod.json': JSON.stringify(manifest) }), 'zz.zip'), /script: main\.js，但包里没有这个文件/)
  for (const bad of ['../main.js', '/main.js', 'main.ts', 'a/../../b.js']) assert.throws(() => validateMod({ ...manifest, script: bad }), /script 要是/, bad)
  validateMod({ ...manifest, script: 'scripts/main.js' })
})

test('v18：经验：/xp 命令、mc.player.level / giveXp / giveLevels、mc.world.dropXp', () => {
  const g = fakeWorld()
  const host = new ScriptHost(g.bridge)
  host.input('/xp 100')
  assert.equal(g.xp.total, 100)
  assert.equal(g.xp.level, 7)
  host.input('/xp add 3 levels')
  assert.equal(g.xp.level, 10)
  assert.match(host.input('/xp query')[0], /10 级，一共 100 点/)
  assert.match(host.input('/xp abc')[0], /数量要是数字/)
  host.load([scriptMod('x', "mc.on('eat', () => { mc.world.dropXp(1.5, 2, 3, 9); mc.player.giveXp(1); mc.player.message(mc.player.level + '/' + mc.player.totalXp) })")])
  host.emit('eat', { item: { id: 'minecraft:apple', count: 1 } })
  assert.deepEqual(g.xpDrops, [[1, 2, 3, 9]])
  assert.deepEqual(g.messages.at(-1), ['chat', '10/101'])
})

test('v19：/enchant、mc.player.enchantHeld、事件里能看到附魔', () => {
  const g = fakeWorld()
  const host = new ScriptHost(g.bridge)
  assert.match(host.input('/enchant sharpness')[0], /手上没有东西/)
  g.state.held = { item: 'minecraft:iron_sword', count: 1 }
  assert.deepEqual(host.input('/enchant sharpness 5'), ['附上了 锋利 V'])
  assert.deepEqual(g.state.held, { item: 'minecraft:iron_sword', count: 1, ench: { 'minecraft:sharpness': 5 } })
  assert.match(host.input('/enchant smite')[0], /亡灵杀手和锋利不能一起/)
  assert.match(host.input('/enchant power')[0], /不能附在这个上面/)
  assert.match(host.input('/enchant looting 9')[0], /最高 3 级/)
  assert.match(host.input('/enchant abc')[0], /没有这种附魔/)
  host.load([scriptMod('x', "mc.on('eat', () => { mc.player.enchantHeld('looting', 2); mc.player.message(JSON.stringify(mc.player.heldItem.enchantments)) })")])
  host.emit('eat', { item: { id: 'minecraft:apple', count: 1 } })
  assert.deepEqual(g.messages.at(-1), ['chat', '{"minecraft:sharpness":5,"minecraft:looting":2}'])
})

test('v26：/effect、/give 药水、mc.player 的药水效果、splash 和 brew 事件', () => {
  const g = fakeWorld()
  const host = new ScriptHost(g.bridge)
  assert.deepEqual(host.input('/effect give speed 30 1'), ['加上了迅捷 II（0:30）'])
  assert.deepEqual(host.input('/effect give @s minecraft:night_vision infinite'), ['加上了夜视（∞）'])
  assert.match(host.input('/effect give speed 10')[0], /已经有更强的/)
  assert.match(host.input('/effect give fly')[0], /没有这种效果/)
  assert.match(host.input('/effect give speed 0')[0], /1 到 1000000/)
  assert.deepEqual(host.input('/effect clear speed'), ['清掉了迅捷'])
  assert.match(host.input('/effect clear speed')[0], /没有这个效果/)
  assert.deepEqual(host.input('/effect clear'), ['清掉了所有效果'])

  host.input('/give potion[potion_contents=strong_healing]')
  host.input('/give splash_potion[potion_contents="minecraft:poison"] 2')
  host.input('/give minecraft:tipped_arrow[potion_contents={potion:"slowness"}] 65')
  host.input('/give potion')
  assert.deepEqual(g.inventory, [
    { item: 'minecraft:potion', count: 1, potion: 'minecraft:strong_healing' },
    { item: 'minecraft:splash_potion', count: 1, potion: 'minecraft:poison' },
    { item: 'minecraft:splash_potion', count: 1, potion: 'minecraft:poison' },
    { item: 'minecraft:tipped_arrow', count: 64, potion: 'minecraft:slowness' },
    { item: 'minecraft:tipped_arrow', count: 1, potion: 'minecraft:slowness' },
    { item: 'minecraft:potion', count: 1 }
  ])
  assert.match(host.input('/give potion[potion_contents=abc]')[0], /没有这种药水/)
  assert.match(host.input('/give stone[potion_contents=swiftness]')[0], /看不懂/)

  host.load([
    scriptMod(
      'x',
      `mc.on('splash', (e) => { if (e.item.potion === 'minecraft:harming') e.cancel(); else mc.player.addEffect('speed', 200, 2) })
       mc.on('brew', (e) => { mc.player.message(e.bottles.map((b) => b?.potion).join()); mc.player.removeEffect('speed'); mc.world.splashPotion(1, 2, 3, 'poison', { lingering: true }) })
       mc.on('eat', () => { mc.player.message(JSON.stringify(mc.player.effects)); mc.player.clearEffects(); mc.player.addEffect('nope') })`
    )
  ])
  const at = { x: 0, y: 5, z: 0 }
  assert.equal(host.emit('splash', { ...at, item: { id: 'minecraft:splash_potion', count: 1, potion: 'minecraft:harming' } }).cancelled, true)
  assert.equal(host.emit('splash', { ...at, item: { id: 'minecraft:splash_potion', count: 1, potion: 'minecraft:water' } }).cancelled, false)
  host.emit('eat', { item: { id: 'minecraft:apple', count: 1 } })
  assert.deepEqual(g.messages.slice(-2), [['chat', '[{"id":"minecraft:speed","amplifier":2,"duration":200}]'], ['chat', '[x] 脚本出错（eat）：没有这种效果：nope']])
  host.emit('brew', { ...at, bottles: [{ id: 'minecraft:potion', count: 1, potion: 'minecraft:awkward' }, null, null] })
  assert.deepEqual(g.messages.at(-1), ['chat', 'minecraft:awkward,,'])
  assert.deepEqual(g.weather.booms.at(-1), [1, 2, 3, 'minecraft:poison', true])
})

test('v26：示例脚本：治疗药水砸在豆芽旁边，豆芽长一级', () => {
  const g = fakeWorld()
  const host = new ScriptHost(g.bridge)
  host.load([garden])
  g.bridge.setBlock(1, 5, 1, S('garden:bean_sprout'))
  g.bridge.setBlock(6, 5, 1, S('garden:bean_sprout'))
  host.emit('splash', { x: 0.5, y: 5.1, z: 0.5, item: { id: 'minecraft:splash_potion', count: 1, potion: 'minecraft:healing' } })
  assert.match(fullStateName(g.bridge.getBlock(1, 5, 1)!), /^garden:bean_plant/)
  assert.match(fullStateName(g.bridge.getBlock(6, 5, 1)!), /^garden:bean_sprout/)
})

test('v27：spawn、teleport 事件能拦；/summon 和 mc.world.summon 能写史莱姆多大、末影人拿着什么', () => {
  const g = fakeWorld()
  const host = new ScriptHost(g.bridge)
  host.input('/summon slime 1 2 3 4')
  host.input('/summon enderman 1 2 3 tnt')
  assert.deepEqual(g.weather.mobs.slice(-2), [['slime', 1, 2, 3, 4], ['enderman', 1, 2, 3, S('minecraft:tnt')]])
  assert.match(host.input('/summon slime 1 2 3 200')[0], /1 到 127/)
  assert.match(host.input('/summon pig 1 2 3 4')[0], /后面没有别的可写/)
  host.load([
    scriptMod(
      'm',
      `mc.on('spawn', (e) => { if (e.entity === 'minecraft:enderman') e.cancel() })
       mc.on('teleport', (e) => { if (e.to.y < 0) e.cancel(); mc.player.message(e.entity) })
       mc.command('big', () => { mc.world.summon('slime', 1, 2, 3, { size: 8 }); mc.world.summon('enderman', 1, 2, 3, { carrying: 'melon' }); return 'ok' })`
    )
  ])
  const at = { x: 1, y: 2, z: 3 }
  assert.equal(host.emit('spawn', { entity: 'minecraft:enderman', ...at, spawner: null }).cancelled, true)
  assert.equal(host.emit('spawn', { entity: 'minecraft:slime', ...at, spawner: null }).cancelled, false)
  assert.equal(host.emit('teleport', { entity: 'minecraft:enderman', from: at, to: { x: 0, y: -5, z: 0 } }).cancelled, true)
  assert.equal(host.emit('teleport', { entity: 'minecraft:player', from: at, to: at }).cancelled, false)
  assert.deepEqual(host.input('/big'), ['ok'])
  assert.deepEqual(g.weather.mobs.slice(-2), [['slime', 1, 2, 3, 8], ['enderman', 1, 2, 3, S('minecraft:melon')]])
})

test('v27：示例脚本：豆丛周围 8 格不刷怪', () => {
  const g = fakeWorld()
  const host = new ScriptHost(g.bridge)
  host.load([garden])
  g.bridge.setBlock(1, 5, 1, S('garden:bean_bush'))
  const spawn = (x: number) => host.emit('spawn', { entity: 'minecraft:zombie', x, y: 5, z: 1.5, spawner: null }).cancelled
  assert.deepEqual([spawn(1.5), spawn(9.5), spawn(10.5)], [true, true, false])
})

test('v29：刷怪笼、找结构：getSpawner / setSpawner / findStructure，/locate；命令能返回 Promise', async () => {
  const g = fakeWorld()
  const host = new ScriptHost(g.bridge)
  host.load([
    scriptMod(
      'm',
      `mc.on('spawn', (e) => { if (e.spawner && e.spawner.y === 9) e.cancel() })
       mc.command('cage', (args) => { mc.world.setSpawner(0, 9, 0, args[0], { delay: 5 }); return JSON.stringify([mc.world.getSpawner(0, 9, 0), mc.world.getSpawner(0, 8, 0)]) })
       mc.command('fort', async () => { const r = await mc.world.findStructure('fortress', 10, 20); return r.id + ' ' + r.x })
       mc.command('hut', async (a) => JSON.stringify(await mc.world.placeTemplate('my:hut', 1.5, 2, -3.5, { rotation: a[0] })))
       mc.command('far', async () => JSON.stringify(await mc.world.placeStructure('my:far', 1, 2, 3)))
       mc.command('none', async () => mc.world.placeStructure('my:none', 1, 2, 3))
       mc.command('oops', async () => { throw new Error('坏了') })`
    )
  ])
  const at = { entity: 'minecraft:blaze', x: 1, y: 9, z: 2 }
  assert.deepEqual([null, { x: 0, y: 9, z: 0 }].map((spawner) => host.emit('spawn', { ...at, spawner }).cancelled), [false, true])
  assert.deepEqual(host.input('/cage blaze'), ['[{"entity":"minecraft:blaze","delay":5},null]'])
  host.input('/cage dragon')
  assert.match(String(g.messages.at(-1)![1]), /没有这种生物：dragon/)
  const settle = () => new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(host.input('/fort'), [])
  await settle()
  assert.equal(g.messages.at(-1)![1], 'minecraft:fortress 160')
  // v32：放结构
  const say = async (cmd: string): Promise<string> => {
    host.input(cmd)
    await settle()
    return String(g.messages.at(-1)![1])
  }
  assert.equal(await say('/hut 90'), '{"blocks":12,"skipped":0,"mobs":2}')
  assert.deepEqual(g.falls.at(-1), ['放', 'template', 'my:hut', 1, 2, -4, 1])
  assert.match(await say('/hut sideways'), /旋转只能是/)
  assert.equal(await say('/far'), '{"blocks":12,"skipped":3,"mobs":2}')
  assert.match(await say('/none'), /没有这个结构.*my:none/)
  assert.match(await say('/place template my:hut ~1 64 0 counterclockwise_90'), /放好了 my:hut：12 格、2 只生物$/)
  assert.deepEqual(g.falls.at(-1), ['放', 'template', 'my:hut', Math.floor(g.state.x + 1), 64, 0, 3])
  assert.match(await say('/place structure my:far'), /有 3 格在没加载的区块里/)
  assert.match(await say('/place structure my:none'), /没有这个结构/)
  assert.match(await say('/place hut'), /用法/)
  host.input('/locate structure fortress')
  await settle()
  assert.match(String(g.messages.at(-1)![1]), /minecraft:fortress 在 \[160, ~, -48\]/)
  g.state.x = 5000
  host.input('/locate fortress')
  await settle()
  assert.match(String(g.messages.at(-1)![1]), /没有 minecraft:fortress/)
  host.input('/locate')
  await settle()
  assert.match(String(g.messages.at(-1)![1]), /用法/)
  host.input('/oops')
  await settle()
  assert.match(String(g.messages.at(-1)![1]), /坏了/)
})

test('v28：portal、dimension 事件能拦；/dimension 和 mc.player.changeDimension、mc.world.dimension', () => {
  const g = fakeWorld()
  const host = new ScriptHost(g.bridge)
  assert.match(host.input('/dimension')[0], /主世界/)
  assert.match(host.input('/dimension moon')[0], /用法/)
  assert.match(host.input('/dimension end')[0], /去不了/)
  assert.match(host.input('/dimension the_nether 8 70 -8')[0], /去下界/)
  assert.deepEqual([g.state.dimension, g.state.x, g.state.y, g.state.z], ['nether', 8, 70, -8])
  assert.match(host.input('/dimension nether')[0], /已经在下界了/)
  host.load([
    scriptMod(
      'm',
      `mc.on('portal', (e) => { if (e.width > 4) e.cancel() })
       mc.on('dimension', (e) => { if (e.entity === 'minecraft:pig') e.cancel() })
       mc.command('home', () => mc.world.dimension + ' ' + mc.player.changeDimension('主世界', { x: 1, y: 2, z: 3 }) + ' ' + mc.world.dimension)`
    )
  ])
  assert.deepEqual(host.input('/home'), ['nether true overworld'])
  const f = { x: 0, y: 0, z: 0, axis: 'x' as const, height: 3 }
  assert.equal(host.emit('portal', { ...f, width: 5 }).cancelled, true)
  assert.equal(host.emit('portal', { ...f, width: 2 }).cancelled, false)
  assert.equal(host.emit('dimension', { entity: 'minecraft:pig', from: 'overworld', to: 'nether' }).cancelled, true)
  assert.equal(host.emit('dimension', { entity: 'minecraft:player', from: 'overworld', to: 'nether' }).cancelled, false)
})

test('v33：/give 带纹饰的盔甲、setItem 和 getItems 带着纹饰、smith 事件', () => {
  const g = fakeWorld()
  const host = new ScriptHost(g.bridge)
  const rib = { pattern: 'minecraft:rib', material: 'minecraft:gold' }
  assert.deepEqual(host.input('/give diamond_chestplate[trim={pattern:rib,material:gold}]'), ['给了 1 个 minecraft:diamond_chestplate（肋骨盔甲纹饰，金质）'])
  // 原版的写法：键的先后随便、带引号、带命名空间
  host.input('/give diamond_chestplate[minecraft:trim={material:"minecraft:gold","pattern":\'rib\'}] 2')
  assert.deepEqual(g.inventory, [1, 2, 3].map(() => ({ item: 'minecraft:diamond_chestplate', count: 1, trim: rib })))
  for (const bad of ['trim={pattern:rib}', 'trim={material:gold}', 'trim={pattern:nope,material:gold}', 'trim={pattern:rib,material:stone}', 'trim=rib', 'trim={xpattern:rib,material:gold}']) assert.match(host.input(`/give iron_boots[${bad}]`)[0], /看不懂/, bad)
  assert.match(host.input('/give stone[trim={pattern:rib,material:gold}]')[0], /镶不了纹饰/)
  assert.equal(g.inventory.length, 3)

  assert.deepEqual(itemInfo({ item: 'minecraft:iron_boots', count: 1, trim: rib }), { id: 'minecraft:iron_boots', count: 1, trim: rib })
  g.messages.length = 0
  host.load([scriptMod('x', `mc.on('smith', (e) => mc.player.message([e.x, e.items[0].id, e.result.trim.material].join()))`)])
  assert.equal(host.listens('smith'), true)
  host.emit('smith', { x: 5, y: 6, z: 7, items: [itemInfo({ item: 'minecraft:rib_armor_trim_smithing_template', count: 1 }), null, null], result: itemInfo({ item: 'minecraft:iron_boots', count: 1, trim: rib })! })
  assert.deepEqual(g.messages, [['chat', '5,minecraft:rib_armor_trim_smithing_template,minecraft:gold']])
})

test('v34：enderEye、endPortal 事件：能改往哪飞、能拦；/locate 不写全名也找得到要塞', async () => {
  const g = fakeWorld()
  const host = new ScriptHost(g.bridge)
  host.load([scriptMod('m', `mc.on('enderEye', (e) => { if (e.structure === 'my:tower') e.cancel(); else e.x += 100 }); mc.on('endPortal', (e) => { if (e.y < 0) e.cancel() })`)])
  const eye = { x: 16, y: 0, z: 32, structure: 'minecraft:stronghold' }
  const r = host.emit('enderEye', eye)
  assert.deepEqual([r.cancelled, r.x, r.z], [false, 116, 32])
  assert.equal(host.emit('enderEye', { ...eye, structure: 'my:tower' }).cancelled, true)
  assert.deepEqual([-20, 8].map((y) => host.emit('endPortal', { x: 0, y, z: 0 }).cancelled), [true, false])
})

test('v37：mc.world.playSound、/playsound、sound 事件；mod 方块的 sound', () => {
  const w = fakeWorld()
  const host = new ScriptHost(w.bridge)
  host.load([
    scriptMod(
      'bells',
      `mc.world.playSound('bells:ding', 1, 2, 3, { volume: 0.5, pitch: 9, source: 'players' })
       mc.world.playSound('minecraft:block.bell.use', 0, 0, 0)
       mc.on('sound', (e) => { if (e.id === 'entity.creeper.primed') e.cancel(); else { e.id = 'bells:ding'; e.volume /= 2 } })`
    )
  ])
  assert.deepEqual(w.weather.booms, [
    ['bells:ding', 1, 2, 3, 0.5, 2, 'players'],
    ['block.bell.use', 0, 0, 0, 1, 1, 'blocks']
  ])
  const heard = (id: string) => host.emit('sound', { id, x: 0, y: 0, z: 0, volume: 1, pitch: 1, source: 'hostile' })
  assert.equal(heard('entity.creeper.primed').cancelled, true)
  const e = heard('entity.zombie.ambient')
  assert.deepEqual([e.cancelled, e.id, e.volume], [false, 'bells:ding', 0.5])
  host.input('/playsound entity.cow.ambient 1 2 3 0.5 1.5')
  assert.deepEqual(w.weather.booms.at(-1), ['entity.cow.ambient', 1, 2, 3, 0.5, 1.5, 'blocks'])
  const n = w.weather.booms.length
  host.input('/playsound')
  host.input('/playsound Bad!Name')
  host.input('/playsound a.b 1 2')
  assert.equal(w.weather.booms.length, n)
  host.load([scriptMod('wrong', `mc.world.playSound('a.b', 0, 0, 0, { source: 'music' })`)])
  assert.match(w.messages.at(-1)!.join(), /类别只有/)
})

test('v41：getBeacon / setBeacon、bossBar；witherSummon、beacon 事件', () => {
  const w = fakeWorld()
  const be = { levels: 3, primary: 'speed' as string | null, secondary: null as string | null }
  const bars = new Map<string, unknown>()
  Object.assign(w.bridge, {
    beacon: (x: number) => (x === 1 ? be : null),
    setBeacon: (x: number, _y: number, _z: number, primary: string | null, secondary: string | null) => x === 1 && !!Object.assign(be, { primary, secondary }),
    bossBar: (id: string, bar: unknown) => void (bar ? bars.set(id, bar) : bars.delete(id))
  })
  const host = new ScriptHost(w.bridge)
  host.load([
    scriptMod(
      'm',
      `mc.message(JSON.stringify([mc.world.getBeacon(1.5, 2, 3), mc.world.getBeacon(9, 2, 3)]))
       mc.world.setBeacon(1, 2, 3, 'minecraft:haste', 'regeneration')
       mc.bossBar('raid', { text: '来了', progress: 3, color: 'red' })
       mc.bossBar('other:x', { text: 'x' })
       mc.on('witherSummon', (e) => { if (e.y < 60) e.cancel() })
       mc.on('beacon', (e) => { e.effects = e.effects.filter((x) => x.id !== 'minecraft:haste') })
       mc.command('done', () => { mc.bossBar('raid', null); return 'ok' })`
    )
  ])
  assert.deepEqual(JSON.parse(w.messages[0][1]), [{ levels: 3, primary: 'minecraft:speed', secondary: null }, null])
  assert.deepEqual([be.primary, be.secondary], ['haste', 'regeneration'])
  assert.deepEqual([...bars], [['m:raid', { text: '来了', progress: 1, color: 'red' }], ['other:x', { text: 'x', progress: 1, color: 'white' }]])
  host.input('/done')
  assert.deepEqual([...bars.keys()], ['other:x'])
  assert.deepEqual([50, 70].map((y) => host.emit('witherSummon', { x: 0, y, z: 0 }).cancelled), [true, false])
  const give = (id: string) => ({ id, amplifier: 0, seconds: 11 })
  assert.deepEqual(host.emit('beacon', { x: 0, y: 0, z: 0, levels: 1, effects: [give('minecraft:haste'), give('minecraft:speed')] }).effects, [give('minecraft:speed')])
  let n = 0
  for (const [bad, why] of [["mc.world.setBeacon(9, 2, 3, 'speed')", /不是信标/], ["mc.world.setBeacon(1, 2, 3, 'nope')", /nope/], ["mc.bossBar('a', { color: 'plaid' })", /没有这种颜色/]] as const) {
    host.load([scriptMod(`wrong${n++}`, bad)])
    assert.match(w.messages.at(-1)!.join(), why)
  }
})
