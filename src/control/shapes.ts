import { COLLISION, COLLISION_SHAPES } from '../terrain/blocks'
import { AABB, EMPTY, FULL_CUBE } from './physics'

/** 状态的碰撞箱（v8.1；v10.4 从 control/index.ts 挪出来，测试不用带上 three）：原版导出的形状表换成 AABB，每种形状只换一次 */
const SHAPE_CACHE: (readonly AABB[])[] = []
export function collisionBoxes(s: number): readonly AABB[] {
  const id = COLLISION[s]
  let boxes = SHAPE_CACHE[id]
  if (!boxes) {
    const a = COLLISION_SHAPES[id]
    const out: AABB[] = []
    for (let i = 0; i < a.length; i += 6) out.push(new AABB(a[i], a[i + 1], a[i + 2], a[i + 3], a[i + 4], a[i + 5]))
    boxes = SHAPE_CACHE[id] = id === 0 ? EMPTY : id === 1 ? FULL_CUBE : out
  }
  return boxes
}
