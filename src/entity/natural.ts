import { AABB } from '../control/physics'
import { COLLISION, NAME_BY_STATE } from '../terrain/blocks'
import type { Difficulty } from '../player/vitals'
import type { Mob } from './mob'
import { darkEnoughToSpawn, monsterWalkValue, rawBrightness, type HostileWorld, type Monster } from './monster'
import { anyLiquid, noCollision, positionOk, validSpawnOn, type CreatureSpawner } from './spawn'
import { createMob } from './bestiary'
import { MOON_BRIGHTNESS, naturalSize, Slime, slimeChunk, specialMultiplier } from './slime'
import { ENTITY_TYPES, isMonsterKind, type MobKind, type MonsterKind } from './types'

/**
 * 晚上、暗处刷怪（v11.1，原版 NaturalSpawner.spawnForChunk 的 MONSTER 类别，每 tick 一次）。
 *
 *   上限：70 × 能刷怪的区块数 / 289（289 = 17 × 17，玩家周围 8 个区块）；现有的怪物够数了这一 tick 就不刷
 *   能刷怪的区块：已经加载、点亮，中心离玩家水平 128 格以内
 *   每个区块（打乱顺序）：随机挑一列，高度在 世界最低 .. 这一列最高的方块 + 1 之间随机；是实心方块就算了
 *   从这一点出发试 3 群，每群：
 *     数量先是 ceil(随机 × 4)，抽到怪物种类后换成它的 min..max（大多是 4）
 *     每只：位置在上一只的基础上 x、z 各挪 nextInt(6) - nextInt(6)
 *       离玩家 24 格以内、128 格以外不行；离世界出生点 24 格以内不行
 *       第一次：按群系的怪物表（权重）抽一种
 *       脚下能站、脚和头是空的（isSpawnPositionOk）；够暗（darkEnoughToSpawn）；脚下方块能刷怪（isValidSpawn）；
 *       碰撞箱里没有方块；走路价值 ≥ 0（越暗越好）；碰撞箱里没有液体、没有别的生物
 *       → 生成，朝向随机；这个点一共刷够 4 只就停
 *   没做的怪物（僵尸村民、流浪者、沼骸……）抽到了这一群就不刷。
 *   史莱姆（v27，原版 Slime.checkSlimeSpawnRules）不看亮度这一套，两个地方会刷：
 *     沼泽、红树林沼泽：y 51..69，一半的概率，再过“月亮有多圆”这一关（新月一只都没有），亮度 ≤ 随机(0..7)
 *     史莱姆区块（种子算出来的，十个里有一个）：y < 40，十分之一的概率，多亮都行
 *   v29：下界要塞里刷的是另一张表（control/spawning.ts 的 spawnersAt）；下界看亮度的规矩也不一样（monster.ts 的 darkEnoughToSpawn）。
 *   v30：下界的四种，除了凋灵骷髅都不等天黑（见 freeRule）；恶魂一次只刷一只。
 *     灵魂沙峡谷、诡异森林里刷得少：每只怪算一个“电荷”，离得近了互相排斥，超过预算就不刷（见 SpawnField）。
 *   僵尸：一群里要么全是小僵尸（5%）要么全是大的（原版 ZombieGroupData）。
 *
 * 消失（原版 Mob.checkDespawn，每只每 tick）：
 *   和平模式 → 马上消失
 *   离玩家 128 格以外 → 马上消失
 *   离玩家 32 格以外、noActionTime > 600 → 每 tick 1/800 的概率消失；32 格以内 noActionTime 清零
 *
 * 随机数都是世界的那一个（原版 level.random），本来就不确定，所以不和原版逐 tick 对照；规则和数是照原版写的，
 * “够不够暗”那一段用原版字节码对过。
 */

export interface NaturalWorld {
  hostile: HostileWorld
  difficulty: Difficulty
  minY: number
  /** 方块状态（没加载的当空气，反正不会去那里） */
  state(x: number, y: number, z: number): number
  /** 这一列最高的非空气方块的 y（原版 Heightmap WORLD_SURFACE - 1）；没加载返回 null */
  surface(x: number, z: number): number | null
  /** 一格的群系的怪物表；还不知道（Worker 还没算好）返回 null */
  monsters(x: number, y: number, z: number): CreatureSpawner[] | null
  /** v27：沼泽这样地面上也刷史莱姆的群系（标签 allows_surface_slime_spawns）；世界种子（算史莱姆区块）；月相 0..7 */
  slimy?(x: number, y: number, z: number): boolean
  seed?: bigint
  moonPhase?: number
  /** v30：这一格的群系里，刷这种怪要多少“电荷”、预算多少；没有规定返回 undefined */
  cost?(x: number, y: number, z: number, type: string): SpawnCost | undefined
  /** v27：要刷一只了，返回 false 就不刷（mod） */
  allow?(m: Mob): boolean
  /** v39：海平面多高（豹猫只在上面刷） */
  seaLevel?: number
  /** v49：下界：岩浆面上会刷炽足兽 */
  lavaSea?: boolean
  /** 能刷怪的区块（加载并点亮了） */
  chunks(): [number, number][]
  /** 活着的人都在哪（v42 起可能好几个）；一个都没有就不刷 */
  players: { x: number; y: number; z: number }[]
  /** 世界出生点（离它 24 格以内不刷） */
  spawn: { x: number; z: number }
  /** 所有生物（算数量、看挡不挡）：新刷的怪物直接加进这个数组 */
  mobs: Mob[]
  random(): number
}

/** 原版 biome 的 spawn_costs */
export interface SpawnCost {
  charge: number
  energy_budget: number
}

/** 原版 PotentialCalculator：每只怪是一个点电荷，新来的那只要付 电荷 × Σ(别人的电荷 ÷ 距离) */
export class SpawnField {
  private readonly points: [number, number, number, number][] = []
  add(x: number, y: number, z: number, charge: number): void {
    if (charge !== 0) this.points.push([x, y, z, charge])
  }
  at(x: number, y: number, z: number, charge: number): number {
    if (charge === 0) return 0
    let sum = 0
    for (const [a, b, c, q] of this.points) {
      const d2 = (a - x) ** 2 + (b - y) ** 2 + (c - z) ** 2
      sum += d2 === 0 ? Infinity : q / Math.sqrt(d2)
    }
    return sum * charge
  }
}

const MAX_PER_CHUNK = 70
const MAGIC = 17 * 17

const nextInt = (r: () => number) => (n: number) => Math.floor(r() * n)

/** 原版 BlockState.isRedstoneConductor：大多是完整方块；玻璃、树叶、冰这类透明的不算 */
function conductor(s: number): boolean {
  return COLLISION[s] === 1 && !/glass|leaves|ice$|^minecraft:(barrier|beacon|glowstone|sea_lantern|slime_block|honey_block|tnt|redstone_block|observer|piston|sticky_piston|spawner)$/.test(NAME_BY_STATE[s])
}

/** 这一 tick 刷怪：新刷的加进 w.mobs，也返回出来 */
export function spawnMonsters(w: NaturalWorld): Monster[] {
  const out: Monster[] = []
  if (!w.players.length || w.difficulty === 'peaceful') return out
  // 离哪个人够近都算；人多了地方大了，上限跟着高（原版 getNaturalSpawnChunkCount）
  const chunks = w.chunks().filter(([cx, cz]) => w.players.some((p) => (cx * 16 + 8 - p.x) ** 2 + (cz * 16 + 8 - p.z) ** 2 < 16384))
  const cap = Math.floor((MAX_PER_CHUNK * chunks.length) / MAGIC)
  let count = 0
  for (const m of w.mobs) if (!m.dead && isMonsterKind(m.kind) && !m.persistent) count++
  if (count >= cap) return out
  // v30：附近已经有的，各在各的群系里算多少电荷
  const field = new SpawnField()
  if (w.cost)
    for (const m of w.mobs) {
      if (m.dead || m.persistent) continue
      const [x, y, z] = [Math.floor(m.pos.x), Math.floor(m.pos.y), Math.floor(m.pos.z)]
      const c = w.cost(x, y, z, m.kind)
      if (c) field.add(x, y, z, c.charge)
    }
  // 打乱顺序（原版 Util.shuffle）
  for (let i = chunks.length - 1; i > 0; i--) {
    const j = Math.floor(w.random() * (i + 1))
    ;[chunks[i], chunks[j]] = [chunks[j], chunks[i]]
  }
  for (const [cx, cz] of chunks) spawnInChunk(w, cx, cz, out, field)
  return out
}

function spawnInChunk(w: NaturalWorld, cx: number, cz: number, out: Monster[], field: SpawnField): void {
  const ni = nextInt(w.random)
  const x0 = cx * 16 + ni(16)
  const z0 = cz * 16 + ni(16)
  const top = w.surface(x0, z0)
  if (top === null) return
  const y = ni(top + 1 - w.minY + 1) + w.minY
  if (conductor(w.state(x0, y, z0))) return
  let spawned = 0
  for (let k = 0; k < 3; k++) {
    let x = x0
    let z = z0
    let type: MonsterKind | 'ocelot' | null = null
    let litter = 0
    let picked: CreatureSpawner | null = null
    let baby: boolean | null = null
    let n = Math.ceil(w.random() * 4)
    for (let i = 0; i < n; i++) {
      x += ni(6) - ni(6)
      z += ni(6) - ni(6)
      // 看最近的那个人
      let d2 = Infinity
      for (const p of w.players) d2 = Math.min(d2, (x + 0.5 - p.x) ** 2 + (y - p.y) ** 2 + (z + 0.5 - p.z) ** 2)
      if (d2 <= 576) continue
      if ((x + 0.5 - w.spawn.x) ** 2 + (z + 0.5 - w.spawn.z) ** 2 < 576) continue
      if (!picked) {
        const list = w.monsters(x, y, z)
        const s = list && pick(list, w.random)
        if (!s) break
        picked = s
        n = s.minCount + ni(1 + s.maxCount - s.minCount)
        const t = s.type.replace('minecraft:', '')
        if (!isMonsterKind(t) && t !== 'ocelot') break // 没做的怪物：这一群不刷
        type = t
      }
      if (!type || d2 > 16384) continue
      if (type === 'ocelot') {
        const cat = ocelotAt(w, x, y, z)
        if (!cat) continue
        // 一群里除了第一只都是小的（原版 AgeableMobGroupData(1)）
        if (litter++ > 0) {
          cat.age = -24000
          cat.syncBody()
        }
        if (w.allow?.(cat) === false) continue
        w.mobs.push(cat)
        if (++spawned >= 4) return
        continue
      }
      if (!validPosition(w, type, x, y, z)) continue
      const cost = w.cost?.(x, y, z, type)
      if (cost && field.at(x, y, z, cost.charge) > cost.energy_budget) continue
      const m = createMob(type, x + 0.5, y, z + 0.5, Math.fround(w.random() * 360)) as Monster
      m.headYaw = m.prevHeadYaw = m.yaw
      if (!obstructionFree(w, m)) continue
      if (type === 'zombie' || type === 'zombie_villager' || type === 'zombified_piglin') {
        baby ??= w.random() < 0.05
        if (baby) {
          m.age = -1
          m.syncBody()
        }
      }
      if (m instanceof Slime) m.setSize(naturalSize(w.random, specialMultiplier(w.hostile)))
      m.outfit(w.random)
      if (w.allow?.(m) === false) continue
      out.push(m)
      w.mobs.push(m)
      if (cost) field.add(x, y, z, cost.charge)
      if (++spawned >= (type === 'ghast' ? 1 : 4)) return
    }
  }
}

/** 丛林的怪物表里混着豹猫（v39，原版 Ocelot.checkOcelotSpawnRules）：三次里成两次，要在海平面以上的草地、树叶上，不看亮度 */
function ocelotAt(w: NaturalWorld, x: number, y: number, z: number): Mob | null {
  const level = { state: w.state }
  const t = ENTITY_TYPES.ocelot
  const below = w.state(x, y - 1, z)
  if (!positionOk(level, t, 'ocelot', x, y, z) || Math.floor(w.random() * 3) === 0 || !validSpawnOn(below, 'ocelot')) return null
  if (!noCollision(level, AABB.body({ x: x + 0.5, y, z: z + 0.5 }, t.width, t.height))) return null
  if (y < (w.seaLevel ?? 63) || !(NAME_BY_STATE[below] === 'minecraft:grass_block' || /_leaves$/.test(NAME_BY_STATE[below]))) return null
  const m = createMob('ocelot', x + 0.5, y, z + 0.5, Math.fround(w.random() * 360))
  m.headYaw = m.prevHeadYaw = m.yaw
  return obstructionFree(w, m) ? m : null
}

/** 原版 WeightedRandomList.getRandom：nextInt(总权重) */
function pick(list: CreatureSpawner[], r: () => number): CreatureSpawner | null {
  const total = list.reduce((s, x) => s + x.weight, 0)
  if (total <= 0) return null
  let k = Math.floor(r() * total)
  for (const s of list) if ((k -= s.weight) < 0) return s
  return null
}

/** 原版 isValidSpawnPostitionForType + Monster.checkMonsterSpawnRules + PathfinderMob.checkSpawnRules */
function validPosition(w: NaturalWorld, type: MonsterKind, x: number, y: number, z: number): boolean {
  const t = ENTITY_TYPES[type]
  const level = { state: w.state }
  if (!positionOk(level, t, type, x, y, z)) return false
  const slime = t.rule.kind === 'slime'
  const free = freeRule(t.rule.kind, w.state(x, y - 1, z), w.random)
  // v29：烈焰人不等天黑（原版 checkAnyLightMonsterSpawnRules），只看下面的走路价值
  if (free !== null ? !free : slime ? !slimeOk(w, x, y, z) : t.rule.kind !== 'any_light' && !darkEnoughToSpawn(w.hostile, x, y, z, nextInt(w.random))) return false
  if (!validSpawnOn(w.state(x, y - 1, z), type)) return false
  const box = spawnBox(type, x + 0.5, y, z + 0.5)
  if (!noCollision(level, box)) return false
  return !walks(type) || monsterWalkValue(w.hostile, x, y, z) >= 0
}

/** 要不要看“走路价值”（原版 PathfinderMob.checkSpawnRules）：史莱姆、岩浆怪、恶魂不是走路的，不看 */
export const walks = (type: MobKind): boolean => type !== 'slime' && type !== 'magma_cube' && type !== 'ghast' && type !== 'hoglin'

/**
 * v30：不看亮度、自己有一条规矩的（原版各自的 checkXxxSpawnRules）；别的返回 null。below：脚下那一格
 *   岩浆怪：哪儿都行；恶魂：二十分之一；僵尸猪灵、猪灵、疣猪兽：脚下不是下界疣块（绯红森林的树顶）
 * 恶魂还要“脚下能站”，自然刷的时候前面查过了；刷怪笼不查
 */
export function freeRule(rule: string, below: number, random: () => number): boolean | null {
  if (rule === 'any') return true
  if (rule === 'ghast') return Math.floor(random() * 20) === 0
  if (rule === 'zombified_piglin' || rule === 'piglin') return NAME_BY_STATE[below] !== 'minecraft:nether_wart_block'
  return null
}

/** 原版 Slime.checkSlimeSpawnRules */
export function slimeOk(w: Pick<NaturalWorld, 'slimy' | 'seed' | 'moonPhase' | 'random' | 'hostile'>, x: number, y: number, z: number): boolean {
  const r = w.random
  if (w.slimy?.(x, y, z) && y > 50 && y < 70 && r() < 0.5 && r() < MOON_BRIGHTNESS[w.moonPhase ?? 0] && rawBrightness(w.hostile, x, y, z) <= Math.floor(r() * 8)) return true
  return Math.floor(r() * 10) === 0 && w.seed !== undefined && y < 40 && slimeChunk(w.seed, x >> 4, z >> 4)
}

function spawnBox(type: MonsterKind, x: number, y: number, z: number): AABB {
  const t = ENTITY_TYPES[type]
  return AABB.body({ x, y, z }, t.width, t.height)
}

/** 原版 checkSpawnObstruction：碰撞箱里没有液体，也没有别的活着的生物 */
function obstructionFree(w: NaturalWorld, m: Mob): boolean {
  const b = m.body.body
  const box = AABB.body(m.pos, b.width, b.height)
  if (anyLiquid({ state: w.state }, box)) return false
  for (const o of w.mobs) {
    if (o.dead) continue
    const ob = o.body.body
    if (AABB.body(o.pos, ob.width, ob.height).intersects(box)) return false
  }
  return true
}

/** 原版 Mob.checkDespawn（只管怪物：动物不会消失）。返回 true 表示这只该消失了 */
export function shouldDespawn(m: Pick<Monster, 'persistent' | 'pos' | 'noActionTime'> & { peaceable?: boolean }, player: { x: number; y: number; z: number } | null, difficulty: Difficulty, random: () => number): boolean {
  if (difficulty === 'peaceful' && !m.peaceable) return true
  if (m.persistent || !player) return false
  const d2 = (m.pos.x - player.x) ** 2 + (m.pos.y - player.y) ** 2 + (m.pos.z - player.z) ** 2
  if (d2 > 128 * 128) return true
  if (m.noActionTime > 600 && Math.floor(random() * 800) === 0 && d2 > 32 * 32) return true
  if (d2 < 32 * 32) m.noActionTime = 0
  return false
}
