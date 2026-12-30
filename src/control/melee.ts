import { snapped } from '../sound/things'
import { attackDamage, attackStrength, weaponStats } from '../entity/combat'
import type { Boat } from '../entity/boat'
import type { Minecart } from '../entity/cart'
import type { Mob } from '../entity/mob'
import { attributeValue, enchantDamage, enchantKnockback, postAttack, type EnchantContext, type PostAttack, type Slot } from '../items/enchant'
import { wear } from '../items/tools'
import { sound } from '../sound/bus'
import { OFFHAND } from '../items/inventory'
import type { Me } from './me'
import type Player from '../player'
import type { Vitals } from '../player/vitals'
import { AABB } from './physics'

/** 能打的另一个人（v42） */
export interface Rival {
  readonly player: Player
  readonly vitals: Vitals
  readonly melee: Melee
  struckBy(by: Me, damage: number, knock: number, yaw: number): boolean
}

/**
 * 拿手上的东西打（v11 起，v37 从 Control 里搬出来）：打生物、横扫、打矿车，附魔在打中以后做的事。
 * 数怎么算在 entity/combat.ts、items/enchant.ts
 */
export class Melee {
  constructor(private readonly me: Me) {}

  /** 攻击冷却的进度 0..1（原版 getAttackStrengthScale(0.5)；HUD 准星下面的小条用） */
  get strength(): number {
    return attackStrength(this.me.attackTicker, this.weapon.speed)
  }

  /** 手上的东西的攻击力和攻击速度；v26：加上力量、虚弱、急迫、挖掘疲劳 */
  get weapon(): { damage: number; speed: number } {
    const me = this.me
    const w = weaponStats(me.held?.item)
    const mods = me.vitals.effectMods
    if (!mods.length) return w
    return { damage: Math.max(0, Math.fround(attributeValue(mods, 'attack_damage', w.damage))), speed: Math.max(0, attributeValue(mods, 'attack_speed', w.speed)) }
  }

  /** 横扫的刀光（v19，game.ts 画） */
  onSweep: ((x: number, y: number, z: number) => void) | null = null

  say(what: string): void {
    sound(`entity.player.attack.${what}`, this.me.player.pos, 1, 1, 'players')
  }

  /**
   * 左键打（原版 Player.attack，数的部分在 entity/combat.ts）：
   * v38 spin：激流转着撞上去的，伤害是固定的 8 点
   * 打中了：疾跑一击多一级击退然后停止疾跑；加 0.1 消耗度；剑掉 1 点耐久，别的工具掉 2 点
   */
  attack(m: Mob, spin?: number): void {
    const me = this.me
    const p = me.player
    const w = spin === undefined ? this.weapon : { ...this.weapon, damage: spin }
    const h = attackStrength(me.attackTicker, w.speed)
    const ctx = (victim: string): EnchantContext => ({ damage: 'player_attack', direct: true, victim, attacker: 'player', directAttacker: 'player' })
    const a = attackDamage(w.damage, h, {
      falling: me.vitals.fallDistance > 0,
      onGround: p.onGround,
      inWater: p.inWater,
      sprinting: p.sprinting,
      blind: me.vitals.effects.has('blindness')
    })
    // 横扫（v19，原版 Player.attack 的 flag3）：拿着剑、冷却好了、站在地上没怎么动、不是暴击也不是疾跑一击
    const moved = Math.hypot(p.pos.x - p.prevPos.x, p.pos.z - p.prevPos.z)
    const sweep = h > 0.9 && !a.crit && !a.sprintKnockback && p.onGround && moved < p.speedAttribute * 2.5 && !!me.held?.item.endsWith('_sword')
    const swing = a.damage
    // v19：锋利这些：加的那部分只乘冷却进度，不算暴击
    a.damage += (enchantDamage(me.held, w.damage, ctx(m.kind)) - w.damage) * h
    // v16：mod 脚本的 attack 事件：能改伤害（e.damage），cancel 就当没打（攻击冷却也不重置）
    if (me.scripts?.listens('attack')) {
      const mp = m.body.pos
      const e = me.scripts.emit('attack', { target: { type: `minecraft:${m.kind}`, x: mp.x, y: mp.y, z: mp.z, health: m.vitals.health }, item: me.heldInfo(), damage: a.damage })
      if (e.cancelled) return
      a.damage = Number(e.damage) || 0
    }
    me.attackTicker = 0
    if (a.damage <= 0) return
    const yaw = Math.PI - me.head.rotation.y // 原版 yRot（弧度）
    const knock = enchantKnockback(me.held, ctx(m.kind)) + (a.sprintKnockback ? 1 : 0)
    m.hitWith = { weapon: me.held && { ...me.held }, melee: true }
    me.provoke?.(m)
    if (a.sprintKnockback) this.say('knockback')
    if (!m.hurtByPlayerAttack(a.damage, p.pos, knock, yaw)) return this.say('nodamage')
    // v37：打中的声音（原版 Player.attack）：横扫、暴击各有一声，都不是的看冷却好了没有
    if (sweep) this.say('sweep')
    if (a.crit) this.say('crit')
    if (!a.crit && !sweep) this.say(h > 0.9 ? 'strong' : 'weak')
    this.afterAttack(postAttack(me.equipment, 'attacker', ctx(m.kind)), m)
    if (sweep) this.sweepAttack(m, swing, h, yaw, ctx)
    if (knock > 0) {
      p.velocity.x *= 0.6
      p.velocity.z *= 0.6
      p.sprinting = false
    }
    me.vitals.causeExhaustion(0.1)
    me.spend()
  }

  /** 打另一个人（v42，原版也是 Player.attack）：伤害、暴击、附魔照算；横扫不扫到别的人 */
  duel(o: Rival): void {
    const me = this.me
    const p = me.player
    const w = this.weapon
    const h = attackStrength(me.attackTicker, w.speed)
    const ctx: EnchantContext = { damage: 'player_attack', direct: true, victim: 'player', attacker: 'player', directAttacker: 'player' }
    const a = attackDamage(w.damage, h, { falling: me.vitals.fallDistance > 0, onGround: p.onGround, inWater: p.inWater, sprinting: p.sprinting, blind: me.vitals.effects.has('blindness') })
    a.damage += (enchantDamage(me.held, w.damage, ctx) - w.damage) * h
    if (me.scripts?.listens('attack')) {
      const e = me.scripts.emit('attack', { target: { type: 'minecraft:player', ...o.player.pos, health: o.vitals.health }, item: me.heldInfo(), damage: a.damage })
      if (e.cancelled) return
      a.damage = Number(e.damage) || 0
    }
    me.attackTicker = 0
    if (a.damage <= 0) return
    const knock = enchantKnockback(me.held, ctx) + (a.sprintKnockback ? 1 : 0)
    if (a.sprintKnockback) this.say('knockback')
    if (!o.struckBy(me, a.damage, knock, Math.PI - me.head.rotation.y)) return this.say('nodamage')
    this.say(a.crit ? 'crit' : h > 0.9 ? 'strong' : 'weak')
    for (const e of postAttack(me.equipment, 'attacker', ctx)) this.settle(e, o.vitals)
    if (knock > 0) {
      p.velocity.x *= 0.6
      p.velocity.z *= 0.6
      p.sprinting = false
    }
    me.vitals.causeExhaustion(0.1)
    me.spend()
  }
  /** 打的人身上有荆棘，疼的是我（v42） */
  thorned(list: PostAttack[], by: Rival): void {
    for (const e of list) {
      if (e.on === 'item') by.melee.settle(e, by.vitals)
      else if (e.do === 'damage') this.me.vitals.hurt(e.type, e.amount)
      else this.settle(e, this.me.vitals)
    }
  }
  /** 附魔做的事：点着、加效果是对 v 做的，掉耐久是自己身上那一件 */
  private settle(e: PostAttack, v: Vitals): void {
    if (e.on === 'item') this.wearOut(e.slot, e.amount)
    else if (e.do === 'ignite') v.ignite(e.seconds * 20)
    else if (e.do === 'effect') v.addEffect(e.id, e.amplifier, e.ticks)
  }

  /**
   * 横扫（v19）：打中的那只旁边 1 格、离玩家 3 格以内的也挨一下：1 点 + 横扫之刃的比例 × 这一下的伤害，击退 0.4
   */
  private sweepAttack(first: Mob, damage: number, h: number, yaw: number, ctx: (v: string) => EnchantContext): void {
    const me = this.me
    const p = me.player.pos
    const b = first.body.body
    const box = AABB.body(first.pos, b.width, b.height)
    const near = new AABB(box.minX - 1, box.minY - 0.25, box.minZ - 1, box.maxX + 1, box.maxY + 0.25, box.maxZ + 1)
    const base = 1 + attributeValue(me.enchantMods, 'sweeping_damage_ratio', 0) * damage
    for (const m of me.entities.mobs) {
      if (m === first || m.dead || !near.intersects(AABB.body(m.pos, m.body.body.width, m.body.body.height))) continue
      if ((m.pos.x - p.x) ** 2 + (m.pos.y - p.y) ** 2 + (m.pos.z - p.z) ** 2 >= 9) continue
      m.hitWith = { weapon: me.held && { ...me.held }, melee: true }
      me.provoke?.(m)
      if (m.hurtByPlayerAttack(enchantDamage(me.held, base, ctx(m.kind)) * h, p, 0.8, yaw)) this.afterAttack(postAttack(me.equipment, 'attacker', ctx(m.kind)), m)
    }
    this.onSweep?.(p.x - Math.sin(me.head.rotation.y), p.y + 0.9, p.z - Math.cos(me.head.rotation.y))
  }

  /** 打中以后附魔做的事（v19）：m 是打中的 / 打人的那只 */
  afterAttack(list: PostAttack[], m: Mob): void {
    for (const e of list) {
      if (e.do === 'damage') m.hurtBy(e.type, e.amount, { from: this.me.player.pos, byPlayer: true })
      else this.settle(e, m.vitals)
    }
  }
  /** 荆棘：那件盔甲掉耐久 */
  private wearOut(slot: Slot, amount: number): void {
    const me = this.me
    const i = (['feet', 'legs', 'chest', 'head'] as Slot[]).indexOf(slot)
    const st = i >= 0 ? me.inventory.armor[i] : slot === 'offhand' ? me.inventory.offhand : me.held
    if (!st || me.mode !== 'survival' || wear(st, amount)) return
    snapped(me.player.pos)
    if (i >= 0) me.inventory.armor[i] = null
    else me.inventory.slots[slot === 'offhand' ? OFFHAND : me.slot] = null
  }

  /** 打矿车、船（原版 Player.attack → VehicleEntity.hurtServer）：空手几下就碎，冷却好了打得重一些 */
  attackCart(c: Minecart | Boat): void {
    const me = this.me
    const w = this.weapon
    const h = attackStrength(me.attackTicker, w.speed)
    let damage = w.damage * (0.2 + h * h * 0.8)
    if (me.scripts?.listens('attack')) {
      // 矿车没有生命值：给还差几点伤害就碎
      const e = me.scripts.emit('attack', { target: { type: `minecraft:${c.kind}`, ...c.pos, health: Math.max(0, 4 - c.damage / 10) }, item: me.heldInfo(), damage })
      if (e.cancelled) return
      damage = Number(e.damage) || 0
    }
    me.attackTicker = 0
    if (damage > 0) me.entities.hurtCart(c, damage, { creative: me.mode === 'creative' })
  }
}
