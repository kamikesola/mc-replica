import type { ItemStack } from '../items/items'
import { Bronco } from './bronco'
import type { Mob } from './mob'
import { isMount, SADDLE } from './mount'
import { Ridden } from './ridden'
import { WOLF_ARMOR, Wolf } from './wolf'

/** 发射器给动物装东西（v51，原版 DispenseItemBehavior 里的鞍、箱子，EquipmentDispenseItemBehavior）；装不上返回 false */
export function harness(m: Mob, st: ItemStack): boolean {
  const one = { ...st, count: 1 }
  if (st.item === SADDLE) {
    if (!isMount(m) || m.saddle || (m instanceof Ridden ? !m.canSaddle : m.isBaby)) return false
    if (m instanceof Ridden) m.putSaddle(one)
    else {
      m.saddle = one
      m.noise.at(`${m.kind}.saddle`, 0.5)
    }
    return true
  }
  if (st.item === 'minecraft:chest') {
    if (!(m instanceof Bronco) || !m.canChest || m.chested || !m.tamed) return false
    m.putChest()
    return true
  }
  if (m instanceof Bronco && m.wears(st.item) && m.tamed && !m.isBaby && !m.armor) {
    m.putArmor(one)
    return true
  }
  if (m instanceof Wolf && st.item === WOLF_ARMOR && m.tame && !m.isBaby && !m.armor) {
    m.armor = one
    m.noise.item('item.armor.equip_wolf')
    return true
  }
  return false
}
