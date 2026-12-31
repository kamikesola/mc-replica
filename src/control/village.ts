import { createMob } from '../entity/bestiary'
import type { Mob, MobWorld } from '../entity/mob'
import type { MobKind } from '../entity/types'
import { TradeMenu } from '../items/tradeMenu'
import { itemInfo, type TradeInfo } from '../mod/script'
import { soundAt } from '../sound/bus'
import { BLOCK_OF, NAME_BY_BLOCK, parseState, propOf } from '../terrain/blocks'
import { golemAt, IronGolem } from '../village/golem'
import { snowmanAt } from '../village/snowman'
import type { Place, Poi } from '../village/poi'
import { isSeller, type Seller } from '../village/shop'
import { price, type Offer } from '../village/trades'
import { Villager } from '../village/villager'
import type { VillageWorld } from '../village/village'
import { ZombieVillager } from '../village/zombieVillager'
import type { Me } from './me'
import { noCollision, type ShapeFn, type Vec3 } from './physics'

export interface VillageHost {
  /** 这个人叫什么 */
  id: string
  world(): MobWorld
  shape: ShapeFn
}
/** 种子 → 种出来的庄稼 */
const CROPS: Record<string, string> = { wheat_seeds: 'wheat', potato: 'potatoes', carrot: 'carrots', beetroot_seeds: 'beetroots', torchflower_seeds: 'torchflower_crop' }
/** 试几次、水平多远、上下多远（原版 SpawnUtil 叫铁傀儡用的数） */
const [TRIES, SPREAD, HEIGHT] = [10, 8, 6]

/**
 * 村子和人打交道的那一头（v40）：右键村民开张、敲钟、搭铁傀儡、治僵尸村民，和村民要世界帮的忙（VillageWorld）。
 */
export class Village implements VillageWorld {
  /** 打开交易界面（ui） */
  onOpen: ((m: TradeMenu) => void) | null = null

  constructor(
    private readonly me: Me,
    private readonly h: VillageHost
  ) {}

  get poi(): Poi {
    return this.me.terrain.poi
  }
  get now(): number {
    return this.me.terrain.gameTick
  }
  get day(): number {
    return this.me.terrain.dayTime
  }
  biome(at: Vec3): string | null {
    return this.me.terrain.climateAt(Math.floor(at.x), Math.floor(at.z))?.id ?? null
  }
  xp(at: Vec3, n: number): void {
    this.me.entities.dropXp(at.x, at.y, at.z, n)
  }

  // ---------------------------------------------------------------- 右键

  /** 右键这一只；做了什么返回 true */
  use(m: Mob): boolean {
    const { held } = this.me
    if (isSeller(m)) return held?.item !== `minecraft:${m.kind}_spawn_egg` && this.visit(m)
    if (m instanceof IronGolem && held?.item === 'minecraft:iron_ingot') {
      if (!m.repair()) return false
      this.take1()
      return true
    }
    if (m instanceof ZombieVillager && held?.item === 'minecraft:golden_apple') {
      if (m.cure(this.h.id, Math.random)) this.take1()
      return true
    }
    return false
  }
  private take1(): void {
    if (this.me.mode === 'survival') this.me.inventory.take(this.me.slot, 1)
  }
  private visit(v: Seller): boolean {
    const hero = this.me.vitals.effects.get('hero_of_the_village')
    const s = this.me.scripts
    if (s?.listens('tradeOpen') && s.emit('tradeOpen', { entity: `minecraft:${v.kind}`, profession: v.job, level: v.level, ...v.pos }).cancelled) return true
    if (!this.onOpen) return true // v42：没有人坐在键盘前，不占着村民
    if (!v.serve(this.h.id, hero ? hero.amplifier : null)) return !v.dead && !(v instanceof Villager && v.asleep)
    this.onOpen(new TradeMenu(v, this.me.inventory.slots, (o) => this.sold(v, o)))
    return true
  }
  /** 做成一笔 */
  private sold(v: Seller, o: Offer): void {
    v.sold(o, this.h.world())
    const s = this.me.scripts
    if (s?.listens('trade')) s.emit('trade', { entity: `minecraft:${v.kind}`, profession: v.job, level: v.level, ...v.pos, paid: [{ ...o.a, count: price(o) }, o.b].filter((x) => !!x).map((x) => itemInfo(x)!), got: itemInfo(o.sell)! })
  }
  /** 找到工作了 */
  hired(m: Mob, job: string): void {
    const s = this.me.scripts
    if (s?.listens('hire')) s.emit('hire', { entity: `minecraft:${m.kind}`, profession: job, ...m.pos })
  }

  // ---------------------------------------------------------------- 钟

  /** 右键钟（原版 BellBlock.onHit）：得敲在侧面、敲在能晃的那两面，太靠上（架子上）不行 */
  useBell(x: number, y: number, z: number, n: { nx: number; ny: number; nz: number }, hitY: number): boolean {
    const s = this.me.terrain.getBlock(x, y, z)
    if (s === null || NAME_BY_BLOCK[BLOCK_OF[s]] !== 'minecraft:bell') return false
    if (n.ny !== 0 || hitY - y > 0.8124) return false
    const along = /north|south/.test(propOf(s, 'facing')!) ? 'z' : 'x'
    const hit = n.nz !== 0 ? 'z' : 'x'
    const on = propOf(s, 'attachment')
    if (on !== 'ceiling' && (on === 'floor') !== (along === hit)) return false
    this.ring({ x, y, z })
    return true
  }
  ring(p: Pick<Place, 'x' | 'y' | 'z'>): void {
    soundAt('block.bell.use', p.x, p.y, p.z, 2, 1)
    for (const m of this.me.entities.mobs) if (m instanceof Villager && !m.dead && (m.pos.x - p.x - 0.5) ** 2 + (m.pos.y - p.y - 0.5) ** 2 + (m.pos.z - p.z - 0.5) ** 2 < 32 * 32) m.brain.set('heard_bell_time', this.now)
  }

  // ---------------------------------------------------------------- 村民要的

  golem(at: Vec3): boolean {
    const r = (n: number) => Math.floor(Math.random() * (2 * n + 1)) - n
    for (let i = 0; i < TRIES; i++) {
      const [x, z] = [Math.floor(at.x) + r(SPREAD), Math.floor(at.z) + r(SPREAD)]
      const y = this.ground(x, Math.floor(at.y) + HEIGHT, z)
      if (y === null) continue
      const m = createMob('iron_golem', x + 0.5, y, z + 0.5, Math.random() * 360)
      if (!noCollision(m.box, this.h.shape) || this.me.entities.mobs.some((o) => !o.dead && o.box.intersects(m.box))) continue
      this.me.entities.adopt(m)
      return true
    }
    return false
  }
  /** 从高处往下找能站的地方：上面空、下面实（原版 LEGACY_IRON_GOLEM） */
  private ground(x: number, top: number, z: number): number | null {
    const solid = (y: number) => {
      const s = this.me.terrain.getBlock(x, y, z)
      return s === null ? null : this.h.shape(x, y, z).some((b) => b.maxY >= 1)
    }
    for (let y = top; y >= top - 2 * HEIGHT; y--) {
      const [up, down] = [solid(y), solid(y - 1)]
      if (up === null || down === null) return null
      if (!up && down) return y
    }
    return null
  }
  born(_mother: Mob, baby: Mob): void {
    this.me.entities.adopt(baby)
  }
  turn(m: Mob, into: MobKind): Mob | null {
    const s = this.me.scripts
    if (s?.listens('convert') && s.emit('convert', { from: `minecraft:${m.kind}`, to: `minecraft:${into}`, ...m.pos }).cancelled) return null
    const saved = m.toJSON()
    if (m instanceof Villager) m.leave(this.h.world())
    const o = this.me.entities.convert(m, into, m instanceof ZombieVillager ? false : m.kept)
    if (o instanceof ZombieVillager && saved.villager) {
      const { type, job, level, shop, gossip } = saved.villager
      o.data = { type, job, level, shop, gossip }
      if (saved.age && saved.age < 0) o.age = saved.age
    }
    if (o instanceof Villager && m instanceof ZombieVillager) {
      o.become(m.data)
      if (m.isBaby) o.age = Math.min(m.age, -1)
      o.syncBody()
      if (m.healer) o.hears(m.healer, 'cured')
      o.vitals.effects.clear()
      o.vitals.addEffect('nausea', 0, 200)
      o.noise.call('zombie_villager.converted')
    } else if (o instanceof ZombieVillager) o.noise.call('zombie.infect')
    return o
  }
  grow(x: number, y: number, z: number): boolean {
    const { terrain } = this.me
    const s = terrain.getBlock(x, y, z)
    if (s === null || !terrain.growth.boneMeal(x, y, z, s)) return false
    soundAt('item.bone_meal.use', x, y, z)
    return true
  }
  plant(x: number, y: number, z: number, seed: string): void {
    const crop = CROPS[seed.replace('minecraft:', '')]
    const s = crop && parseState(`minecraft:${crop}`)
    if (!s) return
    this.me.terrain.updateBlock(x, y, z, s)
    soundAt('item.crop.plant', x, y, z)
  }
  harvest(x: number, y: number, z: number): void {
    this.h.world().hostile?.breakAt?.(x, y, z)
  }

  // ---------------------------------------------------------------- 搭铁傀儡

  /** 放下了南瓜（雕过的、南瓜灯）：底下的铁块搭好了就变成铁傀儡 */
  build(x: number, y: number, z: number): boolean {
    const { terrain, entities } = this.me
    const name = (a: number, b: number, c: number) => NAME_BY_BLOCK[BLOCK_OF[terrain.getBlock(a, b, c) ?? 0]]
    if (!/^minecraft:(carved_pumpkin|jack_o_lantern)$/.test(name(x, y, z))) return false
    const snow = snowmanAt(name, x, y, z) // v51：两块雪是雪傀儡，先看它
    const g = snow ?? golemAt(name, x, y, z)
    if (!g) return false
    for (const [a, b, c] of g.cells) terrain.updateBlock(a, b, c, 0)
    const m = createMob(snow ? 'snow_golem' : 'iron_golem', ...g.at)
    if (m instanceof IronGolem) m.made = true
    entities.adopt(m)
    return true
  }
}

/** 给 mod 脚本看的一条买卖 */
export const tradeInfo = (o: Offer): TradeInfo => ({ want: { ...itemInfo(o.a)!, count: price(o) }, and: itemInfo(o.b), give: itemInfo(o.sell)!, uses: o.uses, maxUses: o.max })
