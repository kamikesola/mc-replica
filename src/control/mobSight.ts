import { GIFTS } from '../entity/cat'
import type { Mob, MobWorld } from '../entity/mob'
import type { HostileWorld } from '../entity/monster'
import { SAFE_ARMOR } from '../entity/piglins'
import { ItemEntity } from '../items/entities'
import type { ItemStack } from '../items/items'
import { BARTER, loadLootTable, lootTables } from '../items/lootLoader'
import { itemInfo, stacksFromScript } from '../mod/script'
import type { LivingWorld } from '../player/living'
import type { Difficulty } from '../player/vitals'
import { timeOfDay } from '../sky/formulas'
import { BlockType, parseState } from '../terrain/blocks'
import { survives } from '../terrain/plants'
import type { Animals } from './animals'
import type { Me } from './me'
import { AABB, type Vec3 } from './physics'
import type { Bosses } from './bosses'
import type { Leads } from './leads'
import type { Village } from './village'

export interface SightHost {
  world: LivingWorld
  animals: Animals
  village: Village
  bosses: Bosses
  leads: Leads
  hostile(): HostileWorld
  /** 这一刻的玩家 */
  now(): { difficulty: Difficulty; look: Vec3; knockbackResistance: number; sleeping: boolean; sleepCounter: number; griefing: boolean }
}
/** 羊吃草：草方块变成泥土 */
const SNOW = parseState('minecraft:snow')!
const GRASS = { tall: BlockType.short_grass, dirt: BlockType.dirt }

/**
 * 生物看到的世界（v11；v40 从 Control 里搬出来）：方块、玩家在哪、手上拿着什么，要世界替它们做的事（掉东西、生宝宝、和猪灵换东西……）。
 */
export class MobSight {
  constructor(
    private readonly me: Me,
    private readonly h: SightHost
  ) {}

  world(): MobWorld {
    const { me, h } = this
    const { entities, terrain, drops, inventory, vitals } = me
    const p = me.player.pos
    const n = h.now()
    return {
      ...h.world,
      minY: h.world.minY,
      player: {
        x: p.x,
        y: p.y,
        z: p.z,
        eyeY: p.y + me.eye,
        held: me.held?.item ?? null,
        off: inventory.offhand?.item ?? null,
        alive: !vitals.dead,
        // v11.1：怪物只打生存模式的玩家；潜行时发现距离 × 0.8
        targetable: me.mode === 'survival' && !vitals.dead && n.difficulty !== 'peaceful',
        sneaking: me.player.pose === 'crouching',
        invisible: vitals.effects.has('invisibility'),
        armorPieces: inventory.armor.filter(Boolean).length,
        head: inventory.armor[3]?.item ?? null,
        width: me.player.body.width,
        height: me.player.body.height,
        // v27：末影人看他往哪看，女巫看他的血和效果
        look: n.look,
        health: vitals.health,
        velocity: me.player.velocity,
        hasEffect: (id) => vitals.effects.has(id),
        gold: inventory.armor.some((s) => !!s && SAFE_ARMOR.has(s.item)),
        knockbackResistance: n.knockbackResistance,
        id: me.id,
        sleeping: n.sleeping ? n.sleepCounter : undefined,
        slept: n.sleepCounter,
        attacker: h.animals.attacker,
        struck: h.animals.struck
      },
      // v31
      nearMobs: (box) => entities.mobs.filter((m) => !m.dead && box.intersects(AABB.body(m.pos, m.body.body.width, m.body.body.height))),
      items: (box) => drops.filter((d) => !d.removed && box.intersects(d.box)),
      piglinSafe: terrain.dimension === 'nether',
      gameTime: terrain.gameTick,
      toss: (st, from, v) => void drops.push(new ItemEntity(st, from, v, 10)),
      spill: (st, at, lasting) => {
        const d = new ItemEntity(st, at, { x: Math.random() * 0.2 - 0.1, y: 0.2, z: Math.random() * 0.2 - 0.1 }, 10)
        if (lasting) d.age = -6000 // v41：下界之星在地上放 10 分钟（原版 setExtendedLifetime）
        drops.push(d)
      },
      barter: (m) => this.barter(m),
      hostile: h.hostile(),
      griefing: n.griefing,
      crowded: (box, except) =>
        entities.mobs.some((m) => m !== except && !m.dead && box.intersects(AABB.body(m.pos, m.body.body.width, m.body.body.height))) || entities.carts.some((c) => !c.removed && box.intersects(c.box)),
      love: { mate: (m) => entities.findMate(m), breed: (a, b) => h.animals.breed(a, b) },
      sparkle: (m, kind, k) => h.animals.sparkle(m, kind, k),
      // v39
      mayTame: (m) => h.animals.mayTame(m),
      opened: (x, y, z) => terrain.isOpened(x, y, z),
      timeOfDay: timeOfDay(terrain.dayTime),
      gift: (at) => void this.catGift(at),
      village: h.village, // v40
      boom: h.bosses.boom, // v41
      grave: h.bosses.grave,
      // v51：拴绳的另一头；雪傀儡走过铺一层雪
      holder: h.leads.holder,
      settle: (x, y, z) => {
        if (terrain.getBlock(x, y, z) === BlockType.air && survives(terrain.placeWorld, x, y, z, SNOW)) terrain.updateBlock(x, y, z, SNOW)
      },
      setBlock: (x, y, z, s) => terrain.updateBlock(x, y, z, s),
      grass: GRASS,
      drop: (item, x, y, z) => drops.push(new ItemEntity({ item, count: 1 }, { x, y, z }, { x: (Math.random() - Math.random()) * 0.1, y: 0.2, z: (Math.random() - Math.random()) * 0.1 }, 10)),
      random: Math.random,
      adultNear: (m) => {
        let best: Mob | null = null
        let bd = 64
        for (const o of entities.mobs) {
          if (o === m || o.kind !== m.kind || o.isBaby || o.dead) continue
          const d = (o.pos.x - m.pos.x) ** 2 + (o.pos.y - m.pos.y) ** 2 + (o.pos.z - m.pos.z) ** 2
          if (d < bd) {
            bd = d
            best = o
          }
        }
        return best?.pos ?? null
      }
    }
  }

  /** 猪灵看完金锭了，扔回来什么（v31）；mod 能改 */
  private barter(m: Mob): ItemStack[] {
    const { scripts } = this.me
    let items = lootTables.gift(BARTER) ?? []
    if (scripts?.listens('barter')) {
      const e = scripts.emit('barter', { x: m.pos.x, y: m.pos.y, z: m.pos.z, items: items.map((st) => itemInfo(st)!) })
      items = e.cancelled ? [] : stacksFromScript(e.items, items)
    }
    return items
  }
  /** 猫早上叼来一样东西（v39）；有原版数据就用原版的表 */
  private async catGift(at: Vec3): Promise<void> {
    await loadLootTable('minecraft:gameplay/cat_morning_gift')
    const got = lootTables.gift('minecraft:gameplay/cat_morning_gift')
    let n = Math.floor(Math.random() * GIFTS.reduce((s, [, w]) => s + w, 0))
    const own = GIFTS.find(([, w]) => (n -= w) < 0)!
    for (const st of got ?? [{ item: `minecraft:${own[0]}`, count: 1 }]) this.h.animals.gift(at, st)
  }
}
