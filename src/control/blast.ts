import { boom } from '../sound/things'
import type { EntityManager } from '../entity'
import { lineOfSight } from '../entity/clip'
import { explodedBlocks, explosionHit } from '../entity/explosion'
import { FALLING_SIZE } from '../entity/fallingBlock'
import type { Mob } from '../entity/mob'
import type { Monster } from '../entity/monster'
import { chainFuse, TNT_SIZE } from '../entity/tnt'
import { builtinLoot } from '../items/builtinLoot'
import type { FurnaceEntity } from '../items/containers'
import { attributeValue } from '../items/enchant'
import { dropContents, popResource, type ItemEntity } from '../items/entities'
import { sameItem, withCount } from '../items/inventory'
import { itemOfBlock, maxStack, type ItemStack } from '../items/items'
import { isBox, packBox } from '../items/shulkerBox'
import type Player from '../player'
import type Ground from '../terrain/ground'
import { BLOCK_OF, BLOCKS, BlockType, NAME_BY_BLOCK, NAME_BY_STATE, parseState, SOLID } from '../terrain/blocks'
import { Wither } from '../wither/wither'
import type { Dragons } from './dragons'
import type { Frames } from './frames'
import type { Blow } from './guard'
import type { ShapeFn, Vec3 } from './physics'
import type { Vehicles } from './vehicles'

/**
 * 爆炸（v41 从 control/index.ts 搬出来的；v11.1 起，原版 ServerExplosion.explode；数在 entity/explosion.ts）：
 * 先算哪些方块会炸掉，再伤到周围的生物（伤害、往外推），最后把方块炸掉、按战利品表掉东西（每样 1 / 半径 的概率留下）。
 * 地上的物品被炸到也会没（原版物品只有 5 点生命值）。
 *
 * source 可以是 null（下界的床），damage 是伤害类型（苦力怕 player_explosion，床 bad_respawn_point）。
 * fire：炸掉的每一格，1/3 的概率在“这格是空气、下面是实心方块”时点火（原版 createFire；下面是灵魂沙、灵魂土就是灵魂火）
 */
export interface BlastOptions {
  fire?: boolean
  damage?: string
  /** false（v21，TNT）：炸掉的方块全都掉东西，不按 1 / 半径 丢掉 */
  decay?: boolean
  keepBlocks?: boolean
  /** 没有 source 但是知道算谁的（v30：恶魂的火球；玩家打回去的） */
  by?: string
  byPlayer?: boolean
  /** v41：同上，是哪一只（凋灵的头颅） */
  mob?: Mob
  /** v35：自己炸的水晶 */
  from?: object
  spared?(x: number, y: number, z: number): boolean
  /** v41：这一格的爆炸抗性最多算多少（蓝色的凋灵头颅） */
  cap?(x: number, y: number, z: number): number
}

/** 会被炸到的一个人 */
export interface Blasted {
  player: Player
  readonly eye: number
  mode: 'creative' | 'survival'
  enchantMods: Parameters<typeof attributeValue>[0]
  hurtByMob(by: { name: string }, type: string, amount: number, from: Vec3 | null, mob?: Mob | null, blow?: Blow): boolean
}

export interface BlastHost {
  terrain: Ground
  world: { block(x: number, y: number, z: number): number; shape: ShapeFn }
  entities: EntityManager
  /** 每一个人（v42） */
  people(): Blasted[]
  /** 地上的掉落物 */
  drops: ItemEntity[]
  dragons(): Dragons
  frames(): Frames
  vehicles(): Vehicles
  set(x: number, y: number, z: number, s: number): void
  /** 这些方块的战利品表（要读一下）；没有表可用是 null */
  loot(blocks: string[]): Promise<((state: number, radius?: number) => ItemStack[] | null) | null>
  dropFurnaceXp(be: FurnaceEntity, x: number, y: number, z: number): void
  /** 画面上的火光和烟 */
  seen(x: number, y: number, z: number, r: number): void
}

export class Blast {
  constructor(private readonly h: BlastHost) {}

  explode(source: Monster | null, x: number, y: number, z: number, r: number, opts: BlastOptions = {}): void {
    const { h } = this
    const damage = opts.damage ?? 'player_explosion'
    const by = source?.name ?? opts.by ?? ''
    const mob = source instanceof Wither ? source : opts.mob
    const info = h.terrain.info
    const center = { x, y, z }
    const blocks = opts.keepBlocks ? [] : explodedBlocks({ block: h.world.block, minY: info?.minY ?? -64, maxY: (info?.minY ?? -64) + (info?.height ?? 384), spared: opts.spared, cap: opts.cap }, x, y, z, r, Math.random)
    const shape = h.world.shape
    // 玩家：创造模式不受伤；在飞的创造模式玩家也不会被推
    for (const who of h.people()) {
      const p = who.player
      const hp = explosionHit(shape, center, r, p.pos, p.pos.y + who.eye, p.body.width, p.body.height)
      if (!hp) continue
      who.hurtByMob(source ?? { name: by }, damage, hp.damage, null, source ?? opts.mob ?? null, { at: center })
      if (who.mode === 'creative' && p.flying) continue
      // v19：爆炸保护：推得轻一些
      const k = 1 - Math.min(Math.max(attributeValue(who.enchantMods, 'explosion_knockback_resistance', 0), 0), 1)
      p.velocity.x += hp.push.x * k
      p.velocity.y += hp.push.y * k
      p.velocity.z += hp.push.z * k
    }
    for (const m of h.entities.mobs) {
      if (m === source || m.dead) continue
      const b = m.body.body
      const hit = explosionHit(shape, center, r, m.pos, m.pos.y + b.eye, b.width, b.height)
      if (!hit) continue
      m.hurtBy(damage, hit.damage, { by: by || undefined, byPlayer: opts.byPlayer, byMob: mob })
      // v20：闪电苦力怕炸死的第一只怪物掉头（原版 Creeper.canDropMobsSkull）
      const head = ({ zombie: 'zombie_head', skeleton: 'skeleton_skull', wither_skeleton: 'wither_skeleton_skull', creeper: 'creeper_head' } as Record<string, string>)[m.kind]
      if (m.dead && source?.powered && !source.droppedHead && head) {
        source.droppedHead = true
        h.drops.push(popResource(Math.floor(m.pos.x), Math.floor(m.pos.y), Math.floor(m.pos.z), { item: `minecraft:${head}`, count: 1 }))
      }
      m.body.velocity.x += hit.push.x
      m.body.velocity.y += hit.push.y
      m.body.velocity.z += hit.push.z
    }
    h.dragons().blast(center, r, damage, { source: opts.from, byPlayer: opts.byPlayer }) // v35
    h.frames().blast(center, r, (at) => lineOfSight(shape, center, at)) // v36
    // v21：点着的 TNT 不怕炸，只会被推开（方向按脚下算，它没有眼睛）；经验球和掉落物一样只有 5 点生命值
    for (const t of h.entities.tnts) {
      const hit = t.removed ? null : explosionHit(shape, center, r, t.pos, t.pos.y, TNT_SIZE.width, TNT_SIZE.height)
      if (!hit) continue
      t.velocity.x += hit.push.x
      t.velocity.y += hit.push.y
      t.velocity.z += hit.push.z
    }
    // v22：正在掉的沙子也一样
    for (const f of h.entities.falling) {
      const hit = f.removed ? null : explosionHit(shape, center, r, f.pos, f.pos.y + FALLING_SIZE.height * 0.85, FALLING_SIZE.width, FALLING_SIZE.height)
      if (!hit) continue
      f.velocity.x += hit.push.x
      f.velocity.y += hit.push.y
      f.velocity.z += hit.push.z
    }
    h.vehicles().blast(center, r) // v25：车船会被炸碎；TNT 矿车会被引着
    for (const o of h.entities.orbs) {
      const hit = explosionHit(shape, center, r, o.pos, o.pos.y + 0.425, 0.5, 0.5)
      if (hit && hit.damage >= 5) o.removed = true
    }
    h.drops = h.drops.filter((d) => {
      const hit = explosionHit(shape, center, r, d.pos, d.pos.y + 0.2125, 0.25, 0.25)
      if (!hit) return true
      if (hit.damage >= 5) {
        d.removed = true
        return false
      }
      d.vel.x += hit.push.x
      d.vel.y += hit.push.y
      d.vel.z += hit.push.z
      return true
    })
    // 方块：打乱顺序（原版 Util.shuffle），炸掉、掉东西
    for (let i = blocks.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[blocks[i], blocks[j]] = [blocks[j], blocks[i]]
    }
    const lost: [number, number, number, number][] = []
    for (const [bx, by, bz] of blocks) {
      const s = h.terrain.getBlock(bx, by, bz)
      if (s === null || s === BlockType.air || !BLOCKS[BLOCK_OF[s]].breakable) continue
      const be = h.terrain.blockEntities.remove(bx, by, bz)
      const box = isBox(NAME_BY_STATE[s])
      if (box) h.drops.push(popResource(bx, by, bz, packBox(NAME_BY_STATE[s], be))) // v36
      else if (be) for (const st of be.items) if (st) h.drops.push(...dropContents(bx, by, bz, st))
      if (be?.kind === 'furnace') h.dropFurnaceXp(be, bx + 0.5, by + 0.5, bz + 0.5)
      // 网格等这一帧结束一起重建（v21：TNT 一炸两三百格）
      h.terrain.updateBlock(bx, by, bz, BlockType.air, false)
      // v21：旁边的 TNT 点着，引线很短，也不掉东西（原版 TntBlock.wasExploded）
      if (NAME_BY_STATE[s] === 'minecraft:tnt') h.entities.primeTnt(bx, by, bz, chainFuse(), opts.damage === 'player_explosion', true)
      else if (!box) lost.push([bx, by, bz, s])
    }
    void this.dropExploded(lost, opts.decay === false ? undefined : r)
    if (opts.fire)
      for (const [bx, by, bz] of blocks) {
        if (Math.floor(Math.random() * 3) !== 0) continue
        const below = h.terrain.getBlock(bx, by - 1, bz)
        if (h.terrain.getBlock(bx, by, bz) !== BlockType.air || below === null || !SOLID[below]) continue
        const soul = /soul_(sand|soil)$/.test(NAME_BY_BLOCK[BLOCK_OF[below]])
        h.set(bx, by, bz, parseState(soul ? 'minecraft:soul_fire' : 'minecraft:fire')!)
      }
    h.seen(x, y, z, r)
    boom(center) // v37
  }

  /**
   * 炸掉的方块掉东西：r 给了就每样 1 / r 的概率留下。同样的东西先并成一堆再掉（原版 addOrAppendStack，一堆最多 16 个），
   * 不然 TNT 炸一下石头地上就是一百多个掉落物
   */
  private async dropExploded(lost: [number, number, number, number][], r?: number): Promise<void> {
    const { h } = this
    const loot = await h.loot([...new Set(lost.map(([, , , s]) => NAME_BY_BLOCK[BLOCK_OF[s]]))])
    const keep = () => r === undefined || Math.random() <= 1 / r
    const piles: { at: [number, number, number]; st: ItemStack }[] = []
    for (const [x, y, z, s] of lost) {
      let stacks = loot?.(s, r) ?? null
      stacks ??= builtinLoot(s, undefined)?.filter(keep) ?? null
      if (stacks === null) {
        const item = itemOfBlock(s)
        stacks = item && keep() ? [{ item, count: 1 }] : []
      }
      for (const st of stacks) {
        let left = st.count
        const max = Math.min(16, maxStack(st.item))
        for (const p of piles) {
          if (left <= 0) break
          const n = sameItem(p.st, st) ? Math.min(left, max - p.st.count) : 0
          if (n <= 0) continue
          p.st = withCount(p.st, p.st.count + n)
          left -= n
        }
        if (left > 0) piles.push({ at: [x, y, z], st: withCount(st, left) })
      }
    }
    for (const { at, st } of piles) h.drops.push(popResource(...at, st))
  }
}
