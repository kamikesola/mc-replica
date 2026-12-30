import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { invite } from '../src/control/puppet'
import { Door } from '../src/net/door'
import type { Link } from '../src/net/messages'
import { Mirror } from '../src/net/mirror'
import { Person } from '../src/control/person'
import { ears } from '../src/sound/bus'
import { Realm } from '../src/control/realm'
import { MemoryStore } from '../src/save/store'
import { packsOnDisk } from '../src/server/files'
import { FolderStore } from '../src/server/folderStore'
import { Host } from '../src/server/host'
import { fullStateName, parseState } from '../src/terrain/blocks'
import Ground, { type Crew } from '../src/terrain/ground'
import { answer } from '../src/terrain/worker/handlers'
import { HandCrew } from '../src/terrain/worker/crew'
import type { ResponseMessage } from '../src/terrain/worker/protocol'
import { Worldgen } from '../src/terrain/worldgen'
import { steady } from './steady'

steady()

/** 不开线程，就在这里算；只用仓库自带的简化地形，有没有原版数据结果都一样 */
class Here extends HandCrew {
  constructor() {
    super()
    const ready = Promise.resolve(new Worldgen(packsOnDisk([]).slice(0, 1)))
    this.add({ post: (msg) => void answer(ready, structuredClone(msg)).then(([r]) => setImmediate(() => this.done(r as ResponseMessage))) })
  }
}
const breathe = () => new Promise((r) => setImmediate(r))
async function until(what: string, ok: () => boolean, step: () => void): Promise<void> {
  for (let i = 0; i < 20000; i++) {
    if (ok()) return
    step()
    await breathe()
  }
  assert.fail(`等不到：${what}`)
}
const start = async (store = new MemoryStore() as MemoryStore | FolderStore, crew: Crew = new Here()) => {
  const said: string[] = []
  const host = await Host.open({ crew, store, id: 'w', seed: '42', say: (t) => said.push(t) })
  await until('站好', () => host.ready, () => host.tick())
  return { host, said }
}
const lit = (g: Ground) => [...g.chunks.values()].filter((c) => c.light)

test('没有浏览器：区块自己造，人站得住，水会流，牛会走，存下来再打开还在', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mc43-'))
  try {
    const store = new FolderStore(dir)
    const { host, said } = await start(store)
    const { realm, terrain } = host
    const me = realm.leader
    // 没有镜头：只留着人脚下那一圈，不多不少
    await until('脚下 7×7', () => lit(terrain).length >= 49, () => host.tick())
    assert.equal(lit(terrain).length, 49)
    assert.ok(lit(terrain).every((c) => !c.meshes.some(Boolean)))
    for (let i = 0; i < 20; i++) host.tick()
    assert.ok(me.player.onGround)
    const { x, y, z } = me.feet
    const [bx, by, bz] = [Math.floor(x), Math.floor(y), Math.floor(z)]
    terrain.updateBlock(bx + 2, by + 3, bz, parseState('minecraft:water')!)
    terrain.updateBlock(bx - 2, by, bz, parseState('minecraft:gold_block')!)
    const cow = realm.entities.summon('cow', x, y, z - 2)
    host.input('/player 小红 join')
    assert.ok(said.some((t) => t.includes('小红加入了游戏')))
    for (let i = 0; i < 60; i++) host.tick()
    assert.match(fullStateName(terrain.getBlock(bx + 2, by + 2, bz)!), /water/)
    // 旁边倒了水，可能被冲下坡：不管走到哪，得站在地面上
    assert.ok(cow.pos.y >= terrain.topSolidY(Math.floor(cow.pos.x), Math.floor(cow.pos.z))!, `牛在 ${cow.pos.x} ${cow.pos.y} ${cow.pos.z}`)
    await host.stop()

    const again = await start(store)
    assert.equal(fullStateName(again.host.terrain.getBlock(bx - 2, by, bz)!), 'minecraft:gold_block')
    assert.deepEqual(again.host.realm.everyone.map((p) => p.name), ['玩家', '小红'])
    assert.equal((await store.listWorlds()).length, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('人走远了，脚下的区块跟着换；走掉的那边卸了', async () => {
  const { host } = await start()
  const { terrain, realm } = host
  const p = invite(realm, '小明', { x: 300, y: 120, z: 0 }, 'creative')
  await until('小明站好', () => p.spawned, () => host.tick())
  assert.ok(terrain.chunks.has('18,0') && terrain.chunks.has('0,0'))
  p.teleport(-300, 120, 0)
  await until('那边卸了', () => !terrain.chunks.has('18,0') && terrain.chunks.has('-19,0'), () => host.tick())
  assert.ok(terrain.chunks.has('0,0'))
})

test('主人在 node 里、客人也在 node 里：地各造各的，改过的问主人，一格都不差', async () => {
  const { host } = await start()
  await until('脚下 7×7', () => lit(host.terrain).length >= 49, () => host.tick())
  const { x, y, z } = host.realm.leader.feet
  const [bx, by, bz] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  // 进门之前就改过的
  for (let i = 0; i < 6; i++) host.terrain.updateBlock(bx + i, by + 4, bz + 3, parseState('minecraft:glowstone')!)

  const door = new Door(host.realm)
  const line = (): Link => ({ send: () => {}, onMessage: null, onClose: null, close: () => {} })
  const [a, b] = [line(), line()]
  let bytes = 0
  a.send = (m) => ((bytes += m.length), b.onMessage?.(m))
  b.send = (m) => a.onMessage?.(m)
  const ground = new Ground(new Here())
  const realm = new Realm(ground)
  const me = realm.join(new Person(realm))
  door.admit(a)
  const mirror = new Mirror(realm, b, '小红')
  mirror.onOpen = (seed, settings) => ground.init(seed, settings)
  mirror.onEnd = (why) => assert.fail(why)
  const { packs } = await ground.pool.broadcast('init', { seed: '0', settings: '' })
  mirror.knock(packs)
  const both = () => {
    host.tick()
    if (!me.spawned) me.spawned = me.trySpawn()
    else realm.tick()
    ground.update()
  }
  await until('客人那边也有了', () => me.spawned && lit(ground).length >= 49, both)
  // 进门以后再改：倒水、倒岩浆、炸一下
  host.terrain.updateBlock(bx + 3, by + 5, bz, parseState('minecraft:water')!)
  host.terrain.updateBlock(bx - 4, by + 5, bz + 1, parseState('minecraft:lava')!)
  host.realm.entities.primeTnt(bx + 5, by, bz + 5)
  for (let i = 0; i < 160; i++) {
    both()
    await breathe()
  }
  while (realm.tick());
  let cells = 0
  for (const c of lit(ground)) {
    const h = host.terrain.chunks.get(`${c.cx},${c.cz}`)
    if (!h?.light) continue
    cells += c.flat.length
    assert.deepEqual(c.flat, h.flat, `区块 ${c.cx},${c.cz} 的方块`)
    assert.deepEqual(c.light, h.light, `区块 ${c.cx},${c.cz} 的光`)
  }
  assert.ok(cells >= 49 * 98304, `比了 ${cells} 格`)
  assert.equal(realm.leader.player.pos.x, host.realm.everyone[1].player.pos.x)
  assert.ok(bytes > 1000)
})

test('陷阱箱：开着的人越多信号越强；第一个打开、最后一个合上盖子才响（v45）', async () => {
  const { host } = await start()
  const { terrain, realm } = host
  const { x, y, z } = realm.leader.player.pos
  const [bx, by, bz] = [Math.floor(x) + 2, Math.floor(y) + 8, Math.floor(z)]
  const set = (dx: number, dy: number, s: string) => terrain.updateBlock(bx + dx, by + dy, bz, parseState(s)!)
  set(0, -1, 'minecraft:stone')
  set(1, -1, 'minecraft:stone')
  set(0, 0, 'minecraft:trapped_chest[facing=north,type=single]')
  set(1, 0, 'minecraft:redstone_wire')
  const power = () => /power=(\d+)/.exec(fullStateName(terrain.getBlock(bx + 1, by, bz)!))![1]
  const heard: string[] = []
  const old = ears.hear
  ears.hear = (s) => void (/chest/.test(s.id) && heard.push(s.id))
  const [a, b] = [{}, {}]
  const seen = [power()]
  for (const [who, on] of [[a, true], [b, true], [a, false], [b, false], [b, false]] as const) {
    terrain.setOpened(who, on ? [[bx, by, bz]] : [])
    seen.push(power())
  }
  ears.hear = old
  assert.deepEqual(seen, ['0', '1', '2', '1', '0', '0'])
  assert.deepEqual(heard.map((s) => s.split('.').pop()), ['open', 'close'])
  assert.ok(!terrain.isOpened(bx, by, bz))
})
