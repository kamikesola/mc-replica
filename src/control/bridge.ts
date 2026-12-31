import { sound } from '../sound/bus'
import { ROCKET } from './flight'
import { Crystal } from '../entity/dragon/crystal'
import type { Dragon } from '../entity/dragon/dragon'
import { BlockType, NAME_BY_STATE } from '../terrain/blocks'
import { popResource } from '../items/entities'
import type { ItemStack } from '../items/items'
import { bestNeighborSignal } from '../terrain/redstone'
import { Enderman } from '../entity/enderman'
import { Slime } from '../entity/slime'
import { isMobKind } from '../entity/types'
import type { Boat } from '../entity/boat'
import type { Minecart } from '../entity/cart'
import { containerAt, addItem } from '../items/hopper'
import { ThrownItem } from '../entity/thrown'
import { isInstant } from '../player/effects'
import { potionStack } from '../items/potions'
import { RANDOM_TICKING } from '../terrain/growth'
import { NOT_PET, type GameBridge, type MobHandle, type PlayerHandle, type RideHandle } from '../mod/script'
import type { Vec3 } from './physics'
import type { Realm } from './realm'
import type { Worlds } from './worlds'
import type { Person } from './person'
import { isPureFluid } from './aim'
import { farewell, invite, Puppet } from './puppet'

/**
 * 世界给 mod 脚本的那一面（v42 从 Control 里搬出来）：mod/script.ts 只认 GameBridge 这个接口，这里把它接到 Realm 和里面的人身上。
 */
export class Bridge {
  constructor(private readonly worlds: Worlds) {}
  /** 正在动的那个世界；不在 tick 里（命令、按键）是坐在键盘前的人在的那个 */
  private get realm(): Realm {
    return this.worlds.here
  }

  private readonly handles = new WeakMap<Person, PlayerHandle>()
  /** 脚本手里的一个人（v42 起每个人一个，一直是同一个对象） */
  handle(p: Person): PlayerHandle {
    let h = this.handles.get(p)
    if (!h) this.handles.set(p, (h = personHandle(p)))
    return h
  }


  /** 给 mod 脚本的接口（mod/script.ts 的 GameBridge） */
  scriptBridge(): GameBridge {
    return {
      getBlock: (x, y, z) => this.realm.terrain.getBlock(x, y, z),
      setBlock: (x, y, z, s) => {
        if (this.realm.terrain.getBlock(x, y, z) === null) return false
        this.realm.terrain.updateBlock(x, y, z, s)
        return true
      },
      dropItem: (x, y, z, st) => void this.realm.drops.push(popResource(x, y, z, st)),
      dropXp: (x, y, z, n) => this.realm.entities.dropXp(x + 0.5, y + 0.5, z + 0.5, n),
      give: (st) => {
        this.handle(this.worlds.shown.leader).give!(st)
      },
      message: (text, where) => this.realm.say(text, where),
      player: () => this.handle(this.worlds.shown.leader),
      // v42
      players: () => this.realm.everyone.map((p) => this.handle(p)),
      addPlayer: (name, at, mode) => this.handle(invite(this.realm, name, at, mode)),
      chunks: () => this.realm.terrain.chunks.values(),
      around: () => this.realm.people.map((p) => p.player.pos),
      getTime: () => this.realm.terrain.dayTime,
      setTime: (t) => void (this.realm.terrain.dayTime = t),
      // v17：作物、树苗、草、树叶……
      vanillaTicking: RANDOM_TICKING,
      vanillaRandomTick: (x, y, z, s) => this.realm.terrain.growth.randomTick(x, y, z, s),
      // v20：天气、闪电、生物、游戏规则
      getWeather: () => this.realm.terrain.weather.state.kind,
      setWeather: (kind, ticks) => this.realm.terrain.weather.state.set(kind, this.realm.terrain.weather.random, ticks),
      isRainingAt: (x, y, z) => this.realm.terrain.weather.rainingAt(x, y, z),
      strikeLightning: (x, y, z, visualOnly) => this.realm.terrain.weather.strike(x, y, z, visualOnly) !== null,
      // v22：让一格方块掉下来；容器里的东西
      fall: (x, y, z) => {
        const s = this.realm.terrain.getBlock(x, y, z)
        if (s === null || s === BlockType.air || isPureFluid(s)) return false
        this.realm.terrain.fall(x, y, z, s)
        return true
      },
      container: (x, y, z) => containerAt(this.realm.terrain.hopperWorld, x, y, z),
      signalAt: (x, y, z) => bestNeighborSignal(this.realm.terrain.placeWorld, x, y, z),
      listenSignal: (b) => this.worlds.realms.forEach((r) => r.terrain.redstone.listening.add(b)),
      carts: (x, y, z, r, boats) => {
        const d = (c: Minecart | Boat) => Math.hypot(c.pos.x - x, c.pos.y - y, c.pos.z - z)
        const list: (Minecart | Boat)[] = boats ? this.realm.entities.boats : this.realm.entities.carts
        return list.filter((c) => !c.removed && d(c) <= r).sort((a, b) => d(a) - d(b)).map((c) => this.realm.leader.vehicles.handle(c))
      },
      insert: (x, y, z, st) => {
        const c = containerAt(this.realm.terrain.hopperWorld, x, y, z)
        return c ? (addItem(null, c, st, null)?.count ?? 0) : st.count
      },
      sound: (id, x, y, z, volume, pitch, source) => sound(id, { x, y, z }, volume, pitch, source), // v37
      splash: (x, y, z, potion, lingering) => {
        const t = new ThrownItem(lingering ? 'lingering_potion' : 'splash_potion', x, y, z, null, potionStack(lingering ? 'minecraft:lingering_potion' : 'minecraft:splash_potion', potion))
        this.realm.projectiles.shatter(t, { x: Math.floor(x), y: Math.floor(y) - 1, z: Math.floor(z), nx: 0, ny: 1, nz: 0 })
      },
      // v28
      dimension: () => this.realm.terrain.dimension,
      changeDimension: (to, at) => this.handle(this.worlds.shown.leader).changeDimension!(to, at),
      dimensions: () => this.worlds.realms.filter((r) => r.terrain.info && !r.crossing.travelling).map((r) => r.terrain.dimension), // v47
      within: (d, f) => this.worlds.within(d, f),
      // v29
      locate: (x, z, id) => this.realm.terrain.locate(x, z, id),
      // v32
      place: async (kind, id, x, y, z, rot) => {
        const r = await this.realm.terrain.place(kind, id, x, y, z, rot)
        return r && { blocks: r.placed, skipped: r.skipped, mobs: r.mobs.filter((m) => this.realm.entities.putMade(m)).length }
      },
      spawner: (x, y, z) => {
        const s = this.realm.terrain.getBlock(x, y, z)
        const be = s !== null && NAME_BY_STATE[s] === 'minecraft:spawner' ? this.realm.terrain.blockEntities.getOrCreate(x, y, z, 'minecraft:spawner') : null
        return be?.kind === 'spawner' ? be : null
      },
      setSpawner: (x, y, z, kind) => isMobKind(kind) && this.realm.spawning.setCage(x, y, z, kind),
      // v41
      beacon: (x, y, z) => this.realm.beacons.at(x, y, z),
      setBeacon: (x, y, z, primary, secondary) => this.realm.beacons.set(x, y, z, primary, secondary),
      bossBar: (id, bar) => void (bar ? this.realm.bosses.extra.set(id, { id, ...bar }) : this.realm.bosses.extra.delete(id)),
      // v30
      mobs: (x, y, z, r) => {
        const far = (p: Vec3) => Math.hypot(p.x - x, p.y - y, p.z - z)
        const dragons = this.realm.dragons.list.filter((o) => !o.dead && far(o.pos) <= r)
        return [...this.realm.entities.mobs.filter((m) => !m.dead && far(m.pos) <= r), ...dragons].sort((a, b) => far(a.pos) - far(b.pos)).map((m) => ('partList' in m ? this.dragonHandle(m) : this.realm.leader.animals.handle(m, () => this.realm.leader.mode === 'survival')))
      },
      fireball: (x, y, z, d, power) => {
        const t = new ThrownItem(power === null ? 'small_fireball' : 'fireball', x, y, z, null)
        const l = Math.hypot(d.x, d.y, d.z)
        t.velocity = { x: (d.x / l) * 0.1, y: (d.y / l) * 0.1, z: (d.z / l) * 0.1 }
        if (power !== null) t.power = power
        this.realm.entities.thrown.push(t)
      },
      explode: (x, y, z, power, fire) => this.realm.blast.explode(null, x, y, z, power, { fire, damage: 'explosion' }),
      summon: (kind, x, y, z, opts) => {
        // v21：点着的 TNT 也能放
        if (kind === 'tnt') {
          const t = this.realm.entities.primeTnt(0, 0, 0, undefined, false, true)
          t.pos = { x, y, z }
          t.prevPos = { x, y, z }
          return true
        }
        if (this.realm.leader.vehicles.spawn(kind, x, y, z)) return true // v25：矿车；v38：船
        // v35
        if (kind === 'ender_dragon') return this.realm.dragons.summon(x, y, z), true
        if (kind === 'firework_rocket') return !!this.realm.flight.launch({ x, y, z }, { item: ROCKET, count: 1 }) // v36
        if (kind === 'end_crystal') return !!this.realm.dragons.crystals.push(new Crystal(x, y, z))
        if (!isMobKind(kind)) return false
        const m = this.realm.entities.summon(kind, x, y, z, Math.random() * 360)
        if (opts?.size !== undefined && m instanceof Slime) m.setSize(opts.size)
        if (opts?.carrying !== undefined && m instanceof Enderman) m.carried = opts.carrying
        return true
      },
      callTrader: () => this.realm.arrivals.now(), // v51
      rules: this.realm.rules
    }
  }

  /** 给 mod 脚本的末影龙（v35） */
  dragonHandle(d: Dragon): MobHandle {
    const alive = () => !d.dead && !d.removed && this.realm.dragons.list.includes(d)
    return Object.freeze({
      ...NOT_PET,
      type: 'minecraft:ender_dragon',
      get x() {
        return d.pos.x
      },
      get y() {
        return d.pos.y
      },
      get z() {
        return d.pos.z
      },
      get health() {
        return d.vitals.health
      },
      get maxHealth() {
        return d.vitals.maxHealth
      },
      baby: false,
      size: null,
      holding: null,
      get hunting() {
        return d.phase.name === 'strafing' || d.phase.name === 'charging'
      },
      get removed() {
        return !alive()
      },
      provoke: () => {
        const p = this.realm.near(d.pos).mobWorld().player
        if (!alive() || !p?.targetable || d.phase.name === 'dying') return false
        d.strafe(null, p)
        return true
      },
      calm: () => {
        if (alive() && d.phase.name !== 'dying') d.setPhase('holding')
      },
      hurt: (n: number) => alive() && d.hurt('head', 'player_attack', n, { byPlayer: true }),
      setVelocity: (x: number, y: number, z: number) => {
        if ([x, y, z].every(Number.isFinite)) d.velocity = { x, y, z }
      },
      remove: () => {
        if (alive()) d.removed = true
      }
    })
  }
}

function personHandle(p: Person): PlayerHandle {
  return {
    name: p.name,
    get bot() {
      return p.brain instanceof Puppet // v44：来做客的是真的人
    },
    give: (st) => {
      const left = p.inventory.addStack({ ...st })
      if (left > 0) p.throwStack({ ...st, count: left })
    },
    message: (text, where) => void p.onMessage?.(text, where),
    // v45
    get guest() {
      return !!p.brain?.remote
    },
    // v46
    get ping() {
      return p.brain?.ping ?? 0
    },
    // v47
    get dimension() {
      return p.dimension
    },
    changeDimension: (to, at) => p.realm.crossing.changeDimension(to, at && { kind: 'at', ...at }, p),
    // v48
    get vehicle() {
      const v = p.vehicles.riding
      return v && Object.freeze(Object.create(p.vehicles.handle(v), { seat: { get: () => p.vehicles.place, enumerable: true }, driving: { get: () => p.vehicles.driving === v, enumerable: true } }) as RideHandle)
    },
    dismount: () => {
      const on = !!p.vehicles.riding
      p.vehicles.leave()
      return on
    },
    get screen() {
      return p.desk.page?.kind ?? null
    },
    openMenu: (m) => p.desk.openMod(m),
    closeScreen: () => p.desk.close(),
    leave: () => farewell(p),
    say: (text) => p.realm.say(`<${p.name}> ${text}`, 'chat'),
    setMode: (mode) => p.setMode(mode),
    take: () => p.realm.seat(p),
    puppet: () => (p.leads ? null : p.brain instanceof Puppet ? p.brain : null),
    get x() {
      return p.player.pos.x
    },
    get y() {
      return p.player.pos.y
    },
    get z() {
      return p.player.pos.z
    },
    get health() {
      return p.vitals.health
    },
    get maxHealth() {
      return p.vitals.maxHealth
    },
    get food() {
      return p.vitals.food.foodLevel
    },
    get mode() {
      return p.mode
    },
    get sneaking() {
      return p.sneaking
    },
    get held() {
      return p.held
    },
    get offhand() {
      return p.inventory.offhand
    },
    // v36
    get gliding() {
      return p.player.gliding
    },
    get velocity() {
      return p.player.velocity
    },
    setVelocity: (x: number, y: number, z: number) => void (p.player.velocity = { x, y, z }),
    get level() {
      return p.xp.level
    },
    get totalXp() {
      return p.xp.total
    },
    giveXp: (n: number) => p.xp.add(n),
    giveLevels: (n: number) => p.xp.addLevels(n),
    setHeld: (st: ItemStack | null) => void (p.inventory.slots[p.slot] = st),
    setHealth: (h: number) => p.vitals.setHealth(h),
    consumeHeld: (n: number) => {
      if (p.mode === 'survival' && n > 0) p.inventory.take(p.slot, n)
    },
    teleport: (x: number, y: number, z: number) => p.teleport(x, y, z),
    // v26
    effects: () => [...p.vitals.effects].map(([id, e]) => ({ id: `minecraft:${id}`, amplifier: e.amplifier, duration: e.duration })),
    addEffect: (id: string, amplifier: number, ticks: number) => {
      if (isInstant(id)) p.vitals.applyInstant(id, amplifier)
      else return p.vitals.addEffect(id, amplifier, ticks)
      return true
    },
    removeEffect: (id: string | null) => {
      if (id !== null) return p.vitals.removeEffect(id)
      const any = p.vitals.effects.size > 0
      p.vitals.clearEffects()
      return any
    }
  }
}
