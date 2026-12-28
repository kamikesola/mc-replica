import { AABB, type Vec3 } from '../control/physics'
import { ItemEntity } from '../items/entities'
import { enchantLevel } from '../items/enchant'
import type { ItemStack } from '../items/items'
import { maxDamage } from '../items/tools'
import type { LootTables } from '../items/loot'
import type { SpawnedMob } from './spawn'
import { DYE, Mob, randomSheepColor, type MobSave, type MobWorld } from './mob'
import { Piglin } from './piglins'
import { Monster } from './monster'
import { Arrow, type ArrowWorld } from './arrow'
import { awardXp, ExperienceOrb, type OrbWorld } from './orb'
import { mixWool } from './breed'
import type { ThrownItem, ThrownWorld } from './thrown'
import type { EnderEye } from './enderEye'
import type { Drenched, EffectCloud } from './splash'
import type { MoverWorld } from './move'
import { PrimedTnt, TNT_FUSE } from './tnt'
import { FallingBlock, type FallingBlockWorld } from './fallingBlock'
import { dismountSpot, Minecart, type CartBody, type CartSave, type CartWorld } from './cart'
import { shouldDespawn, spawnMonsters, type NaturalWorld } from './natural'
import { createMob, loadMob } from './bestiary'
import { naturalSize, Slime } from './slime'
import { HOLDING, isAnimalKind, isMobKind, type MobKind } from './types'
import type { MadeMob } from '../terrain/worldgen/structure/piece'
import { Hoglin } from './hoglin'

/**
 * 所有动物（v11）：生成、每 tick、按区块存取、掉东西。
 *
 * 动物属于它脚下的区块：区块没加载（或者还没点亮）时，那里的动物存起来不动；区块回来了再放回去（原版的实体区块也是这样）。
 * 区块第一次生成时，Worker 在算光照的同时按原版放好动物（entity/spawn.ts）；放过的区块记下来，以后不再放。
 * 存档：每个区块的动物跟着区块的改动一起存（ChunkEdits.entities），有这个字段就说明这个区块放过动物了。
 * v11.1：怪物也在这里（晚上自己刷、离远了消失，见 natural.ts），还有骷髅射的箭（不存档）。
 */
export class EntityManager {
  mobs: Mob[] = []
  arrows: Arrow[] = []
  /** 经验球、扔出去的鸡蛋 / 雪球 / 附魔之瓶（v18，和箭一样不存档） */
  orbs: ExperienceOrb[] = []
  thrown: ThrownItem[] = []
  /** v34：飞着的末影之眼 */
  eyes: EnderEye[] = []
  /** 点着的 TNT（v21，也不存档） */
  tnts: PrimedTnt[] = []
  /** 正在往下掉的方块（v22；存档之前会先落地，见 settle） */
  falling: FallingBlock[] = []
  /** 药水云（v26，也不存档） */
  clouds: EffectCloud[] = []
  /** 矿车（v25），和动物一样跟着区块存 */
  carts: Minecart[] = []
  private storedCarts = new Map<string, CartSave[]>()
  /** 没加载的区块里的动物 */
  private stored = new Map<string, MobSave[]>()
  /** 放过动物的区块（第一次生成时放；读存档时有记录的也算） */
  private spawned = new Set<string>()
  /** 这次保存以后动物进出过的区块（要重新存） */
  private touched = new Set<string>()

  constructor(
    private readonly env: {
      /** 区块加载并且点亮了（动物可以动了；存着的动物可以放回来了） */
      ready(cx: number, cz: number): boolean
      /** 区块还在（没卸载）：不在了才把动物存起来。默认和 ready 一样 */
      loaded?(cx: number, cz: number): boolean
      /** 动物用的世界（Control 提供：方块、玩家在哪……） */
      world(): MobWorld
      /** 掉一个物品到地上 */
      addDrop(e: ItemEntity): void
      /** 战利品表（浏览器里是 items/lootLoader；没有就用最简单的表） */
      loot?: { tables: LootTables; has(): boolean; load(name: string): Promise<void> }
      /** v11.1：箭飞的时候看到的世界（方块、能射中的东西） */
      arrowWorld?(): ArrowWorld
      /** v18：经验球、投掷物看到的世界 */
      orbWorld?(): Omit<OrbWorld, 'orbs'>
      thrownWorld?(): ThrownWorld
      /** v34：末影之眼飞完了 */
      eyeDone?(e: EnderEye): void
      /** v26：会沾上药水的（玩家、生物）；死了的生物要从世界里拿走了（倒地动画放完） */
      living?(): Drenched[]
      gone?(m: Mob): void
      /** v21：TNT 看到的世界；炸了 */
      moverWorld?(): MoverWorld
      explodeTnt?(t: PrimedTnt): void
      /** v22：往下掉的方块看到的世界 */
      fallingWorld?(): FallingBlockWorld
      /** v25：矿车看到的世界（玩家也在 bodies 里；生物这里自己加） */
      cartWorld?(): Omit<CartWorld, 'carts' | 'bodies' | 'eject'> & { player(): CartBody | null; ejectPlayer(c: Minecart): void }
      /** v11.1：刷怪要的世界；返回 null 就不刷（比如还没出生） */
      natural?(): NaturalWorld | null
      /** v31：一只生物要变成别的了（离开下界的猪灵、疣猪兽）；返回 false 就不变（mod 拦下了） */
      mayConvert?(m: Mob, to: MobKind): boolean
    }
  ) {}

  /** 读存档：区块 → 动物；strays 是还没放过动物的区块里的生物（v18） */
  load(saved: Map<string, MobSave[]>, strays?: Map<string, MobSave[]>, carts?: Map<string, CartSave[]>): void {
    this.mobs = []
    this.arrows = []
    this.orbs = []
    this.thrown = []
    this.eyes = []
    this.tnts = []
    this.falling = []
    this.clouds = []
    this.carts = []
    this.storedCarts = new Map(carts)
    this.stored = new Map([...saved, ...(strays ?? [])])
    this.spawned = new Set(saved.keys())
    this.touched.clear()
  }

  wantsSpawn = (cx: number, cz: number): boolean => !this.spawned.has(`${cx},${cz}`)

  /**
   * Worker 算出来的区块生成动物：我们做了的（猪、牛、羊、鸡）放下去，别的（马、兔子……）先不要。
   * 羊的颜色、是不是幼崽原版用的是世界的随机数（finalizeSpawn），这里按同样的概率随机：一群里第一只总是大的，后面每只 5% 是幼崽
   */
  onSpawns = (cx: number, cz: number, list: SpawnedMob[], made: MadeMob[] = []): void => {
    const key = `${cx},${cz}`
    if (this.spawned.has(key)) return
    this.spawned.add(key)
    this.touched.add(key)
    for (const m of made) this.putMade(m)
    let first = true
    for (const s of list) {
      if (!isAnimalKind(s.type)) continue
      const m = new Mob(s.type, s.x, s.y, s.z, s.yaw)
      m.headYaw = m.prevHeadYaw = s.yaw
      if (s.type === 'sheep') m.color = randomSheepColor()
      if (!first && Math.random() < 0.05) {
        m.age = -24000
        m.syncBody()
      }
      first = false
      this.mobs.push(m)
    }
  }

  /**
   * 结构模板里自带的一只（v32，原版 StructureTemplate.placeEntities）：先按存着的来，再按“结构里刷的”打扮一遍
   * （猪灵不会变成小的、也不换武器，盔甲看运气）。不认识的种类不放
   */
  putMade(s: MadeMob): Mob | null {
    const kind = s.type.replace('minecraft:', '')
    if (!isMobKind(kind)) return null
    const m = createMob(kind, s.x, s.y, s.z, s.yaw)
    const n = s.nbt
    if (Number(n.Age ?? 0) < 0 || n.IsBaby) {
      m.age = Math.min(Number(n.Age ?? -24000), -1) || -24000
      m.syncBody()
    }
    const item = (o: unknown): ItemStack | null => ((o as { id?: string })?.id ? { item: (o as { id: string }).id, count: Number((o as { count?: number }).count ?? 1) } : null)
    if (m.gear) {
      const [main, off] = (n.HandItems ?? []) as unknown[]
      m.gear.main = item(main) ?? m.gear.main
      m.gear.off = item(off)
      ;((n.ArmorItems ?? []) as unknown[]).forEach((a, i) => (m.gear!.armor[i] = item(a)))
    }
    if (m instanceof Piglin) {
      m.cannotHunt = !!n.CannotHunt
      m.outfit(Math.random, true)
    } else m.outfit(Math.random)
    if (m instanceof Hoglin) m.cannotBeHunted = !!n.CannotBeHunted
    if (m instanceof Slime) m.setSize(Number(n.Size ?? 0) + 1)
    if (kind === 'sheep') m.color = Number(n.Color ?? 0)
    m.kept = !!n.PersistenceRequired
    this.mobs.push(m)
    this.touched.add(chunkKey(m.pos))
    return m
  }

  /** 新放一只（刷怪蛋、繁殖……；现在只有调试用：浏览器控制台里 game.control.entities.summon('zombie', x, y, z)） */
  summon(kind: MobKind, x: number, y: number, z: number, yaw = 0): Mob {
    const m = createMob(kind, x, y, z, yaw)
    if (kind === 'sheep') m.color = randomSheepColor()
    if (m instanceof Slime) m.setSize(naturalSize(Math.random))
    m.outfit(Math.random)
    this.mobs.push(m)
    return m
  }

  /** v29：刷怪笼刷出来的（已经在 mobs 里了）：记下它在哪个区块，好存档 */
  touch(m: Mob): void {
    this.touched.add(chunkKey(m.pos))
  }

  /**
   * v30：猪被雷劈成僵尸猪灵（原版 Mob.convertTo）：原地换一只，大小不变；kept：以后不会自己消失。
   * v31：手里、身上的东西带过去，背包里的掉在地上
   */
  convert(m: Mob, kind: MobKind, kept = true): Mob {
    const o = createMob(kind, m.pos.x, m.pos.y, m.pos.z, m.yaw)
    o.headYaw = o.prevHeadYaw = m.headYaw
    if (m.isBaby) {
      o.age = -1
      o.syncBody()
    }
    o.vitals.absorption = m.vitals.absorption
    for (const [k, e] of m.vitals.effects) o.vitals.effects.set(k, e)
    o.kept = kept
    if (m.gear) {
      o.gear = { ...m.gear }
      // 正看着的金子掉在地上（原版 PiglinAi.cancelAdmiring）
      if (m.gear.off && m instanceof Piglin && m.admiring) {
        this.spawnAt(m.pos, m.gear.off)
        o.gear.off = null
      }
    }
    for (const st of m.belongings) this.spawnAt(m.pos, st)
    this.mobs = this.mobs.map((x) => (x === m ? o : x))
    this.touched.add(chunkKey(m.pos))
    return o
  }

  /** v28：走进传送门了：从这个世界拿走（不算死，不掉东西） */
  take(m: Mob): void {
    this.mobs = this.mobs.filter((o) => o !== m)
    this.touched.add(chunkKey(m.pos))
  }

  tick(): void {
    const world = this.env.world()
    this.loadCarts()
    // 区块回来了：放回去
    for (const [key, list] of this.stored) {
      const [cx, cz] = key.split(',').map(Number)
      if (!this.env.ready(cx, cz) || list.length === 0) continue
      for (const s of list) this.mobs.push(loadMob(s))
      this.stored.set(key, [])
    }
    const alive: Mob[] = []
    for (const m of this.mobs) {
      const key = chunkKey(m.pos)
      const [cx, cz] = keyXZ(key)
      // v25：坐在矿车上的跟着车存，见 tickCarts
      if (!(this.env.loaded ?? this.env.ready)(cx, cz)) {
        // 区块卸载了：存起来
        if (!m.dead && !m.riding) {
          const l = this.stored.get(key) ?? []
          l.push(m.toJSON())
          this.stored.set(key, l)
        }
        this.touched.add(key)
        continue
      }
      // 区块在但还没点亮（刚生成、或者在重算）：先不动
      if (!this.env.ready(cx, cz)) {
        alive.push(m)
        continue
      }
      m.tick(world)
      // 死了就掉东西（原版在 die 的那一刻掉；被打死发生在 tick 外面，所以在这里统一看）。苦力怕炸了不算死，不掉
      if (m.dead && !m.looted) {
        m.looted = true
        this.dropLoot(m)
        m.dropsOnDeath(world)
        // v18：被玩家打死的（最后一次挨玩家打是 100 tick 内）给经验
        if (m.killedByPlayer) this.dropXp(m.pos.x, m.pos.y, m.pos.z, m.xpReward(world.random))
      }
      // 怪物离远了、和平模式：消失（v11.1）
      if (m instanceof Monster && !m.dead && !m.removed && world.hostile && shouldDespawn(m, world.player, world.hostile.difficulty, world.random)) m.removed = true
      if (m.removed) {
        if (m.dead) {
          alive.push(...m.offspring(world.random)) // v27：史莱姆分裂
          this.env.gone?.(m)
        }
        this.touched.add(key)
        continue
      }
      const nk = chunkKey(m.pos)
      if (nk !== key) this.touched.add(key).add(nk)
      alive.push(m)
    }
    this.mobs = alive
    // v31：离开下界的猪灵、疣猪兽变了；刚变过去有 10 秒反胃
    for (const m of alive) {
      if (!m.becoming || m.dead) continue
      const to = m.becoming
      if (this.env.mayConvert?.(m, to) === false) {
        m.stay()
        continue
      }
      this.convert(m, to, m.kept).vitals.addEffect('nausea', 0, 200)
    }
    this.tickCarts()

    // v11.1：箭
    if (this.arrows.length && this.env.arrowWorld) {
      const aw = this.env.arrowWorld()
      for (const a of this.arrows) a.tick(aw)
      this.arrows = this.arrows.filter((a) => !a.removed)
    }
    // v18：扔出去的东西、经验球
    if (this.thrown.length && this.env.thrownWorld) {
      const tw = this.env.thrownWorld()
      for (const t of this.thrown) {
        // v30：火球没有重力，飞到没加载的地方就算了（原版也是直接去掉）
        if (t.isFire && !this.env.ready(Math.floor(t.pos.x / 16), Math.floor(t.pos.z / 16))) t.removed = true
        else t.tick(tw)
      }
      this.thrown = this.thrown.filter((t) => !t.removed)
    }
    // v34：末影之眼
    if (this.eyes.length) {
      for (const e of this.eyes) {
        e.tick()
        if (e.done) this.env.eyeDone?.(e)
      }
      this.eyes = this.eyes.filter((e) => !e.done)
    }
    // v26：药水云
    if (this.clouds.length && this.env.living) {
      const living = this.env.living()
      for (const c of this.clouds) if (this.env.ready(Math.floor(c.pos.x / 16), Math.floor(c.pos.z / 16))) c.tick(living)
      this.clouds = this.clouds.filter((c) => !c.removed)
    }
    // v21：点着的 TNT（炸的时候会点着别的，加在后面，下一 tick 才动）
    if (this.tnts.length && this.env.moverWorld) {
      const w = this.env.moverWorld()
      for (const t of [...this.tnts]) if (this.env.ready(Math.floor(t.pos.x / 16), Math.floor(t.pos.z / 16)) && t.tick(w)) this.env.explodeTnt?.(t)
      this.tnts = this.tnts.filter((t) => !t.removed)
    }
    // v22：往下掉的方块
    if (this.falling.length && this.env.fallingWorld) {
      const w = this.env.fallingWorld()
      for (const f of [...this.falling]) if (this.env.ready(Math.floor(f.pos.x / 16), Math.floor(f.pos.z / 16))) f.tick(w)
      this.falling = this.falling.filter((f) => !f.removed)
    }
    if (this.orbs.length && this.env.orbWorld) {
      const ow = { ...this.env.orbWorld(), orbs: this.orbs }
      for (const o of this.orbs) if (!o.removed && this.env.ready(Math.floor(o.pos.x / 16), Math.floor(o.pos.z / 16))) o.tick(ow)
      this.orbs = this.orbs.filter((o) => !o.removed)
    }
    // v11.1：刷怪
    const nw = this.env.natural?.()
    if (nw) for (const m of spawnMonsters(nw)) this.touched.add(chunkKey(m.pos))
  }

  // ---------------------------------------------------------------- 矿车（v25）

  /** 区块回来了：把车（和坐在上面的）放回去 */
  private loadCarts(): void {
    for (const [key, list] of this.storedCarts) {
      const [cx, cz] = keyXZ(key)
      if (!this.env.ready(cx, cz)) continue
      this.storedCarts.delete(key)
      for (const s of list) this.addCart(s)
    }
  }
  private addCart(s: CartSave): void {
    const c = Minecart.load(s)
    this.carts.push(c)
    if (!s.rider) return
    const m = loadMob(s.rider)
    this.mobs.push(m)
    c.rider = m
    m.riding = c
  }
  private cartJSON(c: Minecart): CartSave {
    const m = this.riderOf(c)
    return m && !m.dead ? { ...c.toJSON(), rider: m.toJSON() } : c.toJSON()
  }
  /** 坐在上面的生物（坐着的是玩家返回 null） */
  riderOf(c: Minecart): Mob | null {
    return c.rider instanceof Mob ? c.rider : null
  }

  private tickCarts(): void {
    const env = this.env.cartWorld?.()
    if (!env || !this.carts.length) return
    const w = this.cartWorld(env)
    // 生物、玩家挤到车（原版 LivingEntity.pushEntities）；谁动谁推，所以在车走之前
    const player = env.player()
    for (const c of this.carts) {
      const box = c.box
      for (const b of [...(player ? [player] : []), ...this.mobBodies(box)]) if (b.box.intersects(box) && c.rider !== b.key) c.pushAway(b)
    }
    const alive: Minecart[] = []
    for (const c of [...this.carts]) {
      const key = chunkKey(c.pos)
      const [cx, cz] = keyXZ(key)
      if (!(this.env.loaded ?? this.env.ready)(cx, cz) && !(c.rider && !this.riderOf(c))) {
        // 区块卸载了：连坐着的一起存起来（玩家坐着的不会走到没加载的地方）
        this.storedCarts.set(key, [...(this.storedCarts.get(key) ?? []), this.cartJSON(c)])
        this.touched.add(key)
        const m = this.riderOf(c)
        if (m) this.mobs = this.mobs.filter((o) => o !== m)
        c.removed = true
        continue
      }
      if (this.env.ready(cx, cz) && !c.removed) c.tick(w)
      this.touched.add(key).add(chunkKey(c.pos))
      if (!c.removed) alive.push(c)
    }
    // 走的时候可能又放了新的（发射器、mod）
    this.carts = [...alive, ...this.carts.filter((c) => !c.removed && !alive.includes(c))]
    this.seatRiders(w)
  }

  /** 坐着的跟着车走；车没了、人没了就分开 */
  private seatRiders(w: CartWorld): void {
    for (const c of this.carts) {
      const m = this.riderOf(c)
      if (!m) continue
      if (m.dead || m.removed || (m.riding && m.riding !== c)) c.rider = null
      else m.riding = c
    }
    for (const m of this.mobs) {
      const c = m.riding
      if (!c) continue
      if (c.removed || c.rider !== m) {
        this.leaveCart(m, c, w)
        continue
      }
      // 僵尸、骷髅坐得低，牛羊鸡是站在车里的（原版 EntityType 的 ridingOffset）
      m.body.pos = c.seat(/^(zombie|skeleton)$/.test(m.kind) ? Math.fround(0.7) * m.scale : 0)
      m.body.velocity = { x: 0, y: 0, z: 0 }
      m.vitals.fallDistance = 0
    }
  }
  private leaveCart(m: Mob, c: Minecart, w: CartWorld): void {
    if (c.rider === m) c.rider = null
    m.riding = null
    m.boardingCooldown = 60
    const b = m.body.body
    if (!m.dead) m.body.pos = c.removed ? { ...m.pos, y: Math.max(m.pos.y, c.pos.y) } : dismountSpot(w, c, b.width, [b.height])
  }

  private *mobBodies(region: AABB): Iterable<CartBody> {
    for (const m of this.mobs) {
      if (m.dead) continue
      const box = AABB.body(m.pos, m.body.body.width, m.body.body.height)
      if (box.intersects(region)) yield { key: m, box, pos: m.pos, velocity: m.body.velocity, rides: true, riding: !!m.riding, tired: m.boardingCooldown > 0 }
    }
  }
  private cartWorld(env: ReturnType<NonNullable<EntityManager['env']['cartWorld']>>): CartWorld {
    const w: CartWorld = {
      ...env,
      minY: env.minY,
      carts: this.carts,
      bodies: (region) => {
        const p = env.player()
        return [...(p && p.box.intersects(region) ? [p] : []), ...this.mobBodies(region)]
      },
      eject: (c, who) => (who instanceof Mob ? this.leaveCart(who, c, w) : env.ejectPlayer(c))
    }
    return w
  }

  /** 打、炸、射矿车 */
  hurtCart(c: Minecart, amount: number, by: { creative?: boolean; ignites?: boolean; blast?: number } = {}): void {
    const env = this.env.cartWorld?.()
    if (!env) return
    const w = this.cartWorld(env)
    if (by.blast !== undefined && c.kind === 'tnt_minecart') c.detonate(w, by.blast)
    else c.hurt(w, amount, by)
    if (!c.removed) return
    this.carts = this.carts.filter((o) => o !== c)
    this.touched.add(chunkKey(c.pos))
    this.seatRiders(w)
  }

  /** 准星对着的矿车 */
  pickCart(eye: Vec3, dir: Vec3, maxDist: number, except: object | null = null): { cart: Minecart; dist: number } | null {
    let best: { cart: Minecart; dist: number } | null = null
    for (const c of this.carts) {
      if (c.removed || (except && c.rider === except)) continue
      const t = rayBox(eye, dir, c.box)
      if (t !== null && t <= maxDist && (!best || t < best.dist)) best = { cart: c, dist: t }
    }
    return best
  }

  /** 一个区块里的矿车 */
  saveCarts(key: string): CartSave[] {
    return [...(this.storedCarts.get(key) ?? []), ...this.carts.filter((c) => !c.removed && chunkKey(c.pos) === key).map((c) => this.cartJSON(c))]
  }

  /**
   * 存档前：还在半空的方块一口气掉到底（方块已经从世界里拿掉了，实体又不存，不落地就没了）。
   * 平时的自动保存会等它们掉完再存（game.ts），走到这里的只有关页面的那一刻
   */
  settle(): void {
    if (!this.falling.length || !this.env.fallingWorld) return
    const w = this.env.fallingWorld()
    // 落地会带动上面的，不过那些还是方块，照样存得下来
    for (const f of [...this.falling]) for (let i = 0; i < 601 && !f.removed; i++) f.tick(w)
    this.falling = []
  }

  /** 现在有多少只怪物（F3 用） */
  get monsterCount(): number {
    let n = 0
    for (const m of this.mobs) if (m instanceof Monster && !m.dead) n++
    return n
  }

  /** 这一格的 TNT 点着了（v21）；fuse 不写是 80 tick */
  primeTnt(x: number, y: number, z: number, fuse = TNT_FUSE, byPlayer = false): PrimedTnt {
    const t = new PrimedTnt(x + 0.5, y, z + 0.5, fuse, undefined, byPlayer)
    this.tnts.push(t)
    return t
  }

  // ---------------------------------------------------------------- 经验、繁殖（v18）

  /** 掉经验：拆成几个球（原版 ExperienceOrb.award） */
  dropXp(x: number, y: number, z: number, amount: number): void {
    awardXp(this.orbs, x, y, z, amount)
  }

  /** 8 格内能生宝宝的对象里最近的（原版 BreedGoal.getFreePartner）：同种、也在求爱、没在恐慌 */
  findMate(m: Mob): Mob | null {
    let best: Mob | null = null
    let bd = 64
    for (const o of this.mobs) {
      if (o === m || o.kind !== m.kind || o.love <= 0 || o.dead || o.panicking) continue
      const d = (o.pos.x - m.pos.x) ** 2 + (o.pos.y - m.pos.y) ** 2 + (o.pos.z - m.pos.z) ** 2
      if (d <= bd) {
        bd = d
        best = o
      }
    }
    return best
  }

  /** 生宝宝（原版 Animal.spawnChildFromBreeding）：爸妈冷却 5 分钟，宝宝 20 分钟长大，掉 1..7 点经验 */
  breed(a: Mob, b: Mob, random: () => number = Math.random): Mob {
    const baby = this.summonBaby(a.kind, a.pos.x, a.pos.y, a.pos.z, 0)
    if (a.kind === 'sheep') baby.color = mixWool(a.color, b.color, random)
    a.age = b.age = 6000
    a.love = b.love = 0
    // 原版这里直接放一个球，不拆
    this.orbs.push(new ExperienceOrb(a.pos.x, a.pos.y, a.pos.z, 1 + Math.floor(random() * 7)))
    return baby
  }

  /** 放一只幼崽 */
  summonBaby(kind: MobKind, x: number, y: number, z: number, yaw: number): Mob {
    const m = this.summon(kind, x, y, z, yaw)
    m.age = -24000
    m.syncBody()
    return m
  }

  // ---------------------------------------------------------------- 掉东西

  /** 死了：按战利品表掉东西（没有战利品表时用一张最简单的表代替） */
  private async dropLoot(m: Mob): Promise<void> {
    if (m.isBaby && (!(m instanceof Monster) || m instanceof Hoglin)) return // 幼崽不掉东西（原版 Animal 的 shouldDropLoot；小僵尸照样掉）
    const ctx = { kind: m.kind, onFire: m.onFire, color: DYE[m.color], sheared: m.sheared, killedByPlayer: m.killedByPlayer, weapon: m.hitWith?.weapon, melee: m.hitWith?.melee, size: m instanceof Slime ? m.size : undefined }
    let stacks: ItemStack[] | null = null
    const loot = this.env.loot
    if (loot?.has()) {
      await loot.load(`minecraft:entities/${m.kind}`)
      stacks = loot.tables.entityDrops(`minecraft:entities/${m.kind}`, ctx)
    }
    stacks ??= fallbackDrops(m)
    stacks.push(...gearDrops(m, Math.random))
    for (const st of stacks) this.spawnAt(m.pos, st)
  }

  /** 原版 Entity.spawnAtLocation：生物脚下，随机一点水平速度、向上 0.2，10 tick 后能捡 */
  private spawnAt(p: Vec3, st: ItemStack, extra?: Vec3): void {
    const v = { x: Math.random() * 0.2 - 0.1, y: 0.2, z: Math.random() * 0.2 - 0.1 }
    if (extra) {
      v.x += extra.x
      v.y += extra.y
      v.z += extra.z
    }
    this.env.addDrop(new ItemEntity(st, { x: p.x, y: p.y + (extra ? 1 : 0), z: p.z }, v, 10))
  }

  /** 剪羊毛（原版 Sheep.shear）：剪过了，按 shearing 表掉 1~3 块毛，每块多一点随机的速度 */
  async shear(m: Mob): Promise<void> {
    m.sheared = true
    let stacks: ItemStack[] | null = null
    const loot = this.env.loot
    if (loot?.has()) {
      await loot.load('minecraft:shearing/sheep')
      stacks = loot.tables.entityDrops('minecraft:shearing/sheep', { kind: 'sheep', onFire: m.onFire, color: DYE[m.color], sheared: false })
    }
    stacks ??= [{ item: `minecraft:${DYE[m.color]}_wool`, count: 1 + Math.floor(Math.random() * 3) }]
    for (const st of stacks)
      for (let i = 0; i < st.count; i++) {
        const r = Math.random
        this.spawnAt(m.pos, { item: st.item, count: 1 }, { x: (r() - r()) * 0.1, y: r() * 0.05, z: (r() - r()) * 0.1 })
      }
  }

  // ---------------------------------------------------------------- 选中

  /**
   * 准星对着的生物（原版 ProjectileUtil.getEntityHitResult）：视线和每只生物的碰撞箱求交，取最近的。
   * maxDist 是攻击距离（原版 entity_interaction_range = 3）；被方块挡住的不算（调用方把 maxDist 截到方块那里）
   */
  pick(eye: Vec3, dir: Vec3, maxDist: number): { mob: Mob; dist: number } | null {
    let best: { mob: Mob; dist: number } | null = null
    for (const m of this.mobs) {
      if (m.dead) continue
      const b = m.body.body
      const box = AABB.body(m.pos, b.width, b.height)
      const t = rayBox(eye, dir, box)
      if (t !== null && t <= maxDist && (!best || t < best.dist)) best = { mob: m, dist: t }
    }
    return best
  }

  /** v30：准星对着的大火球：碰撞箱四面各放宽 1 格（原版 getPickRadius），所以不用打得很准 */
  pickBall(eye: Vec3, dir: Vec3, maxDist: number): { ball: ThrownItem; dist: number } | null {
    let best: { ball: ThrownItem; dist: number } | null = null
    for (const t of this.thrown) {
      if (t.removed || t.kind !== 'fireball') continue
      const { x, y, z } = t.pos
      const d = rayBox(eye, dir, new AABB(x - 1.5, y - 1, z - 1.5, x + 1.5, y + 2, z + 1.5))
      if (d !== null && d <= maxDist && (!best || d < best.dist)) best = { ball: t, dist: d }
    }
    return best
  }

  // ---------------------------------------------------------------- 存档

  /** 存档前：动物在的区块都要重新存 */
  dirtyKeys(): string[] {
    for (const m of [...this.mobs, ...this.carts]) this.touched.add(chunkKey(m.pos))
    const out = [...this.touched]
    this.touched.clear()
    return out
  }

  /** 一个区块现在的动物；没放过动物的区块返回 undefined */
  save(key: string): MobSave[] | undefined {
    return this.spawned.has(key) ? this.mobsIn(key) : undefined
  }

  /**
   * 还没放过动物的区块里的生物（v18）：鸡蛋砸出来的小鸡落在还没点亮的区块里；导入的原版存档从来不放动物，里面的全走这里
   * （以前这些都不存，重新加载就没了）。空的也返回，好盖掉上次存的
   */
  strays(key: string): MobSave[] | undefined {
    return this.spawned.has(key) ? undefined : this.mobsIn(key)
  }

  private mobsIn(key: string): MobSave[] {
    const live = this.mobs.filter((m) => !m.dead && !m.riding && chunkKey(m.pos) === key).map((m) => m.toJSON())
    return [...(this.stored.get(key) ?? []), ...live]
  }
}

const chunkKey = (p: Vec3) => `${Math.floor(p.x / 16)},${Math.floor(p.z / 16)}`
const keyXZ = (k: string) => k.split(',').map(Number) as [number, number]

/** 没有战利品表（公开版的 demo）时的最简单的表：数量范围和原版的表一样，着火掉熟的 */
function fallbackDrops(m: Mob): ItemStack[] {
  // v19：抢夺每级多掉 0..1；火焰附加的剑亲手打死的掉熟肉
  const weapon = m.killedByPlayer ? (m.hitWith?.weapon ?? null) : null
  const looting = enchantLevel(weapon, 'looting')
  const n = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1)) + Math.round(looting * Math.random())
  const hot = m.onFire || (!!m.hitWith?.melee && enchantLevel(weapon, 'fire_aspect') > 0)
  const meat = (raw: string, cooked: string) => (hot ? cooked : raw)
  const out: ItemStack[] = []
  if (m.kind === 'pig') out.push({ item: meat('minecraft:porkchop', 'minecraft:cooked_porkchop'), count: n(1, 3) })
  if (m.kind === 'cow') out.push({ item: 'minecraft:leather', count: n(0, 2) }, { item: meat('minecraft:beef', 'minecraft:cooked_beef'), count: n(1, 3) })
  if (m.kind === 'chicken') out.push({ item: 'minecraft:feather', count: n(0, 2) }, { item: meat('minecraft:chicken', 'minecraft:cooked_chicken'), count: n(1, 1) })
  if (m.kind === 'sheep') {
    out.push({ item: meat('minecraft:mutton', 'minecraft:cooked_mutton'), count: n(1, 2) })
    if (!m.sheared) out.push({ item: `minecraft:${DYE[m.color]}_wool`, count: 1 })
  }
  // v11.1：怪物（稀有掉落：被玩家打死时 2.5% 的概率掉铁锭 / 胡萝卜 / 马铃薯之一）
  if (m.kind === 'zombie') {
    out.push({ item: 'minecraft:rotten_flesh', count: n(0, 2) })
    if (m.killedByPlayer && Math.random() < (looting ? 0.025 + looting * 0.01 : 0.025)) out.push({ item: ['minecraft:iron_ingot', 'minecraft:carrot', hot ? 'minecraft:baked_potato' : 'minecraft:potato'][Math.floor(Math.random() * 3)], count: 1 })
  }
  if (m.kind === 'skeleton') out.push({ item: 'minecraft:arrow', count: n(0, 2) }, { item: 'minecraft:bone', count: n(0, 2) })
  if (m.kind === 'creeper') out.push({ item: 'minecraft:gunpowder', count: n(0, 2) })
  if (m.kind === 'spider') {
    out.push({ item: 'minecraft:string', count: n(0, 2) })
    if (m.killedByPlayer) out.push({ item: 'minecraft:spider_eye', count: n(-1, 1) })
  }
  // v27：只有最小的史莱姆掉黏液球；女巫随机 1..3 样（木棍的机会是别的两倍），外加 4..8 个红石粉
  if (m.kind === 'slime' && (m as Slime).tiny) out.push({ item: 'minecraft:slime_ball', count: n(0, 2) })
  if (m.kind === 'witch') {
    const list = ['glowstone_dust', 'sugar', 'spider_eye', 'glass_bottle', 'gunpowder', 'stick', 'stick']
    for (let k = 1 + Math.floor(Math.random() * 3); k > 0; k--) out.push({ item: `minecraft:${list[Math.floor(Math.random() * list.length)]}`, count: n(0, 2) })
    out.push({ item: 'minecraft:redstone', count: n(4, 8) })
  }
  if (m.kind === 'enderman') out.push({ item: 'minecraft:ender_pearl', count: n(0, 1) })
  if (m.kind === 'blaze' && m.killedByPlayer) out.push({ item: 'minecraft:blaze_rod', count: n(0, 1) }) // v29：别的怎么死都不掉
  // v30
  const rare = () => m.killedByPlayer && Math.random() < 0.025 + looting * 0.01
  if (m.kind === 'zombified_piglin') {
    out.push({ item: 'minecraft:rotten_flesh', count: n(0, 1) }, { item: 'minecraft:gold_nugget', count: n(0, 1) })
    if (rare()) out.push({ item: 'minecraft:gold_ingot', count: 1 })
  }
  if (m.kind === 'wither_skeleton') {
    out.push({ item: 'minecraft:coal', count: n(-1, 1) }, { item: 'minecraft:bone', count: n(0, 2) })
    if (rare()) out.push({ item: 'minecraft:wither_skeleton_skull', count: 1 })
  }
  if (m.kind === 'magma_cube' && !(m as Slime).tiny) out.push({ item: 'minecraft:magma_cream', count: n(-2, 1) })
  if (m.kind === 'ghast') out.push({ item: 'minecraft:ghast_tear', count: n(0, 1) }, { item: 'minecraft:gunpowder', count: n(0, 2) })
  // v31：猪灵只掉身上的（gearDrops）
  if (m.kind === 'hoglin') out.push({ item: meat('minecraft:porkchop', 'minecraft:cooked_porkchop'), count: n(2, 4) }, { item: 'minecraft:leather', count: n(0, 1) })
  if (m.kind === 'zoglin') out.push({ item: 'minecraft:rotten_flesh', count: n(1, 3) })
  return out.filter((s) => s.count > 0)
}

/**
 * 手里的东西（v30，原版 Mob.dropCustomDeathLoot）：被玩家打死的 8.5% 掉下来，抢夺每级多 1%；多半快坏了。
 * 损耗 = 耐久 − 随机(1 + 随机(耐久 − 3))
 */
export function heldDrop(m: Pick<Mob, 'kind' | 'killedByPlayer' | 'hitWith'>, random: () => number, held?: ItemStack): ItemStack | null {
  const item = held?.item ?? HOLDING[m.kind]
  if (!item || !m.killedByPlayer || random() >= 0.085 + enchantLevel(m.hitWith?.weapon ?? null, 'looting') * 0.01) return null
  const max = maxDamage(item)
  if (!max) return held ?? { item, count: 1 }
  const k = Math.floor(random() * Math.max(max - 3, 1))
  return { ...held, item, count: 1, damage: max - Math.floor(random() * (1 + k)) }
}
/** v31：身上所有的：捡来的一定掉、原样掉；自己带的和 heldDrop 一样看运气；背包里的全掉 */
export function gearDrops(m: Mob, random: () => number): ItemStack[] {
  const g = m.gear
  if (!g) return [heldDrop(m, random)].filter((s) => s !== null)
  const out: (ItemStack | null)[] = []
  const slots = [['main', g.main], ['off', g.off], ...g.armor.map((s, i) => [i, s] as const)] as [keyof typeof g.sure, ItemStack | null][]
  for (const [k, st] of slots) if (st) out.push(g.sure[k] ? st : heldDrop(m, random, st))
  return [...out.filter((s) => s !== null), ...m.belongings]
}

/** 射线和盒子求交（slab 法），返回距离；起点在盒子里返回 0 */
export function rayBox(o: Vec3, d: Vec3, b: AABB): number | null {
  let t0 = 0
  let t1 = Infinity
  for (const [oa, da, lo, hi] of [
    [o.x, d.x, b.minX, b.maxX],
    [o.y, d.y, b.minY, b.maxY],
    [o.z, d.z, b.minZ, b.maxZ]
  ]) {
    if (Math.abs(da) < 1e-12) {
      if (oa < lo || oa > hi) return null
      continue
    }
    let a = (lo - oa) / da
    let c = (hi - oa) / da
    if (a > c) [a, c] = [c, a]
    t0 = Math.max(t0, a)
    t1 = Math.min(t1, c)
    if (t0 > t1) return null
  }
  return t0
}
