import Player, { PHYSICS as P, POSES } from '../player'
import { BLOCK_OF, FLUIDS, FluidKind, NAME_BY_BLOCK, propOf, SOLID } from '../terrain/blocks'
import { inTag } from '../terrain/worldgen/feature/tags'
import { cos as tableCos, sin as tableSin } from '../terrain/worldgen/math/Mth'
import { frictionOf, jumpFactor, speedFactor } from './ground'
import { glideVelocity, wallDamage } from '../player/glide'
import { AABB, backOffFromEdge, collide, collides, noCollision, type ShapeFn, type Vec3 } from './physics'

/**
 * 玩家的一个 tick（1/20 秒）。按原版的顺序和公式写，出处标在每一段上：
 *
 *   tickPlayer
 *     1. 水 / 岩浆：泡多深、水流推人   Entity.updateInWaterStateAndDoFluidPushing
 *     2. 姿势（站 / 蹲）      Player.updatePlayerPose
 *     3. 疾跑开始 / 结束      LocalPlayer.aiStep
 *     4. 输入：潜行 ×0.3      LocalPlayer.aiStep
 *     5. 飞行的上升 / 下降    LocalPlayer.aiStep
 *     6. 速度太小归零、跳跃   LivingEntity.aiStep
 *     7. 输入 ×0.98，然后 travel：水里 / 地上 / 空中 / 飞行 各一套
 *     8. 视角摇晃的幅度       Player.aiStep
 *
 * 不依赖 three 和 DOM，Node 里的测试可以直接跑。
 */

/** 一个 tick 的输入。前后、左右是 -1..1；yaw 是相机绕 y 轴的角度（three.js 的约定，0 = 朝 -z） */
export interface MoveInput {
  forward: number
  left: number
  jump: boolean
  sneak: boolean
  /** 疾跑键按着，或者双击了前进 */
  sprint: boolean
  yaw: number
  /** 正在吃东西（v10.4）：输入 ×0.2，不能开始疾跑（原版 LocalPlayer.aiStep 的 isUsingItem） */
  usingItem?: boolean
  /** 能疾跑（v10.4）：饥饿值大于 6，或者创造模式（原版 hasEnoughFoodToStartSprinting） */
  canSprint?: boolean
  /** v36：低头多少（原版 xRot，角度，往下看是正的）；身上有能用的鞘翅 */
  pitch?: number
  glider?: boolean
  /** v39：被人骑着的马：原版的 yRot，输入原样用，不再乘 0.98 */
  deg?: number
  /** v50：很小的速度归零以后马上做（骑着的跳、冲：早了会被一起归零） */
  kick?: () => void
}

/** 移动需要知道的世界信息 */
export interface MoveWorld {
  /** v28：下界：岩浆冲得更快（原版 ultrawarm） */
  readonly hot?: boolean
  /** 方块的碰撞形状（没加载的区块当作实心） */
  shape: ShapeFn
  /** 方块 ID（流体的种类、量、水流方向都从这里查） */
  block: (x: number, y: number, z: number) => number
}

const f32 = Math.fround

/**
 * 能爬的方块（v13，原版 LivingEntity.onClimbable）：脚下那一格（blockPosition）在 #climbable 标签里
 * （梯子、藤蔓、脚手架、垂泪藤、缠怨藤、洞穴藤蔓），或者是打开的、下面是同一朝向梯子的活板门（trapdoorUsableAsLadder）。
 * 返回方块名（死亡信息“从梯子上摔了下来”用），不能爬返回 null
 */
/** 原版写的是 0.15F，转成 double 是 0.15000000596046448 */
const CLIMB_MAX = Math.fround(0.15)

export function climbableAt(world: MoveWorld, pos: Vec3): string | null {
  const x = Math.floor(pos.x)
  const y = Math.floor(pos.y)
  const z = Math.floor(pos.z)
  const s = world.block(x, y, z)
  const full = NAME_BY_BLOCK[BLOCK_OF[s]]
  if (!full) return null
  const name = full.slice(10)
  if (inTag(full, 'climbable')) return name
  if (name.endsWith('_trapdoor') && String(propOf(s, 'open')) === 'true') {
    const below = world.block(x, y - 1, z)
    if (NAME_BY_BLOCK[BLOCK_OF[below]] === 'minecraft:ladder' && String(propOf(below, 'facing')) === String(propOf(s, 'facing'))) return 'ladder'
  }
  return null
}

export function tickPlayer(p: Player, input: MoveInput, world: MoveWorld): void {
  beginTick(p, world)
  moveTick(p, input, world)
}

/**
 * tick 的前半段：记下上一 tick 的位置，算水和岩浆（原版 Entity.baseTick 开头的 updateInWaterStateAndDoFluidPushing）。
 * v10.4 拆出来：摔落、溺水、着火这些要在这之后、移动之前算（player/living.ts）
 */
export function beginTick(p: Player, world: MoveWorld): void {
  p.prevPos = { ...p.pos }
  p.prevWalkDist = p.walkDist
  p.prevBob = p.bob
  p.jumped = false

  // ---- 1. 水、岩浆：泡多深，流动的水推人
  updateFluids(p, world)
}

/** tick 的后半段：姿势、疾跑、跳、travel（原版 aiStep） */
export function moveTick(p: Player, input: MoveInput, world: MoveWorld): void {
  // ---- 2. 姿势：按着 Shift（且没在飞）就蹲下；站不起来（头顶只有 1.5 格）也保持蹲着
  const wantCrouch = input.sneak && !p.flying
  if (p.gliding || p.spinTicks > 0) p.pose = 'gliding'
  else if (p.pose === 'gliding') {
    // v36：落地了：站得下就站起来，不行就蹲着，再不行先趴着
    const fits = (k: 'standing' | 'crouching') => !collides(p.pos, POSES[k].width, POSES[k].height, world.shape)
    if (!wantCrouch && fits('standing')) p.pose = 'standing'
    else if (fits('crouching')) p.pose = 'crouching'
  } else if (wantCrouch) p.pose = 'crouching'
  else if (p.pose === 'crouching') {
    const s = POSES.standing
    if (!collides(p.pos, s.width, s.height, world.shape)) p.pose = 'standing'
  }

  // ---- 4. 输入（先算出来，疾跑判断要用）
  let forward = input.forward
  let left = input.left
  if (p.pose === 'crouching') {
    forward *= p.sneakMultiplier
    left *= p.sneakMultiplier
  }
  // v10.4：吃东西时走得很慢（×0.2）
  if (input.usingItem) {
    forward *= 0.2
    left *= 0.2
  }

  // ---- 3. 疾跑：往前的输入至少 0.8（潜行时只有 0.3，所以蹲着跑不起来），不在水面
  //      v10.4：饥饿值不超过 6 跑不起来，跑着跑着饿到 6 也会停（创造模式不管）；吃东西时不能开始跑
  const swimmingAtSurface = p.inWater && !p.underWater
  const food = input.canSprint ?? true
  if (!p.sprinting && input.sprint && forward >= 0.8 && food && !input.usingItem && !swimmingAtSurface && !p.inWater) p.sprinting = true
  if (p.sprinting && (forward <= 1e-5 || !food || (p.horizontalCollision && !p.minorHorizontalCollision) || swimmingAtSurface || p.pose === 'crouching')) p.sprinting = false

  const v = p.velocity

  // ---- 5. 飞行：按住跳 / 潜行，竖直速度每 tick 加减 0.15
  if (p.flying) {
    const m = (input.jump ? 1 : 0) - (input.sneak ? 1 : 0)
    if (m !== 0) v.y += m * P.FLY_SPEED * 3
  }

  // ---- 6. LivingEntity.aiStep
  if (p.noJumpDelay > 0) p.noJumpDelay--
  if (Math.abs(v.x) < P.MIN_VELOCITY) v.x = 0
  if (Math.abs(v.y) < P.MIN_VELOCITY) v.y = 0
  if (Math.abs(v.z) < P.MIN_VELOCITY) v.z = 0
  input.kick?.()

  if (input.jump && !p.flying && !p.drifting) {
    const k = p.inLava ? p.lavaHeight : p.waterHeight
    const inWater = p.inWater && k > 0
    const l = shallow(p)
    if (!inWater || (p.onGround && k <= l)) {
      if (!p.inLava || (p.onGround && k <= l)) {
        // 在陆地上，或者在很浅的水 / 岩浆里站着：正常起跳
        if ((p.onGround || (inWater && k <= l)) && p.noJumpDelay === 0) {
          jumpFromGround(p, input.yaw, world)
          p.noJumpDelay = P.JUMP_DELAY
        }
      } else if (p.lavaJump !== null) v.y = p.lavaJump // v30：岩浆怪在岩浆里也是蹦着走
      else v.y += P.WATER_JUMP // 在岩浆里往上游
    } else {
      v.y += P.WATER_JUMP // 在水里往上游
    }
  } else p.noJumpDelay = 0

  // ---- 6.5 v36：空中再按一下跳：张开鞘翅（原版 LocalPlayer.aiStep → tryToStartFallFlying）；落地、坐下、飘浮、坏了就收起来
  const canGlide = !!input.glider && !p.onGround && !p.riding && p.levitation === null && !p.flying
  if (p.gliding && !canGlide) p.gliding = false
  else if (canGlide && !p.gliding && input.jump && !p.jumpHeld && !p.inWater && !climbableAt(world, p.pos)) p.gliding = true
  p.jumpHeld = input.jump
  p.wallHit = 0

  // ---- 7. travel
  if (input.deg !== undefined) travel(p, left, forward, input, world)
  else travel(p, left * 0.98, forward * 0.98, input, world)
  if (p.onGround && p.flying) p.flying = false // 飞着落地就不飞了

  // ---- 8. 视角摇晃的幅度：在地上走得越快摇得越厉害，最多 0.1
  const target = p.onGround && !p.flying ? Math.min(0.1, Math.hypot(v.x, v.z)) : 0
  p.bob += (target - p.bob) * 0.4
}

/** 在水 / 岩浆里游向一格高的岸边：抬高 0.6 格后前面是空的，就往上蹿（0.3 格/tick） */
function climbOut(p: Player, y0: number, world: MoveWorld): void {
  if (!p.horizontalCollision) return
  const v = p.velocity
  const b = p.body
  const bb = AABB.body(p.pos, b.width, b.height).move(v.x, v.y + 0.6 - p.pos.y + y0, v.z)
  // v39：那里还有水也不行（以前没看这一条，贴着水下的墙会一直往上蹿）
  if (noCollision(bb, world.shape) && !wet(bb, world)) v.y = 0.3
}
/** 这个范围碰到的格子里有没有液体（原版 containsAnyLiquid） */
function wet(b: AABB, world: MoveWorld): boolean {
  for (let x = Math.floor(b.minX); x < Math.ceil(b.maxX); x++)
    for (let y = Math.floor(b.minY); y < Math.ceil(b.maxY); y++)
      for (let z = Math.floor(b.minZ); z < Math.ceil(b.maxZ); z++) if (FLUIDS[world.block(x, y, z)].kind !== FluidKind.none) return true
  return false
}

/** 从这里跳，要打几折（蜂蜜块上跳不高） */
export const jumpFactorAt = (p: Player, world: MoveWorld): number => jumpFactor(blockAt(p, world), world.block(...onPos(p, world, BELOW)))

/** 起跳：竖直速度设为 0.42；疾跑时再朝面向的方向推 0.2（所以疾跑跳特别远） */
function jumpFromGround(p: Player, yaw: number, world: MoveWorld): void {
  p.jumped = true
  // v24：蜂蜜块上跳不高
  // v26：跳跃提升每级 +0.1
  p.velocity.y = P.JUMP_POWER * jumpFactorAt(p, world) + p.jumpBoost + p.jumpExtra
  if (p.sprinting) {
    p.velocity.x += -Math.sin(yaw) * P.SPRINT_JUMP_BOOST
    p.velocity.z += -Math.cos(yaw) * P.SPRINT_JUMP_BOOST
  }
}

/**
 * 把输入变成加速度加到速度上（原版 Entity.moveRelative）。
 * 输入向量长度超过 1 时先归一化（斜着走不会更快），再乘以 speed，最后按朝向转到世界坐标。
 */
function moveRelative(p: Player, speed: number, left: number, forward: number, yaw: number, deg?: number): void {
  const len2 = left * left + forward * forward
  if (len2 < 1e-7) return
  const k = (len2 > 1 ? 1 / Math.sqrt(len2) : 1) * speed
  const l = left * k
  const f = forward * k
  if (deg !== undefined) {
    // v39：正弦也照原版查表
    const a = f32(f32(deg) * f32(Math.PI / 180))
    p.velocity.x += l * tableCos(a) - f * tableSin(a)
    p.velocity.z += f * tableCos(a) + l * tableSin(a)
    return
  }
  // three.js：yaw = 0 时朝 -z；前方 (-sin, -cos)，左方 (-cos, +sin)
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  p.velocity.x += -sin * f - cos * l
  p.velocity.z += -cos * f + sin * l
}

/** 现在的重力（原版 getEffectiveGravity）：v26：缓降时往下掉只有 0.01 */
const gravityOf = (p: Player): number => (p.hovering ? 0 : p.slowFalling && p.velocity.y <= 0 ? 0.01 : P.GRAVITY)

/** 多浅算“站在水里、岩浆里”（原版 getFluidJumpThreshold）；v30：眼睛不到 0.4 格高的（最小的史莱姆、岩浆怪）是 0 */
const shallow = (p: Player): number => (p.body.eye < 0.4 ? 0 : P.WATER_JUMP_THRESHOLD)

function travel(p: Player, left: number, forward: number, input: MoveInput, world: MoveWorld): void {
  const v = p.velocity

  if (p.drifting) {
    // ---- v30：飘着（原版 FlyingMob.travel）：没有重力，也不管梯子
    const drag = p.inWater ? f32(0.8) : p.inLava ? 0.5 : p.onGround ? f32(frictionOf(world.block(...onPos(p, world, BELOW))) * f32(P.AIR_FRICTION)) : f32(P.AIR_FRICTION)
    move(p, input, world)
    v.x *= drag
    v.y *= drag
    v.z *= drag
    return
  }

  if (p.inWater && !p.flying) {
    // ---- 水里（LivingEntity.travel 的水分支）
    const y0 = p.pos.y
    const gravity = gravityOf(p)
    let drag: number = p.sprinting ? P.WATER_SPRINT_DRAG : P.WATER_DRAG
    let speed: number = P.WATER_SPEED
    // v19：深海探索者（原版 travelInFluid）：越高越接近在地上走；没踩着底只有一半的作用
    const eff = p.onGround ? p.waterEfficiency : p.waterEfficiency * 0.5
    if (eff > 0) {
      drag += (0.54600006 - drag) * eff
      speed += (p.speedAttribute - speed) * eff
    }
    if (p.dolphinsGrace) drag = 0.96
    moveRelative(p, speed, left, forward, input.yaw, input.deg)
    move(p, input, world)
    v.x *= drag
    v.y *= 0.8
    v.z *= drag
    v.y -= gravity / 16 // 水里的重力只有 1/16，慢慢下沉
    // 游向一格高的岸边：抬高 0.6 格后前面是空的，就往上蹿（0.3 格/tick）
    climbOut(p, y0, world)
    return
  }

  if (p.inLava && !p.flying && !(p.lavaWalker && FLUIDS[blockAt(p, world)].kind === FluidKind.lava)) {
    // ---- 岩浆里（LivingEntity.travel 的岩浆分支）：阻力很大，重力 1/4
    const y0 = p.pos.y
    const gravity = gravityOf(p)
    moveRelative(p, P.WATER_SPEED, left, forward, input.yaw, input.deg)
    move(p, input, world)
    if (p.lavaHeight <= shallow(p)) {
      v.x *= 0.5
      v.y *= 0.8
      v.z *= 0.5
      v.y -= gravity / 16
    } else {
      v.x *= 0.5
      v.y *= 0.5
      v.z *= 0.5
    }
    v.y -= gravity / 4
    climbOut(p, y0, world)
    return
  }

  if (p.gliding) {
    // ---- v36：滑翔（LivingEntity.travelFallFlying）
    const before = Math.hypot(v.x, v.z)
    Object.assign(v, glideVelocity(v, input.pitch ?? 0, 180 - (input.yaw * 180) / Math.PI, gravityOf(p)))
    move(p, input, world)
    if (p.horizontalCollision) p.wallHit = wallDamage(before, Math.hypot(v.x, v.z))
    return
  }

  // ---- 地上 / 空中 / 飞行（LivingEntity.travel 的普通分支 + Player.travel 的飞行处理）
  const yBefore = v.y
  const friction = p.onGround ? frictionOf(world.block(...onPos(p, world, BELOW))) : f32(P.BLOCK_FRICTION)
  const drag = p.onGround ? f32(friction * f32(P.AIR_FRICTION)) : f32(P.AIR_FRICTION)
  // 地上的加速度 = 速度属性 × 0.216 / 滑度³。普通方块滑度 0.6，0.6³ = 0.216，正好是 1 倍；冰上加速度很小
  const speed = p.onGround
    ? f32(p.speedAttribute * f32(0.21600002 / (friction * friction * friction)))
    : p.flying
      ? P.FLY_SPEED * (p.sprinting ? 2 : 1)
      : p.sprinting
        ? P.AIR_SPRINT_SPEED
        : (p.airSpeed ?? P.AIR_SPEED)
  moveRelative(p, speed, left, forward, input.yaw, input.deg)
  // v11.1：爬墙（蜘蛛）；v13：梯子、藤蔓（原版 handleOnClimbable：水平 ±0.15、往下最快 0.15；按着潜行不往下滑；撞墙或按跳 → 往上 0.2）
  const before = p.climbing ? 'wall' : climbableAt(world, p.pos)
  if (before && !p.flying) {
    v.x = Math.min(Math.max(v.x, -CLIMB_MAX), CLIMB_MAX)
    v.z = Math.min(Math.max(v.z, -CLIMB_MAX), CLIMB_MAX)
    v.y = Math.max(v.y, -CLIMB_MAX)
    // 原版 isSuppressingSlidingDownLadder：玩家按着潜行（脚手架除外）
    if (v.y < 0 && input.sneak && before !== 'scaffolding') v.y = 0
  }
  move(p, input, world)
  const gravity = gravityOf(p)
  // 移动以后再看一次在不在梯子上（原版又调了一次 onClimbable）
  const after = p.climbing || climbableAt(world, p.pos) !== null
  if (after && !p.flying && (p.horizontalCollision || input.jump)) v.y = 0.2
  v.x *= drag
  v.z *= drag
  // v26：飘浮：没有重力，慢慢变成往上飘的速度
  v.y = (p.levitation !== null ? v.y + (p.levitation - v.y) * 0.2 : v.y - gravity) * f32(P.VERTICAL_DRAG)
  if (p.flying) v.y = yBefore * P.FLY_VERTICAL_DRAG // 飞行没有重力，竖直速度每 tick ×0.6
}

/** 按速度移动一 tick，处理碰撞（原版 Entity.move） */
function move(p: Player, input: MoveInput, world: MoveWorld): void {
  const b = p.body
  const bb = AABB.body(p.pos, b.width, b.height)
  let m: Vec3 = { ...p.velocity }
  // v10.4：被蜘蛛网、甜浆果丛卡住：这一步的位移乘以系数，速度清零（原版 Entity.move 开头的 stuckSpeedMultiplier）
  if (p.stuck) {
    m = { x: m.x * p.stuck.x, y: m.y * p.stuck.y, z: m.z * p.stuck.z }
    p.stuck = null
    // 改原来那一个：travel 手里拿着它，后面还要加重力（v49 以前换了个新的，重力白加了，人停在蜘蛛网里掉不下去）
    p.velocity.x = p.velocity.y = p.velocity.z = 0
  }
  // 潜行防掉落：按着 Shift、没在飞、在地上
  if (input.sneak && !p.flying && p.onGround) m = backOffFromEdge(bb, m, world.shape, p.stepHeight)

  const r = collide(bb, m, world.shape, p.stepHeight, p.onGround)
  const before = { ...p.velocity }
  // v50：被挡住、剩下的又太短就干脆不动（贴着墙蹭的最后那一点点，move.ts 里早就有）
  const moved = r.x * r.x + r.y * r.y + r.z * r.z
  if (moved > 1e-7 || m.x * m.x + m.y * m.y + m.z * m.z - moved < 1e-7) {
    p.pos.x += r.x
    p.pos.y += r.y
    p.pos.z += r.z
  }

  const hitX = Math.abs(m.x - r.x) > 1e-5
  const hitZ = Math.abs(m.z - r.z) > 1e-5
  const hitY = m.y !== r.y
  // 疾跑撞墙会停下来，但贴着墙斜着跑（方向只偏了一点点）不算，原版叫 minorHorizontalCollision
  const intended = Math.hypot(m.x, m.z)
  const actual = Math.hypot(r.x, r.z)
  const minor = intended > 1e-5 && actual > 1e-5 && Math.acos(Math.min(1, (m.x * r.x + m.z * r.z) / (intended * actual))) < 0.13962634
  // v13：原版这是两个字段，horizontalCollision 不管偏多少都算撞墙（梯子靠它往上爬），minor 只用来决定疾跑停不停
  p.horizontalCollision = hitX || hitZ
  p.minorHorizontalCollision = p.horizontalCollision && minor
  p.verticalCollision = hitY
  p.onGround = hitY && m.y < 0
  p.movedY = r.y
  // v39：走出边缘的那一 tick：退回去找刚才撑着它的那一格，只认一次（原版 checkSupportingBlock 的 onGroundNoBlocks）
  const held = supportOf(p, world)
  p.ledge = held || !p.onGround || p.adrift ? null : supportOf(p, world, r)
  p.adrift = p.onGround && !held && !p.ledge
  if (hitX) p.velocity.x = 0
  if (hitZ) p.velocity.z = 0
  // v10.4：竖直方向撞到东西后速度怎么变，看脚下的方块（原版 Block.updateEntityMovementAfterFallOn）：
  //   普通方块 → 竖直速度清零；黏液块 → 反弹（速度取反）；床 → 弹 0.66 倍。按着 Shift 不弹
  if (hitY) {
    const name = NAME_BY_BLOCK[BLOCK_OF[world.block(...onPosLegacy(p, world))]]
    const bounce = !input.sneak && (name === 'minecraft:slime_block' ? 1 : name.endsWith('_bed') ? 0.66 : 0)
    if (!bounce) p.velocity.y = 0
    else if (p.velocity.y < 0) p.velocity.y = -p.velocity.y * Math.fround(bounce) // 原版 0.66F 是 float
  }
  p.walkDist += Math.hypot(r.x, r.z) * 0.6
  if (p.noise) p.stride = { moved: r, before, after: { ...p.velocity } } // v37：脚步声等看完有没有掉进水里再响（player/living.ts）
  // v24：灵魂沙、蜂蜜块上走得慢（飞着不算）
  if (!p.flying) {
    const k = speedFactor(blockAt(p, world), world.block(...onPos(p, world, BELOW)))
    p.velocity.x *= k
    p.velocity.z *= k
  }
}

/**
 * 脚下“踩着”的方块（原版 Entity.getOnPosLegacy = getOnPos(0.2)）：摔落伤害、黏液块反弹、岩浆块烫脚都看它。
 *
 * 先找支撑方块（原版 checkSupportingBlock）：脚底下薄薄一层和哪些方块的碰撞箱重叠，取方块中心离脚底最近的那个；
 * 然后 y 换成 floor(脚底 - 0.2)（站在栅栏、墙上时不换，因为它们高 1.5 格）。
 * 不在地上、或者找不到支撑方块，就是 floor(脚底 - 0.2) 那一格。
 */
export const onPosLegacy = (p: Player, world: MoveWorld): [number, number, number] => onPos(p, world, 0.2)

const BELOW = f32(0.500001)
const blockAt = (p: Player, world: MoveWorld) => world.block(Math.floor(p.pos.x), Math.floor(p.pos.y), Math.floor(p.pos.z))

/**
 * 被哪一格撑着（原版 checkSupportingBlock）；不在地上是 null。
 * back：这一 tick 水平走了多少。贴着边走下去的那一 tick，脚已经离开了，可是还算在地上：退回去再找一次（v37，脚步声要它）
 */
export function supportOf(p: Player, world: MoveWorld, back?: Vec3): [number, number, number] | null {
  if (!p.onGround) return null
  const b = p.body
  const box = AABB.body(p.pos, b.width, b.height)
  const feet = new AABB(box.minX, box.minY - 1e-6, box.minZ, box.maxX, box.minY, box.maxZ).move(-(back?.x ?? 0), 0, -(back?.z ?? 0))
  let best: [number, number, number] | null = null
  let bestD = Infinity
  // 距离一样时取坐标小的（BlockPos.compareTo：先比 y，再 z，再 x），所以按 y、z、x 的顺序找
  for (let y = Math.floor(feet.minY - 1e-7) - 1; y <= Math.floor(feet.maxY + 1e-7); y++)
    for (let z = Math.floor(feet.minZ - 1e-7); z <= Math.floor(feet.maxZ + 1e-7); z++)
      for (let x = Math.floor(feet.minX - 1e-7); x <= Math.floor(feet.maxX + 1e-7); x++) {
        if (!world.shape(x, y, z).some((s) => s.move(x, y, z).intersects(feet))) continue
        const d = (x + 0.5 - p.pos.x) ** 2 + (y + 0.5 - p.pos.y) ** 2 + (z + 0.5 - p.pos.z) ** 2
        if (d < bestD) {
          bestD = d
          best = [x, y, z]
        }
      }
  return best
}

/** 原版 Entity.getOnPos(below)：上面说的 0.2 换成 below；0.500001 是“影响怎么走”的那一格（滑不滑、快慢、跳多高） */
export function onPos(p: Player, world: MoveWorld, below: number, best = supportOf(p, world) ?? (p.onGround ? p.ledge : null)): [number, number, number] {
  const y = Math.floor(p.pos.y - below)
  if (!best) return [Math.floor(p.pos.x), y, Math.floor(p.pos.z)]
  if (below <= f32(1e-5)) return best
  const name = NAME_BY_BLOCK[BLOCK_OF[world.block(...best)]]
  if (below <= 0.5 && /(_fence|_wall|_fence_gate)$/.test(name)) return best
  return [best[0], y, best[2]]
}

/** 一格流体的液面高度：上面也是同种流体 → 1，否则 量 / 9（源 8/9） */
export function fluidHeight(world: Pick<MoveWorld, 'block'>, x: number, y: number, z: number, kind: FluidKind): number {
  const f = FLUIDS[world.block(x, y, z)]
  if (f.kind !== kind) return 0
  return FLUIDS[world.block(x, y + 1, z)].kind === kind ? 1 : f32(f.amount / 9)
}

/** 这一点在水里还是岩浆里（按液面高度，v18：经验球、投掷物用） */
export function fluidAt(world: Pick<MoveWorld, 'block'>, x: number, y: number, z: number): 'water' | 'lava' | null {
  const [bx, by, bz] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  const f = FLUIDS[world.block(bx, by, bz)]
  if (f.kind === FluidKind.none || y >= by + fluidHeight(world, bx, by, bz, f.kind)) return null
  return f.kind === FluidKind.water ? 'water' : 'lava'
}

/**
 * 水流的方向（原版 FlowingFluid.getFlow）：看四周液面比自己高还是低，从高往低流；
 * 旁边是空的而下面有同种流体（瀑布边上），按“下面那格的高度 - 8/9”算。
 * 下落的流体贴着墙时，方向再加上一个很大的向下分量。
 */
export function fluidFlow(world: Pick<MoveWorld, 'block'>, x: number, y: number, z: number, kind: FluidKind): Vec3 {
  const self = FLUIDS[world.block(x, y, z)]
  const own = f32(self.amount / 9)
  let dx = 0
  let dz = 0
  for (const [sx, sz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
    const b = world.block(x + sx, y, z + sz)
    const f = FLUIDS[b]
    if (f.kind !== FluidKind.none && f.kind !== kind) continue // 别的流体不影响
    let h = f.kind === kind ? f32(f.amount / 9) : 0
    let g = 0
    if (h === 0) {
      if (!SOLID[b]) {
        const below = FLUIDS[world.block(x + sx, y - 1, z + sz)]
        if (below.kind === kind || below.kind === FluidKind.none) {
          h = below.kind === kind ? f32(below.amount / 9) : 0
          if (h > 0) g = f32(own - f32(h - f32(0.8888889)))
        }
      }
    } else if (h > 0) g = f32(own - h)
    dx += sx * g
    dz += sz * g
  }
  let dy = 0
  if (self.falling) {
    for (const [sx, sz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      if (SOLID[world.block(x + sx, y, z + sz)] || SOLID[world.block(x + sx, y + 1, z + sz)]) {
        const len = Math.hypot(dx, dz)
        if (len > 0) {
          dx /= len
          dz /= len
        }
        dy = -6
        break
      }
    }
  }
  const len = Math.hypot(dx, dy, dz)
  return len < 1e-4 ? { x: 0, y: 0, z: 0 } : { x: dx / len, y: dy / len, z: dz / len }
}

/**
 * 水、岩浆的状态（原版 updateFluidHeightAndDoFluidPushing，先水后岩浆）。
 * 碰撞箱稍微缩小一点，看它碰到的每个流体方块：
 *   - 脚底泡在里面的深度取最大值
 *   - 把每格的水流方向加起来取平均，乘一个很小的系数（水 0.014，岩浆 0.0023）加到速度上 → 被水冲着走
 */
export function updateFluids(p: Player, world: MoveWorld, push = true, onlyWater = false): void {
  const b = p.body
  const bb = AABB.body(p.pos, b.width, b.height).deflate(0.001)
  const pushed = push && !p.flying && !p.afloat
  for (const [kind, scale] of [
    [FluidKind.water, 0.014],
    [FluidKind.lava, world.hot ? 0.007 : 0.0023333333333333335]
  ] as const) {
    if (onlyWater && kind === FluidKind.lava) break
    let depth = 0
    let fx = 0
    let fy = 0
    let fz = 0
    let n = 0
    for (let x = Math.floor(bb.minX); x < Math.ceil(bb.maxX); x++)
      for (let y = Math.floor(bb.minY); y < Math.ceil(bb.maxY); y++)
        for (let z = Math.floor(bb.minZ); z < Math.ceil(bb.maxZ); z++) {
          const h = fluidHeight(world, x, y, z, kind)
          if (h === 0) continue
          const top = y + h
          if (top < bb.minY) continue
          depth = Math.max(depth, top - bb.minY)
          if (pushed) {
            const f = fluidFlow(world, x, y, z, kind)
            const k = depth < 0.4 ? depth : 1
            fx += f.x * k
            fy += f.y * k
            fz += f.z * k
            n++
          }
        }
    if (n > 0 && Math.hypot(fx, fy, fz) > 0) {
      // 原版：人按平均的流向推，别的先变成长度 1
      const l = p.beast ? Math.hypot(fx, fy, fz) : n
      fx = (fx / l) * scale
      fy = (fy / l) * scale
      fz = (fz / l) * scale
      const v = p.velocity
      const len = Math.hypot(fx, fy, fz)
      if (Math.abs(v.x) < 0.003 && Math.abs(v.z) < 0.003 && len < 0.0045) {
        fx = (fx / len) * 0.0045
        fy = (fy / len) * 0.0045
        fz = (fz / len) * 0.0045
      }
      v.x += fx
      v.y += fy
      v.z += fz
    }
    if (kind === FluidKind.water) p.waterHeight = p.afloat ? 0 : depth
    else p.lavaHeight = depth
  }
  // 眼睛在不在水下 / 岩浆里
  const eye = p.pos.y + b.eye
  const ex = Math.floor(p.pos.x)
  const ey = Math.floor(eye)
  const ez = Math.floor(p.pos.z)
  p.underWater = eye < ey + fluidHeight(world, ex, ey, ez, FluidKind.water)
  p.underLava = eye < ey + fluidHeight(world, ex, ey, ez, FluidKind.lava)
  // 原版 updateFluidOnEyes：眼高减 1/9（float 的 0.11111111 转成 double）再比
  const e2 = p.pos.y + b.eye - 0.1111111119389534
  const y2 = Math.floor(e2)
  p.eyeInWater = e2 < y2 + fluidHeight(world, ex, y2, ez, FluidKind.water)
}
