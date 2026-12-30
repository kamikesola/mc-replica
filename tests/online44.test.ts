import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Person, still } from '../src/control/person'
import { Realm } from '../src/control/realm'
import type { Link } from '../src/net/messages'
import { Mirror } from '../src/net/mirror'
import { cut, Joiner } from '../src/net/pieces'
import { pack, unpack } from '../src/net/rtc'
import { call } from '../src/net/socket'
import { MemoryStore } from '../src/save/store'
import { packsOnDisk } from '../src/server/files'
import { Host } from '../src/server/host'
import { fileOf, openSite } from '../src/server/site'
import Ground from '../src/terrain/ground'
import { answer } from '../src/terrain/worker/handlers'
import { HandCrew } from '../src/terrain/worker/crew'
import type { ResponseMessage } from '../src/terrain/worker/protocol'
import { Worldgen } from '../src/terrain/worldgen'
import { steady } from './steady'

steady()

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const near = async <V>(what: string, get: () => V | null | undefined | false, ms = 60000): Promise<V> => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(5)) {
    const v = get()
    if (v) return v
  }
  throw new Error(`等不到：${what}`)
}

test('切成块再拼回来一样；一直说后面还有的不要', () => {
  for (const n of [0, 1, 9, 10, 11, 100]) {
    const whole = Uint8Array.from({ length: n }, (_, i) => i)
    const pieces = [...cut(whole, 10)]
    assert.equal(pieces.length, Math.max(1, Math.ceil(n / 10)))
    const j = new Joiner(1000)
    const out = pieces.map((p) => j.add(p))
    assert.ok(out.slice(0, -1).every((o) => o === null))
    assert.deepEqual(out.at(-1), whole)
    // 拼完一条接着拼下一条
    assert.deepEqual(j.add(Uint8Array.from([0, 7])), Uint8Array.from([7]))
  }
  const j = new Joiner(20)
  j.add(Uint8Array.from([1, ...Array(15).fill(0)]))
  assert.throws(() => j.add(Uint8Array.from([1, ...Array(15).fill(0)])), /太长/)
  assert.throws(() => new Joiner(9).add(new Uint8Array(0)))
})

test('邀请码：复制的时候多了空格、换行、别的字也认得；贴错了说得出哪错', async () => {
  const sdp = 'v=0\r\no=- 46117317 2 IN IP4 127.0.0.1\r\ns=-\r\na=candidate:1 1 udp 2122260223 192.168.1.5 54321 typ host\r\n'.repeat(3)
  const code = await pack('o', sdp)
  assert.match(code, /^mc44o\.[\w-]+$/)
  assert.equal(await unpack('o', code), sdp)
  assert.equal(await unpack('o', `给你：\n${code.slice(0, 30)}\n ${code.slice(30)} 。`), sdp)
  await assert.rejects(unpack('a', code), /这是邀请码，这里要的是回信/)
  await assert.rejects(unpack('o', '你好'), /这不是邀请码/)
  await assert.rejects(unpack('o', code.slice(0, 60)), /不完整/)
})

test('网址里的路径跑不到外面去', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mc44-'))
  try {
    mkdirSync(join(dir, 'dist/assets'), { recursive: true })
    writeFileSync(join(dir, 'dist/index.html'), 'x')
    writeFileSync(join(dir, 'dist/assets/a.js'), 'x')
    writeFileSync(join(dir, 'secret'), 'x')
    const d = join(dir, 'dist')
    assert.equal(fileOf(d, '/?server'), join(d, 'index.html'))
    assert.equal(fileOf(d, '/assets/a.js?1'), join(d, 'assets/a.js'))
    for (const bad of ['/../secret', '/%2e%2e/secret', '/assets/../../secret', '/..%2fsecret', '//../secret', '/assets', '/nope', '/%', '/a%00']) assert.equal(fileOf(d, bad), null, bad)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('发网页：有的给，没有的说没有，打开根目录就是来做客；没打包过说得出怎么办', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mc44-'))
  mkdirSync(join(dir, 'assets'))
  writeFileSync(join(dir, 'index.html'), '<h1>你好</h1>')
  writeFileSync(join(dir, 'assets/a.js'), 'let a = 1')
  const site = await openSite({ port: 0, host: '127.0.0.1', dist: dir, admit: () => {} })
  const bare = await openSite({ port: 0, host: '127.0.0.1', dist: join(dir, '没有'), admit: () => {} })
  const at = (s: typeof site, path: string, o: RequestInit = {}) => fetch(`http://127.0.0.1:${(s.address() as { port: number }).port}${path}`, { redirect: 'manual', ...o })
  try {
    const home = await at(site, '/')
    assert.equal(home.status, 302)
    assert.equal(home.headers.get('location'), '/?server')
    const page = await at(site, '/?server')
    assert.equal(page.status, 200)
    assert.match(page.headers.get('content-type')!, /html/)
    assert.equal(page.headers.get('cache-control'), 'no-cache')
    assert.equal(await page.text(), '<h1>你好</h1>')
    const js = await at(site, '/assets/a.js')
    assert.match(js.headers.get('content-type')!, /javascript/)
    assert.match(js.headers.get('cache-control')!, /immutable/)
    assert.equal(await js.text(), 'let a = 1')
    assert.equal(await (await at(site, '/assets/a.js', { method: 'HEAD' })).text(), '')
    assert.equal((await at(site, '/nope.js')).status, 404)
    assert.equal((await at(site, '/', { method: 'POST' })).status, 405)
    const none = await at(bare, '/?server')
    assert.equal(none.status, 404)
    assert.match(await none.text(), /build:public/)
  } finally {
    for (const s of [site, bare]) s.closeAllConnections(), s.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

/** 一个只管线的服务器 */
async function lines() {
  const got: Link[] = []
  const site = await openSite({ port: 0, host: '127.0.0.1', dist: '/没有', admit: (l) => got.push(l) })
  const port = (site.address() as { port: number }).port
  const close = () => new Promise((r) => (site.closeAllConnections(), site.close(r)))
  return { got, port, url: `ws://127.0.0.1:${port}/`, close }
}

test('WebSocket：长的短的都一个字节不差，顺序不乱；一边挂断另一边知道', async () => {
  const s = await lines()
  const a = await call(s.url)
  const b = await near('线', () => s.got[0])
  const sizes = [0, 1, 125, 126, 127, 65535, 65536, 200000]
  const make = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + n) & 255)
  for (const [x, y] of [[a, b], [b, a]]) {
    const back: Uint8Array[] = []
    y.onMessage = (m) => void back.push(m)
    for (const n of sizes) x.send(make(n))
    await near('都到了', () => back.length === sizes.length)
    sizes.forEach((n, i) => assert.deepEqual(back[i], make(n), `${n} 个字节`))
  }
  let told = 0
  a.onClose = () => told++
  b.close()
  await near('知道断了', () => told)
  a.close()
  const c = await call(s.url)
  const d = await near('第二条', () => s.got[1])
  d.onClose = () => (told += 10)
  c.close()
  await near('主人也知道', () => told > 5)
  await sleep(20)
  assert.equal(told, 11, '只说一次')
  await s.close()
})

test('不守规矩的线：直接断，别的人没事', async () => {
  const s = await lines()
  const raw = async (first: string, then: number[] = []): Promise<string> => {
    const c = connect(s.port, '127.0.0.1')
    let out = ''
    c.on('data', (d) => (out += d.toString('latin1')))
    c.on('error', () => {})
    c.write(first)
    await sleep(50)
    if (then.length) c.write(Buffer.from(then))
    await near('断了', () => c.destroyed || c.readableEnded, 5000)
    c.destroy()
    return out
  }
  const hello = 'GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n'
  // RFC 里的例子
  assert.match(await raw(hello, [0x88, 0x80, 0, 0, 0, 0]), /s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=/)
  assert.match(await raw(hello.replace('13', '8')), /400/)
  assert.match(await raw(hello.replace('dGhlIHNhbXBsZSBub25jZQ==', 'abc')), /400/)
  await raw(hello, [0x82, 0x01, 5]) // 没有打乱
  await raw(hello, [0x82, 0xff, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]) // 说自己有一万亿字节
  await raw(hello, [0x80, 0x81, 0, 0, 0, 0, 5]) // 接着上一帧，可是没有上一帧
  await raw(hello, [0x81, 0x81, 0, 0, 0, 0, 65]) // 发的是字
  await raw(hello, [0xf2, 0x81, 0, 0, 0, 0, 65]) // 没商量过的扩展
  // 分成两帧、中间夹着一句“还在吗”
  const c = connect(s.port, '127.0.0.1')
  let back = Buffer.alloc(0)
  c.on('data', (d) => (back = Buffer.concat([back, d])))
  const before = s.got.length
  c.write(hello)
  const link = await near('线', () => s.got[before])
  const got: Uint8Array[] = []
  link.onMessage = (m) => void got.push(m)
  c.write(Buffer.from([0x02, 0x82, 1, 2, 3, 4, 1 ^ 1, 2 ^ 2, 0x89, 0x81, 0, 0, 0, 0, 9, 0x80]))
  await sleep(20)
  c.write(Buffer.from([0x81, 0, 0, 0, 0, 3]))
  await near('拼好了', () => got.length)
  assert.deepEqual(got[0], Uint8Array.from([1 ^ 1 ^ 1, 2 ^ 2 ^ 2, 3]))
  assert.deepEqual([...back.subarray(-3)], [0x8a, 1, 9])
  c.destroy()
  await s.close()
})

/** 不开线程，就在这里算；只用仓库自带的简化地形 */
class Here extends HandCrew {
  constructor() {
    super()
    const ready = Promise.resolve(new Worldgen(packsOnDisk([], true)))
    this.add({ post: (msg) => void answer(ready, structuredClone(msg)).then(([r]) => setImmediate(() => this.done(r as ResponseMessage))) })
  }
}
const crews: Here[] = []
const crew = (i: number) => (crews[i] ??= new Here())

/** 从网上来一个客人：真的 WebSocket，真的自己造地 */
async function guest(url: string, name: string, i: number, key?: string) {
  const ground = new Ground(crew(i))
  const realm = new Realm(ground)
  const me = realm.join(new Person(realm))
  const mirror = new Mirror(realm, await call(url), name)
  let ended = ''
  const moved: boolean[] = []
  mirror.onOpen = (seed, settings) => ground.init(seed, settings)
  mirror.onEnd = (why) => (ended = why)
  mirror.onPaused = (p, you) => p && moved.push(you)
  const { packs } = await ground.pool.broadcast('init', { seed: '0', settings: '' })
  mirror.knock(packs, key)
  const timer = setInterval(() => {
    if (!me.spawned) me.spawned = me.trySpawn()
    else while (realm.tick());
    ground.update()
  }, 50)
  return {
    me, realm, ground, mirror, moved,
    ended: () => ended,
    stop() {
      clearInterval(timer)
      mirror.leave()
    }
  }
}

test('开服务器：主人不在里面，谁先来谁带头；都走了世界停着，再来东西还在', async () => {
  const said: string[] = []
  const store = new MemoryStore()
  const host = await Host.open({ crew: crew(0), store, id: 'w', seed: '42', say: (t) => said.push(t), guests: { key: '芝麻', most: 2, mode: 'survival' } })
  const site = await openSite({ port: 0, host: '127.0.0.1', dist: '/没有', admit: (l) => host.door!.admit(l) })
  const url = `ws://127.0.0.1:${(site.address() as { port: number }).port}/`
  host.start()
  const { realm, terrain } = host
  const open: Awaited<ReturnType<typeof guest>>[] = []
  const come = async (name: string, i: number, key = '芝麻') => {
    const g = await guest(url, name, i, key)
    open.push(g)
    return g
  }
  try {
    assert.ok(host.ready)
    const tick = terrain.gameTick
    await sleep(200)
    assert.equal(terrain.gameTick, tick, '没有人，停着')

    const bad = await come('小黑', 2, '开门')
    await near('不让进', () => bad.ended())
    assert.match(bad.ended(), /密码不对/)
    assert.equal(realm.everyone.length, 1)

    const a = await come('小红', 1)
    await near('小红站好', () => a.me.spawned && a.me.player.pos.y > 0 && !realm.empty && realm.leader.spawned)
    assert.equal(realm.leader.name, '小红')
    assert.equal(a.me.mode, 'survival')
    // 里面只有她：存档的主人不站在那
    assert.deepEqual(realm.people.map((p) => p.name), ['小红'])
    await near('走起来了', () => terrain.gameTick > tick + 20)
    assert.ok(!realm.home.spawned)
    assert.deepEqual(a.realm.everyone.map((p) => p.name), ['小红'])
    a.me.input = { ...still(), forward: 1 }
    const z = a.me.player.pos.z
    await near('走了两格', () => Math.abs(a.me.player.pos.z - z) > 2)
    a.me.input = still()

    const b = await come('小明', 2)
    await near('小明站好', () => b.me.spawned && b.realm.everyone.length === 2)
    const c = await come('小刚', 3)
    await near('满了', () => c.ended())
    assert.match(c.ended(), /满了/)

    // 带头的走了，换小明
    realm.leader.inventory.slots[5] = { item: 'minecraft:diamond', count: 7 }
    await near('她也看见了', () => a.me.inventory.slots[5]?.count === 7)
    const at = { ...realm.leader.player.pos }
    a.stop()
    await near('换人带头', () => realm.leader.name === '小明')
    await near('小明看见她走了', () => b.realm.everyone.length === 1)
    const going = terrain.gameTick
    await near('世界还在走', () => terrain.gameTick > going + 5)

    // 小明带着世界去了下界，再走：世界自己回来等人
    realm.crossing.changeDimension('nether')
    await near('到了下界', () => terrain.dimension === 'nether' && realm.leader.spawned)
    assert.deepEqual(b.moved, [true], '知道是自己在换维度')
    await near('小明那边也是下界', () => b.ground.dimension === 'nether' && b.me.spawned)
    b.stop()
    await near('停了', () => realm.empty)
    await near('回主世界', () => terrain.dimension === 'overworld' && !realm.crossing.travelling && terrain.info)

    await host.save()
    assert.deepEqual((await store.getWorld('w'))!.absent!.map((s) => s.name).sort(), ['小明', '小红'])
    assert.equal((await store.getWorld('w'))!.player, null)
    const again = await come('小红', 1)
    await near('回来了', () => again.me.spawned && again.me.inventory.slots[5])
    assert.equal(again.me.inventory.slots[5]!.count, 7)
    assert.ok(Math.hypot(again.me.player.pos.x - at.x, again.me.player.pos.z - at.z) < 1)

    await host.stop()
    await near('知道关了', () => again.ended())
    assert.match(again.ended(), /服务器关了/)
  } finally {
    for (const g of open) g.stop()
    await host.stop()
    site.closeAllConnections()
    site.close()
  }
})
