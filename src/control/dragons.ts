import { sound, wobble } from '../sound/bus'
import { DragonNoise } from '../sound/dragon'
import { lineOfSight } from '../entity/clip'
import { Crystal, CRYSTAL_SIZE, type CrystalSave } from '../entity/dragon/crystal'
import { Dragon, DRAGON_SIZE, type DragonPart, type DragonSave, type DragonWorld, type Touched } from '../entity/dragon/dragon'
import { DragonFight, type FightSave, type FightWorld, type GateSave } from '../entity/dragon/fight'
import { explosionHit } from '../entity/explosion'
import type { EntityManager } from '../entity'
import { rayBox } from '../entity/clip'
import { visibility, type MobPlayer } from '../entity/mob'
import type { Arrow, ArrowTarget } from '../entity/arrow'
import { EffectCloud, type Drenched } from '../entity/splash'
import { ThrownItem, type ThrownTarget } from '../entity/thrown'
import type Ground from '../terrain/ground'
import { BLOCK_OF, BlockType, FLUID_KIND, FluidKind, NAME_BY_STATE, parseState } from '../terrain/blocks'
import { MOTION_BLOCKING } from '../weather/precipitation'
import { fireState } from '../terrain/fire'
import { GATEWAY, gatewayExit, type Cell } from '../terrain/gateway'
import { endSpike, spikesFor } from '../terrain/worldgen/feature/end'
import type { WorldGenLevel } from '../terrain/worldgen/feature/core'
import { LegacyRandomSource } from '../terrain/worldgen/random/LegacyRandomSource'
import type { Dimension } from '../sky/formulas'
import type { ScriptHost } from '../mod/script'
import { AABB, type ShapeFn, type Vec3 } from './physics'

/**
 * 末影龙、末影水晶、折跃门接到游戏里（v35）。规则都在 entity/dragon/ 和 terrain/gateway.ts，这里只管：
 * 每 tick 跑一遍、谁打到了谁、存档、问 Worker 那边的门在哪。
 *
 * 水晶和不归战斗管的龙（/summon 放的）不多，不跟着区块存，按维度放在世界信息里；人不在那个维度时它们不动。
 */

/** 龙眼里的一个人 */
export interface Someone {
  mode: 'creative' | 'survival'
  vitals: { dead: boolean }
  player: { pos: Vec3; velocity: Vec3; body: { width: number; height: number } }
  readonly box: AABB
  mobWorld(): { player: MobPlayer | null }
  hurtByMob(by: { name: string }, type: string, amount: number, from: Vec3 | null): boolean
}

/** Realm 提供的 */
export interface DragonsHost {
  terrain: Ground
  entities: EntityManager
  shape: ShapeFn
  scripts(): ScriptHost | null
  /** 活着的人（v42：可能好几个） */
  people(): Someone[]
  /** 离这里最近的那个；都死了就是坐在键盘前的 */
  near(at: Vec3): Someone
  griefing(): boolean
  explode(x: number, y: number, z: number, r: number, o: { blocks: boolean; source?: object; byPlayer?: boolean }): void
  boom(x: number, y: number, z: number, r: number): void
  /** 这个范围里有没有东西挡着（放水晶） */
  occupied(box: AABB): boolean
}

type Hittable = ArrowTarget & ThrownTarget & { part?: DragonPart }

export interface DragonsSave {
  fight?: FightSave
  crystals?: Partial<Record<Dimension, CrystalSave[]>>
  loose?: Partial<Record<Dimension, DragonSave[]>>
}

const NAME = '末影龙'
const HEART: Vec3 = { x: 0, y: 128, z: 0 }
/** 龙息的颜色 */
const BREATH = 0xc44fd6
/** 主岛一直留着的区块：中间往外几个 */
const KEEP = 5
/** 掉东西的门没有记录：地形生成的那种，回到出生平台 */
const HOME: Cell = [100, 50, 0]
const BLOCKING = MOTION_BLOCKING.map((v, s) => (NAME_BY_STATE[s].endsWith('_leaves') ? 0 : v))

export class Dragons {
  fight: DragonFight | null = null
  private saved: FightSave | undefined
  private readonly crystalsIn = new Map<Dimension, Crystal[]>()
  private readonly looseIn = new Map<Dimension, Dragon[]>()
  /** 刚找到的那边的门要放哪些方块，等那里的区块加载好 */
  private pending: { door: Cell; from: Cell; cells: Int32Array }[] = []
  private linking = false

  constructor(private readonly h: DragonsHost) {}

  // ---------------------------------------------------------------- 现在有哪些

  private get dim(): Dimension {
    return this.h.terrain.dimension
  }
  private listOf<T>(m: Map<Dimension, T[]>): T[] {
    let l = m.get(this.dim)
    if (!l) m.set(this.dim, (l = []))
    return l
  }
  get crystals(): Crystal[] {
    if (this.shown) return this.shown.crystals
    return this.listOf(this.crystalsIn)
  }
  /** 这个维度里所有的龙 */
  get list(): Dragon[] {
    if (this.shown) return this.shown.list
    const d = this.dim === 'end' ? this.fight?.dragon : null
    const loose = this.looseIn.get(this.dim) ?? []
    return d ? [d, ...loose] : loose
  }
  /** 血条：0..1；不显示是 null */
  /** v43：在别人家做客：主人那边说有哪些就是哪些，这边不打架（net/mirror.ts） */
  shown: { list: Dragon[]; crystals: Crystal[]; bar: number | null } | null = null
  get bar(): number | null {
    if (this.shown) return this.shown.bar
    return this.dim === 'end' ? (this.fight?.bar ?? null) : null
  }

  load(s?: DragonsSave): void {
    this.fight = null
    this.saved = s?.fight
    this.pending = []
    this.crystalsIn.clear()
    this.looseIn.clear()
    for (const [d, l] of Object.entries(s?.crystals ?? {})) this.crystalsIn.set(d as Dimension, l.map((c) => Crystal.load(c)))
    for (const [d, l] of Object.entries(s?.loose ?? {})) this.looseIn.set(d as Dimension, l.map((c) => this.watch(Dragon.load(c))))
  }
  toJSON(): DragonsSave {
    const each = <T extends { toJSON(): unknown }>(m: Map<Dimension, T[]>) => Object.fromEntries([...m].filter(([, l]) => l.length).map(([d, l]) => [d, l.map((c) => c.toJSON())]))
    const now = this.fight?.toJSON() ?? this.saved
    // 那边的门还没放上去的，当作没走过，下次再找一遍
    const half = (g: GateSave) => this.pending.find((p) => same(p.from, g.at))
    const fight = now && { ...now, gates: now.gates.filter((g) => !this.pending.some((p) => same(p.door, g.at))).map((g) => (half(g) ? { at: g.at, exit: null } : g)) }
    return { ...(fight ? { fight } : {}), crystals: each(this.crystalsIn) as DragonsSave['crystals'], loose: each(this.looseIn) as DragonsSave['loose'] }
  }

  // ---------------------------------------------------------------- 每 tick

  tick(): void {
    const { terrain } = this.h
    const end = this.dim === 'end'
    if (end && !this.fight && terrain.info) {
      this.fight = new DragonFight(this.saved)
      if (this.fight.dragon) this.watch(this.fight.dragon)
    }
    terrain.keep = end && this.watching() ? KEEP : 0
    this.place()
    if (end) this.fight!.tick(this.fightWorld)
    const w = this.dragonWorld()
    for (const d of this.list) {
      if (d === this.fight?.dragon && !(this.fight.near && this.ready())) continue
      this.noiseOf(d).tick() // v37
      d.tick({ ...w, player: this.prey(d.pos), fighting: () => d === this.fight?.dragon, crystals: () => (d === this.fight?.dragon ? this.fight.alive : 0) })
      if (d.dead && Math.random() < 0.6) this.h.boom(d.pos.x + (Math.random() - 0.5) * 8, d.pos.y + 2 + (Math.random() - 0.5) * 4, d.pos.z + (Math.random() - 0.5) * 8, d.deathTime >= 180 ? 4 : 1)
      if (d.phase.name === 'landing' || (d.phase.name === 'flaming' && (d.phase as { time?: number }).time! < 10)) this.breathFx(d)
      if (!d.removed) continue
      if (d === this.fight?.dragon) this.fight.slain(this.fightWorld)
      else this.looseIn.set(this.dim, this.listOf(this.looseIn).filter((o) => o !== d))
    }
    for (const c of this.crystals) {
      c.age++
      const [x, y, z] = [Math.floor(c.pos.x), Math.floor(c.pos.y), Math.floor(c.pos.z)]
      if (end && terrain.getBlock(x, y, z) === BlockType.air) terrain.updateBlock(x, y, z, fireState(terrain.placeWorld, x, y, z))
    }
    for (const t of this.h.entities.thrown) if (t.kind === 'dragon_fireball') for (let i = 0; i < 4; i++) this.onBreath?.(t.pos.x + Math.random() - 0.5, t.pos.y + Math.random(), t.pos.z + Math.random() - 0.5, 0, 0.02, 0)
    if (this.crystals.some((c) => c.removed)) this.crystalsIn.set(this.dim, this.crystals.filter((c) => !c.removed))
  }

  private readonly noises = new WeakMap<Dragon, DragonNoise>()
  private noiseOf(d: Dragon): DragonNoise {
    let n = this.noises.get(d)
    if (!n) this.noises.set(d, (n = new DragonNoise(d)))
    return n
  }

  /** 从嘴里往下喷的紫烟 */
  private breathFx(d: Dragon): void {
    const h = d.parts.head
    const a = (d.yaw * Math.PI) / 180
    for (let i = 0; i < 8; i++) this.onBreath?.(h.x + (Math.random() - 0.5), h.y + 0.5 + (Math.random() - 0.5), h.z + (Math.random() - 0.5), Math.sin(a) * 0.15 + (Math.random() - 0.5) * 0.1, -0.15, -Math.cos(a) * 0.15 + (Math.random() - 0.5) * 0.1)
  }
  onBreath: ((x: number, y: number, z: number, vx: number, vy: number, vz: number) => void) | null = null

  private watching(): boolean {
    const all = this.h.people()
    return (all.length ? all : [this.h.near(HEART)]).some(({ player: { pos: p } }) => p.x ** 2 + (p.y - 128) ** 2 + p.z ** 2 <= 192 ** 2)
  }
  /** 主岛中间的区块都好了（龙要看 24 个路口的地面、柱子上的水晶） */
  private ready(): boolean {
    for (let x = -KEEP; x <= KEEP; x++) for (let z = -KEEP; z <= KEEP; z++) if (!this.h.terrain.getChunk(x * 16, z * 16)?.light) return false
    return true
  }

  /** 最上面挡路的方块（水也算，树叶不算）再往上一格 */
  private top(x: number, z: number): number {
    const t = this.h.terrain
    const { minY, height } = t.info!
    const c = t.getChunk(x, z)
    // 不能用区块记着的那份雨落到哪（Chunk.top）：那一份树叶也算
    for (let y = minY + height - 1; c && y >= minY; y--) {
      if (c.sections[(y - minY) >> 4].isEmpty) y -= (y - minY) & 15
      else if (BLOCKING[c.get(x & 15, y, z & 15)]) return y + 1
    }
    return minY
  }

  /** 回去的门中间那根柱子上面 */
  get podium(): Vec3 {
    return { x: 0, y: this.top(0, 0), z: 0 }
  }

  /** at 旁边那条龙盯着谁：最近的那个活人（原版也是每次都找最近的） */
  private prey(at: Vec3): MobPlayer | null {
    const p = this.h.near(at)
    return p.vitals.dead ? null : p.mobWorld().player
  }

  private dragonWorld(): DragonWorld {
    const { h } = this
    const t = h.terrain
    return {
      player: null,
      fighting: () => false,
      crystals: () => 0,
      top: (x, z) => this.top(x, z),
      podium: () => this.podium,
      sees: (a, b) => lineOfSight(h.shape, a, b),
      isAir: (x, y, z) => (t.getBlock(x, y, z) ?? BlockType.air) === BlockType.air,
      visibility: (p) => visibility(p),
      block: (x, y, z) => t.getBlock(x, y, z),
      smash: (x, y, z) => {
        if (FLUID_KIND[t.getBlock(x, y, z)!] !== FluidKind.none) return false
        t.blockEntities.remove(x, y, z)
        t.updateBlock(x, y, z, BlockType.air, false)
        return true
      },
      griefing: h.griefing(),
      shoot: (from, dir) => {
        const b = new ThrownItem('dragon_fireball', from.x, from.y, from.z, null)
        b.velocity = { x: dir.x * 0.1, y: dir.y * 0.1, z: dir.z * 0.1 }
        h.entities.thrown.push(b)
        sound('entity.ender_dragon.shoot', from, 10, wobble(0.2), 'hostile')
      },
      breathe: (at) => {
        const c = new EffectCloud({ ...at }, [['instant_damage', 0, 1]], BREATH, 20, 200, 0, 0)
        c.radius = c.prevRadius = 5
        c.breath = true
        h.entities.clouds.push(c)
        return () => void (c.removed = true)
      },
      touch: (box) => this.touch(box),
      xp: (at, n) => h.entities.dropXp(at.x, at.y, at.z, n),
      crystalNear: (box, to) => {
        let best: Crystal | null = null
        let near = Infinity
        for (const c of this.crystals) {
          const d = (c.pos.x - to.x) ** 2 + (c.pos.y - to.y) ** 2 + (c.pos.z - to.z) ** 2
          if (c.removed || d >= near || !c.box.intersects(box)) continue
          near = d
          best = c
        }
        return best
      }
    }
  }

  private touch(box: AABB): Touched[] {
    const { h } = this
    const out: Touched[] = h.entities.mobs
      .filter((m) => !m.dead && AABB.body(m.pos, m.body.body.width, m.body.body.height).intersects(box))
      .map((m) => ({ pos: m.pos, push: (v) => add(m.body.velocity, v), hurt: (n, from) => void m.hurtBy('mob_attack', n, { from, by: NAME }) }))
    for (const p of h.people()) if (p.mode === 'survival' && p.box.intersects(box)) out.push({ pos: p.player.pos, push: (v) => add(p.player.velocity, v), hurt: (n, from) => void p.hurtByMob({ name: NAME }, 'mob_attack', n, from) })
    return out
  }

  private readonly fightWorld: FightWorld = ((s: Dragons): FightWorld => {
    const t = () => s.h.terrain
    return {
      get seed() {
        return BigInt(t().info!.seed)
      },
      get spikes() {
        return spikesFor(this.seed)
      },
      get crystals() {
        return s.crystals
      },
      get minY() {
        return t().info!.minY
      },
      get maxY() {
        return t().info!.minY + t().info!.height - 1
      },
      ready: () => s.ready(),
      watching: () => s.watching(),
      get: (x, y, z) => t().getBlock(x, y, z),
      set: (x, y, z, b) => {
        if (t().getBlock(x, y, z) !== b) t().updateBlock(x, y, z, b, false)
      },
      explode: (x, y, z, r, blocks, source) => s.h.explode(x, y, z, r, { blocks, source }),
      raise(k) {
        const level = { seed: this.seed, minY: this.minY, setBlock: (x: number, y: number, z: number, b: string) => (this.set(x, y, z, parseState(b)!), true) }
        endSpike()(level as unknown as WorldGenLevel, new LegacyRandomSource(0n), k.x, 0, k.z)
      },
      spawned: (d) => void s.watch(d),
      slain: (first) => {
        const sc = s.h.scripts()
        if (!sc?.listens('dragonDeath')) return { egg: first, gateway: true }
        const e = sc.emit('dragonDeath', { first, egg: first, gateway: true })
        return { egg: !!e.egg && !e.cancelled, gateway: !!e.gateway && !e.cancelled }
      },
      mayRespawn: () => {
        const sc = s.h.scripts()
        return !sc?.listens('dragonRespawn') || !sc.emit('dragonRespawn', {}).cancelled
      }
    }
  })(this)

  /** 换阶段的时候问一声 mod */
  private watch(d: Dragon): Dragon {
    d.firstKill = d === this.fight?.dragon && !this.fight.before
    d.onPhase = (from, to) => {
      const sc = this.h.scripts()
      return !sc?.listens('dragonPhase') || !sc.emit('dragonPhase', { from, to, x: d.pos.x, y: d.pos.y, z: d.pos.z, health: d.vitals.health }).cancelled
    }
    return d
  }

  /** /summon：不归战斗管的一条 */
  summon(x: number, y: number, z: number): void {
    const d = this.watch(new Dragon(x, y, z, Math.random() * 360))
    d.setPhase('holding')
    this.listOf(this.looseIn).push(d)
  }

  // ---------------------------------------------------------------- 打龙、打水晶

  /** 准星对着的：龙的一块，或者水晶 */
  pick(eye: Vec3, dir: Vec3, max: number): { what: DragonPart | Crystal; dist: number } | null {
    let best: { what: DragonPart | Crystal; dist: number } | null = null
    for (const what of [...this.list.filter((d) => !d.dead).flatMap((d) => d.partList), ...this.crystals]) {
      const t = rayBox(eye, dir, what.box)
      if (t !== null && t <= max && (!best || t < best.dist)) best = { what, dist: t }
    }
    return best
  }

  /** 箭、扔的东西打得中的 */
  targets(t?: ThrownItem): Hittable[] {
    const parts = t?.kind === 'dragon_fireball' ? [] : this.list.filter((d) => !d.dead).flatMap((d) => d.partList)
    return [...parts, ...this.crystals.filter((c) => !c.removed)].map((o) => this.hittable(o))
  }
  /** 同一块每次都给同一个（穿透的箭靠这个认得打过谁） */
  private readonly cached = new WeakMap<object, Hittable>()
  private hittable(o: DragonPart | Crystal): Hittable {
    let t = this.cached.get(o)
    if (t) return t
    const what = { get pos() { return o.pos } }
    if (o instanceof Crystal)
      t = Object.assign(what, {
        width: CRYSTAL_SIZE,
        height: CRYSTAL_SIZE,
        kind: 'end_crystal',
        hurtByArrow: (_n: number, a: Arrow) => this.hitCrystal(o, { byPlayer: a.fromPlayer }),
        // 扔什么都行，一点伤害没有的雪球也算
        hurtByThrown: (b: ThrownItem) => void (b.kind !== 'dragon_fireball' && this.hitCrystal(o, { byPlayer: !!b.owner }))
      })
    else t = Object.assign(what, { width: o.width, height: o.height, kind: 'ender_dragon', part: o, hurtByArrow: (n: number, a: Arrow) => o.hurt(a.damageType, n, { byPlayer: a.fromPlayer }) })
    this.cached.set(o, t)
    return t
  }

  /** 碰了一下水晶：炸了。blast：被别的爆炸炸到的，只是没了 */
  hitCrystal(c: Crystal, o: { byPlayer?: boolean; blast?: boolean } = {}): boolean {
    if (c.removed || c.safe) return false
    const { x, y, z } = c.pos
    const sc = this.h.scripts()
    if (sc?.listens('crystal') && sc.emit('crystal', { x, y, z, byPlayer: !!o.byPlayer, blast: !!o.blast }).cancelled) return false
    c.removed = true
    if (!o.blast) this.h.explode(x, y, z, 6, { blocks: true, source: c, byPlayer: o.byPlayer })
    if (this.dim === 'end') this.fight?.crystalGone(this.fightWorld, c, this.prey(c.pos))
    for (const d of this.looseIn.get(this.dim) ?? []) d.crystalGone(c, this.prey(c.pos))
    return true
  }

  /** 爆炸：龙自己和每一块都算一次（无敌时间里只补差的，所以等于最疼的那一下）；水晶碰到就没 */
  blast(center: Vec3, r: number, type: string, o: { source?: object; byPlayer?: boolean }): void {
    for (const d of this.list) {
      if (d.dead) continue
      const all: [Vec3, number, number, DragonPart][] = [[d.pos, DRAGON_SIZE.width, DRAGON_SIZE.height, d.parts.body], ...d.partList.map((p): [Vec3, number, number, DragonPart] => [p.pos, p.width, p.height, p])]
      for (const [pos, w, hh, part] of all) {
        const hit = explosionHit(this.h.shape, center, r, pos, pos.y + hh * 0.85, w, hh)
        if (!hit) continue
        part.hurt(type, hit.damage, { byPlayer: o.byPlayer })
        if (pos === d.pos) add(d.velocity, hit.push)
      }
    }
    for (const c of [...this.crystals]) if (c !== o.source && Math.hypot(c.pos.x - center.x, c.pos.y - center.y, c.pos.z - center.z) <= r * 2) this.hitCrystal(c, { byPlayer: o.byPlayer, blast: true })
  }

  /** 药水：只有瞬间伤害有用，还要是玩家扔的 */
  drenched(byPlayer: boolean): Drenched[] {
    return this.list.filter((d) => !d.dead).map((d) => ({ key: d, pos: d.pos, width: DRAGON_SIZE.width, height: DRAGON_SIZE.height, vitals: d.vitals, hurt: (n) => void d.hurt('body', 'indirect_magic', n, { byPlayer }) }))
  }

  /** 火球砸到东西：留一团越来越大的龙息；4 格以内有活的就挪到它脚下 */
  fireball(at: Vec3, living: Drenched[]): void {
    const box = new AABB(at.x - 4.5, at.y - 2, at.z - 4.5, at.x + 4.5, at.y + 3, at.z + 4.5)
    const near = living.find((e) => box.intersects(AABB.body(e.pos, e.width, e.height)) && (e.pos.x - at.x) ** 2 + (e.pos.y - at.y) ** 2 + (e.pos.z - at.z) ** 2 < 16)
    const c = new EffectCloud({ ...(near?.pos ?? at) }, [['instant_damage', 1, 1]], BREATH, 20, 600, (7 - 3) / 600, 0)
    c.breath = true
    this.h.entities.clouds.push(c)
  }

  /** 玻璃瓶装龙息：旁边 2 格以内有就缩掉半格 */
  bottle(b: AABB): boolean {
    const box = new AABB(b.minX - 2, b.minY - 2, b.minZ - 2, b.maxX + 2, b.maxY + 2, b.maxZ + 2)
    const c = this.h.entities.clouds.find((c) => c.breath && !c.removed && box.intersects(new AABB(c.pos.x - c.radius, c.pos.y, c.pos.z - c.radius, c.pos.x + c.radius, c.pos.y + 0.5, c.pos.z + c.radius)))
    if (!c) return false
    c.radius -= 0.5
    return true
  }

  /** 放末影水晶：只能放在黑曜石、基岩上面，上面两格要空着 */
  put(x: number, y: number, z: number): boolean {
    const t = this.h.terrain
    const s = t.getBlock(x, y, z)
    if (s === null || !/^minecraft:(obsidian|bedrock)$/.test(NAME_BY_STATE[s]) || t.getBlock(x, y + 1, z) !== BlockType.air) return false
    const box = new AABB(x, y + 1, z, x + 1, y + 3, z + 1)
    if (this.h.occupied(box) || this.crystals.some((c) => c.box.intersects(box)) || this.list.some((d) => d.box.intersects(box))) return false
    this.crystals.push(new Crystal(x + 0.5, y + 1, z + 0.5, { bottom: false }))
    if (this.dim === 'end') this.fight?.tryRespawn(this.fightWorld)
    return true
  }

  // ---------------------------------------------------------------- 折跃门

  private gateAt(x: number, y: number, z: number): GateSave {
    return this.fight?.gateAt(x, y, z) ?? { at: [x, y, z], exit: HOME, exact: true }
  }

  /** 走进了 (x, y, z) 的折跃门：go 收到要去哪。第一次走的要先问 Worker 那边放在哪 */
  enter(x: number, y: number, z: number, go: (exit: Cell, exact: boolean) => void): void {
    if (this.dim !== 'end' || this.linking || !this.fight) return
    const g = this.gateAt(x, y, z)
    const sc = this.h.scripts()
    if (sc?.listens('gateway') && sc.emit('gateway', { x, y, z, to: g.exit && { x: g.exit[0], y: g.exit[1], z: g.exit[2] } }).cancelled) return
    if (g.exit) return go(g.exit, !!g.exact)
    this.linking = true
    void this.h.terrain.pool
      .call('gateway', { at: g.at })
      .then((r) => {
        g.exit = r.door
        this.fight!.gates.push({ at: r.door, exit: g.at })
        this.pending.push({ door: r.door, from: g.at, cells: r.cells })
        if (this.dim === 'end') go(r.door, false)
      })
      .finally(() => (this.linking = false))
  }

  /** 那边的区块加载好了就把门放上；一批要一起放 */
  place(): void {
    const t = this.h.terrain
    this.pending = this.pending.filter(({ cells: c }) => {
      for (let i = 0; i < c.length; i += 4) if (!t.getChunk(c[i], c[i + 2])?.light) return true
      for (let i = 0; i < c.length; i += 4) if (t.getBlock(c[i], c[i + 1], c[i + 2]) !== c[i + 3]) t.updateBlock(c[i], c[i + 1], c[i + 2], c[i + 3], false)
      return false
    })
  }

  /** 从门里出来站在哪；周围的区块还没好返回 null */
  exit(to: Cell, exact: boolean): Vec3 | null {
    const t = this.h.terrain
    for (const [dx, dz] of [[-6, -6], [6, -6], [-6, 6], [6, 6], [0, 0]]) if (!t.getChunk(to[0] + dx, to[2] + dz)?.light) return null
    this.place()
    if (this.pending.some((p) => same(p.door, to))) return null
    const { minY, height } = t.info!
    const [x, y, z] = exact ? to : gatewayExit({ block: (a, b, c) => t.getBlock(a, b, c) ?? BlockType.air, empty: () => false, minY, maxY: minY + height - 1 }, to)
    return { x: x + 0.5, y, z: z + 0.5 }
  }

  /** 从 a 飞到 b 的路上碰到了哪座折跃门（珍珠飞得快，一 tick 不止一格） */
  gateBetween(a: Vec3, b: Vec3): Cell | null {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) * 4))
    for (let i = 0; i <= n; i++) {
      const c: Cell = [Math.floor(a.x + ((b.x - a.x) * i) / n), Math.floor(a.y + ((b.y - a.y) * i) / n), Math.floor(a.z + ((b.z - a.z) * i) / n)]
      if (BLOCK_OF[this.h.terrain.getBlock(...c) ?? BlockType.air] === BLOCK_OF[GATEWAY]) return c
    }
    return null
  }
}

const same = (a: Cell, b: Cell): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
const add = (a: Vec3, b: Vec3): void => {
  a.x += b.x
  a.y += b.y
  a.z += b.z
}
