import { BrainMob } from '../entity/brainMob'
import { Critter, type Hand } from '../entity/critter'
import { Camel } from '../entity/camel'
import { Bronco } from '../entity/bronco'
import { knotOf } from '../entity/leash'
import { Llama, LLAMA_COATS } from '../entity/llama'
import { Ridden } from '../entity/ridden'
import { isMount, SADDLE, type Steed } from '../entity/mount'
import type { Mob, MobWorld } from '../entity/mob'
import { Monster } from '../entity/monster'
import { ZombifiedPiglin } from '../entity/piglin'
import { Piglin } from '../entity/piglins'
import { Slime } from '../entity/slime'
import { Tamable } from '../entity/tamable'
import { Wolf } from '../entity/wolf'
import { PROFESSIONS } from '../village/professions'
import { isSeller } from '../village/shop'
import { SnowGolem } from '../village/snowman'
import { Villager } from '../village/villager'
import { ZombieVillager } from '../village/zombieVillager'
import { tradeInfo } from './village'
import { ItemEntity } from '../items/entities'
import type { ItemStack } from '../items/items'
import type { MobHandle } from '../mod/script'
import { sound } from '../sound/bus'
import { PLAYER_ID, type Me } from './me'
import type { Vec3 } from './physics'

export interface AnimalsHost {
  /** 这个人叫什么（认主的动物记着）；不写就是坐在键盘前的那个 */
  id?: string
  world(): MobWorld
  sneaking(): boolean
  /** 手上的打火石、火焰弹用掉一次 */
  useUpIgniter(held: ItemStack): void
  /** 手上的一个换成别的（桶 → 牛奶桶） */
  swap(to: string): void
  /** 坐上去、打开它背的东西 */
  mount(h: Steed): void
  open(h: Ridden): void
  /** v51：拴绳（control/leads.ts） */
  lead?(m: Mob): boolean
  rope?(m: Mob, to: true | [number, number, number] | null): boolean
  /** v40：村民、铁傀儡、僵尸村民（control/village.ts） */
  folk?(m: Mob): boolean
}

export { PLAYER_ID }

/**
 * 右键生物（v39 从 Control 里搬出来）：喂、剪毛、挤奶、给猪灵金锭、点苦力怕，马狼猫的一切。
 * 生物自己决定会怎么样（Critter.use），这里只管手上的东西怎么变
 */
export class Animals {
  constructor(
    private readonly me: Me,
    private readonly h: AnimalsHost
  ) {}

  private get id(): string {
    return this.h.id ?? PLAYER_ID
  }

  /** 谁打了我（100 tick 内）：我的狼会去咬它 */
  private foe: { who: Mob; at: number } | null = null
  attackedBy(m: Mob): void {
    this.foe = { who: m, at: this.me.terrain.gameTick }
  }
  get attacker(): { who: Mob; at: number } | null {
    const f = this.foe
    if (f && (f.who.dead || f.who.removed || this.me.terrain.gameTick - f.at > 100)) this.foe = null
    return this.foe
  }
  /** 这一只是不是我打的（v42：好几个人的时候要分清；不设就都算我的） */
  mine: ((m: Mob) => boolean) | null = null
  /** 我最近打了谁 */
  get struck(): { who: Mob; at: number } | null {
    let best: Mob | null = null
    for (const m of this.me.entities.mobs) if (m.hurtByPlayer >= 0 && !m.dead && (this.mine?.(m) ?? true) && (!best || m.hurtByPlayer < best.hurtByPlayer)) best = m
    return best && { who: best, at: this.me.terrain.gameTick - best.hurtByPlayer }
  }

  /** 用现在这只手右键它。做了什么返回 true */
  use(m: Mob): boolean {
    if (m.dead) return false
    if (this.h.lead?.(m)) return true // v51
    if (m instanceof Critter || isMount(m)) return this.critter(m)
    if (this.h.folk?.(m)) return true
    const { me } = this
    const held = me.held
    if (!held) return false
    // v31：给猪灵金锭；v18：喂爱吃的：大的求爱，小的长大一点
    if ((m instanceof Piglin && m.offer(this.h.world(), held)) || (m.likes(held.item) && m.feed(this.h.world()))) {
      this.spend(1)
      return true
    }
    // v20：打火石、火焰弹点苦力怕：它就在原地炸
    if (m instanceof Monster && m.kind === 'creeper' && /^minecraft:(flint_and_steel|fire_charge)$/.test(held.item)) {
      m.ignited = true
      this.h.useUpIgniter(held)
      return true
    }
    if (m.isBaby) return false
    if (held.item === 'minecraft:shears' && m.kind === 'sheep' && !m.sheared) {
      void me.entities.shear(m)
      me.spend(1)
      return true
    }
    if (held.item === 'minecraft:bucket' && m.kind === 'cow') {
      this.h.swap('minecraft:milk_bucket')
      sound('entity.cow.milk', m.pos, 1, 1, 'players')
      return true
    }
    return false
  }

  private critter(m: Critter | Steed): boolean {
    const { me } = this
    // v51：流浪商人做买卖；剪刀剪掉雪傀儡的南瓜
    if (this.h.folk?.(m)) return true
    if (m instanceof SnowGolem && me.held?.item === 'minecraft:shears') {
      if (!m.shear(this.h.world())) return false
      me.spend(1)
      return true
    }
    const hand: Hand = { item: me.held?.item ?? null, sneaking: this.h.sneaking(), by: this.id, last: me.mode === 'survival' && me.held?.count === 1 }
    const got = m.use(this.h.world(), hand)
    if (!got) return false
    if (got.wear) me.spend(got.wear)
    if (got.take) {
      if (got.left && me.mode === 'survival') this.h.swap(got.left)
      else this.spend(got.take)
    }
    if (m instanceof Ridden && got.open) this.h.open(m)
    if (isMount(m) && got.ride) this.h.mount(m)
    return true
  }
  private spend(n: number): void {
    if (this.me.mode === 'survival') this.me.inventory.take(this.me.slot, n)
  }

  /** 生宝宝；妈妈头上冒一圈心 */
  breed(a: Mob, b: Mob): void {
    this.me.entities.breed(a, b)
    this.sparkle(a, 'heart', 7)
  }
  /** 冒小心心、绿星星、烟（game.ts 画） */
  onSparkle: ((x: number, y: number, z: number, kind: 'heart' | 'happy' | 'smoke' | 'angry') => void) | null = null
  /** 原版 getRandomX(1) / getRandomY() + 0.5 / getRandomZ(1)：身体周围随机的位置 */
  sparkle(m: Mob, kind: 'heart' | 'happy' | 'smoke' | 'angry', n: number): void {
    const { width, height } = m.body.body
    const r = () => (Math.random() * 2 - 1) * width
    for (let i = 0; i < n; i++) this.onSparkle?.(m.pos.x + r(), m.pos.y + Math.random() * height + 0.5, m.pos.z + r(), kind)
  }

  /** 要认主了：mod 能拦 */
  mayTame(m: Mob): boolean {
    const s = this.me.scripts
    return !s?.listens('tame') || !s.emit('tame', { entity: `minecraft:${m.kind}`, ...m.pos }).cancelled
  }
  /** 猫早上叼来的 */
  gift(at: Vec3, st: ItemStack): void {
    this.me.drops.push(new ItemEntity(st, at, { x: 0, y: 0, z: 0 }, 10))
  }

  // ---------------------------------------------------------------- 给 mod 脚本的

  handle(m: Mob, survival: () => boolean): MobHandle {
    const alive = () => !m.dead && !m.removed && this.me.entities.mobs.includes(m)
    const world = () => this.h.world()
    return Object.freeze({
      type: `minecraft:${m.kind}`,
      get x() {
        return m.pos.x
      },
      get y() {
        return m.pos.y
      },
      get z() {
        return m.pos.z
      },
      get health() {
        return m.vitals.health
      },
      get maxHealth() {
        return m.vitals.maxHealth
      },
      get baby() {
        return m.isBaby
      },
      get size() {
        return m instanceof Slime ? m.size : null
      },
      get holding() {
        return m.mainHand
      },
      get hunting() {
        if (m instanceof Critter) return m.foe === 'player'
        return m instanceof Monster && m.hasTarget && !m.foe && (!(m instanceof BrainMob) || m.brain.get('attack_target') === 'player')
      },
      get removed() {
        return !alive()
      },
      // v39
      get tame() {
        return m instanceof Ridden ? m.tamed : m instanceof Tamable && m.tame
      },
      get sitting() {
        return m instanceof Camel ? m.sits : m instanceof Tamable && m.ordered
      },
      get variant() {
        return m instanceof Tamable ? m.variant : m instanceof Llama ? LLAMA_COATS[m.coat] : null
      },
      get stats() {
        return m instanceof Bronco ? { ...m.stats } : null
      },
      // v49
      get saddled() {
        return isMount(m) && !!m.saddle
      },
      setSaddled: (on = true) => {
        if (!alive() || !isMount(m) || (m instanceof Ridden ? !m.canSaddle : m.isBaby)) return false
        m.saddle = on ? (m.saddle ?? { item: SADDLE, count: 1 }) : null
        return true
      },
      // v40
      get profession() {
        return m instanceof Villager || m instanceof ZombieVillager ? m.job : null
      },
      get level() {
        return m instanceof Villager || m instanceof ZombieVillager ? m.level : null
      },
      get trades() {
        return isSeller(m) ? m.offers().map(tradeInfo) : null
      },
      setProfession: (job: string) => alive() && m instanceof Villager && PROFESSIONS.has(job) && (m.hire(job, world()), true),
      reputation: () => (m instanceof Villager ? m.gossip.reputation(this.id) : null),
      // v51
      get leashedTo() {
        return m.tie ? (knotOf(m.tie) ?? (m.tie[0] === 'p' ? m.tie.slice(2) : 'mob')) : null
      },
      setLeash: (to: true | [number, number, number] | null) => alive() && (this.h.rope?.(m, to) ?? false),
      setTame: () => {
        if (!alive() || !(m instanceof Bronco || m instanceof Tamable)) return false
        if (m instanceof Bronco ? m.tamed : m.tame) return true
        m.world = world()
        m.tameTo(this.id)
        return true
      },
      sit: (on = true) => {
        // v50：骆驼正在坐下、站起来的时候叫不动
        if (alive() && m instanceof Camel && !m.isBaby) return !m.shifting && !m.body.inWater && (on ? m.sitDown() : m.standUp(), true)
        if (!alive() || !(m instanceof Tamable) || !m.tame) return false
        m.order(!!on)
        return true
      },
      setStats: (s: { speed?: number; jump?: number; health?: number }) => alive() && m instanceof Bronco && m.retrain(s),
      provoke: () => {
        if (!alive() || !survival()) return false
        if (m instanceof Wolf) {
          if (m.tame) return false
          m.foe = 'player'
          m.enrage('player')
          return true
        }
        if (!(m instanceof Monster)) return false
        if (m instanceof ZombifiedPiglin) m.provoke()
        else if (m instanceof BrainMob) m.provoke(world())
        else m.join()
        return true
      },
      calm: () => {
        if (m instanceof Wolf) m.calm()
        else if (m instanceof ZombifiedPiglin) m.forgive()
        else if (m instanceof BrainMob) m.calm()
        else if (m instanceof Monster) m.hasTarget = false
      },
      hurt: (n: number) => alive() && m.hurtBy('generic', n),
      setVelocity: (x: number, y: number, z: number) => {
        if ([x, y, z].every(Number.isFinite)) m.body.velocity = { x, y, z }
      },
      remove: () => {
        if (alive()) this.me.entities.take(m)
      }
    })
  }
}
