import { type Dimension, dimensionOf } from '../save/dimension'
import type { Opened, WorldSave } from '../save/WorldSave'
import { belongings, place, recallPeople, saveAbsent, savePeople } from './puppet'
import type { Person } from './person'
import { Realm } from './realm'
import type { Worlds } from './worlds'
import type Ground from '../terrain/ground'
import type { PlayerSave } from '../save/store'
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
  me.dimension = opened.world.dimension
  if (meta.vanilla) realm.spawnCenter = { x: meta.vanilla.spawn.x, z: meta.vanilla.spawn.z }
  // v28：原版存档的出生点总在主世界
  crossing.spawnDimension = meta.vanilla ? 'overworld' : dimensionOf(meta.settings)
  crossing.travelers = meta.travelers ?? []
  realm.dragons.load(meta.dragons) // v35
  realm.frames.load(meta.frames) // v36
  realm.worlds.caravans.load(meta.caravan) // v51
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
    realm.doTraderSpawning = meta.rules.traders ?? true // v51
    if (meta.rules.portalDelay) crossing.portalDelay = { ...meta.rules.portalDelay } // v28
  }
  recallPeople(realm, meta.people) // v42
  for (const s of meta.absent ?? []) realm.absent.set(s.name, s) // v43
  // v11：动物
  realm.entities.load(opened.entities, opened.strays, opened.carts)
  // v11：区块第一次生成时按原版放动物（算光照时顺便算）
  terrain.wantsSpawn = realm.entities.wantsSpawn
  terrain.onSpawns = realm.entities.onSpawns
  const info = await terrain.init(meta.seed, opened.world.settings, opened.edits, opened.blockEntities)
  void realm.worlds.scatter() // v47：上次在别的维度的人
  return info
}

/**
 * 再开一个维度，和已经开着的一起走（v47，worlds.opener）。
 * 它的地、生物、龙、展示框从存档里读，人、mod、时间、游戏规则是共用的
 */
export async function openSide(worlds: Worlds, to: Dimension, ground: Ground): Promise<Realm> {
  const [first] = worlds.realms
  const save = first.terrain.world!
  const { world, ...opened } = await save.beside(to)
  const realm = new Realm(ground, worlds)
  realm.leader = first.leader // 还没有人，先借一个
  realm.spawnCenter = { ...first.spawnCenter }
  ground.world = world
  ground.distance = first.terrain.distance
  const { dragons, frames } = worlds.gather()
  realm.dragons.load(dragons)
  realm.frames.load(frames)
  realm.entities.load(opened.entities, opened.strays, opened.carts)
  ground.wantsSpawn = realm.entities.wantsSpawn
  ground.onSpawns = realm.entities.onSpawns
  for (const b of first.terrain.redstone.listening) ground.redstone.listening.add(b)
  await ground.init(world.meta.seed, world.settings, opened.edits, opened.blockEntities)
  realm.entities.orbs = worlds.unstow(realm, to)
  worlds.add(realm)
  return realm
}

/** 存一次：每个开着的维度一起存；存好以后，没有人的关掉 */
export async function writeOut(realm: Realm): Promise<void> {
  const { worlds, home } = realm
  const open = () => worlds.realms.filter((r) => r.terrain.info && r.terrain.world && !r.crossing.travelling)
  const list = realm.crossing.travelling ? [realm] : open()
  const [first, ...rest] = list.map((r) => {
    // v22：还在半空的沙子先落地（它既不在世界里也不存）
    r.entities.settle()
    const { terrain } = r
    return { world: terrain.world!, edits: terrain.edits, blockEntities: terrain.blockEntities, entities: r.entities }
  })
  let idle: Realm[] = []
  await first.world.save(
    first.edits,
    () => {
      idle = worlds.idle
      const { terrain } = realm
      return {
        ...whereabouts(home),
        dayTime: terrain.dayTime,
        daylightCycle: terrain.daylightCycle,
        mode: home.mode,
        inventory: belongings(home),
        people: savePeople(realm),
        absent: saveAbsent(realm),
        difficulty: realm.difficulty,
        travelers: worlds.travelers,
        ...worlds.gather(),
        ...realm.weatherSave
      }
    },
    first.blockEntities,
    first.entities,
    rest
  )
  // 存的这一会儿又有人来了的不关
  for (const r of worlds.idle) if (idle.includes(r)) worlds.close(r)
}

/** 存档的主人在哪 */
function whereabouts(home: Person): { player: PlayerSave | null; dimension: Dimension } {
  const { from } = home.journey
  if (from) return { player: { ...home.saveState, ...place(from.at) }, dimension: from.dimension } // 还在路上：算在门口
  // v44：主人一直没进来过（服务器）：上次在哪还在哪；从来没来过就不写
  const player = home.spawned ? home.saveState : home.resume ? { ...home.saveState, ...home.resume } : home.realm.vacant ? null : home.saveState
  return { player, dimension: home.dimension }
}

/**
 * 整个世界换到另一个维度（v28，worlds.send 调的；这边那边都没有别人的时候）：先把这边存好、关掉，再打开那边。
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
    if (realm.worlds.split) {
      const { dragons, frames } = realm.worlds.gather()
      realm.dragons.load(dragons)
      realm.frames.load(frames)
    }
  } catch (e) {
    console.error('换维度失败', e)
    return crossing.stay()
  }
  crossing.swapWorld(from, to)
  realm.entities.load(opened.entities, opened.strays, opened.carts)
  onOpen(await terrain.init(w.meta.seed, w.settings, opened.edits, opened.blockEntities))
  crossing.arrive(await terrain.portals(...crossing.searchAround()))
}
