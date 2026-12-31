import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { fakeScreen, spy } from './screen'

fakeScreen()
const { open, hold, S } = await import('./realm')
const { looksOf } = await import('../src/net/looks')
const { MOB_KINDS } = await import('../src/entity/types')
const render = await import('../src/entity/render')
const { BoatRenderer, TridentRenderer } = await import('../src/entity/gearRender')
const { CityRenderer } = await import('../src/entity/cityRender')
const { DragonRenderer } = await import('../src/entity/dragon/render')
const { SkullRenderer } = await import('../src/wither/render')
const { PeopleRenderer } = await import('../src/entity/playerRender')
const { ItemRenderer } = await import('../src/items/render')
const { ItemEntity } = await import('../src/items/entities')
const { FallingBlock } = await import('../src/entity/fallingBlock')
const { Arrow } = await import('../src/entity/arrow')
const { Trident } = await import('../src/entity/trident')
const { ThrownItem } = await import('../src/entity/thrown')
const { EnderEye } = await import('../src/entity/enderEye')
const { Minecart } = await import('../src/entity/cart')
const { Boat } = await import('../src/entity/boat')
const { Rocket } = await import('../src/entity/rocket')
const { ItemFrame } = await import('../src/entity/itemFrame')
const { Crystal } = await import('../src/entity/dragon/crystal')
const { Dragon } = await import('../src/entity/dragon/dragon')
const { FishingHook } = await import('../src/entity/fishing')

type Thing = Parameters<typeof looksOf>[0]

/**
 * 画面读了、但是不用发的，和为什么
 */
const KNOWN: Record<string, string> = {
  kind: '是哪种生物写在“是什么”里',
  'body.fixedBody.width': '同下',
  'body.fixedBody.height': '同下',
  'body.fixedBody.eye': '身子多大是按种类、大小、是不是小的算的（Mirror.filled 里 syncBody）',
  'player.fixedBody': '人没有固定的身子，一直是 null',
  'inventory.slots': '别的人只发手里拿的（held、inventory.offhand）',
  'brain.mem': '发的是 brain.dancing、brain.admiring_item',
  'input.sneak': '发的是 sneaking',
  'vitals.fireImmune': '按种类定的',
  riders: '谁坐在上面：照坐着的人和生物自己说的“坐在哪”排（Drive.seats）'
}

const w = open()
const t = Object.assign(Object.create(w.t), w.t, { pack: null, blockMesh: () => new THREE.Mesh(), materials: {} }) as never
const scene = new THREE.Scene()
const light = new Uint8Array(4096)
const camera = new THREE.PerspectiveCamera()
const mobs = new render.MobRenderer(scene, t)
const { me } = w

/** 画两遍，读过的每个字段都得在要发的里面（或者它的上一级整个发） */
function check(thing: Thing, o: object, draw: (o: never) => void): void {
  const seen = new Set<string>()
  for (let i = 0; i < 2; i++) draw(spy(o, seen) as never)
  const sent = looksOf(thing).map((f) => f.name)
  const missing = [...seen].filter((s) => !(s in KNOWN) && !sent.some((n) => s === n || s.startsWith(n + '.')))
  assert.deepEqual(missing, [], `${thing}：画面要看，但是没有发`)
  assert.ok(seen.size > 3, `${thing} 画了没有`)
}

test('每种生物：站着、小的、挨打、死了、着火、有效果，画面读到的都会发', () => {
  for (const kind of MOB_KINDS) {
    const draw = (m: never) => mobs.update([m], 0.5, light)
    const make = (change: (m: never) => void) => {
      const m = w.mob(kind, 5, 5)
      change(m as never)
      check(`mob:${kind}`, m, draw)
    }
    make(() => {})
    make((m: { age: number; syncBody(): void }) => ((m.age = -100), m.syncBody()) as never)
    make((m: { vitals: { hurtTime: number; health: number; fireTicks: number } }) => ((m.vitals.hurtTime = 5), (m.vitals.health = 1), (m.vitals.fireTicks = 50)) as never)
    make((m: { vitals: { dead: boolean }; deathTime: number }) => ((m.vitals.dead = true), (m.deathTime = 5)) as never)
    make((m: { vitals: { effects: Map<string, unknown> } }) => m.vitals.effects.set('invisibility', { amplifier: 0, duration: 99 }) as never)
    // 真的过一会儿：走起来、挥手、膨胀……
    const m = w.mob(kind, 3, 3)
    w.run(30)
    if (!m.removed) check(`mob:${kind}`, m, draw)
    w.realm.entities.mobs = []
  }
})

test('别的东西：掉落物、箭、三叉戟、扔的、矿车、船、烟花、展示框、龙……', () => {
  const at = { x: 1, y: 1, z: 1 }
  const items = new ItemRenderer(scene, t)
  check('drop', new ItemEntity({ item: 'minecraft:stone', count: 2 }, at, { x: 0, y: 0, z: 0 }), (o) => items.update([o], 0.5, light))
  w.realm.entities.dropXp(1, 1, 1, 5)
  const orbs = new render.OrbRenderer(scene, t)
  check('orb', w.realm.entities.orbs[0], (o) => orbs.update([o], 0.5, light))
  w.realm.entities.primeTnt(1, 1, 1)
  const tnts = new render.TntRenderer(scene, t)
  check('tnt', w.realm.entities.tnts[0], (o) => tnts.update([o], 0.5, light))
  const falling = new render.FallingRenderer(scene, t)
  check('falling', new FallingBlock(1, 1, 1, S('sand')), (o) => falling.update([o], 0.5))
  const arrows = new render.ArrowRenderer(scene, t)
  check('arrow', new Arrow(0, 0, 0, null), (o) => arrows.update([o], 0.5, light))
  const tridents = new TridentRenderer(scene, t, mobs)
  check('trident', new Trident({ item: 'minecraft:trident', count: 1 }, 0, 0, 0, null), (o) => tridents.update([o], 0.5, light))
  const thrown = new render.ThrownRenderer(scene, t)
  for (const kind of ['snowball', 'egg', 'ender_pearl', 'fireball', 'dragon_fireball'] as const) check('thrown', new ThrownItem(kind, 1, 1, 1, null, { item: `minecraft:${kind}`, count: 1 }), (o) => thrown.update([o], 0.5, light))
  check('eye', new EnderEye(1, 1, 1, { item: 'minecraft:ender_eye', count: 1 } as never), (o) => thrown.update([o], 0.5, light))
  const skulls = new SkullRenderer(scene, mobs)
  check('thrown', new ThrownItem('wither_skull', 1, 1, 1, null), (o) => skulls.update([o], 0.5, light))
  const city = new CityRenderer(scene, t, mobs)
  check('bullet', new ThrownItem('shulker_bullet', 1, 1, 1, null), (o) => city.update([], [o], [], 0.5, 1, light))
  check('rocket', new Rocket(at, 20), (o) => city.update([], [], [o], 0.5, 1, light))
  const frame = new ItemFrame(1, 1, 1, 2)
  frame.item = { item: 'minecraft:stone', count: 1 }
  check('frame', frame, (o) => city.update([o], [], [], 0.5, 1, light))
  const carts = new render.CartRenderer(scene, t, mobs)
  for (const kind of ['minecart', 'chest_minecart', 'furnace_minecart', 'tnt_minecart', 'hopper_minecart'] as const) {
    const c = new Minecart(kind, 1, 1, 1)
    c.hurtTime = 3
    c.fuse = 5
    check('cart', c, (o) => carts.update([o], 0.5, light))
  }
  const boats = new BoatRenderer(scene, t, mobs)
  for (const kind of ['oak_boat', 'oak_chest_boat', 'bamboo_raft']) check('boat', new Boat(kind, 1, 1, 1), (o) => boats.update([o], 0.5, light))
  const dragons = new DragonRenderer(scene, t, mobs)
  const podium = () => ({ x: 0, y: 0, z: 0 })
  check('crystal', new Crystal(1, 1, 1, { beam: { x: 0, y: 1, z: 0 } }), (o) => dragons.update([], [o], 0.5, light, podium))
  check('dragon', new Dragon(1, 1, 1), (o) => dragons.update([o], [], 0.5, light, podium))
  const hook = new render.HookRenderer(scene, t)
  check('hook', new FishingHook(at, { x: 0, y: 0, z: 0 }, me as never), (o) => hook.update(o, 0.5, camera, light))
})

test('别的人：站着、蹲着、睡着、拉弓、死了', () => {
  const people = new PeopleRenderer(scene, t, mobs)
  const p = w.call('小红', 2, 2)
  const draw = (o: never) => people.update({ people: [o], everyone: [o], living: [o], leader: me } as never, true, camera, 0.5, light)
  check('person', p, draw)
  hold(p, 'bow')
  p.inventory.slots[1] = { item: 'minecraft:arrow', count: 9 }
  p.inventory.armor[2] = { item: 'minecraft:iron_chestplate', count: 1 }
  p.input.use = true
  p.rightTap()
  w.run(5)
  check('person', p, draw)
  p.input.sneak = true
  w.run(3)
  check('person', p, draw)
  p.bed.sleeping = { head: [2, 0, 2], facing: 'north' }
  check('person', p, draw)
  p.bed.sleeping = null
  p.vitals.dead = true
  check('person', p, draw)
})
