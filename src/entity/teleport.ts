import { AABB, noCollision, type ShapeFn, type Vec3 } from '../control/physics'
import { FLUID_KIND, FluidKind, NAME_BY_STATE } from '../terrain/blocks'
import { isSolidBlock } from '../terrain/plants'

/**
 * 传送（v27，原版 LivingEntity.randomTeleport）：末影人、紫颂果都用它。
 *
 * 从想去的那一点往下找，脚下第一个挡路的方块就是落脚的地方；站得下、身体碰不到水和岩浆才算数。
 * 往下找是一整格一整格地减，所以 y 的小数部分会留着（从半砖上传送，落地以后会先悬空半格再掉下来）。
 * 和原版对照过（tests/fixtures/monsters27.json 的 tele）。
 */

export interface TeleportWorld {
  block(x: number, y: number, z: number): number
  shape: ShapeFn
  minY: number
}

/** 原版 BlockState.blocksMotion */
export const blocksMotion = (s: number): boolean => isSolidBlock(s) && !/^minecraft:(cobweb|bamboo_sapling)$/.test(NAME_BY_STATE[s])

/** 能不能传送到 to 附近：能就返回真正落脚的位置 */
export function landing(w: TeleportWorld, to: Vec3, width: number, height: number): Vec3 | null {
  const x = Math.floor(to.x)
  const z = Math.floor(to.z)
  let by = Math.floor(to.y)
  let y = to.y
  while (true) {
    if (by <= w.minY) return null
    if (blocksMotion(w.block(x, by - 1, z))) break
    y--
    by--
  }
  const at = { x: to.x, y, z: to.z }
  const box = AABB.body(at, width, height)
  return noCollision(box, w.shape) && !touchesLiquid(w, box) ? at : null
}

/** 原版 containsAnyLiquid：碰撞箱碰到的格子里有没有水、岩浆（装着水的半砖也算） */
function touchesLiquid(w: TeleportWorld, b: AABB): boolean {
  for (let x = Math.floor(b.minX); x < Math.ceil(b.maxX); x++)
    for (let y = Math.floor(b.minY); y < Math.ceil(b.maxY); y++)
      for (let z = Math.floor(b.minZ); z < Math.ceil(b.maxZ); z++) if (FLUID_KIND[w.block(x, y, z)] !== FluidKind.none) return true
  return false
}
