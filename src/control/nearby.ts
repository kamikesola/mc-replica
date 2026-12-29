import { murmur } from '../sound/surroundings'
import { isPortal } from '../terrain/portal'
import { propOf } from '../terrain/blocks'
import type { Vec3 } from './physics'

/** 紫色小点从哪飞到哪（game.ts 画） */
export type Mote = (x: number, y: number, z: number, dx: number, dy: number, dz: number) => void

/**
 * 每 tick 在身边随便抽几格看看（原版 ClientLevel.animateTick：16 格、32 格里各 667 格）：
 * 传送门冒紫色小点（v28），火、岩浆、流水、炉子响一声（v37）
 */
export function lookAround(p: Vec3, block: (x: number, y: number, z: number) => number | null, mote: Mote | null): void {
  const [px, py, pz] = [Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)]
  for (const r of [16, 32]) {
    const near = () => Math.floor(Math.random() * r) - Math.floor(Math.random() * r)
    for (let i = 0; i < 667; i++) {
      const [x, y, z] = [px + near(), py + near(), pz + near()]
      const s = block(x, y, z)
      if (!s) continue
      murmur(s, x, y, z, block)
      if (mote && r === 16 && isPortal(s)) motes(s, x, y, z, mote)
    }
  }
}

/** 从门的两边飞进门里 */
function motes(s: number, x: number, y: number, z: number, mote: Mote): void {
  for (let k = 0; k < 4; k++) {
    const side = (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.9)
    const flat = Math.random()
    const along = propOf(s, 'axis') === 'x'
    mote(x + (along ? flat : 0.5 + side), y + Math.random(), z + (along ? 0.5 + side : flat), along ? 0 : -side, (Math.random() - 0.5) * 0.5, along ? -side : 0)
  }
}
