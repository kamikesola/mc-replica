
/**
 * 看得见的样子（v43）：每一类东西，别人那边要画出来得知道哪些字段。只发这些，脑子里想什么不发。
 *
 * 漏了一个字段，别人那边就少一个动作。所以这张表有测试看着：tests/net43.test.ts 让画面那边的代码跑一遍，
 * 记下它读了哪些字段，少一个就不过。
 *
 * 写法：
 *   yaw              照着发，变了才发
 *   prevYaw<yaw      上一刻的 yaw。一般正好就是上次发过去的 yaw，两边都猜得到，猜对了就不发
 *   age+             每刻差不多多（少）一样多的数。猜它接着这么走，猜对了就不发
 *   &riding          指着另一样东西（坐着的马、船）：发的是那样东西的编号
 */
export const at = 'pos.x pos.y pos.z prevPos.x<pos.x prevPos.y<pos.y prevPos.z<pos.z'
const bodyAt = at.replace(/(prevPos|pos)/g, 'body.$1')

/** 每只生物都有的 */
const MOB = `${bodyAt} yaw prevYaw<yaw headYaw prevHeadYaw<headYaw pitch prevPitch<pitch walkPos walkSpeed prevWalkSpeed<walkSpeed
  vitals.health vitals.baseHealth vitals.dead vitals.hurtTime+ vitals.fireTicks+ vitals.tickCount+ vitals.effects deathTime+ age+ removed &riding gear powered id tie tag`

/** 某几种生物才有的 */
const SOME: Record<string, string> = {
  sheep: 'color sheared eatTick+',
  chicken: 'flap prevFlap<flap flapSpeed prevFlapSpeed<flapSpeed',
  'horse donkey mule': 'coat marks armor saddle chested eat prevEat<eat rear prevRear<rear tailSwing+ body.waterHeight tamed stats',
  'pig strider': 'saddle',
  strider: 'cold',
  camel: 'saddle sits poseAge+ dashing sinceDash+',
  'llama trader_llama': 'coat strength armor chested tamed eating stats',
  wandering_trader: 'sipping customer',
  snow_golem: 'bare',
  wolf: 'variant owner anger+ collar sitting tilt prevTilt<tilt shake prevShake<shake wet armor',
  cat: 'variant owner collar sitting path speedMod crouched lie prevLie<lie',
  ocelot: 'path speedMod crouched',
  zombie: 'attackAnim prevAttackAnim<attackAnim aggressive',
  zombified_piglin: 'attackAnim prevAttackAnim<attackAnim aggressive',
  zombie_villager: 'attackAnim prevAttackAnim<attackAnim aggressive data',
  'skeleton wither_skeleton': 'attackAnim prevAttackAnim<attackAnim aggressive',
  piglin: 'attackAnim prevAttackAnim<attackAnim aggressive away pulling loaded brain.dancing brain.admiring_item',
  piglin_brute: 'attackAnim prevAttackAnim<attackAnim aggressive away',
  hoglin: 'away ram+',
  zoglin: 'ram+',
  creeper: 'swell prevSwell<swell',
  'slime magma_cube': 'size squish prevSquish<squish',
  witch: 'drinking',
  enderman: 'carried hasTarget',
  blaze: 'charged',
  ghast: 'charge+',
  shulker: 'color face slide open prevOpen<open',
  wither: 'sheared sidePitch prevSidePitch<sidePitch sideYaw prevSideYaw<sideYaw invul+',
  villager: 'job type_ level asleep unhappy+ showing',
  iron_golem: 'smash+'
}

/** 骑着的生物，身子下一步会怎么动（v48） */
const LIMBS = `body.velocity.x body.velocity.y body.velocity.z body.onGround body.horizontalCollision body.minorHorizontalCollision body.verticalCollision body.noJumpDelay
    body.jumpHeld body.stuck body.lavaHeight body.underWater body.underLava body.eyeInWater body.ledge body.adrift body.jumpBoost body.levitation body.slowFalling body.speedFactor body.stepHeight body.fixedBody vitals.fallDistance vitals.fullEffects`

/** 除了生物以外的东西 */
const THINGS = {
  drop: 'pos.x pos.y pos.z prev.x<pos.x prev.y<pos.y prev.z<pos.z stack age+ bob',
  orb: `${at} value age+`,
  tnt: `${at} fuse+`,
  falling: `${at} state`,
  arrow: `${at} yaw prevYaw<yaw pitch prevPitch<pitch shake+ damageType inGround life+ tip`,
  trident: `${at} yaw prevYaw<yaw pitch prevPitch<pitch shake+ damageType inGround`,
  thrown: `${at} kind stack velocity.x velocity.y velocity.z blue`,
  bullet: `${at} kind stack`,
  cloud: 'pos.x pos.y pos.z radius waiting color',
  eye: `${at} kind item stack isFire`,
  cart: `${at} kind yaw prevYaw<yaw hurtTime+ hurtDir damage fuel fuse+`,
  boat: `${at} kind yaw prevYaw<yaw hurtTime+ hurtDir damage status rowing paddles`,
  rocket: `${at} velocity.x velocity.y velocity.z`,
  frame: 'x y z face glow turn item',
  crystal: 'pos.x pos.y pos.z age+ bottom beam removed',
  dragon: `${at} yaw flap prevFlap<flap phase history vitals.hurtTime+ vitals.health vitals.dead deathTime+ age+ &healer`,
  hook: `${at}`,
  /** 别人眼里的一个人 */
  person: `player.pos.x player.pos.y player.pos.z player.prevPos.x<player.pos.x player.prevPos.y<player.pos.y player.prevPos.z<player.pos.z
    name mode spawned bed.sleeping slot held inventory.armor inventory.offhand hands.using sneaking &angler.hook
    vitals.effects vitals.dead vitals.hurtTime+ vitals.fireTicks+
    player.pose player.riding player.spinTicks+ player.velocity.x player.velocity.y player.velocity.z
    figure.bodyYaw figure.prevBodyYaw<figure.bodyYaw figure.headYaw figure.prevHeadYaw<figure.headYaw figure.pitch figure.prevPitch<figure.pitch
    figure.walkPos figure.walkSpeed figure.prevWalkSpeed<figure.walkSpeed figure.glide+ figure.attack figure.prevAttack<figure.attack
    figure.ticks+ figure.wings figure.prevWings<figure.wings
    &vehicles.riding vehicles.place`,
  /** 自己的事，只告诉本人：血、饿不饿、背包、经验…… */
  self: `inventory.slots cursor desk.page desk.cells desk.dials bed.sleepCounter+ attackTicker+ eye prevEye<eye work.mining portal.inside cooldowns
    vitals.health vitals.baseHealth vitals.absorption vitals.air vitals.maxAir vitals.tickCount+ vitals.armor vitals.toughness vitals.difficulty vitals.fullEffects
    vitals.food.foodLevel vitals.food.saturation xp.level xp.progress xp.total xp.score
    player.horizontalCollision player.minorHorizontalCollision player.verticalCollision player.noJumpDelay player.jumpHeld player.glideTicks+ player.stuck player.climbing player.afloat player.ledge player.adrift
    player.waterHeight player.lavaHeight player.sneakMultiplier player.waterEfficiency player.jumpBoost player.levitation player.slowFalling player.dolphinsGrace player.stepHeight
    player.onGround player.flying player.sprinting player.gliding player.walkDist player.prevWalkDist<player.walkDist player.bob player.prevBob<player.bob
    player.underWater player.underLava player.eyeInWater player.speedFactor player.fixedBody
    vehicles.charge vehicles.pressed vehicles.held vehicles.rushing`,
  /**
   * 自己开着的船、马（v48），只告诉开它的人：他要先走，就得知道它下一步会怎么动。
   * helmId 是它在大家那本编号里的号；两种东西差在哪个字段，tests/ride48.test.ts 每一步都比一遍
   */
  oars: 'helmId velocity.x velocity.y velocity.z spin sunk+ lastYd friction',
  reins: `helmId ${LIMBS}
    standing standFor+ spring springing leaping eating eatFor+`,
  /** 猪、炽足兽（v49） */
  lure: `helmId ${LIMBS} body.waterHeight boosting boostTime+ boostTotal`,
  /** 骆驼（v50） */
  hump: `helmId ${LIMBS} body.waterHeight spring`,
  /** 整个世界的事 */
  world: `terrain.dayTime+ terrain.gameTick+ terrain.daylightCycle terrain.weather.flash+ terrain.weather.bolts
    terrain.weather.state.raining terrain.weather.state.thundering
    terrain.weather.state.rainLevel terrain.weather.state.prevRainLevel<terrain.weather.state.rainLevel
    terrain.weather.state.thunderLevel terrain.weather.state.prevThunderLevel<terrain.weather.state.thunderLevel
    bosses.bars dragons.bar difficulty mobGriefing doMobSpawning sleepingPercentage leads.keys`,
  /** 方块里会动的：活塞推着走的、刷怪笼里转的、信标的光柱 */
  moving: 'x y z of.kind of.block of.state of.facing of.extending of.source of.progress of.last<of.progress',
  cage: 'x y z of',
  beacon: 'x y z of'
}

export type Thing = keyof typeof THINGS | `mob:${string}`

/** 一个字段：怎么读、怎么写、怎么猜 */
export interface Field {
  readonly name: string
  readonly get: (o: object) => unknown
  readonly set: (o: object, v: unknown) => void
  /** 猜：接着走（+）、第几个字段上一刻的值（<）、不变 */
  readonly guess: 'steady' | 'same' | number
  /** 指着另一样东西 */
  readonly ref: boolean
}

type Bag = Record<string, unknown>
const dig = (o: unknown, path: readonly string[]): Bag | null => {
  for (const k of path) {
    if (o === null || typeof o !== 'object') return null
    o = (o as Bag)[k]
  }
  return o as Bag | null
}

/** 每个人坐在第几个位子上（客人这边） */
export const places = new WeakMap<object, number>()

/** 不是照着字段抄的几样：发的是 get 的结果，那边用 set 装回去 */
const SPECIAL: Record<string, { get(o: Bag): unknown; set(o: Bag, v: unknown): void }> = {
  // 别人只看得见有哪几种效果（隐身、冒什么颜色），看不见还剩多久
  'vitals.effects': {
    get: (o) => [...(o.vitals as { effects: Map<string, unknown> }).effects.keys()],
    set: (o, v) => {
      const { effects } = o.vitals as { effects: Map<string, unknown> }
      effects.clear()
      for (const id of v as string[]) effects.set(id, { amplifier: 0, duration: -1 })
    }
  },
  // 还剩多久每刻都在变，几点到期不变：发到期的时刻
  'vitals.fullEffects': {
    get: (o) => {
      const v = o.vitals as { tickCount: number; effects: Map<string, { amplifier: number; duration: number }> }
      return [...v.effects].map(([id, e]) => [id, { ...e, duration: e.duration === -1 ? -1 : e.duration + v.tickCount }])
    },
    set: (o, v) => {
      const { tickCount, effects } = o.vitals as { tickCount: number; effects: Map<string, unknown> }
      effects.clear()
      for (const [id, e] of v as [string, { duration: number }][]) effects.set(id, { ...e, duration: e.duration === -1 ? -1 : Math.max(0, e.duration - tickCount) })
    }
  },
  // 编号是主人编的，这边认出来是哪一样就够了（v48）
  helmId: { get: (o) => o.helmId, set: () => {} },
  // 坐在第几个：主人那边是数出来的，这边先记着，见 net/drive.ts
  'vehicles.place': { get: (o) => dig(o, ['vehicles'])!.place, set: (o, v) => void places.set(o, v as number) },
  held: { get: (o) => o.held, set: (o, v) => void ((dig(o, ['inventory', 'slots']) as unknown as unknown[])[o.slot as number] = v) },
  'inventory.offhand': { get: (o) => dig(o, ['inventory'])!.offhand, set: (o, v) => void ((dig(o, ['inventory', 'slots']) as unknown as unknown[])[36] = v) },
  'inventory.slots': {
    get: (o) => dig(o, ['inventory'])!.slots,
    set: (o, v) => Object.assign(dig(o, ['inventory', 'slots'])!, v)
  },
  'inventory.armor': { get: (o) => dig(o, ['inventory'])!.armor, set: (o, v) => Object.assign(dig(o, ['inventory', 'armor'])!, v) },
  // 面前翻开的界面（v45）：主人那边是算出来的，这边写进 shown
  'desk.page': opened('page'),
  'desk.cells': opened('cells'),
  'desk.dials': opened('dials'),
  cooldowns: {
    get: (o) => [...(o.cooldowns as Map<string, number>)],
    set: (o, v) => {
      const m = o.cooldowns as Map<string, number>
      m.clear()
      for (const [k, n] of v as [string, number][]) m.set(k, n)
    }
  },
  // 按没按着潜行只有本人的键盘知道
  sneaking: { get: (o) => o.sneaking, set: (o, v) => void ((o.input as Bag).sneak = v) },
  // 猫在走没在走：只看有没有路，路怎么走不用知道
  path: { get: (o) => !!o.moving, set: (o, v) => void (o.path = v ? [{}] : null) },
  'brain.dancing': memory('dancing'),
  'brain.admiring_item': memory('admiring_item'),
  // 龙的身子跟着头走过的路弯：每刻记一下，只发新的这一个
  history: {
    get: (o) => {
      const h = o.history as unknown as { list: { y: number; yaw: number }[]; head: number }
      return h.head < 0 ? null : [h.list[h.head].y, h.list[h.head].yaw]
    },
    set: (o, v) => v && (o.history as { record(y: number, yaw: number): void }).record((v as number[])[0], (v as number[])[1])
  },
  phase: {
    get: (o) => (o.phase as Bag).name,
    set: (o, v) => void (o.phase = (o as { phaseOf(n: unknown): unknown }).phaseOf(v))
  },
  'terrain.weather.bolts': {
    get: (o) => (dig(o, ['terrain', 'weather'])!.bolts as { x: number; y: number; z: number; seed: bigint }[]).map((b) => [b.x, b.y, b.z, b.seed]),
    set: (o, v) => void (dig(o, ['terrain', 'weather'])!.bolts = (v as [number, number, number, bigint][]).map(([x, y, z, seed]) => ({ x, y, z, seed, life: 1, flashes: 1, removed: false })))
  },
  'bosses.bars': { get: (o) => dig(o, ['bosses'])!.bars, set: (o, v) => void (dig(o, ['bosses'])!.shown = v) },
  'dragons.bar': { get: (o) => dig(o, ['dragons'])!.bar, set: (o, v) => void ((dig(o, ['dragons', 'shown']) as Bag).bar = v) }
}
function opened(name: 'page' | 'cells' | 'dials') {
  return {
    get: (o: Bag) => dig(o, ['desk'])![name],
    set: (o: Bag, v: unknown) => void (((o.desk as Bag).shown as Bag)[name] = v)
  }
}
function memory(name: string) {
  return {
    get: (o: Bag) => (o.brain as { has(n: string): boolean }).has(name),
    set: (o: Bag, v: unknown) => (o.brain as { set(n: string, v: unknown): void }).set(name, v ? true : undefined)
  }
}

function parse(spec: string): Field[] {
  const words = spec.split(/\s+/).filter(Boolean)
  const names = words.map((w) => w.replace(/^&|\+$|<.*$/g, ''))
  return words.map((w, i) => {
    const name = names[i]
    const from = w.split('<')[1]
    const path = name.split('.')
    const last = path.pop()!
    const special = SPECIAL[name]
    return {
      name,
      ref: w.startsWith('&'),
      guess: w.endsWith('+') ? 'steady' : from ? names.indexOf(from) : 'same',
      get: special ? (o: object) => special.get(o as Bag) : (o: object) => dig(o, path)?.[last],
      set: special
        ? (o: object, v: unknown) => special.set(o as Bag, v)
        : (o: object, v: unknown) => {
            let b = o as Bag
            for (const k of path) b = (b[k] ??= {}) as Bag
            b[last] = v
          }
    }
  })
}

const parsed = new Map<string, Field[]>()
/** 这一类东西要发哪些字段；两边顺序一样，发的时候写第几个 */
export function looksOf(thing: Thing): Field[] {
  let f = parsed.get(thing)
  if (!f) {
    if (thing.startsWith('mob:')) {
      const kind = thing.slice(4)
      f = parse([MOB, ...Object.entries(SOME).flatMap(([kinds, spec]) => (kinds.split(' ').includes(kind) ? [spec] : []))].join(' '))
    } else {
      if (!(thing in THINGS)) throw new Error(`没有这一类东西：${thing}`)
      f = parse(THINGS[thing as keyof typeof THINGS])
    }
    parsed.set(thing, f)
  }
  return f
}
