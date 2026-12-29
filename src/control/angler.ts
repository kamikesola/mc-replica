import { castHook, FishingHook, mathRandom, pullHooked, reelVelocity, type HookFx, type HookTarget, type HookWorld } from '../entity/fishing'
import { ExperienceOrb } from '../entity/orb'
import { fishingLuck, fishingSpeed } from '../items/enchant'
import { ItemEntity } from '../items/entities'
import { itemInfo, stacksFromScript } from '../mod/script'
import type { ItemStack } from '../items/items'
import { loadLootTable, lootTables } from '../items/lootLoader'
import type { LivingWorld } from '../player/living'
import { sound, tossPitch, wobble } from '../sound/bus'
import { vanillaYaw } from '../terrain/placement'
import type { Me } from './me'

export interface AnglerHost {
  world: LivingWorld
  puff(x: number, y: number, z: number, kind: HookFx): void
}

/**
 * 钓鱼（v21，v37 从 Control 里搬出来）：甩竿、收线、浮标每 tick
 */
export class Angler {
  constructor(
    private readonly me: Me,
    private readonly h: AnglerHost
  ) {}

  /** 甩出去的浮标 */
  hook: FishingHook | null = null

  /** 鱼竿（原版 FishingRodItem.use）：没甩就甩出去，甩了就收回来 */
  use(): boolean {
    const me = this.me
    const held = me.held
    if (held?.item !== 'minecraft:fishing_rod' || me.useDelay > 0) return false
    me.useDelay = 4
    sound(`entity.fishing_bobber.${this.hook ? 'retrieve' : 'throw'}`, me.player.pos, this.hook ? 1 : 0.5, tossPitch(), 'neutral')
    if (this.hook) {
      const wear = this.reel(this.hook, held)
      this.hook = null
      if (wear > 0) me.spend(wear)
      return true
    }
    void loadLootTable('minecraft:gameplay/fishing')
    const p = me.player.pos
    const c = castHook({ x: p.x, y: p.y + me.eye, z: p.z }, vanillaYaw(me.yaw), (-me.head.rotation.x * 180) / Math.PI)
    this.hook = new FishingHook(c.pos, c.velocity, fishingLuck(held), fishingSpeed(held))
    return true
  }

  /** 收线（原版 FishingHook.retrieve）：钩着东西就拽过来，正咬着就钓上来；返回鱼竿掉几点耐久 */
  private reel(h: FishingHook, rod: ItemStack): number {
    const me = this.me
    const p = me.player.pos
    let wear = 0
    if (h.hooked) {
      pullHooked(h, p)
      wear = h.hooked.item ? 3 : 5
    } else if (h.nibble > 0) {
      this.land(h, rod)
      wear = 1
    }
    return h.onGround ? 2 : wear
  }

  /** 钓上来：从浮标那里飞过来，每样东西 1..6 点经验掉在玩家身边 */
  private land(h: FishingHook, rod: ItemStack): void {
    const me = this.me
    const biome = me.terrain.climateAt(Math.floor(h.pos.x), Math.floor(h.pos.z))?.id
    let stacks = lootTables.fishing({ luck: h.luck, open: h.open, biome }) ?? []
    if (me.scripts?.listens('fish')) {
      const e = me.scripts.emit('fish', { x: h.pos.x, y: h.pos.y, z: h.pos.z, items: stacks.map((st) => itemInfo(st)!), rod: itemInfo(rod)!, openWater: h.open })
      if (e.cancelled) return
      stacks = stacksFromScript(e.items, stacks)
    }
    const p = me.player.pos
    for (const st of stacks) {
      me.drops.push(new ItemEntity(st, h.pos, reelVelocity(h.pos, p), 0))
      me.entities.orbs.push(new ExperienceOrb(p.x, p.y + 0.5, p.z + 0.5, 1 + Math.floor(Math.random() * 6)))
    }
  }

  /** 每 tick：浮标自己动；人死了、换了东西、走远了就收掉 */
  tick(): void {
    const me = this.me
    const h = this.hook
    if (!h) return
    if (me.vitals.dead || ![me.held, me.inventory.offhand].some((st) => st?.item === 'minecraft:fishing_rod') || h.tooFar(me.player.pos)) {
      this.hook = null
      return
    }
    h.tick(this.hookWorld())
    if (h.removed) this.hook = null
  }

  private hookWorld(): HookWorld {
    const me = this.me
    return {
      ...this.h.world,
      rainingAt: (x, y, z) => me.terrain.weather.rainingAt(x, y, z),
      seesSky: (x, y, z) => (me.terrain.lightAt(x, y, z)?.sky ?? 15) >= 15,
      targets: () => [
        ...me.entities.mobs.filter((m) => !m.dead).map((m): HookTarget => ({
          get pos() {
            return m.pos
          },
          get velocity() {
            return m.body.velocity
          },
          width: m.body.body.width,
          height: m.body.body.height,
          gone: () => m.dead || m.removed
        })),
        ...me.entities.fleet.all.map((c): HookTarget => ({
          get pos() {
            return c.pos
          },
          get velocity() {
            return c.velocity
          },
          width: c.box.maxX - c.box.minX,
          height: c.box.maxY - c.box.minY,
          gone: () => c.removed
        })),
        ...me.drops.map((d): HookTarget => ({ pos: d.pos, velocity: d.vel, width: ItemEntity.SIZE, height: ItemEntity.SIZE, gone: () => d.removed, item: true }))
      ],
      random: mathRandom,
      fx: (kind, x, y, z, n) => {
        if (kind === 'bite') sound('entity.fishing_bobber.splash', { x, y, z }, 0.25, wobble(0.4), 'neutral') // v37：上钩了
        const count = kind === 'enter' || kind === 'bite' ? 8 : kind === 'trail' ? 2 : n
        const spread = kind === 'bite' || kind === 'enter' ? 0.25 : kind === 'splash' ? 0.1 : 0.03
        for (let i = 0; i < count; i++) this.h.puff?.(x + (Math.random() - 0.5) * 2 * spread, y, z + (Math.random() - 0.5) * 2 * spread, kind)
      }
    }
  }
}
