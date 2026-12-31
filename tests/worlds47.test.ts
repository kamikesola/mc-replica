import assert from 'node:assert/strict'
import { test } from 'node:test'
import { invite } from '../src/control/puppet'
import { Person } from '../src/control/person'
import { Realm } from '../src/control/realm'
import type { Dimension } from '../src/save/dimension'
import { ItemEntity } from '../src/items/entities'
import type { Link } from '../src/net/messages'
import { Mirror } from '../src/net/mirror'
import { MemoryStore } from '../src/save/store'
import { packsOnDisk } from '../src/server/files'
import { Host } from '../src/server/host'
import { ears, sound } from '../src/sound/bus'
import { BlockType, fullStateName, parseState } from '../src/terrain/blocks'
import Ground from '../src/terrain/ground'
import { answer } from '../src/terrain/worker/handlers'
import { HandCrew } from '../src/terrain/worker/crew'
import type { ResponseMessage } from '../src/terrain/worker/protocol'
import { Worldgen } from '../src/terrain/worldgen'
import { steady } from './steady'

steady()

/** 不开线程，就在这里算；只用仓库自带的简化地形 */
class Here extends HandCrew {
  constructor() {
    super()
    const ready = Promise.resolve(new Worldgen(packsOnDisk([], true)))
    this.add({ post: (msg) => void answer(ready, structuredClone(msg)).then(([r]) => setImmediate(() => this.done(r as ResponseMessage))) })
  }
}
const crews: Here[] = []
const crew = (i = 0) => (crews[i] ??= new Here())
const breathe = () => new Promise((r) => setImmediate(r))
async function until(what: string, ok: () => unknown, step: () => void): Promise<void> {
  for (let i = 0; i < 20000; i++) {
    if (ok()) return
    step()
    await breathe()
  }
  assert.fail(`等不到：${what}`)
}
const start = async (o: { store?: MemoryStore; guests?: boolean } = {}) => {
  const said: string[] = []
  const store = o.store ?? new MemoryStore()
  const host = await Host.open({ crew: crew(), store, id: 'w', seed: '42', say: (t) => said.push(t), ...(o.guests ? { guests: { mode: 'creative' as const } } : {}) })
  const { worlds } = host
  host.terrain.distance = 1 // 脚下 3×3 就够，快一些
  const tick = () => host.tick()
  await until('站好', () => host.ready, tick)
  worlds.everyone[0].setMode('creative')
  const wait = (what: string, ok: () => unknown) => until(what, ok, tick)
  const go = async (p: Person, d: Dimension, at?: { x: number; y: number; z: number }) => {
    assert.ok(p.realm.crossing.changeDimension(d, at && { kind: 'at', ...at }, p), `${p.name}去不了${d}`)
    await wait(`${p.name}到了${d}`, () => p.dimension === d && p.spawned && around(p))
  }
  const run = (n: number) => {
    for (let i = 0; i < n; i++) tick()
  }
  return { host, worlds, store, said, tick, wait, go, run, me: worlds.everyone[0] }
}
type Started = Awaited<ReturnType<typeof start>>
const call = async (w: Started, name: string, near: Person = w.me) => {
  const p = invite(near.realm, name, { ...near.feet }, 'creative')
  await w.wait(`${name}站好`, () => p.spawned)
  return p
}
const dims = (w: Started) => w.worlds.realms.map((r) => r.terrain.dimension).sort()
/** 脚下 3×3 都亮了 */
const around = (p: Person) => [-1, 0, 1].every((dx) => [-1, 0, 1].every((dz) => p.terrain.getChunk(Math.floor(p.feet.x) + dx * 16, Math.floor(p.feet.z) + dz * 16)?.light))
/** 脚边这一格 */
const spot = (p: Person, dx = 2, dy = 3): [number, number, number] => [Math.floor(p.feet.x) + dx, Math.floor(p.feet.y) + dy, Math.floor(p.feet.z)]
const GOLD = parseState('minecraft:gold_block')!
const DIAMOND = parseState('minecraft:diamond_block')!

test('一个人玩：还是整个世界换过去，不开第二个', async () => {
  const w = await start()
  const { realm } = w.host
  await w.go(w.me, 'nether')
  assert.deepEqual([w.worlds.realms.length, w.me.realm === realm, w.worlds.split], [1, true, false])
  await w.go(w.me, 'overworld')
  assert.equal(w.worlds.realms.length, 1)
})

test('我去下界，小红留在主世界接着过：两边的时间、规则是一份，地、生物、掉落物各是各的', async () => {
  const w = await start()
  const red = await call(w, '小红')
  const over = red.realm
  const cow = over.entities.summon('cow', red.feet.x + 2, red.feet.y + 1, red.feet.z)
  await w.go(w.me, 'nether')
  assert.deepEqual(dims(w), ['nether', 'overworld'])
  assert.ok(red.realm === over && red.spawned && w.me.realm !== over)
  assert.ok(w.host.realm === w.me.realm && w.me.realm.leader === w.me && over.leader === red)
  assert.deepEqual([over.people.map((p) => p.name), w.me.realm.people.map((p) => p.name)], [['小红'], ['玩家']])
  // 她那边还在走
  const [age, day] = [over.terrain.gameTick, over.terrain.dayTime]
  const nether = w.me.realm
  const his = nether.terrain.gameTick
  w.run(30)
  assert.equal(over.terrain.gameTick, age + 30)
  assert.equal(nether.terrain.gameTick, his + 30)
  assert.equal(over.terrain.dayTime, day + 30, '一刻只走一刻')
  assert.equal(nether.terrain.dayTime, day + 30)
  assert.ok(over.entities.mobs.includes(cow) && !nether.entities.mobs.includes(cow))
  // 地各是各的
  const [x, y, z] = spot(red)
  over.terrain.updateBlock(x, y, z, GOLD)
  assert.notEqual(nether.terrain.getBlock(x, y, z), GOLD)
  // 时间、天气、规则：哪边改都一样
  nether.terrain.dayTime = 6000
  over.setWeather('rain')
  nether.rules.mobGriefing.set(false)
  nether.rules.doFireTick.set(false)
  over.rules.doDaylightCycle.set(false)
  over.difficulty = 'hard'
  assert.deepEqual([over.terrain.dayTime, nether.terrain.weather.state.kind, over.mobGriefing, over.terrain.fire.enabled, nether.terrain.daylightCycle, nether.difficulty], [6000, 'rain', false, false, false, 'hard'])
  assert.ok(over.terrain.weather.isRaining !== nether.terrain.weather.isRaining || !nether.terrain.weather.isRaining, '下界不下雨')
  const left = over.terrain.weather.state.rainTime
  w.run(5)
  assert.equal(over.terrain.weather.state.rainTime, left - 5)
  // 回来：下界没有人了，存一次就关掉
  await w.go(w.me, 'overworld')
  assert.ok(w.me.realm === over && w.host.realm === over && over.leader === w.me)
  await w.host.save()
  assert.deepEqual(dims(w), ['overworld'])
  w.run(5)
  assert.equal(over.terrain.dayTime, 6000)
  over.rules.doDaylightCycle.set(true)
  w.run(5)
  assert.equal(over.terrain.dayTime, 6005, '关掉一个，时间照走')
})

test('小红自己走传送门去下界，我留着；她从那边的门里出来；门这边的牛、东西也跟过去', async () => {
  const w = await start()
  const red = await call(w, '小红')
  red.setMode('survival')
  const over = w.me.realm
  const [x, y, z] = spot(red, 6, 8)
  const obsidian = parseState('minecraft:obsidian')!
  for (let dx = -3; dx <= 4; dx++) for (let dz = -3; dz <= 3; dz++) over.terrain.updateBlock(x + dx, y - 1, z + dz, obsidian)
  for (let dx = 0; dx < 4; dx++) for (let dy = 0; dy < 5; dy++) over.terrain.updateBlock(x + dx, y + dy, z, dx % 3 && dy % 4 ? BlockType.air : obsidian)
  over.terrain.updateBlock(x + 1, y + 1, z, parseState('minecraft:fire')!)
  assert.match(fullStateName(over.terrain.getBlock(x + 1, y + 1, z)!), /nether_portal/)
  red.teleport(x + 2, y + 1, z + 0.5)
  await w.wait('小红到了下界', () => red.dimension === 'nether' && red.spawned)
  const nether = red.realm
  assert.ok(w.me.realm === over && w.me.spawned && w.host.realm === over)
  const at = [Math.floor(red.feet.x), Math.floor(red.feet.y), Math.floor(red.feet.z)] as const
  assert.match(fullStateName(nether.terrain.getBlock(...at)!), /nether_portal/)
  assert.ok(red.portal.cooldown > 0)
  w.run(100)
  assert.equal(red.dimension, 'nether', '站在门里没出来，不会马上又回去')
  // 牛和掉落物
  const cow = over.entities.summon('cow', x + 2, y + 1, z + 0.5)
  over.drops.push(new ItemEntity({ item: 'minecraft:emerald', count: 5 }, { x: x + 2, y: y + 1, z: z + 0.5 }, { x: 0, y: 0, z: 0 }, 1000))
  await w.wait('都过去了', () => nether.entities.mobs.some((m) => m.kind === 'cow') && nether.drops.some((d) => d.stack.item === 'minecraft:emerald'))
  assert.ok(!over.entities.mobs.includes(cow) && !over.drops.some((d) => d.stack.item === 'minecraft:emerald'))
  // 走出去再走回来
  red.teleport(red.feet.x, red.feet.y, red.feet.z + 2)
  await w.wait('歇好了', () => !red.portal.cooldown)
  red.teleport(at[0] + 0.5, at[1], at[2] + 0.5)
  await w.wait('小红回来了', () => red.dimension === 'overworld' && red.spawned)
  assert.ok(Math.hypot(red.feet.x - x, red.feet.z - z) < 8, '从原来那扇门出来')
})

test('存档：两边一起存，读出来各在各的维度，龙、展示框、地上改过的都在', async () => {
  const w = await start()
  const red = await call(w, '小红')
  await w.go(red, 'nether')
  const [a, b] = [spot(w.me), spot(red)]
  w.me.realm.terrain.updateBlock(...a, GOLD)
  red.realm.terrain.updateBlock(...b, DIAMOND)
  w.me.realm.frames.add(a[0], a[1] + 1, a[2], 1, { item: 'minecraft:apple', count: 1 })
  red.realm.frames.add(b[0], b[1] + 1, b[2], 1, { item: 'minecraft:bone', count: 1 })
  red.inventory.slots[4] = { item: 'minecraft:diamond', count: 3 }
  const [mine, hers] = [{ ...w.me.feet }, { ...red.feet }]
  const time = w.me.terrain.dayTime
  red.realm.rules.doDaylightCycle.set(false)
  red.realm.rules.snowAccumulationHeight.set(3)
  await w.host.stop()
  const meta = (await w.store.getWorld('w'))!
  assert.equal(meta.dimension, 'overworld')
  assert.deepEqual(meta.people!.map((p) => [p.name, p.dimension]), [['小红', 'nether']])
  assert.deepEqual(Object.fromEntries(Object.entries(meta.frames!).map(([d, l]) => [d, l.length])), { overworld: 1, nether: 1 })

  const w2 = await start({ store: w.store })
  const r2 = w2.worlds.everyone[1]
  await w2.wait('小红在下界站好', () => r2.spawned && r2.dimension === 'nether')
  assert.deepEqual(dims(w2), ['nether', 'overworld'])
  assert.equal(w2.me.dimension, 'overworld')
  assert.ok(Math.hypot(r2.feet.x - hers.x, r2.feet.z - hers.z) < 1 && Math.hypot(w2.me.feet.x - mine.x, w2.me.feet.z - mine.z) < 1)
  assert.equal(r2.inventory.slots[4]?.count, 3)
  await w2.wait('那几格加载了', () => w2.me.realm.terrain.getBlock(...a) !== null && r2.realm.terrain.getBlock(...b) !== null)
  assert.deepEqual([w2.me.realm.terrain.getBlock(...a), r2.realm.terrain.getBlock(...b)], [GOLD, DIAMOND])
  assert.deepEqual([w2.me.realm.frames.list.map((f) => f.item?.item), r2.realm.frames.list.map((f) => f.item?.item)], [['minecraft:apple'], ['minecraft:bone']])
  assert.equal(w2.me.terrain.dayTime, time, '时间停着')
  assert.deepEqual([r2.terrain.daylightCycle, r2.terrain.weather.snowLayers, w2.me.terrain.weather.snowLayers], [false, 3, 3])
  // 我也去下界，再把那边的框拿掉、一起回来：两边的框都不会变回旧的
  await w2.go(w2.me, 'nether')
  assert.ok(w2.me.realm === r2.realm)
  r2.realm.frames.list.length = 0
  await w2.go(r2, 'overworld')
  await w2.go(w2.me, 'overworld')
  await w2.host.save()
  assert.deepEqual(dims(w2), ['overworld'])
  assert.deepEqual(w2.me.realm.frames.list.map((f) => f.item?.item), ['minecraft:apple'])
  // 只剩一个世界，两个人先后都去下界：第二个去的时候这边没有人了
  await w2.go(w2.me, 'nether')
  assert.deepEqual(w2.me.realm.frames.list, [])
})

test('没有人的那边关掉再开：地上的东西还在；存不上的时候不关', async () => {
  const w = await start()
  const red = await call(w, '小红')
  await w.go(red, 'nether')
  const nether = red.realm
  const [x, y, z] = spot(red, 0, 0)
  nether.drops.push(new ItemEntity({ item: 'minecraft:emerald', count: 2 }, { x: x + 0.5, y: y + 0.2, z: z + 0.5 }, { x: 0, y: 0, z: 0 }, 1e6))
  nether.terrain.updateBlock(x + 2, y + 3, z, DIAMOND)
  const at = { ...red.feet }
  await w.go(red, 'overworld')
  const put = w.store.putWorld.bind(w.store)
  w.store.putWorld = () => Promise.reject(new Error('满了'))
  await assert.rejects(w.host.save(), /满了/)
  assert.deepEqual(dims(w), ['nether', 'overworld'])
  w.store.putWorld = put
  ;(w.host as unknown as { saving: Promise<void> }).saving = Promise.resolve()
  await w.host.save()
  assert.deepEqual(dims(w), ['overworld'])
  await w.go(red, 'nether', at)
  assert.ok(red.realm !== nether)
  assert.ok(red.realm.drops.some((d) => d.stack.item === 'minecraft:emerald'))
  await w.wait('那格加载了', () => red.realm.terrain.getBlock(x + 2, y + 3, z) !== null)
  assert.equal(red.realm.terrain.getBlock(x + 2, y + 3, z), DIAMOND, '第一次没存上的，第二次补上了')
})

test('正要关的时候有人来：不关；那边打不开：留在原地', async () => {
  const w = await start()
  const red = await call(w, '小红')
  await w.go(red, 'nether')
  const nether = red.realm
  await w.go(red, 'overworld')
  // 存的那一会儿又动身了
  assert.ok(red.realm.crossing.changeDimension('nether', undefined, red))
  const saving = w.host.save()
  w.tick()
  await saving
  await w.wait('又到了', () => red.dimension === 'nether' && red.spawned)
  assert.equal(red.realm, nether)

  // 有小明留在下界，小红去末地才要另外开一个
  const ming = await call(w, '小明', red)
  const { opener } = w.worlds
  w.worlds.opener = () => Promise.reject(new Error('读不出来'))
  const { error } = console
  console.error = () => {}
  const heard: string[] = []
  red.onMessage = (t) => void heard.push(t)
  assert.ok(red.realm.crossing.changeDimension('end', undefined, red))
  w.tick()
  assert.ok(!red.spawned && red.realm.crossing.changeDimension('overworld', undefined, red) === false, '已经在路上了')
  await w.wait('没去成', () => red.spawned)
  console.error = error
  w.worlds.opener = opener
  assert.deepEqual([red.dimension, red.realm === nether, red.journey.busy], ['nether', true, false])
  assert.match(heard.join(), /先不过去/)
  await w.go(red, 'end')
  assert.ok(ming.realm === nether && red.realm !== nether)
  assert.deepEqual(dims(w), ['end', 'nether', 'overworld'], '三个一起开着')
})

test('路上存档：算还在门口；死在下界，回主世界的出生点；上次站在下界的主人，读档还在下界', async () => {
  const w = await start()
  const red = await call(w, '小红')
  await w.go(red, 'nether')
  await w.go(w.me, 'nether')
  const at = { ...red.feet }
  assert.ok(red.realm.crossing.changeDimension('end', undefined, red))
  w.tick()
  assert.ok(!red.spawned)
  await w.host.save()
  const saved = (await w.store.getWorld('w'))!
  assert.equal(saved.dimension, 'nether')
  assert.equal(saved.people![0].dimension, 'nether')
  assert.ok(Math.abs(saved.people![0].at.x - at.x) < 1e-9)
  await w.wait('小红到了末地', () => red.dimension === 'end' && red.spawned)
  assert.ok(Math.abs(red.feet.x - 100.5) < 1 && Math.abs(red.feet.z - 0.5) < 1, '站在平台上')

  red.setMode('survival')
  red.vitals.hurt('generic', 1000)
  await w.wait('回来了', () => red.dimension === 'overworld' && red.spawned && !red.vitals.dead)
  assert.equal(red.vitals.health, 20)
  assert.ok(Math.hypot(red.feet.x, red.feet.z) < 60)
  await w.host.stop()
  const w2 = await start({ store: w.store })
  assert.equal(w2.me.dimension, 'nether')
  assert.ok(w2.me.realm.people.includes(w2.me))
})

test('掉进末地传送门的朋友：到了末地就待在那，不会又被送回来', async () => {
  const w = await start()
  const red = await call(w, '小红')
  const [x, y, z] = spot(red, 5, 0)
  red.realm.terrain.updateBlock(x, y, z, parseState('minecraft:end_portal')!)
  red.teleport(x + 0.5, y + 0.3, z + 0.5)
  await w.wait('到了末地', () => red.dimension === 'end' && red.spawned)
  w.run(60)
  assert.deepEqual([red.dimension, red.spawned, red.journey.busy, w.me.dimension, w.me.spawned], ['end', true, false, 'overworld', true])
  assert.ok(Math.abs(red.feet.x - 100.5) < 1)
  await w.go(red, 'overworld')
  w.run(60)
  assert.deepEqual([red.dimension, red.spawned], ['overworld', true], '回来也不会又掉下去')
})

test('小红的世界正在整个换掉的时候，自动保存不碰它；换完以后两边的地都对', async () => {
  const w = await start()
  const red = await call(w, '小红')
  await w.go(red, 'nether')
  const [cell, at] = [spot(red), { ...red.feet }]
  red.realm.terrain.updateBlock(...cell, DIAMOND)
  // 下界只有她一个：整个换成末地。读末地的时候慢一点，这时候我这边存了一次
  const get = w.store.getChunks.bind(w.store)
  let go = () => {}
  w.store.getChunks = async (id) => (await new Promise<void>((done) => (go = done)), get(id))
  assert.ok(red.realm.crossing.changeDimension('end', undefined, red))
  await w.wait('正在换', () => red.realm.crossing.travelling && red.terrain.world!.dimension === 'end')
  assert.equal(red.terrain.dimension, 'nether')
  red.terrain.world!.dirty.add([...red.terrain.edits.keys()][0])
  await w.host.save()
  assert.deepEqual([...(await get('w')).keys()].filter((k) => k.startsWith('end:')), [], '下界的地没有写到末地里去')
  w.store.getChunks = get
  go()
  await w.wait('到了末地', () => red.dimension === 'end' && red.spawned)
  await w.go(red, 'nether', at)
  await w.wait('那格加载了', () => red.terrain.getBlock(...cell) !== null)
  assert.equal(red.terrain.getBlock(...cell), DIAMOND)
})

test('坐到在下界的小红身上：屏幕换到那边，原来的自己留在主世界', async () => {
  const w = await start()
  const red = await call(w, '小红')
  await w.go(red, 'nether')
  const shown: string[] = []
  w.worlds.onShow = (a, b) => void shown.push(`${a.terrain.dimension}→${b.terrain.dimension}`)
  assert.ok(w.me.realm.seat(red))
  assert.deepEqual(shown, ['overworld→nether'])
  assert.ok(w.host.realm === red.realm && red.leads && red.seated && w.me.brain)
  // 她带着屏幕走，我还在原地；存档的主人还是我
  await w.go(red, 'end')
  assert.deepEqual([shown.length, w.host.terrain.dimension], [1, 'end'], '下界没有别人：那个世界自己换成末地')
  assert.equal(w.me.dimension, 'overworld')
  await w.host.save()
  assert.equal((await w.store.getWorld('w'))!.dimension, 'overworld')
  assert.ok(red.realm.seat(w.me))
  assert.equal(w.host.realm, w.me.realm)
  assert.ok(red.brain && !w.me.brain)
})

test('mod：事件里的世界是出事的那个；tick 一轮只来一次；player.dimension、changeDimension、mc.world.in', async () => {
  const w = await start()
  const out: string[] = []
  ;(globalThis as { out47?: string[] }).out47 = out
  const script = `
    let n = 0
    mc.on('tick', () => { n++ })
    mc.on('breakBlock', (e) => out47.push(['挖', e.player.name, mc.world.dimension, mc.world.getBlock(e.x, e.y, e.z).id].join()))
    mc.on('dimension', (e) => out47.push([e.entity, e.player.name, e.from, e.to].join()))
    mc.command('n', () => String(n))
    mc.command('where', () => mc.players.map((p) => p.name + p.dimension).join() + '|' + mc.world.open.join())
    mc.command('far', () => { let s = ''; const ok = mc.world.in('nether', () => { s = mc.world.dimension }); return [ok, s, mc.world.dimension, mc.world.in('end', () => { s = '跑了' }), s].join() })
    mc.command('send', () => String(mc.players[1].changeDimension('nether')))
  `
  const { scripts } = w.worlds
  assert.deepEqual(scripts!.load([{ manifest: { id: 't47', name: 't', version: '1', script: 'main.js' }, files: {}, script } as never]), ['t47'])
  const red = await call(w, '小红')
  assert.deepEqual(w.host.input('/send'), ['true'])
  await w.wait('去了', () => red.dimension === 'nether' && red.spawned && around(red))
  assert.deepEqual(out.splice(0), ['minecraft:player,小红,overworld,nether'])
  assert.deepEqual(w.host.input('/where'), ['玩家overworld,小红nether|overworld,nether'])
  assert.deepEqual(w.host.input('/far'), ['true,nether,overworld,false,nether'])
  const n = Number(w.host.input('/n')[0])
  w.run(10)
  assert.equal(Number(w.host.input('/n')[0]), n + 10)
  const [x, y, z] = spot(red, 0, 0)
  assert.ok(red.realm.terrain.getBlock(x, y, z) === BlockType.air && red.realm.terrain.getBlock(x, y + 1, z) === BlockType.air, '站在空的地方')
  for (let dy = 0; dy < 3; dy++) red.realm.terrain.updateBlock(x, y + dy, z - 2, DIAMOND)
  for (let dy = 0; dy < 3; dy++) red.realm.terrain.updateBlock(x, y + dy, z - 1, BlockType.air)
  red.head.rotation.set(0, 0, 0)
  ;(red.brain as { click?(b: string): void }).click!('left')
  w.run(2)
  assert.deepEqual(out, ['挖,小红,nether,minecraft:diamond_block'])
  assert.match(w.host.input('/player list')[0] + w.host.input('/player list').join(), /小红：.*在下界/)
  assert.match(w.host.input('/player 小红 tp')[0], /从下界过来了/)
  await w.wait('过来了', () => red.dimension === 'overworld' && red.spawned)
  assert.ok(Math.hypot(red.feet.x - w.me.feet.x, red.feet.z - w.me.feet.z) < 1)
})

test('庄稼在每个人身边都长，不只是带头的', async () => {
  const w = await start()
  const red = await call(w, '小红')
  await w.go(red, 'nether')
  const near: number[] = []
  const { ticker } = w.worlds.scripts!
  const tick = ticker.tick.bind(ticker)
  ticker.tick = (chunks, at, ...rest) => (near.push(at.length, [...chunks].length ? 1 : 0), tick(chunks, at, ...rest))
  w.tick()
  assert.deepEqual(near, [1, 1, 1, 1], '两个世界各一次，都有人')
})

// ---------------------------------------------------------------- 来做客的

async function guest(w: Started, name: string, i: number) {
  const ground = new Ground(crew(i))
  ground.distance = 1
  const realm = new Realm(ground)
  const me = realm.join(new Person(realm))
  const line = (): Link => ({ send: () => {}, onMessage: null, onClose: null, close: () => {} })
  const [a, b] = [line(), line()]
  a.send = (m) => void b.onMessage?.(m)
  b.send = (m) => void a.onMessage?.(m)
  a.close = () => b.onClose?.()
  b.close = () => a.onClose?.()
  const mirror = new Mirror(realm, b, name)
  let ended = ''
  const opened: string[] = []
  const paused: boolean[] = []
  mirror.onOpen = (seed, settings) => (opened.push(settings), ground.init(seed, settings))
  mirror.onEnd = (why) => (ended = why)
  mirror.onPaused = (p, you) => p && paused.push(you)
  const { packs } = await ground.pool.broadcast('init', { seed: '0', settings: '' })
  w.host.door!.admit(a)
  mirror.knock(packs)
  const step = () => {
    const { hear } = ears
    ears.hear = null
    if (!me.spawned) me.spawned = me.trySpawn()
    else realm.tick()
    ground.update()
    ears.hear = hear
  }
  return { me, realm, ground, mirror, opened, paused, step, ended: () => ended, him: () => w.worlds.everyone.find((p) => p.name === name)! }
}

test('服务器：两个客人各去各的维度，谁也不用等谁；去同一边又看得见；下次来还从那边进来', async () => {
  const w = await start({ guests: true })
  const chatty = (w.host.door as unknown as { o: { chatty?: number } }).o
  chatty.chatty = Infinity
  const all: Awaited<ReturnType<typeof guest>>[] = []
  const wait = (what: string, ok: () => unknown) => until(what, ok, () => (w.tick(), all.forEach((g) => g.step())))
  const a = await guest(w, '小红', 1)
  all.push(a)
  await wait('小红进来', () => a.me.spawned && a.him()?.spawned)
  const b = await guest(w, '小明', 2)
  all.push(b)
  await wait('小明进来', () => b.me.spawned && b.realm.everyone.length === 2 && a.realm.everyone.length === 2)

  assert.ok(b.him().realm.crossing.changeDimension('nether', undefined, b.him()))
  await wait('小明到了下界', () => b.me.spawned && b.ground.dimension === 'nether' && b.him().spawned)
  assert.deepEqual([a.paused, b.paused, a.opened.length], [[], [true], 1], '小红没有停过，也没有重新打开过')
  await wait('小红看见他走了', () => a.realm.everyone.length === 1)
  assert.equal(b.realm.everyone.length, 1)

  // 各挖各的：写的格子、声音只说给在那边的人
  const [ra, rb] = [a.him().realm, b.him().realm]
  const [pa, pb] = [spot(a.him()), spot(b.him())]
  await wait('都加载好', () => a.ground.getBlock(...pa) !== null && b.ground.getBlock(...pb) !== null)
  ra.terrain.updateBlock(...pa, GOLD)
  rb.terrain.updateBlock(...pb, DIAMOND)
  const cow = rb.entities.summon('cow', b.him().feet.x + 1, b.him().feet.y + 1, b.him().feet.z)
  await wait('都看见了', () => a.ground.getBlock(...pa) === GOLD && b.ground.getBlock(...pb) === DIAMOND && b.realm.entities.mobs.some((m) => m.kind === 'cow'))
  assert.notEqual(a.ground.getBlock(...pb), DIAMOND)
  assert.equal(a.realm.entities.mobs.filter((m) => m.kind === 'cow').length, ra.entities.mobs.filter((m) => m.kind === 'cow').length)

  // 响一声只说一次，只说给在那边的
  const heard: Record<string, number> = { 小红: 0, 小明: 0 }
  for (const g of all) {
    const queue = (g.mirror as unknown as { queue: { sounds: { id: string }[] }[] }).queue
    const push = queue.push.bind(queue)
    queue.push = (...bs) => (bs.forEach((o) => (heard[g.mirror.name] += o.sounds.filter((s) => s.id === 'block.bell.use').length)), push(...bs))
  }
  w.worlds.within('nether', () => sound('block.bell.use', b.him().feet))
  for (let i = 0; i < 10; i++) (w.tick(), all.forEach((g) => g.step()), await breathe())
  assert.deepEqual(heard, { 小红: 0, 小明: 1 })

  // 自己走得动
  const z = b.me.feet.z
  b.me.head.rotation.y = 0
  b.me.input = { ...b.me.input, forward: 1 }
  await wait('走了', () => Math.abs(b.him().feet.z - z) > 0.5 || b.him().player.horizontalCollision)
  b.me.input = { ...b.me.input, forward: 0 }

  // 小红也去：两个人又在一起
  assert.ok(a.him().realm.crossing.changeDimension('nether', { kind: 'at', ...b.him().feet }, a.him()))
  await wait('都在下界', () => a.me.spawned && a.ground.dimension === 'nether' && a.realm.everyone.length === 2 && b.realm.everyone.length === 2)
  await wait('小红也看见牛', () => a.realm.entities.mobs.some((m) => m.kind === 'cow') || cow.dead || !rb.entities.mobs.includes(cow))
  assert.equal(b.opened.length, 2, '小明没有重新打开过')
  await w.host.save()
  assert.deepEqual(dims(w), ['nether'])

  // 小红走到一半断了线，下次来还在下界
  assert.ok(a.him().realm.crossing.changeDimension('end', undefined, a.him()))
  w.tick()
  all.splice(all.indexOf(a), 1)
  a.mirror.leave()
  for (let i = 0; i < 50; i++) (w.tick(), b.step(), await breathe())
  assert.deepEqual(w.worlds.everyone.map((p) => p.name), ['玩家', '小明'])
  assert.equal(w.worlds.absent.get('小红')!.dimension, 'nether')
  // 新来的第一次进来：出生点在主世界，不管别人在哪
  const c = await guest(w, '小刚', 1)
  all.push(c)
  await wait('小刚进来', () => c.me.spawned && c.him()?.spawned)
  assert.equal(c.ground.dimension, 'overworld')
  const a2 = await guest(w, '小红', 3)
  all.push(a2)
  await wait('小红回来', () => a2.me.spawned && a2.him()?.spawned)
  assert.equal(a2.ground.dimension, 'nether')

  // 都走了：先都存好关掉，剩下的那个回到主世界等人
  for (const g of all.splice(0)) g.mirror.leave()
  await w.host.save()
  await until('回主世界', () => w.worlds.realms.length === 1 && w.host.terrain.info && w.host.terrain.dimension === 'overworld' && !w.host.realm.crossing.travelling, w.tick)
  assert.equal((await w.store.getWorld('w'))!.player, null)
  await w.host.stop()
})
