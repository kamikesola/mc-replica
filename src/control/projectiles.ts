import { event } from '../sound/blocks'
import { sound, within } from '../sound/bus'
import type { EntityManager } from '../entity'
import type { Arrow, ArrowTarget } from '../entity/arrow'
import { isCartKind } from '../entity/cart'
import type { DragonPart } from '../entity/dragon/dragon'
import type { Mob } from '../entity/mob'
import { mobTarget, Monster } from '../entity/monster'
import { EffectCloud, splash, splashWater, type Drenched } from '../entity/splash'
import { bottleXp, chicksFromEgg, type ThrownHit, type ThrownItem, type ThrownTarget, type ThrownWorld } from '../entity/thrown'
import { itemInfo, type ScriptHost } from '../mod/script'
import { potionColor, potionEffects, potionOf, WATER } from '../items/potions'
import type { Difficulty, Vitals } from '../player/vitals'
import type Ground from '../terrain/ground'
import { BlockType, NAME_BY_STATE, propOf, withState } from '../terrain/blocks'
import { fireState, isFire } from '../terrain/fire'
import { breakable } from '../wither/wither'
import type { BlastOptions } from './blast'
import type { Dragons } from './dragons'
import type { Blow } from './guard'
import { rayBox } from '../entity/clip'
import { isBoatKind } from '../entity/boat'
import { AABB, type ShapeFn, type Vec3 } from './physics'

/**
 * 飞着的东西砸到了会怎样（v36 从 control/index.ts 搬出来）：
 *   火焰弹、恶魂的大火球（能打回去）、药水瓶、鸡蛋、附魔之瓶、末影珍珠、龙的火球，v36 加上潜影贝的导弹（打一下就碎）。
 * 怎么飞在 entity/thrown.ts、entity/shulker.ts；扔出去的那一下在 control/person.ts、work.ts。
 */

type BlockHit = Exclude<ThrownHit, { target: ThrownTarget }>

/** 会扔东西、也会被砸到的一个人 */
export interface Shooter {
  mode: 'creative' | 'survival'
  vitals: Vitals
  player: object
  readonly lookDirection: Vec3
  readonly scripts: ScriptHost | null
  /** 当靶子的时候（一直是同一个对象，用来认“谁扔的”） */
  playerArrowTarget(): ArrowTarget & ThrownTarget
  hurtByMob(by: { name: string }, type: string, amount: number, from: { x: number; z: number } | null, mob?: Mob | null, blow?: Blow): boolean
  /** 他扔的末影珍珠落地了 */
  pearlHit(t: ThrownItem): void
}

export interface ProjectilesHost {
  terrain: Ground
  entities: EntityManager
  dragons(): Dragons
  scripts(): ScriptHost | null
  shape: ShapeFn
  block(x: number, y: number, z: number): number
  inWater(x: number, y: number, z: number): boolean
  /** 活着的人（v42：可能好几个） */
  living(): Shooter[]
  /** 这个靶子、这个扔东西的是哪个人；不是人是 null */
  personOf(o: unknown): Shooter | null
  difficulty(): Difficulty
  griefing(): boolean
  /** 矿车、展示框这些 */
  others(): (ArrowTarget & ThrownTarget)[]
  /** 会沾上药水的 */
  drenched(owner: ThrownItem['owner'], cloud?: boolean): Drenched[]
  /** v42：t 要挨 owner 扔的东西了（好几个人的时候，它得知道是谁） */
  blame?(owner: unknown, t: object): void
  explode(x: number, y: number, z: number, r: number, o: BlastOptions): void
  set(x: number, y: number, z: number, s: number): void
  prime(x: number, y: number, z: number): void
  /** 标靶亮起来 */
  bullseye(h: BlockHit, at: Vec3, ticks: number): void
  swirl(x: number, y: number, z: number, color: number, burst: boolean): void
}

const mobOf = (o: unknown): Mob | null => (o as { mob?: Mob } | null)?.mob ?? null

/** 准星对着的：大火球四面各放宽 1 格（原版 getPickRadius），所以不用打得很准；导弹就是它自己那么大 */
export function pickBall(list: readonly ThrownItem[], eye: Vec3, dir: Vec3, maxDist: number): { ball: ThrownItem; dist: number } | null {
  let best: { ball: ThrownItem; dist: number } | null = null
  for (const t of list) {
    if (t.removed || (t.kind !== 'fireball' && t.kind !== 'shulker_bullet')) continue
    const { x, y, z } = t.pos
    const d = rayBox(eye, dir, t.kind === 'fireball' ? new AABB(x - 1.5, y - 1, z - 1.5, x + 1.5, y + 2, z + 1.5) : AABB.body(t.pos, 0.3125, 0.3125))
    if (d !== null && d <= maxDist && (!best || d < best.dist)) best = { ball: t, dist: d }
  }
  return best
}

/** 射中的是矿车、船 */
const rides = (t: object): boolean => {
  const kind = (t as { kind?: string }).kind ?? ''
  return isCartKind(kind) || isBoatKind(kind)
}

/** 打碎导弹 */
function pop(t: ThrownItem): void {
  t.removed = true
  sound('entity.shulker_bullet.hurt', t.pos, 1, 1, 'hostile')
}

export class Projectiles {
  constructor(private readonly h: ProjectilesHost) {}

  private byPlayer(t: ThrownItem): boolean {
    return !!this.h.personOf(t.owner)
  }

  world(): ThrownWorld {
    const { h } = this
    return {
      shape: h.shape,
      block: h.block,
      inWater: h.inWater,
      onHitTarget: (t, target) => h.blame?.(t.owner, target),
      targets: (t) => [...h.living().map((p) => p.playerArrowTarget()), ...h.entities.mobs.filter((m) => !m.dead).map(mobTarget), ...h.others(), ...(t?.isFire || t?.kind === 'shulker_bullet' ? [] : this.targets()), ...h.dragons().targets(t)],
      onHit: (t, hit) => {
        const { x, y, z } = t.pos
        if (/potion$|^experience_bottle$/.test(t.kind)) event('splash', x, y, z) // v37
        if (t.kind === 'shulker_bullet') sound('entity.shulker_bullet.hit', t.pos, 1, 1, 'hostile')
        if (t.kind === 'dragon_fireball') sound('entity.dragon_fireball.explode', t.pos, 1, within(0.9, 0.1), 'hostile')
        if (t.kind === 'small_fireball') this.smallFireball(hit, t)
        if (t.kind === 'fireball') this.bigFireball(hit, t)
        if (t.kind === 'wither_skull') this.skull(hit, t)
        if (t.kind === 'dragon_fireball') h.dragons().fireball(t.pos, h.drenched(null, true))
        if (t.stack) this.shatter(t, hit)
        if (t.kind === 'ender_pearl') h.personOf(t.owner)?.pearlHit(t)
        if (!('target' in hit)) h.bullseye(hit, t.pos, 8)
        if (t.kind === 'experience_bottle') h.entities.dropXp(x, y, z, bottleXp())
        if (t.kind === 'egg') for (let n = chicksFromEgg(); n > 0; n--) h.entities.summonBaby('chicken', x, y, z, 0)
      }
    }
  }

  // ---------------------------------------------------------------- 打得到的：大火球打回去，导弹打碎

  /** 准星对着的 */
  pick(eye: Vec3, dir: Vec3, maxDist: number): { ball: ThrownItem; dist: number } | null {
    return pickBall(this.h.entities.thrown, eye, dir, maxDist)
  }

  /** 左键 */
  hit(t: ThrownItem, by: Shooter): void {
    if (t.kind === 'shulker_bullet') pop(t)
    else this.deflect(t, by.lookDirection, by.playerArrowTarget(), 'minecraft:player')
  }

  private deflect(t: ThrownItem, look: Vec3 | null, owner: ThrownItem['owner'], by: string | null): void {
    const sc = this.h.personOf(owner)?.scripts ?? this.h.scripts()
    if (sc?.listens('deflect') && sc.emit('deflect', { ...t.pos, by }).cancelled) return
    t.deflect(look, owner)
  }

  /** 箭、雪球也能把大火球打回去：朝着射的人看的方向；导弹是碎掉 */
  targets(): (ArrowTarget & ThrownTarget)[] {
    const hit = (t: ThrownItem, owner: ThrownItem['owner']) => {
      if (t.kind === 'shulker_bullet') return pop(t)
      const mob = mobOf(owner)
      const player = this.h.personOf(owner)
      const a = mob && [(mob.headYaw * Math.PI) / 180, (mob.pitch * Math.PI) / 180]
      const look = player ? player.lookDirection : a ? { x: -Math.sin(a[0]) * Math.cos(a[1]), y: -Math.sin(a[1]), z: Math.cos(a[0]) * Math.cos(a[1]) } : null
      this.deflect(t, look, owner, player ? 'minecraft:player' : mob ? `minecraft:${mob.kind}` : null)
    }
    return this.h.entities.thrown
      .filter((t) => (t.kind === 'fireball' || t.kind === 'shulker_bullet') && !t.removed)
      .map((t) => ({
        pos: t.pos,
        width: t.kind === 'fireball' ? 1 : 0.3125,
        height: t.kind === 'fireball' ? 1 : 0.3125,
        kind: t.kind,
        hurtByArrow: (_d: number, a: Arrow) => {
          hit(t, a.owner)
          return false
        },
        hurtByThrown: (s: ThrownItem) => hit(t, s.owner)
      }))
  }

  // ---------------------------------------------------------------- 火球

  /** 火焰弹砸到东西（原版 SmallFireball）：生物着火 5 秒、掉 5 点血；方块在砸到的那一面外面点火，TNT、营火、蜡烛直接着 */
  private smallFireball(at: ThrownHit, t: ThrownItem): void {
    const { h } = this
    // v29：烈焰人射的：伤害看难度，死了算它的
    const by = mobOf(t.owner)
    const name = by instanceof Monster ? by.name : ''
    if ('target' in at) {
      if (rides(at.target)) return
      if (this.onDragon(at, 5, t)) return
      const m = mobOf(at.target)
      const who = m ? null : h.personOf(at.target)
      const v = m?.vitals ?? who?.vitals
      if (!v || (who && who.mode !== 'survival')) return
      const before = v.fireTicks
      v.ignite(100)
      if (!(m ? m.hurtBy('fireball', 5, { by: name || undefined }) : who!.hurtByMob({ name }, 'fireball', 5, null, by, { at: t.pos, by, projectile: true }))) v.fireTicks = before
      return
    }
    // 生物射的，关了 mobGriefing 就不点火
    if (by && !h.griefing()) return
    const s = h.terrain.getBlock(at.x, at.y, at.z)
    if (s === null) return
    if (NAME_BY_STATE[s] === 'minecraft:tnt') return h.prime(at.x, at.y, at.z)
    if (propOf(s, 'lit') === 'false' && propOf(s, 'waterlogged') !== 'true' && LIGHTS.test(NAME_BY_STATE[s])) h.set(at.x, at.y, at.z, withState(s, { lit: true }))
    const [x, y, z] = [at.x + at.nx, at.y + at.ny, at.z + at.nz]
    if (h.terrain.getBlock(x, y, z) === BlockType.air) h.set(x, y, z, fireState(h.terrain.placeWorld, x, y, z))
  }

  /** 恶魂的大火球（v30，原版 LargeFireball）：先是 6 点伤害，再炸一下、点火；关了 mobGriefing 只伤人，不炸方块也不点火 */
  private bigFireball(at: ThrownHit, t: ThrownItem): void {
    const { h } = this
    if (!('target' in at) && h.terrain.getBlock(at.x, at.y, at.z) === null) return // 飞到没加载的地方了
    const by = mobOf(t.owner)
    const byPlayer = this.byPlayer(t)
    const name = by instanceof Monster ? by.name : ''
    if ('target' in at && !this.onDragon(at, 6, t) && !rides(at.target)) {
      const m = mobOf(at.target)
      if (m) m.hurtBy('fireball', 6, { byPlayer, by: name || undefined })
      else h.personOf(at.target)?.hurtByMob({ name }, 'fireball', 6, null, by, { at: t.pos, by, projectile: true })
    }
    h.explode(t.pos.x, t.pos.y, t.pos.z, t.power, { fire: h.griefing(), keepBlocks: !h.griefing(), by: name, byPlayer })
  }

  /**
   * 凋灵的头颅（v41，原版 WitherSkull）：8 点伤害，打死了凋灵回 5 点血；普通难度凋零 II 10 秒，困难 40 秒。
   * 然后炸一下（1 级）；蓝色的把撞得碎的方块都当成 0.8 的抗性，黑曜石也炸得开
   */
  private skull(at: ThrownHit, t: ThrownItem): void {
    const { h } = this
    if (!('target' in at) && h.terrain.getBlock(at.x, at.y, at.z) === null) return
    const by = mobOf(t.owner)
    const name = by instanceof Monster ? by.name : ''
    if ('target' in at && !this.onDragon(at, 8, t) && !rides(at.target)) {
      const m = mobOf(at.target)
      const who = m ? null : h.personOf(at.target)
      const v = m?.vitals ?? who?.vitals
      const [type, n] = by ? (['wither_skull', 8] as const) : (['magic', 5] as const)
      if (m ? m.hurtBy(type, n, { by: name || undefined, byMob: by ?? undefined }) : who?.hurtByMob({ name }, type, n, null, by, { at: t.pos, by, projectile: true })) {
        if (v!.dead) by?.vitals.heal(5)
        const seconds = { peaceful: 0, easy: 0, normal: 10, hard: 40 }[h.difficulty()]
        if (seconds) v!.addEffect('wither', 1, seconds * 20)
      }
    }
    const cap = t.blue ? (x: number, y: number, z: number) => (breakable(NAME_BY_STATE[h.terrain.getBlock(x, y, z) ?? 0]) ? 0.8 : Infinity) : undefined
    h.explode(t.pos.x, t.pos.y, t.pos.z, 1, { fire: false, keepBlocks: !h.griefing(), by: name, byPlayer: false, mob: by ?? undefined, cap })
  }

  /** v35：火球打在龙、水晶、展示框上（水晶在 hurtByThrown 里已经炸了） */
  private onDragon(at: { target: ThrownTarget }, damage: number, t: ThrownItem): boolean {
    const o = at.target as { kind?: string; part?: DragonPart }
    o.part?.hurt('fireball', damage, { byPlayer: this.byPlayer(t) })
    return !!o.part || o.kind === 'end_crystal' || o.kind === 'item_frame'
  }

  // ---------------------------------------------------------------- 药水瓶

  /** 砸碎了（v26，原版 ThrownPotion.onHit） */
  shatter(t: ThrownItem, hit: ThrownHit): void {
    const { h } = this
    const at = { ...t.pos }
    const effects = potionEffects(t.stack)
    const color = potionColor(t.stack)
    const sc = h.personOf(t.owner)?.scripts ?? h.scripts()
    if (sc?.listens('splash') && sc.emit('splash', { ...at, item: itemInfo(t.stack)!, player: this.byPlayer(t) }).cancelled) return
    for (let i = 0; i < 40; i++) h.swirl(at.x, at.y, at.z, color, true)
    const living = h.drenched(t.owner)
    if (potionOf(t.stack) === WATER) {
      splashWater(at, living)
      if (!('target' in hit)) this.dowse(hit)
      return
    }
    if (!effects.length) return
    if (t.kind === 'lingering_potion') h.entities.clouds.push(new EffectCloud(at, effects, color))
    else splash(at, effects, living, 'target' in hit ? (mobOf(hit.target) ?? h.personOf(hit.target)?.player ?? null) : null)
  }

  /** 水瓶砸在方块上：浇灭那一面外面的火、砸中的这一格，和四周（原版 ThrownPotion.onHitBlock → dowseFire） */
  private dowse(at: BlockHit): void {
    const [x, y, z] = [at.x + at.nx, at.y + at.ny, at.z + at.nz]
    for (const [a, b, c] of [[x, y, z], [at.x, at.y, at.z], [x, y, z - 1], [x, y, z + 1], [x - 1, y, z], [x + 1, y, z]]) {
      const s = this.h.terrain.getBlock(a, b, c)
      if (s === null) continue
      if (isFire(s)) this.h.set(a, b, c, BlockType.air)
      else if (propOf(s, 'lit') === 'true' && LIGHTS.test(NAME_BY_STATE[s])) this.h.set(a, b, c, withState(s, { lit: false }))
    }
  }
}

const LIGHTS = /(campfire|candle|candle_cake)$/
