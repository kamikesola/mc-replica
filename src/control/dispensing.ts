import { SnowGolem } from '../village/snowman'
import { harness } from '../entity/harness'
import { soundAt } from '../sound/bus'
import { event } from '../sound/blocks'
import { BLOCK_OF, NAME_BY_BLOCK, NAME_BY_STATE } from '../terrain/blocks'
import { ItemEntity } from '../items/entities'
import { OFFHAND } from '../items/inventory'
import { itemOfBlock, type ItemStack } from '../items/items'
import { DIR_NAMES, DIR_VEC } from '../terrain/placement'
import { unpackBox } from '../items/shulkerBox'
import { Arrow } from '../entity/arrow'
import { armorSlotOf } from '../items/armor'
import { survives } from '../terrain/plants'
import type { FallingBlockWorld } from '../entity/fallingBlock'
import { dispense, facingDir, type DispenseWorld } from '../items/dispenser'
import { containerAt } from '../items/hopper'
import { ThrownItem } from '../entity/thrown'
import { isPotionItem, TIPPED_ARROW } from '../items/potions'
import { blockInfo, itemInfo } from '../mod/script'
import { AABB, type Vec3 } from './physics'
import type { Realm } from './realm'

/** 发射器往外喷、沙子往下掉的时候看到的世界（v22，v42 从 Control 里搬出来）；规则在 items/dispenser.ts、entity/falling.ts */
export class Dispensing {
  constructor(private readonly realm: Realm) {}


  // ---------------------------------------------------------------- 沙子、发射器（v22）

  fallingWorld(): FallingBlockWorld {
    const t = this.realm.terrain
    const info = t.info
    return {
      shape: this.realm.world.shape,
      block: this.realm.world.block,
      get: (x, y, z) => t.getBlock(x, y, z),
      minY: info?.minY ?? -64,
      maxY: (info?.minY ?? -64) + (info?.height ?? 384) - 1,
      survives: (x, y, z, s) => survives(this.realm.placeWorld, x, y, z, s),
      living: () => [
        ...this.realm.living.map((p) => ({ pos: p.player.pos, width: p.player.body.width, height: p.player.body.height, hurt: (n: number) => void p.hurtByMob({ name: '' }, 'falling_anvil', n, null) })),
        ...this.realm.entities.mobs.filter((m) => !m.dead).map((m) => ({ pos: m.pos, width: m.body.body.width, height: m.body.body.height, hurt: (n: number) => void m.hurtBy('falling_anvil', n) }))
      ],
      random: Math.random,
      place: (x, y, z, s) => {
        t.updateBlock(x, y, z, s, false)
        if (NAME_BY_STATE[s].endsWith('anvil')) event('anvil.land', x, y, z) // v37
      },
      // 碎了：掉的是方块自己，不看战利品表（沙砾不会变成燧石）
      drop: (x, y, z, s) => {
        const item = itemOfBlock(s)
        if (item) this.realm.drops.push(new ItemEntity({ item, count: 1 }, { x, y, z }, { x: Math.random() * 0.2 - 0.1, y: 0.2, z: Math.random() * 0.2 - 0.1 }, 10))
      }
    }
  }

  /** 刚才是射出去的（箭、雪球），不是掉出来的：声音不一样 */
  private launched: 'launch' | 'fireball' | null = null
  /** 发射器、投掷器喷一次；规则在 items/dispenser.ts */
  dispense(x: number, y: number, z: number, s: number): void {
    const t = this.realm.terrain
    const be = t.blockEntities.getOrCreate(x, y, z, NAME_BY_BLOCK[BLOCK_OF[s]])
    if (!be) return
    this.launched = null
    const inCell = (cx: number, cy: number, cz: number, p: Vec3, w: number, h: number) => new AABB(cx, cy, cz, cx + 1, cy + 1, cz + 1).intersects(AABB.body(p, w, h))
    const w: DispenseWorld = {
      get: (x, y, z) => t.getBlock(x, y, z),
      set: (x, y, z, s) => t.updateBlock(x, y, z, s, false),
      random: t.weather.random,
      evaporates: /nether/.test(t.info?.settings ?? ''),
      before: (st) => {
        if (!this.realm.scripts?.listens('dispense')) return null
        const e = this.realm.scripts.emit('dispense', { x, y, z, face: DIR_NAMES[facingDir(s)], block: blockInfo(s), item: itemInfo(st)!, consume: 0 })
        return e.cancelled ? Math.max(0, Math.floor(Number(e.consume)) || 0) : null
      },
      item: (e) => void this.realm.drops.push(e),
      prime: (x, y, z) => void this.realm.entities.primeTnt(x, y, z),
      container: (x, y, z) => containerAt(t.hopperWorld, x, y, z),
      rocket: (st, at, v) => void this.realm.flight.launch(at, st, Math.random, v), // v36
      filled: (x, y, z, st) => unpackBox(st, t.blockEntities.getOrCreate(x, y, z, st.item)),
      boneMeal: (x, y, z, s) => {
        const ok = t.growth.boneMeal(x, y, z, s)
        if (ok) soundAt('item.bone_meal.use', x, y, z)
        return ok
      },
      washed: (x, y, z, s) => void this.realm.dropLoot(x, y, z, s),
      shoot: (kind, st, p, d, power, uncertainty) => {
        if (kind === 'arrow') {
          const a = new Arrow(p.x, p.y, p.z, null)
          a.pickup = 'allowed'
          if (st.item === TIPPED_ARROW) a.tip = st
          a.shoot(d.x, d.y, d.z, power, uncertainty, Math.random)
          this.realm.entities.arrows.push(a)
          this.launched = 'launch'
          return
        }
        this.launched = kind === 'small_fireball' ? 'fireball' : 'launch'
        const o = new ThrownItem(kind, p.x, p.y, p.z, null, isPotionItem(st.item) ? st : null)
        o.shoot(d.x, d.y, d.z, power, uncertainty, Math.random)
        this.realm.entities.thrown.push(o)
      },
      shear: (x, y, z) => {
        const m = this.realm.entities.mobs.find((m) => m.kind === 'sheep' && !m.dead && !m.isBaby && !m.sheared && inCell(x, y, z, m.pos, m.body.body.width, m.body.body.height))
        if (m) void this.realm.entities.shear(m)
        if (m) return true
        // v51：雪傀儡的南瓜
        const g = this.realm.entities.mobs.find((m): m is SnowGolem => m instanceof SnowGolem && inCell(x, y, z, m.pos, m.body.body.width, m.body.body.height))
        return !!g?.shear(this.realm.leader.mobWorld())
      },
      harness: (x, y, z, st) => {
        for (const m of this.realm.entities.mobs) if (!m.dead && inCell(x, y, z, m.pos, m.body.body.width, m.body.body.height) && harness(m, st)) return true
        return false
      },
      equip: (x, y, z, st) => {
        const slot = armorSlotOf(st.item)
        for (const { player: p, inventory } of this.realm.living) {
          // v38：盾牌拿在副手
          const at: [(ItemStack | null)[], number] = slot < 0 ? [inventory.slots, OFFHAND] : [inventory.armor, slot]
          if (at[0][at[1]] || !inCell(x, y, z, p.pos, p.body.width, p.body.height)) continue
          at[0][at[1]] = st
          return true
        }
        return false
      },
      spawnEgg: (item, x, y, z) => this.realm.spawning.useSpawnEgg(item, x, y, z),
      vehicle: (kind, x, y, z, yaw) => void this.realm.leader.vehicles.spawn(kind, x, y, z, yaw)
    }
    const [dx, dy, dz] = DIR_VEC[facingDir(s)]
    const fired = dispense(w, be, x, y, z, s)
    event(!fired ? 'dry' : (this.launched ?? 'dispense'), x, y, z) // v37
    if (fired) for (let i = 0; i < 3; i++) this.realm.fx.onPuff?.(x + 0.5 + dx * 0.7, y + 0.5 + dy * 0.7, z + 0.5 + dz * 0.7, 'smoke')
    t.blockEntityChanged(x, y, z)
  }
}
