import { type Dimension, dimensionOf } from '../save/dimension'
import type { Opened, WorldSave } from '../save/WorldSave'
import { belongings, recallPeople, saveAbsent, savePeople } from './puppet'
import type { Realm } from './realm'
import type { WorldInfo } from '../terrain/worker/protocol'

/**
 * 打开、存、换维度（v43 从 game.ts 里搬出来）：把存档里的东西装进世界，把世界收进存档。
 * 浏览器里的游戏和 node 里的（server/host.ts）用的是同一份
 */

/** 把读出来的存档装进世界，再让地形开工 */
export async function openInto(realm: Realm, opened: { world: WorldSave } & Opened): Promise<WorldInfo> {
  const { terrain, crossing, home: me } = realm
  const { meta } = opened.world
  terrain.world = opened.world
  me.restore(meta.player)
  if (meta.vanilla) realm.spawnCenter = { x: meta.vanilla.spawn.x, z: meta.vanilla.spawn.z }
  // v28：原版存档的出生点总在主世界
  crossing.spawnDimension = meta.vanilla ? 'overworld' : dimensionOf(meta.settings)
  crossing.travelers = meta.travelers ?? []
  realm.dragons.load(meta.dragons) // v35
  realm.frames.load(meta.frames) // v36
  terrain.dayTime = meta.dayTime
  terrain.daylightCycle = meta.daylightCycle
  // v10：游戏模式、背包
  if (meta.mode) me.setMode(meta.mode)
  if (meta.inventory) me.inventory.load(meta.inventory)
  realm.difficulty = meta.difficulty ?? 'normal'
  // v20：天气、游戏规则
  terrain.weather.state.load(meta.weather)
  if (meta.rules) {
    terrain.weather.cycle = meta.rules.weatherCycle
    terrain.weather.snowLayers = meta.rules.snowLayers
    terrain.fire.enabled = meta.rules.fireTick
    realm.mobGriefing = meta.rules.mobGriefing ?? true // v27
    realm.doMobSpawning = meta.rules.mobSpawning ?? true // v30
    realm.sleepingPercentage = meta.rules.sleepers ?? 100 // v42
    if (meta.rules.portalDelay) crossing.portalDelay = { ...meta.rules.portalDelay } // v28
  }
  recallPeople(realm, meta.people) // v42
  for (const s of meta.absent ?? []) realm.absent.set(s.name, s) // v43
  // v11：动物
  realm.entities.load(opened.entities, opened.strays, opened.carts)
  // v11：区块第一次生成时按原版放动物（算光照时顺便算）
  terrain.wantsSpawn = realm.entities.wantsSpawn
  terrain.onSpawns = realm.entities.onSpawns
  return terrain.init(meta.seed, opened.world.settings, opened.edits, opened.blockEntities)
}

/** 存一次 */
export function writeOut(realm: Realm): Promise<void> {
  const { terrain, home } = realm
  // v22：还在半空的沙子先落地（它既不在世界里也不存）
  realm.entities.settle()
  return terrain.world!.save(
    terrain.edits,
    {
      // v44：主人一直没进来过（服务器）：上次在哪还在哪；从来没来过就不写
      player: home.spawned ? home.saveState : home.resume ? { ...home.saveState, ...home.resume } : realm.vacant ? null : home.saveState,
      dayTime: terrain.dayTime,
      daylightCycle: terrain.daylightCycle,
      mode: home.mode,
      inventory: belongings(home),
      people: savePeople(realm),
      absent: saveAbsent(realm),
      difficulty: realm.difficulty,
      travelers: realm.crossing.travelers,
      dragons: realm.dragons.toJSON(),
      frames: realm.frames.toJSON(),
      ...realm.weatherSave
    },
    terrain.blockEntities,
    realm.entities
  )
}

/**
 * 去另一个维度（v28，crossing.leave 调的）：同时只开着一个维度，所以先把这边存好、关掉，再打开那边。
 * 这期间 spawned 是 false，什么都不动，也不会自动保存
 */
export async function travel(realm: Realm, to: Dimension, onOpen: (info: WorldInfo) => void = () => {}): Promise<void> {
  const { terrain, crossing } = realm
  const w = terrain.world!
  const from = terrain.dimension
  for (const p of realm.everyone) p.desk.close() // v45：手上拿着的先放回去，再存
  let opened: Opened
  try {
    await writeOut(realm)
    opened = await w.enter(to)
  } catch (e) {
    console.error('换维度失败', e)
    return crossing.stay()
  }
  crossing.swapWorld(from, to)
  realm.entities.load(opened.entities, opened.strays, opened.carts)
  onOpen(await terrain.init(w.meta.seed, w.settings, opened.edits, opened.blockEntities))
  crossing.arrive(await terrain.portals(...crossing.searchAround))
}
