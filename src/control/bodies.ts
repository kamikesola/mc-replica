import { END_PORTAL } from '../terrain/endPortal'
import { GATEWAY } from '../terrain/gateway'
import { BLOCK_OF } from '../terrain/blocks'
import { ItemEntity } from '../items/entities'
import type { PushBody } from '../terrain/piston'
import { TOUCHABLE } from '../terrain/redstone'
import { BOAT_SIZE } from '../entity/boat'
import { CART_SIZE } from '../entity/cart'
import { FALLING_SIZE } from '../entity/fallingBlock'
import { TNT_SIZE } from '../entity/tnt'
import { isPortal, PortalTimer } from '../terrain/portal'
import { pushBody, type Mover, type MoverSize } from '../entity/move'
import { AABB, type Vec3 } from './physics'
import type { Realm } from './realm'

/**
 * 世界里所有占地方的东西（v42 从 Control 里搬出来）：谁压着压力板、活塞推得动谁、闪电会劈谁、谁走进了传送门。
 */
export class Bodies {
  constructor(private readonly realm: Realm) {}



  /** 这一列附近（水平 3 格）看得到天的活物站在哪（原版 findLightningTargetAround） */
  livingNear(x: number, y: number, z: number): [number, number, number][] {
    const box = new AABB(x - 3, y - 3, z - 3, x + 4, 1e6, z + 4)
    const out: [number, number, number][] = []
    const look = (pos: Vec3, w: number, h: number) => {
      if (!box.intersects(AABB.body(pos, w, h))) return
      const at: [number, number, number] = [Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z)]
      if ((this.realm.terrain.lightAt(...at)?.sky ?? 0) >= 15) out.push(at)
    }
    for (const m of this.realm.entities.mobs) if (!m.dead) look(m.pos, m.body.body.width, m.body.body.height)
    for (const p of this.realm.living) look(p.player.pos, p.player.body.width, p.player.body.height)
    return out
  }

  /** 耕地（15/16 高）变成完整的泥土：站在上面的抬上来，不然会陷进去 1/16 格 */
  pushUp(x: number, y: number, z: number): void {
    const lift = (pos: Vec3, width: number) => {
      const h = width / 2
      if (pos.x + h > x && pos.x - h < x + 1 && pos.z + h > z && pos.z - h < z + 1 && pos.y >= y + 0.9 && pos.y < y + 1) pos.y = y + 1
    }
    for (const p of this.realm.people) lift(p.player.pos, p.player.body.width)
    for (const m of this.realm.entities.mobs) lift(m.pos, m.body.body.width)
    for (const d of this.realm.drops) lift(d.pos, 0.25)
  }

  /** 会压到东西的实体（v23）：玩家、生物、掉落物、经验球、箭、扔出去的、TNT、掉下来的方块 */
  *all(): Iterable<{ kind: 'living' | 'arrow' | 'other'; box: AABB; walker?: PortalTimer | object }> {
    // walker：能走传送门的（v28）
    for (const p of this.realm.living) yield { kind: 'living', box: p.box, walker: p.portal }
    const e = this.realm.entities
    for (const m of e.mobs) if (!m.dead) yield { kind: 'living', box: AABB.body(m.pos, m.body.body.width, m.body.body.height), walker: m }
    for (const d of this.realm.drops) if (!d.removed) yield { kind: 'other', box: d.box, walker: d }
    for (const a of e.arrows) if (!a.removed) yield { kind: 'arrow', box: a.box() }
    for (const o of e.orbs) if (!o.removed) yield { kind: 'other', box: AABB.body(o.pos, 0.5, 0.5) }
    for (const o of e.thrown) if (!o.removed) yield { kind: 'other', box: AABB.body(o.pos, 0.25, 0.25) }
    for (const o of e.tnts) if (!o.removed) yield { kind: 'other', box: AABB.body(o.pos, TNT_SIZE.width, TNT_SIZE.height) }
    for (const o of e.falling) if (!o.removed) yield { kind: 'other', box: AABB.body(o.pos, FALLING_SIZE.width, FALLING_SIZE.height) }
    for (const c of e.fleet.all) if (!c.removed) yield { kind: 'other', box: c.box }
  }

  /** region 里能被活塞推的（v24）：和 bodies 一样，外加怎么推 */
  pushables(region: AABB): PushBody[] {
    const out: PushBody[] = []
    const add = (key: object, e: Mover, size: MoverSize, step = 0) => {
      if (AABB.body(e.pos, size.width, size.height).intersects(region)) out.push(pushBody(key, e, size, this.realm.world, step))
    }
    for (const { player: p, bed, vehicles } of this.realm.living) if (!bed.sleeping && !vehicles.riding) add(p, p, p.body, 0.6)
    const e = this.realm.entities
    for (const m of e.mobs) if (!m.dead && !m.riding) add(m, m.body, m.body.body, 0.6)
    for (const d of this.realm.drops) if (!d.removed) add(d, d, { width: ItemEntity.SIZE, height: ItemEntity.SIZE })
    for (const o of e.orbs) if (!o.removed) add(o, o, { width: 0.5, height: 0.5 })
    for (const o of e.tnts) if (!o.removed) add(o, o, TNT_SIZE)
    for (const o of e.falling) if (!o.removed) add(o, o, FALLING_SIZE)
    for (const c of e.carts) if (!c.removed) add(c, c, CART_SIZE)
    for (const b of e.boats) if (!b.removed) add(b, b, BOAT_SIZE)
    for (const a of e.arrows) if (!a.removed) add(a, { pos: a.pos, velocity: a.velocity, onGround: false }, { width: 0.5, height: 0.5 })
    return out
  }

  /** 踩着的压力板、插着箭的按钮（v23，原版 Entity.applyEffectsFromBlocks → entityInside） */
  touchBlocks(): void {
    const t = this.realm.terrain
    for (const { box: b, walker } of this.all()) {
      for (let y = Math.floor(b.minY + 1e-7); y <= Math.floor(b.maxY - 1e-7); y++)
        for (let z = Math.floor(b.minZ + 1e-7); z <= Math.floor(b.maxZ - 1e-7); z++)
          for (let x = Math.floor(b.minX + 1e-7); x <= Math.floor(b.maxX - 1e-7); x++) {
            const s = t.getBlock(x, y, z)
            if (s !== null && TOUCHABLE[s]) t.redstone.touched(x, y, z, s)
            else if (walker && s === GATEWAY) this.realm.crossing.throughGate(walker, x, y, z) // v35
            else if (walker && s !== null && BLOCK_OF[s] === END_PORTAL) {
              if (b.minY < y + 0.75 && b.maxY > y + 0.375) this.realm.crossing.fallThrough(walker) // v34：中间薄薄的一层
            } else if (walker && isPortal(s)) (walker instanceof PortalTimer ? walker : this.realm.crossing.timerOf(walker)).touch(x, y, z) // v28
          }
    }
  }
}
