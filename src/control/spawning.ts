import { createMob } from '../entity/bestiary'
import { BlockType, NAME_BY_STATE } from '../terrain/blocks'
import { lootTables } from '../items/lootLoader'
import type { ChestEntity, SpawnerEntity } from '../items/containers'
import { naturalSize, Slime } from '../entity/slime'
import { spawnerActive, spawnerTick } from '../entity/spawner'
import { FastLegacyRandom } from '../terrain/worldgen/random/FastLegacyRandom'
import { inFortress } from '../terrain/worldgen/structure/structures'
import type { Result } from '../terrain/worker/protocol'
import { isMobKind, isMonsterKind } from '../entity/types'
import type { NaturalWorld, SpawnCost } from '../entity/natural'
import { type CreatureSpawner, validSpawnOn } from '../entity/spawn'
import { moonPhase } from '../sky/formulas'
import { PORTAL_COOLDOWN, portalSpawn } from '../terrain/portal'
import type { Realm } from './realm'

/** 怪从哪来（v42 从 Control 里搬出来）：自己刷的、刷怪笼、刷怪蛋、传送门里走出来的、虫蛀石头里钻出来的；还有战利品箱。规则在 entity/natural.ts、spawner.ts */
export class Spawning {
  constructor(private readonly realm: Realm) {}


  /** v30：主世界的传送门里走出一只僵尸猪灵 */
  portalMob(x: number, y: number, z: number, r: { nextInt(n: number): number }): void {
    if (this.realm.terrain.dimension !== 'overworld' || !this.realm.doMobSpawning) return
    const difficulty = ['peaceful', 'easy', 'normal', 'hard'].indexOf(this.realm.difficulty)
    const at = portalSpawn(this.realm.terrain.portalWorld, x, y, z, difficulty, (n) => r.nextInt(n), (s) => validSpawnOn(s, 'zombified_piglin'))
    if (!at) return
    const [px, py, pz] = [at[0] + 0.5, at[1], at[2] + 0.5]
    if (this.realm.scripts?.listens('spawn') && this.realm.scripts.emit('spawn', { entity: 'minecraft:zombified_piglin', x: px, y: py, z: pz, spawner: null }).cancelled) return
    const m = this.realm.entities.summon('zombified_piglin', px, py, pz, Math.random() * 360)
    if (Math.random() < 0.05) {
      m.age = -1
      m.syncBody()
    }
    this.realm.entities.touch(m)
    this.realm.crossing.timerOf(m).cooldown = PORTAL_COOLDOWN.other // 不会马上又走回去
  }

  /** 虫蛀的石头碎了：钻出来一只蠹虫（原版 InfestedBlock.spawnAfterBreak） */
  hatch(x: number, y: number, z: number): void {
    if (this.realm.difficulty === 'peaceful') return
    this.realm.entities.mobs.push(createMob('silverfish', x + 0.5, y, z + 0.5))
    for (let i = 0; i < 6; i++) this.realm.fx.onPuff?.(x + Math.random(), y + Math.random() * 0.5, z + Math.random(), 'smoke')
  }

  eggCage(item: string, x: number, y: number, z: number): boolean {
    const kind = /^minecraft:(\w+)_spawn_egg$/.exec(item)?.[1]
    return !!kind && isMobKind(kind) && this.setCage(x, y, z, kind)
  }

  /** 刷怪笼改成刷这一种；那里不是刷怪笼返回 false */
  setCage(x: number, y: number, z: number, kind: string): boolean {
    const s = this.realm.terrain.getBlock(x, y, z)
    if (s === null || NAME_BY_STATE[s] !== 'minecraft:spawner') return false
    const be = this.realm.terrain.blockEntities.getOrCreate(x, y, z, 'minecraft:spawner')
    if (be?.kind !== 'spawner') return false
    be.mob = `minecraft:${kind}`
    this.realm.terrain.blockEntityChanged(x, y, z)
    return true
  }

  /** 刷怪蛋（v22）：放在 (x, y, z) 这一格；只认得做了的那几种生物 */
  useSpawnEgg(item: string, x: number, y: number, z: number): boolean {
    const kind = /^minecraft:(\w+)_spawn_egg$/.exec(item)?.[1]
    if (!kind || !isMobKind(kind)) return false
    if (isMonsterKind(kind) && this.realm.difficulty === 'peaceful' && kind !== 'piglin' && kind !== 'hoglin') return true
    this.realm.entities.summon(kind, x + 0.5, y, z + 0.5, Math.random() * 360)
    return true
  }

  // ---------------------------------------------------------------- 刷怪笼、战利品箱（v29）

  /** 刷怪笼的一个 tick：玩家在 16 格以内才冒火、才刷 */
  cage(x: number, y: number, z: number, be: SpawnerEntity): void {
    // v42：谁在旁边都行
    const near = this.realm.living.map(({ player: p }) => ({ ...p.pos, width: p.body.width, height: p.body.height })).find((p) => spawnerActive(p, x, y, z))
    if (!near) return
    const spark = (r: number) => {
      const at = () => 0.5 + (Math.random() - 0.5) * r
      const [a, b, c] = [x + at(), y + at(), z + at()]
      this.realm.fx.onPuff?.(a, b, c, 'smoke')
      this.realm.fx.onPuff?.(a, b, c, 'flame')
    }
    // 原版每 tick 各冒一个；我们的粒子大一点，隔几 tick 冒一次
    if (this.realm.terrain.gameTick % 4 === 0) spark(1)
    if (!this.realm.terrain.getChunk(x, z)?.light) return
    const out = spawnerTick(
      {
        hostile: this.realm.hostileWorld(this.realm.leader),
        difficulty: this.realm.difficulty,
        state: (a, b, c) => this.realm.terrain.getBlock(a, b, c) ?? BlockType.air,
        player: near,
        mobs: this.realm.entities.mobs,
        random: Math.random,
        finish: (m) => {
          if (m instanceof Slime) m.setSize(naturalSize(Math.random))
          if ((m.kind === 'zombie' || m.kind === 'zombified_piglin') && Math.random() < 0.05) {
            m.age = -1
            m.syncBody()
          }
        },
        allow: (m) => !this.realm.scripts?.listens('spawn') || !this.realm.scripts.emit('spawn', { entity: `minecraft:${m.kind}`, x: m.pos.x, y: m.pos.y, z: m.pos.z, spawner: { x, y, z } }).cancelled
      },
      x,
      y,
      z,
      be
    )
    if (out.length) for (let i = 0; i < 12; i++) spark(2)
    for (const m of out) {
      this.realm.entities.touch(m)
      for (let i = 0; i < 6; i++) this.realm.fx.onPuff?.(m.pos.x + (Math.random() - 0.5) * 0.8, m.pos.y + Math.random() * 1.6, m.pos.z + (Math.random() - 0.5) * 0.8, 'smoke')
    }
  }

  /** 第一次有人碰到的战利品箱：按种子把东西摇出来（原版 RandomizableContainer.unpackLootTable） */
  unpackLoot(be: ChestEntity): void {
    const { table, seed } = be.loot!
    const n = BigInt(seed)
    const items = lootTables.chest(table, new FastLegacyRandom(n === 0n ? BigInt(Math.floor(Math.random() * 2 ** 48)) : n), be.items.length)
    delete be.loot
    if (items) items.forEach((st, i) => (be.items[i] ??= st))
  }

  /** 刷怪看到的世界（还没出生、没有地形信息时不刷） */
  naturalWorld(): NaturalWorld | null {
    const info = this.realm.terrain.info
    if (!this.realm.leader.spawned || !info || !this.realm.doMobSpawning) return null
    const terrain = this.realm.terrain
    return {
      hostile: this.realm.hostileWorld(this.realm.leader),
      difficulty: this.realm.difficulty,
      minY: info.minY,
      state: (x, y, z) => terrain.getBlock(x, y, z) ?? BlockType.air,
      surface: (x, z) => terrain.topNonAirY(x, z),
      slimy: (x, y, z) => this.spawnersAt(x, y, z)?.slimy ?? false,
      cost: (x, y, z, type) => this.spawnersAt(x, y, z)?.costs?.[`minecraft:${type}`],
      seed: BigInt(info.seed),
      moonPhase: moonPhase(terrain.dayTime),
      allow: (m) => !this.realm.scripts?.listens('spawn') || !this.realm.scripts.emit('spawn', { entity: `minecraft:${m.kind}`, x: m.pos.x, y: m.pos.y, z: m.pos.z, spawner: null }).cancelled,
      monsters: (x, y, z) => this.monsterSpawners(x, y, z),
      chunks: () => {
        const out: [number, number][] = []
        for (const c of terrain.chunks.values()) if (c.light) out.push([c.cx, c.cz])
        return out
      },
      players: this.realm.living.map((p) => ({ ...p.player.pos })),
      spawn: this.realm.spawnCenter,
      seaLevel: terrain.info?.seaLevel,
      lavaSea: terrain.dimension === 'nether',
      mobs: this.realm.entities.mobs,
      random: Math.random
    }
  }

  /** 每个区块里每个 4×4×4 小格会刷哪些怪物（Worker 算，第一次问的时候还没有，返回 null） */
  private spawners = new Map<string, Result<'monsterSpawners'> | null>()
  monsterSpawners(x: number, y: number, z: number): CreatureSpawner[] | null {
    return this.spawnersAt(x, y, z)?.list ?? null
  }
  spawnersAt(x: number, y: number, z: number): { list: CreatureSpawner[]; slimy: boolean; costs?: Record<string, SpawnCost> } | null {
    const cx = Math.floor(x / 16)
    const cz = Math.floor(z / 16)
    const key = `${cx},${cz}`
    const v = this.spawners.get(key)
    if (v === undefined) {
      this.spawners.set(key, null)
      if (this.spawners.size > 4096) this.spawners.clear()
      this.realm.terrain.pool.call('monsterSpawners', { cx, cz }).then((r) => this.spawners.set(key, r), () => this.spawners.delete(key))
      return null
    }
    if (!v) return null
    const qy = (y - (this.realm.terrain.info?.minY ?? -64)) >> 2
    const i = v.cells[(qy * 4 + ((z & 15) >> 2)) * 4 + ((x & 15) >> 2)]
    // v29：要塞里、要塞的下界砖上面，刷的是要塞的怪
    const f = v.fortress
    if (f && inFortress(f, x, y, z, NAME_BY_STATE[this.realm.terrain.getBlock(x, y - 1, z) ?? 0] === 'minecraft:nether_bricks')) return { list: f.monsters, slimy: false, costs: v.costs[i] }
    return v.lists[i] ? { list: v.lists[i], slimy: v.slimy[i], costs: v.costs[i] } : null
  }

  /** 换世界时清掉缓存的刷怪表 */
  reset(): void {
    this.spawners.clear()
  }
}
