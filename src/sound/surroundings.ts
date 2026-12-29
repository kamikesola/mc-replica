import type { Vec3 } from '../control/physics'
import { BLOCK_OF, BlockType, FLUIDS, FluidKind, NAME_BY_BLOCK, propOf, STATE_COUNT } from '../terrain/blocks'
import { sound, soundAt, within, type Source } from './bus'

/**
 * 周围自己响的（v37）：火、岩浆、流水、传送门、炉子，雨声、洞里的怪声，还有一直响着的风声、车轮声。
 *
 * 原版客户端每 tick 在身边 16 格、32 格里各抽 667 格，抽中火就有 1/24 的机会响一声，抽中岩浆 1/100……
 * 所以离得近、数量多，响得就勤。抽中了做什么（animateTick）服务端的 jar 里也有，几率、音量、音高都是照它写的；
 * 抽多少格、雨声、洞里的怪声是客户端的，没有对照过。
 */

type At = [x: number, y: number, z: number]
const enum Kind {
  none,
  fire,
  lava,
  water,
  portal,
  furnace,
  blast,
  smoker,
  campfire,
  candle
}
const KIND = new Uint8Array(STATE_COUNT)
for (let s = 0; s < STATE_COUNT; s++) {
  const n = (NAME_BY_BLOCK[BLOCK_OF[s]] ?? '').slice(10)
  const lit = propOf(s, 'lit') === 'true'
  const f = FLUIDS[s]
  if (/^(soul_)?fire$/.test(n)) KIND[s] = Kind.fire
  else if (n === 'nether_portal') KIND[s] = Kind.portal
  else if (lit && n === 'furnace') KIND[s] = Kind.furnace
  else if (lit && n === 'blast_furnace') KIND[s] = Kind.blast
  else if (lit && n === 'smoker') KIND[s] = Kind.smoker
  else if (lit && /campfire$/.test(n)) KIND[s] = Kind.campfire
  else if (lit && /candle/.test(n)) KIND[s] = Kind.candle
  else if (f.kind === FluidKind.lava) KIND[s] = Kind.lava
  else if (f.kind === FluidKind.water && !f.source && !f.falling) KIND[s] = Kind.water
}
const one = (n: number) => Math.random() * n < 1

/** 抽中了一格 */
export function murmur(s: number, x: number, y: number, z: number, block: (x: number, y: number, z: number) => number | null): void {
  switch (KIND[s]) {
    case Kind.fire:
      if (one(24)) soundAt('block.fire.ambient', x, y, z, within(1, 1), within(0.3, 0.7))
      return
    case Kind.lava: {
      const up = block(x, y + 1, z)
      if (up !== BlockType.air) return
      if (one(100)) sound('block.lava.pop', { x: x + Math.random(), y: y + 1, z: z + Math.random() }, within(0.2, 0.2), within(0.9, 0.15))
      if (one(200)) sound('block.lava.ambient', { x, y, z }, within(0.2, 0.2), within(0.9, 0.15))
      return
    }
    case Kind.water:
      if (one(64)) soundAt('block.water.ambient', x, y, z, within(0.75, 0.25), within(0.5, 1))
      return
    case Kind.portal:
      if (one(100)) soundAt('block.portal.ambient', x, y, z, 0.5, within(0.8, 0.4))
      return
    case Kind.furnace:
    case Kind.blast:
    case Kind.smoker:
      if (one(10)) sound(KIND[s] === Kind.furnace ? 'block.furnace.fire_crackle' : KIND[s] === Kind.blast ? 'block.blastfurnace.fire_crackle' : 'block.smoker.smoke', { x: x + 0.5, y, z: z + 0.5 })
      return
    case Kind.campfire:
      if (one(10)) soundAt('block.campfire.crackle', x, y, z, within(0.5, 1), within(0.6, 0.7))
      return
    case Kind.candle:
      if (Math.random() < 0.17) soundAt('block.candle.ambient', x, y, z, within(1, 1), within(0.3, 0.7))
  }
}

export interface Around {
  block(x: number, y: number, z: number): number | null
  light(x: number, y: number, z: number): { sky: number; block: number } | null
  /** 这一列最上面不是空气的有多高 */
  top(x: number, z: number): number | null
  rainingAt(x: number, y: number, z: number): boolean
  /** 雨下得多大，0..1 */
  rain(): number
  dimension(): string
  /** 站在哪个群系（minecraft:nether_wastes）；还不知道是空的 */
  biome(): string
  feet(): Vec3
  eye(): Vec3
  /** 眼睛在水里 */
  under(): boolean
  /** 滑翔了多少 tick，多快 */
  glide(): { ticks: number; speed: number } | null
  carts(): { key: object; pos: Vec3; speed: number; mine: boolean }[]
  hum(key: string, id: string, volume: number, pitch: number, source: Source, at?: Vec3): void
}

export class Surroundings {
  private rainTime = 0
  /** 洞里待得越暗越久，越可能听见怪声（原版 moodiness，到 1 就响一次） */
  mood = 0
  private wet = false
  private sunk = 0
  private readonly rolling = new WeakMap<object, { pitch: number; n: number }>()
  private rolls = 0

  constructor(private readonly w: Around) {}

  tick(): void {
    this.rainfall()
    this.gloom()
    this.water()
    this.wind()
    this.wheels()
    const b = this.w.biome().replace(/^minecraft:/, '')
    if (/^(nether_wastes|crimson_forest|warped_forest|soul_sand_valley|basalt_deltas)$/.test(b)) this.w.hum('biome', `ambient.${b}.loop`, 0.5, 1, 'ambient')
  }

  /** 雨声：在身边随便找一格淋得到雨的地方响；头顶有东西挡着（在屋里）就闷一些 */
  private rainfall(): void {
    const r = this.w.rain()
    if (r <= 0) return
    const { x, y, z } = this.w.eye()
    const [px, py, pz] = [Math.floor(x), Math.floor(y), Math.floor(z)]
    let hit: At | null = null
    for (let i = 0; i < Math.ceil(10 * r * r); i++) {
      const [a, c] = [px + Math.floor(Math.random() * 21) - 10, pz + Math.floor(Math.random() * 21) - 10]
      const top = this.w.top(a, c)
      if (top !== null && top + 1 > (-10 + py) && top + 1 <= py + 10 && this.w.rainingAt(a, top + 1, c)) hit = [a, top, c]
    }
    if (!hit || Math.floor(Math.random() * 3) >= this.rainTime++) return
    this.rainTime = 0
    const over = hit[1] > py + 1 && (this.w.top(px, pz) ?? py) > py
    sound(over ? 'weather.rain.above' : 'weather.rain', { x: hit[0], y: hit[1], z: hit[2] }, over ? 0.1 : 0.2, over ? 0.5 : 1, 'weather')
  }

  /** 每 tick 看身边 8 格里随便一格的光：照得到天就安心得快，方块的光也能压下去，越黑涨得越快（全黑 6000 tick 满） */
  private gloom(): void {
    const { x, y, z } = this.w.eye()
    const r = () => Math.floor(Math.random() * 17) - 8
    const at: At = [Math.floor(x) + r(), Math.floor(y) + r(), Math.floor(z) + r()]
    const l = this.w.light(...at)
    if (!l) return
    this.mood = Math.max(0, l.sky > 0 ? this.mood - (l.sky / 15) * 0.001 : this.mood - (l.block - 1) / 6000)
    if (this.mood < 1) return
    this.mood = 0
    // 从那个方向 2 格外传来
    const [dx, dy, dz] = [at[0] + 0.5 - x, at[1] + 0.5 - y, at[2] + 0.5 - z]
    const d = Math.hypot(dx, dy, dz) || 1
    const b = this.w.biome().replace(/^minecraft:/, '')
    const id = this.w.dimension() === 'nether' && b ? `ambient.${b}.mood` : 'ambient.cave'
    sound(id, { x: x + (dx / d) * 2, y: y + (dy / d) * 2, z: z + (dz / d) * 2 }, 1, 1, 'ambient')
  }

  private water(): void {
    const now = this.w.under()
    if (now !== this.wet) sound(`ambient.underwater.${now ? 'enter' : 'exit'}`, this.w.eye(), 0.5, 1, 'ambient', true)
    this.wet = now
    this.sunk = now ? Math.min(40, this.sunk + 1) : Math.max(0, this.sunk - 4)
    if (this.sunk) this.w.hum('water', 'ambient.underwater.loop', this.sunk / 40, 1, 'ambient')
  }

  /** 鞘翅的风声：张开一秒以后才有，越快越响，再快就越尖（原版 ElytraOnPlayerSoundInstance） */
  private wind(): void {
    const g = this.w.glide()
    if (!g || g.ticks < 20) return
    let v = Math.min(1, g.speed ** 2 / 4)
    const pitch = v > 0.8 ? 1 + (v - 0.8) : 1
    if (g.ticks < 40) v *= (g.ticks - 20) / 20
    this.w.hum('elytra', 'item.elytra.flying', v, pitch, 'players')
  }

  /** 矿车：在外面听是一个声音，坐在里面还有一个（原版 MinecartSoundInstance、RidingMinecartSoundInstance） */
  private wheels(): void {
    for (const { key, pos, speed, mine } of this.w.carts()) {
      if (speed < 0.01) continue
      let r = this.rolling.get(key)
      if (!r) this.rolling.set(key, (r = { pitch: 0, n: ++this.rolls }))
      r.pitch = Math.min(1, r.pitch + 0.0025)
      this.w.hum(`cart${r.n}`, 'entity.minecart.riding', Math.min(speed, 0.5) * 0.7, Math.max(0.5, r.pitch), 'neutral', pos)
      if (mine) this.w.hum('ride', 'entity.minecart.inside', Math.min(speed, 1) * 0.75, 1, 'neutral')
    }
  }
}
