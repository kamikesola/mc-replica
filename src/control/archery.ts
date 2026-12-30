import * as THREE from 'three'
import { Arrow } from '../entity/arrow'
import { bowPower } from '../items/bow'
import { chargeTicks, CROSSBOW_SPEED, pierceLevel, shotAngles } from '../items/crossbow'
import { ammoUse, enchantLevel, projectileFire } from '../items/enchant'
import { OFFHAND, withCount } from '../items/inventory'
import type { ItemStack } from '../items/items'
import { TIPPED_ARROW } from '../items/potions'
import { sound } from '../sound/bus'
import { picked } from '../sound/things'
import type { Me } from './me'
import { AABB } from './physics'

const isArrow = (id?: string) => id === 'minecraft:arrow' || id === TIPPED_ARROW

/**
 * 弓、弩、捡箭（v12、v31，v37 从 Control 里搬出来）
 */
export class Archery {
  constructor(private readonly me: Me) {}


  /** 背包里第一组箭（原版 Player.getProjectile：先看副手、主手，再从第 0 格往后找） */
  arrowSlot(): number {
    const me = this.me
    if (isArrow(me.inventory.offhand?.item)) return OFFHAND
    if (isArrow(me.inventory.slots[me.slot]?.item)) return me.slot
    return me.inventory.slots.findIndex((s) => isArrow(s?.item))
  }

  /**
   * 松开弓（原版 BowItem.releaseUsing → ProjectileWeaponItem.shoot）：力度 < 0.1 不射。
   * 箭从眼睛下面 0.1 格出发，朝着视线方向，速度 = 力度 × 3，散布 1；拉满是暴击箭；再加上玩家自己的速度（在地上时不加竖直的）。
   * 生存模式：用掉一支箭、弓掉 1 点耐久，射出去的箭能捡回来；创造模式：不用箭，射出去的捡不回来
   */
  releaseBow(ticks: number): void {
    const me = this.me
    const power = bowPower(ticks)
    if (power < 0.1) return
    const survival = me.mode === 'survival'
    let used = 0
    const i = this.arrowSlot()
    const ammo = i < 0 ? null : withCount(me.inventory.slots[i]!, 1)
    if (survival) {
      if (!ammo) return
      // v19：无限：背包里有一支就行，射不完；射出去的也捡不回来（v26：药箭不算）
      used = ammoUse(me.held, ammo.item)
      if (used > 0) me.inventory.take(i, used)
    }
    const p = me.player
    const a = new Arrow(p.pos.x, p.pos.y + me.eye - 0.1, p.pos.z, me.playerArrowTarget(), 2, me.name)
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(me.head.quaternion)
    a.shoot(dir.x, dir.y, dir.z, power * 3, 1, Math.random)
    a.velocity.x += p.velocity.x
    a.velocity.z += p.velocity.z
    if (!p.onGround) a.velocity.y += p.velocity.y
    a.crit = power === 1
    a.fromPlayer = true
    if (ammo?.item === TIPPED_ARROW) a.tip = ammo
    a.pickup = used > 0 ? 'allowed' : 'creative'
    a.weapon = me.held && { ...me.held }
    a.burning = projectileFire(me.held) > 0
    me.entities.arrows.push(a)
    sound('entity.arrow.shoot', p.pos, 1, 1 / (Math.random() * 0.4 + 1.2) + power * 0.5, 'players')
    me.useDelay = 4
    me.spend(1)
  }

  /** 弩上好弦（v31）：用掉一支箭，多重射击也只要一支 */
  loadCrossbow(): void {
    const me = this.me
    const held = me.held
    const i = this.arrowSlot()
    const ammo = i < 0 ? null : me.inventory.slots[i]!
    if (!held || (!ammo && me.mode !== 'creative')) return
    held.charged = { item: ammo?.item ?? 'minecraft:arrow', ...(ammo?.potion && { potion: ammo.potion }) }
    if (me.mode === 'survival') me.inventory.take(i, 1)
    if (!enchantLevel(held, 'quick_charge')) sound('item.crossbow.loading_end', me.player.pos, 1, 1 / (Math.random() * 0.5 + 1) + 0.2, 'players')
    me.useDelay = 4
  }

  /** 射（v31，原版 CrossbowItem.performShooting）：朝着视线；多重射击的另外两支往左右偏，绕着头顶的方向转 */
  shootCrossbow(held: ItemStack): void {
    const me = this.me
    const p = me.player
    const ammo = held.charged!
    delete held.charged
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(me.head.quaternion)
    const weapon = withCount(held, 1)
    shotAngles(held).forEach((deg, i) => {
      const a = new Arrow(p.pos.x, p.pos.y + me.eye - 0.1, p.pos.z, me.playerArrowTarget(), 2, me.name)
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(me.head.quaternion).applyAxisAngle(up, (deg * Math.PI) / 180)
      a.shoot(dir.x, dir.y, dir.z, CROSSBOW_SPEED, 1, Math.random)
      a.velocity.x += p.velocity.x
      a.velocity.z += p.velocity.z
      if (!p.onGround) a.velocity.y += p.velocity.y
      a.crit = a.fromPlayer = true
      a.pierce = pierceLevel(held)
      if (ammo.item === TIPPED_ARROW) a.tip = { ...ammo, count: 1 }
      a.pickup = i === 0 && me.mode === 'survival' ? 'allowed' : 'creative'
      a.weapon = weapon
      me.entities.arrows.push(a)
      sound('item.crossbow.shoot', p.pos, 1, i === 0 ? 1 : 1 / (Math.random() * 0.5 + 1.8) + (i === 1 ? 0.63 : 0.43), 'players')
    })
    me.useDelay = 4
    me.spend(shotAngles(held).length)
  }

  /** 拉弩弦的声音（v37，原版 CrossbowItem.onUseTick）：拉到两成响一声，五成再响一声；有快速装填的只响一声 */
  charging(held: ItemStack, ticks: number): void {
    const total = chargeTicks(held)
    const at = (k: number) => ticks / total >= k && (ticks - 1) / total < k
    const quick = Math.min(3, enchantLevel(held, 'quick_charge'))
    const id = at(0.2) ? (quick ? `quick_charge_${quick}` : 'loading_start') : at(0.5) && !quick ? 'loading_middle' : null
    if (id) sound(`item.crossbow.${id}`, this.me.player.pos, 0.5, 1, 'players')
  }

  /**
   * 捡箭（原版 AbstractArrow.playerTouch）：玩家的碰撞箱扩大（1, 0.5, 1）碰到插在地里的箭：
   * 生存模式射的放进背包（放不下就不捡），创造模式射的只是消失（创造模式的人碰到才消失）
   */
  pickUpArrows(): void {
    const me = this.me
    if (me.vitals.dead) return
    const p = me.player
    const w = p.body.width / 2
    const box = new AABB(p.pos.x - w - 1, p.pos.y - 0.5, p.pos.z - w - 1, p.pos.x + w + 1, p.pos.y + p.body.height + 0.5, p.pos.z + w + 1)
    for (const a of me.entities.arrows) {
      if (!a.pickable || !box.intersects(a.box())) continue
      if (a.pickup === 'creative') {
        if (me.mode === 'creative') a.removed = true
        continue
      }
      if (me.mode === 'creative' || me.inventory.addStack(a.tip ?? { item: 'minecraft:arrow', count: 1 }) === 0) a.removed = true
      if (a.removed) picked(me.player.pos)
    }
  }
}
