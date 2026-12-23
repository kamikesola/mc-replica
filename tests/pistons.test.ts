/**
 * v24：活塞。2 tick 推出去、粘液块和蜂蜜块、短脉冲、推实体。
 *
 * 和原版服务端对照（tests/fixtures/pistons24.json，tools/vanilla/make-piston-fixture.py 导出）：
 *   每一个方块状态：推不推得动、推不推得碎、从侧面粘不粘得走
 *   388 个场景：六个朝向、135 种方块、随机搭的粘液块结构和机器、飞行器、站在旁边的牛和 TNT，
 *   每一 tick 每一格变成什么、实体在哪都一样
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { EMPTY } from '../src/control/physics'
import { collisionBoxes } from '../src/control/shapes'
import { pushBody, type Mover, type MoverWorld } from '../src/entity/move'
import { PrimedTnt, TNT_SIZE } from '../src/entity/tnt'
import type { BlockEntity } from '../src/items/containers'
import { BlockEntities, blockEntityFromNbt } from '../src/terrain/blockEntities'
import { createMoving, isPushable, withMoving, type Moving } from '../src/terrain/piston'
import { Dir } from '../src/terrain/placement'
import { AIR, Bench, eachState, nums, replay, S, stateName, type Row, type Scenes } from './circuitBench'
import { repoPath } from './loadDatapack'

const F = JSON.parse(readFileSync(repoPath('tests/fixtures/pistons24.json'), 'utf8')) as Scenes & { push: Row[] }

/** 一 tick：计划刻、方块事件，再让正在动的方块走一步 */
function step(b: Bench): void {
  b.time++
  b.rs.tick()
  for (const [k, m] of [...b.rs.movings]) b.rs.tickMoving(...(nums(k) as [number, number, number]), m)
}

const COW = { width: Math.fround(0.9), height: Math.fround(1.4) }
function withBodies(b: Bench): void {
  const w: MoverWorld = {
    shape: withMoving((x, y, z) => (b.get(x, y, z) ? collisionBoxes(b.get(x, y, z)) : EMPTY), (x, y, z) => b.rs.moving(x, y, z)),
    block: (x, y, z) => b.get(x, y, z)
  }
  b.makeBody = (kind, [x, y, z]) => {
    if (kind === 'tnt') {
      const t = new PrimedTnt(x, y, z, 80, { x: 0, y: 0, z: 0 })
      return Object.assign(pushBody(t, t, TNT_SIZE, w), { tick: () => t.tick(w) })
    }
    const cow: Mover = { pos: { x, y, z }, velocity: { x: 0, y: 0, z: 0 }, onGround: false }
    return pushBody(cow, cow, COW, w, Math.fround(0.6))
  }
}

test('原版对照：每个状态推不推得动', () => {
  const bad: string[] = []
  const w = { get: () => 0 }
  const n = eachState(F.push, (s, want, label) => {
    const got = [[true, Dir.east], [false, Dir.east], [false, Dir.up]].map(([d, along]) => (isPushable(w, 0, s, Dir.east, d as boolean, along as Dir) ? 1 : 0)).join('')
    if (got !== want.slice(0, 3)) bad.push(`${label}：我们 ${got}，原版 ${want}`)
  })
  assert.deepEqual(bad.slice(0, 25), [], `${bad.length} 个不一样`)
  assert.ok(n > 27000)
})

test('推碎的东西掉在哪：门、床只掉一个，活塞头挖掉底座跟着掉，火把跟着脚下的方块掉', () => {
  const run = (blocks: [number, number, number, string][], act?: (b: Bench) => void) => {
    const b = new Bench()
    for (const [x, y, z, s] of blocks) b.act('raw', [x, y, z], [s]) // 门、床一次摆好两半
    b.act('set', [-1, 1, 0], ['redstone_block'])
    for (let i = 0; i < 4; i++) step(b)
    act?.(b)
    return b.dropped.map((s) => s.replace(/\[.*/, ''))
  }
  const base: [number, number, number, string] = [0, 1, 0, 'piston[facing=east]']
  assert.deepEqual(run([base, [1, 0, 0, 'stone'], [1, 1, 0, 'oak_door[half=lower]'], [1, 2, 0, 'oak_door[half=upper]']]), ['oak_door'])
  assert.deepEqual(run([base, [1, 1, 0, 'white_bed[facing=east,part=foot]'], [2, 1, 0, 'white_bed[facing=east,part=head]']]), ['white_bed'])
  assert.deepEqual(run([base, [1, 1, 0, 'dirt'], [1, 2, 0, 'torch']]), ['torch'])
  assert.deepEqual(run([base], (b) => b.update(1, 1, 0, AIR)), ['piston'])
  assert.deepEqual(run([base], (b) => b.update(0, 1, 0, AIR)), [])
})

test('推到一半存档：读回来接着走完；原版存档里的也认得', () => {
  const store = new BlockEntities(() => -64)
  const b = new Bench()
  b.act('set', [0, 1, 0], ['sticky_piston[facing=east]'])
  b.act('set', [1, 1, 0], ['oak_log[axis=x]'])
  b.act('set', [-1, 1, 0], ['redstone_block'])
  step(b)
  for (const [k, m] of b.rs.movings) store.put(...(nums(k) as [number, number, number]), m)
  const saved = JSON.parse(JSON.stringify(store.save('0,0'))) as [number, BlockEntity][]
  assert.equal(saved.length, 2)
  for (const [, m] of saved) (m as Moving).state = -1 // 编号换了也没关系，按名字找
  const again = new BlockEntities(() => -64)
  again.load('0,0', saved)
  const m = again.get(2, 1, 0) as Moving
  assert.equal(m.state, S('oak_log[axis=x]'))
  assert.equal(m.progress, 0.5)
  b.rs.movings.set('2,1,0', m)
  step(b)
  step(b)
  assert.equal(stateName(b.get(2, 1, 0)), 'oak_log[axis=x]')
  const nbt = blockEntityFromNbt({ id: 'minecraft:piston', x: 5, y: 70, z: -3, facing: 5, extending: 1, source: 0, progress: 0.5, blockState: { Name: 'minecraft:stone' } } as never)!
  assert.deepEqual(nbt.slice(0, 3), [5, 70, -3])
  assert.deepEqual({ ...(nbt[3] as Moving), ticked: 0 }, { ...createMoving(S('stone'), Dir.east, true, false), progress: 0.5, last: 0.5, ticked: 0 })
})

test('世界的上下边界推不出去；mod 能拦下活塞', () => {
  assert.equal(isPushable({ get: () => 0, minY: 0, height: 10 }, 9, S('stone'), Dir.up, false, Dir.up), false)
  assert.equal(isPushable({ get: () => 0, minY: 0, height: 10 }, 0, S('stone'), Dir.down, false, Dir.down), false)
  assert.equal(isPushable({ get: () => 0, minY: 0, height: 10 }, 8, S('stone'), Dir.up, false, Dir.up), true)
  const seen: string[] = []
  const b = new Bench()
  b.beforePiston = (x, y, z, facing, extending, cells) => {
    seen.push(`${x},${y},${z} ${facing} ${extending} ${cells.length}`)
    return false
  }
  b.act('set', [0, 1, 0], ['piston[facing=east]'])
  b.act('set', [1, 1, 0], ['stone'])
  b.act('set', [-1, 1, 0], ['redstone_block'])
  for (let i = 0; i < 3; i++) step(b)
  assert.deepEqual(seen, ['0,1,0 5 true 1'])
  assert.equal(stateName(b.get(1, 1, 0)), 'stone')
})

test('原版对照：每个场景，每一 tick 每一格、每个实体', () => {
  const { bad, ticks } = replay(F, withBodies, process.env.ONLY ? new RegExp(process.env.ONLY) : undefined)
  assert.deepEqual(bad.slice(0, 60), [], `${bad.length} 个场景不一样`)
  if (!process.env.ONLY) assert.ok(ticks > 9000, `${ticks}`)
})
