import assert from 'node:assert/strict'
import { test } from 'node:test'
import { still } from '../src/control/person'
import type { Press } from '../src/control/desk'
import type { ItemStack } from '../src/items/items'
import type { Act } from '../src/net/messages'
import { Remote } from '../src/net/remote'
import { Door } from '../src/net/door'
import { ears } from '../src/sound/bus'
import { open, S, type World } from './realm'
import { alike, FAST, visit, post } from './visit'

const it = (item: string, count = 1): ItemStack => ({ item: `minecraft:${item}`, count })
const names = (l: readonly (ItemStack | null)[]) => l.map((s) => (s ? `${s.item.slice(10)}*${s.count}` : '')).join()

/** 会耽搁的线：每句话过 there / back 刻才到；jitter：再随便晚几刻（先说的还是先到） */
async function far(o: { host?: World; door?: Door; mode?: 'survival' | 'creative'; there?: number; back?: number; jitter?: number } = {}) {
  const v = await visit({ host: o.host, door: o.door, mode: o.mode })
  const { a, b, line } = v
  let now = 0
  let s = 77 + Number(process.env.MC_SEED ?? 0)
  const roll = (n: number) => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0
    return n > 0 ? (s >>> 8) % n : 0
  }
  const road = (from: { send(b: Uint8Array): void }, to: { onMessage: ((b: Uint8Array) => void) | null }, lag: number) => {
    const way: { at: number; b: Uint8Array }[] = []
    let last = 0
    from.send = (m) => void way.push({ at: (last = Math.max(last, now + lag + roll((o.jitter ?? 0) + 1))), b: m })
    return () => {
      while (way.length && way[0].at <= now) to.onMessage?.(way.shift()!.b)
    }
  }
  // 周围的地都要过了：以后变了哪一格主人都会说
  for (let x = -3; x < 3; x++) for (let z = -3; z < 3; z++) (v.mirror as unknown as { asked: number[] }).asked.push(x, z)
  await v.go(2)
  const up = road(line.guest, line.host, o.there ?? 3)
  const down = road(line.host, line.guest, o.back ?? 3)
  /** 主人那边每做完一步，他站在哪 */
  const did = new Map<number, string>()
  const mine = new Map<number, string>()
  const { ahead } = v.mirror
  const p = v.his()
  a.me.teleport(-30.5, 0, -30.5) // 主人站远一点，别挡着准星
  const at = (x: typeof p) => JSON.stringify([x.player.pos, x.player.velocity, x.player.onGround, x.player.sprinting, x.player.pose, x.eye, x.player.walkDist])
  const hands = p.brain as Remote
  /** 两边各走一刻 */
  const go = async (n = 1, each?: (i: number) => void) => {
    for (let i = 0; i < n; i++) {
      now++
      up()
      a.realm.tick()
      did.set(hands.done, at(p))
      down()
      await null
      await null
      each?.(i)
      // 两个世界在一个进程里共用一对耳朵：客人那边响的别又传回主人那里
      const { hear } = ears
      ears.hear = null
      b.realm.tick()
      ears.hear = hear
      if (ahead.pending.length) mine.set(ahead.pending[ahead.pending.length - 1].n, at(v.me))
    }
  }
  /** 两边都算过的每一步是不是一个数都不差 */
  const agree = (): number => {
    let n = 0
    for (const [k, w] of did) if (mine.has(k)) assert.equal(mine.get(k), w, `第 ${k} 步`), n++
    return n
  }
  /** 路上的都到了，看两边每一样东西是不是一样 */
  const same = async () => {
    for (let i = 0; i < 30; i++) {
      now++
      down()
    }
    await null
    alike(v)
  }
  return { ...v, p, go, agree, same, mine, did, ahead, roll }
}
type Far = Awaited<ReturnType<typeof far>>
const flat = (v: Far, y: number, x0: number, x1: number, z0: number, z1: number, n: string) => {
  for (const w of [v.a, v.b]) for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) w.put(x, y, z, n)
}

test('隔着三百毫秒乱跑两千步：台阶、冰、水、梯子、黏液块、灵魂沙、蜘蛛网，主人算到的每一步和客人先走的一位不差', async () => {
  const v = await far()
  // 一片什么都有的地
  const floor = ['stone', 'ice', 'soul_sand', 'slime_block', 'honey_block', 'stone', 'grass_block', 'packed_ice']
  for (const w of [v.a, v.b])
    for (let x = -12; x <= 12; x++)
      for (let z = -12; z <= 12; z++) {
        const k = Math.abs(x * 7 + z * 13)
        w.put(x, -1, z, floor[k % floor.length])
        if (Math.abs(x) + Math.abs(z) < 3) continue
        const over = [null, null, null, 'stone_slab', 'oak_stairs[facing=north]', 'water', 'cobweb', 'stone', null, 'oak_fence', 'ladder[facing=north]', 'sweet_berry_bush[age=1]', null, 'red_carpet'][k % 26]
        if (over) w.put(x, 0, z, over)
        if (over === 'stone' && k % 3 === 0) w.put(x, 1, z, 'stone')
      }
  const keys = still()
  v.me.input = keys
  v.a.realm.difficulty = 'peaceful' // 饿到跑不动是主人那边算的，这里不试
  await v.go(20)
  await v.go(2000, () => {
    if (v.roll(9) === 0) Object.assign(keys, { forward: v.roll(3) - 1, left: v.roll(3) - 1, sprint: v.roll(2) === 0 })
    if (v.roll(12) === 0) keys.jump = !keys.jump
    if (v.roll(40) === 0) keys.sneak = !keys.sneak
    if (v.roll(4) === 0) v.me.head.rotation.y += (v.roll(100) - 50) / 40
    v.me.head.rotation.x = -0.2
  })
  assert.ok(v.agree() > 1900, `比了 ${v.agree()} 步`)
  assert.equal(v.ahead.corrected, 0)
  assert.equal(v.ahead.pending.length, 6)
  // 真的跑来跑去了
  assert.ok(new Set([...v.mine.values()].map((s) => JSON.parse(s)[0]).map((q) => `${q.x.toFixed(0)},${q.z.toFixed(0)}`)).size > 8)
  await v.go(10)
  await v.same()
})

test('网一快一慢也不差：垫着几步；主人那边一刻最多走两步', async () => {
  const v = await far({ jitter: 5 })
  const keys = Object.assign(still(), { forward: 1, sprint: true })
  v.me.input = keys
  let x = v.p.player.pos.x
  let z = v.p.player.pos.z
  let most = 0
  await v.go(600, (i) => {
    if (i % 25 === 0) keys.jump = !keys.jump
    v.me.head.rotation.y += 0.03
    most = Math.max(most, Math.hypot(v.p.player.pos.x - x, v.p.player.pos.z - z))
    ;({ x, z } = v.p.player.pos)
  })
  assert.ok(v.agree() > 500)
  assert.equal(v.ahead.corrected, 0)
  assert.ok(most < 1.3, `一刻走了 ${most}`)
})

test('网卡过一下又好了：垫着的那几刻用不上，慢慢收回去，不会一直慢着', async () => {
  const v = await far({ there: 1, back: 1 })
  const keys = Object.assign(still(), { forward: 1 })
  v.me.input = keys
  await v.go(60, () => void (v.me.head.rotation.y += 0.05))
  const usual = v.ahead.pending.length
  // 主人那边多走了三刻，客人这边多走了三刻
  for (let i = 0; i < 3; i++) v.a.realm.tick()
  await v.go(4)
  for (let i = 0; i < 3; i++) v.b.realm.tick()
  await v.go(5)
  assert.ok(v.ahead.pending.length >= usual + 2, `${usual} → ${v.ahead.pending.length}`)
  v.mine.clear()
  await v.go(300, () => void (v.me.head.rotation.y += 0.05))
  assert.equal(v.ahead.pending.length, usual)
  assert.ok(v.agree() > 200)
})

test('按下去当场就动，不等一个来回；一个来回以后主人那边也到了', async () => {
  const v = await far()
  await v.go(20)
  const keys = Object.assign(still(), { forward: 1 })
  v.me.input = keys
  const { x, z } = v.me.player.pos
  await v.go(1)
  assert.ok(Math.hypot(v.me.player.pos.x - x, v.me.player.pos.z - z) > 0.05)
  assert.equal(v.p.player.pos.x, x)
  assert.equal(v.p.player.pos.z, z)
  await v.go(12)
  keys.forward = 0
  await v.go(30)
  assert.deepEqual(v.p.player.pos, v.me.player.pos)
})

test('药水、模式、飞：主人那边变了，客人跟着改；双击空格当场飞起来', async () => {
  const v = await far({ mode: 'creative' })
  const keys = Object.assign(still(), { forward: 1 })
  v.me.input = keys
  await v.go(20)
  v.p.vitals.addEffect('speed', 1, 400)
  v.p.vitals.addEffect('jump_boost', 1, 400)
  await v.go(30, (i) => (keys.jump = i % 15 === 0))
  // 药水是主人那边喝下去的：头几步猜慢了，改过来以后又一样
  assert.ok(v.ahead.corrected > 0)
  v.mine.clear()
  const n = v.ahead.corrected
  await v.go(60, (i) => (keys.jump = i % 15 === 0))
  assert.ok(v.agree() > 40)
  assert.equal(v.ahead.corrected, n)
  keys.jump = false
  v.me.toggleFly()
  assert.ok(v.me.player.flying && !v.p.player.flying)
  keys.jump = true
  await v.go(20)
  assert.ok(v.p.player.flying && v.me.player.pos.y > 2)
  v.agree()
  assert.equal(v.ahead.corrected, n)
})

test('被推了一把：客人改过来，画面慢慢挪过去；传送就直接到', async () => {
  const v = await far()
  await v.go(20)
  v.p.player.velocity = { x: 0.8, y: 0.3, z: 0.6 }
  const from = { ...v.me.player.pos }
  let shown = from.x
  let deep = from.z
  let jump = 0
  const watch = () => {
    // 屏幕上看见的：这一刻结束时的位置加上还没挪完的
    const x = v.me.player.pos.x + v.mirror.shift(1).x
    const z = v.me.player.pos.z + v.mirror.shift(1).z
    jump = Math.max(jump, Math.abs(x - shown), Math.abs(z - deep), Math.abs(v.mirror.shift(0).z - v.mirror.shift(1).z))
    shown = x
    deep = z
  }
  await v.go(40, watch)
  watch()
  assert.ok(v.ahead.corrected > 0)
  assert.ok(v.me.player.pos.x > from.x + 2)
  assert.deepEqual(v.p.player.pos, v.me.player.pos)
  assert.ok(jump < 1.6, `画面一刻跳了 ${jump}`)
  assert.deepEqual(v.mirror.shift(0.5), { x: 0, y: 0, z: 0 })
  v.p.teleport(40.5, 0, 40.5)
  await v.go(5)
  assert.ok(Math.abs(v.me.player.pos.x - 40.5) < 0.01)
  assert.deepEqual(v.mirror.shift(0), { x: 0, y: 0, z: 0 })
})

test('挖和放：客人那边当场就变，主人那边一个单程以后变；一路搭桥走过去不会掉下去', async () => {
  const v = await far()
  flat(v, -1, 2, 14, -3, 3, 'air')
  flat(v, -2, 2, 14, -3, 3, 'air')
  flat(v, -3, 2, 14, -3, 3, 'air')
  v.p.inventory.slots.fill(null)
  v.p.inventory.slots[0] = it('oak_planks', 9)
  v.p.teleport(0.5, 0, 0.5)
  await v.go(12)
  const keys = Object.assign(still(), { sneak: true, forward: -1 })
  v.me.input = keys
  v.me.head.rotation.set(-1.35, Math.PI / 2, 0) // 朝西，倒着往东走，低头看脚下的边
  let seenAt = 0
  const n = v.ahead.corrected
  v.mine.clear()
  await v.go(260, () => {
    v.me.aim.update(1)
    const t = v.me.aim.target
    if (t && t.nx === 1 && t.y === -1 && v.me.held) {
      v.me.rightTap()
      const got = v.b.name(t.x + 1, -1, 0)
      assert.equal(got, 'oak_planks')
      if (!seenAt) {
        seenAt = t.x + 1
        assert.equal(v.a.name(t.x + 1, -1, 0), 'air')
      }
    }
  })
  assert.ok(seenAt > 0)
  for (let x = 2; x <= 9; x++) assert.equal(v.a.name(x, -1, 0), 'oak_planks', `第 ${x} 块`)
  assert.equal(v.p.player.pos.y, 0)
  assert.ok(v.p.player.pos.x > 8)
  assert.equal(names(v.me.inventory.slots.slice(0, 1)), names(v.p.inventory.slots.slice(0, 1)))
  assert.equal(v.ahead.corrected, n)
  v.agree()
  await v.go(10)
  await v.same()
})

test('生存模式按着左键挖：两边同一步挖掉；主人不让挖就变回来', async () => {
  const v = await far()
  v.p.inventory.slots[0] = it('iron_shovel')
  for (const w of [v.a, v.b]) for (let y = 0; y < 3; y++) w.put(3, y, 0, 'dirt')
  v.p.teleport(0.5, 0, 0.5)
  await v.go(12)
  const keys = Object.assign(still(), { dig: true })
  v.me.input = keys
  v.me.head.rotation.set(0, -Math.PI / 2, 0) // 朝东
  let [mine, his] = [0, 0]
  await v.go(30, (i) => {
    if (!mine && v.b.name(3, 1, 0) === 'air') mine = i
    if (!his && v.a.name(3, 1, 0) === 'air') his = i
  })
  assert.ok(mine > 0 && his - mine >= 2 && his - mine <= 3, `${mine} ${his}`)
  keys.dig = false
  await v.go(10)
  v.a.on('breakBlock', ((e: { cancel(): void }) => e.cancel()) as never)
  v.me.head.rotation.x = -0.4
  keys.dig = true
  let gone = false
  await v.go(12, () => void (gone ||= v.b.name(3, 0, 0) === 'air'))
  keys.dig = false
  await v.go(10)
  assert.ok(gone, '客人那边先没了')
  assert.equal(v.b.name(3, 0, 0), 'dirt', '主人不让，变回来')
  assert.equal(v.a.name(3, 0, 0), 'dirt')
  await v.same()
})

test('猜着的时候那一格又被别人改了：听主人最后说的', async () => {
  const v = await far({ mode: 'creative' })
  for (const w of [v.a, v.b]) w.put(3, 1, 0, 'dirt')
  v.p.teleport(0.5, 0, 0.5)
  v.p.inventory.slots.fill(null)
  await v.go(12)
  v.me.head.rotation.set(0, -Math.PI / 2, 0)
  v.me.aim.update(1)
  v.me.leftClick()
  assert.equal(v.b.name(3, 1, 0), 'air')
  v.a.put(3, 1, 0, 'gold_block') // 主人同时换成了金块：客人的那一下挖的是金块
  await v.go(3)
  assert.equal(v.b.name(3, 1, 0), 'air', '还没算到，先不闪')
  await v.go(12)
  assert.equal(v.a.name(3, 1, 0), 'air')
  assert.equal(v.b.name(3, 1, 0), 'air')
  // 挖不动的不猜
  v.a.put(3, 1, 0, 'bedrock')
  await v.go(6)
  v.me.aim.update(1)
  v.me.leftClick()
  assert.equal(v.b.name(3, 1, 0), 'bedrock')
})

test('开门当场就开（两半一起）；箱子等主人；潜行的时候照样放方块', async () => {
  const v = await far()
  for (const w of [v.a, v.b]) {
    w.put(3, 0, 0, 'oak_door[half=lower,facing=west,open=false]')
    w.put(3, 1, 0, 'oak_door[half=upper,facing=west,open=false]')
    w.put(3, 1, 2, 'chest[facing=west,type=single]')
  }
  v.p.inventory.slots.fill(null)
  v.p.inventory.slots[0] = it('stone', 3)
  v.p.teleport(0.5, 0, 0.5)
  await v.go(12)
  v.me.head.rotation.set(0, -Math.PI / 2, 0)
  v.me.aim.update(1)
  v.me.rightTap()
  const lower = 'oak_door[half=lower,facing=west,open=true]'
  assert.equal(v.b.t.getBlock(3, 0, 0), S(lower))
  assert.equal(v.b.t.getBlock(3, 1, 0), S(lower.replace('lower', 'upper')))
  assert.equal(v.me.inventory.slots[0]?.count, 3)
  await v.go(12)
  assert.equal(v.a.t.getBlock(3, 1, 0), S(lower.replace('lower', 'upper')))
  v.me.head.rotation.set(0, -Math.PI / 2 - Math.atan2(2, 2.5), 0)
  v.me.aim.update(1)
  assert.equal(v.me.aim.target?.z, 2)
  v.me.rightTap()
  assert.equal(v.me.desk.page, null)
  assert.equal(v.me.inventory.slots[0]?.count, 3)
  await v.go(12)
  assert.equal((v.me.desk.page as { title: string } | null)?.title, '箱子')
  v.me.desk.press({ do: 'close' })
  assert.equal(v.me.desk.page, null)
  v.me.input = Object.assign(still(), { sneak: true })
  await v.go(3)
  v.me.aim.update(1)
  v.me.rightTap()
  assert.equal(v.me.inventory.slots[0]?.count, 2, '当场少一个')
  await v.go(12)
  assert.equal(v.p.inventory.slots[0]?.count, 2)
  await v.same()
})

test('箱子：点了当场就动，连着点几百下不等回音，最后两边一样，每一步主人算出来的和客人先挪的一样', async () => {
  const v = await far({ jitter: 2 })
  v.a.put(1, 0, 0, 'chest[facing=north,type=single]')
  v.p.teleport(0.5, 0, 0.5)
  v.p.inventory.slots.fill(null)
  ;[it('oak_log', 20), it('stick', 40), it('stone', 64), it('iron_helmet'), it('white_shulker_box')].forEach((s, i) => (v.p.inventory.slots[i * 3] = s))
  await v.go(12)
  const shot = (x: typeof v.p) => JSON.stringify([x.inventory.toJSON(), x.cursor, x.desk.cells])
  for (const kind of ['chest', 'bag', 'craft'] as const) {
    if (kind === 'chest') v.p.desk.openContainer(1, 0, 0)
    else if (kind === 'craft') {
      v.a.put(1, 0, 1, 'crafting_table')
      v.p.desk.openCrafting(1, 0, 1)
    } else v.me.desk.press({ do: 'open' })
    await v.go(14)
    assert.ok(v.me.desk.page, kind)
    const [mine, his] = [new Map<number, string>(), new Map<number, string>()]
    const hands = v.p.brain as Remote
    for (let i = 0; i < 300; i++) {
      const at = (['menu', 'bag', 'craft', 'made'] as const)[v.roll(4)]
      const p: Press = v.roll(20) === 0 ? { do: 'swap', i: v.roll(36) } : { do: 'click', at, i: v.roll(at === 'bag' ? 36 : at === 'menu' ? 27 : 9), right: v.roll(3) === 0, shift: v.roll(6) === 0 }
      v.me.desk.press(p)
      await v.go(1)
      mine.set(v.ahead.pending[v.ahead.pending.length - 1].n, shot(v.me))
      his.set(hands.done, shot(v.p))
    }
    let n = 0
    for (const [k, s] of his) if (mine.has(k)) assert.equal(mine.get(k), s, `${kind} 第 ${k} 步`), n++
    assert.ok(n > 250)
    v.me.desk.press({ do: 'close' })
    assert.equal(v.me.desk.page, null)
    assert.equal(v.me.cursor, null)
    await v.go(12)
    assert.deepEqual(v.me.inventory.toJSON(), v.p.inventory.toJSON())
  }
})

test('扔、换手、拿起来：当场就看见', async () => {
  const v = await far()
  v.p.inventory.slots.fill(null)
  v.p.inventory.slots[0] = it('stone', 5)
  await v.go(12)
  v.me.dropHeld()
  assert.equal(v.me.held?.count, 4)
  v.me.hands.swap()
  assert.equal(names([v.me.held, v.me.inventory.offhand]), ',stone*4')
  await v.go(3)
  assert.equal(names([v.me.held, v.me.inventory.offhand]), ',stone*4', '主人还没算到，不闪回去')
  assert.equal(v.p.held?.count, 5)
  await v.go(12)
  assert.equal(names([v.p.held, v.p.inventory.offhand]), ',stone*4')
  assert.equal(v.a.realm.drops.length, 1)
  await v.same()
})

test('打会动的东西：客人看见的是半秒前的样子，照他看见的算；太远的、隔着墙的不算', async () => {
  const v = await far({ there: 5, back: 5 })
  v.p.teleport(0.5, 0, 0.5)
  v.p.inventory.slots[0] = it('iron_sword')
  await v.go(20)
  const cow = v.a.mob('cow', 2, 0.5)
  const step = () => {
    // 牛横着走
    cow.body.pos.x = 2
    cow.body.pos.z += 0.15
  }
  const twin = () => v.b.realm.entities.mobs[0]
  await v.go(14, () => v.a.realm.entities.mobs.length && step())
  const aimed = () => {
    const [m, e] = [twin(), v.me.eyePosition]
    v.me.head.rotation.set(Math.atan2(m.pos.y + 0.7 - e.y, Math.hypot(m.pos.x - e.x, m.pos.z - e.z)), Math.atan2(e.x - m.pos.x, e.z - m.pos.z), 0)
    v.me.aim.update(1)
  }
  cow.body.pos.z = -1.5
  await v.go(11, step)
  aimed()
  assert.equal(v.me.aim.mobTarget, twin())
  const hp = cow.vitals.health
  v.me.attackTicker = 40
  v.me.leftClick()
  assert.equal(v.me.attackTicker, 0)
  await v.go(8, step)
  assert.ok(cow.vitals.health < hp, '打着了')
  // 骗人的：说点的是十几格外的牛、墙后面的牛
  const lie = async (x: number, z: number) => {
    const far = v.a.mob('cow', x, z)
    far.body.pos = { x, y: 0, z }
    await v.go(12)
    const id = (post(v) as unknown as { watch: { idOf(o: object): number } }).watch.idOf(far)
    assert.ok(id)
    ;(v.ahead as unknown as { taps: Act['taps'] }).taps.push([0, { id }])
    await v.go(12)
    return far.vitals.health
  }
  for (const [x, z] of [[0.5, 14], [14, 0.5], [0.5, -13], [-13, 0.5]]) assert.equal(await lie(x, z), 10, `${x},${z}`)
  for (const w of [v.a, v.b]) for (let y = 0; y < 3; y++) for (let x = -3; x <= 3; x++) w.put(x, y, -2, 'stone')
  assert.equal(await lie(0.5, -3), 10)
})

test('吃东西、拉弓的时候走得慢：客人自己先慢下来，不来回扯', async () => {
  const v = await far()
  v.p.inventory.slots.fill(null)
  v.p.inventory.slots[0] = it('bread', 9)
  v.p.vitals.food.foodLevel = 5
  v.p.vitals.food.saturation = 0
  const keys = Object.assign(still(), { forward: 1 })
  v.me.input = keys
  await v.go(20)
  keys.use = true
  v.me.head.rotation.x = 0.3
  await v.go(1)
  v.me.rightTap()
  assert.equal(v.me.using?.item, 'minecraft:bread')
  assert.equal(v.p.using, null)
  await v.go(25)
  assert.equal((v.p.using as { item: string } | null)?.item, 'minecraft:bread')
  assert.equal(v.ahead.corrected, 0)
  await v.go(20)
  assert.ok(v.p.vitals.food.foodLevel > 5)
  assert.equal(v.p.inventory.slots[0]?.count, 8)
  // 一直按着，吃到饱：饱的那一下客人自己也知道
  await v.go(120)
  assert.ok(v.p.vitals.food.foodLevel >= 20)
  assert.equal(v.p.using, null)
  assert.equal(v.me.using, null)
  assert.equal(v.ahead.corrected, 0)
  v.agree()
})

test('改快自己的钟也跑不快；一声不吭停在半空的会掉下来', async () => {
  const v = await far({ there: 0, back: 0 })
  v.me.input = Object.assign(still(), { forward: 1 })
  v.me.head.rotation.y = 0
  await v.go(20)
  const z = v.p.player.pos.z
  // 他那边一刻走四步
  for (let i = 0; i < 100; i++) {
    await v.go(1)
    for (let k = 0; k < 3; k++) v.b.realm.tick()
  }
  const quick = Math.abs(v.p.player.pos.z - z) / 100
  assert.ok(quick < 0.2159 * 1.2, `一刻走 ${quick}`)
  // 跳起来就不说话了
  const w = await far({ there: 0, back: 0 })
  w.p.teleport(0.5, 6, 0.5)
  await w.go(3)
  for (let i = 0; i < 8; i++) w.a.realm.tick()
  assert.ok(w.p.player.pos.y > 4, '等他一会儿')
  assert.ok(w.p.resting)
  assert.deepEqual(w.p.player.prevPos, w.p.player.pos)
  for (let i = 0; i < 40; i++) w.a.realm.tick()
  assert.equal(w.p.player.pos.y, 0)
  // 又说话了：接着走，两边对得上
  await w.go(30)
  assert.deepEqual(w.me.player.pos, w.p.player.pos)
})

test('右键穿上盔甲当场就穿上；打旁边的人打得着；换了世界从头来', async () => {
  const v = await far({ jitter: 2 })
  v.p.teleport(0.5, 0, 0.5)
  v.p.inventory.slots[0] = it('iron_chestplate')
  v.p.inventory.slots[1] = it('iron_sword')
  v.p.inventory.slots[2] = it('stone', 9)
  await v.go(12)
  v.me.head.rotation.set(0.9, 0, 0)
  v.me.rightTap()
  assert.equal(v.me.inventory.armor[2]?.item, 'minecraft:iron_chestplate')
  assert.ok(!v.me.held)
  await v.go(20, (i) => i > 1 && assert.equal(v.me.inventory.armor[2]?.item, 'minecraft:iron_chestplate', `第 ${i} 刻`))
  assert.deepEqual(v.me.inventory.toJSON(), v.p.inventory.toJSON())
  assert.equal(v.p.inventory.armor[2]?.item, 'minecraft:iron_chestplate')
  // 手上是石头，对着天点：什么也没有
  v.me.slot = 2
  v.me.rightTap()
  assert.equal(v.me.inventory.slots[2]?.count, 9)
  v.a.me.setMode('survival')
  v.a.me.teleport(0.5, 0, -1.7)
  v.me.slot = 1
  // 主人横着走过去
  const walk = () => void (v.a.me.player.pos.x += 0.15)
  await v.go(20)
  v.a.me.player.pos.x = -1
  const seen = () => v.b.realm.everyone.find((p) => p !== v.me)!.player.pos
  for (let i = 0; i < 40 && Math.abs(seen().x - 0.5) > 0.1; i++) await v.go(1, walk)
  v.me.head.rotation.set(-0.1, 0, 0)
  v.me.aim.update(1)
  assert.ok(v.me.aim.personTarget)
  const hp = v.a.me.vitals.health
  v.me.attackTicker = 40
  v.me.leftClick()
  await v.go(12, walk)
  assert.ok(v.a.me.vitals.health < hp)
  v.ahead.reset()
  const { truth, pending } = v.ahead as unknown as { truth: unknown; pending: unknown[] }
  assert.deepEqual([truth, pending.length], [null, 0])
})

test('寄来的步少了哪一样都听不懂，不会等到做的时候才出错', async () => {
  const good = { t: 'act', n: 1, move: [0, 0], keys: 0, yaw: 0, pitch: 0, slot: 0, taps: [], presses: [], ping: 0 }
  const hear = (o: object) => new Remote(() => null).hear({ ...good, ...o } as never)
  hear({})
  for (const o of [{ n: 0.5 }, { n: null }, { move: null }, { taps: {} }, { presses: 'x' }]) assert.throws(() => hear(o), /听不懂/, JSON.stringify(o))
  const r = new Remote(() => null)
  for (const [n, ping, want] of [[1, 320.4, 320], [2, -5, 0], [3, 1e9, 60_000], [4, NaN, 60_000]]) {
    r.hear({ ...good, n, ping } as never)
    assert.equal(r.ping, want)
  }
})

test('坐着船、睡着、死了：不先走，听主人的；起来以后接着先走', async () => {
  const v = await far()
  assert.ok(v.p.vehicles.spawn('oak_boat', 2, 0, 2))
  v.p.vehicles.ride(v.a.realm.entities.boats[0])
  await v.go(10)
  assert.ok(v.me.player.riding)
  const at = { ...v.me.player.pos }
  v.me.input = Object.assign(still(), { forward: 1 })
  await v.go(1)
  assert.deepEqual(v.me.player.pos, at)
  await v.go(4)
  v.p.vehicles.leave()
  await v.go(10)
  v.mine.clear()
  const n = v.ahead.corrected
  await v.go(20)
  assert.ok(v.agree() > 10)
  assert.equal(v.ahead.corrected, n)
  v.p.vitals.hurt('generic_kill', 1000)
  await v.go(8)
  assert.ok(v.me.vitals.dead)
  const hands = v.p.brain as unknown as { queue: Act[]; done: number; latest: number }
  assert.equal(hands.queue.length, 0, '死着的时候按的不留到以后')
  assert.equal(hands.done, hands.latest)
  v.me.respawn()
  await v.go(12)
  assert.ok(!v.me.vitals.dead && v.me.spawned)
  await v.go(12)
  await v.same()
})

test('自己的脚步声自己当场听见，主人不再说一遍；别人还是听得见', async () => {
  const host = open()
  const door = new Door(host.realm, FAST)
  const v = await far({ host, door, there: 0, back: 0 })
  const w = await visit({ host, door, name: '小明' })
  const told = { red: [] as string[], ming: [] as string[] }
  const spy = (m: typeof v.mirror, out: string[]) => {
    const { play } = m as unknown as { play(b: { sounds: { id: string }[] }): number }
    ;(m as unknown as { play: typeof play }).play = function (b) {
      out.push(...b.sounds.map((s) => s.id))
      return play.call(this, b)
    }
  }
  spy(v.mirror, told.red)
  spy(w.mirror, told.ming)
  v.me.input = Object.assign(still(), { forward: 1 })
  v.p.vitals.hurt('generic', 1)
  await v.go(40, () => {
    w.line.pass()
    const { hear } = ears
    ears.hear = null
    w.b.realm.tick()
    ears.hear = hear
  })
  assert.ok(told.ming.some((s) => /\.step$/.test(s)), told.ming.join())
  assert.ok(!told.red.some((s) => /\.step$/.test(s)))
  assert.ok(told.red.some((s) => /hurt/.test(s)), '疼的那一声还是主人说')
  // 重走的时候不出声，走新的一步的时候出声
  const heard: string[] = []
  const { hear } = ears
  ears.hear = ((s: { id: string }) => void heard.push(s.id)) as never
  for (let i = 0; i < 15; i++) v.b.realm.tick()
  ears.hear = hear
  const steps = heard.filter((s) => /\.step$/.test(s)).length
  assert.ok(steps >= 1 && steps <= 4, heard.join())
})

test('饿得跑不动、戴着鞘翅滑下来：客人自己先走的也一样', async () => {
  const v = await far({ jitter: 2 })
  v.p.vitals.food.foodLevel = 5
  await v.go(12)
  v.mine.clear()
  const n = v.ahead.corrected
  v.me.input = Object.assign(still(), { forward: 1, sprint: true })
  await v.go(40)
  assert.ok(!v.me.player.sprinting)
  assert.ok(v.agree() > 25)
  assert.equal(v.ahead.corrected, n)
  v.p.vitals.food.foodLevel = 20
  await v.go(30)
  assert.ok(v.me.player.sprinting)
  v.p.inventory.armor[2] = it('elytra')
  v.p.teleport(0.5, 60, 0.5)
  await v.go(12)
  v.mine.clear()
  const m = v.ahead.corrected
  for (let i = 0; i < 90; i++) {
    v.me.input = Object.assign(still(), { forward: 1, jump: i === 6 })
    v.me.head.rotation.set(-0.4 + 0.3 * Math.sin(i / 9), i / 30, 0)
    await v.go(1)
    if (i === 8) assert.ok(v.me.player.gliding, '当场就张开')
  }
  assert.ok(v.p.player.gliding)
  assert.ok(v.agree() > 70)
  assert.equal(v.ahead.corrected, m)
})

test('mod：知道谁是来做客的、他的网有多慢', async () => {
  const v = await far({ there: 4, back: 3 })
  const script = `mc.on('chat', (e) => { for (const p of mc.players) mc.message([p.name, p.guest, p.bot, p.ping].join()) })`
  assert.deepEqual(v.a.host.load([{ manifest: { id: 'net', name: 'net', version: '1', script: 'main.js' }, script } as never]), ['net'])
  await v.go(60)
  v.a.chat.length = 0
  v.a.host.input('在吗')
  const lines = v.a.chat.filter((l) => /,/.test(l))
  assert.equal(lines.length, 2, v.a.chat.join('|'))
  assert.ok(lines[0].endsWith(',false,false,0'), lines[0])
  const [name, guest, bot, ping] = lines[1].split(',')
  assert.deepEqual([name, guest, bot], ['小红', 'true', 'false'])
  assert.ok(+ping >= 300 && +ping <= 600, ping)
})
