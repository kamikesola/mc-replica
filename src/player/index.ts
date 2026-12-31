import type { BodyNoise, Stride } from '../sound/body'
import type { Vec3 } from '../control/physics'

/**
 * Player：玩家的状态和参数。和原项目一样只存数据，移动规则在 control/movement.ts。
 *
 * v2 起和原版一样按 tick 计算（每秒 20 次），所以速度的单位是“格 / tick”，
 * 下面的常数都是原版的原始数值（LivingEntity、Player、LocalPlayer 里的数）。
 * 换算成每秒：× 20。比如走路稳定后 0.21585 格/tick = 4.317 格/秒。
 */
export const PHYSICS = {
  /** 1 tick = 0.05 秒 */
  TICK: 0.05,

  /** 移动速度属性：走 0.1；疾跑 ×1.3 */
  WALK_SPEED: 0.1,
  SPRINT_MULTIPLIER: 1.3,
  /** 潜行时输入 ×0.3（原版的 sneaking_speed 属性） */
  SNEAK_MULTIPLIER: 0.3,
  /** 空中的加速度：普通 0.02，疾跑 0.026 */
  AIR_SPEED: 0.02,
  AIR_SPRINT_SPEED: 0.026,
  /** 创造模式飞行：加速度 0.05（疾跑 ×2）；上升 / 下降每 tick 加 0.05 × 3 */
  FLY_SPEED: 0.05,

  /** 方块滑度：普通方块 0.6（冰 0.98，以后有了再加） */
  BLOCK_FRICTION: 0.6,
  /** 每 tick 水平速度乘的系数：地面 = 滑度 × 0.91，空中 = 0.91 */
  AIR_FRICTION: 0.91,
  /** 重力：每 tick 竖直速度 -0.08，然后 ×0.98（空气阻力） */
  GRAVITY: 0.08,
  VERTICAL_DRAG: 0.98,
  /** 飞行时竖直速度每 tick ×0.6 */
  FLY_VERTICAL_DRAG: 0.6,

  /** 跳跃初速度 0.42 格/tick（能跳 1.2522 格高）；疾跑跳往前额外推 0.2 */
  JUMP_POWER: 0.42,
  SPRINT_JUMP_BOOST: 0.2,
  /** 按住跳时两次起跳之间至少隔 10 tick */
  JUMP_DELAY: 10,

  /** 水：加速度 0.02，阻力 ×0.8，重力 0.08 / 16，按住跳每 tick +0.04 */
  WATER_SPEED: 0.02,
  WATER_DRAG: 0.8,
  WATER_SPRINT_DRAG: 0.9,
  WATER_JUMP: 0.04,
  /** 水深不超过它时，站在地上按跳是正常起跳（原版 getFluidJumpThreshold） */
  WATER_JUMP_THRESHOLD: 0.4,

  /** 能自动走上去的高度 */
  STEP_HEIGHT: 0.6,
  /** 速度分量小于它时直接归零 */
  MIN_VELOCITY: 0.003
} as const

/** 姿势：站立 / 潜行。不同姿势碰撞箱高度和眼高不同 */
export const POSES = {
  standing: { width: 0.6, height: 1.8, eye: 1.62 },
  crouching: { width: 0.6, height: 1.5, eye: 1.27 },
  /** v13：躺在床上（原版 Pose.SLEEPING：0.2 × 0.2，眼睛高 0.2） */
  sleeping: { width: 0.2, height: 0.2, eye: 0.2 },
  /** v36：滑翔（原版 Pose.FALL_FLYING）；落在一格高的洞里站不起来，也先这么趴着 */
  gliding: { width: 0.6, height: 0.6, eye: 0.4 }
} as const
export type Pose = keyof typeof POSES

export default class Player {
  /** v30：恶魂那样飘着的（原版 FlyingMob）：没有重力，速度每 tick × 0.91 */
  drifting = false
  /** v41：正往哪里飞（原版 FlyingMoveControl 的 setNoGravity）：这一 tick 没有重力，别的和掉下来一样 */
  hovering = false
  /** v30：岩浆怪：跳得比别人高多少；在岩浆里一蹦有多快（null：和大家一样慢慢往上游） */
  jumpExtra = 0
  lavaJump: number | null = null
  /** v49：炽足兽：脚踩着的那一格是岩浆，也当成在地上走 */
  lavaWalker = false
  /** v49：不是人：水流、岩浆流推它的力气是固定的，不管流得斜不斜、浅不浅 */
  beast = false

  /** 脚底中心的位置（tick 结束时的值） */
  pos: Vec3 = { x: 0.5, y: 120, z: 0.5 }
  /** 上一个 tick 的位置：渲染时在 prevPos 和 pos 之间插值，画面才平滑 */
  prevPos: Vec3 = { x: 0.5, y: 120, z: 0.5 }
  /** 速度，单位 格/tick（原版叫 deltaMovement） */
  velocity: Vec3 = { x: 0, y: 0, z: 0 }

  onGround = false
  /** 这一 tick 水平方向撞到了东西 */
  horizontalCollision = false
  /** 贴着墙斜着走、方向只偏了一点点（原版 minorHorizontalCollision，只影响疾跑停不停） */
  minorHorizontalCollision = false
  flying = false
  sprinting = false
  pose: Pose = 'standing'
  /** v36：张着鞘翅在滑翔（player/glide.ts）；滑了多少 tick */
  gliding = false
  glideTicks = 0
  /** 上一 tick 按着跳吗：空中新按一下才张开 */
  jumpHeld = false
  /** 撞墙丢了多少速度，这一 tick 要疼多少 */
  wallHit = 0
  /** 起跳冷却（tick） */
  noJumpDelay = 0

  /** 脚底泡在水里多深（格），0 = 没碰到水 */
  waterHeight = 0
  /** 脚底泡在岩浆里多深 */
  lavaHeight = 0
  /** 眼睛在不在水里 / 岩浆里（相机用：水下的雾、视野） */
  underWater = false
  underLava = false
  /**
   * 眼睛泡在水里（v10.4，原版 isEyeInFluid(WATER)）：拿“眼高 - 1/9”去比液面，水面刚没过眼睛一点点还不算。
   * 溺水、水下挖得慢看它
   */
  eyeInWater = false

  /** 这一 tick 起跳了（v10.4：跳一次扣 0.05 消耗度，疾跑跳 0.2） */
  jumped = false
  /** 这一 tick 竖直方向实际走了多少（v10.4：算摔落距离用，原版 checkFallDamage 的参数） */
  movedY = 0
  /** 这一 tick 竖直方向撞到了东西（落地或者顶到天花板） */
  verticalCollision = false
  /**
   * 被卡住（v10.4，原版 stuckSpeedMultiplier）：蜘蛛网 0.25 / 0.05、甜浆果丛 0.8 / 0.75。
   * 下一次移动时位移乘以它，然后速度清零
   */
  stuck: Vec3 | null = null
  /**
   * 在爬（v11.1，原版 onClimbable）：蜘蛛贴着墙时是 true。水平速度限制在 ±0.15、往下最快 0.15，
   * 撞着墙（或者按着跳）时竖直速度变成 0.2 往上爬。玩家的梯子还没做
   */
  climbing = false
  /** 坐在矿车上（v25）：自己走不动，位置由车定（control/vehicles.ts） */
  riding = false
  /** v38：坐在船里：脚虽然比水面低，但是不算在水里（原版 updateInWaterStateAndDoWaterCurrentPushing） */
  afloat = false
  /** v38：激流：还要转多少 tick（原版 autoSpinAttackTicks；control/spear.ts） */
  spinTicks = 0
  /** 走上多高的台阶不用跳（原版 step_height 属性；v27：末影人是 1） */
  stepHeight: number = PHYSICS.STEP_HEIGHT
  /** 固定的碰撞箱大小（测试里拿玩家的物理模拟原版的猪：宽 0.9 高 0.9 眼高 0.765） */
  fixedBody: { width: number; height: number; eye: number } | null = null

  /** v37：走路、下水、摔下来的声音；没有就不出声（测试里）。stride：这一 tick 走的那一步 */
  noise: BodyNoise | null = null
  stride: Stride | null = null
  /** v39：刚走出边缘、脚已经悬空的那一 tick，还算被哪一格撑着；adrift：踩着地，可是脚下早就没东西了 */
  ledge: [number, number, number] | null = null
  adrift = false

  /** 走过的距离（视角摇晃用），以及摇晃幅度 bob（原版 Player.bob） */
  walkDist = 0
  prevWalkDist = 0
  bob = 0
  prevBob = 0

  get body() {
    return this.fixedBody ?? POSES[this.pose]
  }

  get inWater() {
    return this.waterHeight > 0
  }

  get inLava() {
    return this.lavaHeight > 0
  }

  /** 潜行时走多快（原版 sneaking_speed 属性；v19：迅捷潜行每级 +0.15） */
  sneakMultiplier: number = PHYSICS.SNEAK_MULTIPLIER
  /** 水里走多快（原版 water_movement_efficiency 属性，0..1；v19：深海探索者每级 +1/3） */
  waterEfficiency = 0

  /** v26：迅捷、缓慢乘在移动速度上（player/living.ts 每 tick 按效果设） */
  speedFactor = 1
  /** v26：跳跃提升：起跳多快一点（每级 0.1） */
  jumpBoost = 0
  /** v26：飘浮：往上飘多快（0.05 × 级数）；没有是 null */
  levitation: number | null = null
  /** v26：缓降：往下掉时重力最多 0.01 */
  slowFalling = false
  /** v26：海豚的恩惠：水里几乎没有阻力 */
  dolphinsGrace = false

  /** 当前移动速度属性：疾跑时 0.13 */
  get speedAttribute() {
    if (this.mobSpeed !== null) return this.mobSpeed
    return PHYSICS.WALK_SPEED * (this.sprinting ? PHYSICS.SPRINT_MULTIPLIER : 1) * this.speedFactor
  }

  /**
   * 生物的速度（v11，原版 Mob.setSpeed）：MoveControl 每 tick 设成 速度系数 × movement_speed 属性。
   * 生物用这个对象做物理时设它，玩家是 null
   */
  mobSpeed: number | null = null
  /** v39：在半空中使多大劲（原版 getFlyingSpeed）：被人骑着的是速度的十分之一；null 是平常的 0.02 */
  airSpeed: number | null = null

  /** 状态描述（F3 用） */
  get state(): string {
    if (this.gliding) return '滑翔'
    if (this.spinTicks > 0) return '激流'
    if (this.flying) return this.sprinting ? '飞行（疾跑）' : '飞行'
    const parts: string[] = []
    if (this.inWater) parts.push(this.underWater ? '水下' : '水中')
    if (this.inLava) parts.push('岩浆中')
    if (this.pose === 'crouching') parts.push('潜行')
    else if (this.sprinting) parts.push('疾跑')
    else parts.push('行走')
    return parts.join(' · ')
  }
}
